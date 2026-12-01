import crypto from 'node:crypto';
import { BaseTool } from '../../tools/BaseTool.js';
import type { SQLiteDatabase } from '../db/database.ts';
import type { AgentMemoryRecord, MemoryScope, MemoryType, ToolInstance } from '../types.ts';

function buildSafeFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .toLowerCase()
    .split(/[^a-z0-9_]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 12);

  if (tokens.length === 0) return null;
  // Prefix matching per token joined with OR for broad recall without FTS syntax errors
  return tokens.map((t) => `"${t}"*`).join(' OR ');
}

export function listAgentMemories(
  db: SQLiteDatabase,
  options: {
    agentId?: string;
    scope?: MemoryScope;
    memoryType?: MemoryType;
    search?: string;
    limit?: number;
  } = {},
): AgentMemoryRecord[] {
  const { agentId, scope, memoryType, search, limit = 100 } = options;
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (agentId) {
    conditions.push('m.agent_id = ?');
    params.push(agentId);
  }
  if (scope) {
    conditions.push('m.scope = ?');
    params.push(scope);
  }
  if (memoryType) {
    conditions.push('m.memory_type = ?');
    params.push(memoryType);
  }

  const trimmedSearch = search?.trim();
  if (trimmedSearch) {
    const ftsQuery = buildSafeFtsQuery(trimmedSearch);
    if (ftsQuery) {
      conditions.push(
        '(m.id IN (SELECT memory_id FROM agent_memories_fts WHERE agent_memories_fts MATCH ?) OR LOWER(m.content) LIKE ?)',
      );
      params.push(ftsQuery, `%${trimmedSearch.toLowerCase()}%`);
    } else {
      conditions.push('LOWER(m.content) LIKE ?');
      params.push(`%${trimmedSearch.toLowerCase()}%`);
    }
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT m.*
       FROM agent_memories m
       ${where}
       ORDER BY m.importance DESC, m.last_accessed_at DESC, m.created_at DESC
       LIMIT ?`,
    )
    .all(...params, limit) as AgentMemoryRecord[];
}

export function createAgentMemory(
  db: SQLiteDatabase,
  input: {
    agent_id: string;
    content: string;
    scope?: MemoryScope;
    scope_id?: string | null;
    memory_type?: MemoryType;
    importance?: number;
  },
): AgentMemoryRecord {
  const id = `mem_${crypto.randomBytes(6).toString('hex')}`;
  const scope = input.scope ?? 'global';
  const scopeId = scope === 'global' ? null : (input.scope_id ?? null);
  const memoryType = input.memory_type ?? 'fact';
  const importance = Math.max(1, Math.min(5, Math.round(input.importance ?? 3)));
  const content = input.content.trim();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO agent_memories (id, agent_id, scope, scope_id, memory_type, content, importance)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.agent_id, scope, scopeId, memoryType, content, importance);

    db.prepare(`INSERT INTO agent_memories_fts (memory_id, content) VALUES (?, ?)`).run(
      id,
      content,
    );
  });

  tx();
  return db.prepare('SELECT * FROM agent_memories WHERE id = ?').get(id) as AgentMemoryRecord;
}

export function updateAgentMemory(
  db: SQLiteDatabase,
  memoryId: string,
  patch: {
    content?: string;
    scope?: MemoryScope;
    scope_id?: string | null;
    memory_type?: MemoryType;
    importance?: number;
  },
): AgentMemoryRecord | null {
  const existing = db
    .prepare('SELECT * FROM agent_memories WHERE id = ?')
    .get(memoryId) as AgentMemoryRecord | undefined;
  if (!existing) return null;

  const nextScope = patch.scope ?? existing.scope;
  const nextScopeId =
    nextScope === 'global'
      ? null
      : patch.scope_id !== undefined
        ? patch.scope_id
        : existing.scope_id;
  const nextType = patch.memory_type ?? existing.memory_type;
  const nextImportance =
    patch.importance !== undefined
      ? Math.max(1, Math.min(5, Math.round(patch.importance)))
      : existing.importance;
  const nextContent = patch.content !== undefined ? patch.content.trim() : existing.content;

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE agent_memories
       SET content = ?, scope = ?, scope_id = ?, memory_type = ?, importance = ?
       WHERE id = ?`,
    ).run(nextContent, nextScope, nextScopeId, nextType, nextImportance, memoryId);

    if (patch.content !== undefined) {
      db.prepare('DELETE FROM agent_memories_fts WHERE memory_id = ?').run(memoryId);
      db.prepare('INSERT INTO agent_memories_fts (memory_id, content) VALUES (?, ?)').run(
        memoryId,
        nextContent,
      );
    }
  });

  tx();
  return db.prepare('SELECT * FROM agent_memories WHERE id = ?').get(memoryId) as AgentMemoryRecord;
}

export function deleteAgentMemory(db: SQLiteDatabase, memoryId: string): boolean {
  const info = db.prepare('DELETE FROM agent_memories WHERE id = ?').run(memoryId);
  return info.changes > 0;
}

export function clearAgentMemories(
  db: SQLiteDatabase,
  agentId: string,
  scope?: MemoryScope,
): number {
  const info = scope
    ? db.prepare('DELETE FROM agent_memories WHERE agent_id = ? AND scope = ?').run(agentId, scope)
    : db.prepare('DELETE FROM agent_memories WHERE agent_id = ?').run(agentId);
  return info.changes;
}

export function retrieveRelevantMemories(
  db: SQLiteDatabase,
  options: {
    agentId: string;
    query?: string;
    teamId?: string | null;
    sessionId?: string | null;
    limit?: number;
  },
): AgentMemoryRecord[] {
  const { agentId, query = '', teamId = null, sessionId = null, limit = 5 } = options;

  // Fetch candidate memories scoped cleanly to global, matching team, or matching session
  const candidates = db
    .prepare(
      `SELECT *
       FROM agent_memories
       WHERE agent_id = ?
         AND (
           scope = 'global'
           OR (scope = 'team' AND (? IS NULL OR scope_id = ? OR scope_id IS NULL))
           OR (scope = 'session' AND (? IS NOT NULL AND scope_id = ?))
         )
       ORDER BY importance DESC, last_accessed_at DESC, created_at DESC
       LIMIT 60`,
    )
    .all(agentId, teamId, teamId, sessionId, sessionId) as AgentMemoryRecord[];

  if (candidates.length === 0) return [];

  const ftsHits = new Set<string>();
  const ftsQuery = buildSafeFtsQuery(query);
  if (ftsQuery) {
    try {
      const hitRows = db
        .prepare(
          `SELECT memory_id FROM agent_memories_fts WHERE agent_memories_fts MATCH ? LIMIT 40`,
        )
        .all(ftsQuery) as Array<{ memory_id: string }>;
      for (const row of hitRows) ftsHits.add(row.memory_id);
    } catch {
      // Ignore malformed FTS edge cases gracefully
    }
  }

  const scored = candidates.map((mem) => {
    let score = mem.importance * 2;
    if (ftsHits.has(mem.id)) score += 6;
    if (mem.scope === 'session' && sessionId && mem.scope_id === sessionId) score += 4;
    if (mem.scope === 'team' && teamId && mem.scope_id === teamId) score += 2;
    return { mem, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, limit).map((s) => s.mem);

  if (selected.length > 0) {
    const touchStmt = db.prepare(
      `UPDATE agent_memories
       SET access_count = access_count + 1, last_accessed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    );
    const touchTx = db.transaction(() => {
      for (const m of selected) touchStmt.run(m.id);
    });
    touchTx();
  }

  return selected;
}

export function createManageMemoryTool(
  db: SQLiteDatabase,
  options: {
    agentId: string;
    teamId?: string | null;
    sessionId?: string | null;
  },
): ToolInstance {
  const tool = new BaseTool({
    name: 'manage_memory',
    displayName: 'Agent Memory',
    description:
      'Persist or recall long-term facts, user preferences, and lessons learned scoped to your agent persona.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['remember', 'recall', 'forget'],
          description: 'Memory operation to perform.',
        },
        content: {
          type: 'string',
          description: 'Fact, preference, or lesson to store when action is "remember".',
        },
        query: {
          type: 'string',
          description: 'Keywords to search memories when action is "recall".',
        },
        memory_type: {
          type: 'string',
          enum: ['fact', 'preference', 'lesson'],
          description: 'Category of memory (defaults to "fact").',
        },
        scope: {
          type: 'string',
          enum: ['global', 'team', 'session'],
          description: 'Retention scope (defaults to "global").',
        },
        importance: {
          type: 'number',
          minimum: 1,
          maximum: 5,
          description: 'Priority from 1 (low) to 5 (critical).',
        },
        memory_id: {
          type: 'string',
          description: 'Memory ID to delete when action is "forget".',
        },
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 15,
          description: 'Maximum memories to return on recall.',
        },
      },
      required: ['action'],
    },
  }) as unknown as ToolInstance;

  tool.execute = async (args) => {
    const action = String(args.action || '');
    if (action === 'remember') {
      const rawContent = String(args.content || '').trim();
      if (rawContent.length < 2) {
        throw new Error('Parameter "content" (at least 2 chars) is required for action "remember".');
      }
      const scope = (['global', 'team', 'session'].includes(String(args.scope))
        ? String(args.scope)
        : 'global') as MemoryScope;
      const memoryType = (['fact', 'preference', 'lesson'].includes(String(args.memory_type))
        ? String(args.memory_type)
        : 'fact') as MemoryType;
      const scopeId =
        scope === 'session'
          ? (options.sessionId ?? null)
          : scope === 'team'
            ? (options.teamId ?? null)
            : null;
      const importance =
        typeof args.importance === 'number' ? Math.max(1, Math.min(5, Math.round(args.importance))) : 3;

      const created = createAgentMemory(db, {
        agent_id: options.agentId,
        content: rawContent,
        scope,
        scope_id: scopeId,
        memory_type: memoryType,
        importance,
      });
      return `Stored memory ${created.id} [${created.memory_type}/${created.scope}]: ${created.content}`;
    }

    if (action === 'recall') {
      const query = String(args.query || args.content || '').trim();
      const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(15, args.limit)) : 5;
      const found = retrieveRelevantMemories(db, {
        agentId: options.agentId,
        query,
        teamId: options.teamId,
        sessionId: options.sessionId,
        limit,
      });
      if (found.length === 0) {
        return 'No matching memories stored yet.';
      }
      return found
        .map((m) => `- (${m.id}) [${m.memory_type}/${m.scope}/p${m.importance}] ${m.content}`)
        .join('\n');
    }

    if (action === 'forget') {
      const memoryId = String(args.memory_id || '').trim();
      if (!memoryId) {
        throw new Error('Parameter "memory_id" is required for action "forget".');
      }
      const target = db
        .prepare('SELECT agent_id FROM agent_memories WHERE id = ?')
        .get(memoryId) as { agent_id: string } | undefined;
      if (!target || target.agent_id !== options.agentId) {
        return `Memory "${memoryId}" not found for agent "${options.agentId}".`;
      }
      deleteAgentMemory(db, memoryId);
      return `Forgot memory "${memoryId}".`;
    }

    throw new Error(`Unsupported manage_memory action: "${action}"`);
  };

  return tool;
}
