import type { SQLiteDatabase } from '../db/database.ts';
import type { ToolInstance } from '../types.ts';

export function seedDefaultWorkspace(
  db: SQLiteDatabase,
  loadedToolsMap: Map<string, ToolInstance>,
): void {
  const existingProviders = db.prepare('SELECT COUNT(*) as cnt FROM providers').get() as { cnt: number };
  if (existingProviders.cnt > 0) {
    return;
  }

  const seedTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO providers (id, name, provider_type, base_url, api_key_encrypted)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('prov_fake_studio', 'Fake LLM Simulator (Dev)', 'fake', 'fake://local', '');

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
  });

  seedTx();
}
