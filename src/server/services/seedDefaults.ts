import type { SQLiteDatabase } from '../db/database.ts';
import type { ToolInstance } from '../types.ts';
import { upsertProviderModels } from './providerModelDiscovery.ts';

function seedDefaultProvidersAndModels(db: SQLiteDatabase): void {
  const alreadySeededDefaults = db
    .prepare(`SELECT value FROM workspace_meta WHERE key = 'seeded_default_providers_v2'`)
    .get() as { value: string } | undefined;

  if (alreadySeededDefaults) {
    return;
  }

  const insertProvider = db.prepare(
    `INSERT OR IGNORE INTO providers (id, name, provider_type, base_url, api_key_encrypted)
     VALUES (?, ?, ?, ?, ?)`,
  );

  insertProvider.run('prov_fake_studio', 'Fake LLM Simulator (Dev)', 'fake', 'fake://local', '');
  insertProvider.run('prov_lm_studio', 'LM Studio (Local)', 'lmstudio', 'http://localhost:1234/v1', '');
  insertProvider.run('prov_llama_cpp', 'llama.cpp Server', 'llamacpp', 'http://localhost:8080/v1', '');
  insertProvider.run('prov_ollama', 'Ollama (Local)', 'ollama', 'http://localhost:11434/v1', '');

  upsertProviderModels(db, 'prov_fake_studio', [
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
  ]);

  db.prepare(
    `INSERT OR REPLACE INTO workspace_meta (key, value) VALUES ('seeded_default_providers_v2', '1')`,
  ).run();
}

function seedDefaultSession(db: SQLiteDatabase): void {
  const alreadySeededSession = db
    .prepare(`SELECT value FROM workspace_meta WHERE key = 'seeded_default_session_v2'`)
    .get() as { value: string } | undefined;

  if (alreadySeededSession) {
    return;
  }

  const existingSessions = db.prepare('SELECT COUNT(*) as cnt FROM sessions').get() as { cnt: number };
  const executiveTeam = db
    .prepare(`SELECT id FROM teams WHERE id = 'team_executive_squad'`)
    .get() as { id: string } | undefined;

  if (existingSessions.cnt === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO sessions (id, title, team_id, description, status)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      'sess_executive_default',
      'Executive Cost & Weather Brief',
      executiveTeam ? executiveTeam.id : null,
      'Default workspace session for hierarchical multi-agent analysis.',
      'active',
    );
  }

  db.prepare(
    `INSERT OR REPLACE INTO workspace_meta (key, value) VALUES ('seeded_default_session_v2', '1')`,
  ).run();
}

export function seedDefaultWorkspace(
  db: SQLiteDatabase,
  loadedToolsMap: Map<string, ToolInstance>,
): void {
  const tx = db.transaction(() => {
    seedDefaultProvidersAndModels(db);

    const existingAgents = db.prepare('SELECT COUNT(*) as cnt FROM agents').get() as { cnt: number };
    if (existingAgents.cnt === 0) {
      const insertAgent = db.prepare(
        `INSERT INTO agents (id, name, description, provider_id, model, reasoning_mode, system_prompt_template, temperature)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      const insertAgentTool = db.prepare(
        `INSERT OR IGNORE INTO agent_tools (agent_id, tool_id) VALUES (?, ?)`,
      );

      insertAgent.run(
        'project_manager',
        'Project Manager',
        'Breaks down objectives, delegates subtasks to specialists, and synthesizes executive answers.',
        'prov_fake_studio',
        'fake-orchestrator-v1',
        'default',
        'You are {{AGENT_NAME}}, a crisp technical project manager focused on clarity and accurate delegation.',
        0.5,
      );

      insertAgent.run(
        'math_analyst',
        'Math Analyst',
        'Performs exact arithmetic calculations and cost breakdowns using calculate_math.',
        'prov_fake_studio',
        'fake-analyst-v1',
        'default',
        'You are {{AGENT_NAME}}, an analytical specialist. Always verify calculations with your tools before reporting.',
        0.2,
      );

      insertAgent.run(
        'ops_engineer',
        'Ops Engineer',
        'Inspects host diagnostics and runs shell commands subject to human approval.',
        'prov_fake_studio',
        'fake-ops-v1',
        'default',
        'You are {{AGENT_NAME}}, a cautious infrastructure engineer who checks system state cleanly.',
        0.3,
      );

      insertAgent.run(
        'field_researcher',
        'Field Researcher',
        'Gathers city weather conditions and records structured summaries into shared notes.',
        'prov_fake_studio',
        'fake-research-v1',
        'default',
        'You are {{AGENT_NAME}}, a thorough researcher collecting environmental context and notes.',
        0.6,
      );

      if (loadedToolsMap.has('tool_calculate_math')) {
        insertAgentTool.run('math_analyst', 'tool_calculate_math');
      }
      if (loadedToolsMap.has('tool_execute_bash')) {
        insertAgentTool.run('ops_engineer', 'tool_execute_bash');
      }
      if (loadedToolsMap.has('tool_get_weather')) {
        insertAgentTool.run('field_researcher', 'tool_get_weather');
      }
      if (loadedToolsMap.has('tool_manage_notes')) {
        insertAgentTool.run('field_researcher', 'tool_manage_notes');
        insertAgentTool.run('project_manager', 'tool_manage_notes');
      }

      const insertTeam = db.prepare(
        `INSERT INTO teams (id, name, description, mode, max_total_turns, max_recursion_depth)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const insertMember = db.prepare(
        `INSERT INTO team_members (team_id, agent_id, step_order, is_supervisor)
         VALUES (?, ?, ?, ?)`,
      );

      // 1. Hierarchical Squad
      insertTeam.run(
        'team_executive_squad',
        'Executive Analysis Squad',
        'Project Manager delegates arithmetic and field research to specialized workers.',
        'hierarchical',
        20,
        4,
      );
      insertMember.run('team_executive_squad', 'project_manager', 0, 1);
      insertMember.run('team_executive_squad', 'math_analyst', 1, 0);
      insertMember.run('team_executive_squad', 'field_researcher', 2, 0);

      // 2. Sequential Pipeline
      insertTeam.run(
        'team_delivery_pipeline',
        'Research-to-Brief Pipeline',
        'Linear handoff from Field Researcher to Math Analyst to Project Manager.',
        'sequential',
        20,
        4,
      );
      insertMember.run('team_delivery_pipeline', 'field_researcher', 0, 0);
      insertMember.run('team_delivery_pipeline', 'math_analyst', 1, 0);
      insertMember.run('team_delivery_pipeline', 'project_manager', 2, 0);

      // 3. Autonomous Peer Group
      insertTeam.run(
        'team_autonomous_council',
        'Autonomous Operations Council',
        'Leaderless peer chat across Researcher, Analyst, and Ops Engineer.',
        'autonomous',
        20,
        4,
      );
      insertMember.run('team_autonomous_council', 'field_researcher', 0, 0);
      insertMember.run('team_autonomous_council', 'math_analyst', 1, 0);
      insertMember.run('team_autonomous_council', 'ops_engineer', 2, 0);
    }

    seedDefaultSession(db);
  });

  tx();
}
