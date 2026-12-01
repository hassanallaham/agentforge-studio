import { z } from 'zod';

export const providerTypeSchema = z.enum([
  'fake',
  'lmstudio',
  'llamacpp',
  'ollama',
  'openai',
  'openrouter',
  'qwen_vllm',
  'custom',
]);
export const reasoningModeSchema = z.enum(['default', 'off', 'low', 'medium', 'high']);
export const teamModeSchema = z.enum(['sequential', 'hierarchical', 'autonomous']);
export const sessionStatusSchema = z.enum(['active', 'archived']);

function isValidProviderUrl(val: string): boolean {
  if (val === 'fake://local') return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const createProviderSchema = z.object({
  name: z.string().trim().min(1, 'Provider name is required').max(100, 'Provider name too long'),
  provider_type: providerTypeSchema.default('openai'),
  base_url: z
    .string()
    .trim()
    .min(1, 'Base URL is required')
    .refine(isValidProviderUrl, 'Base URL must be an http(s) URL or fake://local'),
  api_key: z.string().max(500).optional().default(''),
});

export const updateProviderSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    provider_type: providerTypeSchema.optional(),
    base_url: z
      .string()
      .trim()
      .min(1)
      .refine(isValidProviderUrl, 'Base URL must be an http(s) URL or fake://local')
      .optional(),
    api_key: z.string().max(500).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const createProviderModelSchema = z.object({
  model_id: z.string().trim().min(1, 'Model ID is required').max(160, 'Model ID too long'),
  display_name: z.string().trim().max(160).optional(),
  state: z.string().trim().max(40).optional().default('registered'),
  context_length: z.number().int().positive().nullable().optional(),
  is_downloaded: z.boolean().optional().default(true),
});

export const updateProviderModelSchema = z
  .object({
    model_id: z.string().trim().min(1).max(160).optional(),
    display_name: z.string().trim().min(1).max(160).optional(),
    state: z.string().trim().max(40).optional(),
    context_length: z.number().int().positive().nullable().optional(),
    is_downloaded: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const createAgentSchema = z.object({
  name: z.string().trim().min(1, 'Agent name is required').max(100),
  description: z.string().trim().min(3, 'Role description is required (at least 3 chars)').max(500),
  provider_id: z.string().trim().min(1, 'Provider is required'),
  model: z.string().trim().min(1, 'Model ID is required').max(160),
  reasoning_mode: reasoningModeSchema.default('default'),
  system_prompt_template: z
    .string()
    .trim()
    .min(1, 'System prompt template is required')
    .max(8000),
  temperature: z.number().min(0).max(2).optional().default(0.7),
  tool_ids: z.array(z.string().trim().min(1)).optional().default([]),
  skill_ids: z.array(z.string().trim().min(1)).optional().default([]),
});

export const updateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().min(3).max(500).optional(),
    provider_id: z.string().trim().min(1).optional(),
    model: z.string().trim().min(1).max(160).optional(),
    reasoning_mode: reasoningModeSchema.optional(),
    system_prompt_template: z.string().trim().min(1).max(8000).optional(),
    temperature: z.number().min(0).max(2).optional(),
    tool_ids: z.array(z.string().trim().min(1)).optional(),
    skill_ids: z.array(z.string().trim().min(1)).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const memoryScopeSchema = z.enum(['global', 'team', 'session']);
export const memoryTypeSchema = z.enum(['fact', 'preference', 'lesson']);

export const createMemorySchema = z.object({
  content: z.string().trim().min(2, 'Memory content is required').max(2000),
  scope: memoryScopeSchema.optional().default('global'),
  scope_id: z.string().trim().max(120).nullable().optional().default(null),
  memory_type: memoryTypeSchema.optional().default('fact'),
  importance: z.number().int().min(1).max(5).optional().default(3),
});

export const updateMemorySchema = z
  .object({
    content: z.string().trim().min(2).max(2000).optional(),
    scope: memoryScopeSchema.optional(),
    scope_id: z.string().trim().max(120).nullable().optional(),
    memory_type: memoryTypeSchema.optional(),
    importance: z.number().int().min(1).max(5).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const createSkillSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Skill identifier is required')
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Skill identifier must contain only letters, numbers, underscores, or hyphens')
    .optional(),
  display_name: z.string().trim().min(2, 'Skill name is required').max(120),
  description: z.string().trim().min(5, 'Short description is required').max(400),
  instructions: z.string().trim().min(10, 'Skill instructions markdown is required').max(16000),
  recommended_tools: z.array(z.string().trim().min(1)).optional().default([]),
  trigger_keywords: z.array(z.string().trim().min(1)).optional().default([]),
  is_active: z.boolean().optional().default(true),
});

export const updateSkillSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    display_name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().min(5).max(400).optional(),
    instructions: z.string().trim().min(10).max(16000).optional(),
    recommended_tools: z.array(z.string().trim().min(1)).optional(),
    trigger_keywords: z.array(z.string().trim().min(1)).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const setAgentSkillsSchema = z.object({
  skill_ids: z.array(z.string().trim().min(1)),
});

export const teamMemberInputSchema = z.object({
  agent_id: z.string().trim().min(1, 'agent_id is required'),
  step_order: z.number().int().min(0).optional(),
  is_supervisor: z.boolean().optional().default(false),
});

export const createTeamSchema = z
  .object({
    name: z.string().trim().min(1, 'Team name is required').max(100),
    description: z.string().trim().max(500).optional().default(''),
    mode: teamModeSchema,
    max_total_turns: z.number().int().min(1).max(100).optional().default(20),
    max_recursion_depth: z.number().int().min(1).max(10).optional().default(4),
    members: z.array(teamMemberInputSchema).min(1, 'Team must include at least one agent'),
  })
  .superRefine((data, ctx) => {
    const ids = data.members.map((m) => m.agent_id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['members'],
        message: 'Team cannot contain duplicate agents',
      });
    }
    if (data.mode === 'hierarchical') {
      const supervisors = data.members.filter((m) => m.is_supervisor);
      if (supervisors.length !== 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['members'],
          message: 'Hierarchical teams must have exactly one supervisor agent',
        });
      }
    }
  });

export const updateTeamSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    mode: teamModeSchema.optional(),
    max_total_turns: z.number().int().min(1).max(100).optional(),
    max_recursion_depth: z.number().int().min(1).max(10).optional(),
    members: z.array(teamMemberInputSchema).min(1).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const createSessionSchema = z.object({
  title: z.string().trim().min(1, 'Session title is required').max(120),
  team_id: z.string().trim().min(1, 'Team is required'),
  description: z.string().trim().max(500).optional().default(''),
  status: sessionStatusSchema.optional().default('active'),
});

export const updateSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    team_id: z.string().trim().min(1).optional(),
    description: z.string().trim().max(500).optional(),
    status: sessionStatusSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const runTeamSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt cannot be empty').max(10000),
  session_id: z.string().trim().min(1).optional(),
  max_total_turns: z.number().int().min(1).max(100).optional(),
  max_recursion_depth: z.number().int().min(1).max(10).optional(),
});

export const approvalDecisionSchema = z.object({
  approved: z.boolean(),
  feedback: z.string().max(2000).optional().default(''),
  approvalId: z.string().trim().min(1).optional(),
});

export function formatZodError(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}
