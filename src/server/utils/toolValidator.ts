import { z } from 'zod';
import type { ChatCompletionToolCall, ToolInstance } from '../types.ts';

function buildZodSchemaFromParameters(parameters: ToolInstance['parameters']) {
  const properties = parameters?.properties ?? {};
  const required = new Set(parameters?.required ?? []);
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const [key, prop] of Object.entries(properties)) {
    let fieldSchema: z.ZodTypeAny;

    if (prop.enum && prop.enum.length > 0) {
      fieldSchema = z.enum(prop.enum as [string, ...string[]]);
    } else if (prop.type === 'number' || prop.type === 'integer') {
      let numSchema = z.number();
      if (prop.type === 'integer') numSchema = numSchema.int();
      if (typeof prop.minimum === 'number') numSchema = numSchema.min(prop.minimum);
      if (typeof prop.maximum === 'number') numSchema = numSchema.max(prop.maximum);
      fieldSchema = numSchema;
    } else if (prop.type === 'boolean') {
      fieldSchema = z.boolean();
    } else if (prop.type === 'array') {
      fieldSchema = z.array(z.unknown());
    } else if (prop.type === 'object') {
      fieldSchema = z.record(z.string(), z.unknown());
    } else {
      let strSchema = z.string();
      if (required.has(key)) {
        strSchema = strSchema.min(1, `Parameter "${key}" must not be empty.`);
      }
      if (typeof prop.minLength === 'number') {
        strSchema = strSchema.min(prop.minLength);
      }
      fieldSchema = strSchema;
    }

    shape[key] = required.has(key) ? fieldSchema : fieldSchema.optional();
  }

  return z.object(shape).passthrough();
}

export type ToolValidationResult =
  | { ok: true; toolInstance: ToolInstance; args: Record<string, unknown> }
  | { ok: false; errorMsg: string };

export function parseAndValidateToolCall(
  toolCall: ChatCompletionToolCall,
  allTools: ToolInstance[],
): ToolValidationResult {
  const fnName = toolCall?.function?.name;
  const toolInstance = allTools.find((t) => t.name === fnName);

  if (!toolInstance) {
    const validNames = allTools.map((t) => t.name).join(', ');
    return {
      ok: false,
      errorMsg: `Error: Tool "${fnName ?? ''}" does not exist. Available tools: [${validNames}].`,
    };
  }

  let parsedArgs: unknown;
  const rawArgs = toolCall.function?.arguments;
  try {
    if (typeof rawArgs === 'string') {
      parsedArgs = JSON.parse(rawArgs.trim() || '{}');
    } else if (rawArgs && typeof rawArgs === 'object') {
      parsedArgs = rawArgs;
    } else {
      parsedArgs = {};
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      errorMsg: `Error: Invalid JSON in arguments for "${fnName}" (${msg}). Please provide valid JSON.`,
    };
  }

  if (!parsedArgs || typeof parsedArgs !== 'object' || Array.isArray(parsedArgs)) {
    return {
      ok: false,
      errorMsg: `Error: Arguments for "${fnName}" must be a JSON object.`,
    };
  }

  const argsObj = parsedArgs as Record<string, unknown>;
  const { required = [], properties = {} } = toolInstance.parameters || {};

  // Explicit required & enum checks first for crystal-clear self-correction messages
  for (const field of required) {
    const value = argsObj[field];
    if (value === undefined || value === null || value === '') {
      return {
        ok: false,
        errorMsg: `Error: Missing required parameter "${field}" for tool "${fnName}".`,
      };
    }
  }

  for (const [key, val] of Object.entries(argsObj)) {
    const propSchema = properties[key];
    if (propSchema?.enum && !propSchema.enum.includes(String(val))) {
      return {
        ok: false,
        errorMsg: `Error: Invalid value "${val}" for "${key}". Must be one of: [${propSchema.enum.join(', ')}].`,
      };
    }
  }

  // Full Zod schema validation for type safety and constraints
  const zodSchema = buildZodSchemaFromParameters(toolInstance.parameters);
  const zodResult = zodSchema.safeParse(argsObj);
  if (!zodResult.success) {
    const issueMsg = zodResult.error.issues
      .map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`)
      .join('; ');
    return {
      ok: false,
      errorMsg: `Error: Argument validation failed for "${fnName}" (${issueMsg}).`,
    };
  }

  return { ok: true, toolInstance, args: zodResult.data as Record<string, unknown> };
}
