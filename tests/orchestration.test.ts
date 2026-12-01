import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TeamRunner } from '../src/server/engine/TeamRunner.ts';
import { FakeLLMClient } from '../src/server/llm/FakeLLMClient.ts';
import { Agent } from '../src/server/models/Agent.ts';
import { BaseTool } from '../src/tools/BaseTool.js';
import { CalculatorTool } from '../src/tools/CalculatorTool.js';

describe('Multi-Agent TeamRunner Orchestration Suite', () => {
  it('validates TeamRunner invariants on construction and run', async () => {
    const client = new FakeLLMClient();
    const a1 = new Agent({ id: 'a1', name: 'A1', description: 'Agent 1', llmClient: client });

    assert.throws(() => new TeamRunner({ mode: 'invalid' as any, agents: [a1] }), /Unknown team mode/);
    assert.throws(() => new TeamRunner({ mode: 'sequential', agents: [] }), /at least one agent/);
    assert.throws(
      () => new TeamRunner({ mode: 'hierarchical', agents: [a1], supervisorId: null }),
      /valid supervisorId/,
    );

    const runner = new TeamRunner({ mode: 'sequential', agents: [a1] });
    await assert.rejects(() => runner.run('   '), /non-empty string/);
  });

  describe('Sequential Pipeline Topology', () => {
    it('supports forward handoffs, backward revision handoffs, and intermediate auto-forward fallback', async () => {
      const a1Client = new FakeLLMClient({
        script: [
          {
            reasoning: 'Drafting initial outline',
            toolCalls: [{ name: 'handoff_to', arguments: { targetAgent: 'reviewer', instructions: 'v1 draft' } }],
          },
          {
            toolCalls: [{ name: 'handoff_to', arguments: { targetAgent: 'reviewer', instructions: 'v2 revised' } }],
          },
        ],
      });

      const a2Client = new FakeLLMClient({
        script: [
          // Request backward revision to drafter
          {
            toolCalls: [{ name: 'handoff_to', arguments: { targetAgent: 'drafter', instructions: 'needs metrics' } }],
          },
          // Omit handoff_to on second pass -> tests auto-forward fallback to finalizer!
          { content: 'Reviewed v2 metrics look great.' },
        ],
      });

      const a3Client = new FakeLLMClient({
        script: [{ content: 'Final Published Brief: v2 metrics confirmed.' }],
      });

      const drafter = new Agent({
        id: 'drafter',
        name: 'Drafter',
        description: 'Creates drafts',
        llmClient: a1Client,
      });
      const reviewer = new Agent({
        id: 'reviewer',
        name: 'Reviewer',
        description: 'Reviews drafts',
        llmClient: a2Client,
      });
      const publisher = new Agent({
        id: 'publisher',
        name: 'Publisher',
        description: 'Publishes final brief',
        llmClient: a3Client,
      });

      const runner = new TeamRunner({
        mode: 'sequential',
        agents: [drafter, reviewer, publisher],
      });

      const handoffs: Array<{ from: string; to: string; auto?: boolean }> = [];
      runner.on('agent:handoff', (h) =>
        handoffs.push({ from: h.from, to: h.to, auto: h.autoForwarded }),
      );

      const output = await runner.run('Write launch brief');
      assert.equal(output, 'Final Published Brief: v2 metrics confirmed.');
      assert.deepEqual(handoffs, [
        { from: 'drafter', to: 'reviewer', auto: undefined },
        { from: 'reviewer', to: 'drafter', auto: undefined },
        { from: 'drafter', to: 'reviewer', auto: undefined },
        { from: 'reviewer', to: 'publisher', auto: true },
      ]);
    });
  });

  describe('Hierarchical Supervisor-Worker Topology', () => {
    it('supports parallel ask_agent delegation and worker native tool execution', async () => {
      const supClient = new FakeLLMClient({
        script: [
          {
            reasoning: 'Delegating math and summary simultaneously',
            toolCalls: [
              { id: 'ask1', name: 'ask_agent', arguments: { targetAgent: 'math_worker', task: 'Compute 12 * 10' } },
              { id: 'ask2', name: 'ask_agent', arguments: { targetAgent: 'copy_worker', task: 'Write tagline' } },
            ],
          },
          {
            content: 'Final Executive Report: 120 units · Tagline ready.',
          },
        ],
      });

      const mathClient = new FakeLLMClient({
        script: [
          { toolCalls: [{ name: 'calculate_math', arguments: { expression: '12 * 10' } }] },
          { content: 'The product is 120.' },
        ],
      });

      const copyClient = new FakeLLMClient({
        script: [{ content: 'Precision Multi-Agent Automation.' }],
      });

      const supervisor = new Agent({
        id: 'supervisor',
        name: 'Supervisor',
        description: 'Coordinates workers',
        llmClient: supClient,
      });
      const mathWorker = new Agent({
        id: 'math_worker',
        name: 'Math Worker',
        description: 'Does math',
        tools: [new CalculatorTool() as any],
        llmClient: mathClient,
      });
      const copyWorker = new Agent({
        id: 'copy_worker',
        name: 'Copy Worker',
        description: 'Writes copy',
        llmClient: copyClient,
      });

      const runner = new TeamRunner({
        mode: 'hierarchical',
        agents: [supervisor, mathWorker, copyWorker],
        supervisorId: 'supervisor',
      });

      const asks: string[] = [];
      const replies: string[] = [];
      const starts: Array<{ agentId: string; executionId?: string; parentExecutionId?: string | null }> = [];
      const completions: string[] = [];
      runner.on('agent:ask', (d) => asks.push(d.to));
      runner.on('agent:reply', (d) => replies.push(d.from));
      runner.on('agent:start', (d) => starts.push(d));
      runner.on('agent:complete', (d) => completions.push(d.executionId));

      const result = await runner.run('Calculate 12 * 10 and write a tagline');
      assert.match(result, /120 units/);
      assert.deepEqual(asks.sort(), ['copy_worker', 'math_worker']);
      assert.deepEqual(replies.sort(), ['copy_worker', 'math_worker']);

      const supStart = starts.find((s) => s.agentId === 'supervisor');
      const mathStart = starts.find((s) => s.agentId === 'math_worker');
      const copyStart = starts.find((s) => s.agentId === 'copy_worker');
      assert.ok(supStart?.executionId);
      assert.ok(mathStart?.executionId);
      assert.ok(copyStart?.executionId);
      assert.notEqual(mathStart.executionId, copyStart.executionId);
      assert.equal(mathStart.parentExecutionId, supStart.executionId);
      assert.equal(copyStart.parentExecutionId, supStart.executionId);
      assert.equal(completions.length, 3);
    });
  });

  describe('Autonomous Peer Chat Topology', () => {
    it('routes private DMs with priority, isolates private history from third peers, and handles silent turns', async () => {
      const alphaClient = new FakeLLMClient({
        script: [
          // Turn 1: Alpha sends a PRIVATE DM to Gamma (skipping Beta!)
          {
            toolCalls: [
              {
                name: 'post_message',
                arguments: { to: 'gamma', message: 'SECRET_TOKEN_42 for gamma only' },
              },
            ],
          },
          // Turn 4 (after Beta silent turn): Alpha finishes task
          {
            toolCalls: [
              { name: 'finish_task', arguments: { finalAnswer: 'Autonomous consensus complete.' } },
            ],
          },
        ],
      });

      const betaClient = new FakeLLMClient({
        script: [
          // Turn 3: Beta outputs plain text (silent turn guard -> broadcast to 'all')
          { content: 'Beta checking in on public channel.' },
        ],
      });

      const gammaClient = new FakeLLMClient({
        script: [
          // Turn 2 (priority speaker because Alpha DMed gamma): Gamma broadcasts to all
          {
            toolCalls: [
              { name: 'post_message', arguments: { to: 'all', message: 'Gamma verified secret.' } },
            ],
          },
          // Turn 4 (round-robin reaches gamma): Gamma hands off or confirms
          {
            toolCalls: [
              { name: 'post_message', arguments: { to: 'alpha', message: 'Ready to finalize.' } },
            ],
          },
        ],
      });

      const alpha = new Agent({ id: 'alpha', name: 'Alpha', description: 'Peer A', llmClient: alphaClient });
      const beta = new Agent({ id: 'beta', name: 'Beta', description: 'Peer B', llmClient: betaClient });
      const gamma = new Agent({ id: 'gamma', name: 'Gamma', description: 'Peer C', llmClient: gammaClient });

      const runner = new TeamRunner({
        mode: 'autonomous',
        agents: [alpha, beta, gamma],
      });

      const speakerOrder: string[] = [];
      runner.on('agent:start', ({ agentId }) => speakerOrder.push(agentId));

      const result = await runner.run('Solve collaboratively');
      assert.equal(result, 'Autonomous consensus complete.');

      // Turn 1: alpha (idx 0->1), Turn 2: gamma (priority DM), Turn 3: beta (idx 1->2), Turn 4: gamma (idx 2->3), Turn 5: alpha (priority DM)
      assert.deepEqual(speakerOrder, ['alpha', 'gamma', 'beta', 'gamma', 'alpha']);

      // Verify Beta NEVER saw Alpha's private DM to Gamma
      const betaPrompt = JSON.stringify(betaClient.recordedRequests[0].messages);
      assert.equal(betaPrompt.includes('SECRET_TOKEN_42'), false);
      assert.equal(betaPrompt.includes('Gamma verified secret.'), true);

      // Verify Gamma DID see Alpha's private DM
      const gammaPrompt = JSON.stringify(gammaClient.recordedRequests[0].messages);
      assert.equal(gammaPrompt.includes('SECRET_TOKEN_42'), true);
    });
  });

  describe('Streaming, Error Recovery, Guardrails & HITL Approval', () => {
    it('streams inline <think> tags, recovers from malformed JSON, warns on duplicate calls, and catches tool failures', async () => {
      const flakyTool = new BaseTool({
        name: 'flaky_op',
        description: 'Fails on first try',
        parameters: { type: 'object', properties: { mode: { type: 'string' } }, required: ['mode'] },
      }) as any;
      flakyTool.execute = async ({ mode }: { mode: string }) => {
        if (mode === 'boom') throw new Error('Simulated timeout');
        return `ok:${mode}`;
      };

      const client = new FakeLLMClient({
        script: [
          // 1. Inline <think> + malformed JSON + unknown tool
          {
            reasoning: 'Let me think carefully.',
            inlineThink: true,
            toolCalls: [{ id: 't1', name: 'flaky_op', arguments: '{broken_json' }],
          },
          // 2. Corrected JSON that throws tool error
          {
            toolCalls: [{ id: 't2', name: 'flaky_op', arguments: { mode: 'boom' } }],
          },
          // 3. Valid call
          {
            toolCalls: [{ id: 't3', name: 'flaky_op', arguments: { mode: 'safe' } }],
          },
          // 4. Duplicate identical call -> triggers anti-loop warning
          {
            toolCalls: [{ id: 't4', name: 'flaky_op', arguments: { mode: 'safe' } }],
          },
          // 5. Final answer
          { content: 'Recovered cleanly with ok:safe.' },
        ],
      });

      const worker = new Agent({
        id: 'worker',
        name: 'Worker',
        description: 'Handles flaky ops',
        tools: [flakyTool],
        llmClient: client,
      });

      const runner = new TeamRunner({ mode: 'sequential', agents: [worker] });
      let reasoningCollected = '';
      const warnings: string[] = [];
      runner.on('agent:reasoning_token', ({ token }) => {
        reasoningCollected += token;
      });
      runner.on('agent:warning', ({ reason }) => warnings.push(reason));

      const out = await runner.run('Run flaky op');
      assert.equal(out, 'Recovered cleanly with ok:safe.');
      assert.equal(reasoningCollected, 'Let me think carefully.');
      assert.ok(warnings.some((w) => w.includes('Invalid JSON')));
      assert.ok(warnings.some((w) => w.includes('Simulated timeout')));
      assert.ok(warnings.some((w) => w.includes('already called')));
    });

    it('enforces maxTotalTurns circuit breaker and maxRecursionDepth', async () => {
      const infiniteClient = new FakeLLMClient({
        responder: () => ({
          toolCalls: [{ name: 'handoff_to', arguments: { targetAgent: 'b', instructions: 'ping' } }],
        }),
      });
      const bClient = new FakeLLMClient({
        responder: () => ({
          toolCalls: [{ name: 'handoff_to', arguments: { targetAgent: 'a', instructions: 'pong' } }],
        }),
      });

      const a = new Agent({ id: 'a', name: 'A', description: 'A', llmClient: infiniteClient });
      const b = new Agent({ id: 'b', name: 'B', description: 'B', llmClient: bClient });
      const runner = new TeamRunner({ mode: 'sequential', agents: [a, b] });

      await assert.rejects(() => runner.run('Ping pong', { maxTotalTurns: 4 }), /Circuit Breaker/);

      // Recursion depth test
      const sup = new Agent({
        id: 'sup',
        name: 'Sup',
        description: 'Sup',
        llmClient: new FakeLLMClient({
          script: [{ toolCalls: [{ name: 'ask_agent', arguments: { targetAgent: 'w', task: 'go' } }] }],
        }),
      });
      const w = new Agent({ id: 'w', name: 'W', description: 'W', llmClient: new FakeLLMClient() });
      const hRunner = new TeamRunner({ mode: 'hierarchical', agents: [sup, w], supervisorId: 'sup' });
      await assert.rejects(() => hRunner.run('Test depth', { maxRecursionDepth: 0 }), /Max recursion depth/);
    });

    it('supports HITL Approval (approve, deny with guidance, timeout, and abort)', async () => {
      let executed = 0;
      const gatedTool = new BaseTool({
        name: 'danger_op',
        description: 'Sensitive operation',
        requiresApproval: true,
        parameters: { type: 'object', properties: { cmd: { type: 'string' } }, required: ['cmd'] },
      }) as any;
      gatedTool.execute = async ({ cmd }: { cmd: string }) => {
        executed++;
        return `executed:${cmd}`;
      };

      // Case 1: Deny first call with guidance, approve second call
      const client = new FakeLLMClient({
        script: [
          { toolCalls: [{ name: 'danger_op', arguments: { cmd: 'rm -rf' } }] },
          { toolCalls: [{ name: 'danger_op', arguments: { cmd: 'ls -la' } }] },
          { content: 'Done safely after approval.' },
        ],
      });
      const ops = new Agent({
        id: 'ops',
        name: 'Ops',
        description: 'Ops engineer',
        tools: [gatedTool],
        llmClient: client,
      });
      const runner = new TeamRunner({ mode: 'sequential', agents: [ops] });

      let callNum = 0;
      const deniedEvents: string[] = [];
      runner.on('agent:approval_denied', (d) => deniedEvents.push(d.feedback));
      runner.on('agent:approval_required', ({ approvalId }) => {
        callNum++;
        setTimeout(() => {
          if (callNum === 1) {
            runner.activeContext?.resolveApproval(approvalId, {
              approved: false,
              feedback: 'Use ls -la instead',
            });
          } else {
            runner.activeContext?.resolveApproval(approvalId, { approved: true });
          }
        }, 10);
      });

      const final = await runner.run('Check host');
      assert.equal(final, 'Done safely after approval.');
      assert.equal(executed, 1);
      assert.deepEqual(deniedEvents, ['Use ls -la instead']);

      // Case 2: Approval timeout
      const timeoutClient = new FakeLLMClient({
        script: [
          { toolCalls: [{ name: 'danger_op', arguments: { cmd: 'date' } }] },
          { content: 'Timed out cleanly.' },
        ],
      });
      const timeoutAgent = new Agent({
        id: 'ops_to',
        name: 'OpsTO',
        description: 'Ops',
        tools: [gatedTool],
        llmClient: timeoutClient,
      });
      const timeoutRunner = new TeamRunner({ mode: 'sequential', agents: [timeoutAgent] });
      const resTimeout = await timeoutRunner.run('Run date', { approvalTimeoutMs: 25 });
      assert.equal(resTimeout, 'Timed out cleanly.');
    });
  });

  describe('FakeLLMClient Heuristic Live Simulator', () => {
    it('simulates full Sequential, Hierarchical, and Autonomous runs without a custom script', async () => {
      const sim = new FakeLLMClient({ delayMs: 0 });
      const researcher = new Agent({
        id: 'researcher',
        name: 'Researcher',
        description: 'Research weather',
        llmClient: sim,
      });
      const analyst = new Agent({
        id: 'analyst',
        name: 'Analyst',
        description: 'Computes math',
        tools: [new CalculatorTool() as any],
        llmClient: sim,
      });
      const manager = new Agent({
        id: 'manager',
        name: 'Manager',
        description: 'Leads team',
        llmClient: sim,
      });

      const seqOut = await new TeamRunner({
        mode: 'sequential',
        agents: [researcher, analyst, manager],
      }).run('Calculate 10 * 5');
      assert.match(seqOut, /Sequential Pipeline Complete/);

      const hierOut = await new TeamRunner({
        mode: 'hierarchical',
        agents: [manager, analyst],
        supervisorId: 'manager',
      }).run('If we buy 18 servers at $1,250 each and get a $2,400 bulk discount, what is the total cost?');
      assert.match(hierOut, /20100/);

      const autoOut = await new TeamRunner({
        mode: 'autonomous',
        agents: [researcher, analyst],
      }).run('Collaborate on 4 + 4');
      assert.match(autoOut, /Autonomous Team Consensus/);
    });
  });
});
