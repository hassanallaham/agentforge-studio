import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { BaseTool } from '../../tools/BaseTool.js';
import type { Agent } from '../models/Agent.ts';
import type { ChatCompletionToolCall, ChatMessage, SequenceInfo, TeamMode, ToolInstance } from '../types.ts';
import { buildReasoningParams } from '../utils/reasoningConfig.ts';
import { parseAndValidateToolCall } from '../utils/toolValidator.ts';

export class GuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardrailError';
  }
}

export interface ExecutionContextOptions {
  maxTotalTurns?: number;
  maxRecursionDepth?: number;
  approvalTimeoutMs?: number;
}

export interface ChatLedgerEntry {
  from: string;
  to: string;
  content: string;
  timestamp: number;
}

interface PendingApproval {
  resolve: (decision: { approved: boolean; feedback: string }) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  onAbort: () => void;
}

export class ExecutionContext {
  runId: string;
  totalTurns: number;
  maxTotalTurns: number;
  maxRecursionDepth: number;
  approvalTimeoutMs: number;
  chatLedger: ChatLedgerEntry[];
  abortController: AbortController;
  pendingApprovals: Map<string, PendingApproval>;
  lastToolSignatureByAgent: Map<string, { signature: string; count: number }>;

  constructor({
    maxTotalTurns = 20,
    maxRecursionDepth = 4,
    approvalTimeoutMs = 300_000,
  }: ExecutionContextOptions = {}) {
    this.runId = crypto.randomUUID();
    this.totalTurns = 0;
    this.maxTotalTurns = maxTotalTurns;
    this.maxRecursionDepth = maxRecursionDepth;
    this.approvalTimeoutMs = approvalTimeoutMs;
    this.chatLedger = [];
    this.abortController = new AbortController();
    this.pendingApprovals = new Map();
    this.lastToolSignatureByAgent = new Map();
  }

  incrementTurn(): void {
    this.totalTurns++;
    if (this.totalTurns > this.maxTotalTurns) {
      this.abortController.abort();
      throw new GuardrailError(`Circuit Breaker: Exceeded max total turns (${this.maxTotalTurns})`);
    }
  }

  recordToolSignature(agentId: string, toolName: string, args: Record<string, unknown>): number {
    const signature = `${agentId}:${toolName}:${JSON.stringify(args)}`;
    const prev = this.lastToolSignatureByAgent.get(agentId);
    if (prev && prev.signature === signature) {
      prev.count += 1;
      return prev.count;
    }
    this.lastToolSignatureByAgent.set(agentId, { signature, count: 1 });
    return 1;
  }

  requestApproval(approvalId: string): Promise<{ approved: boolean; feedback: string }> {
    return new Promise((resolve, reject) => {
      if (this.abortController.signal.aborted) {
        reject(new Error('Run aborted while waiting for tool approval.'));
        return;
      }

      const timer = setTimeout(() => {
        const entry = this.pendingApprovals.get(approvalId);
        if (entry) {
          this.abortController.signal.removeEventListener('abort', entry.onAbort);
          this.pendingApprovals.delete(approvalId);
        }
        resolve({
          approved: false,
          feedback: 'Approval timed out without user response.',
        });
      }, this.approvalTimeoutMs);

      const onAbort = () => {
        clearTimeout(timer);
        this.pendingApprovals.delete(approvalId);
        reject(new Error('Run aborted while waiting for tool approval.'));
      };

      this.abortController.signal.addEventListener('abort', onAbort, { once: true });
      this.pendingApprovals.set(approvalId, { resolve, reject, timer, onAbort });
    });
  }

  resolveApproval(
    approvalId: string,
    { approved, feedback = '' }: { approved: boolean; feedback?: string },
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) return false;

    clearTimeout(pending.timer);
    this.abortController.signal.removeEventListener('abort', pending.onAbort);
    this.pendingApprovals.delete(approvalId);
    pending.resolve({ approved: Boolean(approved), feedback: feedback ?? '' });
    return true;
  }
}

export interface TeamRunnerConfig {
  mode: TeamMode;
  agents: Agent[];
  supervisorId?: string | null;
}

interface AgentStepResult {
  text?: string | null;
  handoff?: { targetAgent: string; instructions: string };
  chatMessage?: { to: string; message: string };
  finishedTask?: { finalAnswer: string };
}

export class TeamRunner extends EventEmitter {
  mode: TeamMode;
  agents: Map<string, Agent>;
  supervisorId: string | null;
  activeContext: ExecutionContext | null;

  constructor({ mode, agents, supervisorId = null }: TeamRunnerConfig) {
    super();
    if (!['sequential', 'hierarchical', 'autonomous'].includes(mode)) {
      throw new Error(`Unknown team mode: ${mode}`);
    }
    if (!agents || agents.length === 0) {
      throw new Error('TeamRunner requires at least one agent.');
    }
    this.mode = mode;
    this.agents = new Map(agents.map((a) => [a.id, a]));
    this.supervisorId = supervisorId;
    this.activeContext = null;

    if (this.mode === 'hierarchical') {
      if (!this.supervisorId || !this.agents.has(this.supervisorId)) {
        throw new Error('Hierarchical mode requires a valid supervisorId present in agents.');
      }
    }
  }

  async run(userPrompt: string, options: ExecutionContextOptions = {}): Promise<string> {
    if (!userPrompt || !userPrompt.trim()) {
      throw new Error('User prompt must be a non-empty string.');
    }

    const ctx = new ExecutionContext(options);
    this.activeContext = ctx;
    this.emit('team:started', { runId: ctx.runId, mode: this.mode });

    try {
      if (this.mode === 'sequential') {
        return await this._runSequential(userPrompt, ctx);
      }
      if (this.mode === 'hierarchical') {
        return await this._runHierarchical(userPrompt, ctx);
      }
      if (this.mode === 'autonomous') {
        return await this._runAutonomous(userPrompt, ctx);
      }
      throw new Error(`Unknown team mode: ${this.mode}`);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.emit('team:error', { message: err.message, runId: ctx.runId });
      throw err;
    } finally {
      this.activeContext = null;
    }
  }

  async _runSequential(userPrompt: string, ctx: ExecutionContext): Promise<string> {
    const order = Array.from(this.agents.keys());
    let activeId: string | null = order[0] ?? null;
    let currentInput = userPrompt;

    while (activeId) {
      const agent = this.agents.get(activeId);
      if (!agent) {
        throw new Error(`Sequential agent "${activeId}" not found.`);
      }

      const idx = order.indexOf(activeId);
      const nextAgent = idx + 1 < order.length ? (this.agents.get(order[idx + 1]) ?? null) : null;
      const prevAgent = idx - 1 >= 0 ? (this.agents.get(order[idx - 1]) ?? null) : null;

      const allowedTargets = [nextAgent?.id, prevAgent?.id].filter((v): v is string => Boolean(v));
      const sequenceInfo: SequenceInfo = {
        stepNumber: idx + 1,
        totalSteps: order.length,
        nextAgent: nextAgent
          ? { id: nextAgent.id, name: nextAgent.name, description: nextAgent.description }
          : null,
        prevAgent: prevAgent
          ? { id: prevAgent.id, name: prevAgent.name, description: prevAgent.description }
          : null,
      };

      const executionId = crypto.randomUUID();
      this.emit('agent:start', {
        executionId,
        parentExecutionId: null,
        agentId: agent.id,
        agentName: agent.name,
        mode: 'sequential',
        stepNumber: idx + 1,
        depth: 0,
      });

      const result = await this._executeAgentStep({
        agent,
        messages: [{ role: 'user', content: currentInput }],
        extraTools: allowedTargets.length > 0 ? [this._createHandoffTool(allowedTargets)] : [],
        sequenceInfo,
        ctx,
        depth: 0,
        executionId,
        parentExecutionId: null,
      });

      if (result.handoff) {
        this.emit('agent:handoff', {
          from: agent.id,
          to: result.handoff.targetAgent,
          instructions: result.handoff.instructions,
          executionId,
        });
        activeId = result.handoff.targetAgent;
        currentInput = `Handoff from ${agent.name}:\n${result.handoff.instructions}`;
      } else if (nextAgent) {
        // Auto-forward fallback so an intermediate agent never stalls the pipeline
        this.emit('agent:handoff', {
          from: agent.id,
          to: nextAgent.id,
          instructions: result.text || '',
          autoForwarded: true,
          executionId,
        });
        activeId = nextAgent.id;
        currentInput = `Output from ${agent.name}:\n${result.text || ''}`;
      } else {
        const finalOutput = result.text || '';
        this.emit('team:complete', {
          runId: ctx.runId,
          finalOutput,
          totalTurns: ctx.totalTurns,
        });
        return finalOutput;
      }
    }

    return '';
  }

  async _runHierarchical(userPrompt: string, ctx: ExecutionContext): Promise<string> {
    const supervisor = this.supervisorId ? this.agents.get(this.supervisorId) : undefined;
    if (!supervisor) {
      throw new Error('Supervisor agent not found.');
    }

    const workers = Array.from(this.agents.values()).filter((a) => a.id !== this.supervisorId);
    const extraTools = workers.length > 0 ? [this._createAskAgentTool(workers, ctx, 0)] : [];
    const executionId = crypto.randomUUID();

    this.emit('agent:start', {
      executionId,
      parentExecutionId: null,
      agentId: supervisor.id,
      agentName: supervisor.name,
      mode: 'hierarchical',
      role: 'supervisor',
      depth: 0,
    });

    const result = await this._executeAgentStep({
      agent: supervisor,
      messages: [{ role: 'user', content: userPrompt }],
      extraTools,
      ctx,
      depth: 0,
      executionId,
      parentExecutionId: null,
    });

    const finalOutput = result.text || '';
    this.emit('team:complete', {
      runId: ctx.runId,
      finalOutput,
      totalTurns: ctx.totalTurns,
    });
    return finalOutput;
  }

  async _runAutonomous(userPrompt: string, ctx: ExecutionContext): Promise<string> {
    const agentList = Array.from(this.agents.values());
    ctx.chatLedger.push({
      from: 'user',
      to: 'all',
      content: userPrompt,
      timestamp: Date.now(),
    });

    let turnIndex = 0;
    let priorityId: string | null = null;

    while (!ctx.abortController.signal.aborted) {
      let speaker: Agent;
      if (priorityId) {
        speaker = this.agents.get(priorityId)!;
        priorityId = null;
      } else {
        speaker = agentList[turnIndex % agentList.length];
        turnIndex++;
      }

      const history = ctx.chatLedger
        .filter((m) => m.to === 'all' || m.to === speaker.id || m.from === speaker.id)
        .map((m) => `[${m.from} -> ${m.to}]: ${m.content}`)
        .join('\n');

      const executionId = crypto.randomUUID();
      this.emit('agent:start', {
        executionId,
        parentExecutionId: null,
        agentId: speaker.id,
        agentName: speaker.name,
        mode: 'autonomous',
        role: 'peer',
        depth: 0,
      });

      const result = await this._executeAgentStep({
        agent: speaker,
        messages: [
          {
            role: 'user',
            content: `Team Chat History:\n${history}\n\nYour turn.`,
          },
        ],
        extraTools: this._createAutonomousTools(agentList, speaker.id),
        ctx,
        depth: 0,
        executionId,
        parentExecutionId: null,
      });

      if (result.finishedTask) {
        const finalOutput = result.finishedTask.finalAnswer;
        this.emit('team:complete', {
          runId: ctx.runId,
          finalOutput,
          totalTurns: ctx.totalTurns,
        });
        return finalOutput;
      }

      const msgPayload =
        result.chatMessage ||
        (result.text ? { to: 'all', message: result.text } : null);

      if (msgPayload) {
        const entry: ChatLedgerEntry = {
          from: speaker.id,
          to: msgPayload.to,
          content: msgPayload.message,
          timestamp: Date.now(),
        };
        ctx.chatLedger.push(entry);
        this.emit('chat:message', entry);

        if (msgPayload.to !== 'all' && this.agents.has(msgPayload.to)) {
          priorityId = msgPayload.to;
        }
      }
    }

    throw new Error('Autonomous run aborted.');
  }

  async _executeAgentStep({
    agent,
    messages,
    extraTools = [],
    sequenceInfo = null,
    ctx,
    depth,
    executionId = crypto.randomUUID(),
    parentExecutionId = null,
  }: {
    agent: Agent;
    messages: ChatMessage[];
    extraTools?: ToolInstance[];
    sequenceInfo?: SequenceInfo | null;
    ctx: ExecutionContext;
    depth: number;
    executionId?: string;
    parentExecutionId?: string | null;
  }): Promise<AgentStepResult> {
    if (depth > ctx.maxRecursionDepth) {
      throw new GuardrailError(
        `Max recursion depth (${ctx.maxRecursionDepth}) exceeded at ${agent.id}`,
      );
    }

    const startedAt = Date.now();
    const allTools: ToolInstance[] = [...agent.tools, ...extraTools];
    const toolSchemas = allTools.map((t) => t.toOpenAISchema());
    const conversation: ChatMessage[] = [
      {
        role: 'system',
        content: agent.buildSystemPrompt({
          mode: this.mode,
          agentsMap: this.agents,
          supervisorId: this.supervisorId,
          sequenceInfo,
        }),
      },
      ...messages,
    ];

    const emitComplete = () => {
      this.emit('agent:complete', {
        executionId,
        parentExecutionId,
        agentId: agent.id,
        agentName: agent.name,
        depth,
        durationMs: Date.now() - startedAt,
      });
    };

    while (!ctx.abortController.signal.aborted) {
      ctx.incrementTurn();

      const { assistantMessage } = await this._streamCompletion({
        agent,
        conversation,
        toolSchemas,
        ctx,
        executionId,
        parentExecutionId,
      });
      conversation.push(assistantMessage);

      if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
        emitComplete();
        return { text: assistantMessage.content };
      }

      // Check if any call in this batch is a control-flow tool or needs validation
      const validatedCalls: Array<{
        toolCall: ChatCompletionToolCall;
        toolInstance?: ToolInstance;
        args?: Record<string, unknown>;
        errorMsg?: string;
      }> = [];

      for (const toolCall of assistantMessage.tool_calls) {
        const validation = parseAndValidateToolCall(toolCall, allTools);
        if (!validation.ok) {
          this.emit('agent:warning', {
            executionId,
            parentExecutionId,
            agentId: agent.id,
            reason: validation.errorMsg,
          });
          validatedCalls.push({ toolCall, errorMsg: validation.errorMsg });
          continue;
        }

        const { toolInstance, args } = validation;

        // Intercept Control-Flow Tools immediately
        if (toolInstance.name === 'handoff_to') {
          emitComplete();
          return {
            handoff: {
              targetAgent: String(args.targetAgent),
              instructions: String(args.instructions),
            },
          };
        }
        if (toolInstance.name === 'post_message') {
          emitComplete();
          return {
            chatMessage: {
              to: String(args.to),
              message: String(args.message),
            },
          };
        }
        if (toolInstance.name === 'finish_task') {
          emitComplete();
          return {
            finishedTask: {
              finalAnswer: String(args.finalAnswer),
            },
          };
        }

        validatedCalls.push({ toolCall, toolInstance, args });
      }

      // Execute validated native/ask_agent calls (concurrently if multiple in one turn,
      // while awaiting HITL approvals when required)
      const toolResultMessages = await Promise.all(
        validatedCalls.map(async (item): Promise<ChatMessage> => {
          if (item.errorMsg || !item.toolInstance || !item.args) {
            return {
              role: 'tool',
              tool_call_id: item.toolCall.id,
              content: item.errorMsg ?? 'Invalid tool call.',
            };
          }

          const { toolInstance, args, toolCall } = item;

          // Duplicate Call Detector (Anti-Loop)
          const repeatCount = ctx.recordToolSignature(agent.id, toolInstance.name, args);
          if (repeatCount >= 2) {
            const warnMsg = `Warning: You already called "${toolInstance.name}" with these exact arguments. Use the previous result or try a different approach.`;
            this.emit('agent:warning', {
              executionId,
              parentExecutionId,
              agentId: agent.id,
              reason: warnMsg,
            });
            return {
              role: 'tool',
              tool_call_id: toolCall.id,
              content: warnMsg,
            };
          }

          // Human-in-the-Loop Approval Gate
          if (toolInstance.requiresApproval) {
            const approvalId = crypto.randomUUID();
            this.emit('agent:approval_required', {
              runId: ctx.runId,
              executionId,
              approvalId,
              agentId: agent.id,
              agentName: agent.name,
              tool: toolInstance.name,
              args,
            });

            const decision = await ctx.requestApproval(approvalId);
            if (!decision.approved) {
              const guidance = decision.feedback?.trim()
                ? ` User guidance: "${decision.feedback.trim()}"`
                : '';
              const rejectionMessage = `Action prevented: The user denied permission to execute "${toolInstance.name}".${guidance} Do not retry the exact same blocked action; adjust your approach accordingly.`;

              this.emit('agent:approval_denied', {
                runId: ctx.runId,
                executionId,
                approvalId,
                agentId: agent.id,
                tool: toolInstance.name,
                feedback: decision.feedback || null,
              });

              return {
                role: 'tool',
                tool_call_id: toolCall.id,
                content: rejectionMessage,
              };
            }
          }

          this.emit('agent:tool_call', {
            executionId,
            parentExecutionId,
            agentId: agent.id,
            tool: toolInstance.name,
            args,
          });

          try {
            const output = await toolInstance.execute(args, {
              ctx,
              depth: depth + 1,
              parentExecutionId: executionId,
            });
            return {
              role: 'tool',
              tool_call_id: toolCall.id,
              content: typeof output === 'string' ? output : JSON.stringify(output),
            };
          } catch (err) {
            if (err instanceof GuardrailError || ctx.abortController.signal.aborted) {
              throw err;
            }
            const errMsg = err instanceof Error ? err.message : String(err);
            this.emit('agent:warning', {
              executionId,
              parentExecutionId,
              agentId: agent.id,
              reason: `Tool "${toolInstance.name}" failed: ${errMsg}`,
            });
            return {
              role: 'tool',
              tool_call_id: toolCall.id,
              content: `Tool execution failed: ${errMsg}`,
            };
          }
        }),
      );

      conversation.push(...toolResultMessages);
    }

    throw new Error('Agent execution aborted.');
  }

  async _streamCompletion({
    agent,
    conversation,
    toolSchemas,
    ctx,
    executionId,
    parentExecutionId,
  }: {
    agent: Agent;
    conversation: ChatMessage[];
    toolSchemas: Array<Record<string, unknown>>;
    ctx: ExecutionContext;
    executionId: string;
    parentExecutionId: string | null;
  }): Promise<{ assistantMessage: ChatMessage; reasoning: string }> {
    const reasoningParams = buildReasoningParams(agent.providerType, agent.reasoningMode);
    const response = await agent.llmClient.chat.completions.create(
      {
        model: agent.model,
        messages: conversation,
        tools: toolSchemas.length > 0 ? toolSchemas : undefined,
        temperature: agent.temperature,
        stream: true,
        ...reasoningParams,
      },
      { signal: ctx.abortController.signal },
    );

    // Fallback if a client returns a non-streaming completion object
    if (response && typeof (response as any)[Symbol.asyncIterator] !== 'function' && (response as any).choices) {
      const msg = (response as any).choices[0]?.message ?? { role: 'assistant', content: null };
      if (msg.reasoning_content) {
        this.emit('agent:reasoning_token', {
          executionId,
          parentExecutionId,
          agentId: agent.id,
          token: msg.reasoning_content,
        });
      }
      if (msg.content) {
        this.emit('agent:token', {
          executionId,
          parentExecutionId,
          agentId: agent.id,
          token: msg.content,
        });
      }
      return {
        assistantMessage: {
          role: 'assistant',
          content: msg.content ?? null,
          ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}),
        },
        reasoning: msg.reasoning_content || '',
      };
    }

    let content = '';
    let reasoning = '';
    let insideInlineThinkTag = false;
    let inlineBuffer = '';
    const toolCallsMap = new Map<number, ChatCompletionToolCall>();

    const partialSuffixLength = (text: string, tag: string): number => {
      const maxCheck = Math.min(text.length, tag.length - 1);
      for (let len = maxCheck; len >= 1; len--) {
        if (tag.startsWith(text.slice(-len))) {
          return len;
        }
      }
      return 0;
    };

    const flushInlineBuffer = (isFinal: boolean) => {
      while (inlineBuffer.length > 0) {
        if (!insideInlineThinkTag) {
          const openIdx = inlineBuffer.indexOf('<think>');
          if (openIdx === -1) {
            const hold = isFinal ? 0 : partialSuffixLength(inlineBuffer, '<think>');
            const emitText = inlineBuffer.slice(0, inlineBuffer.length - hold);
            if (emitText) {
              content += emitText;
              this.emit('agent:token', {
                executionId,
                parentExecutionId,
                agentId: agent.id,
                token: emitText,
              });
            }
            inlineBuffer = inlineBuffer.slice(inlineBuffer.length - hold);
            break;
          } else {
            const before = inlineBuffer.slice(0, openIdx);
            if (before) {
              content += before;
              this.emit('agent:token', {
                executionId,
                parentExecutionId,
                agentId: agent.id,
                token: before,
              });
            }
            insideInlineThinkTag = true;
            inlineBuffer = inlineBuffer.slice(openIdx + '<think>'.length);
          }
        } else {
          const closeIdx = inlineBuffer.indexOf('</think>');
          if (closeIdx === -1) {
            const hold = isFinal ? 0 : partialSuffixLength(inlineBuffer, '</think>');
            const emitThought = inlineBuffer.slice(0, inlineBuffer.length - hold);
            if (emitThought) {
              reasoning += emitThought;
              this.emit('agent:reasoning_token', {
                executionId,
                parentExecutionId,
                agentId: agent.id,
                token: emitThought,
              });
            }
            inlineBuffer = inlineBuffer.slice(inlineBuffer.length - hold);
            break;
          } else {
            const thoughtPart = inlineBuffer.slice(0, closeIdx);
            if (thoughtPart) {
              reasoning += thoughtPart;
              this.emit('agent:reasoning_token', {
                executionId,
                parentExecutionId,
                agentId: agent.id,
                token: thoughtPart,
              });
            }
            insideInlineThinkTag = false;
            inlineBuffer = inlineBuffer.slice(closeIdx + '</think>'.length);
          }
        }
      }
    };

    for await (const chunk of response as AsyncIterable<any>) {
      if (ctx.abortController.signal.aborted) {
        throw new Error('Stream aborted.');
      }

      const delta = chunk?.choices?.[0]?.delta;
      if (!delta) continue;

      const rToken = delta.reasoning_content || delta.reasoning;
      if (rToken) {
        reasoning += rToken;
        this.emit('agent:reasoning_token', {
          executionId,
          parentExecutionId,
          agentId: agent.id,
          token: rToken,
        });
      }

      if (delta.content) {
        inlineBuffer += delta.content;
        flushInlineBuffer(false);
      }

      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!toolCallsMap.has(idx)) {
            toolCallsMap.set(idx, {
              id: tc.id || `call_${idx}`,
              type: 'function',
              function: { name: '', arguments: '' },
            });
          }
          const entry = toolCallsMap.get(idx)!;
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.function.name += tc.function.name;
          if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
        }
      }
    }

    flushInlineBuffer(true);

    const assistantMessage: ChatMessage = {
      role: 'assistant',
      content: content || null,
    };

    if (toolCallsMap.size > 0) {
      assistantMessage.tool_calls = Array.from(toolCallsMap.values());
    }

    return { assistantMessage, reasoning };
  }

  _createHandoffTool(allowedIds: string[]): ToolInstance {
    const targetsInfo = allowedIds
      .map((id) => {
        const a = this.agents.get(id);
        return a ? `- "${a.id}" (${a.name}): ${a.description}` : `- "${id}"`;
      })
      .join('\n');

    return new BaseTool({
      name: 'handoff_to',
      description: `Transfer control and pass your completed work or revision request to the next or previous agent.\nAllowed targets:\n${targetsInfo}`,
      parameters: {
        type: 'object',
        properties: {
          targetAgent: {
            type: 'string',
            enum: allowedIds,
            description: 'The exact ID of the agent receiving control.',
          },
          instructions: {
            type: 'string',
            description: 'Context, findings, or specific instructions for the receiving agent.',
          },
        },
        required: ['targetAgent', 'instructions'],
      },
    }) as unknown as ToolInstance;
  }

  _createAskAgentTool(workers: Agent[], ctx: ExecutionContext, currentDepth: number): ToolInstance {
    const rosterList = workers
      .map((w) => `- "${w.id}" (${w.name}): ${w.description}`)
      .join('\n');

    const tool = new BaseTool({
      name: 'ask_agent',
      description: `Delegate a specific question or subtask to a specialized coworker and wait for their response.\nAvailable coworkers:\n${rosterList}`,
      parameters: {
        type: 'object',
        properties: {
          targetAgent: {
            type: 'string',
            enum: workers.map((w) => w.id),
            description: 'The exact ID of the coworker to ask.',
          },
          task: {
            type: 'string',
            description: 'Clear, self-contained instructions or questions for the coworker.',
          },
        },
        required: ['targetAgent', 'task'],
      },
    }) as unknown as ToolInstance;

    tool.execute = async (args, runtime = {}) => {
      const targetAgent = String(args.targetAgent);
      const task = String(args.task);
      const worker = this.agents.get(targetAgent);
      if (!worker) {
        throw new Error(`Coworker "${targetAgent}" not found.`);
      }

      const childExecutionId = crypto.randomUUID();
      const parentExecutionId =
        typeof runtime.parentExecutionId === 'string' ? runtime.parentExecutionId : null;
      const childDepth = typeof runtime.depth === 'number' ? runtime.depth : currentDepth + 1;

      this.emit('agent:ask', {
        from: this.supervisorId,
        to: worker.id,
        task,
        parentExecutionId,
        childExecutionId,
      });
      this.emit('agent:start', {
        executionId: childExecutionId,
        parentExecutionId,
        agentId: worker.id,
        agentName: worker.name,
        mode: 'hierarchical',
        role: 'worker',
        depth: childDepth,
      });

      const subResult = await this._executeAgentStep({
        agent: worker,
        messages: [{ role: 'user', content: task }],
        extraTools: [],
        ctx: (runtime.ctx as ExecutionContext) || ctx,
        depth: childDepth,
        executionId: childExecutionId,
        parentExecutionId,
      });

      const replyText = subResult.text || 'Task completed with no text output.';
      this.emit('agent:reply', {
        from: worker.id,
        to: this.supervisorId,
        reply: replyText,
        parentExecutionId,
        childExecutionId,
      });
      return replyText;
    };

    return tool;
  }

  _createAutonomousTools(allAgents: Agent[], speakerId: string): ToolInstance[] {
    const peerIds = allAgents.filter((a) => a.id !== speakerId).map((a) => a.id);

    const postMessageTool = new BaseTool({
      name: 'post_message',
      description:
        'Send a message to the team chat. Use "all" to broadcast to everyone, or select a specific agent ID for a private direct message.',
      parameters: {
        type: 'object',
        properties: {
          to: {
            type: 'string',
            enum: ['all', ...peerIds],
            description: 'Recipient: "all" for public group chat, or a peer agent ID for a private message.',
          },
          message: {
            type: 'string',
            description: 'Your update, question, or contribution.',
          },
        },
        required: ['to', 'message'],
      },
    }) as unknown as ToolInstance;

    const finishTaskTool = new BaseTool({
      name: 'finish_task',
      description:
        'Call this ONLY when the user’s original request has been completely solved and verified by the team.',
      parameters: {
        type: 'object',
        properties: {
          finalAnswer: {
            type: 'string',
            description: 'The complete, polished final response to deliver back to the user.',
          },
        },
        required: ['finalAnswer'],
      },
    }) as unknown as ToolInstance;

    return [postMessageTool, finishTaskTool];
  }
}
