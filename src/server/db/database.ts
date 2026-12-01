import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type SQLiteDatabase = Database.Database;

export function initDatabase(dbPath: string = './data/agents.db'): SQLiteDatabase {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider_type TEXT NOT NULL DEFAULT 'openai',
      base_url TEXT NOT NULL,
      api_key_encrypted TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS provider_models (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      state TEXT DEFAULT 'registered',
      context_length INTEGER,
      is_downloaded INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, model_id),
      FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tools (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL,
      file_path TEXT NOT NULL,
      parameters_schema TEXT NOT NULL,
      requires_approval INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      model TEXT NOT NULL,
      reasoning_mode TEXT DEFAULT 'default',
      system_prompt_template TEXT NOT NULL,
      temperature REAL DEFAULT 0.7,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS agent_tools (
      agent_id TEXT NOT NULL,
      tool_id TEXT NOT NULL,
      PRIMARY KEY (agent_id, tool_id),
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE,
      FOREIGN KEY (tool_id) REFERENCES tools(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      mode TEXT NOT NULL CHECK (mode IN ('sequential', 'hierarchical', 'autonomous')),
      max_total_turns INTEGER DEFAULT 20,
      max_recursion_depth INTEGER DEFAULT 4,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      step_order INTEGER NOT NULL DEFAULT 0,
      is_supervisor INTEGER DEFAULT 0,
      PRIMARY KEY (team_id, agent_id),
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_id TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS team_runs (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      session_id TEXT,
      user_prompt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      final_output TEXT,
      total_turns_used INTEGER DEFAULT 0,
      events_log TEXT DEFAULT '[]',
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_memories (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'global' CHECK (scope IN ('global', 'team', 'session')),
      scope_id TEXT DEFAULT NULL,
      memory_type TEXT NOT NULL DEFAULT 'fact' CHECK (memory_type IN ('fact', 'preference', 'lesson')),
      content TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
      access_count INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_accessed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_agent_memories_agent_scope
      ON agent_memories(agent_id, scope, scope_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS agent_memories_fts USING fts5(
      memory_id UNINDEXED,
      content
    );

    CREATE TRIGGER IF NOT EXISTS trg_agent_memories_delete_fts
    AFTER DELETE ON agent_memories
    BEGIN
      DELETE FROM agent_memories_fts WHERE memory_id = OLD.id;
    END;

    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL,
      instructions TEXT NOT NULL,
      recommended_tools TEXT NOT NULL DEFAULT '[]',
      trigger_keywords TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agent_skills (
      agent_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (agent_id, skill_id),
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE,
      FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
    );
  `);

  // Safe migration for pre-existing team_runs tables missing session_id
  const runCols = db.prepare(`PRAGMA table_info(team_runs)`).all() as Array<{ name: string }>;
  if (!runCols.some((c) => c.name === 'session_id')) {
    db.exec(`ALTER TABLE team_runs ADD COLUMN session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL`);
  }

  return db;
}
