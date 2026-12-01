import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.ts';
import { FakeLLMClient } from '../src/server/llm/FakeLLMClient.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { initDatabase } from '../src/server/db/database.ts';
import { syncToolsWithDatabase } from '../src/server/services/toolRegistry.ts';
import express from 'express';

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

describe('REST API, SQLite Persistence, SSE & HITL Integration Suite', () => {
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

  it('serves health, tools, and seeded workspace catalog', async () => {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.ok(health.toolsCount >= 4);
    assert.ok(health.teamsCount >= 3);

    const tools = await fetch(`${baseUrl}/api/tools`).then((r) => r.json());
    assert.ok(tools.some((t: any) => t.name === 'calculate_math'));
    assert.ok(tools.some((t: any) => t.name === 'execute_bash' && t.requires_approval === true));

    const singleTool = await fetch(`${baseUrl}/api/tools/tool_calculate_math`);
    assert.equal(singleTool.status, 200);

    const missingTool = await fetch(`${baseUrl}/api/tools/tool_nope`);
    assert.equal(missingTool.status, 404);

    const synced = await fetch(`${baseUrl}/api/tools/sync`, { method: 'POST' }).then((r) => r.json());
    assert.ok(synced.synced >= 4);
  });

  it('validates CRUD lifecycle for providers (with AES-256-GCM encryption), agents, and teams', async () => {
    // Invalid provider blocked by Zod
    const badProv = await fetch(`${baseUrl}/api/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', provider_type: 'openai', base_url: 'not-a-url' }),
    });
    assert.equal(badProv.status, 400);

    // Create provider with API key
    const provRes = await fetch(`${baseUrl}/api/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Simulator',
        provider_type: 'fake',
        base_url: 'fake://local',
        api_key: 'sk-test-secret-9999',
      }),
    });
    assert.equal(provRes.status, 201);
    const prov = await provRes.json();
    assert.equal(prov.has_api_key, true);
    assert.equal(prov.api_key_masked, 'sk-t...9999');

    // Verify encrypted at rest in SQLite
    const rawRow = db.prepare('SELECT api_key_encrypted FROM providers WHERE id = ?').get(prov.id);
    assert.ok(rawRow.api_key_encrypted.startsWith('enc:v1:'));

    // Update provider
    const updProv = await fetch(`${baseUrl}/api/providers/${prov.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed Simulator' }),
    });
    assert.equal(updProv.status, 200);
    assert.equal((await updProv.json()).name, 'Renamed Simulator');

    // Create two agents
    const a1 = await fetch(`${baseUrl}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API Alpha',
        description: 'First API agent',
        provider_id: prov.id,
        model: 'fake-v1',
        reasoning_mode: 'off',
        system_prompt_template: 'Alpha specialist.',
        tool_ids: ['tool_calculate_math'],
      }),
    }).then((r) => r.json());

    const a2 = await fetch(`${baseUrl}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API Beta',
        description: 'Second API agent',
        provider_id: prov.id,
        model: 'fake-v1',
        system_prompt_template: 'Beta specialist.',
      }),
    }).then((r) => r.json());

    // Cannot delete provider while agents reference it -> 409
    const delProvConflict = await fetch(`${baseUrl}/api/providers/${prov.id}`, { method: 'DELETE' });
    assert.equal(delProvConflict.status, 409);

    // Update agent
    const updAgent = await fetch(`${baseUrl}/api/agents/${a2.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Updated beta specialist' }),
    });
    assert.equal(updAgent.status, 200);

    // Invalid hierarchical team without supervisor -> 400
    const badTeam = await fetch(`${baseUrl}/api/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Broken Team',
        mode: 'hierarchical',
        members: [{ agent_id: a1.id }, { agent_id: a2.id }],
      }),
    });
    assert.equal(badTeam.status, 400);

    // Valid sequential team
    const team = await fetch(`${baseUrl}/api/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API Pipeline',
        mode: 'sequential',
        members: [
          { agent_id: a1.id, step_order: 0 },
          { agent_id: a2.id, step_order: 1 },
        ],
      }),
    }).then((r) => r.json());

    assert.equal(team.members.length, 2);

    // Run SSE stream and verify Run History + Replay persistence
    const sseRes = await fetch(`${baseUrl}/api/teams/${team.id}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Compute 15 * 4 and summarize' }),
    });
    assert.equal(sseRes.status, 200);
    const sseBody = await sseRes.text();
    const events = parseSSEFrames(sseBody);

    const started = events.find((e) => e.event === 'team:started');
    const complete = events.find((e) => e.event === 'team:complete');
    assert.ok(started?.data.runId);
    assert.ok(complete?.data.finalOutput);

    const runsList = await fetch(`${baseUrl}/api/runs?teamId=${team.id}`).then((r) => r.json());
    assert.equal(runsList.length, 1);
    assert.equal(runsList[0].status, 'completed');

    const runDetail = await fetch(`${baseUrl}/api/runs/${started.data.runId}`).then((r) => r.json());
    assert.ok(Array.isArray(runDetail.events_log));
    assert.ok(runDetail.events_log.some((e: any) => e.event === 'team:complete'));

    // Clean up entities
    assert.equal((await fetch(`${baseUrl}/api/runs/${runDetail.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/teams/${team.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/agents/${a1.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/agents/${a2.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/providers/${prov.id}`, { method: 'DELETE' })).status, 200);
  });

  it('handles live HITL approval & cancellation over HTTP SSE', async () => {
    const customDb = initDatabase(':memory:');
    const toolsMap = await syncToolsWithDatabase(customDb, path.resolve('src/tools'));

    const scriptedClient = new FakeLLMClient({
      script: [
        { toolCalls: [{ name: 'execute_bash', arguments: { command: 'echo hitl_http_ok' } }] },
        { content: 'Bash result confirmed.' },
      ],
    });

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter(customDb, toolsMap, {
        clientOverride: scriptedClient,
        approvalTimeoutMs: 5000,
      }),
    );

    const hitlServer = http.createServer(app);
    await new Promise<void>((resolve) => hitlServer.listen(0, '127.0.0.1', resolve));
    const port = (hitlServer.address() as { port: number }).port;
    const url = `http://127.0.0.1:${port}`;

    try {
      const prov = await fetch(`${url}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Sim', provider_type: 'fake', base_url: 'fake://local' }),
      }).then((r) => r.json());

      const ops = await fetch(`${url}/api/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Ops',
          description: 'Runs shell checks',
          provider_id: prov.id,
          model: 'fake-v1',
          system_prompt_template: 'Run shell commands.',
          tool_ids: ['tool_execute_bash'],
        }),
      }).then((r) => r.json());

      const team = await fetch(`${url}/api/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Ops Solo',
          mode: 'sequential',
          members: [{ agent_id: ops.id }],
        }),
      }).then((r) => r.json());

      // Start SSE run and read chunks incrementally to approve mid-stream
      const streamRes = await fetch(`${url}/api/teams/${team.id}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Echo hitl_http_ok' }),
      });

      const reader = streamRes.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const collected: Array<{ event: string; data: any }> = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';

        for (const p of parts) {
          const parsed = parseSSEFrames(p + '\n\n');
          for (const ev of parsed) {
            collected.push(ev);
            if (ev.event === 'agent:approval_required') {
              const approveRes = await fetch(
                `${url}/api/runs/${ev.data.runId}/approvals/${ev.data.approvalId}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ approved: true }),
                },
              );
              assert.equal(approveRes.status, 200);
            }
          }
        }
      }

      const complete = collected.find((e) => e.event === 'team:complete');
      assert.equal(complete?.data.finalOutput, 'Bash result confirmed.');

      // Test /approve alias + cancellation endpoint on a second run
      const cancelClient = new FakeLLMClient({
        script: [
          { toolCalls: [{ name: 'execute_bash', arguments: { command: 'echo hang' } }] },
          { content: 'Should never reach here.' },
        ],
      });
      const app2 = express();
      app2.use(express.json());
      app2.use(
        '/api',
        createApiRouter(customDb, toolsMap, {
          clientOverride: cancelClient,
          approvalTimeoutMs: 5000,
        }),
      );
      const cancelServer = http.createServer(app2);
      await new Promise<void>((resolve) => cancelServer.listen(0, '127.0.0.1', resolve));
      const cancelPort = (cancelServer.address() as { port: number }).port;
      const cancelUrl = `http://127.0.0.1:${cancelPort}`;

      try {
        const stream2 = await fetch(`${cancelUrl}/api/teams/${team.id}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: 'Run and cancel' }),
        });
        const r2 = stream2.body!.getReader();
        let buf2 = '';
        let seenCancel = false;
        while (true) {
          const { value, done } = await r2.read();
          if (done) break;
          buf2 += decoder.decode(value, { stream: true });
          const parts = buf2.split('\n\n');
          buf2 = parts.pop() ?? '';
          for (const p of parts) {
            for (const ev of parseSSEFrames(p + '\n\n')) {
              if (ev.event === 'agent:approval_required' && !seenCancel) {
                seenCancel = true;
                const cancelRes = await fetch(`${cancelUrl}/api/runs/${ev.data.runId}/cancel`, {
                  method: 'POST',
                });
                assert.equal(cancelRes.status, 200);
              }
            }
          }
        }
        assert.equal(seenCancel, true);
      } finally {
        await new Promise<void>((resolve) => cancelServer.close(() => resolve()));
      }

      // Verify single-entity GETs, team PUT, and 404 error handling
      assert.equal((await fetch(`${url}/api/providers/${prov.id}`)).status, 200);
      assert.equal((await fetch(`${url}/api/agents/${ops.id}`)).status, 200);
      assert.equal((await fetch(`${url}/api/teams/${team.id}`)).status, 200);
      assert.equal(
        (
          await fetch(`${url}/api/teams/${team.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Ops Solo Updated' }),
          })
        ).status,
        200,
      );
      assert.equal((await fetch(`${url}/api/providers/missing`)).status, 404);
      assert.equal((await fetch(`${url}/api/agents/missing`)).status, 404);
      assert.equal((await fetch(`${url}/api/teams/missing`)).status, 404);
      assert.equal((await fetch(`${url}/api/runs/missing`)).status, 404);
      assert.equal(
        (
          await fetch(`${url}/api/runs/missing/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ approved: true, approvalId: 'ap1' }),
          })
        ).status,
        404,
      );
    } finally {
      await new Promise<void>((resolve) => hitlServer.close(() => resolve()));
      customDb.close();
    }
  });

  it('supports Provider Models CRUD, live LM Studio downloaded model fetching, and Sessions CRUD', async () => {
    // Spin up a local mock LM Studio server serving /api/v0/models
    const mockLmServer = http.createServer((req, res) => {
      if (req.url === '/api/v0/models') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            data: [
              {
                id: 'qwen2.5-coder-7b-instruct',
                state: 'loaded',
                max_context_length: 32768,
              },
              {
                id: 'llama-3.2-3b-instruct',
                state: 'not-loaded',
                max_context_length: 131072,
              },
            ],
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => mockLmServer.listen(0, '127.0.0.1', resolve));
    const lmPort = (mockLmServer.address() as { port: number }).port;

    try {
      const lmProv = await fetch(`${baseUrl}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Mock LM Studio',
          provider_type: 'lmstudio',
          base_url: `http://127.0.0.1:${lmPort}/v1`,
        }),
      }).then((r) => r.json());

      // Fetch downloaded/present models from LM Studio endpoint
      const fetchRes = await fetch(`${baseUrl}/api/providers/${lmProv.id}/models/fetch`, {
        method: 'POST',
      });
      assert.equal(fetchRes.status, 200);
      const fetchBody = await fetchRes.json();
      assert.equal(fetchBody.discovered_count, 2);
      assert.ok(fetchBody.models.some((m: any) => m.model_id === 'qwen2.5-coder-7b-instruct' && m.state === 'loaded'));
      assert.ok(fetchBody.models.some((m: any) => m.model_id === 'llama-3.2-3b-instruct' && m.state === 'not-loaded'));

      // Manual Model CRUD (Create, Update, Conflict 409, Delete)
      const addedModelRes = await fetch(`${baseUrl}/api/providers/${lmProv.id}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_id: 'deepseek-r1-distill', display_name: 'DeepSeek R1' }),
      });
      assert.equal(addedModelRes.status, 201);
      const addedModel = await addedModelRes.json();

      const dupModelRes = await fetch(`${baseUrl}/api/providers/${lmProv.id}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_id: 'deepseek-r1-distill' }),
      });
      assert.equal(dupModelRes.status, 409);

      const updModelRes = await fetch(
        `${baseUrl}/api/providers/${lmProv.id}/models/${addedModel.id}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ display_name: 'DeepSeek R1 Distill' }),
        },
      );
      assert.equal(updModelRes.status, 200);
      assert.equal((await updModelRes.json()).display_name, 'DeepSeek R1 Distill');

      assert.equal(
        (await fetch(`${baseUrl}/api/providers/${lmProv.id}/models/${addedModel.id}`, { method: 'DELETE' })).status,
        200,
      );

      // Sessions CRUD & linking SSE runs
      const sessRes = await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Budget Verification Session',
          team_id: 'team_executive_squad',
          description: 'Testing session-linked runs',
        }),
      });
      assert.equal(sessRes.status, 201);
      const sess = await sessRes.json();

      // Run hierarchical team linked to this session
      const runSse = await fetch(`${baseUrl}/api/teams/team_executive_squad/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'If we buy 18 servers at $1,250 each and get a $2,400 bulk discount, what is the total cost? Also check the weather in Tokyo.',
          session_id: sess.id,
        }),
      });
      assert.equal(runSse.status, 200);
      const sseEvents = parseSSEFrames(await runSse.text());
      assert.ok(sseEvents.some((e) => e.event === 'agent:complete'));
      assert.ok(sseEvents.some((e) => e.event === 'team:complete'));

      // Verify session detail includes the linked run
      const sessDetail = await fetch(`${baseUrl}/api/sessions/${sess.id}`).then((r) => r.json());
      assert.equal(sessDetail.runs.length, 1);
      assert.equal(sessDetail.runs[0].session_id, sess.id);

      const sessRunsFilter = await fetch(`${baseUrl}/api/runs?sessionId=${sess.id}`).then((r) => r.json());
      assert.equal(sessRunsFilter.length, 1);

      // Update session
      const updSess = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Archived Budget Session', status: 'archived' }),
      }).then((r) => r.json());
      assert.equal(updSess.status, 'archived');
      assert.equal(updSess.title, 'Archived Budget Session');

      // Delete session & clean up provider
      assert.equal((await fetch(`${baseUrl}/api/sessions/${sess.id}`, { method: 'DELETE' })).status, 200);
      assert.equal((await fetch(`${baseUrl}/api/providers/${lmProv.id}`, { method: 'DELETE' })).status, 200);
    } finally {
      await new Promise<void>((resolve) => mockLmServer.close(() => resolve()));
    }
  });
});
