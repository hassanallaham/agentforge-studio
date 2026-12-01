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

export interface ToolInstance {
  name: string;
  displayName?: string;
  description: string;
  parameters: {
    type: string;
    properties?: Record<string, {
      type?: string;
      description?: string;
      enum?: string[];
      minimum?: number;
      maximum?: number;
      minLength?: number;
    }>;
    required?: string[];
  };
  requiresApproval?: boolean;
  toOpenAISchema(): {
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  };
  execute(args: Record<string, unknown>, runtime?: Record<string, unknown>): Promise<unknown>;
}

export interface ChatCompletionToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ChatCompletionToolCall[];
  tool_call_id?: string;
}

export interface LLMClientLike {
  chat: {
    completions: {
      create(
        params: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ): Promise<AsyncIterable<any> | any>;
    };
  };
}

export interface SequenceInfo {
  stepNumber: number;
  totalSteps: number;
  nextAgent: { id: string; name: string; description: string } | null;
  prevAgent: { id: string; name: string; description: string } | null;
}

export interface RunEventRecord {
  event: string;
  timestamp: number;
  data: Record<string, unknown>;
}
