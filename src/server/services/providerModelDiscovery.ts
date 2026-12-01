import crypto from 'node:crypto';
import type { SQLiteDatabase } from '../db/database.ts';
import { decryptSecret } from '../utils/crypto.ts';
import { logger } from '../utils/logger.ts';

export interface DiscoveredModel {
  model_id: string;
  display_name: string;
  state: string;
  context_length: number | null;
  is_downloaded: boolean;
}

export interface StoredProviderModel extends DiscoveredModel {
  id: string;
  provider_id: string;
  created_at?: string;
}

const FAKE_DEFAULT_MODELS: DiscoveredModel[] = [
  {
    model_id: 'fake-orchestrator-v1',
    display_name: 'Fake Orchestrator v1',
    state: 'loaded',
    context_length: 32768,
    is_downloaded: true,
  },
  {
    model_id: 'fake-analyst-v1',
    display_name: 'Fake Analyst v1',
    state: 'loaded',
    context_length: 32768,
    is_downloaded: true,
  },
  {
    model_id: 'fake-research-v1',
    display_name: 'Fake Research v1',
    state: 'loaded',
    context_length: 32768,
    is_downloaded: true,
  },
  {
    model_id: 'fake-ops-v1',
    display_name: 'Fake Ops v1',
    state: 'loaded',
    context_length: 32768,
    is_downloaded: true,
  },
  {
    model_id: 'fake-specialist-v1',
    display_name: 'Fake Specialist v1',
    state: 'loaded',
    context_length: 32768,
    is_downloaded: true,
  },
];

function validateProviderDiscoveryUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https provider URLs are supported for model discovery.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.startsWith('169.254.')
  ) {
    throw new Error('Link-local metadata addresses are blocked.');
  }
  return parsed;
}

function normalizeModelEntry(raw: Record<string, any>): DiscoveredModel | null {
  const modelId = String(raw.id || raw.name || raw.model || '').trim();
  if (!modelId) return null;

  const state = raw.state ? String(raw.state) : raw.loaded === false ? 'not-loaded' : 'available';
  const contextLen =
    typeof raw.max_context_length === 'number'
      ? raw.max_context_length
      : typeof raw.context_length === 'number'
        ? raw.context_length
        : null;

  return {
    model_id: modelId,
    display_name: String(raw.display_name || raw.name || modelId),
    state,
    context_length: contextLen,
    is_downloaded: true,
  };
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return await res.json();
}

export function listProviderModelsFromDb(db: SQLiteDatabase, providerId: string): StoredProviderModel[] {
  const rows = db
    .prepare(
      `SELECT id, provider_id, model_id, display_name, state, context_length, is_downloaded, created_at
       FROM provider_models
       WHERE provider_id = ?
       ORDER BY model_id ASC`,
    )
    .all(providerId) as Array<Record<string, any>>;

  return rows.map((r) => ({
    id: String(r.id),
    provider_id: String(r.provider_id),
    model_id: String(r.model_id),
    display_name: String(r.display_name),
    state: String(r.state || 'registered'),
    context_length: typeof r.context_length === 'number' ? r.context_length : null,
    is_downloaded: Boolean(r.is_downloaded),
    created_at: r.created_at ? String(r.created_at) : undefined,
  }));
}

export function upsertProviderModels(
  db: SQLiteDatabase,
  providerId: string,
  models: DiscoveredModel[],
): StoredProviderModel[] {
  const upsertStmt = db.prepare(
    `INSERT INTO provider_models (id, provider_id, model_id, display_name, state, context_length, is_downloaded)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider_id, model_id) DO UPDATE SET
       display_name = excluded.display_name,
       state = excluded.state,
       context_length = COALESCE(excluded.context_length, provider_models.context_length),
       is_downloaded = excluded.is_downloaded`,
  );

  const tx = db.transaction(() => {
    for (const m of models) {
      const id = `pm_${crypto.createHash('sha1').update(`${providerId}:${m.model_id}`).digest('hex').slice(0, 12)}`;
      upsertStmt.run(
        id,
        providerId,
        m.model_id,
        m.display_name,
        m.state,
        m.context_length,
        m.is_downloaded ? 1 : 0,
      );
    }
  });

  tx();
  return listProviderModelsFromDb(db, providerId);
}

export async function discoverAndSyncProviderModels(
  db: SQLiteDatabase,
  provider: {
    id: string;
    name: string;
    provider_type: string;
    base_url: string;
    api_key_encrypted?: string | null;
  },
): Promise<{ discovered: DiscoveredModel[]; models: StoredProviderModel[]; sourceUrl: string }> {
  if (provider.provider_type === 'fake' || provider.base_url === 'fake://local') {
    const models = upsertProviderModels(db, provider.id, FAKE_DEFAULT_MODELS);
    logger.info('providers', `Synced ${models.length} built-in simulator models for ${provider.id}`);
    return { discovered: FAKE_DEFAULT_MODELS, models, sourceUrl: 'fake://local' };
  }

  const parsedUrl = validateProviderDiscoveryUrl(provider.base_url);
  const trimmedBase = provider.base_url.replace(/\/+$/, '');
  const apiKey = decryptSecret(provider.api_key_encrypted);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const candidateUrls: string[] = [];
  if (provider.provider_type === 'lmstudio') {
    // LM Studio /api/v0/models returns ALL downloaded models on disk (loaded + not-loaded)
    candidateUrls.push(`${parsedUrl.origin}/api/v0/models`);
    candidateUrls.push(`${trimmedBase}/models`);
  } else if (provider.provider_type === 'ollama') {
    candidateUrls.push(`${parsedUrl.origin}/api/tags`);
    candidateUrls.push(`${trimmedBase}/models`);
  } else {
    candidateUrls.push(`${trimmedBase}/models`);
  }

  let lastError: Error | null = null;
  for (const candidateUrl of candidateUrls) {
    try {
      const payload = await fetchJsonWithTimeout(candidateUrl, headers);
      const rawList: Array<Record<string, any>> = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.models)
          ? payload.models
          : Array.isArray(payload)
            ? payload
            : [];

      const discovered = rawList
        .map(normalizeModelEntry)
        .filter((m): m is DiscoveredModel => Boolean(m));

      const models = upsertProviderModels(db, provider.id, discovered);
      logger.info(
        'providers',
        `Fetched ${discovered.length} model(s) for "${provider.name}" (${provider.provider_type}) from ${candidateUrl}`,
      );
      return { discovered, models, sourceUrl: candidateUrl };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      logger.warn('providers', `Model discovery attempt failed at ${candidateUrl}: ${lastError.message}`);
    }
  }

  throw new Error(
    `Could not fetch models from ${provider.name} (${provider.base_url}): ${lastError?.message || 'connection failed'}`,
  );
}
