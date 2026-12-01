import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaseTool } from '../src/tools/BaseTool.js';
import { BashTool } from '../src/tools/BashTool.js';
import { CalculatorTool } from '../src/tools/CalculatorTool.js';
import { NotesTool } from '../src/tools/NotesTool.js';
import { WeatherTool } from '../src/tools/WeatherTool.js';

describe('Tools Suite', () => {
  describe('BaseTool', () => {
    it('validates tool names and generates OpenAI schema', async () => {
      assert.throws(() => new BaseTool({ name: 'bad name!', description: 'x' }), /Invalid tool name/);
      assert.throws(() => new BaseTool({ name: '', description: 'x' }), /Invalid tool name/);

      const tool = new BaseTool({
        name: 'valid_tool-1',
        description: 'Does something',
        requiresApproval: true,
      });

      assert.equal(tool.requiresApproval, true);
      assert.deepEqual(tool.toOpenAISchema(), {
        type: 'function',
        function: {
          name: 'valid_tool-1',
          description: 'Does something',
          parameters: { type: 'object', properties: {}, required: [] },
        },
      });

      await assert.rejects(() => tool.execute({}), /must implement an execute/);
    });
  });

  describe('CalculatorTool', () => {
    const calc = new CalculatorTool();

    it('evaluates valid arithmetic expressions including parentheses and unary signs', async () => {
      assert.equal(await calc.execute({ expression: '(18 * 1250) - 2400' }), '20100');
      assert.equal(await calc.execute({ expression: '-5 + +10 / 2' }), '0');
      assert.equal(await calc.execute({ expression: '3.5 * 2' }), '7');
    });

    it('rejects invalid expressions and division by zero', async () => {
      await assert.rejects(() => calc.execute({ expression: 'process.exit(1)' }), /Invalid characters/);
      await assert.rejects(() => calc.execute({ expression: '10 / 0' }), /Division by zero/);
      await assert.rejects(() => calc.execute({ expression: '(2 + 3' }), /Mismatched parentheses/);
      await assert.rejects(() => calc.execute({ expression: '   ' }), /cannot be empty/);
      await assert.rejects(() => calc.execute({ expression: '1..2 + 3' }), /Invalid number format/);
      await assert.rejects(() => calc.execute({ expression: '2 3' }), /Unexpected trailing tokens/);
    });
  });

  describe('WeatherTool', () => {
    const weather = new WeatherTool();

    it('returns preset weather for known cities and deterministic weather for others', async () => {
      const tokyo = await weather.execute({ city: 'Tokyo' });
      assert.match(tokyo, /22°C/);
      assert.match(tokyo, /Clear sky/);

      const custom1 = await weather.execute({ city: 'Reykjavik' });
      const custom2 = await weather.execute({ city: 'Reykjavik' });
      assert.equal(custom1, custom2);
      assert.match(custom1, /Weather in Reykjavik:/);
    });
  });

  describe('NotesTool', () => {
    const notes = new NotesTool();

    it('supports save, read, list, and delete lifecycle', async () => {
      const empty = await notes.execute({ action: 'list' });
      assert.match(empty, /No saved notes/);

      const saved = await notes.execute({
        action: 'save',
        title: 'sprint_plan',
        content: 'Ship orchestrator',
      });
      assert.match(saved, /Saved note "sprint_plan"/);

      const read = await notes.execute({ action: 'read', title: 'sprint_plan' });
      assert.equal(read, 'sprint_plan: Ship orchestrator');

      const list = await notes.execute({ action: 'list' });
      assert.match(list, /sprint_plan: Ship orchestrator/);

      const del = await notes.execute({ action: 'delete', title: 'sprint_plan' });
      assert.match(del, /Deleted note "sprint_plan"/);

      const missingRead = await notes.execute({ action: 'read', title: 'sprint_plan' });
      assert.match(missingRead, /not found/);

      const missingDel = await notes.execute({ action: 'delete', title: 'sprint_plan' });
      assert.match(missingDel, /did not exist/);
    });

    it('validates required fields and action', async () => {
      await assert.rejects(() => notes.execute({ action: 'read' }), /"title" is required/);
      await assert.rejects(() => notes.execute({ action: 'save', title: 'a' }), /"content" is required/);
      await assert.rejects(() => notes.execute({ action: 'unknown', title: 'a' }), /Unsupported notes action/);
    });
  });

  describe('BashTool', () => {
    const bash = new BashTool();

    it('marks requiresApproval=true and executes commands safely', async () => {
      assert.equal(bash.requiresApproval, true);
      const out = await bash.execute({ command: 'echo agentforge_ok' });
      assert.equal(out, 'agentforge_ok');

      await assert.rejects(() => bash.execute({ command: '   ' }), /non-empty string/);
    });
  });
});
