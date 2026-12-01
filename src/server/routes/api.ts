import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { SQLiteDatabase } from '../db/database.ts';
import type { TeamRunner } from '../engine/TeamRunner.ts';
import {
  approvalDecisionSchema,
  createAgentSchema,
  createMemorySchema,
  createProviderModelSchema,
  createProviderSchema,
  createSessionSchema,
  createSkillSchema,
  createTeamSchema,
  formatZodError,
  memoryScopeSchema,
  memoryTypeSchema,
  runTeamSchema,
  setAgentSkillsSchema,
  updateAgentSchema,
  updateMemorySchema,
  updateProviderModelSchema,
  updateProviderSchema,
  updateSessionSchema,
  updateSkillSchema,
  updateTeamSchema,
} from '../schemas/validation.ts';
import {
  clearAgentMemories,
  createAgentMemory,
  deleteAgentMemory,
  listAgentMemories,
  updateAgentMemory,
} from '../services/memoryService.ts';
import {
  discoverAndSyncProviderModels,
  listProviderModelsFromDb,
} from '../services/providerModelDiscovery.ts';
import {
  createSkill,
  deleteSkill,
  getSkillById,
  listSkills,
  listSkillsForAgent,
  setSkillsForAgent,
  updateSkill,
} from '../services/skillService.ts';
import { buildTeamRunnerFromDb } from '../services/teamHydrator.ts';
import { syncToolsWithDatabase } from '../services/toolRegistry.ts';
import type { LLMClientLike, RunEventRecord, ToolInstance } from '../types.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/crypto.ts';
import { logger } from '../utils/logger.ts';

function slugify(str: string): string {
  const base = str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || 'item';
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createApiRouter(
  db: SQLiteDatabase,
  loadedToolsMap: Map<string, ToolInstance>,
  options?: {
    toolsDir?: string;
    clientOverride?: LLMClientLike;
    approvalTimeoutMs?: number;
  },
) {
  const router = express.Router();
  const activeRunners = new Map<string, TeamRunner>();

  // Terminal HTTP request logging middleware for all API routes
  router.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.http(req.method, req.originalUrl, res.statusCode, Date.now() - start);
    });
    next();
  });

  // Health Check
  router.get('/health', (_req: Request, res: Response) => {
    const toolsCount = (db.prepare('SELECT COUNT(*) as c FROM tools WHERE is_active = 1').get() as { c: number }).c;
    const providersCount = (db.prepare('SELECT COUNT(*) as c FROM providers').get() as { c: number }).c;
    const agentsCount = (db.prepare('SELECT COUNT(*) as c FROM agents').get() as { c: number }).c;
    const teamsCount = (db.prepare('SELECT COUNT(*) as c FROM teams').get() as { c: number }).c;
    const sessionsCount = (db.prepare('SELECT COUNT(*) as c FROM sessions').get() as { c: number }).c;
    const skillsCount = (db.prepare('SELECT COUNT(*) as c FROM skills WHERE is_active = 1').get() as { c: number }).c;
    const memoriesCount = (db.prepare('SELECT COUNT(*) as c FROM agent_memories').get() as { c: number }).c;
    res.json({
      status: 'ok',
      toolsCount,
      providersCount,
      agentsCount,
      teamsCount,
      sessionsCount,
      skillsCount,
      memoriesCount,
    });
  });

  // ===========================================================================
  // TOOLS ROUTES
  // ===========================================================================
  router.get('/tools', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM tools WHERE is_active = 1 ORDER BY name ASC')
      .all() as Array<Record<string, any>>;

    const formatted = rows.map((row) => ({
      ...row,
      requires_approval: Boolean(row.requires_approval),
      parameters_schema: safeParseJson(row.parameters_schema, {}),
    }));
    res.json(formatted);
  });

  router.get('/tools/:toolId', (req: Request, res: Response) => {
    const toolId = String(req.params.toolId);
    const row = db
      .prepare('SELECT * FROM tools WHERE id = ? AND is_active = 1')
      .get(toolId) as Record<string, any> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Tool not found.' });
    }
    res.json({
      ...row,
      requires_approval: Boolean(row.requires_approval),
      parameters_schema: safeParseJson(row.parameters_schema, {}),
    });
  });

  router.post('/tools/sync', async (_req: Request, res: Response) => {
    if (!options?.toolsDir) {
      return res.status(400).json({ error: 'toolsDir is not configured.' });
    }
    const updatedMap = await syncToolsWithDatabase(db, options.toolsDir);
    loadedToolsMap.clear();
    for (const [k, v] of updatedMap.entries()) {
      loadedToolsMap.set(k, v);
    }
    logger.info('tools', `Synced ${loadedToolsMap.size} tools from ${options.toolsDir}`);
    res.json({ synced: loadedToolsMap.size, toolIds: Array.from(loadedToolsMap.keys()) });
  });

  // ===========================================================================
  // PROVIDERS & PROVIDER MODELS ROUTES
  // ===========================================================================
  const formatProviderRow = (r: {
    id: string;
    name: string;
    provider_type: string;
    base_url: string;
    api_key_encrypted: string | null;
    created_at?: string;
  }) => {
    const plain = decryptSecret(r.api_key_encrypted);
    return {
      id: r.id,
      name: r.name,
      provider_type: r.provider_type,
      base_url: r.base_url,
      has_api_key: Boolean(r.api_key_encrypted),
      api_key_masked: plain ? maskSecret(plain) : '',
      created_at: r.created_at,
      models: listProviderModelsFromDb(db, r.id),
    };
  };

  router.get('/providers', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT id, name, provider_type, base_url, api_key_encrypted, created_at FROM providers ORDER BY created_at DESC')
      .all() as Array<{
      id: string;
      name: string;
      provider_type: string;
      base_url: string;
      api_key_encrypted: string | null;
      created_at: string;
    }>;

    res.json(rows.map(formatProviderRow));
  });

  router.get('/providers/:providerId', (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const row = db
      .prepare('SELECT id, name, provider_type, base_url, api_key_encrypted, created_at FROM providers WHERE id = ?')
      .get(providerId) as
      | {
          id: string;
          name: string;
          provider_type: string;
          base_url: string;
          api_key_encrypted: string | null;
          created_at: string;
        }
      | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Provider not found.' });
    }
    res.json(formatProviderRow(row));
  });

  router.post('/providers', (req: Request, res: Response) => {
    const parsed = createProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const { name, provider_type, base_url, api_key } = parsed.data;
    const id = `prov_${slugify(name)}_${crypto.randomBytes(2).toString('hex')}`;
    const encryptedKey = api_key ? encryptSecret(api_key) : '';

    db.prepare(
      `INSERT INTO providers (id, name, provider_type, base_url, api_key_encrypted)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, name, provider_type, base_url, encryptedKey);

    logger.info('providers', `Created provider "${name}" (${provider_type})`, { id });
    res.status(201).json({
      id,
      name,
      provider_type,
      base_url,
      has_api_key: Boolean(encryptedKey),
      api_key_masked: api_key ? maskSecret(api_key) : '',
      models: [],
    });
  });

  const handleUpdateProvider = (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const existing = db
      .prepare('SELECT * FROM providers WHERE id = ?')
      .get(providerId) as Record<string, any> | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    const parsed = updateProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const data = parsed.data;
    const nextName = data.name ?? existing.name;
    const nextType = data.provider_type ?? existing.provider_type;
    const nextBaseUrl = data.base_url ?? existing.base_url;
    const nextEncryptedKey =
      data.api_key !== undefined
        ? data.api_key
          ? encryptSecret(data.api_key)
          : ''
        : existing.api_key_encrypted;

    db.prepare(
      `UPDATE providers SET name = ?, provider_type = ?, base_url = ?, api_key_encrypted = ? WHERE id = ?`,
    ).run(nextName, nextType, nextBaseUrl, nextEncryptedKey, providerId);

    const updated = db
      .prepare('SELECT id, name, provider_type, base_url, api_key_encrypted, created_at FROM providers WHERE id = ?')
      .get(providerId) as any;

    logger.info('providers', `Updated provider ${providerId}`);
    res.json(formatProviderRow(updated));
  };

  router.put('/providers/:providerId', handleUpdateProvider);
  router.patch('/providers/:providerId', handleUpdateProvider);

  router.delete('/providers/:providerId', (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const existing = db.prepare('SELECT id FROM providers WHERE id = ?').get(providerId);
    if (!existing) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    const referencingAgents = db
      .prepare('SELECT COUNT(*) as cnt FROM agents WHERE provider_id = ?')
      .get(providerId) as { cnt: number };

    if (referencingAgents.cnt > 0) {
      return res.status(409).json({
        error: `Cannot delete provider: ${referencingAgents.cnt} agent(s) still depend on it.`,
      });
    }

    db.prepare('DELETE FROM providers WHERE id = ?').run(providerId);
    logger.info('providers', `Deleted provider ${providerId}`);
    res.json({ deleted: true, id: providerId });
  });

  // --- Provider Models CRUD & Live Model Discovery (LM Studio / Ollama / OpenAI-compatible) ---
  router.get('/providers/:providerId/models', (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const prov = db.prepare('SELECT id FROM providers WHERE id = ?').get(providerId);
    if (!prov) {
      return res.status(404).json({ error: 'Provider not found.' });
    }
    res.json(listProviderModelsFromDb(db, providerId));
  });

  router.post('/providers/:providerId/models', (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const prov = db.prepare('SELECT id FROM providers WHERE id = ?').get(providerId);
    if (!prov) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    const parsed = createProviderModelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const { model_id, display_name, state, context_length, is_downloaded } = parsed.data;
    const duplicate = db
      .prepare('SELECT id FROM provider_models WHERE provider_id = ? AND model_id = ?')
      .get(providerId, model_id);
    if (duplicate) {
      return res.status(409).json({ error: `Model "${model_id}" is already registered on this provider.` });
    }

    const id = `pm_${slugify(model_id)}_${crypto.randomBytes(2).toString('hex')}`;
    const resolvedDisplayName = display_name?.trim() || model_id;

    db.prepare(
      `INSERT INTO provider_models (id, provider_id, model_id, display_name, state, context_length, is_downloaded)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, providerId, model_id, resolvedDisplayName, state, context_length ?? null, is_downloaded ? 1 : 0);

    const created = db.prepare('SELECT * FROM provider_models WHERE id = ?').get(id) as Record<string, any>;
    logger.info('providers', `Added model "${model_id}" to provider ${providerId}`);
    res.status(201).json({
      ...created,
      is_downloaded: Boolean(created.is_downloaded),
    });
  });

  const handleUpdateProviderModel = (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const modelRowId = String(req.params.modelId);
    const existing = db
      .prepare('SELECT * FROM provider_models WHERE id = ? AND provider_id = ?')
      .get(modelRowId, providerId) as Record<string, any> | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'Provider model not found.' });
    }

    const parsed = updateProviderModelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const d = parsed.data;
    const nextModelId = d.model_id ?? existing.model_id;
    const nextDisplayName = d.display_name ?? existing.display_name;
    const nextState = d.state ?? existing.state;
    const nextContext = d.context_length !== undefined ? d.context_length : existing.context_length;
    const nextDownloaded =
      d.is_downloaded !== undefined ? (d.is_downloaded ? 1 : 0) : existing.is_downloaded;

    db.prepare(
      `UPDATE provider_models
       SET model_id = ?, display_name = ?, state = ?, context_length = ?, is_downloaded = ?
       WHERE id = ? AND provider_id = ?`,
    ).run(nextModelId, nextDisplayName, nextState, nextContext, nextDownloaded, modelRowId, providerId);

    const updated = db.prepare('SELECT * FROM provider_models WHERE id = ?').get(modelRowId) as Record<string, any>;
    res.json({
      ...updated,
      is_downloaded: Boolean(updated.is_downloaded),
    });
  };

  router.put('/providers/:providerId/models/:modelId', handleUpdateProviderModel);
  router.patch('/providers/:providerId/models/:modelId', handleUpdateProviderModel);

  router.delete('/providers/:providerId/models/:modelId', (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const modelRowId = String(req.params.modelId);
    const existing = db
      .prepare('SELECT id FROM provider_models WHERE id = ? AND provider_id = ?')
      .get(modelRowId, providerId);

    if (!existing) {
      return res.status(404).json({ error: 'Provider model not found.' });
    }
    db.prepare('DELETE FROM provider_models WHERE id = ? AND provider_id = ?').run(modelRowId, providerId);
    res.json({ deleted: true, id: modelRowId });
  });

  const handleFetchProviderModels = async (req: Request, res: Response) => {
    const providerId = String(req.params.providerId);
    const provider = db
      .prepare('SELECT id, name, provider_type, base_url, api_key_encrypted FROM providers WHERE id = ?')
      .get(providerId) as
      | {
          id: string;
          name: string;
          provider_type: string;
          base_url: string;
          api_key_encrypted: string | null;
        }
      | undefined;

    if (!provider) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    try {
      const result = await discoverAndSyncProviderModels(db, provider);
      res.json({
        provider_id: provider.id,
        source_url: result.sourceUrl,
        discovered_count: result.discovered.length,
        models: result.models,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: message });
    }
  };

  router.post('/providers/:providerId/models/fetch', handleFetchProviderModels);
  router.get('/providers/:providerId/models/discover', handleFetchProviderModels);

  // ===========================================================================
  // AGENTS ROUTES
  // ===========================================================================
  const hydrateAgentResponse = (agentRow: Record<string, any>) => {
    const toolRows = db
      .prepare(
        `SELECT t.id, t.name, t.display_name, t.requires_approval
         FROM agent_tools at
         JOIN tools t ON t.id = at.tool_id
         WHERE at.agent_id = ? AND t.is_active = 1`,
      )
      .all(agentRow.id) as Array<{ id: string; name: string; display_name: string; requires_approval: number }>;

    const agentSkills = listSkillsForAgent(db, agentRow.id);
    const memCountRow = db
      .prepare('SELECT COUNT(*) as c FROM agent_memories WHERE agent_id = ?')
      .get(agentRow.id) as { c: number };

    return {
      ...agentRow,
      tool_ids: toolRows.map((t) => t.id),
      tools: toolRows.map((t) => ({
        ...t,
        requires_approval: Boolean(t.requires_approval),
      })),
      skill_ids: agentSkills.map((s) => s.id),
      skills: agentSkills.map((s) => ({
        id: s.id,
        name: s.name,
        display_name: s.display_name,
        description: s.description,
      })),
      memory_count: memCountRow.c,
    };
  };

  router.get('/agents', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT a.*, p.name as provider_name, p.provider_type
         FROM agents a
         JOIN providers p ON p.id = a.provider_id
         ORDER BY a.created_at DESC`,
      )
      .all() as Array<Record<string, any>>;

    res.json(rows.map(hydrateAgentResponse));
  });

  router.get('/agents/:agentId', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const row = db
      .prepare(
        `SELECT a.*, p.name as provider_name, p.provider_type
         FROM agents a
         JOIN providers p ON p.id = a.provider_id
         WHERE a.id = ?`,
      )
      .get(agentId) as Record<string, any> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Agent not found.' });
    }
    res.json(hydrateAgentResponse(row));
  });

  router.post('/agents', (req: Request, res: Response) => {
    const parsed = createAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const {
      name,
      description,
      provider_id,
      model,
      reasoning_mode,
      system_prompt_template,
      temperature,
      tool_ids,
      skill_ids,
    } = parsed.data;

    const providerExists = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
    if (!providerExists) {
      return res.status(404).json({ error: `Provider "${provider_id}" not found.` });
    }

    for (const toolId of tool_ids) {
      const toolExists = db.prepare('SELECT id FROM tools WHERE id = ? AND is_active = 1').get(toolId);
      if (!toolExists) {
        return res.status(400).json({ error: `Tool "${toolId}" does not exist or is inactive.` });
      }
    }

    for (const skillId of skill_ids) {
      const skillExists = db.prepare('SELECT id FROM skills WHERE id = ?').get(skillId);
      if (!skillExists) {
        return res.status(400).json({ error: `Skill "${skillId}" does not exist.` });
      }
    }

    const id = `${slugify(name)}_${crypto.randomBytes(2).toString('hex')}`;

    const insertTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO agents (id, name, description, provider_id, model, reasoning_mode, system_prompt_template, temperature)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, name, description, provider_id, model, reasoning_mode, system_prompt_template, temperature);

      const linkTool = db.prepare('INSERT INTO agent_tools (agent_id, tool_id) VALUES (?, ?)');
      for (const toolId of tool_ids) {
        linkTool.run(id, toolId);
      }

      const linkSkill = db.prepare('INSERT INTO agent_skills (agent_id, skill_id, is_enabled) VALUES (?, ?, 1)');
      for (const skillId of Array.from(new Set(skill_ids))) {
        linkSkill.run(id, skillId);
      }
    });

    insertTx();
    const created = db
      .prepare(
        `SELECT a.*, p.name as provider_name, p.provider_type
         FROM agents a JOIN providers p ON p.id = a.provider_id WHERE a.id = ?`,
      )
      .get(id) as Record<string, any>;

    logger.info('agents', `Created agent "${name}"`, { id, model });
    res.status(201).json(hydrateAgentResponse(created));
  });

  const handleUpdateAgent = (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const existing = db
      .prepare('SELECT * FROM agents WHERE id = ?')
      .get(agentId) as Record<string, any> | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'Agent not found.' });
    }

    const parsed = updateAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const data = parsed.data;
    if (data.provider_id) {
      const prov = db.prepare('SELECT id FROM providers WHERE id = ?').get(data.provider_id);
      if (!prov) {
        return res.status(404).json({ error: `Provider "${data.provider_id}" not found.` });
      }
    }

    if (data.tool_ids) {
      for (const toolId of data.tool_ids) {
        const toolExists = db.prepare('SELECT id FROM tools WHERE id = ? AND is_active = 1').get(toolId);
        if (!toolExists) {
          return res.status(400).json({ error: `Tool "${toolId}" does not exist or is inactive.` });
        }
      }
    }

    if (data.skill_ids) {
      for (const skillId of data.skill_ids) {
        const skillExists = db.prepare('SELECT id FROM skills WHERE id = ?').get(skillId);
        if (!skillExists) {
          return res.status(400).json({ error: `Skill "${skillId}" does not exist.` });
        }
      }
    }

    const updateTx = db.transaction(() => {
      db.prepare(
        `UPDATE agents
         SET name = ?, description = ?, provider_id = ?, model = ?, reasoning_mode = ?, system_prompt_template = ?, temperature = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
      ).run(
        data.name ?? existing.name,
        data.description ?? existing.description,
        data.provider_id ?? existing.provider_id,
        data.model ?? existing.model,
        data.reasoning_mode ?? existing.reasoning_mode,
        data.system_prompt_template ?? existing.system_prompt_template,
        data.temperature ?? existing.temperature,
        agentId,
      );

      if (data.tool_ids) {
        db.prepare('DELETE FROM agent_tools WHERE agent_id = ?').run(agentId);
        const linkTool = db.prepare('INSERT INTO agent_tools (agent_id, tool_id) VALUES (?, ?)');
        for (const toolId of data.tool_ids) {
          linkTool.run(agentId, toolId);
        }
      }

      if (data.skill_ids) {
        setSkillsForAgent(db, agentId, data.skill_ids);
      }
    });

    updateTx();
    const updated = db
      .prepare(
        `SELECT a.*, p.name as provider_name, p.provider_type
         FROM agents a JOIN providers p ON p.id = a.provider_id WHERE a.id = ?`,
      )
      .get(agentId) as Record<string, any>;

    logger.info('agents', `Updated agent ${agentId}`);
    res.json(hydrateAgentResponse(updated));
  };

  router.put('/agents/:agentId', handleUpdateAgent);
  router.patch('/agents/:agentId', handleUpdateAgent);

  router.delete('/agents/:agentId', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const existing = db.prepare('SELECT id FROM agents WHERE id = ?').get(agentId);
    if (!existing) {
      return res.status(404).json({ error: 'Agent not found.' });
    }
    db.prepare('DELETE FROM agents WHERE id = ?').run(agentId);
    logger.info('agents', `Deleted agent ${agentId}`);
    res.json({ deleted: true, id: agentId });
  });

  // ===========================================================================
  // AGENT MEMORIES CRUD ROUTES
  // ===========================================================================
  router.get('/memories', (req: Request, res: Response) => {
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : undefined;
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
    const rawType = typeof req.query.memoryType === 'string' ? req.query.memoryType : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;

    const scopeParsed = rawScope ? memoryScopeSchema.safeParse(rawScope) : null;
    if (scopeParsed && !scopeParsed.success) {
      return res.status(400).json({ error: 'Invalid scope filter.' });
    }
    const typeParsed = rawType ? memoryTypeSchema.safeParse(rawType) : null;
    if (typeParsed && !typeParsed.success) {
      return res.status(400).json({ error: 'Invalid memoryType filter.' });
    }

    res.json(
      listAgentMemories(db, {
        agentId,
        scope: scopeParsed?.data,
        memoryType: typeParsed?.data,
        search,
      }),
    );
  });

  router.get('/agents/:agentId/memories', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const agentExists = db.prepare('SELECT id FROM agents WHERE id = ?').get(agentId);
    if (!agentExists) {
      return res.status(404).json({ error: 'Agent not found.' });
    }

    const rawScope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
    const rawType = typeof req.query.memoryType === 'string' ? req.query.memoryType : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;

    const scopeParsed = rawScope ? memoryScopeSchema.safeParse(rawScope) : null;
    if (scopeParsed && !scopeParsed.success) {
      return res.status(400).json({ error: 'Invalid scope filter.' });
    }
    const typeParsed = rawType ? memoryTypeSchema.safeParse(rawType) : null;
    if (typeParsed && !typeParsed.success) {
      return res.status(400).json({ error: 'Invalid memoryType filter.' });
    }

    res.json(
      listAgentMemories(db, {
        agentId,
        scope: scopeParsed?.data,
        memoryType: typeParsed?.data,
        search,
      }),
    );
  });

  router.post('/agents/:agentId/memories', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const agentExists = db.prepare('SELECT id FROM agents WHERE id = ?').get(agentId);
    if (!agentExists) {
      return res.status(404).json({ error: 'Agent not found.' });
    }

    const parsed = createMemorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const created = createAgentMemory(db, {
      agent_id: agentId,
      ...parsed.data,
    });
    logger.info('memories', `Added ${created.memory_type} memory for agent ${agentId}`, {
      memoryId: created.id,
      scope: created.scope,
    });
    res.status(201).json(created);
  });

  const handleUpdateMemory = (req: Request, res: Response) => {
    const memoryId = String(req.params.memoryId);
    const parsed = updateMemorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const updated = updateAgentMemory(db, memoryId, parsed.data);
    if (!updated) {
      return res.status(404).json({ error: 'Memory not found.' });
    }
    logger.info('memories', `Updated memory ${memoryId}`);
    res.json(updated);
  };

  router.put('/memories/:memoryId', handleUpdateMemory);
  router.patch('/memories/:memoryId', handleUpdateMemory);

  router.delete('/memories/:memoryId', (req: Request, res: Response) => {
    const memoryId = String(req.params.memoryId);
    if (!deleteAgentMemory(db, memoryId)) {
      return res.status(404).json({ error: 'Memory not found.' });
    }
    logger.info('memories', `Deleted memory ${memoryId}`);
    res.json({ deleted: true, id: memoryId });
  });

  router.delete('/agents/:agentId/memories', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const agentExists = db.prepare('SELECT id FROM agents WHERE id = ?').get(agentId);
    if (!agentExists) {
      return res.status(404).json({ error: 'Agent not found.' });
    }
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
    const scopeParsed = rawScope ? memoryScopeSchema.safeParse(rawScope) : null;
    if (scopeParsed && !scopeParsed.success) {
      return res.status(400).json({ error: 'Invalid scope filter.' });
    }
    const deletedCount = clearAgentMemories(db, agentId, scopeParsed?.data);
    logger.info('memories', `Cleared ${deletedCount} memories for agent ${agentId}`);
    res.json({ deletedCount, agentId });
  });

  // ===========================================================================
  // CUSTOM SKILLS CRUD & AGENT ASSIGNMENT ROUTES
  // ===========================================================================
  router.get('/skills', (req: Request, res: Response) => {
    const activeOnly = req.query.active === 'true' || req.query.active === '1';
    res.json(listSkills(db, activeOnly));
  });

  router.get('/skills/:skillId', (req: Request, res: Response) => {
    const skill = getSkillById(db, String(req.params.skillId));
    if (!skill) {
      return res.status(404).json({ error: 'Skill not found.' });
    }
    res.json(skill);
  });

  router.post('/skills', (req: Request, res: Response) => {
    const parsed = createSkillSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    try {
      const created = createSkill(db, parsed.data);
      logger.info('skills', `Created skill "${created.display_name}" (${created.name})`, {
        id: created.id,
      });
      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(409).json({ error: msg });
    }
  });

  const handleUpdateSkill = (req: Request, res: Response) => {
    const skillId = String(req.params.skillId);
    const parsed = updateSkillSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    try {
      const updated = updateSkill(db, skillId, parsed.data);
      if (!updated) {
        return res.status(404).json({ error: 'Skill not found.' });
      }
      logger.info('skills', `Updated skill ${skillId}`);
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(409).json({ error: msg });
    }
  };

  router.put('/skills/:skillId', handleUpdateSkill);
  router.patch('/skills/:skillId', handleUpdateSkill);

  router.delete('/skills/:skillId', (req: Request, res: Response) => {
    const skillId = String(req.params.skillId);
    if (!deleteSkill(db, skillId)) {
      return res.status(404).json({ error: 'Skill not found.' });
    }
    logger.info('skills', `Deleted skill ${skillId}`);
    res.json({ deleted: true, id: skillId });
  });

  router.put('/agents/:agentId/skills', (req: Request, res: Response) => {
    const agentId = String(req.params.agentId);
    const agentRow = db
      .prepare(
        `SELECT a.*, p.name as provider_name, p.provider_type
         FROM agents a JOIN providers p ON p.id = a.provider_id WHERE a.id = ?`,
      )
      .get(agentId) as Record<string, any> | undefined;

    if (!agentRow) {
      return res.status(404).json({ error: 'Agent not found.' });
    }

    const parsed = setAgentSkillsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    for (const sid of parsed.data.skill_ids) {
      const exists = db.prepare('SELECT id FROM skills WHERE id = ?').get(sid);
      if (!exists) {
        return res.status(400).json({ error: `Skill "${sid}" does not exist.` });
      }
    }

    setSkillsForAgent(db, agentId, parsed.data.skill_ids);
    logger.info('skills', `Assigned ${parsed.data.skill_ids.length} skill(s) to ${agentId}`);
    res.json(hydrateAgentResponse(agentRow));
  });

  // ===========================================================================
  // TEAMS ROUTES
  // ===========================================================================
  const hydrateTeamResponse = (teamRow: Record<string, any>) => {
    const members = db
      .prepare(
        `SELECT tm.agent_id, tm.step_order, tm.is_supervisor, a.name as agent_name, a.description as agent_description, a.model
         FROM team_members tm
         JOIN agents a ON a.id = tm.agent_id
         WHERE tm.team_id = ?
         ORDER BY tm.step_order ASC`,
      )
      .all(teamRow.id) as Array<Record<string, any>>;

    return {
      ...teamRow,
      members: members.map((m) => ({
        ...m,
        is_supervisor: Boolean(m.is_supervisor),
      })),
    };
  };

  router.get('/teams', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM teams ORDER BY created_at DESC')
      .all() as Array<Record<string, any>>;
    res.json(rows.map(hydrateTeamResponse));
  });

  router.get('/teams/:teamId', (req: Request, res: Response) => {
    const teamId = String(req.params.teamId);
    const row = db
      .prepare('SELECT * FROM teams WHERE id = ?')
      .get(teamId) as Record<string, any> | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    res.json(hydrateTeamResponse(row));
  });

  router.post('/teams', (req: Request, res: Response) => {
    const parsed = createTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const { name, description, mode, max_total_turns, max_recursion_depth, members } = parsed.data;

    for (const member of members) {
      const exists = db.prepare('SELECT id FROM agents WHERE id = ?').get(member.agent_id);
      if (!exists) {
        return res.status(400).json({ error: `Agent "${member.agent_id}" does not exist.` });
      }
    }

    const id = `team_${slugify(name)}_${crypto.randomBytes(2).toString('hex')}`;

    const insertTeamTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO teams (id, name, description, mode, max_total_turns, max_recursion_depth)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, name, description, mode, max_total_turns, max_recursion_depth);

      const addMember = db.prepare(
        `INSERT INTO team_members (team_id, agent_id, step_order, is_supervisor)
         VALUES (?, ?, ?, ?)`,
      );

      members.forEach((m, index) => {
        addMember.run(id, m.agent_id, m.step_order ?? index, m.is_supervisor ? 1 : 0);
      });
    });

    insertTeamTx();
    const created = db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as Record<string, any>;
    logger.info('teams', `Created team "${name}" (${mode})`, { id });
    res.status(201).json(hydrateTeamResponse(created));
  });

  const handleUpdateTeam = (req: Request, res: Response) => {
    const teamId = String(req.params.teamId);
    const existing = db
      .prepare('SELECT * FROM teams WHERE id = ?')
      .get(teamId) as Record<string, any> | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Team not found.' });
    }

    const parsed = updateTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const data = parsed.data;
    const nextMode = data.mode ?? existing.mode;

    if (data.members) {
      const ids = data.members.map((m) => m.agent_id);
      if (new Set(ids).size !== ids.length) {
        return res.status(400).json({ error: 'Team cannot contain duplicate agents.' });
      }
      for (const m of data.members) {
        const exists = db.prepare('SELECT id FROM agents WHERE id = ?').get(m.agent_id);
        if (!exists) {
          return res.status(400).json({ error: `Agent "${m.agent_id}" does not exist.` });
        }
      }
      if (nextMode === 'hierarchical' && data.members.filter((m) => m.is_supervisor).length !== 1) {
        return res.status(400).json({
          error: 'Hierarchical teams must have exactly one supervisor agent.',
        });
      }
    } else if (nextMode === 'hierarchical') {
      const supCount = (
        db
          .prepare('SELECT COUNT(*) as c FROM team_members WHERE team_id = ? AND is_supervisor = 1')
          .get(teamId) as { c: number }
      ).c;
      if (supCount !== 1) {
        return res.status(400).json({
          error: 'Hierarchical teams must have exactly one supervisor agent.',
        });
      }
    }

    const updateTx = db.transaction(() => {
      db.prepare(
        `UPDATE teams
         SET name = ?, description = ?, mode = ?, max_total_turns = ?, max_recursion_depth = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
      ).run(
        data.name ?? existing.name,
        data.description ?? existing.description,
        nextMode,
        data.max_total_turns ?? existing.max_total_turns,
        data.max_recursion_depth ?? existing.max_recursion_depth,
        teamId,
      );

      if (data.members) {
        db.prepare('DELETE FROM team_members WHERE team_id = ?').run(teamId);
        const addMember = db.prepare(
          `INSERT INTO team_members (team_id, agent_id, step_order, is_supervisor)
           VALUES (?, ?, ?, ?)`,
        );
        data.members.forEach((m, index) => {
          addMember.run(teamId, m.agent_id, m.step_order ?? index, m.is_supervisor ? 1 : 0);
        });
      }
    });

    updateTx();
    const updated = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as Record<string, any>;
    logger.info('teams', `Updated team ${teamId}`);
    res.json(hydrateTeamResponse(updated));
  };

  router.put('/teams/:teamId', handleUpdateTeam);
  router.patch('/teams/:teamId', handleUpdateTeam);

  router.delete('/teams/:teamId', (req: Request, res: Response) => {
    const teamId = String(req.params.teamId);
    const existing = db.prepare('SELECT id FROM teams WHERE id = ?').get(teamId);
    if (!existing) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
    logger.info('teams', `Deleted team ${teamId}`);
    res.json({ deleted: true, id: teamId });
  });

  // ===========================================================================
  // SESSIONS CRUD ROUTES
  // ===========================================================================
  const sessionSelectSql = `
    SELECT
      s.*,
      t.name as team_name,
      t.mode as team_mode,
      (SELECT COUNT(*) FROM team_runs r WHERE r.session_id = s.id) as run_count,
      (SELECT r.status FROM team_runs r WHERE r.session_id = s.id ORDER BY r.started_at DESC LIMIT 1) as last_run_status,
      (SELECT r.started_at FROM team_runs r WHERE r.session_id = s.id ORDER BY r.started_at DESC LIMIT 1) as last_run_at
    FROM sessions s
    JOIN teams t ON t.id = s.team_id
  `;

  router.get('/sessions', (req: Request, res: Response) => {
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : null;
    const rows = teamId
      ? db.prepare(`${sessionSelectSql} WHERE s.team_id = ? ORDER BY s.updated_at DESC, s.created_at DESC`).all(teamId)
      : db.prepare(`${sessionSelectSql} ORDER BY s.updated_at DESC, s.created_at DESC`).all();
    res.json(rows);
  });

  router.get('/sessions/:sessionId', (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId);
    const session = db
      .prepare(`${sessionSelectSql} WHERE s.id = ?`)
      .get(sessionId) as Record<string, any> | undefined;
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    const runs = db
      .prepare(
        `SELECT r.id, r.team_id, r.session_id, t.name as team_name, t.mode as team_mode, r.user_prompt, r.status, r.final_output, r.total_turns_used, r.started_at, r.completed_at
         FROM team_runs r
         JOIN teams t ON t.id = r.team_id
         WHERE r.session_id = ?
         ORDER BY r.started_at DESC`,
      )
      .all(sessionId);

    res.json({ ...session, runs });
  });

  router.post('/sessions', (req: Request, res: Response) => {
    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const { title, team_id, description, status } = parsed.data;
    const teamExists = db.prepare('SELECT id FROM teams WHERE id = ?').get(team_id);
    if (!teamExists) {
      return res.status(404).json({ error: `Team "${team_id}" not found.` });
    }

    const id = `sess_${slugify(title)}_${crypto.randomBytes(2).toString('hex')}`;
    db.prepare(
      `INSERT INTO sessions (id, title, team_id, description, status)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, title, team_id, description, status);

    const created = db.prepare(`${sessionSelectSql} WHERE s.id = ?`).get(id);
    logger.info('sessions', `Created session "${title}"`, { id, team_id });
    res.status(201).json(created);
  });

  const handleUpdateSession = (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId);
    const existing = db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(sessionId) as Record<string, any> | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Session not found.' });
    }

    const parsed = updateSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const data = parsed.data;
    if (data.team_id) {
      const teamExists = db.prepare('SELECT id FROM teams WHERE id = ?').get(data.team_id);
      if (!teamExists) {
        return res.status(404).json({ error: `Team "${data.team_id}" not found.` });
      }
    }

    db.prepare(
      `UPDATE sessions
       SET title = ?, team_id = ?, description = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      data.title ?? existing.title,
      data.team_id ?? existing.team_id,
      data.description ?? existing.description,
      data.status ?? existing.status,
      sessionId,
    );

    const updated = db.prepare(`${sessionSelectSql} WHERE s.id = ?`).get(sessionId);
    logger.info('sessions', `Updated session ${sessionId}`);
    res.json(updated);
  };

  router.put('/sessions/:sessionId', handleUpdateSession);
  router.patch('/sessions/:sessionId', handleUpdateSession);

  router.delete('/sessions/:sessionId', (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId);
    const existing = db.prepare('SELECT id FROM sessions WHERE id = ?').get(sessionId);
    if (!existing) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    logger.info('sessions', `Deleted session ${sessionId}`);
    res.json({ deleted: true, id: sessionId });
  });

  // ===========================================================================
  // TEAM EXECUTION (SSE) + HITL APPROVALS + CANCELLATION
  // ===========================================================================
  router.post('/teams/:teamId/run', async (req: Request, res: Response) => {
    const teamId = String(req.params.teamId);
    const parsed = runTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const { prompt, session_id, max_total_turns, max_recursion_depth } = parsed.data;

    if (session_id) {
      const sessExists = db.prepare('SELECT id FROM sessions WHERE id = ?').get(session_id);
      if (!sessExists) {
        return res.status(404).json({ error: `Session "${session_id}" not found.` });
      }
    }

    let built: ReturnType<typeof buildTeamRunnerFromDb>;
    try {
      built = buildTeamRunnerFromDb(db, teamId, loadedToolsMap, {
        clientOverride: options?.clientOverride,
        sessionId: session_id ?? null,
        userPrompt: prompt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(404).json({ error: msg });
    }

    const { runner, runOptions } = built;
    const effectiveOptions = {
      ...runOptions,
      ...(max_total_turns !== undefined ? { maxTotalTurns: max_total_turns } : {}),
      ...(max_recursion_depth !== undefined ? { maxRecursionDepth: max_recursion_depth } : {}),
      ...(options?.approvalTimeoutMs !== undefined
        ? { approvalTimeoutMs: options.approvalTimeoutMs }
        : {}),
    };

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 15000);

    let currentRunId: string | null = null;
    const eventsLog: RunEventRecord[] = [];
    let cancelledByClient = false;

    const recordEvent = (event: string, data: Record<string, unknown>) => {
      // Compact streamed tokens per executionId without merging tokens from parallel agents!
      if (event === 'agent:token' || event === 'agent:reasoning_token') {
        const execId = data.executionId;
        for (let idx = eventsLog.length - 1; idx >= 0; idx--) {
          const prev = eventsLog[idx];
          if (execId && prev.data.executionId === execId) {
            if (prev.event === event) {
              prev.data.token = String(prev.data.token || '') + String(data.token || '');
              return;
            }
            if (prev.event === 'agent:tool_call' || prev.event === 'agent:ask' || prev.event === 'agent:complete') {
              break;
            }
          } else if (!execId && prev.event === event && prev.data.agentId === data.agentId) {
            prev.data.token = String(prev.data.token || '') + String(data.token || '');
            return;
          }
        }
      }
      eventsLog.push({ event, timestamp: Date.now(), data });
    };

    runner.on('team:started', ({ runId, mode }) => {
      currentRunId = runId;
      activeRunners.set(runId, runner);
      db.prepare(
        'INSERT INTO team_runs (id, team_id, session_id, user_prompt, status) VALUES (?, ?, ?, ?, ?)',
      ).run(runId, teamId, session_id ?? null, prompt, 'running');
      if (session_id) {
        db.prepare('UPDATE sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(session_id);
      }
      const payload = { runId, teamId, sessionId: session_id ?? null, mode };
      recordEvent('team:started', payload);
      logger.runEvent(runId, 'team:started', payload);
      sendEvent('team:started', payload);
    });

    const streamEvents = [
      'agent:start',
      'agent:reasoning_token',
      'agent:token',
      'agent:tool_call',
      'agent:ask',
      'agent:reply',
      'agent:handoff',
      'agent:complete',
      'chat:message',
      'agent:warning',
      'agent:approval_required',
      'agent:approval_denied',
      'team:complete',
    ];

    for (const ev of streamEvents) {
      runner.on(ev, (payload: Record<string, unknown>) => {
        recordEvent(ev, payload);
        if (currentRunId && ev !== 'agent:token' && ev !== 'agent:reasoning_token') {
          logger.runEvent(currentRunId, ev, payload);
        }
        sendEvent(ev, payload);
      });
    }

    res.on('close', () => {
      clearInterval(heartbeat);
      if (!res.writableEnded && currentRunId && activeRunners.has(currentRunId)) {
        cancelledByClient = true;
        runner.activeContext?.abortController.abort();
        activeRunners.delete(currentRunId);
        logger.warn('run', `Client disconnected during active run ${currentRunId}`);
      }
    });

    try {
      const finalOutput = await runner.run(prompt, effectiveOptions);
      if (currentRunId) {
        const turnsUsed =
          (eventsLog.find((e) => e.event === 'team:complete')?.data.totalTurns as number) ?? 0;
        db.prepare(
          `UPDATE team_runs
           SET status = 'completed', final_output = ?, total_turns_used = ?, events_log = ?, completed_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
        ).run(finalOutput, turnsUsed, JSON.stringify(eventsLog), currentRunId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isAborted = cancelledByClient || msg.toLowerCase().includes('abort');
      const status = isAborted ? 'cancelled' : 'failed';
      recordEvent('team:error', { message: msg });
      if (currentRunId) {
        logger.runEvent(currentRunId, 'team:error', { message: msg });
      }
      sendEvent('team:error', { message: msg });
      if (currentRunId) {
        db.prepare(
          `UPDATE team_runs
           SET status = ?, final_output = ?, events_log = ?, completed_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
        ).run(status, msg, JSON.stringify(eventsLog), currentRunId);
      }
    } finally {
      clearInterval(heartbeat);
      if (currentRunId) activeRunners.delete(currentRunId);
      if (!res.writableEnded) res.end();
    }
  });

  const handleApprovalDecision = (req: Request, res: Response) => {
    const runId = String(req.params.runId);
    const parsed = approvalDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: formatZodError(parsed.error) });
    }

    const approvalId = req.params.approvalId ? String(req.params.approvalId) : parsed.data.approvalId;
    if (!approvalId) {
      return res.status(400).json({ error: 'approvalId is required.' });
    }

    const runner = activeRunners.get(runId);
    if (!runner?.activeContext) {
      return res.status(404).json({ error: 'Active run not found or already finished.' });
    }

    const resolved = runner.activeContext.resolveApproval(approvalId, {
      approved: parsed.data.approved,
      feedback: parsed.data.feedback,
    });

    if (!resolved) {
      return res.status(404).json({ error: 'Approval request not found or expired.' });
    }

    logger.info(
      'hitl',
      `Approval ${approvalId.slice(0, 8)} ${parsed.data.approved ? 'APPROVED' : 'DENIED'}`,
      { runId: runId.slice(0, 8) },
    );
    res.json({ status: 'resolved', approved: parsed.data.approved, approvalId });
  };

  router.post('/runs/:runId/approvals/:approvalId', handleApprovalDecision);
  router.post('/runs/:runId/approve', handleApprovalDecision);

  router.post('/runs/:runId/cancel', (req: Request, res: Response) => {
    const runId = String(req.params.runId);
    const runner = activeRunners.get(runId);
    if (!runner?.activeContext) {
      return res.status(404).json({ error: 'Run not active.' });
    }

    runner.activeContext.abortController.abort();
    activeRunners.delete(runId);
    db.prepare(
      `UPDATE team_runs SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP WHERE id = ?`,
    ).run(runId);
    logger.warn('run', `Cancelled active run ${runId}`);
    res.json({ status: 'cancelled', runId });
  });

  // ===========================================================================
  // RUN HISTORY & REPLAY ROUTES
  // ===========================================================================
  router.get('/runs', (req: Request, res: Response) => {
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : null;
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (teamId) {
      conditions.push('r.team_id = ?');
      params.push(teamId);
    }
    if (sessionId) {
      conditions.push('r.session_id = ?');
      params.push(sessionId);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const query = `
      SELECT r.id, r.team_id, r.session_id, t.name as team_name, t.mode as team_mode, r.user_prompt, r.status, r.final_output, r.total_turns_used, r.started_at, r.completed_at
      FROM team_runs r
      JOIN teams t ON t.id = r.team_id
      ${whereClause}
      ORDER BY r.started_at DESC
      LIMIT 50
    `;

    const rows = db.prepare(query).all(...params);
    res.json(rows);
  });

  router.get('/runs/:runId', (req: Request, res: Response) => {
    const runId = String(req.params.runId);
    const row = db
      .prepare(
        `SELECT r.*, t.name as team_name, t.mode as team_mode
         FROM team_runs r
         JOIN teams t ON t.id = r.team_id
         WHERE r.id = ?`,
      )
      .get(runId) as Record<string, any> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Run not found.' });
    }

    res.json({
      ...row,
      events_log: safeParseJson<RunEventRecord[]>(row.events_log, []),
    });
  });

  router.delete('/runs/:runId', (req: Request, res: Response) => {
    const runId = String(req.params.runId);
    const existing = db.prepare('SELECT id FROM team_runs WHERE id = ?').get(runId);
    if (!existing) {
      return res.status(404).json({ error: 'Run not found.' });
    }
    db.prepare('DELETE FROM team_runs WHERE id = ?').run(runId);
    logger.info('runs', `Deleted run ${runId}`);
    res.json({ deleted: true, id: runId });
  });

  return router;
}
