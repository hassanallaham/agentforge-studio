import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { BaseTool } from './BaseTool.js';

const execAsync = promisify(exec);

export class BashTool extends BaseTool {
  constructor() {
    super({
      name: 'execute_bash',
      displayName: 'Execute Shell Command',
      description: 'Execute a shell command on the host machine. Requires explicit human approval before running.',
      requiresApproval: true,
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: 'The shell command to run (e.g., "df -h" or "ls -la")',
          },
        },
        required: ['command'],
      },
    });
  }

  async execute({ command }) {
    if (!command || typeof command !== 'string' || !command.trim()) {
      throw new Error('Command must be a non-empty string.');
    }
    const { stdout, stderr } = await execAsync(command, {
      timeout: 10000,
      maxBuffer: 1024 * 256,
    });
    const combined = [stdout?.trim(), stderr?.trim()].filter(Boolean).join('\n');
    return combined || 'Command executed with no output.';
  }
}

export default BashTool;
