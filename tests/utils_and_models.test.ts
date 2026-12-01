import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FakeLLMClient } from '../src/server/llm/FakeLLMClient.ts';
import { Agent } from '../src/server/models/Agent.ts';
import {
  createAgentSchema,
  createProviderModelSchema,
  createProviderSchema,
  createSessionSchema,
  createTeamSchema,
  formatZodError,
} from '../src/server/schemas/validation.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../src/server/utils/crypto.ts';
import { logger } from '../src/server/utils/logger.ts';
import { buildReasoningParams } from '../src/server/utils/reasoningConfig.ts';
import { parseAndValidateToolCall } from '../src/server/utils/toolValidator.ts';
import { BaseTool } from '../src/tools/BaseTool.js';

describe('Utilities, Validation & Agent Model Suite', () => {
  describe('reasoningConfig', () => {
    it('builds provider-specific reasoning parameters', () => {
      assert.deepEqual(buildReasoningParams('openai', 'default'), {});
      assert.deepEqual(buildReasoningParams('openai', 'off'), { reasoning_effort: 'none' });
      assert.deepEqual(buildReasoningParams('qwen_vllm', 'off'), {
        chat_template_kwargs: { enable_thinking: false },
      });
      assert.deepEqual(buildReasoningParams('lmstudio', 'off'), {
        chat_template_kwargs: { enable_thinking: false },
      });
      assert.deepEqual(buildReasoningParams('llamacpp', 'off'), {
        chat_template_kwargs: { enable_thinking: false },
      });
      assert.deepEqual(buildReasoningParams('ollama', 'off'), {
        chat_template_kwargs: { enable_thinking: false },
      });
      assert.deepEqual(buildReasoningParams('openrouter', 'off'), {
        reasoning: { enabled: false },
      });
      assert.deepEqual(buildReasoningParams('openai', 'high'), { reasoning_effort: 'high' });
      assert.deepEqual(buildReasoningParams('fake', 'medium'), { reasoning_effort: 'medium' });
    });
  });

  describe('terminal logger', () => {
    it('formats HTTP and orchestration lifecycle events without throwing', () => {
      logger.info('test', 'Booting test scope', { count: 1 });
      logger.warn('test', 'Minor warning');
      logger.http('GET', '/api/health', 200, 3);
      logger.runEvent('run-12345678', 'team:started', { teamId: 't1', mode: 'hierarchical' });
      logger.runEvent('run-12345678', 'agent:start', { agentId: 'pm', executionId: 'exec-12345678', role: 'supervisor' });
      logger.runEvent('run-12345678', 'agent:ask', { from: 'pm', to: 'math', task: '2+2' });
      logger.runEvent('run-12345678', 'agent:tool_call', { agentId: 'math', tool: 'calculate_math', args: { expression: '2+2' } });
      logger.runEvent('run-12345678', 'agent:reply', { from: 'math', to: 'pm', reply: '4' });
      logger.runEvent('run-12345678', 'agent:complete', { agentId: 'pm', executionId: 'exec-12345678', durationMs: 25 });
      logger.runEvent('run-12345678', 'team:complete', { totalTurns: 3 });
      assert.ok(true);
    });
  });

  describe('crypto (AES-256-GCM)', () => {
    it('encrypts, decrypts, and masks secrets', () => {
      const key = 'super-secret-test-key-material';
      const secret = 'sk-proj-1234567890abcdef';
      const encrypted = encryptSecret(secret, key);

      assert.ok(encrypted.startsWith('enc:v1:'));
      assert.notEqual(encrypted, secret);
      assert.equal(decryptSecret(encrypted, key), secret);
      assert.equal(decryptSecret(encrypted, 'wrong-key'), '');
      assert.equal(decryptSecret('legacy-plain'), 'legacy-plain');
      assert.equal(decryptSecret('enc:v1:bad'), '');
      assert.equal(encryptSecret(''), '');
      assert.equal(decryptSecret(''), '');

      assert.equal(maskSecret('sk-proj-1234567890abcdef'), 'sk-p...cdef');
      assert.equal(maskSecret('short'), '****');
      assert.equal(maskSecret(''), '');
    });
  });

  describe('toolValidator (Zod-backed)', () => {
    const sampleTool = new BaseTool({
      name: 'query_items',
      description: 'Query items',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', enum: ['alpha', 'beta'] },
          limit: { type: 'integer', minimum: 1, maximum: 50 },
          includeArchived: { type: 'boolean' },
          tags: { type: 'array' },
          meta: { type: 'object' },
        },
        required: ['target'],
      },
    }) as any;

    it('accepts valid tool arguments and rejects unknown tools, bad JSON, missing fields, enums, and type mismatches', () => {
      const ok = parseAndValidateToolCall(
        {
          id: 'c1',
          type: 'function',
          function: {
            name: 'query_items',
            arguments: JSON.stringify({
              target: 'alpha',
              limit: 10,
              includeArchived: true,
              tags: ['a'],
              meta: { k: 1 },
            }),
          },
        },
        [sampleTool],
      );
      assert.equal(ok.ok, true);

      const unknown = parseAndValidateToolCall(
        { id: 'c2', type: 'function', function: { name: 'nope', arguments: '{}' } },
        [sampleTool],
      );
      assert.equal(unknown.ok, false);
      if (!unknown.ok) assert.match(unknown.errorMsg, /does not exist/);

      const badJson = parseAndValidateToolCall(
        { id: 'c3', type: 'function', function: { name: 'query_items', arguments: '{bad' } },
        [sampleTool],
      );
      assert.equal(badJson.ok, false);
      if (!badJson.ok) assert.match(badJson.errorMsg, /Invalid JSON/);

      const missingReq = parseAndValidateToolCall(
        { id: 'c4', type: 'function', function: { name: 'query_items', arguments: '{}' } },
        [sampleTool],
      );
      assert.equal(missingReq.ok, false);
      if (!missingReq.ok) assert.match(missingReq.errorMsg, /Missing required parameter "target"/);

      const badEnum = parseAndValidateToolCall(
        {
          id: 'c5',
          type: 'function',
          function: { name: 'query_items', arguments: '{"target":"gamma"}' },
        },
        [sampleTool],
      );
      assert.equal(badEnum.ok, false);
      if (!badEnum.ok) assert.match(badEnum.errorMsg, /Invalid value "gamma"/);

      const badType = parseAndValidateToolCall(
        {
          id: 'c6',
          type: 'function',
          function: { name: 'query_items', arguments: '{"target":"alpha","limit":"ten"}' },
        },
        [sampleTool],
      );
      assert.equal(badType.ok, false);
      if (!badType.ok) assert.match(badType.errorMsg, /Argument validation failed/);

      const arrayArgs = parseAndValidateToolCall(
        { id: 'c7', type: 'function', function: { name: 'query_items', arguments: '[]' } },
        [sampleTool],
      );
      assert.equal(arrayArgs.ok, false);
      if (!arrayArgs.ok) assert.match(arrayArgs.errorMsg, /must be a JSON object/);
    });
  });

  describe('Zod API Schemas', () => {
    it('validates provider, model, agent, team, and session constraints', () => {
      assert.equal(
        createProviderSchema.safeParse({
          name: 'LM Studio',
          provider_type: 'lmstudio',
          base_url: 'http://localhost:1234/v1',
        }).success,
        true,
      );

      assert.equal(
        createProviderModelSchema.safeParse({
          model_id: 'qwen2.5-coder-7b',
          context_length: 32768,
        }).success,
        true,
      );

      assert.equal(
        createSessionSchema.safeParse({
          title: 'Sprint Analysis',
          team_id: 'team_executive_squad',
        }).success,
        true,
      );
      assert.equal(
        createSessionSchema.safeParse({
          title: '',
          team_id: 'team_executive_squad',
        }).success,
        false,
      );

      const badProv = createProviderSchema.safeParse({
        name: 'Bad',
        provider_type: 'openai',
        base_url: 'ftp://invalid',
      });
      assert.equal(badProv.success, false);
      if (!badProv.success) {
        const formatted = formatZodError(badProv.error);
        assert.equal(formatted[0].path, 'base_url');
      }

      assert.equal(
        createAgentSchema.safeParse({
          name: 'Analyst',
          description: 'Analyzes math numbers',
          provider_id: 'prov_1',
          model: 'gpt-4o-mini',
          system_prompt_template: 'Hello',
        }).success,
        true,
      );

      const badTeam = createTeamSchema.safeParse({
        name: 'Squad',
        mode: 'hierarchical',
        members: [
          { agent_id: 'a1', is_supervisor: false },
          { agent_id: 'a2', is_supervisor: false },
        ],
      });
      assert.equal(badTeam.success, false);

      const dupTeam = createTeamSchema.safeParse({
        name: 'DupSquad',
        mode: 'sequential',
        members: [{ agent_id: 'a1' }, { agent_id: 'a1' }],
      });
      assert.equal(dupTeam.success, false);
    });
  });

  describe('Agent Model & Prompt Injection', () => {
    const client = new FakeLLMClient();

    it('validates slug IDs and injects protocol blocks for all topologies', () => {
      assert.throws(
        () => new Agent({ id: 'Bad Id!', name: 'X', description: 'Desc', llmClient: client }),
        /Invalid agent id/,
      );

      const a1 = new Agent({
        id: 'researcher',
        name: 'Researcher',
        description: 'Finds facts',
        systemPromptTemplate: 'You are {{AGENT_NAME}} ({{AGENT_ID}}).\n{{TEAM_PROTOCOL}}',
        llmClient: client,
      });
      const a2 = new Agent({
        id: 'writer',
        name: 'Writer',
        description: 'Drafts prose',
        systemPromptTemplate: 'Draft clear prose.',
        llmClient: client,
      });

      const agentsMap = new Map([
        ['researcher', a1],
        ['writer', a2],
      ]);

      const seqPrompt = a1.buildSystemPrompt({
        mode: 'sequential',
        agentsMap,
        sequenceInfo: {
          stepNumber: 1,
          totalSteps: 2,
          nextAgent: { id: 'writer', name: 'Writer', description: 'Drafts prose' },
          prevAgent: null,
        },
      });
      assert.match(seqPrompt, /You are Researcher \(researcher\)/);
      assert.match(seqPrompt, /Step 1\/2/);
      assert.match(seqPrompt, /handoff_to.*writer/);

      const finalSeqPrompt = a2.buildSystemPrompt({
        mode: 'sequential',
        agentsMap,
        sequenceInfo: {
          stepNumber: 2,
          totalSteps: 2,
          nextAgent: null,
          prevAgent: { id: 'researcher', name: 'Researcher', description: 'Finds facts' },
        },
      });
      assert.match(finalSeqPrompt, /FINAL.*agent/);
      assert.match(finalSeqPrompt, /researcher/);

      const supPrompt = a1.buildSystemPrompt({
        mode: 'hierarchical',
        agentsMap,
        supervisorId: 'researcher',
      });
      assert.match(supPrompt, /HIERARCHICAL SUPERVISOR/);
      assert.match(supPrompt, /ask_agent/);

      const workerPrompt = a2.buildSystemPrompt({
        mode: 'hierarchical',
        agentsMap,
        supervisorId: 'researcher',
      });
      assert.match(workerPrompt, /HIERARCHICAL WORKER/);

      const autoPrompt = a1.buildSystemPrompt({
        mode: 'autonomous',
        agentsMap,
      });
      assert.match(autoPrompt, /AUTONOMOUS PEER CHAT/);
      assert.match(autoPrompt, /post_message/);
      assert.match(autoPrompt, /finish_task/);

      assert.equal(a1.toToolSchema().function.name, 'ask_researcher');
    });
  });
});
