import crypto from 'node:crypto';
import type { ChatMessage, LLMClientLike } from '../types.ts';

export interface FakeToolCallSpec {
  id?: string;
  name: string;
  arguments: Record<string, unknown> | string;
}

export interface FakeResponseSpec {
  reasoning?: string;
  content?: string | null;
  inlineThink?: boolean;
  toolCalls?: FakeToolCallSpec[];
  chunkSize?: number;
  delayMs?: number;
}

export type FakeResponderFn = (
  params: {
    model: string;
    messages: ChatMessage[];
    tools?: Array<{ type: string; function: { name: string; description?: string; parameters?: any } }>;
    [key: string]: unknown;
  },
  callIndex: number,
) => FakeResponseSpec | Promise<FakeResponseSpec>;

export class FakeLLMClient implements LLMClientLike {
  private scriptQueue: FakeResponseSpec[];
  private responder: FakeResponderFn | null;
  public recordedRequests: Array<Record<string, unknown>>;
  private callCount: number;
  private defaultDelayMs: number;

  chat: {
    completions: {
      create: (
        params: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ) => Promise<AsyncIterable<any>>;
    };
  };

  constructor(options?: {
    script?: FakeResponseSpec[];
    responder?: FakeResponderFn;
    delayMs?: number;
  }) {
    this.scriptQueue = options?.script ? [...options.script] : [];
    this.responder = options?.responder ?? null;
    this.recordedRequests = [];
    this.callCount = 0;
    this.defaultDelayMs = options?.delayMs ?? 4;

    this.chat = {
      completions: {
        create: async (params, callOptions) => {
          this.recordedRequests.push(params);
          const idx = this.callCount++;

          if (callOptions?.signal?.aborted) {
            throw new Error('Request aborted.');
          }

          let spec: FakeResponseSpec;
          if (this.responder) {
            spec = await this.responder(params as any, idx);
          } else if (this.scriptQueue.length > 0) {
            spec = this.scriptQueue.shift()!;
          } else {
            spec = this._heuristicRespond(params as any);
          }

          return this._createStream(spec, callOptions?.signal);
        },
      },
    };
  }

  private async *_createStream(spec: FakeResponseSpec, signal?: AbortSignal): AsyncIterable<any> {
    const chunkSize = spec.chunkSize ?? 18;
    const delayMs = spec.delayMs ?? this.defaultDelayMs;

    const sleep = async () => {
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (signal?.aborted) {
        throw new Error('Fake stream aborted.');
      }
    };

    if (spec.reasoning) {
      if (spec.inlineThink) {
        const full = `<think>${spec.reasoning}</think>`;
        for (let i = 0; i < full.length; i += chunkSize) {
          await sleep();
          yield { choices: [{ index: 0, delta: { content: full.slice(i, i + chunkSize) } }] };
        }
      } else {
        for (let i = 0; i < spec.reasoning.length; i += chunkSize) {
          await sleep();
          yield {
            choices: [
              { index: 0, delta: { reasoning_content: spec.reasoning.slice(i, i + chunkSize) } },
            ],
          };
        }
      }
    }

    if (spec.content) {
      for (let i = 0; i < spec.content.length; i += chunkSize) {
        await sleep();
        yield {
          choices: [{ index: 0, delta: { content: spec.content.slice(i, i + chunkSize) } }],
        };
      }
    }

    if (spec.toolCalls && spec.toolCalls.length > 0) {
      for (let tcIdx = 0; tcIdx < spec.toolCalls.length; tcIdx++) {
        const tc = spec.toolCalls[tcIdx];
        const callId = tc.id || `call_${crypto.randomBytes(4).toString('hex')}`;
        const argsStr =
          typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments);

        await sleep();
        yield {
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: tcIdx,
                    id: callId,
                    type: 'function',
                    function: { name: tc.name, arguments: '' },
                  },
                ],
              },
            },
          ],
        };

        for (let i = 0; i < argsStr.length; i += chunkSize) {
          await sleep();
          yield {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: tcIdx,
                      function: { arguments: argsStr.slice(i, i + chunkSize) },
                    },
                  ],
                },
              },
            ],
          };
        }
      }
    }
  }

  private _heuristicRespond(params: {
    messages: ChatMessage[];
    tools?: Array<{ type: string; function: { name: string; description?: string; parameters?: any } }>;
    reasoning_effort?: string;
    chat_template_kwargs?: { enable_thinking?: boolean };
    reasoning?: { enabled?: boolean };
  }): FakeResponseSpec {
    const sysMsg = params.messages.find((m) => m.role === 'system')?.content || '';
    const userMsg = params.messages.find((m) => m.role === 'user')?.content || '';
    const toolMsgs = params.messages.filter((m) => m.role === 'tool');
    const availableTools = params.tools?.map((t) => t.function) ?? [];
    const toolNames = new Set(availableTools.map((t) => t.name));

    const reasoningOff =
      params.reasoning_effort === 'none' ||
      params.chat_template_kwargs?.enable_thinking === false ||
      params.reasoning?.enabled === false;

    const maybeReason = (text: string) => (reasoningOff ? undefined : text);

    // Check if an approval was denied in the last tool message
    const lastToolMsg = toolMsgs.at(-1)?.content || '';
    if (lastToolMsg.includes('Action prevented: The user denied permission')) {
      const guidanceMatch = lastToolMsg.match(/User guidance: "([^"]+)"/);
      const guidance = guidanceMatch ? guidanceMatch[1] : '';
      if (guidance && toolNames.has('execute_bash') && !lastToolMsg.includes('ls -la') && guidance.includes('ls')) {
        return {
          reasoning: maybeReason('Adjusting command based on user guidance after denial.'),
          toolCalls: [{ name: 'execute_bash', arguments: { command: 'ls -la' } }],
        };
      }
      return {
        reasoning: maybeReason('User denied sensitive tool execution; returning safe guidance summary.'),
        content: guidance
          ? `Permission for the restricted command was denied. Following your guidance ("${guidance}"), I skipped execution and summarized the safe alternative.`
          : 'The restricted command was denied by the operator, so no host changes were made.',
      };
    }

    // 1. Check native tools before orchestration control tools (per tool, so multiple native tools can execute in sequence)
    const calledToolNames = new Set<string>();
    for (const m of params.messages) {
      if (m.role === 'assistant' && m.tool_calls) {
        for (const tc of m.tool_calls) {
          calledToolNames.add(tc.function.name);
        }
      }
    }

    // Bash command detection for HITL demo
    if (toolNames.has('execute_bash') && !calledToolNames.has('execute_bash')) {
      const cmdMatch = userMsg.match(/`([^`]+)`/) || userMsg.match(/\b(df -h|ls -la|pwd|uname -a|date)\b/);
      const cmd = cmdMatch ? cmdMatch[1] : 'df -h';
      if (/disk|df|shell|bash|command|ls|files|system/i.test(userMsg)) {
        return {
          reasoning: maybeReason(`Preparing to run "${cmd}" via execute_bash (requires human approval).`),
          toolCalls: [{ name: 'execute_bash', arguments: { command: cmd } }],
        };
      }
    }

    // Math calculation detection
    if (toolNames.has('calculate_math') && !calledToolNames.has('calculate_math')) {
      const expr = extractMathExpression(userMsg);
      if (expr) {
        return {
          reasoning: maybeReason(`Evaluating expression ${expr} with calculate_math.`),
          toolCalls: [{ name: 'calculate_math', arguments: { expression: expr } }],
        };
      }
    }

    // Weather detection
    if (toolNames.has('get_weather') && !calledToolNames.has('get_weather')) {
      const cityMatch = userMsg.match(/\b(Tokyo|London|New York|San Francisco|Berlin|Dubai)\b/i);
      if (cityMatch || /weather|temperature|forecast/i.test(userMsg)) {
        const city = cityMatch ? cityMatch[1] : 'Tokyo';
        return {
          reasoning: maybeReason(`Looking up weather conditions for ${city}.`),
          toolCalls: [{ name: 'get_weather', arguments: { city } }],
        };
      }
    }

    // Notes detection
    if (toolNames.has('manage_notes') && !calledToolNames.has('manage_notes')) {
      if (/note|memo|record|save/i.test(userMsg) && !/memory|remember/i.test(userMsg)) {
        return {
          reasoning: maybeReason('Saving summary entry to shared notes store.'),
          toolCalls: [
            {
              name: 'manage_notes',
              arguments: {
                action: 'save',
                title: 'workspace_summary',
                content: userMsg.slice(0, 120),
              },
            },
          ],
        };
      }
    }

    // Agent memory detection (remember / recall)
    if (toolNames.has('manage_memory') && !calledToolNames.has('manage_memory')) {
      const rememberMatch = userMsg.match(/(?:remember\s+that|save\s+(?:to\s+)?memory[:\s]*)\s*(.+)/i);
      if (rememberMatch) {
        return {
          reasoning: maybeReason('Storing persistent agent memory via manage_memory.'),
          toolCalls: [
            {
              name: 'manage_memory',
              arguments: {
                action: 'remember',
                content: rememberMatch[1].trim().slice(0, 300),
                memory_type: 'fact',
                scope: 'global',
                importance: 4,
              },
            },
          ],
        };
      }
      if (/\b(recall|what do you remember|check memory)\b/i.test(userMsg)) {
        return {
          reasoning: maybeReason('Querying persistent agent memories via manage_memory.'),
          toolCalls: [
            {
              name: 'manage_memory',
              arguments: {
                action: 'recall',
                query: userMsg.slice(0, 100),
                limit: 5,
              },
            },
          ],
        };
      }
    }

    // Custom skill loader detection (testing_qa or explicit skill request)
    if (toolNames.has('load_skill') && !calledToolNames.has('load_skill')) {
      const loadSkillDef = availableTools.find((t) => t.name === 'load_skill');
      const skillEnum: string[] = loadSkillDef?.parameters?.properties?.skill_name?.enum ?? [];
      if (skillEnum.length > 0 && /\b(test plan|testing_qa|testing skill|qa checklist|run regression)\b/i.test(userMsg)) {
        const chosenSkill = skillEnum.includes('testing_qa') ? 'testing_qa' : skillEnum[0];
        return {
          reasoning: maybeReason(`Loading assigned custom skill "${chosenSkill}" before building response.`),
          toolCalls: [
            {
              name: 'load_skill',
              arguments: { skill_name: chosenSkill },
            },
          ],
        };
      }
    }

    // 2. Sequential Topology
    if (sysMsg.includes('### TEAM WORKFLOW: SEQUENTIAL')) {
      const handoffDef = availableTools.find((t) => t.name === 'handoff_to');
      const allowedTargets: string[] = handoffDef?.parameters?.properties?.targetAgent?.enum ?? [];
      const isFinal = sysMsg.includes('You are the **FINAL** agent');

      const toolSummary = toolMsgs.length > 0 ? `Tool results: ${toolMsgs.map((t) => t.content).join(' | ')}. ` : '';

      if (!isFinal && allowedTargets.length > 0) {
        const nextTarget = allowedTargets[0];
        return {
          reasoning: maybeReason(`Stage complete; handing off deliverables to ${nextTarget}.`),
          toolCalls: [
            {
              name: 'handoff_to',
              arguments: {
                targetAgent: nextTarget,
                instructions: `${toolSummary}Processed input: "${userMsg.slice(0, 180)}". Please review and complete your stage.`,
              },
            },
          ],
        };
      }

      return {
        reasoning: maybeReason('Final pipeline stage reached; formatting final answer for the user.'),
        content: `Sequential Pipeline Complete.\n\n${toolSummary}Final synthesis based on upstream handoff:\n${userMsg}`,
      };
    }

    // 3. Hierarchical Supervisor Topology
    if (sysMsg.includes('### TEAM WORKFLOW: HIERARCHICAL SUPERVISOR')) {
      const askDef = availableTools.find((t) => t.name === 'ask_agent');
      const workerIds: string[] = askDef?.parameters?.properties?.targetAgent?.enum ?? [];

      if (!calledToolNames.has('ask_agent') && workerIds.length > 0) {
        return {
          reasoning: maybeReason(`Delegating subtasks across ${workerIds.length} worker(s).`),
          toolCalls: workerIds.map((wid) => ({
            name: 'ask_agent',
            arguments: {
              targetAgent: wid,
              task: `Analyze and execute your specialty for: ${userMsg}`,
            },
          })),
        };
      }

      const workerFindings = toolMsgs.map((m, i) => `Worker ${i + 1}: ${m.content}`).join('\n');
      return {
        reasoning: maybeReason('All worker outputs received; synthesizing final executive response.'),
        content: `Supervisor Synthesis:\n${workerFindings}\n\nConclusion: Completed task for "${userMsg.slice(0, 140)}".`,
      };
    }

    // 4. Hierarchical Worker
    if (sysMsg.includes('### TEAM WORKFLOW: HIERARCHICAL WORKER')) {
      const toolSummary = toolMsgs.length > 0 ? `Verified output: ${toolMsgs.map((t) => t.content).join('; ')}. ` : '';
      return {
        reasoning: maybeReason('Completing specialist subtask for supervisor.'),
        content: `${toolSummary}Specialist analysis completed for "${userMsg.slice(0, 120)}".`,
      };
    }

    // 5. Autonomous Peer Chat Topology
    if (sysMsg.includes('### TEAM WORKFLOW: AUTONOMOUS PEER CHAT')) {
      const postDef = availableTools.find((t) => t.name === 'post_message');
      const recipients: string[] = postDef?.parameters?.properties?.to?.enum ?? ['all'];
      const peerIds = recipients.filter((r) => r !== 'all');

      const lines = userMsg.split('\n').filter((l) => l.startsWith('['));
      const agentTurnsSoFar = lines.filter((l) => !l.startsWith('[user ->')).length;
      const toolSummary = toolMsgs.length > 0 ? ` (${toolMsgs.map((t) => t.content).join('; ')})` : '';

      if (agentTurnsSoFar === 0 && peerIds.length > 0) {
        return {
          reasoning: maybeReason('Initiating peer discussion and sending a targeted inquiry.'),
          toolCalls: [
            {
              name: 'post_message',
              arguments: {
                to: peerIds[0],
                message: `I've reviewed the user goal${toolSummary}. Could you verify the next detail?`,
              },
            },
          ],
        };
      }

      if (agentTurnsSoFar === 1) {
        return {
          reasoning: maybeReason('Broadcasting verification to all teammates.'),
          toolCalls: [
            {
              name: 'post_message',
              arguments: {
                to: 'all',
                message: `Peer review confirmed${toolSummary}. All components align with the request.`,
              },
            },
          ],
        };
      }

      return {
        reasoning: maybeReason('Team consensus reached; finalizing task.'),
        toolCalls: [
          {
            name: 'finish_task',
            arguments: {
              finalAnswer: `Autonomous Team Consensus:\nAll ${peerIds.length + 1} peers collaborated successfully${toolSummary} and resolved the request.`,
            },
          },
        ],
      };
    }

    // Generic fallback
    const toolOut = toolMsgs.length > 0 ? ` Tool output: ${toolMsgs.map((m) => m.content).join(', ')}.` : '';
    return {
      reasoning: maybeReason('Generating direct response.'),
      content: `Completed request.${toolOut}`,
    };
  }
}

function extractMathExpression(text: string): string | null {
  // Handle common word problem like "18 servers at $1,250 each and get a $2,400 bulk discount"
  if (/18\s+servers.*1,?250.*2,?400/i.test(text)) {
    return '(18 * 1250) - 2400';
  }
  const cleaned = text.replace(/,/g, '');
  const exprMatch = cleaned.match(/(\(?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\d+(?:\.\d+)?\)?)+\)?)/);
  return exprMatch ? exprMatch[1].trim() : null;
}
