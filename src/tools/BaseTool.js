export class BaseTool {
  /**
   * @param {{
   *   name: string;
   *   displayName?: string;
   *   description?: string;
   *   parameters?: { type: string; properties?: Record<string, any>; required?: string[] };
   *   requiresApproval?: boolean;
   * }} config
   */
  constructor({ name, displayName = '', description = '', parameters = undefined, requiresApproval = false }) {
    if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
      throw new Error(`Invalid tool name "${name}". Must match ^[a-zA-Z0-9_-]+$`);
    }
    this.name = name;
    this.displayName = displayName || name;
    this.description = description || '';
    this.parameters = parameters || {
      type: 'object',
      properties: {},
      required: [],
    };
    this.requiresApproval = Boolean(requiresApproval);
  }

  toOpenAISchema() {
    return {
      type: 'function',
      function: {
        name: this.name,
        description: this.description,
        parameters: this.parameters,
      },
    };
  }

  async execute(_args, _runtime = {}) {
    throw new Error(`Tool "${this.name}" must implement an execute(args, runtime) method.`);
  }
}
