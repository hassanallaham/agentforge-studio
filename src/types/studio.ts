export type TeamMode = 'sequential' | 'hierarchical' | 'autonomous';
export type ProviderType = 'fake' | 'openai' | 'openrouter' | 'qwen_vllm' | 'custom';
export type ReasoningMode = 'default' | 'off' | 'low' | 'medium' | 'high';

export interface ProviderRecord {
  id: string;
  name: string;
  provider_type: ProviderType;
  base_url: string;
  has_api_key: boolean;
  api_key_masked: string;
  created_at?: string;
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

export interface PendingApproval {
  runId: string;
  approvalId: string;
  agentId: string;
  agentName: string;
  tool: string;
  args: Record<string, unknown>;
}

export type TimelineItem =
  | { id: string; type: 'agent_turn'; agentId: string; agentName?: string; reasoning: string; content: string }
  | { id: string; type: 'tool_call'; agentId: string; tool: string; args: Record<string, unknown> }
  | { id: string; type: 'ask'; from: string; to: string; task: string }
  | { id: string; type: 'reply'; from: string; to: string; reply: string }
  | { id: string; type: 'handoff'; from: string; to: string; instructions: string; autoForwarded?: boolean }
  | { id: string; type: 'chat'; from: string; to: string; content: string }
  | { id: string; type: 'warning'; agentId?: string; message: string }
  | { id: string; type: 'approval_denied'; agentId: string; tool: string; feedback?: string | null }
  | { id: string; type: 'final'; text: string; totalTurns?: number }
  | { id: string; type: 'error'; message: string };

export interface RunSummaryRecord {
  id: string;
  team_id: string;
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
