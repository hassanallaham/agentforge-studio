import 'dotenv/config';
import OpenAI from 'openai';
import { TeamRunner } from './server/engine/TeamRunner.ts';
import { FakeLLMClient } from './server/llm/FakeLLMClient.ts';
import { Agent } from './server/models/Agent.ts';
import type { LLMClientLike } from './server/types.ts';
import { CalculatorTool } from './tools/CalculatorTool.js';

const useRealOpenAI = Boolean(process.env.OPENAI_API_KEY && process.env.PROVIDER_TYPE !== 'fake');

const client: LLMClientLike = useRealOpenAI
  ? (new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_BASE_URL,
    }) as unknown as LLMClientLike)
  : new FakeLLMClient();

const model = process.env.DEFAULT_MODEL || 'fake-orchestrator-v1';
const providerType = useRealOpenAI ? process.env.PROVIDER_TYPE || 'openai' : 'fake';

const manager = new Agent({
  id: 'project_manager',
  name: 'Project Manager',
  description: 'Breaks down tasks, delegates math to the analyst, and writes final summaries.',
  model,
  providerType,
  reasoningMode: 'off',
  systemPromptTemplate: 'You are a concise Project Manager.',
  llmClient: client,
});

const mathAnalyst = new Agent({
  id: 'math_analyst',
  name: 'Math Analyst',
  description: 'Solves arithmetic calculations accurately using the calculate_math tool.',
  model,
  providerType,
  reasoningMode: 'default',
  systemPromptTemplate: 'You are a precise Math Analyst. Always use calculate_math for numbers.',
  tools: [new CalculatorTool() as any],
  llmClient: client,
});

const runner = new TeamRunner({
  mode: 'hierarchical',
  agents: [manager, mathAnalyst],
  supervisorId: 'project_manager',
});

runner.on('agent:start', ({ agentId }) => console.log(`\n\n--- [${agentId.toUpperCase()} ACTIVE] ---`));
runner.on('agent:reasoning_token', ({ token }) => process.stdout.write(`\x1b[90m${token}\x1b[0m`));
runner.on('agent:token', ({ token }) => process.stdout.write(token));
runner.on('agent:tool_call', ({ agentId, tool, args }) =>
  console.log(`\n[TOOL CALL] ${agentId} -> ${tool}(${JSON.stringify(args)})`),
);
runner.on('agent:handoff', ({ from, to }) => console.log(`\n[HANDOFF] ${from} => ${to}`));
runner.on('chat:message', ({ from, to, content }) => console.log(`\n[CHAT ${from} -> ${to}]: ${content}`));
runner.on('team:complete', ({ finalOutput }) => console.log(`\n\n=== FINAL RESULT ===\n${finalOutput}`));

await runner.run('If we buy 18 servers at $1,250 each and get a $2,400 bulk discount, what is the total cost?');
