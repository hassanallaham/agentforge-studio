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
