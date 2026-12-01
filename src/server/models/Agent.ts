import type {
  AgentMemoryRecord,
  LLMClientLike,
  ProviderType,
  ReasoningMode,
  SequenceInfo,
  SkillRecord,
  ToolInstance,
} from '../types.ts';

export type AgentPromptSkill = SkillRecord & { autoActivated?: boolean };

export interface AgentConfig {
  id: string;
  name: string;
  description: string;
  model?: string;
  providerType?: ProviderType | string;
  reasoningMode?: ReasoningMode | string;
  systemPromptTemplate?: string;
  temperature?: number;
  tools?: ToolInstance[];
  memories?: AgentMemoryRecord[];
  skills?: AgentPromptSkill[];
  llmClient: LLMClientLike;
}

export class Agent {
  id: string;
  name: string;
  description: string;
  model: string;
  providerType: ProviderType | string;
  reasoningMode: ReasoningMode | string;
  systemPromptTemplate: string;
  temperature: number;
  tools: ToolInstance[];
  memories: AgentMemoryRecord[];
  skills: AgentPromptSkill[];
  llmClient: LLMClientLike;

  constructor({
    id,
    name,
    description,
    model = 'gpt-4o-mini',
    providerType = 'openai',
    reasoningMode = 'default',
    systemPromptTemplate = 'You are a helpful AI assistant.',
    temperature = 0.7,
    tools = [],
    memories = [],
    skills = [],
    llmClient,
  }: AgentConfig) {
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error(`Invalid agent id "${id}". Must match ^[a-zA-Z0-9_-]+$`);
    }
    if (!name || !name.trim()) {
      throw new Error('Agent name is required.');
    }
    if (!description || !description.trim()) {
      throw new Error(`Agent "${id}" requires a role description.`);
    }
    this.id = id;
    this.name = name.trim();
    this.description = description.trim();
    this.model = model;
    this.providerType = providerType;
    this.reasoningMode = reasoningMode;
    this.systemPromptTemplate = systemPromptTemplate;
    this.temperature = temperature;
    this.tools = tools;
    this.memories = memories;
    this.skills = skills;
    this.llmClient = llmClient;
  }

  _buildMemoryBlock(): string {
    if (this.memories.length === 0) return '';
    const lines = this.memories.map(
      (m) => `- [${m.memory_type}/${m.scope}/p${m.importance}] ${m.content}`,
    );
    return `<agent_memory>\nRelevant persistent memories for ${this.name}:\n${lines.join('\n')}\n</agent_memory>`;
  }

  _buildSkillsBlock(): string {
    if (this.skills.length === 0) return '';
    const catalogLines = this.skills.map(
      (s) => `- **${s.name}** (${s.display_name}): ${s.description}`,
    );
    const activeBlocks = this.skills
      .filter((s) => s.autoActivated)
      .map((s) => `### Active Skill: ${s.display_name} (\`${s.name}\`)\n${s.instructions}`);

    const parts = [
      `<agent_skills>`,
      `Available custom skills (call \`load_skill\` with \`skill_name\` anytime to read full SOP instructions):`,
      catalogLines.join('\n'),
    ];
    if (activeBlocks.length > 0) {
      parts.push('', ...activeBlocks);
    }
    parts.push('</agent_skills>');
    return parts.join('\n');
  }

  buildSystemPrompt({
    mode,
    agentsMap,
    supervisorId = null,
    sequenceInfo = null,
  }: {
    mode: string;
    agentsMap: Map<string, Agent>;
    supervisorId?: string | null;
    sequenceInfo?: SequenceInfo | null;
  }): string {
    const teamProtocol = this._generateProtocolBlock({
      mode,
      agentsMap,
      supervisorId,
      sequenceInfo,
    });
    const memoryBlock = this._buildMemoryBlock();
    const skillsBlock = this._buildSkillsBlock();

    const peers = Array.from(agentsMap.values()).filter((a) => a.id !== this.id);
    const rosterDescription = peers
      .map((a) => `- **${a.name}** (ID: \`${a.id}\`): ${a.description}`)
      .join('\n');

    let finalPrompt = this.systemPromptTemplate;

    if (finalPrompt.includes('{{TEAM_PROTOCOL}}')) {
      finalPrompt = finalPrompt.replace(/\{\{TEAM_PROTOCOL\}\}/g, teamProtocol);
    } else if (finalPrompt.includes('{{ROLE_INSTRUCTIONS}}')) {
      finalPrompt = finalPrompt
        .replace(/\{\{TEAM_MODE\}\}/g, mode)
        .replace(/\{\{TEAM_ROSTER\}\}/g, rosterDescription)
        .replace(/\{\{ROLE_INSTRUCTIONS\}\}/g, teamProtocol);
    } else {
      finalPrompt = `${finalPrompt.trim()}\n\n${teamProtocol}`;
    }

    if (finalPrompt.includes('{{AGENT_MEMORY}}')) {
      finalPrompt = finalPrompt.replace(/\{\{AGENT_MEMORY\}\}/g, memoryBlock);
    } else if (memoryBlock) {
      finalPrompt = `${finalPrompt.trim()}\n\n${memoryBlock}`;
    }

    if (finalPrompt.includes('{{AGENT_SKILLS}}')) {
      finalPrompt = finalPrompt.replace(/\{\{AGENT_SKILLS\}\}/g, skillsBlock);
    } else if (skillsBlock) {
      finalPrompt = `${finalPrompt.trim()}\n\n${skillsBlock}`;
    }

    return finalPrompt
      .replace(/\{\{TEAM_MODE\}\}/g, mode)
      .replace(/\{\{TEAM_ROSTER\}\}/g, rosterDescription)
      .replace(/\{\{AGENT_NAME\}\}/g, this.name)
      .replace(/\{\{AGENT_ID\}\}/g, this.id);
  }

  _generateProtocolBlock({
    mode,
    agentsMap,
    supervisorId,
    sequenceInfo,
  }: {
    mode: string;
    agentsMap: Map<string, Agent>;
    supervisorId: string | null;
    sequenceInfo: SequenceInfo | null;
  }): string {
    const peers = Array.from(agentsMap.values()).filter((a) => a.id !== this.id);
    const formatRoster = (list: Agent[]) =>
      list.length > 0
        ? list.map((a) => `- **${a.name}** (ID: \`${a.id}\`): ${a.description}`).join('\n')
        : '- (No other teammates in this team)';

    if (mode === 'sequential') {
      const info = sequenceInfo ?? {
        stepNumber: 1,
        totalSteps: agentsMap.size,
        nextAgent: null,
        prevAgent: null,
      };
      let rules = info.nextAgent
        ? `- When your stage is complete, call \`handoff_to\` targeting \`${info.nextAgent.id}\` (${info.nextAgent.name}) with clear context and deliverables.\n`
        : `- You are the **FINAL** agent in this pipeline. Do NOT call \`handoff_to\` unless revisions are needed. Output the final response directly to the user.\n`;

      if (info.prevAgent) {
        rules += `- If the input you received is incomplete or flawed, you may call \`handoff_to\` targeting \`${info.prevAgent.id}\` (${info.prevAgent.name}) to request revisions.\n`;
      }

      return `### TEAM WORKFLOW: SEQUENTIAL (Step ${info.stepNumber}/${info.totalSteps})\nYou are **${this.name}** (\`${this.id}\`).\n\n**Pipeline Rules:**\n${rules}- Focus strictly on your specialized role before handing off.`;
    }

    if (mode === 'hierarchical') {
      if (this.id === supervisorId) {
        return `### TEAM WORKFLOW: HIERARCHICAL SUPERVISOR\nYou are **${this.name}** (\`${this.id}\`), the **Team Supervisor**.\n\n**Available Workers:**\n${formatRoster(peers)}\n\n**Execution Rules:**\n1. Break down complex requests into clear, self-contained subtasks.\n2. Delegate subtasks using \`ask_agent\` with the worker's exact ID.\n3. Workers cannot see the user's original prompt or each other's work—include all required context in \`task\`.\n4. Synthesize worker outputs into a cohesive final response for the user.`;
      }
      return `### TEAM WORKFLOW: HIERARCHICAL WORKER\nYou are **${this.name}** (\`${this.id}\`), a specialist worker reporting to your Team Supervisor.\n\n**Execution Rules:**\n- Complete the exact subtask assigned to you using your available tools.\n- Return a concise, factual, and self-contained result.`;
    }

    if (mode === 'autonomous') {
      return `### TEAM WORKFLOW: AUTONOMOUS PEER CHAT\nYou are **${this.name}** (\`${this.id}\`), collaborating as an equal peer in a self-organizing team. There is no leader.\n\n**Teammates:**\n${formatRoster(peers)}\n\n**Communication & Execution Rules:**\n1. Use \`post_message\` with \`to: "all"\` to broadcast findings, proposals, or updates.\n2. Use \`post_message\` with \`to: "<agent_id>"\` to send a private direct message to a specific teammate.\n3. Build upon your teammates' contributions without repeating completed work.\n4. Call \`finish_task\` ONLY when the user's request is completely solved and verified.`;
    }

    return '';
  }

  toToolSchema() {
    return {
      type: 'function' as const,
      function: {
        name: `ask_${this.id}`,
        description: `Delegate a subtask to ${this.name}: ${this.description}`,
        parameters: {
          type: 'object',
          properties: {
            task: {
              type: 'string',
              description: `Clear, self-contained task or question for ${this.name}.`,
            },
          },
          required: ['task'],
        },
      },
    };
  }
}
