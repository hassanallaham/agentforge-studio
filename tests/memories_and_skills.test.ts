import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.ts';
import { FakeLLMClient } from '../src/server/llm/FakeLLMClient.ts';
import { Agent } from '../src/server/models/Agent.ts';
import { createMemorySchema, createSkillSchema } from '../src/server/schemas/validation.ts';
import {
  createAgentMemory,
  createManageMemoryTool,
  retrieveRelevantMemories,
} from '../src/server/services/memoryService.ts';
import {
  createLoadSkillTool,
  createSkill,
  matchTriggeredSkills,
} from '../src/server/services/skillService.ts';

function parseSSEFrames(raw: string): Array<{ event: string; data: any }> {
  const frames = raw.split('\n\n').filter(Boolean);
  const parsed: Array<{ event: string; data: any }> = [];
  for (const frame of frames) {
    const ev = frame.match(/^event:\s*(.+)$/m);
    const data = frame.match(/^data:\s*(.+)$/m);
    if (ev && data) {
      parsed.push({ event: ev[1].trim(), data: JSON.parse(data[1]) });
    }
  }
  return parsed;
}

describe('Agent Memories, Custom Skills & Testing Skill Suite', () => {
  let server: http.Server;
  let baseUrl: string;
  let db: any;

  before(async () => {
    const initialized = await createApp({
      dbPath: ':memory:',
      toolsDir: path.resolve('src/tools'),
      seed: true,
    });
    db = initialized.db;
    server = http.createServer(initialized.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db?.close();
  });

  it('validates memory and skill Zod schemas', () => {
    assert.equal(
      createMemorySchema.safeParse({
        content: 'Always verify tax calculations cleanly.',
        scope: 'global',
        memory_type: 'lesson',
        importance: 5,
      }).success,
      true,
    );
    assert.equal(createMemorySchema.safeParse({ content: 'a' }).success, false);
    assert.equal(createMemorySchema.safeParse({ content: 'Valid', importance: 9 }).success, false);

    assert.equal(
      createSkillSchema.safeParse({
        name: 'api_contract_testing',
        display_name: 'API Contract Testing',
        description: 'Validates REST routes and schema rejections.',
        instructions: 'Run happy-path and 400/404 validation assertions.',
        recommended_tools: ['tool_execute_bash'],
        trigger_keywords: ['api', 'contract', 'test'],
      }).success,
      true,
    );
    assert.equal(
      createSkillSchema.safeParse({
        name: 'bad slug!',
        display_name: 'Bad',
        description: 'Too short',
        instructions: 'short',
      }).success,
      false,
    );
  });

  it('pre-seeds Software Testing & QA Verification skill and starter memories', async () => {
    const skills = await fetch(`${baseUrl}/api/skills`).then((r) => r.json());
    const testingSkill = skills.find((s: any) => s.id === 'skill_testing_qa');
    assert.ok(testingSkill, 'Expected skill_testing_qa to be pre-seeded');
    assert.equal(testingSkill.name, 'testing_qa');
    assert.equal(testingSkill.is_active, true);
    assert.ok(testingSkill.trigger_keywords.includes('test'));
    assert.match(testingSkill.instructions, /Arrange-Act-Assert/);

    const pm = await fetch(`${baseUrl}/api/agents/project_manager`).then((r) => r.json());
    assert.ok(pm.skill_ids.includes('skill_testing_qa'));
    assert.ok(pm.memory_count >= 1);

    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.ok(health.skillsCount >= 4);
    assert.ok(health.memoriesCount >= 3);
  });

  it('supports full REST CRUD + FTS5 recall for agent memories', async () => {
    // 404 for unknown agent
    const badAgentRes = await fetch(`${baseUrl}/api/agents/nonexistent/memories`);
    assert.equal(badAgentRes.status, 404);

    // Create global and session-scoped memories for math_analyst
    const mem1Res = await fetch(`${baseUrl}/api/agents/math_analyst/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'Kubernetes node quota pricing tier shifts at 25 clusters.',
        scope: 'global',
        memory_type: 'fact',
        importance: 5,
      }),
    });
    assert.equal(mem1Res.status, 201);
    const mem1 = await mem1Res.json();

    const mem2Res = await fetch(`${baseUrl}/api/agents/math_analyst/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'Session rule: format EUR currency alongside USD totals.',
        scope: 'session',
        scope_id: 'sess_custom_123',
        memory_type: 'preference',
        importance: 4,
      }),
    });
    assert.equal(mem2Res.status, 201);
    const mem2 = await mem2Res.json();

    // Global + FTS search returns mem1
    const searchRes = await fetch(
      `${baseUrl}/api/agents/math_analyst/memories?search=Kubernetes`,
    ).then((r) => r.json());
    assert.ok(searchRes.some((m: any) => m.id === mem1.id));
    assert.ok(!searchRes.some((m: any) => m.id === mem2.id));

    // Scope isolation via retrieveRelevantMemories
    const recalledWrongSess = retrieveRelevantMemories(db, {
      agentId: 'math_analyst',
      query: 'Kubernetes EUR',
      sessionId: 'sess_other',
      limit: 5,
    });
    assert.ok(recalledWrongSess.some((m) => m.id === mem1.id));
    assert.ok(!recalledWrongSess.some((m) => m.id === mem2.id));

    const recalledRightSess = retrieveRelevantMemories(db, {
      agentId: 'math_analyst',
      query: 'EUR currency',
      sessionId: 'sess_custom_123',
      limit: 5,
    });
    assert.ok(recalledRightSess.some((m) => m.id === mem2.id));

    // Patch memory content & importance
    const patched = await fetch(`${baseUrl}/api/memories/${mem1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importance: 4, content: 'Kubernetes tier shifts at 30 clusters.' }),
    });
    assert.equal(patched.status, 200);
    assert.equal((await patched.json()).importance, 4);

    // Search reflects updated FTS5 index
    const updatedSearch = await fetch(
      `${baseUrl}/api/memories?agentId=math_analyst&search=30%20clusters`,
    ).then((r) => r.json());
    assert.ok(updatedSearch.some((m: any) => m.id === mem1.id));

    // Delete single memory
    assert.equal(
      (await fetch(`${baseUrl}/api/memories/${mem1.id}`, { method: 'DELETE' })).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/memories/${mem2.id}`, { method: 'DELETE' })).status,
      200,
    );
  });

  it('supports full REST CRUD + agent assignment for custom skills', async () => {
    const createRes = await fetch(`${baseUrl}/api/skills`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'mutation_testing',
        display_name: 'Mutation Testing Playbook',
        description: 'Injects boundary faults to verify assertion strength.',
        instructions: '## Steps\n1. Mutate numeric comparisons.\n2. Confirm suite fails cleanly.',
        recommended_tools: ['tool_execute_bash'],
        trigger_keywords: ['mutation', 'fault injection'],
      }),
    });
    assert.equal(createRes.status, 201);
    const skill = await createRes.json();

    // Duplicate slug -> 409 conflict
    const dupRes = await fetch(`${baseUrl}/api/skills`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'mutation_testing',
        display_name: 'Duplicate',
        description: 'Duplicate slug test',
        instructions: 'Should return 409 conflict',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Assign skill to ops_engineer via PUT /api/agents/:id/skills
    const assignRes = await fetch(`${baseUrl}/api/agents/ops_engineer/skills`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skill_ids: ['skill_testing_qa', skill.id] }),
    });
    assert.equal(assignRes.status, 200);
    const updatedOps = await assignRes.json();
    assert.ok(updatedOps.skill_ids.includes(skill.id));

    // Update skill
    const updRes = await fetch(`${baseUrl}/api/skills/${skill.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: true, description: 'Updated fault injection playbook.' }),
    });
    assert.equal(updRes.status, 200);

    // Delete skill cleans up assignment
    assert.equal(
      (await fetch(`${baseUrl}/api/skills/${skill.id}`, { method: 'DELETE' })).status,
      200,
    );
    const opsAfter = await fetch(`${baseUrl}/api/agents/ops_engineer`).then((r) => r.json());
    assert.ok(!opsAfter.skill_ids.includes(skill.id));
  });

  it('injects {{AGENT_MEMORY}} & {{AGENT_SKILLS}} and activates testing_qa on matching prompts', async () => {
    const testingSkill = createSkill(db, {
      name: 'custom_regression_qa',
      display_name: 'Regression QA',
      description: 'Verifies regression checklists cleanly.',
      instructions: 'Step 1: Verify happy path. Step 2: Verify edge errors.',
      trigger_keywords: ['regression', 'qa'],
    });
    const matched = matchTriggeredSkills([testingSkill], 'Please run a QA regression check.');
    assert.equal(matched[0].autoActivated, true);

    const mem = createAgentMemory(db, {
      agent_id: 'ops_engineer',
      content: 'Staging port is 3000.',
      memory_type: 'fact',
      scope: 'global',
      importance: 5,
    });

    const agent = new Agent({
      id: 'qa_bot',
      name: 'QA Bot',
      description: 'Verifies test assertions',
      systemPromptTemplate: 'Role: {{AGENT_NAME}}\n{{AGENT_MEMORY}}\n{{AGENT_SKILLS}}\n{{TEAM_PROTOCOL}}',
      memories: [mem],
      skills: matched,
      llmClient: new FakeLLMClient(),
    });

    const prompt = agent.buildSystemPrompt({
      mode: 'hierarchical',
      agentsMap: new Map([['qa_bot', agent]]),
      supervisorId: 'qa_bot',
    });

    assert.match(prompt, /<agent_memory>/);
    assert.match(prompt, /Staging port is 3000/);
    assert.match(prompt, /<agent_skills>/);
    assert.match(prompt, /Active Skill: Regression QA/);
    assert.match(prompt, /Step 1: Verify happy path/);

    // load_skill & manage_memory tools execute properly
    const loadSkillTool = createLoadSkillTool([testingSkill]);
    const loaded = String(await loadSkillTool.execute({ skill_name: 'custom_regression_qa' }));
    assert.match(loaded, /Skill Loaded: Regression QA/);

    const memTool = createManageMemoryTool(db, { agentId: 'ops_engineer' });
    const remembered = String(
      await memTool.execute({
        action: 'remember',
        content: 'CI coverage target is 85%.',
        memory_type: 'lesson',
        importance: 5,
      }),
    );
    assert.match(remembered, /Stored memory mem_/);

    const recalled = String(await memTool.execute({ action: 'recall', query: 'coverage' }));
    assert.match(recalled, /CI coverage target is 85%/);
  });

  it('exercises load_skill (testing_qa) and manage_memory live over SSE runs', async () => {
    // 1. Run prompt that asks the supervisor team to remember a rule and load testing_qa skill
    const sseRes = await fetch(`${baseUrl}/api/teams/team_executive_squad/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt:
          'Remember that production releases require zero failed tests, and draft a QA checklist using your testing skill.',
      }),
    });
    assert.equal(sseRes.status, 200);
    const events = parseSSEFrames(await sseRes.text());

    const toolCalls = events.filter((e) => e.event === 'agent:tool_call').map((e) => e.data);
    assert.ok(
      toolCalls.some((tc) => tc.tool === 'manage_memory'),
      'Expected supervisor or worker to persist memory via manage_memory',
    );
    assert.ok(
      toolCalls.some((tc) => tc.tool === 'load_skill' && tc.args?.skill_name === 'testing_qa'),
      'Expected worker/supervisor to invoke load_skill for testing_qa',
    );
    assert.ok(events.some((e) => e.event === 'team:complete'));
  });
});
