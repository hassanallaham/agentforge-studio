## in the same application or server what are the possible methods to make AI agents comunicate with each others (I mean: if I am building an app which includes three or more AI agents that should be able to comunicate with each others, what are the methods/workflows that I can use to let them know about each other and give them the ability to ask each others or delegate tasks to each others)

To make three or more AI agents communicate, discover one another, and delegate tasks within the same application or server, I would start with the Tool-Calling (Agents-as-Tools) pattern or a Central Orchestrator/Supervisor, as these provide the easiest debugging and deterministic control before moving to complex autonomous networks.
Here are the primary architectural patterns and mechanisms used to enable agent-to-agent communication:

1. Communication & Discovery Patterns (How they know about each other)

• **Agents-as-Tools (Direct Delegation):** You wrap each specialized agent inside a standard function/tool definition (using JSON Schema) and pass those tools to other agents. When Agent A needs help, its LLM triggers a tool call (e.g., ask_research_agent(query="...")). Your application code intercepts this call, executes Agent B, and returns the text output back to Agent A as the tool result.
• **Central Supervisor / Router (Hub-and-Spoke):** A primary "Manager" agent holds a directory (via system prompts or tool definitions) of all available worker agents and their capabilities. Worker agents do not know about each other; they only report back to the Supervisor, which routes information and next steps between them.
• **Handoffs (State/Control Transfer):** Instead of waiting for a response like a function call, Agent A completely transfers the active conversation thread and control to Agent B (e.g., transfer_to_billing_agent()). Agent B takes over the user interaction from that point forward.
• **Shared Blackboard / State Object:** All agents read from and write to a central, structured memory store (such as a shared JSON state, Python dictionary, or Redis cache). Agents discover what others have done by inspecting the shared state rather than messaging each other directly.

2. Execution & Workflow Mechanisms (How messages move)

Pattern: Graph / State Machine
Mechanism: Nodes (agents) pass a central State object along directed or conditional edges (e.g., LangGraph).
Best For: Complex, cyclical workflows with strict guardrails.
Key Trade-off: Requires upfront architectural design of all paths.

Pattern: Sequential / Pipeline
Mechanism: Output of Agent A is injected directly into the prompt context of Agent B.
Best For: Linear tasks (e.g., Draft => Review => Format).
Key Trade-off: Zero flexibility if an earlier step needs re-work.

Pattern: Event-Driven / Pub-Sub
Mechanism: Agents subscribe to an internal message broker or event loop (e.g., asyncio queues, AutoGen).
Best For: Asynchronous, parallel tasks where multiple agents react to one event.
Key Trade-off: Harder to trace infinite loops and race conditions.

Pattern: Group Chat / Round-Robin
Mechanism: A shared message history array is appended to by every agent; a selector picks who speaks next.
Best For: Brainstorming, debate, or multi-perspective consensus.
Key Trade-off: High token consumption as context grows rapidly.

3. Essential Guardrails for In-App Agent Communication

When agents can call each other freely, you must build three safeguards into your server logic:
• Max Turns / Recursion Limits: Set a strict counter (e.g., max_hops = 5) so Agent A and Agent B don't get stuck in an infinite loop politely thanking or asking each other for clarification.
• Context Filtering: Pass only the relevant payload or summary between agents rather than dumping the entire raw conversation history, which saves tokens and prevents prompt confusion.
• Structured Outputs: Force agents to communicate via strict JSON schemas when delegating tasks so the receiving agent gets clean parameters rather than conversational fluff.

If you'd like, share a bit more about your setup so I can recommend a specific implementation structure:
• Tech stack: Which programming language or agent framework (e.g., LangGraph, CrewAI, AutoGen, OpenAI SDK, or custom code) are you using?
• Workflow style: Should agents collaborate dynamically in real time, or follow a predictable step-by-step pipeline?
===================
I am planning to use node js to build an app that uses openai-compatible llm provider and a pre-made tools (where every tool is a javascript file that can be build using a special class)
I want to give the user the ability to:
1- build AI agents (assign tools to every agent, set the system prompt which I believe would be a template that permit modification by injection according to the cases mentioned below), then
2- be able to create team of agents in one of three types:
1- Sequential: user => Agent A => Agent B (can have the ability to return call back Agent A or follow sequence) => Agent C => user
2- Hierarchical (Supervisor/workers): the supervior agent gives sub task to a coworker which returns results to the supervior. user <=> Supervisor Agent <=> worker agents
3- Autonomous: No leader or supervior, and all agents work togather to solve the given task

I believe that I can use agent as a tool to:
1- delegate a task to agent where agent recieved the task will continue without returning back to the source one
2- ask agent where the agent recieved the task or question returns the answer/solution back to the source agent which will then continue to solve the main task.
3- a chat where every agent can send a private message or public message to another agent or send a public message to every agent in he chat. I believe this last tool would be best for Autonomous teams.

---

Your architecture is clean, modular, and completely achievable in Node.js using an OpenAI-compatible SDK. Because your tools are already JS classes, treating agents as dynamic tool factories is the exact pattern you should build around.
Here is how to structure your runtime engine, dynamic prompt injection, and the three team topologies.

## 1. The Core Engine: Dynamic Agent-as-Tool Factory

In your runtime, every Agent instance should have a run(input, context) method and a toTool() method that converts it into a standard OpenAI tool schema.

```javascript
class Agent {
	constructor({
		id,
		name,
		description,
		systemPromptTemplate,
		tools = [],
		llmClient,
	}) {
		this.id = id;
		this.name = name;
		this.description = description; // Crucial: tells other agents what this agent does
		this.systemPromptTemplate = systemPromptTemplate;
		this.tools = tools;
		this.llmClient = llmClient;
	}

	// Inject team context dynamically right before execution
	buildSystemPrompt(teamContext) {
		return this.systemPromptTemplate
			.replace("{{TEAM_MODE}}", teamContext.mode)
			.replace("{{TEAM_ROSTER}}", teamContext.rosterDescription)
			.replace("{{ROLE_INSTRUCTIONS}}", teamContext.roleInstructions);
	}

	async run(messages, teamContext) {
		// Standard OpenAI tool-calling loop
		// Executes native JS tools AND injected Agent-Tools
	}
}
```

## 2. Implementing Your 3 Communication Tools

When a team starts, your Team Runner inspects the topology and dynamically injects specialized communication tools into each agent's tools array.

A. ask_agent (Synchronous Request-Response)

• Mechanism: A standard blocking tool call.

• Execution: Agent A calls ask_agent({ targetAgent: "AgentB", question: "..." }). Your runner pauses Agent A's loop, instantiates a fresh message thread for Agent B with that question, awaits Agent B's final text response, and feeds it back to Agent A as the tool role message.

B. delegate_or_handoff (Asynchronous Control Transfer)

• Mechanism: A loop-breaking tool call.

• Execution: When Agent A calls handoff_to({ targetAgent: "AgentB", summary: "..." }), your runner immediately exits Agent A's LLM loop without making another completion call for Agent A. It switches the activeAgent pointer in your runner to Agent B and passes the summary/state as Agent B's user prompt.

C. team_chat (Pub-Sub / Shared Ledger for Autonomous Teams)

• Mechanism: Instead of nested function calls, give agents a post_message({ to: "all" | "AgentName", message: "..." }) tool and a mark_task_complete({ finalAnswer: "..." }) tool.

• Execution: Maintain a shared chatHistory array in the Team Runner. Rather than running all agents simultaneously (which causes race conditions), run an Orchestrator Loop: 1. Inspect the last message in chatHistory. 2. If to === "AgentB", trigger Agent B next. 3. If to === "all", either use a lightweight router LLM call to pick who should speak next, or run agents in a round-robin turn, injecting the unseen chatHistory into their context.

## 3. Mapping Topologies to Prompt Injection & Tools

Your Team Runner configures each agent differently depending on the user's selected team type:

### Team Type: 1. Sequential

**Injected Tools:** handoff_to (restricted to Next Agent, and optionally Previous Agent for revisions)

**Prompt Injection ({{ROLE_INSTRUCTIONS}}):** "You are step X in a pipeline. Complete your part, then call handoff_to the next agent. If input is flawed, hand back to the previous agent."

**Execution Flow:** while (activeAgent !== null) loop. Ends when the final agent outputs text without calling handoff_to.

### Team Type: 2. Hierarchical

**Injected Tools:** Supervisor: ask_agent (for all workers). Workers: Native tools only

**Prompt Injection ({{ROLE_INSTRUCTIONS}}):** Supervisor: "Break down the user's goal. Delegate subtasks using ask_agent. Synthesize final answer."<br>Workers: "Solve the specific request concisely."

**Execution Flow:** Single outer loop on Supervisor. Workers run as isolated sub-loops inside tool executions.

### Team Type: 3. Autonomous

**Injected Tools:** post_message, finish_task

**Prompt Injection ({{ROLE_INSTRUCTIONS}}):** "Collaborate with your peers in {{TEAM_ROSTER}}. Use post_message to share findings or ask peers. Call finish_task only when consensus is reached."

**Execution Flow:** Turn-based event loop reading from a shared EventEmitter or message array until finish_task is called.

## 4. Three Node.js Pitfalls to Solve Early

**1. Shared Execution Context (AsyncLocalStorage):** Pass a context object containing callDepth, sharedMemory, and abortSignal down through every tool execution. Increment callDepth every time ask_agent or handoff_to is triggered, and throw a controlled error if callDepth > 10 to prevent infinite loops (e.g., Agent A and Agent B handing off back and forth forever).

**2. Real-Time UI Streaming (EventEmitter):**
Since multi-agent runs take several seconds, have your Team Runner extend Node's EventEmitter. Emit events like agent:start, agent:tool_call, agent:message, and team:complete so your frontend (via WebSockets or SSE) can show users which agent is currently thinking or talking.

**3. JSON Schema Validation:** Ensure every agent has a clean, URL-safe slug (e.g., research_specialist rather than Research Specialist!) so LLM tool-calling enums (enum: ["research_specialist", "coder"]) work reliably across different OpenAI-compatible providers.

## 5. The TeamRunner state machine (handling the while loops, turn-taking, and recursion limits in Node.js)

To build a reliable TeamRunner in Node.js, the cleanest approach is to separate Execution State (turn counts, recursion depth, shared chat history, and abort signals) from the Agent Loop itself.
Here is a complete, production-ready blueprint for the TeamRunner state machine supporting all three topologies (sequential, hierarchical, and autonomous).

### 1. The Execution Context (TeamState)

Create a fresh state object for every user run. Passing this down through every agent and tool call gives you global circuit breakers, recursion tracking, and shared memory without polluting global variables.

```javascript
import { EventEmitter } from "events";

class ExecutionContext {
	constructor({ maxTotalTurns = 20, maxRecursionDepth = 4 } = {}) {
		this.totalTurns = 0; // Global LLM call counter across all agents
		this.maxTotalTurns = maxTotalTurns;
		this.maxRecursionDepth = maxRecursionDepth;
		this.chatLedger = []; // Shared log for Autonomous mode
		this.abortController = new AbortController();
	}

	incrementTurn() {
		this.totalTurns++;
		if (this.totalTurns > this.maxTotalTurns) {
			this.abortController.abort();
			throw new Error(
				`Circuit Breaker: Exceeded max total turns (${this.maxTotalTurns})`,
			);
		}
	}
}
```

### 2. The TeamRunner State Machine

TeamRunner extends EventEmitter so your API/UI can listen to live state transitions (agent:thinking, agent:handoff, agent:ask, chat:message).

```javascript
export class TeamRunner extends EventEmitter {
  constructor({ mode, agents, supervisorId = null, llmClient }) {
    super();
    this.mode = mode; // 'sequential' | 'hierarchical' | 'autonomous'
    this.agents = new Map(agents.map(a => [a.id, a]));
    this.supervisorId = supervisorId;
    this.llmClient = llmClient;
  }

  async run(userPrompt, options = {}) {
    const ctx = new ExecutionContext(options);

    try {
      switch (this.mode) {
        case 'sequential':
          return await this._runSequential(userPrompt, ctx);
        case 'hierarchical':
          return await this._runHierarchical(userPrompt, ctx);
        case 'autonomous':
          return await this._runAutonomous(userPrompt, ctx);
        default:
          throw new Error(`Unknown team mode: ${this.mode}`);
      }
    } catch (error) {
      this.emit('team:error', error);
      throw error;
    }
  }

```

### 3. Implementing the Three Topology Loops

**A. Sequential Mode (Handoff State Machine)**

In sequential mode, a pointer (activeAgentId) moves forward—or backward if an agent requests a revision—until an agent produces a final response without calling handoff_to.

```javascript
async _runSequential(userPrompt, ctx) {
    const agentOrder = Array.from(this.agents.keys());
    let activeAgentId = agentOrder[0];
    let currentInput = userPrompt;

    while (activeAgentId) {
      ctx.incrementTurn();
      const agent = this.agents.get(activeAgentId);
      const idx = agentOrder.indexOf(activeAgentId);

      // Determine allowed handoff targets (Next agent, and optionally Previous)
      const allowedTargets = [];
      if (idx + 1 < agentOrder.length) allowedTargets.push(agentOrder[idx + 1]);
      if (idx - 1 >= 0) allowedTargets.push(agentOrder[idx - 1]);

      const handoffTool = this._createHandoffTool(allowedTargets);

      this.emit('agent:start', { agentId: agent.id, mode: 'sequential' });

      // Execute single agent loop; returns { text, handoff }
      const result = await this._executeAgentStep({
        agent,
        messages: [{ role: 'user', content: currentInput }],
        extraTools: allowedTargets.length > 0 ? [handoffTool] : [],
        ctx,
        depth: 0
      });

      if (result.handoff) {
        this.emit('agent:handoff', { from: agent.id, to: result.handoff.targetAgent });
        activeAgentId = result.handoff.targetAgent;
        currentInput = `Handoff from ${agent.name}:\n${result.handoff.instructions}`;
      } else {
        // No handoff called -> pipeline finished
        this.emit('team:complete', { finalOutput: result.text });
        return result.text;
      }
    }
  }

```

**B. Hierarchical Mode (Supervisor + Recursive Sub-Calls)**

The Supervisor runs a standard tool loop. Every worker is wrapped in an ask_agent tool. The depth counter prevents infinite nesting (e.g., if you ever allow workers to have sub-workers).

```javascript
async _runHierarchical(userPrompt, ctx) {
    const supervisor = this.agents.get(this.supervisorId);
    const workers = Array.from(this.agents.values()).filter(a => a.id !== this.supervisorId);

    const askWorkerTool = this._createAskAgentTool(workers, ctx, 0);

    const result = await this._executeAgentStep({
      agent: supervisor,
      messages: [{ role: 'user', content: userPrompt }],
      extraTools: [askWorkerTool],
      ctx,
      depth: 0
    });

    this.emit('team:complete', { finalOutput: result.text });
    return result.text;
  }

```

**C. Autonomous Mode (Turn-Based Shared Ledger)**

Instead of agents calling each other directly, they read from ctx.chatLedger and append messages using a post_message tool. A deterministic turn scheduler rotates through agents (or prioritizes a directly mentioned agent) until someone calls finish_task.

```javascript
async _runAutonomous(userPrompt, ctx) {
    const agentList = Array.from(this.agents.values());
    ctx.chatLedger.push({ from: 'user', to: 'all', content: userPrompt });

    let turnIndex = 0;
    let nextPriorityAgentId = null;

    while (true) {
      ctx.incrementTurn();

      // Pick next speaker: either the agent explicitly messaged, or round-robin
      const speaker = nextPriorityAgentId
        ? this.agents.get(nextPriorityAgentId)
        : agentList[turnIndex % agentList.length];

      nextPriorityAgentId = null;
      turnIndex++;

      // Filter ledger so agent only sees public ('all') or private messages meant for them
      const visibleHistory = ctx.chatLedger
        .filter(m => m.to === 'all' || m.to === speaker.id || m.from === speaker.id)
        .map(m => `[${m.from} -> ${m.to}]: ${m.content}`)
        .join('\n');

      const chatTools = this._createAutonomousTools(agentList, speaker.id);

      const result = await this._executeAgentStep({
        agent: speaker,
        messages: [{ role: 'user', content: `Current Team Chat:\n${visibleHistory}\n\nYour turn.` }],
        extraTools: chatTools,
        ctx,
        depth: 0
      });

      if (result.finishedTask) {
        this.emit('team:complete', { finalOutput: result.finishedTask.finalAnswer });
        return result.finishedTask.finalAnswer;
      }

      if (result.chatMessage) {
        ctx.chatLedger.push({
          from: speaker.id,
          to: result.chatMessage.to,
          content: result.chatMessage.message
        });
        this.emit('chat:message', ctx.chatLedger.at(-1));

        // If private message sent to a specific peer, let them speak next
        if (result.chatMessage.to !== 'all' && this.agents.has(result.chatMessage.to)) {
          nextPriorityAgentId = result.chatMessage.to;
        }
      }
    }
  }

```

### 4. Core Single-Agent Execution Loop (\_executeAgentStep)

This internal method handles an individual agent's native tool calls while intercepting special Control-Flow Tools (handoff_to, post_message, finish_task) to break the loop immediately.

```javascript
async _executeAgentStep({ agent, messages, extraTools, ctx, depth }) {
    if (depth > ctx.maxRecursionDepth) {
      throw new Error(`Max recursion depth (${ctx.maxRecursionDepth}) exceeded at agent ${agent.id}`);
    }

    const allTools = [...agent.tools, ...extraTools];
    const toolSchemas = allTools.map(t => t.toOpenAISchema());
    const conversation = [
      { role: 'system', content: agent.buildSystemPrompt(this.mode, this.agents) },
      ...messages
    ];

    while (!ctx.abortController.signal.aborted) {
      ctx.incrementTurn();

      const response = await this.llmClient.chat.completions.create({
        model: agent.model,
        messages: conversation,
        tools: toolSchemas.length ? toolSchemas : undefined
      }, { signal: ctx.abortController.signal });

      const msg = response.choices[0].message;
      conversation.push(msg);

      // Base case: Agent returned normal text and called no tools
      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        return { text: msg.content };
      }

      // Process tool calls
      for (const toolCall of msg.tool_calls) {
        const fnName = toolCall.function.name;
        const args = JSON.parse(toolCall.function.arguments);

        // 1. Intercept Control-Flow Tools (Break loop immediately)
        if (fnName === 'handoff_to') return { handoff: args };
        if (fnName === 'post_message') return { chatMessage: args };
        if (fnName === 'finish_task') return { finishedTask: args };

        // 2. Execute Native JS Tools OR Synchronous 'ask_agent'
        const toolInstance = allTools.find(t => t.name === fnName);
        if (!toolInstance) {
          throw new Error(`Agent ${agent.id} called unknown tool: ${fnName}`);
        }

        this.emit('agent:tool_call', { agentId: agent.id, tool: fnName, args });
        const output = await toolInstance.execute(args, { ctx, depth: depth + 1 });

        conversation.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: typeof output === 'string' ? output : JSON.stringify(output)
        });
      }
    }
  }

```

Why This Design Works Well in Production:

- Zero Runaway Costs: ctx.incrementTurn() counts every LLM API call across the entire tree (including nested ask_agent calls), guaranteeing a hard ceiling on API spend per request.
- Clean Loop Interruption: By intercepting handoff_to, post_message, and finish_task inside \_executeAgentStep, you avoid wasting an extra LLM call just to get a final acknowledgement from an agent that already handed off its work.
- Uniform Tool Interface: Because ask_agent implements the exact same .toOpenAISchema() and .execute(args, meta) signature as your custom JS tool classes, \_executeAgentStep treats sub-agents identically to standard functions.

## BaseTool class & dynamic Agent-Tool wrappers (\_createHandoffTool, \_createAskAgentTool, \_createAutonomousTools)

To keep your architecture clean, every tool—whether a user-built JS file or a dynamically injected agent communication tool—should extend a single BaseTool class. This ensures TeamRunner never has to distinguish between native functions and sub-agents during execution.
Here is the complete implementation for BaseTool and the three dynamic wrapper factories.

### 1. The BaseTool Class

Every custom JS tool your users write will extend this class. It standardizes schema generation for OpenAI-compatible APIs and provides a unified .execute(args, runtime) contract.

```javascript
// tools/BaseTool.js
export class BaseTool {
	constructor({ name, description, parameters }) {
		if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
			throw new Error(
				`Invalid tool name "${name}". Must match ^[a-zA-Z0-9_-]+$`,
			);
		}
		this.name = name;
		this.description = description;
		this.parameters = parameters || {
			type: "object",
			properties: {},
			required: [],
		};
	}

	// Converts the class into the exact JSON format OpenAI-compatible endpoints expect
	toOpenAISchema() {
		return {
			type: "function",
			function: {
				name: this.name,
				description: this.description,
				parameters: this.parameters,
			},
		};
	}

	// Override this in custom JS tools or dynamic wrappers
	async execute(args, runtime = {}) {
		throw new Error(
			`Tool "${this.name}" must implement an execute(args, runtime) method.`,
		);
	}
}
```

Example of a User-Built Custom Tool

Your users can drop JS files into your app following this exact pattern:

```javascript
// tools/WeatherTool.js
import { BaseTool } from "./BaseTool.js";

export class WeatherTool extends BaseTool {
	constructor() {
		super({
			name: "get_weather",
			description: "Fetch current weather for a given city.",
			parameters: {
				type: "object",
				properties: {
					city: {
						type: "string",
						description: "City name, e.g., Tokyo",
					},
				},
				required: ["city"],
			},
		});
	}

	async execute({ city }) {
		// Custom logic / API call
		return `The weather in ${city} is 22°C and clear.`;
	}
}
```

### 2. Dynamic Agent-Tool Wrappers (Inside TeamRunner)

These factory methods instantiate BaseTool objects on the fly using the active team's roster and enum constraints so LLMs cannot hallucinate nonexistent agent IDs.

#### A. \_createAskAgentTool (For Hierarchical / Synchronous Sub-Tasks)

This wraps all available worker agents into a single ask_agent tool. When executed, it recursively invokes this.\_executeAgentStep with depth + 1 and returns the worker's final string output.

```javascript
  _createAskAgentTool(workerAgents, ctx, currentDepth) {
    // Build a clear directory inside the tool description so the Supervisor knows who does what
    const rosterList = workerAgents
      .map(w => `- "${w.id}" (${w.name}): ${w.description}`)
      .join('\n');

    return new BaseTool({
      name: 'ask_agent',
      description: `Delegate a specific question or subtask to a specialized coworker and wait for their response.\nAvailable coworkers:\n${rosterList}`,
      parameters: {
        type: 'object',
        properties: {
          targetAgent: {
            type: 'string',
            enum: workerAgents.map(w => w.id),
            description: 'The exact ID of the coworker to ask.'
          },
          task: {
            type: 'string',
            description: 'Clear, self-contained instructions or questions for the coworker.'
          }
        },
        required: ['targetAgent', 'task']
      }
    });

    // Attach execution handler directly to the instance
    tool.execute = async ({ targetAgent, task }, runtime) => {
      const worker = this.agents.get(targetAgent);
      if (!worker) throw new Error(`Coworker "${targetAgent}" not found.`);

      this.emit('agent:ask', { from: 'supervisor', to: worker.id, task });

      const subResult = await this._executeAgentStep({
        agent: worker,
        messages: [{ role: 'user', content: task }],
        extraTools: [], // Workers only use their own native tools
        ctx: runtime.ctx || ctx,
        depth: runtime.depth || currentDepth + 1
      });

      this.emit('agent:reply', { from: worker.id, to: 'supervisor', reply: subResult.text });
      return subResult.text || 'Task completed with no text output.';
    };

    return tool;
  }

```

(Note: In \_createAskAgentTool, assign const tool = new BaseTool(...) before attaching tool.execute = ... and returning tool.)

#### B. \_createHandoffTool (For Sequential / Control Transfer)

Notice that handoff_to does not need a complex .execute() body because \_executeAgentStep intercepts fnName === 'handoff_to' and breaks out of the loop immediately to pass control to the next agent.

```javascript
  _createHandoffTool(allowedTargetIds) {
    const targetsInfo = allowedTargetIds
      .map(id => {
        const a = this.agents.get(id);
        return `- "${a.id}" (${a.name}): ${a.description}`;
      })
      .join('\n');

    return new BaseTool({
      name: 'handoff_to',
      description: `Transfer control and pass your completed work or revision request to the next agent in the workflow.\nAllowed targets:\n${targetsInfo}`,
      parameters: {
        type: 'object',
        properties: {
          targetAgent: {
            type: 'string',
            enum: allowedTargetIds,
            description: 'The ID of the agent receiving control.'
          },
          instructions: {
            type: 'string',
            description: 'Context, findings, or specific instructions for the receiving agent.'
          }
        },
        required: ['targetAgent', 'instructions']
      }
    });
  }

```

#### C. \_createAutonomousTools (For Peer-to-Peer Group Chat)

In Autonomous mode, each agent gets two control tools: post_message (to send public broadcasts or private DMs to peers) and finish_task (to end the collaboration once the objective is solved).

```javascript
  _createAutonomousTools(allAgents, currentSpeakerId) {
    // Filter out self so an agent doesn't DM itself
    const peerIds = allAgents
      .filter(a => a.id !== currentSpeakerId)
      .map(a => a.id);

    const postMessageTool = new BaseTool({
      name: 'post_message',
      description: 'Send a message to the team chat. Use "all" to broadcast to everyone, or select a specific agent ID for a private direct message.',
      parameters: {
        type: 'object',
        properties: {
          to: {
            type: 'string',
            enum: ['all', ...peerIds],
            description: 'Recipient: "all" for public group chat, or a specific peer agent ID for a private message.'
          },
          message: {
            type: 'string',
            description: 'Your update, question, or contribution.'
          }
        },
        required: ['to', 'message']
      }
    });

    const finishTaskTool = new BaseTool({
      name: 'finish_task',
      description: 'Call this ONLY when the user’s original request has been completely solved and verified by the team.',
      parameters: {
        type: 'object',
        properties: {
          finalAnswer: {
            type: 'string',
            description: 'The complete, polished final response to deliver back to the user.'
          }
        },
        required: ['finalAnswer']
      }
    });

    return [postMessageTool, finishTaskTool];
  }

```

### 3. Handling Edge Cases in Tool Execution

- Parallel Tool Calls: If an LLM calls ask_agent three times in a single turn (e.g., a Supervisor asking three workers to research different topics simultaneously), your for (const toolCall of msg.tool_calls) loop in \_executeAgentStep can be upgraded to Promise.all(...) for native/ask tools so workers run concurrently rather than sequentially.
- Autonomous "Silent Turn" Guard: In Autonomous mode, an agent might occasionally respond with plain text instead of calling post_message or finish_task. In \_runAutonomous, if !result.chatMessage && !result.finishedTask and result.text is non-empty, treat result.text as an implicit post_message with { to: 'all', message: result.text } so the conversation never stalls.

## System Prompt Injector

**(how Agent.buildSystemPrompt() merges user-defined templates with live team topologies, peer rosters, and behavioral guardrails)**

To make agents work reliably across different team structures without forcing users to rewrite system prompts every time they move an agent from a pipeline into an autonomous group, **separate the agent's core persona from its runtime orchestration rules.**
Your Agent class should treat the user's input as a **Persona Template**, and dynamically inject a **Team Protocol Block** right before every LLM call.

### 1. The Agent Class & Template Engine

Users write their system prompt using optional placeholders (like {{TEAM_CONTEXT}}), or write plain text. If the user forgets to include placeholders, your builder automatically appends the orchestration instructions cleanly at the bottom so the agent still knows how to use its communication tools.

```javascript
// models/Agent.js
export class Agent {
  constructor({ id, name, description, model, systemPromptTemplate, tools = [] }) {
    this.id = id;                   // Clean slug, e.g., "code_reviewer"
    this.name = name;                 // Display name, e.g., "Senior Code Reviewer"
    this.description = description;   // Used by OTHER agents to know when to call this agent
    this.model = model || 'gpt-4o-mini';
    this.systemPromptTemplate = systemPromptTemplate || 'You are a helpful AI assistant.';
    this.tools = tools;               // Array of BaseTool instances
  }

  buildSystemPrompt({ mode, agentsMap, supervisorId = null, sequenceInfo = null }) {
    const teamProtocol = this._generateProtocolBlock({
      mode,
      agentsMap,
      supervisorId,
      sequenceInfo
    });

    // If user explicitly placed {{TEAM_PROTOCOL}} in their template, replace it;
    // otherwise, append it cleanly to the end of their custom persona prompt.
    let finalPrompt = this.systemPromptTemplate.includes('{{TEAM_PROTOCOL}}')
      ? this.systemPromptTemplate.replace('{{TEAM_PROTOCOL}}', teamProtocol)
      : `${this.systemPromptTemplate.trim()}\n\n${teamProtocol}`;

    // Support basic inline variable replacements if the user uses them
    return finalPrompt
      .replace(/{{AGENT_NAME}}/g, this.name)
      .replace(/{{AGENT_ID}}/g, this.id);
  }

```

### 2. Generating Topology-Specific Protocol Blocks

Inside Agent.js, \_generateProtocolBlock builds the exact behavioral rules, peer directory, and tool usage instructions for the active topology:

```javascript
  _generateProtocolBlock({ mode, agentsMap, supervisorId, sequenceInfo }) {
    const allAgents = Array.from(agentsMap.values());
    const peers = allAgents.filter(a => a.id !== this.id);

    const formatRoster = (list) =>
      list.map(a => `- **${a.name}** (ID: \`${a.id}\`): ${a.description}`).join('\n');

    switch (mode) {
      // =====================================================================
      // 1. SEQUENTIAL PIPELINE
      // =====================================================================
      case 'sequential': {
        const { stepNumber, totalSteps, nextAgent, prevAgent } = sequenceInfo;
        let handoffRules = '';

        if (nextAgent) {
          handoffRules += `- When your stage is complete, call \`handoff_to\` targeting \`${nextAgent.id}\` (${nextAgent.name}) with clear context and deliverables.\n`;
        } else {
          handoffRules += `- You are the **FINAL** agent in this pipeline. Do NOT call \`handoff_to\` unless work must be sent back for revision. Output the final response directly to the user.\n`;
        }

        if (prevAgent) {
          handoffRules += `- If the input you received is incomplete or flawed, you may call \`handoff_to\` targeting \`${prevAgent.id}\` (${prevAgent.name}) to request revisions.\n`;
        }

        return `### TEAM WORKFLOW: SEQUENTIAL PIPELINE
You are **${this.name}** (\`${this.id}\`), operating at **Step ${stepNumber} of ${totalSteps}**.

**Pipeline Rules:**
${handoffRules}- Focus strictly on your specialized role before handing off.`;
      }

      // =====================================================================
      // 2. HIERARCHICAL (SUPERVISOR / WORKER)
      // =====================================================================
      case 'hierarchical': {
        if (this.id === supervisorId) {
          return `### TEAM WORKFLOW: HIERARCHICAL (SUPERVISOR)
You are **${this.name}** (\`${this.id}\`), the **Team Supervisor**. You are responsible for solving the user's request by coordinating your specialized workers.

**Available Workers:**
${formatRoster(peers)}

**Execution Rules:**
1. Break down complex requests into clear, self-contained subtasks.
2. Delegate subtasks using the \`ask_agent\` tool with the worker's exact ID.
3. Workers cannot see the user's original prompt or each other's work—provide all necessary context in your \`task\` argument.
4. Synthesize worker outputs into a cohesive final response for the user.`;
        }

        return `### TEAM WORKFLOW: HIERARCHICAL (SPECIALIST WORKER)
You are **${this.name}** (\`${this.id}\`), a specialist worker reporting to your Team Supervisor.

**Execution Rules:**
- Complete the exact subtask assigned to you using your available tools.
- Return a concise, factual, and self-contained result so your Supervisor can integrate it.`;
      }

      // =====================================================================
      // 3. AUTONOMOUS COLLABORATION
      // =====================================================================
      case 'autonomous': {
        return `### TEAM WORKFLOW: AUTONOMOUS COLLABORATION
You are **${this.name}** (\`${this.id}\`), collaborating as an equal peer in a self-organizing team. There is no leader.

**Your Teammates:**
${formatRoster(peers)}

**Communication & Execution Rules:**
1. Use \`post_message\` with \`to: "all"\` to share findings, proposals, or status updates with the whole team.
2. Use \`post_message\` with \`to: "<agent_id>"\` to ask a specific teammate a direct question or delegate a piece of the puzzle.
3. Avoid repeating work already posted in the chat history. Build upon your teammates' contributions.
4. Call \`finish_task\` ONLY when the user's entire request is completely solved and verified.`;
      }

      default:
        return '';
    }
  }

```

### 3. Passing sequenceInfo from TeamRunner

In TeamRunner.\_runSequential, compute sequenceInfo on each iteration and pass it into agent.buildSystemPrompt(...):

```javascript
const sequenceInfo = {
	stepNumber: idx + 1,
	totalSteps: agentOrder.length,
	nextAgent:
		idx + 1 < agentOrder.length
			? this.agents.get(agentOrder[idx + 1])
			: null,
	prevAgent: idx - 1 >= 0 ? this.agents.get(agentOrder[idx - 1]) : null,
};
```

### 4. Practical Tips for User-Created Agents in Your UI

When users build agents in your frontend, enforce two small UX constraints that dramatically improve multi-agent reliability:

- **Require a "Role Description" field:** Make description mandatory when creating an agent (e.g., "Queries SQL databases and returns formatted JSON tables"). Because description is injected into every peer's roster and tool schema, vague descriptions cause supervisors and peers to pick the wrong agent.
- **Auto-generate id slugs:** Let users type a friendly name like "Data Analyst #1", and automatically sanitize it on the backend to "data*analyst_1" so it always satisfies OpenAI's ^[a-zA-Z0-9*-]+$ tool/enum validation rules.

## Error recovery & malformed tool-call handling

**(what happens when an OpenAI-compatible model outputs invalid JSON arguments or forgets to call a required tool)**

OpenAI-compatible providers (especially open-weights models via Ollama, vLLM, OpenRouter, or Together) frequently produce malformed JSON tool arguments, invent nonexistent tool names, or output plain text when a control tool was expected. Never let these errors crash your Node.js run—catch them and feed the error message back to the LLM as a tool or user message so it can self-correct.
Here is how to build self-healing error recovery directly into TeamRunner.

### 1. Safe JSON Parsing & Schema Validation (Self-Correction Loop)

Instead of calling JSON.parse(toolCall.function.arguments) directly (which throws an uncaught SyntaxError), wrap parsing and argument validation in a helper that returns an error string to the model when it fails.

```javascript
// utils/toolValidator.js
export function parseAndValidateToolCall(toolCall, allTools) {
	const fnName = toolCall.function?.name;
	const toolInstance = allTools.find((t) => t.name === fnName);

	// 1. Catch hallucinated tool names
	if (!toolInstance) {
		const validNames = allTools.map((t) => t.name).join(", ");
		return {
			ok: false,
			errorMsg: `Error: Tool "${fnName}" does not exist. Available tools: [${validNames}].`,
		};
	}

	// 2. Catch malformed JSON arguments
	let args;
	try {
		args = JSON.parse(toolCall.function.arguments || "{}");
	} catch (err) {
		return {
			ok: false,
			errorMsg: `Error: Invalid JSON in arguments for "${fnName}" (${err.message}). Please provide valid JSON.`,
		};
	}

	// 3. Catch missing required fields or invalid enum values (like wrong targetAgent ID)
	const { required = [], properties = {} } = toolInstance.parameters;
	for (const field of required) {
		if (
			args[field] === undefined ||
			args[field] === null ||
			args[field] === ""
		) {
			return {
				ok: false,
				errorMsg: `Error: Missing required parameter "${field}" for tool "${fnName}".`,
			};
		}
	}

	for (const [key, val] of Object.entries(args)) {
		const propSchema = properties[key];
		if (propSchema?.enum && !propSchema.enum.includes(val)) {
			return {
				ok: false,
				errorMsg: `Error: Invalid value "${val}" for "${key}". Must be one of: [${propSchema.enum.join(", ")}].`,
			};
		}
	}

	return { ok: true, toolInstance, args };
}
```

**Feeding Validation Errors Back in \_executeAgentStep**

Inside your tool loop, if parseAndValidateToolCall returns ok: false, push a role: 'tool' message containing errorMsg and continue the loop. Most LLMs immediately fix their JSON or agent ID on the next turn.

```javascript
for (const toolCall of msg.tool_calls) {
	const validation = parseAndValidateToolCall(toolCall, allTools);

	if (!validation.ok) {
		this.emit("agent:warning", {
			agentId: agent.id,
			reason: validation.errorMsg,
		});
		conversation.push({
			role: "tool",
			tool_call_id: toolCall.id,
			content: validation.errorMsg,
		});
		continue; // Let the LLM retry on the next loop iteration
	}

	const { toolInstance, args } = validation;
	// ... proceed with control-flow interception or toolInstance.execute()
}
```

### 2. Handling "Forgotten" Control Tools (Stall Prevention)

Smaller or cheaper models sometimes ignore instructions to call post_message (in Autonomous mode) or handoff_to (in Sequential mode) and just output normal assistant text. Handle both cleanly:

- **Autonomous Mode Fallback (Implicit Broadcast):**
  In \_runAutonomous, if an agent finishes its step with plain result.text instead of calling post_message or finish_task, treat its text as a public message to 'all' rather than halting the team:

```javascript
if (!result.finishedTask && !result.chatMessage && result.text) {
	result.chatMessage = { to: "all", message: result.text };
}
```

- **Sequential Mode Nudge (Retry Once):**
  If an intermediate agent (not the final step) outputs plain text without calling handoff_to, inject a single system/user nudge and re-run that step once before assuming it meant to pass its text forward:

```javascript
if (!result.handoff && nextAgent) {
	// Option A: Auto-forward its text to the next agent so the pipeline never stalls
	activeAgentId = nextAgent.id;
	currentInput = `Output from ${agent.name}:\n${result.text}`;
}
```

### 3. Guarding Against Tool Runtime Exceptions & Infinite Loops

1. **Wrap toolInstance.execute() in try/catch:** If a user's custom JS tool throws an error (e.g., a database timeout or failed HTTP fetch), catch it and return "Tool execution failed: ${err.message}" as the tool message. This allows the agent to try an alternative approach or inform the user gracefully.
2. **Duplicate Call Detector (Anti-Loop):** Track a simple signature of recent tool calls (${agent.id}:${fnName}:${JSON.stringify(args)}) inside ExecutionContext. If the exact same agent calls the exact same tool with identical arguments twice in a row, inject a warning: "You already called this tool with these exact arguments. Use the previous result or try a different approach."

## Fast comparison (with pros and cons) between SSE vs WS:

For streaming live multi-agent runs in Node.js, I recommend Server-Sent Events (SSE) unless your users need to interrupt, pause, or inject mid-run messages while the agents are actively executing.

Fast Comparison: SSE vs WebSockets (WS):

Feature: Direction
SSE: One-way (Server → Browser) over standard HTTP.
WS: Two-way (Full-duplex) over ws:// / wss://.

Feature: Setup & Infra
SSE: Native to Express/Fastify; works through standard HTTP proxies, CDNs, and load balancers with zero extra config.
WS: Requires protocol upgrade (Upgrade: websocket), sticky sessions, and libraries like ws or socket.io.

Feature: Reconnection
SSE: Built-in automatic reconnection in the browser (EventSource).
WS: Manual reconnect and heartbeat/ping logic required.

Feature: Pros
SSE: Simple, stateless-friendly, ideal for streaming LLM tokens and agent status events.
WS: Lowest latency for bi-directional user interventions (e.g., "Stop" or "Human-in-the-loop approval" buttons).

Feature: Cons
SSE: User cannot send mid-stream messages on the same connection (must use a separate POST /abort endpoint).
WS: More boilerplate, stateful connection management, and harder horizontal scaling.

## Wiring TeamRunner to Server-Sent Events (Express Example)

Because your TeamRunner already extends Node's EventEmitter, wiring it to an HTTP stream takes less than 40 lines of code.

Backend: Express SSE Endpoint (routes/runTeam.js)

```javascript
import express from "express";
import { TeamRunner } from "../engine/TeamRunner.js";

const router = express.Router();

router.post("/api/teams/:teamId/run", async (req, res) => {
	const { prompt } = req.body;

	// 1. Set mandatory SSE headers
	res.setHeader("Content-Type", "text/event-stream");
	res.setHeader("Cache-Control", "no-cache");
	res.setHeader("Connection", "keep-alive");
	res.flushHeaders(); // Immediately establish stream with client

	// Helper to format standard SSE frames
	const sendEvent = (eventName, payload) => {
		if (!res.writableEnded) {
			res.write(`event: ${eventName}\n`);
			res.write(
				`data: ${JSON.stringify({ timestamp: Date.now(), ...payload })}\n\n`,
			);
		}
	};

	// 2. Instantiate TeamRunner for the requested team
	const runner = new TeamRunner({
		/* load mode, agents, supervisorId, llmClient */
	});

	// 3. Forward TeamRunner lifecycle events directly to the SSE stream
	const eventsToForward = [
		"agent:start",
		"agent:tool_call",
		"agent:ask",
		"agent:reply",
		"agent:handoff",
		"chat:message",
		"agent:warning",
		"team:complete",
		"team:error",
	];

	for (const eventName of eventsToForward) {
		runner.on(eventName, (data) => sendEvent(eventName, data));
	}

	// 4. Clean up if the user closes the browser tab mid-run
	const ctxOptions = {};
	req.on("close", () => {
		runner.removeAllListeners();
		// Optional: trigger runner's abortController if exposed
	});

	// 5. Execute the team and close stream when finished
	try {
		await runner.run(prompt, ctxOptions);
	} catch (err) {
		sendEvent("team:error", { message: err.message });
	} finally {
		res.end();
	}
});

export default router;
```

## Frontend Consumer (Using fetch + ReadableStream)

Because your request sends a JSON { prompt } via POST (rather than GET), use standard fetch with a stream reader instead of new EventSource():

```javascript
async function runAgentTeam(teamId, prompt, onEvent) {
	const response = await fetch(`/api/teams/${teamId}/run`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ prompt }),
	});

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";

	while (true) {
		const { value, done } = await reader.read();
		if (done) break;

		buffer += decoder.decode(value, { stream: true });
		const frames = buffer.split("\n\n");
		buffer = frames.pop(); // Keep incomplete trailing frame in buffer

		for (const frame of frames) {
			const eventMatch = frame.match(/^event:\s*(.+)$/m);
			const dataMatch = frame.match(/^data:\s*(.+)$/m);

			if (eventMatch && dataMatch) {
				onEvent(eventMatch, JSON.parse(dataMatch));
			}
		}
	}
}

// Usage in your UI component:
runAgentTeam("team_123", "Build a launch plan", (event, data) => {
	if (event === "agent:handoff")
		console.log(`${data.from} handed off to ${data.to}`);
	if (event === "chat:message")
		console.log(`[${data.from} -> ${data.to}]: ${data.content}`);
	if (event === "team:complete")
		console.log("Final Answer:", data.finalOutput);
});
```

### Two Production Tips for Streaming Multi-Agent Runs

- **Add a Keep-Alive Heartbeat:** If a slow reasoning model or custom tool takes 30+ seconds before emitting an event, reverse proxies (like Nginx or Cloudflare) may drop idle HTTP connections. Send a comment line (res.write(': ping\n\n')) every 15 seconds via setInterval and clear it in finally.
- **Human-in-the-Loop / Stop Button with SSE:** Store active AbortController instances in a server-side Map(runId, abortController). Emit { runId } as your very first SSE event so the user can click a "Stop Run" button that fires POST /api/runs/:runId/cancel.

## token-by-token LLM streaming:

**(passing stream: true to OpenAI so users see reasoning and answer text typing out in real time while still intercepting tool calls)**

To stream both reasoning tokens and final answer tokens in real time while accurately reconstructing streamed tool_calls (which arrive split into tiny JSON chunks across multiple deltas), you need a Stream Accumulator inside \_executeAgentStep.
Here is how to handle token-by-token streaming across OpenAI-compatible providers and give users a clean toggle to disable or control reasoning.

### 1. Supporting "Disable Reasoning" Across Providers

Different OpenAI-compatible providers expose reasoning controls under slightly different parameters. You can normalize this in your Agent config with a simple reasoningMode setting ('default' | 'off' | 'low' | 'medium' | 'high'):
• OpenAI (o1, o3, gpt-5 series): Uses reasoning_effort: 'none' | 'low' | 'medium' | 'high'.
• DeepSeek / Qwen / OpenRouter / vLLM: Often uses reasoning_effort or provider-specific flags like enable_thinking: false (passed via top-level or extra_body in the OpenAI JS SDK).

```javascript
// utils/reasoningConfig.js
export function buildReasoningParams(providerType, reasoningMode = "default") {
	if (reasoningMode === "default") return {};

	if (reasoningMode === "off") {
		switch (providerType) {
			case "openai":
				return { reasoning_effort: "none" }; // Supported on newer OpenAI reasoning models
			case "qwen_vllm":
				return { chat_template_kwargs: { enable_thinking: false } };
			case "openrouter":
				return { reasoning: { enabled: false } };
			default:
				// Fallback: many OpenAI-compatible gateways map reasoning_effort: 'none' or 'minimal'
				return { reasoning_effort: "none" };
		}
	}

	// 'low' | 'medium' | 'high'
	return { reasoning_effort: reasoningMode };
}
```

### 2. Streaming Helper (\_streamCompletion)

When stream: true is passed to chat.completions.create(), OpenAI-compatible APIs emit chunks containing:

- delta.reasoning_content (or delta.reasoning on OpenRouter/some vLLM builds) for thinking tokens.
- delta.content for final answer tokens.
- delta.tool_calls indexed by index (0, 1, ...) where id, function.name, and function.arguments arrive piece by piece.
  Here is a clean stream processor that emits live tokens to your frontend via TeamRunner while reconstructing the complete assistant message for your conversation history:

```javascript
// Inside TeamRunner.js
async _streamCompletion({ agent, conversation, toolSchemas, ctx }) {
  const reasoningParams = buildReasoningParams(agent.providerType, agent.reasoningMode);

  const stream = await this.llmClient.chat.completions.create(
    {
      model: agent.model,
      messages: conversation,
      tools: toolSchemas.length ? toolSchemas : undefined,
      stream: true,
      ...reasoningParams
    },
    { signal: ctx.abortController.signal }
  );

  let content = '';
  let reasoning = '';
  const toolCallsMap = new Map(); // index -> reconstructed tool_call object

  // Some open-weights models emit <think>...</think> inline inside delta.content
  let insideInlineThinkTag = false;

  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) continue;

    // 1. Handle dedicated reasoning fields (DeepSeek, OpenRouter, vLLM, etc.)
    const reasoningToken = delta.reasoning_content || delta.reasoning;
    if (reasoningToken) {
      reasoning += reasoningToken;
      this.emit('agent:reasoning_token', { agentId: agent.id, token: reasoningToken });
    }

    // 2. Handle standard content tokens (with optional <think> tag fallback)
    if (delta.content) {
      let token = delta.content;

      if (token.includes('<think>')) {
        insideInlineThinkTag = true;
        token = token.replace('<think>', '');
      }
      if (token.includes('</think>')) {
        insideInlineThinkTag = false;
        token = token.replace('</think>', '');
      }

      if (token) {
        if (insideInlineThinkTag) {
          reasoning += token;
          this.emit('agent:reasoning_token', { agentId: agent.id, token });
        } else {
          content += token;
          this.emit('agent:token', { agentId: agent.id, token });
        }
      }
    }

    // 3. Reconstruct streamed tool_calls by index
    if (delta.tool_calls) {
      for (const tcDelta of delta.tool_calls) {
        const idx = tcDelta.index;
        if (!toolCallsMap.has(idx)) {
          toolCallsMap.set(idx, {
            id: tcDelta.id || '',
            type: 'function',
            function: { name: '', arguments: '' }
          });
        }

        const existing = toolCallsMap.get(idx);
        if (tcDelta.id) existing.id = tcDelta.id;
        if (tcDelta.function?.name) existing.function.name += tcDelta.function.name;
        if (tcDelta.function?.arguments) existing.function.arguments += tcDelta.function.arguments;
      }
    }
  }

  // Build standard OpenAI assistant message object to append to conversation
  const assistantMessage = {
    role: 'assistant',
    content: content || null
  };

  if (toolCallsMap.size > 0) {
    assistantMessage.tool_calls = Array.from(toolCallsMap.values());
  }

  return { assistantMessage, reasoning };
}

```

### 3. Updating \_executeAgentStep & SSE Forwarding

1. Swap the LLM call in \_executeAgentStep: Replace this.llmClient.chat.completions.create(...) with:

```javascript
const { assistantMessage } = await this._streamCompletion({
	agent,
	conversation,
	toolSchemas,
	ctx,
});
conversation.push(assistantMessage);
```

Everything below it (!assistantMessage.tool_calls, parseAndValidateToolCall, handoff_to, etc.) works without a single change.

2. Add the two token events to your Express SSE forwarder:

```javascript
const eventsToForward = [
	"agent:start",
	"agent:reasoning_token", // Renders inside a collapsible "Thinking..." box in UI
	"agent:token", // Renders inside the main chat bubble in UI
	"agent:tool_call",
	"agent:handoff",
	"chat:message",
	"team:complete",
	"team:error",
];
```

3. Important Note on conversation History:

    Notice that reasoning is emitted to the UI via agent:reasoning_token and returned for logging/debugging, but it is intentionally omitted from assistantMessage when pushed back into conversation. Sending previous turns' chain-of-thought back to OpenAI-compatible APIs wastes tokens and breaks strict message validation on several providers.

## Database schema design

**(how to store user-created agents, custom JS tool metadata, reasoning settings, and team configurations cleanly in SQL SQLite database)**

To store your custom JS tools, user-created agents, reasoning preferences, and multi-agent team configurations cleanly in SQLite, use normalized relational tables with junction tables for many-to-many relationships (agents ↔ tools, teams ↔ agents) and JSON columns for flexible parameters or execution logs.

### 1. Core SQLite Schema (schema.sql)

Enable foreign keys in SQLite (PRAGMA foreign_keys = ON;) on every connection so cascading deletes clean up orphaned links automatically.

```sql
PRAGMA foreign_keys = ON;

-- 1. LLM Providers (Allows users to mix OpenAI, Ollama, OpenRouter, etc. per agent)
CREATE TABLE providers (
  id TEXT PRIMARY KEY,                    -- e.g., 'prov_openai_main'
  name TEXT NOT NULL,                     -- e.g., 'Local Ollama' or 'OpenRouter'
  provider_type TEXT NOT NULL,            -- 'openai' | 'openrouter' | 'qwen_vllm' | 'custom'
  base_url TEXT NOT NULL,                 -- e.g., 'https://openai.com'
  api_key_encrypted TEXT,                 -- Encrypted at rest or env var reference
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Custom JS Tools Registry (Synced with your local JS tool files)
CREATE TABLE tools (
  id TEXT PRIMARY KEY,                    -- e.g., 'tool_weather'
  name TEXT NOT NULL UNIQUE,              -- Function name: 'get_weather' (^[a-zA-Z0-9_-]+$)
  display_name TEXT NOT NULL,             -- UI label: 'Weather Lookup'
  description TEXT NOT NULL,
  file_path TEXT NOT NULL,                -- Relative path: 'tools/WeatherTool.js'
  parameters_schema TEXT NOT NULL,        -- JSON string of OpenAI parameter schema
  is_active INTEGER DEFAULT 1,            -- 1 = enabled, 0 = disabled/missing file
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. User-Created Agents
CREATE TABLE agents (
  id TEXT PRIMARY KEY,                    -- Clean slug: 'senior_coder'
  name TEXT NOT NULL,                     -- Display name: 'Senior Coder'
  description TEXT NOT NULL,              -- Injected into peer rosters & tool enums
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,                    -- e.g., 'gpt-4o', 'deepseek-reasoner', 'qwen2.5-coder'
  reasoning_mode TEXT DEFAULT 'default',  -- 'default' | 'off' | 'low' | 'medium' | 'high'
  system_prompt_template TEXT NOT NULL,   -- Supports {{TEAM_PROTOCOL}}, {{AGENT_NAME}}, etc.
  temperature REAL DEFAULT 0.7,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT
);

-- 4. Junction: Agents <-> Native JS Tools
CREATE TABLE agent_tools (
  agent_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  PRIMARY KEY (agent_id, tool_id),
  FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE,
  FOREIGN KEY (tool_id) REFERENCES tools(id) ON DELETE CASCADE
);

-- 5. Teams
CREATE TABLE teams (
  id TEXT PRIMARY KEY,                    -- e.g., 'team_research_squad'
  name TEXT NOT NULL,
  description TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('sequential', 'hierarchical', 'autonomous')),
  max_total_turns INTEGER DEFAULT 20,
  max_recursion_depth INTEGER DEFAULT 4,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 6. Junction: Teams <-> Agents (Stores order for Sequential & role for Hierarchical)
CREATE TABLE team_members (
  team_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  step_order INTEGER NOT NULL DEFAULT 0,  -- Used for 'sequential' pipeline order (0, 1, 2...)
  is_supervisor INTEGER DEFAULT 0,        -- 1 = Supervisor in 'hierarchical' mode
  PRIMARY KEY (team_id, agent_id),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
);

-- 7. Execution Runs & Audit Log (Great for replaying runs & debugging)
CREATE TABLE team_runs (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  user_prompt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'completed' | 'failed' | 'cancelled'
  final_output TEXT,
  total_turns_used INTEGER DEFAULT 0,
  events_log TEXT DEFAULT '[]',           -- JSON array of streamed TeamRunner events
  started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME,
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

```

### 2. Syncing Custom JS Tool Files on Server Startup

Because your tools live as actual .js files on disk, run a quick Tool Loader Sync whenever your Node.js server boots. This automatically registers new JS files into SQLite and marks deleted files as is_active = 0 without breaking existing agent references.

```javascript
// services/toolRegistry.js
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

export async function syncToolsWithDatabase(db, toolsDir) {
	const files = fs
		.readdirSync(toolsDir)
		.filter((f) => f.endsWith(".js") && f !== "BaseTool.js");
	const activeToolInstances = new Map();

	// Mark all existing DB tools inactive first; re-activate as files are verified
	db.prepare("UPDATE tools SET is_active = 0").run();

	const upsertStmt = db.prepare(`
    INSERT INTO tools (id, name, display_name, description, file_path, parameters_schema, is_active, updated_at)
    VALUES (@id, @name, @displayName, @description, @filePath, @parametersSchema, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(name) DO UPDATE SET
      description = excluded.description,
      file_path = excluded.file_path,
      parameters_schema = excluded.parameters_schema,
      is_active = 1,
      updated_at = CURRENT_TIMESTAMP
  `);

	for (const file of files) {
		const fullPath = path.join(toolsDir, file);
		const mod = await import(pathToFileURL(fullPath).href);
		const ToolClass = mod.default || Object.values(mod);
		const instance = new ToolClass();

		const toolId = `tool_${instance.name}`;
		upsertStmt.run({
			id: toolId,
			name: instance.name,
			displayName: instance.displayName || instance.name,
			description: instance.description,
			filePath: file,
			parametersSchema: JSON.stringify(instance.parameters),
		});

		activeToolInstances.set(toolId, instance);
	}

	return activeToolInstances; // Keep in-memory map for fast hydration in TeamRunner
}
```

### 3. Hydrating a TeamRunner from SQLite (better-sqlite3)

Using better-sqlite3 (which is synchronous and blazing fast in Node.js), hydrating a complete team with its agents, reasoning configs, and live JS tool instances takes just three queries:

```javascript
// services/teamHydrator.js
import OpenAI from "openai";
import { Agent } from "../models/Agent.js";
import { TeamRunner } from "../engine/TeamRunner.js";

export function buildTeamRunnerFromDb(db, teamId, loadedToolsMap) {
	const team = db.prepare("SELECT * FROM teams WHERE id = ?").get(teamId);
	if (!team) throw new Error(`Team "${teamId}" not found.`);

	// Fetch members ordered by step_order (essential for sequential mode)
	const memberRows = db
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
		.all(teamId);

	let supervisorId = null;
	const agentInstances = [];

	for (const row of memberRows) {
		if (row.is_supervisor) supervisorId = row.id;

		// Fetch active native JS tools assigned to this agent
		const toolRows = db
			.prepare(
				`
      SELECT tool_id FROM agent_tools at
      JOIN tools t ON t.id = at.tool_id
      WHERE at.agent_id = ? AND t.is_active = 1
    `,
			)
			.all(row.id);

		const agentTools = toolRows
			.map((tr) => loadedToolsMap.get(tr.tool_id))
			.filter(Boolean);

		// Per-agent OpenAI-compatible client (supports mixed providers in one team!)
		const client = new OpenAI({
			baseURL: row.base_url,
			apiKey: row.api_key_encrypted || "not-needed",
		});

		agentInstances.push(
			new Agent({
				id: row.id,
				name: row.name,
				description: row.description,
				model: row.model,
				providerType: row.provider_type,
				reasoningMode: row.reasoning_mode,
				systemPromptTemplate: row.system_prompt_template,
				tools: agentTools,
				llmClient: client,
			}),
		);
	}

	return new TeamRunner({
		mode: team.mode,
		agents: agentInstances,
		supervisorId,
	});
}
```

(Tip: Attaching llmClient directly onto each Agent instance—as shown above—lets a single team use a fast local Ollama model for routing/supervising while using Claude or OpenAI via OpenRouter for coding or writing.)

## complete working starter template

**(folder structure + package.json + a runnable end-to-end example script) to kick off development**

Here is a complete, runnable Node.js starter project combining everything we designed: BaseTool, dynamic Agent prompt injection, the TeamRunner state machine (Sequential, Hierarchical, and Autonomous), token-by-token streaming with reasoning controls, and self-healing tool validation.

### 1. Project Folder Structure

```ASCII
multi-agent-engine/
├── package.json
├── .env
├── src/
│   ├── models/
│   │   └── Agent.js
│   ├── tools/
│   │   ├── BaseTool.js
│   │   ├── CalculatorTool.js
│   │   └── NotesTool.js
│   ├── utils/
│   │   ├── reasoningConfig.js
│   │   └── toolValidator.js
│   ├── engine/
│   │   └── TeamRunner.js
│   └── demo.js

```

### 2. package.json & .env

package.json

```json
{
	"name": "multi-agent-engine",
	"version": "1.0.0",
	"type": "module",
	"scripts": {
		"demo": "node src/demo.js"
	},
	"dependencies": {
		"dotenv": "^16.4.5",
		"openai": "^4.77.0"
	}
}
```

.env (Works with OpenAI, OpenRouter, Ollama, vLLM, DeepSeek, etc.)

```env
OPENAI_API_KEY=your_api_key_here
OPENAI_BASE_URL=https://openai.com
DEFAULT_MODEL=gpt-4o-mini
PROVIDER_TYPE=openai

```

### 3. Core Files

src/tools/BaseTool.js

```javascript
export class BaseTool {
	constructor({ name, description, parameters }) {
		if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
			throw new Error(
				`Invalid tool name "${name}". Must match ^[a-zA-Z0-9_-]+$`,
			);
		}
		this.name = name;
		this.description = description;
		this.parameters = parameters || {
			type: "object",
			properties: {},
			required: [],
		};
	}

	toOpenAISchema() {
		return {
			type: "function",
			function: {
				name: this.name,
				description: this.description,
				parameters: this.parameters,
			},
		};
	}

	async execute(args, runtime = {}) {
		throw new Error(
			`Tool "${this.name}" must implement execute(args, runtime).`,
		);
	}
}
```

src/tools/CalculatorTool.js (Sample Custom Tool)

```javascript
import { BaseTool } from "./BaseTool.js";

export class CalculatorTool extends BaseTool {
	constructor() {
		super({
			name: "calculate_math",
			description:
				"Evaluates basic arithmetic expressions (addition, subtraction, multiplication, division).",
			parameters: {
				type: "object",
				properties: {
					expression: {
						type: "string",
						description: 'Math expression, e.g. "(125 * 4) + 50"',
					},
				},
				required: ["expression"],
			},
		});
	}

	async execute({ expression }) {
		if (!/^[0-9+\-*/().\s]+$/.test(expression)) {
			throw new Error("Invalid characters in math expression.");
		}
		const result = Function(`"use strict"; return (${expression})`)();
		return String(result);
	}
}
```

src/utils/reasoningConfig.js

```javascript
export function buildReasoningParams(providerType, reasoningMode = "default") {
	if (reasoningMode === "default") return {};

	if (reasoningMode === "off") {
		switch (providerType) {
			case "qwen_vllm":
				return { chat_template_kwargs: { enable_thinking: false } };
			case "openrouter":
				return { reasoning: { enabled: false } };
			case "openai":
			default:
				return { reasoning_effort: "none" };
		}
	}

	return { reasoning_effort: reasoningMode };
}
```

src/utils/toolValidator.js

```javascript
export function parseAndValidateToolCall(toolCall, allTools) {
	const fnName = toolCall.function?.name;
	const toolInstance = allTools.find((t) => t.name === fnName);

	if (!toolInstance) {
		const validNames = allTools.map((t) => t.name).join(", ");
		return {
			ok: false,
			errorMsg: `Error: Tool "${fnName}" does not exist. Available tools: [${validNames}].`,
		};
	}

	let args;
	try {
		args = JSON.parse(toolCall.function.arguments || "{}");
	} catch (err) {
		return {
			ok: false,
			errorMsg: `Error: Invalid JSON in arguments for "${fnName}" (${err.message}). Provide valid JSON.`,
		};
	}

	const { required = [], properties = {} } = toolInstance.parameters;
	for (const field of required) {
		if (
			args[field] === undefined ||
			args[field] === null ||
			args[field] === ""
		) {
			return {
				ok: false,
				errorMsg: `Error: Missing required parameter "${field}" for tool "${fnName}".`,
			};
		}
	}

	for (const [key, val] of Object.entries(args)) {
		const propSchema = properties[key];
		if (propSchema?.enum && !propSchema.enum.includes(val)) {
			return {
				ok: false,
				errorMsg: `Error: Invalid value "${val}" for "${key}". Must be one of: [${propSchema.enum.join(", ")}].`,
			};
		}
	}

	return { ok: true, toolInstance, args };
}
```

src/models/Agent.js

```javascript
export class Agent {
	constructor({
		id,
		name,
		description,
		model,
		providerType = "openai",
		reasoningMode = "default",
		systemPromptTemplate,
		tools = [],
		llmClient,
	}) {
		this.id = id;
		this.name = name;
		this.description = description;
		this.model = model;
		this.providerType = providerType;
		this.reasoningMode = reasoningMode;
		this.systemPromptTemplate =
			systemPromptTemplate || "You are a helpful AI assistant.";
		this.tools = tools;
		this.llmClient = llmClient;
	}

	buildSystemPrompt({
		mode,
		agentsMap,
		supervisorId = null,
		sequenceInfo = null,
	}) {
		const teamProtocol = this._generateProtocolBlock({
			mode,
			agentsMap,
			supervisorId,
			sequenceInfo,
		});

		let finalPrompt = this.systemPromptTemplate.includes(
			"{{TEAM_PROTOCOL}}",
		)
			? this.systemPromptTemplate.replace(
					"{{TEAM_PROTOCOL}}",
					teamProtocol,
				)
			: `${this.systemPromptTemplate.trim()}\n\n${teamProtocol}`;

		return finalPrompt
			.replace(/{{AGENT_NAME}}/g, this.name)
			.replace(/{{AGENT_ID}}/g, this.id);
	}

	_generateProtocolBlock({ mode, agentsMap, supervisorId, sequenceInfo }) {
		const peers = Array.from(agentsMap.values()).filter(
			(a) => a.id !== this.id,
		);
		const formatRoster = (list) =>
			list
				.map(
					(a) =>
						`- **${a.name}** (ID: \`${a.id}\`): ${a.description}`,
				)
				.join("\n");

		if (mode === "sequential") {
			const { stepNumber, totalSteps, nextAgent, prevAgent } =
				sequenceInfo;
			let rules = nextAgent
				? `- When your stage is complete, call \`handoff_to\` targeting \`${nextAgent.id}\` (${nextAgent.name}).\n`
				: `- You are the **FINAL** agent. Do NOT call \`handoff_to\` unless revisions are needed. Output the final answer directly.\n`;
			if (prevAgent) {
				rules += `- If input is flawed, call \`handoff_to\` targeting \`${prevAgent.id}\` (${prevAgent.name}) for revisions.\n`;
			}
			return `### TEAM WORKFLOW: SEQUENTIAL (Step ${stepNumber}/${totalSteps})\nYou are **${this.name}** (\`${this.id}\`).\n${rules}`;
		}

		if (mode === "hierarchical") {
			if (this.id === supervisorId) {
				return `### TEAM WORKFLOW: HIERARCHICAL SUPERVISOR\nYou are **${this.name}** (\`${this.id}\`).\n**Workers:**\n${formatRoster(peers)}\n- Delegate subtasks via \`ask_agent\` and synthesize the final answer.`;
			}
			return `### TEAM WORKFLOW: HIERARCHICAL WORKER\nYou are **${this.name}** (\`${this.id}\`). Complete the assigned subtask concisely.`;
		}

		if (mode === "autonomous") {
			return `### TEAM WORKFLOW: AUTONOMOUS PEER CHAT\nYou are **${this.name}** (\`${this.id}\`).\n**Teammates:**\n${formatRoster(peers)}\n- Use \`post_message\` (\`to: "all"\` or specific peer ID) to collaborate.\n- Call \`finish_task\` ONLY when the user's request is completely solved.`;
		}

		return "";
	}
}
```

src/engine/TeamRunner.js

```javascript
import { EventEmitter } from "events";
import { BaseTool } from "../tools/BaseTool.js";
import { buildReasoningParams } from "../utils/reasoningConfig.js";
import { parseAndValidateToolCall } from "../utils/toolValidator.js";

class ExecutionContext {
	constructor({ maxTotalTurns = 20, maxRecursionDepth = 4 } = {}) {
		this.totalTurns = 0;
		this.maxTotalTurns = maxTotalTurns;
		this.maxRecursionDepth = maxRecursionDepth;
		this.chatLedger = [];
		this.abortController = new AbortController();
	}

	incrementTurn() {
		this.totalTurns++;
		if (this.totalTurns > this.maxTotalTurns) {
			this.abortController.abort();
			throw new Error(
				`Circuit Breaker: Exceeded max total turns (${this.maxTotalTurns})`,
			);
		}
	}
}

export class TeamRunner extends EventEmitter {
	constructor({ mode, agents, supervisorId = null }) {
		super();
		this.mode = mode;
		this.agents = new Map(agents.map((a) => [a.id, a]));
		this.supervisorId = supervisorId;
	}

	async run(userPrompt, options = {}) {
		const ctx = new ExecutionContext(options);
		try {
			if (this.mode === "sequential")
				return await this._runSequential(userPrompt, ctx);
			if (this.mode === "hierarchical")
				return await this._runHierarchical(userPrompt, ctx);
			if (this.mode === "autonomous")
				return await this._runAutonomous(userPrompt, ctx);
			throw new Error(`Unknown team mode: ${this.mode}`);
		} catch (error) {
			this.emit("team:error", error);
			throw error;
		}
	}

	async _runSequential(userPrompt, ctx) {
		const order = Array.from(this.agents.keys());
		let activeId = order;
		let currentInput = userPrompt;

		while (activeId) {
			const agent = this.agents.get(activeId);
			const idx = order.indexOf(activeId);
			const nextAgent =
				idx + 1 < order.length ? this.agents.get(order[idx + 1]) : null;
			const prevAgent =
				idx - 1 >= 0 ? this.agents.get(order[idx - 1]) : null;

			const allowedTargets = [nextAgent?.id, prevAgent?.id].filter(
				Boolean,
			);
			const sequenceInfo = {
				stepNumber: idx + 1,
				totalSteps: order.length,
				nextAgent,
				prevAgent,
			};

			this.emit("agent:start", { agentId: agent.id });
			const result = await this._executeAgentStep({
				agent,
				messages: [{ role: "user", content: currentInput }],
				extraTools: allowedTargets.length
					? [this._createHandoffTool(allowedTargets)]
					: [],
				sequenceInfo,
				ctx,
				depth: 0,
			});

			if (result.handoff) {
				this.emit("agent:handoff", {
					from: agent.id,
					to: result.handoff.targetAgent,
				});
				activeId = result.handoff.targetAgent;
				currentInput = `Handoff from ${agent.name}:\n${result.handoff.instructions}`;
			} else if (nextAgent) {
				// Auto-forward fallback if intermediate agent forgot to call handoff_to
				activeId = nextAgent.id;
				currentInput = `Output from ${agent.name}:\n${result.text}`;
			} else {
				this.emit("team:complete", { finalOutput: result.text });
				return result.text;
			}
		}
	}

	async _runHierarchical(userPrompt, ctx) {
		const supervisor = this.agents.get(this.supervisorId);
		const workers = Array.from(this.agents.values()).filter(
			(a) => a.id !== this.supervisorId,
		);

		this.emit("agent:start", { agentId: supervisor.id });
		const result = await this._executeAgentStep({
			agent: supervisor,
			messages: [{ role: "user", content: userPrompt }],
			extraTools: [this._createAskAgentTool(workers, ctx, 0)],
			ctx,
			depth: 0,
		});

		this.emit("team:complete", { finalOutput: result.text });
		return result.text;
	}

	async _runAutonomous(userPrompt, ctx) {
		const agentList = Array.from(this.agents.values());
		ctx.chatLedger.push({ from: "user", to: "all", content: userPrompt });

		let turnIndex = 0;
		let priorityId = null;

		while (true) {
			const speaker = priorityId
				? this.agents.get(priorityId)
				: agentList[turnIndex % agentList.length];
			priorityId = null;
			turnIndex++;

			const history = ctx.chatLedger
				.filter(
					(m) =>
						m.to === "all" ||
						m.to === speaker.id ||
						m.from === speaker.id,
				)
				.map((m) => `[${m.from} -> ${m.to}]: ${m.content}`)
				.join("\n");

			this.emit("agent:start", { agentId: speaker.id });
			const result = await this._executeAgentStep({
				agent: speaker,
				messages: [
					{
						role: "user",
						content: `Team Chat History:\n${history}\n\nYour turn.`,
					},
				],
				extraTools: this._createAutonomousTools(agentList, speaker.id),
				ctx,
				depth: 0,
			});

			if (result.finishedTask) {
				this.emit("team:complete", {
					finalOutput: result.finishedTask.finalAnswer,
				});
				return result.finishedTask.finalAnswer;
			}

			const msgPayload =
				result.chatMessage ||
				(result.text ? { to: "all", message: result.text } : null);
			if (msgPayload) {
				const entry = {
					from: speaker.id,
					to: msgPayload.to,
					content: msgPayload.message,
				};
				ctx.chatLedger.push(entry);
				this.emit("chat:message", entry);
				if (msgPayload.to !== "all" && this.agents.has(msgPayload.to)) {
					priorityId = msgPayload.to;
				}
			}
		}
	}

	async _executeAgentStep({
		agent,
		messages,
		extraTools = [],
		sequenceInfo = null,
		ctx,
		depth,
	}) {
		if (depth > ctx.maxRecursionDepth) {
			throw new Error(
				`Max recursion depth (${ctx.maxRecursionDepth}) exceeded at ${agent.id}`,
			);
		}

		const allTools = [...agent.tools, ...extraTools];
		const toolSchemas = allTools.map((t) => t.toOpenAISchema());
		const conversation = [
			{
				role: "system",
				content: agent.buildSystemPrompt({
					mode: this.mode,
					agentsMap: this.agents,
					supervisorId: this.supervisorId,
					sequenceInfo,
				}),
			},
			...messages,
		];

		while (!ctx.abortController.signal.aborted) {
			ctx.incrementTurn();
			const { assistantMessage } = await this._streamCompletion({
				agent,
				conversation,
				toolSchemas,
				ctx,
			});
			conversation.push(assistantMessage);

			if (!assistantMessage.tool_calls?.length) {
				return { text: assistantMessage.content };
			}

			for (const toolCall of assistantMessage.tool_calls) {
				const validation = parseAndValidateToolCall(toolCall, allTools);
				if (!validation.ok) {
					conversation.push({
						role: "tool",
						tool_call_id: toolCall.id,
						content: validation.errorMsg,
					});
					continue;
				}

				const { toolInstance, args } = validation;
				if (toolInstance.name === "handoff_to")
					return { handoff: args };
				if (toolInstance.name === "post_message")
					return { chatMessage: args };
				if (toolInstance.name === "finish_task")
					return { finishedTask: args };

				this.emit("agent:tool_call", {
					agentId: agent.id,
					tool: toolInstance.name,
					args,
				});
				try {
					const output = await toolInstance.execute(args, {
						ctx,
						depth: depth + 1,
					});
					conversation.push({
						role: "tool",
						tool_call_id: toolCall.id,
						content:
							typeof output === "string"
								? output
								: JSON.stringify(output),
					});
				} catch (err) {
					conversation.push({
						role: "tool",
						tool_call_id: toolCall.id,
						content: `Tool execution failed: ${err.message}`,
					});
				}
			}
		}
	}

	async _streamCompletion({ agent, conversation, toolSchemas, ctx }) {
		const reasoningParams = buildReasoningParams(
			agent.providerType,
			agent.reasoningMode,
		);
		const stream = await agent.llmClient.chat.completions.create(
			{
				model: agent.model,
				messages: conversation,
				tools: toolSchemas.length ? toolSchemas : undefined,
				stream: true,
				...reasoningParams,
			},
			{ signal: ctx.abortController.signal },
		);

		let content = "";
		const toolCallsMap = new Map();

		for await (const chunk of stream) {
			const delta = chunk.choices?.delta;
			if (!delta) continue;

			const rToken = delta.reasoning_content || delta.reasoning;
			if (rToken)
				this.emit("agent:reasoning_token", {
					agentId: agent.id,
					token: rToken,
				});

			if (delta.content) {
				content += delta.content;
				this.emit("agent:token", {
					agentId: agent.id,
					token: delta.content,
				});
			}

			if (delta.tool_calls) {
				for (const tc of delta.tool_calls) {
					if (!toolCallsMap.has(tc.index)) {
						toolCallsMap.set(tc.index, {
							id: tc.id || "",
							type: "function",
							function: { name: "", arguments: "" },
						});
					}
					const entry = toolCallsMap.get(tc.index);
					if (tc.id) entry.id = tc.id;
					if (tc.function?.name)
						entry.function.name += tc.function.name;
					if (tc.function?.arguments)
						entry.function.arguments += tc.function.arguments;
				}
			}
		}

		const assistantMessage = {
			role: "assistant",
			content: content || null,
		};
		if (toolCallsMap.size > 0)
			assistantMessage.tool_calls = Array.from(toolCallsMap.values());
		return { assistantMessage };
	}

	_createHandoffTool(allowedIds) {
		return new BaseTool({
			name: "handoff_to",
			description:
				"Transfer control to the next or previous agent in the pipeline.",
			parameters: {
				type: "object",
				properties: {
					targetAgent: { type: "string", enum: allowedIds },
					instructions: { type: "string" },
				},
				required: ["targetAgent", "instructions"],
			},
		});
	}

	_createAskAgentTool(workers, ctx, depth) {
		const tool = new BaseTool({
			name: "ask_agent",
			description:
				"Ask a coworker to perform a subtask and return the result.",
			parameters: {
				type: "object",
				properties: {
					targetAgent: {
						type: "string",
						enum: workers.map((w) => w.id),
					},
					task: { type: "string" },
				},
				required: ["targetAgent", "task"],
			},
		});

		tool.execute = async ({ targetAgent, task }, runtime) => {
			const worker = this.agents.get(targetAgent);
			this.emit("agent:start", { agentId: worker.id });
			const res = await this._executeAgentStep({
				agent: worker,
				messages: [{ role: "user", content: task }],
				ctx: runtime.ctx || ctx,
				depth: runtime.depth || depth + 1,
			});
			return res.text || "Done.";
		};
		return tool;
	}
	_createAutonomousTools(allAgents, speakerId) {
		const peerIds = allAgents
			.filter((a) => a.id !== speakerId)
			.map((a) => a.id);
		return [
			new BaseTool({
				name: "post_message",
				description:
					'Send a public ("all") or private message to a teammate.',
				parameters: {
					type: "object",
					properties: {
						to: { type: "string", enum: ["all", ...peerIds] },
						message: { type: "string" },
					},
					required: ["to", "message"],
				},
			}),
			new BaseTool({
				name: "finish_task",
				description:
					"Finish collaboration and return final answer to the user.",
				parameters: {
					type: "object",
					properties: { finalAnswer: { type: "string" } },
					required: ["finalAnswer"],
				},
			}),
		];
	}
}
```

### 4. Runnable End-to-End Demo (`src/demo.js`)

Run `npm install` followed by `npm run demo` to watch a **Hierarchical Team** collaborate live in your terminal:

```javascript
import "dotenv/config";
import OpenAI from "openai";
import { Agent } from "./models/Agent.js";
import { CalculatorTool } from "./tools/CalculatorTool.js";
import { TeamRunner } from "./engine/TeamRunner.js";

const client = new OpenAI({
	apiKey: process.env.OPENAI_API_KEY,
	baseURL: process.env.OPENAI_BASE_URL,
});

const model = process.env.DEFAULT_MODEL || "gpt-4o-mini";
const providerType = process.env.PROVIDER_TYPE || "openai";

// 1. Create Agents
const manager = new Agent({
	id: "project_manager",
	name: "Project Manager",
	description:
		"Breaks down tasks, delegates math to the analyst, and writes final summaries.",
	model,
	providerType,
	reasoningMode: "off",
	systemPromptTemplate: "You are a concise Project Manager.",
	llmClient: client,
});

const mathAnalyst = new Agent({
	id: "math_analyst",
	name: "Math Analyst",
	description:
		"Solves arithmetic calculations accurately using the calculate_math tool.",
	model,
	providerType,
	reasoningMode: "default",
	systemPromptTemplate:
		"You are a precise Math Analyst. Always use calculate_math for numbers.",
	tools: [new CalculatorTool()],
	llmClient: client,
});

// 2. Assemble Team (Try switching mode to 'sequential' or 'autonomous'!)
const runner = new TeamRunner({
	mode: "hierarchical",
	agents: [manager, mathAnalyst],
	supervisorId: "project_manager",
});

// 3. Subscribe to Live Stream Events
runner.on("agent:start", ({ agentId }) =>
	console.log(`\n\n--- [${agentId.toUpperCase()} ACTIVE] ---`),
);
runner.on("agent:reasoning_token", ({ token }) =>
	process.stdout.write(`\x1b[90m${token}\x1b[0m`),
);
runner.on("agent:token", ({ token }) => process.stdout.write(token));
runner.on("agent:tool_call", ({ agentId, tool, args }) =>
	console.log(`\n[TOOL CALL] ${agentId} -> ${tool}(${JSON.stringify(args)})`),
);
runner.on("agent:handoff", ({ from, to }) =>
	console.log(`\n[HANDOFF] ${from} => ${to}`),
);
runner.on("chat:message", ({ from, to, content }) =>
	console.log(`\n[CHAT ${from} -> ${to}]: ${content}`),
);
runner.on("team:complete", ({ finalOutput }) =>
	console.log(`\n\n=== FINAL RESULT ===\n${finalOutput}`),
);

// 4. Execute
await runner.run(
	"If we buy 18 servers at $1,250 each and get a $2,400 bulk discount, what is the total cost?",
);
```

## Adding Human-in-the-Loop (HITL) tool approval

To add Human-in-the-Loop (HITL) tool approval without tearing apart your TeamRunner state machine, pause execution inside \_executeAgentStep using a Promise resolver stored in ExecutionContext.
When an agent calls a sensitive tool (like execute_bash), TeamRunner emits an agent:approval_required event to your frontend (over SSE) and awaits user confirmation via a lightweight REST endpoint (POST /api/runs/:runId/approve).

### 1. Update BaseTool to Support requiresApproval

Add a boolean flag requiresApproval to BaseTool. Any custom tool class can now opt into user verification simply by passing requiresApproval: true.

```javascript
// src/tools/BaseTool.js
export class BaseTool {
	constructor({ name, description, parameters, requiresApproval = false }) {
		if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
			throw new Error(
				`Invalid tool name "${name}". Must match ^[a-zA-Z0-9_-]+$`,
			);
		}
		this.name = name;
		this.description = description;
		this.parameters = parameters || {
			type: "object",
			properties: {},
			required: [],
		};
		this.requiresApproval = requiresApproval; // <-- New flag
	}
	// ... toOpenAISchema() and execute() stay the same
}
```

Example Sensitive Tool (src/tools/BashTool.js)

```javascript
import { exec } from "child_process";
import { promisify } from "util";
import { BaseTool } from "./BaseTool.js";

const execAsync = promisify(exec);

export class BashTool extends BaseTool {
	constructor() {
		super({
			name: "execute_bash",
			description: "Execute a shell command on the host machine.",
			requiresApproval: true, // <-- Forces user confirmation before running
			parameters: {
				type: "object",
				properties: {
					command: {
						type: "string",
						description: "The bash command to run",
					},
				},
				required: ["command"],
			},
		});
	}

	async execute({ command }) {
		const { stdout, stderr } = await execAsync(command, { timeout: 15000 });
		return stdout || stderr || "Command executed with no output.";
	}
}
```

### 2. Add an Approval Queue to ExecutionContext

Add a pendingApprovals map and a requestApproval() method to ExecutionContext inside src/engine/TeamRunner.js. This creates a Promise that stays pending until the user responds (or the run aborts/times out).

```javascript
// Inside src/engine/TeamRunner.js
import crypto from "crypto";

class ExecutionContext {
	constructor({
		maxTotalTurns = 20,
		maxRecursionDepth = 4,
		approvalTimeoutMs = 300000,
	} = {}) {
		this.runId = crypto.randomUUID();
		this.totalTurns = 0;
		this.maxTotalTurns = maxTotalTurns;
		this.maxRecursionDepth = maxRecursionDepth;
		this.approvalTimeoutMs = approvalTimeoutMs; // Default: 5 minutes
		this.chatLedger = [];
		this.abortController = new AbortController();
		this.pendingApprovals = new Map(); // approvalId -> { resolve, reject, timer }
	}

	requestApproval(approvalId) {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pendingApprovals.delete(approvalId);
				resolve({
					approved: false,
					feedback:
						"Approval timed out after 5 minutes without user response.",
				});
			}, this.approvalTimeoutMs);

			this.pendingApprovals.set(approvalId, { resolve, reject, timer });

			// Clean up if the entire run is cancelled
			this.abortController.signal.addEventListener(
				"abort",
				() => {
					clearTimeout(timer);
					this.pendingApprovals.delete(approvalId);
					reject(
						new Error(
							"Run aborted while waiting for tool approval.",
						),
					);
				},
				{ once: true },
			);
		});
	}

	resolveApproval(approvalId, { approved, feedback = "" }) {
		const pending = this.pendingApprovals.get(approvalId);
		if (!pending) return false;

		clearTimeout(pending.timer);
		this.pendingApprovals.delete(approvalId);
		pending.resolve({ approved, feedback });
		return true;
	}
	// ... incrementTurn() stays the same
}
```

### 3. Intercept Approval Inside TeamRunner.\_executeAgentStep

Right before calling toolInstance.execute(), check if (toolInstance.requiresApproval). If true, emit agent:approval_required and await ctx.requestApproval(approvalId). If rejected, return the user's rejection + guidance straight back to the LLM as the tool output.

```javascript
// Inside _executeAgentStep in src/engine/TeamRunner.js
const { toolInstance, args } = validation;

if (toolInstance.name === 'handoff_to') return { handoff: args };
if (toolInstance.name === 'post_message') return { chatMessage: args };
if (toolInstance.name === 'finish_task') return { finishedTask: args };

// --- HUMAN-IN-THE-LOOP APPROVAL GATE ---
if (toolInstance.requiresApproval) {
  const approvalId = crypto.randomUUID();

  this.emit('agent:approval_required', {
    runId: ctx.runId,
    approvalId,
    agentId: agent.id,
    agentName: agent.name,
    tool: toolInstance.name,
    args
  });

  const decision = await ctx.requestApproval(approvalId);

  if (!decision.approved) {
    const guidance = decision.feedback?.trim()
      ? ` User guidance: "${decision.feedback.trim()}"`
      : '';

    const rejectionMessage = `Action prevented: The user denied permission to execute "${toolInstance.name}".${guidance} Do not retry the exact same blocked action; adjust your approach accordingly.`;

    this.emit('agent:approval_denied', {
      runId: ctx.runId,
      approvalId,
      agentId: agent.id,
      tool: toolInstance.name,
      feedback: decision.feedback || null
    });

    conversation.push({
      role: 'tool',
      tool_call_id: toolCall.id,
      content: rejectionMessage
    });
    continue; // Resume agent loop with the user's corrective feedback!
  }
}
// ----------------------------------------

this.emit('agent:tool_call', { agentId: agent.id, tool: toolInstance.name, args });
// ... proceed to toolInstance.execute(args, ...)

```

(Also expose ctx or attach this.activeContext = ctx inside TeamRunner.run() so your API route can call runner.activeContext.resolveApproval(...).)

### 4. Wiring Approval Over HTTP + SSE

Because SSE is one-way (Server → Browser), the frontend listens for agent:approval_required on the open SSE stream, pops up a confirmation modal with an optional "Correction / Guidance" text input, and submits the user's decision via a standard POST endpoint:

```javascript
// Active runs registry in memory
const activeRunners = new Map(); // runId -> TeamRunner instance

// 1. Inside your SSE route when starting a run:
runner.on("team:started", ({ runId }) => activeRunners.set(runId, runner));
runner.on("team:complete", () =>
	activeRunners.delete(runner.activeContext.runId),
);
runner.on("team:error", () => activeRunners.delete(runner.activeContext.runId));

// Forward 'agent:approval_required' and 'agent:approval_denied' in your SSE events list!

// 2. Endpoint called when the user clicks "Approve" or "Deny" in the UI:
router.post("/api/runs/:runId/approvals/:approvalId", (req, res) => {
	const { runId, approvalId } = req.params;
	const { approved, feedback } = req.body; // e.g., { approved: false, feedback: "Use ls -la instead of rm" }

	const runner = activeRunners.get(runId);
	if (!runner || !runner.activeContext) {
		return res.status(404).json({ error: "Active run not found." });
	}

	const ok = runner.activeContext.resolveApproval(approvalId, {
		approved,
		feedback,
	});
	if (!ok) {
		return res
			.status(404)
			.json({ error: "Approval request expired or already resolved." });
	}

	res.json({ status: "resolved", approved });
});
```

How It Looks in Action

1. Agent calls execute_bash({ command: "rm -rf ./temp_logs" }).
2. Stream pauses; UI displays: DevOps Agent wants to run execute_bash: rm -rf ./temp_logs.
3. User clicks Deny and types: "Do not delete the folder; just list files older than 7 days using find."
4. Agent immediately receives: Action prevented: The user denied permission to execute "execute_bash". User guidance: "Do not delete the folder; just list files older than 7 days using find." and self-corrects on its very next turn.

## tie everything together into the Express + SQLite REST API layer

**(POST /agents, POST /teams, POST /teams/:id/run SSE stream, and POST /runs/:runId/approvals/:approvalId)**

To tie everything together into a working Express + SQLite REST API, add express and better-sqlite3 to your project (npm install express better-sqlite3), initialize your database on server boot, and expose endpoints for managing providers, agents, teams, live SSE runs, and Human-in-the-Loop approvals.

### 1. Updated Folder Structure & Dependencies

Add these files to the starter project you already built:

```ASCII
multi-agent-engine/
├── package.json
├── data/                     # Auto-created SQLite database folder
├── src/
│   ├── db/
│   │   └── database.js       # SQLite initialization & schema
│   ├── services/
│   │   ├── toolRegistry.js   # Syncs JS tool files -> SQLite
│   │   └── teamHydrator.js   # Hydrates TeamRunner from SQLite
│   ├── routes/
│   │   └── api.js            # All REST + SSE + Approval endpoints
│   └── server.js             # Express app entrypoint

```

Update package.json:

```json
{
	"name": "multi-agent-engine",
	"version": "0.0.1",
	"type": "module",
	"scripts": {
		"start": "node src/server.js",
		"demo": "node src/demo.js"
	},
	"dependencies": {
		"better-sqlite3": "13.2.0",
		"dotenv": "18.0.10",
		"express": "5.3.0",
		"openai": "7.66.0"
	},
	"allowScripts": {
		"better-sqlite3@13.2.0": true
	}
}
```

### 2. SQLite Initialization (src/db/database.js)

```javascript
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";

export function initDatabase(dbPath = "./data/agents.db") {
	fs.mkdirSync(path.dirname(dbPath), { recursive: true });
	const db = new Database(dbPath);

	db.pragma("journal_mode = WAL");
	db.pragma("foreign_keys = ON");

	db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider_type TEXT NOT NULL DEFAULT 'openai',
      base_url TEXT NOT NULL,
      api_key TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tools (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      file_path TEXT NOT NULL,
      parameters_schema TEXT NOT NULL,
      requires_approval INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      model TEXT NOT NULL,
      reasoning_mode TEXT DEFAULT 'default',
      system_prompt_template TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS agent_tools (
      agent_id TEXT NOT NULL,
      tool_id TEXT NOT NULL,
      PRIMARY KEY (agent_id, tool_id),
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE,
      FOREIGN KEY (tool_id) REFERENCES tools(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('sequential', 'hierarchical', 'autonomous')),
      max_total_turns INTEGER DEFAULT 20,
      max_recursion_depth INTEGER DEFAULT 4,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      step_order INTEGER NOT NULL DEFAULT 0,
      is_supervisor INTEGER DEFAULT 0,
      PRIMARY KEY (team_id, agent_id),
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS team_runs (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      user_prompt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      final_output TEXT,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
    );
  `);

	return db;
}
```

### 3. Tool Sync & Team Hydrator Services

src/services/toolRegistry.js

```javascript
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

export async function syncToolsWithDatabase(db, toolsDir) {
	const files = fs
		.readdirSync(toolsDir)
		.filter((f) => f.endsWith(".js") && f !== "BaseTool.js");
	const activeToolInstances = new Map();

	db.prepare("UPDATE tools SET is_active = 0").run();

	const upsert = db.prepare(`
    INSERT INTO tools (id, name, description, file_path, parameters_schema, requires_approval, is_active, updated_at)
    VALUES (@id, @name, @description, @filePath, @parametersSchema, @requiresApproval, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(name) DO UPDATE SET
      description = excluded.description,
      file_path = excluded.file_path,
      parameters_schema = excluded.parameters_schema,
      requires_approval = excluded.requires_approval,
      is_active = 1,
      updated_at = CURRENT_TIMESTAMP
  `);

	for (const file of files) {
		const mod = await import(pathToFileURL(path.join(toolsDir, file)).href);
		const ToolClass = mod.default || Object.values(mod);
		const instance = new ToolClass();
		const toolId = `tool_${instance.name}`;

		upsert.run({
			id: toolId,
			name: instance.name,
			description: instance.description,
			filePath: file,
			parametersSchema: JSON.stringify(instance.parameters),
			requiresApproval: instance.requiresApproval ? 1 : 0,
		});

		activeToolInstances.set(toolId, instance);
	}

	return activeToolInstances;
}
```

src/services/teamHydrator.js

```javascript
import OpenAI from "openai";
import { Agent } from "../models/Agent.js";
import { TeamRunner } from "../engine/TeamRunner.js";

export function buildTeamRunnerFromDb(db, teamId, loadedToolsMap) {
	const team = db.prepare("SELECT * FROM teams WHERE id = ?").get(teamId);
	if (!team) throw new Error(`Team "${teamId}" not found.`);

	const members = db
		.prepare(
			`
    SELECT a.*, tm.step_order, tm.is_supervisor, p.provider_type, p.base_url, p.api_key
    FROM team_members tm
    JOIN agents a ON a.id = tm.agent_id
    JOIN providers p ON p.id = a.provider_id
    WHERE tm.team_id = ?
    ORDER BY tm.step_order ASC
  `,
		)
		.all(teamId);

	if (members.length === 0)
		throw new Error(`Team "${teamId}" has no agents.`);

	let supervisorId = null;
	const agents = members.map((row) => {
		if (row.is_supervisor) supervisorId = row.id;

		const toolRows = db
			.prepare(
				`
      SELECT at.tool_id FROM agent_tools at
      JOIN tools t ON t.id = at.tool_id
      WHERE at.agent_id = ? AND t.is_active = 1
    `,
			)
			.all(row.id);

		const tools = toolRows
			.map((r) => loadedToolsMap.get(r.tool_id))
			.filter(Boolean);

		const llmClient = new OpenAI({
			baseURL: row.base_url,
			apiKey: row.api_key || process.env.OPENAI_API_KEY || "not-needed",
		});

		return new Agent({
			id: row.id,
			name: row.name,
			description: row.description,
			model: row.model,
			providerType: row.provider_type,
			reasoningMode: row.reasoning_mode,
			systemPromptTemplate: row.system_prompt_template,
			tools,
			llmClient,
		});
	});

	const runner = new TeamRunner({ mode: team.mode, agents, supervisorId });
	return {
		runner,
		runOptions: {
			maxTotalTurns: team.max_total_turns,
			maxRecursionDepth: team.max_recursion_depth,
		},
	};
}
```

(Note: In TeamRunner.run(userPrompt, options), attach this.activeContext = ctx; and emit this.emit('team:started', { runId: ctx.runId }); at the very start of run() so the routes below can look up active runs immediately.)

### 4. REST + SSE + Approval Routes (src/routes/api.js)

```javascript
import express from "express";
import crypto from "crypto";
import { buildTeamRunnerFromDb } from "../services/teamHydrator.js";

const slugify = (str) =>
	str
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9_-]+/g, "_");

export function createApiRouter(db, loadedToolsMap) {
	const router = express.Router();
	const activeRunners = new Map(); // runId -> TeamRunner

	// 1. List available JS tools
	router.get("/tools", (req, res) => {
		const tools = db
			.prepare("SELECT * FROM tools WHERE is_active = 1")
			.all();
		res.json(tools);
	});

	// 2. Register an LLM Provider (OpenAI, Ollama, OpenRouter, etc.)
	router.post("/providers", (req, res) => {
		const {
			name,
			provider_type = "openai",
			base_url,
			api_key = "",
		} = req.body;
		const id = `prov_${slugify(name)}_${crypto.randomBytes(2).toString("hex")}`;

		db.prepare(
			`
      INSERT INTO providers (id, name, provider_type, base_url, api_key)
      VALUES (?, ?, ?, ?, ?)
    `,
		).run(id, name, provider_type, base_url, api_key);

		res.status(201).json({ id, name, provider_type, base_url });
	});

	// 3. Create an Agent & assign tools
	router.post("/agents", (req, res) => {
		const {
			name,
			description,
			provider_id,
			model,
			reasoning_mode = "default",
			system_prompt_template,
			tool_ids = [],
		} = req.body;

		const id = `${slugify(name)}_${crypto.randomBytes(2).toString("hex")}`;

		const insertTx = db.transaction(() => {
			db.prepare(
				`
        INSERT INTO agents (id, name, description, provider_id, model, reasoning_mode, system_prompt_template)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
			).run(
				id,
				name,
				description,
				provider_id,
				model,
				reasoning_mode,
				system_prompt_template,
			);

			const linkTool = db.prepare(
				"INSERT INTO agent_tools (agent_id, tool_id) VALUES (?, ?)",
			);
			for (const toolId of tool_ids) linkTool.run(id, toolId);
		});

		insertTx();
		res.status(201).json({
			id,
			name,
			description,
			model,
			reasoning_mode,
			tool_ids,
		});
	});

	// 4. Create a Team (sequential, hierarchical, or autonomous)
	router.post("/teams", (req, res) => {
		const {
			name,
			mode,
			max_total_turns = 20,
			max_recursion_depth = 4,
			members = [],
		} = req.body;
		// members format: [{ agent_id: "...", step_order: 0, is_supervisor: false }]
		const id = `team_${slugify(name)}_${crypto.randomBytes(2).toString("hex")}`;

		const insertTeamTx = db.transaction(() => {
			db.prepare(
				`
        INSERT INTO teams (id, name, mode, max_total_turns, max_recursion_depth)
        VALUES (?, ?, ?, ?, ?)
      `,
			).run(id, name, mode, max_total_turns, max_recursion_depth);

			const addMember = db.prepare(`
        INSERT INTO team_members (team_id, agent_id, step_order, is_supervisor)
        VALUES (?, ?, ?, ?)
      `);

			members.forEach((m, index) => {
				addMember.run(
					id,
					m.agent_id,
					m.step_order ?? index,
					m.is_supervisor ? 1 : 0,
				);
			});
		});

		insertTeamTx();
		res.status(201).json({ id, name, mode, members });
	});

	// 5. Run a Team with Live SSE Streaming
	router.post("/teams/:teamId/run", async (req, res) => {
		const { teamId } = req.params;
		const { prompt } = req.body;

		let runner, runOptions;
		try {
			({ runner, runOptions } = buildTeamRunnerFromDb(
				db,
				teamId,
				loadedToolsMap,
			));
		} catch (err) {
			return res.status(404).json({ error: err.message });
		}

		res.setHeader("Content-Type", "text/event-stream");
		res.setHeader("Cache-Control", "no-cache");
		res.setHeader("Connection", "keep-alive");
		res.flushHeaders();

		const sendEvent = (event, data) => {
			if (!res.writableEnded) {
				res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
			}
		};

		const heartbeat = setInterval(() => {
			if (!res.writableEnded) res.write(": ping\n\n");
		}, 15000);

		let currentRunId = null;

		runner.on("team:started", ({ runId }) => {
			currentRunId = runId;
			activeRunners.set(runId, runner);
			db.prepare(
				"INSERT INTO team_runs (id, team_id, user_prompt, status) VALUES (?, ?, ?, ?)",
			).run(runId, teamId, prompt, "running");
			sendEvent("team:started", { runId, teamId });
		});

		const streamEvents = [
			"agent:start",
			"agent:reasoning_token",
			"agent:token",
			"agent:tool_call",
			"agent:approval_required",
			"agent:approval_denied",
			"agent:handoff",
			"chat:message",
			"team:complete",
			"team:error",
		];

		for (const ev of streamEvents) {
			runner.on(ev, (payload) => sendEvent(ev, payload));
		}

		req.on("close", () => {
			clearInterval(heartbeat);
			if (currentRunId && activeRunners.has(currentRunId)) {
				runner.activeContext?.abortController.abort();
				activeRunners.delete(currentRunId);
			}
		});

		try {
			const finalOutput = await runner.run(prompt, runOptions);
			if (currentRunId) {
				db.prepare(
					`
          UPDATE team_runs SET status = 'completed', final_output = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?
        `,
				).run(finalOutput, currentRunId);
			}
		} catch (err) {
			sendEvent("team:error", { message: err.message });
			if (currentRunId) {
				db.prepare(
					`
          UPDATE team_runs SET status = 'failed', final_output = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?
        `,
				).run(err.message, currentRunId);
			}
		} finally {
			clearInterval(heartbeat);
			if (currentRunId) activeRunners.delete(currentRunId);
			res.end();
		}
	});

	// 6. Human-in-the-Loop Tool Approval Endpoint
	router.post("/runs/:runId/approvals/:approvalId", (req, res) => {
		const { runId, approvalId } = req.params;
		const { approved, feedback = "" } = req.body;

		const runner = activeRunners.get(runId);
		if (!runner?.activeContext) {
			return res
				.status(404)
				.json({ error: "Active run not found or already finished." });
		}

		const resolved = runner.activeContext.resolveApproval(approvalId, {
			approved: Boolean(approved),
			feedback,
		});

		if (!resolved) {
			return res
				.status(404)
				.json({ error: "Approval request not found or expired." });
		}

		res.json({ status: "ok", approved: Boolean(approved) });
	});

	// 7. Manual Cancel Endpoint (Stop Button)
	router.post("/runs/:runId/cancel", (req, res) => {
		const runner = activeRunners.get(req.params.runId);
		if (!runner?.activeContext)
			return res.status(404).json({ error: "Run not active." });

		runner.activeContext.abortController.abort();
		activeRunners.delete(req.params.runId);
		res.json({ status: "cancelled" });
	});

	return router;
}
```

### 5. Express Server Entrypoint (src/server.js)

```javascript
import "dotenv/config";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import { initDatabase } from "./db/database.js";
import { syncToolsWithDatabase } from "./services/toolRegistry.js";
import { createApiRouter } from "./routes/api.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());

const db = initDatabase(path.join(__dirname, "../data/agents.db"));
const loadedToolsMap = await syncToolsWithDatabase(
	db,
	path.join(__dirname, "tools"),
);

app.use("/api", createApiRouter(db, loadedToolsMap));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
	console.log(`Multi-Agent Server running on http://localhost:${PORT}`);
	console.log(
		`Loaded ${loadedToolsMap.size} tools:`,
		Array.from(loadedToolsMap.keys()),
	);
});
```

### 6. Quick curl Test Sequence

Once you run npm start, you can test the entire lifecycle with four HTTP calls:

1. Add Provider:
   POST /api/providers → {"name":"OpenAI","provider_type":"openai","base_url":"https://openai.com","api_key":"sk-..."}

2. Create Agent:
   POST /api/agents → {"name":"Ops Engineer","description":"Runs shell commands","provider*id":"prov*...","model":"gpt-4o-mini","reasoning_mode":"off","system_prompt_template":"You help manage server tasks.","tool_ids":["tool_execute_bash"]}

3. Create Team:
   POST /api/teams → {"name":"Ops Solo","mode":"sequential","members":[{"agent_id":"ops_engineer_..."}]}

4. Stream Run & Approve Tool:
   POST /api/teams/team\_.../run → {"prompt":"Check disk space using df -h"}
   (Watch SSE emit agent:approval_required with runId and approvalId, then approve or deny with feedback via POST /api/runs/:runId/approvals/:approvalId).

## lightweight React/HTML frontend dashboard to visualize the live SSE stream and approval popups

To give you a zero-build-step dashboard that works right out of the box with your Express server, I recommend a single-file public/index.html using React 18 (via ESM CDN) and Tailwind CSS. You don't need Vite, Webpack, or extra npm packages—just serve public/ statically from Express.

### 1. Serve Static Files in src/server.js

Add two lines to src/server.js right above app.use('/api', ...):

```javascript
app.use(express.static(path.join(__dirname, "../public")));
```

Also add a quick GET /api/teams route in src/routes/api.js so the dropdown populates automatically on load:

```javascript
router.get("/teams", (req, res) => {
	res.json(
		db
			.prepare(
				"SELECT id, name, mode FROM teams ORDER BY created_at DESC",
			)
			.all(),
	);
});
```

### 2. Zero-Build React Dashboard (public/index.html)

Create public/index.html with the following code. It handles:

- Live Token & Reasoning Streaming: Renders collapsible \<details> boxes for thinking tokens and live markdown-friendly bubbles for agent responses.
- Timeline Events: Displays handoffs, peer chat messages, and tool executions in real time.
- Interactive Approval Modal: Pops up whenever agent:approval_required fires, letting you Approve or Deny with Corrective Guidance.
- Stop Run Button: Cancels active runs immediately via /api/runs/:runId/cancel.

```htlm
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Multi-Agent Orchestrator</title>
  <script src="https://tailwindcss.com"></script>
  <script type="importmap">
    {
      "imports": {
        "react": "https://esm.sh",
        "react-dom/client": "https://esm.sh"
      }
    }
  </script>
  <script src="https://unpkg.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen font-sans">
  <div id="root"></div>

  <script type="text/babel" data-type="module">
    import React, { useState, useEffect, useRef } from 'react';
    import { createRoot } from 'react-dom/client';

    function App() {
      const [teams, setTeams] = useState([]);
      const [selectedTeamId, setSelectedTeamId] = useState('');
      const [prompt, setPrompt] = useState('');
      const [isRunning, setIsRunning] = useState(false);
      const [runId, setRunId] = useState(null);
      const [feed, setFeed] = useState([]);
      const [pendingApproval, setPendingApproval] = useState(null);
      const [feedbackText, setFeedbackText] = useState('');
      const feedEndRef = useRef(null);

      // Load available teams on mount
      useEffect(() => {
        fetch('/api/teams')
          .then(r => r.json())
          .then(data => {
            setTeams(data);
            if (data.length > 0) setSelectedTeamId(data[0].id);
          });
      }, []);

      // Auto-scroll timeline
      useEffect(() => {
        feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, [feed]);

      const appendOrUpdateStreamItem = (agentId, field, token) => {
        setFeed(prev => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.type === 'agent_turn' && last.agentId === agentId) {
            copy[copy.length - 1] = { ...last, [field]: (last[field] || '') + token };
            return copy;
          }
          return [...copy, { id: crypto.randomUUID(), type: 'agent_turn', agentId, reasoning: '', content: '', [field]: token }];
        });
      };

      const handleSSEEvent = (event, data) => {
        switch (event) {
          case 'team:started':
            setRunId(data.runId);
            break;
          case 'agent:start':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'agent_turn', agentId: data.agentId, reasoning: '', content: '' }]);
            break;
          case 'agent:reasoning_token':
            appendOrUpdateStreamItem(data.agentId, 'reasoning', data.token);
            break;
          case 'agent:token':
            appendOrUpdateStreamItem(data.agentId, 'content', data.token);
            break;
          case 'agent:tool_call':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'amber', text: `🔧 ${data.agentId} called ${data.tool}(${JSON.stringify(data.args)})` }]);
            break;
          case 'agent:handoff':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'indigo', text: `🔀 Handoff: ${data.from} → ${data.to}` }]);
            break;
          case 'chat:message':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'chat', from: data.from, to: data.to, content: data.content }]);
            break;
          case 'agent:approval_required':
            setPendingApproval(data);
            setFeedbackText('');
            break;
          case 'agent:approval_denied':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'rose', text: `⛔ Denied ${data.tool}${data.feedback ? ` — Guidance: "${data.feedback}"` : ''}` }]);
            break;
          case 'team:complete':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'final', text: data.finalOutput }]);
            break;
          case 'team:error':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'rose', text: `❌ Error: ${data.message}` }]);
            break;
        }
      };

      const startRun = async (e) => {
        e.preventDefault();
        if (!selectedTeamId || !prompt.trim() || isRunning) return;

        setIsRunning(true);
        setFeed([]);
        setRunId(null);

        try {
          const res = await fetch(`/api/teams/${selectedTeamId}/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt })
          });

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop();

            for (const frame of frames) {
              const evMatch = frame.match(/^event:\s*(.+)$/m);
              const dataMatch = frame.match(/^data:\s*(.+)$/m);
              if (evMatch && dataMatch) {
                handleSSEEvent(evMatch[1].trim(), JSON.parse(dataMatch[1]));
              }
            }
          }
        } catch (err) {
          handleSSEEvent('team:error', { message: err.message });
        } finally {
          setIsRunning(false);
          setPendingApproval(null);
        }
      };

      const submitApproval = async (approved) => {
        if (!pendingApproval) return;
        const { runId: activeRunId, approvalId } = pendingApproval;
        setPendingApproval(null);

        await fetch(`/api/runs/${activeRunId}/approvals/${approvalId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approved, feedback: feedbackText })
        });
      };

      const cancelRun = async () => {
        if (!runId) return;
        await fetch(`/api/runs/${runId}/cancel`, { method: 'POST' });
        setIsRunning(false);
      };

      return (
        <div className="max-w-4xl mx-auto p-6 flex flex-col h-screen">
          {/* Header & Team Selector */}
          <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <h1 className="text-xl font-bold text-white">Multi-Agent Live Console</h1>
              <p className="text-xs text-slate-400">Real-time SSE execution & tool governance</p>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={selectedTeamId}
                onChange={e => setSelectedTeamId(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-indigo-500"
              >
                {teams.length === 0 && <option value="">No teams found (POST /api/teams)</option>}
                {teams.map(t => (
                  <option key={t.id} value={t.id}>{t.name} ({t.mode})</option>
                ))}
              </select>
              {isRunning && (
                <button
                  onClick={cancelRun}
                  className="bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium px-3 py-2 rounded-lg"
                >
                  Stop Run
                </button>
              )}
            </div>
          </header>

          {/* Live Execution Stream */}
          <main className="flex-1 overflow-y-auto py-6 space-y-4">
            {feed.map(item => {
              if (item.type === 'agent_turn') {
                return (
                  <div key={item.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow">
                    <div className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
                      🤖 {item.agentId}
                    </div>
                    {item.reasoning && (
                      <details open className="mb-3 bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                        <summary className="text-xs text-slate-400 cursor-pointer select-none">
                          Thinking Process
                        </summary>
                        <pre className="mt-2 text-xs text-slate-400 whitespace-pre-wrap font-mono">
                          {item.reasoning}
                        </pre>
                      </details>
                    )}
                    {item.content && (
                      <div className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {item.content}
                      </div>
                    )}
                  </div>
                );
              }

              if (item.type === 'chat') {
                return (
                  <div key={item.id} className="bg-slate-900/60 border-l-4 border-emerald-500 px-4 py-2.5 rounded-r-lg">
                    <div className="text-xs font-mono text-emerald-400 mb-1">
                      💬 {item.from} → {item.to}
                    </div>
                    <div className="text-sm text-slate-200 whitespace-pre-wrap">{item.content}</div>
                  </div>
                );
              }

              if (item.type === 'badge') {
                const colors = {
                  amber: 'bg-amber-950/50 border-amber-800 text-amber-300',
                  indigo: 'bg-indigo-950/50 border-indigo-800 text-indigo-300',
                  rose: 'bg-rose-950/50 border-rose-800 text-rose-300'
                };
                return (
                  <div key={item.id} className={`text-xs font-mono border rounded-lg px-3 py-2 ${colors[item.color]}`}>
                    {item.text}
                  </div>
                );
              }

              if (item.type === 'final') {
return (
    ✅ Final Output{item.text}

);
}
})}

{/* Prompt Input Bar */}

<input
type="text"
value={prompt}
onChange={e => setPrompt(e.target.value)}
placeholder="Give the agent team a task..."
disabled={isRunning}
className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 disabled:opacity-50"
/>
<button
type="submit"
disabled={isRunning || !selectedTeamId}
className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-6 py-3 rounded-xl text-sm"
>
{isRunning ? 'Running...' : 'Run Team'}

{/* Human-in-the-Loop Tool Approval Modal */}
{pendingApproval && (



⚠️ Tool Execution Approval Required
Agent {pendingApproval.agentName} wants to execute{' '}
:
{JSON.stringify(pendingApproval.args, null, 2)}
Optional Guidance / Correction (sent to agent if denied):
<input
type="text"
value={feedbackText}
onChange={e => setFeedbackText(e.target.value)}
placeholder="e.g., Do not delete files; use ls -la instead"
className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm mb-5 focus:outline-none focus:border-amber-500"
/>
<button
onClick={() => submitApproval(false)}
className="bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
>
Deny & Guide Agent

<button
onClick={() => submitApproval(true)}
className="bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
>
Approve & Execute




)}

);
}
createRoot(document.getElementById('root')).render();
```

### 3. Running the Dashboard

1. Start your server: `npm start`
1. Open **`http://localhost:3000`** in your browser.
1. Select any team you created via `POST /api/teams`, enter a prompt, and watch tokens stream live—with automatic modal popups whenever an agent triggers a `requiresApproval: true` tool.

## adding a **"Team & Agent Builder" tab** inside this same `index.html` dashboard so users can visually create providers, agents, and teams without needing `curl` or Postman

To support the visual Team & Agent Builder tab, add two quick GET endpoints to src/routes/api.js so the UI can list existing providers and agents, then replace public/index.html with the two-tab version below.

### 1. Add GET /providers and GET /agents in src/routes/api.js

Add these two routes right next to GET /tools and GET /teams in src/routes/api.js:

```javascript
router.get("/providers", (req, res) => {
	res.json(
		db
			.prepare(
				"SELECT id, name, provider_type, base_url FROM providers ORDER BY created_at DESC",
			)
			.all(),
	);
});

router.get("/agents", (req, res) => {
	res.json(
		db
			.prepare(
				"SELECT id, name, description, model, reasoning_mode FROM agents ORDER BY created_at DESC",
			)
			.all(),
	);
});
```

### 2. Two-Tab public/index.html (Live Console + Visual Builder)

This complete replacement adds a "Builder" tab where users can:

1. Register LLM Providers (OpenAI, OpenRouter, Ollama, vLLM, etc.).
2. Create Agents with custom system prompt templates, reasoning modes (default, off, low, medium, high), and multi-select checkboxes for your loaded JS tools.
3. Assemble Teams in sequential (with up/down step ordering), hierarchical (with a radio button to designate the Supervisor), or autonomous mode.

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Multi-Agent Orchestrator</title>
  <script src="https://tailwindcss.com"></script>
  <script type="importmap">
    {
      "imports": {
        "react": "https://esm.sh",
        "react-dom/client": "https://esm.sh"
      }
    }
  </script>
  <script src="https://unpkg.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen font-sans">
  <div id="root"></div>

  <script type="text/babel" data-type="module">
    import React, { useState, useEffect, useRef } from 'react';
    import { createRoot } from 'react-dom/client';

    function App() {
      const [activeTab, setActiveTab] = useState('console'); // 'console' | 'builder'

      // Shared Catalog State
      const [providers, setProviders] = useState([]);
      const [tools, setTools] = useState([]);
      const [agents, setAgents] = useState([]);
      const [teams, setTeams] = useState([]);

      // Live Console State
      const [selectedTeamId, setSelectedTeamId] = useState('');
      const [prompt, setPrompt] = useState('');
      const [isRunning, setIsRunning] = useState(false);
      const [runId, setRunId] = useState(null);
      const [feed, setFeed] = useState([]);
      const [pendingApproval, setPendingApproval] = useState(null);
      const [feedbackText, setFeedbackText] = useState('');
      const feedEndRef = useRef(null);

      // Builder Forms State
      const [toast, setToast] = useState('');
      const [provForm, setProvForm] = useState({ name: '', provider_type: 'openai', base_url: 'https://openai.com', api_key: '' });
      const [agentForm, setAgentForm] = useState({
        name: '', description: '', provider_id: '', model: 'gpt-4o-mini',
        reasoning_mode: 'default', system_prompt_template: 'You are a helpful specialist.', tool_ids: []
      });
      const [teamForm, setTeamForm] = useState({ name: '', mode: 'sequential', members: [], supervisorId: '' });

      const notify = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(''), 3000);
      };

      const refreshCatalog = async () => {
        const [pRes, tRes, aRes, tmRes] = await Promise.all([
          fetch('/api/providers').then(r => r.json()),
          fetch('/api/tools').then(r => r.json()),
          fetch('/api/agents').then(r => r.json()),
          fetch('/api/teams').then(r => r.json())
        ]);
        setProviders(pRes);
        setTools(tRes);
        setAgents(aRes);
        setTeams(tmRes);
        if (pRes.length > 0 && !agentForm.provider_id) {
          setAgentForm(f => ({ ...f, provider_id: pRes.id }));
        }
        if (tmRes.length > 0 && !selectedTeamId) {
          setSelectedTeamId(tmRes.id);
        }
      };

      useEffect(() => { refreshCatalog(); }, []);
      useEffect(() => { feedEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [feed]);

      // --- BUILDER HANDLERS ---
      const handleCreateProvider = async (e) => {
        e.preventDefault();
        const res = await fetch('/api/providers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(provForm)
        });
        if (res.ok) {
          setProvForm({ name: '', provider_type: 'openai', base_url: 'https://openai.com', api_key: '' });
          await refreshCatalog();
          notify('✅ Provider saved');
        }
      };

      const toggleAgentTool = (toolId) => {
        setAgentForm(prev => ({
          ...prev,
          tool_ids: prev.tool_ids.includes(toolId)
            ? prev.tool_ids.filter(id => id !== toolId)
            : [...prev.tool_ids, toolId]
        }));
      };

      const handleCreateAgent = async (e) => {
        e.preventDefault();
        const res = await fetch('/api/agents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(agentForm)
        });
        if (res.ok) {
          setAgentForm(f => ({ ...f, name: '', description: '', tool_ids: [] }));
          await refreshCatalog();
          notify('✅ Agent created');
        }
      };

      const toggleTeamMember = (agentId) => {
        setTeamForm(prev => {
          const exists = prev.members.includes(agentId);
          const nextMembers = exists ? prev.members.filter(id => id !== agentId) : [...prev.members, agentId];
          const nextSup = prev.supervisorId === agentId && exists ? (nextMembers || '') : (prev.supervisorId || nextMembers || '');
          return { ...prev, members: nextMembers, supervisorId: nextSup };
        });
      };

      const moveMember = (index, dir) => {
        setTeamForm(prev => {
          const arr = [...prev.members];
          const target = index + dir;
          if (target < 0 || target >= arr.length) return prev;
          [arr[index], arr[target]] = [arr[target], arr[index]];
          return { ...prev, members: arr };
        });
      };

      const handleCreateTeam = async (e) => {
        e.preventDefault();
        if (teamForm.members.length === 0) return;

        const payload = {
          name: teamForm.name,
          mode: teamForm.mode,
          members: teamForm.members.map((agent_id, idx) => ({
            agent_id,
            step_order: idx,
            is_supervisor: teamForm.mode === 'hierarchical' && teamForm.supervisorId === agent_id
          }))
        };

        const res = await fetch('/api/teams', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const created = await res.json();
          setTeamForm({ name: '', mode: 'sequential', members: [], supervisorId: '' });
          await refreshCatalog();
          setSelectedTeamId(created.id);
          notify('✅ Team created & selected');
        }
      };

      // --- LIVE CONSOLE SSE HANDLERS ---
      const appendOrUpdateStreamItem = (agentId, field, token) => {
        setFeed(prev => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.type === 'agent_turn' && last.agentId === agentId) {
            copy[copy.length - 1] = { ...last, [field]: (last[field] || '') + token };
            return copy;
          }
          return [...copy, { id: crypto.randomUUID(), type: 'agent_turn', agentId, reasoning: '', content: '', [field]: token }];
        });
      };

      const handleSSEEvent = (event, data) => {
        switch (event) {
          case 'team:started': setRunId(data.runId); break;
          case 'agent:start':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'agent_turn', agentId: data.agentId, reasoning: '', content: '' }]);
            break;
          case 'agent:reasoning_token': appendOrUpdateStreamItem(data.agentId, 'reasoning', data.token); break;
          case 'agent:token': appendOrUpdateStreamItem(data.agentId, 'content', data.token); break;
          case 'agent:tool_call':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'amber', text: `🔧 ${data.agentId} called ${data.tool}(${JSON.stringify(data.args)})` }]);
            break;
          case 'agent:handoff':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'indigo', text: `🔀 Handoff: ${data.from} → ${data.to}` }]);
            break;
          case 'chat:message':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'chat', from: data.from, to: data.to, content: data.content }]);
            break;
          case 'agent:approval_required':
            setPendingApproval(data);
            setFeedbackText('');
            break;
          case 'agent:approval_denied':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'rose', text: `⛔ Denied ${data.tool}${data.feedback ? ` — Guidance: "${data.feedback}"` : ''}` }]);
            break;
          case 'team:complete':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'final', text: data.finalOutput }]);
            break;
          case 'team:error':
            setFeed(prev => [...prev, { id: crypto.randomUUID(), type: 'badge', color: 'rose', text: `❌ Error: ${data.message}` }]);
            break;
        }
      };

      const startRun = async (e) => {
        e.preventDefault();
        if (!selectedTeamId || !prompt.trim() || isRunning) return;
        setIsRunning(true);
        setFeed([]);
        setRunId(null);

        try {
          const res = await fetch(`/api/teams/${selectedTeamId}/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt })
          });
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop();

            for (const frame of frames) {
              const evMatch = frame.match(/^event:\s*(.+)$/m);
              const dataMatch = frame.match(/^data:\s*(.+)$/m);
              if (evMatch && dataMatch) handleSSEEvent(evMatch.trim(), JSON.parse(dataMatch));
            }
          }
        } catch (err) {
          handleSSEEvent('team:error', { message: err.message });
        } finally {
          setIsRunning(false);
          setPendingApproval(null);
        }
      };

      const submitApproval = async (approved) => {
        if (!pendingApproval) return;
        const { runId: activeRunId, approvalId } = pendingApproval;
        setPendingApproval(null);
await fetch(/api/runs/${activeRunId}/approvals/${approvalId}, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ approved, feedback: feedbackText })
});
};
const cancelRun = async () => {
if (!runId) return;
await fetch(/api/runs/${runId}/cancel, { method: 'POST' });
setIsRunning(false);
};
return (

{/* Top Nav & Tabs */}
Multi-Agent Studio

<button
onClick={() => setActiveTab('console')}
className={px-4 py-1.5 rounded-lg text-sm font-medium transition ${activeTab === 'console' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}}
>
Live Console

<button
onClick={() => setActiveTab('builder')}
className={px-4 py-1.5 rounded-lg text-sm font-medium transition ${activeTab === 'builder' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}}
>
Team & Agent Builder



{toast && {toast}}
{/* ================= TAB 1: LIVE CONSOLE ================= */}
{activeTab === 'console' && (


<select
value={selectedTeamId}
onChange={e => setSelectedTeamId(e.target.value)}
className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm flex-1 max-w-md"
>
{teams.length === 0 && No teams yet — switch to Builder tab}
{teams.map(t => (
{t.name} ({t.mode})
))}

{isRunning && (

Stop Run

)}
{feed.map(item => {
if (item.type === 'agent_turn') {
return (

🤖 {item.agentId}
{item.reasoning && (

Thinking Process
{item.reasoning}

)}
{item.content && {item.content}}

);
}
if (item.type === 'chat') {
return (

💬 {item.from} → {item.to}
{item.content}

);
}
if (item.type === 'badge') {
const colors = {
amber: 'bg-amber-950/50 border-amber-800 text-amber-300',
indigo: 'bg-indigo-950/50 border-indigo-800 text-indigo-300',
rose: 'bg-rose-950/50 border-rose-800 text-rose-300'
};
return <div key={item.id} className={text-xs font-mono border rounded-lg px-3 py-2 ${colors[item.color]}}>{item.text};
}
if (item.type === 'final') {
return (

✅ Final Output
{item.text}

);
}
})}

<input
type="text"
value={prompt}
onChange={e => setPrompt(e.target.value)}
placeholder="Give the agent team a task..."
disabled={isRunning}
className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500"
/>
<button
type="submit"
disabled={isRunning || !selectedTeamId}
className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-6 py-3 rounded-xl text-sm"
>
{isRunning ? 'Running...' : 'Run Team'}



)}
{/* ================= TAB 2: TEAM & AGENT BUILDER ================= /}
{activeTab === 'builder' && (

{/ Column 1: LLM Provider */}

1. Add LLM Provider
Provider Name
<input required value={provForm.name} onChange={e => setProvForm({ ...provForm, name: e.target.value })} placeholder="e.g., OpenAI or Local Ollama" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />

Reasoning Dialect
<select value={provForm.provider_type} onChange={e => setProvForm({ ...provForm, provider_type: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm">
OpenAI / Standard
OpenRouter
Qwen / vLLM


Base URL
<input required value={provForm.base_url} onChange={e => setProvForm({ ...provForm, base_url: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />

API Key
<input type="password" value={provForm.api_key} onChange={e => setProvForm({ ...provForm, api_key: e.target.value })} placeholder="sk-..." className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />


Save Provider

{/* Column 2: Create Agent */}

2. Create Agent
Agent Name
<input required value={agentForm.name} onChange={e => setAgentForm({ ...agentForm, name: e.target.value })} placeholder="e.g., Security Auditor" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />

Role Description (Seen by Peers)
<input required value={agentForm.description} onChange={e => setAgentForm({ ...agentForm, description: e.target.value })} placeholder="Checks shell scripts & system status" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />


Provider
<select required value={agentForm.provider_id} onChange={e => setAgentForm({ ...agentForm, provider_id: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-sm">
{providers.map(p => {p.name})}


Reasoning
<select value={agentForm.reasoning_mode} onChange={e => setAgentForm({ ...agentForm, reasoning_mode: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-sm">
Default
Off (Answer First)
Low
Medium
High



Model ID
<input required value={agentForm.model} onChange={e => setAgentForm({ ...agentForm, model: e.target.value })} placeholder="gpt-4o-mini" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />

System Prompt Template
<textarea rows="3" value={agentForm.system_prompt_template} onChange={e => setAgentForm({ ...agentForm, system_prompt_template: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono" />

Assign JS Tools
{tools.map(t => (
{t.requires_approval === 1 && Approval}
))}


<button type="submit" disabled={providers.length === 0} className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg">
Create Agent

{/* Column 3: Build Team */}

3. Assemble Team
Team Name
<input required value={teamForm.name} onChange={e => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="e.g., DevOps Squad" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />

Collaboration Topology
<select value={teamForm.mode} onChange={e => setTeamForm({ ...teamForm, mode: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm">
1. Sequential Pipeline (Handoffs)
2. Hierarchical (Supervisor / Workers)
3. Autonomous (Peer Group Chat)

Select Agents
{agents.map(a => (
))}

{teamForm.members.length > 0 && (
{teamForm.mode === 'sequential' ? 'Pipeline Order' : teamForm.mode === 'hierarchical' ? 'Designate Supervisor' : 'Selected Peers'}
{teamForm.members.map((id, idx) => {
const ag = agents.find(a => a.id === id);
return (

{idx + 1}. {ag?.name}
{teamForm.mode === 'sequential' && (

<button type="button" onClick={() => moveMember(idx, -1)} className="px-1.5 bg-slate-800 rounded">↑
<button type="button" onClick={() => moveMember(idx, 1)} className="px-1.5 bg-slate-800 rounded">↓

)}
{teamForm.mode === 'hierarchical' && (
)}

);
})}


)}
<button type="submit" disabled={teamForm.members.length === 0} className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg">
Save Team



)}
{/* Approval Modal */}
{pendingApproval && (


⚠️ Tool Execution Approval Required
Agent {pendingApproval.agentName} wants to run{' '}
:
{JSON.stringify(pendingApproval.args, null, 2)}
Optional Guidance / Correction (sent to agent if denied):
<input
type="text"
value={feedbackText}
onChange={e => setFeedbackText(e.target.value)}
placeholder="e.g., Do not delete files; use ls -la instead"
className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm mb-5"
/>

<button onClick={() => submitApproval(false)} className="bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium px-4 py-2 rounded-lg">Deny & Guide Agent
<button onClick={() => submitApproval(true)} className="bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-4 py-2 rounded-lg">Approve & Execute



)}

);
}
createRoot(document.getElementById('root')).render();

```

Everything is now wired end-to-end—from SQLite persistence and custom JS tools with approval gates to live SSE token streaming and a visual Team & Agent Builder UI.

## TODO:

harden this further for deployment, we can look at:

- **Encrypting provider API keys** at rest in SQLite using Node's native `crypto` module (`AES-256-GCM`)
- **Run History & Replay viewer** (loading past runs from the `team_runs` table into the UI)
