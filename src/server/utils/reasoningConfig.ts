import type { ProviderType, ReasoningMode } from '../types.ts';

export function buildReasoningParams(
  providerType: ProviderType | string = 'openai',
  reasoningMode: ReasoningMode | string = 'default',
): Record<string, unknown> {
  if (!reasoningMode || reasoningMode === 'default') return {};

  if (reasoningMode === 'off') {
    switch (providerType) {
      case 'qwen_vllm':
      case 'lmstudio':
      case 'llamacpp':
      case 'ollama':
        return { chat_template_kwargs: { enable_thinking: false } };
      case 'openrouter':
        return { reasoning: { enabled: false } };
      case 'openai':
      case 'fake':
      default:
        return { reasoning_effort: 'none' };
    }
  }

  if (reasoningMode === 'low' || reasoningMode === 'medium' || reasoningMode === 'high') {
    return { reasoning_effort: reasoningMode };
  }

  return {};
}
