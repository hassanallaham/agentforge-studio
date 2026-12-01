export type TeamMode = 'sequential' | 'hierarchical' | 'autonomous';
export type ProviderType =
  | 'fake'
  | 'lmstudio'
  | 'llamacpp'
  | 'ollama'
  | 'openai'
  | 'openrouter'
  | 'qwen_vllm'
  | 'custom';
export type ReasoningMode = 'default' | 'off' | 'low' | 'medium' | 'high';
export type SessionStatus = 'active' | 'archived';
export type MemoryScope = 'global' | 'team' | 'session';
export type MemoryType = 'fact' | 'preference' | 'lesson';

export interface AgentMemoryRecord {
  id: string;
  agent_id: string;
  scope: MemoryScope;
  scope_id: string | null;
  memory_type: MemoryType;
  content: string;
  importance: number;
  access_count: number;
  created_at?: string;
  last_accessed_at?: string;
}

export interface SkillRecord {
  id: string;
  name: string;
  display_name: string;
  description: string;
  instructions: string;
  recommended_tools: string[];
  trigger_keywords: string[];
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ProviderModelRecord {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  state: string;
  context_length: number | null;
  is_downloaded: boolean;
  created_at?: string;
}

export interface ProviderRecord {
  id: string;
  name: string;
  provider_type: ProviderType;
  base_url: string;
  has_api_key: boolean;
  api_key_masked: string;
  created_at?: string;
  models: ProviderModelRecord[];
}

export interface ToolRecord {
  id: string;
  name: string;
  display_name: string;
  description: string;
  file_path: string;
  requires_approval: boolean;
  parameters_schema: Record<string, unknown>;
}

export interface AgentRecord {
  id: string;
  name: string;
  description: string;
  provider_id: string;
  provider_name?: string;
  provider_type?: ProviderType;
  model: string;
  reasoning_mode: ReasoningMode;
  system_prompt_template: string;
  temperature: number;
  tool_ids: string[];
  tools?: Array<{ id: string; name: string; display_name: string; requires_approval: boolean }>;
  skill_ids: string[];
  skills?: Array<{ id: string; name: string; display_name: string; description: string }>;
  memory_count?: number;
}

export interface TeamMemberRecord {
  agent_id: string;
  agent_name?: string;
  agent_description?: string;
  model?: string;
  step_order: number;
  is_supervisor: boolean;
}

export interface TeamRecord {
  id: string;
  name: string;
  description: string;
  mode: TeamMode;
  max_total_turns: number;
  max_recursion_depth: number;
  members: TeamMemberRecord[];
}

export interface SessionRecord {
  id: string;
  title: string;
  team_id: string;
  team_name?: string;
  team_mode?: TeamMode;
  description: string;
  status: SessionStatus;
  run_count?: number;
  last_run_status?: string | null;
  last_run_at?: string | null;
  created_at?: string;
  updated_at?: string;
  runs?: RunSummaryRecord[];
}

export interface PendingApproval {
  runId: string;
  approvalId: string;
  agentId: string;
  agentName: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface EmbeddedToolCall {
  id: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface AgentTurnTimelineItem {
  id: string;
  type: 'agent_turn';
  executionId: string;
  parentExecutionId?: string | null;
  depth?: number;
  role?: string;
  agentId: string;
  agentName?: string;
  assignedTask?: string;
  reasoning: string;
  content: string;
  toolCalls: EmbeddedToolCall[];
  status: 'streaming' | 'completed';
  durationMs?: number;
  hasSpawnedChildren?: boolean;
  isContinuation?: boolean;
}

export type TimelineItem =
  | AgentTurnTimelineItem
  | { id: string; type: 'tool_call'; agentId: string; tool: string; args: Record<string, unknown> }
  | { id: string; type: 'ask'; from: string; to: string; task: string; parentExecutionId?: string | null; childExecutionId?: string | null }
  | { id: string; type: 'reply'; from: string; to: string; reply: string; parentExecutionId?: string | null; childExecutionId?: string | null }
  | { id: string; type: 'handoff'; from: string; to: string; instructions: string; autoForwarded?: boolean }
  | { id: string; type: 'chat'; from: string; to: string; content: string }
  | { id: string; type: 'warning'; agentId?: string; message: string }
  | { id: string; type: 'approval_denied'; agentId: string; tool: string; feedback?: string | null }
  | { id: string; type: 'final'; text: string; totalTurns?: number }
  | { id: string; type: 'error'; message: string };

export interface RunSummaryRecord {
  id: string;
  team_id: string;
  session_id?: string | null;
  team_name: string;
  team_mode: TeamMode;
  user_prompt: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  final_output: string | null;
  total_turns_used: number;
  started_at: string;
  completed_at: string | null;
}

export interface RunEventRecord {
  event: string;
  timestamp: number;
  data: Record<string, unknown>;
}

export interface RunDetailRecord extends RunSummaryRecord {
  events_log: RunEventRecord[];
}
