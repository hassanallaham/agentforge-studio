import OpenAI from 'openai';
import type { SQLiteDatabase } from '../db/database.ts';
import { TeamRunner, type ExecutionContextOptions } from '../engine/TeamRunner.ts';
import { FakeLLMClient } from '../llm/FakeLLMClient.ts';
import { Agent } from '../models/Agent.ts';
import type { LLMClientLike, TeamMode, ToolInstance } from '../types.ts';
import { decryptSecret } from '../utils/crypto.ts';
import { createManageMemoryTool, retrieveRelevantMemories } from './memoryService.ts';
import { createLoadSkillTool, listSkillsForAgent, matchTriggeredSkills } from './skillService.ts';

interface MemberRow {
  id: string;
  name: string;
  description: string;
  provider_id: string;
  model: string;
  reasoning_mode: string;
  system_prompt_template: string;
  temperature: number;
  step_order: number;
  is_supervisor: number;
  provider_type: string;
  base_url: string;
  api_key_encrypted: string | null;
}

interface TeamRow {
  id: string;
  name: string;
  mode: TeamMode;
  max_total_turns: number;
  max_recursion_depth: number;
}

export function createLLMClientForProvider(provider: {
  provider_type: string;
  base_url: string;
  api_key_encrypted?: string | null;
}): LLMClientLike {
  if (provider.provider_type === 'fake' || provider.base_url === 'fake://local') {
    return new FakeLLMClient();
  }

  const decryptedKey = decryptSecret(provider.api_key_encrypted);
  return new OpenAI({
    baseURL: provider.base_url,
    apiKey: decryptedKey || process.env.OPENAI_API_KEY || 'not-needed',
  }) as unknown as LLMClientLike;
}

export function buildTeamRunnerFromDb(
  db: SQLiteDatabase,
  teamId: string,
  loadedToolsMap: Map<string, ToolInstance>,
  options?: {
    clientOverride?: LLMClientLike;
    sessionId?: string | null;
    userPrompt?: string;
  },
): { runner: TeamRunner; runOptions: ExecutionContextOptions; team: TeamRow } {
  const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as TeamRow | undefined;
  if (!team) {
    throw new Error(`Team "${teamId}" not found.`);
  }

  const members = db
    .prepare(
      `
      SELECT a.*, tm.step_order, tm.is_supervisor, p.provider_type, p.base_url, p.api_key_encrypted
      FROM team_members tm
      JOIN agents a ON a.id = tm.agent_id
      JOIN providers p ON p.id = a.provider_id
      WHERE tm.team_id = ?
      ORDER BY tm.step_order ASC
    `,
    )
    .all(teamId) as MemberRow[];

  if (members.length === 0) {
    throw new Error(`Team "${teamId}" has no agents.`);
  }

  const toolQuery = db.prepare(
    `
    SELECT at.tool_id FROM agent_tools at
    JOIN tools t ON t.id = at.tool_id
    WHERE at.agent_id = ? AND t.is_active = 1
  `,
  );

  let supervisorId: string | null = null;
  const agents = members.map((row) => {
    if (row.is_supervisor) supervisorId = row.id;

    const toolRows = toolQuery.all(row.id) as Array<{ tool_id: string }>;
    const tools = toolRows
      .map((r) => loadedToolsMap.get(r.tool_id))
      .filter((t): t is ToolInstance => Boolean(t));

    // Attach persistent per-agent memory tool
    tools.push(
      createManageMemoryTool(db, {
        agentId: row.id,
        teamId: team.id,
        sessionId: options?.sessionId ?? null,
      }),
    );

    // Retrieve relevant memories and enabled skills for this agent
    const memories = retrieveRelevantMemories(db, {
      agentId: row.id,
      query: options?.userPrompt ?? '',
      teamId: team.id,
      sessionId: options?.sessionId ?? null,
      limit: 6,
    });

    const assignedSkills = listSkillsForAgent(db, row.id);
    const matchedSkills = matchTriggeredSkills(assignedSkills, options?.userPrompt ?? '');
    if (assignedSkills.length > 0) {
      tools.push(createLoadSkillTool(assignedSkills));
    }

    const llmClient =
      options?.clientOverride ??
      createLLMClientForProvider({
        provider_type: row.provider_type,
        base_url: row.base_url,
        api_key_encrypted: row.api_key_encrypted,
      });

    return new Agent({
      id: row.id,
      name: row.name,
      description: row.description,
      model: row.model,
      providerType: row.provider_type,
      reasoningMode: row.reasoning_mode,
      systemPromptTemplate: row.system_prompt_template,
      temperature: row.temperature ?? 0.7,
      tools,
      memories,
      skills: matchedSkills,
      llmClient,
    });
  });

  const runner = new TeamRunner({ mode: team.mode, agents, supervisorId });
  return {
    team,
    runner,
    runOptions: {
      maxTotalTurns: team.max_total_turns,
      maxRecursionDepth: team.max_recursion_depth,
    },
  };
}
