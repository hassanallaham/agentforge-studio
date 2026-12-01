import { BaseTool } from './BaseTool.js';

function evaluateArithmetic(expr) {
  const tokens = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid number format in expression.');
        numStr += expr[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid numeric token: ${numStr}`);
      tokens.push(val);
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in math expression.`);
  }

  let pos = 0;

  function parseExpression() {
    let left = parseTerm();
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseFactor();
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++];
      const right = parseFactor();
      if (op === '/') {
        if (right === 0) throw new Error('Division by zero is not allowed.');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor() {
    const tok = tokens[pos];
    if (tok === '-') {
      pos++;
      return -parseFactor();
    }
    if (tok === '+') {
      pos++;
      return parseFactor();
    }
    if (tok === '(') {
      pos++;
      const inner = parseExpression();
      if (tokens[pos] !== ')') {
        throw new Error('Mismatched parentheses in math expression.');
      }
      pos++;
      return inner;
    }
    if (typeof tok === 'number') {
      pos++;
      return tok;
    }
    throw new Error('Unexpected end or token in math expression.');
  }

  if (tokens.length === 0) {
    throw new Error('Math expression cannot be empty.');
  }

  const result = parseExpression();
  if (pos !== tokens.length) {
    throw new Error('Unexpected trailing tokens in math expression.');
  }
  return result;
}

export class CalculatorTool extends BaseTool {
  constructor() {
    super({
      name: 'calculate_math',
      displayName: 'Calculator',
      description: 'Evaluates basic arithmetic expressions (addition, subtraction, multiplication, division, parentheses).',
      parameters: {
        type: 'object',
        properties: {
          expression: {
            type: 'string',
            description: 'Math expression, e.g. "(18 * 1250) - 2400"',
          },
        },
        required: ['expression'],
      },
    });
  }

  async execute({ expression }) {
    if (typeof expression !== 'string' || !/^[0-9+\-*/().\s]+$/.test(expression)) {
      throw new Error('Invalid characters in math expression.');
    }
    const result = evaluateArithmetic(expression);
    return String(result);
  }
}

export default CalculatorTool;
