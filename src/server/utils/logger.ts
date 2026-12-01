function timestamp(): string {
  return new Date().toISOString();
}

function isQuiet(): boolean {
  return process.env.QUIET_LOGS === '1';
}

function truncate(val: string, max = 140): string {
  if (val.length <= max) return val;
  return `${val.slice(0, max - 3)}...`;
}

export const logger = {
  info(scope: string, message: string, meta?: Record<string, unknown>) {
    if (isQuiet()) return;
    const suffix = meta ? ` ${JSON.stringify(meta)}` : '';
    console.log(`[${timestamp()}] INFO  [${scope}] ${message}${suffix}`);
  },

  warn(scope: string, message: string, meta?: Record<string, unknown>) {
    if (isQuiet()) return;
    const suffix = meta ? ` ${JSON.stringify(meta)}` : '';
    console.warn(`[${timestamp()}] WARN  [${scope}] ${message}${suffix}`);
  },

  error(scope: string, message: string, meta?: Record<string, unknown>) {
    if (isQuiet()) return;
    const suffix = meta ? ` ${JSON.stringify(meta)}` : '';
    console.error(`[${timestamp()}] ERROR [${scope}] ${message}${suffix}`);
  },

  http(method: string, path: string, status: number, durationMs: number) {
    if (isQuiet()) return;
    console.log(`[${timestamp()}] HTTP  ${method.padEnd(6)} ${path} -> ${status} (${durationMs}ms)`);
  },

  runEvent(runId: string, event: string, data: Record<string, unknown>) {
    if (isQuiet()) return;
    const shortId = runId.slice(0, 8);
    switch (event) {
      case 'team:started':
        console.log(
          `[${timestamp()}] RUN   [${shortId}] Started team=${String(data.teamId)} mode=${String(data.mode)}`,
        );
        break;
      case 'agent:start':
        console.log(
          `[${timestamp()}] AGENT [${shortId}] Start ${String(data.agentId)} exec=${String(data.executionId || '').slice(0, 8)} role=${String(data.role || data.mode || 'member')}`,
        );
        break;
      case 'agent:complete':
        console.log(
          `[${timestamp()}] AGENT [${shortId}] Done  ${String(data.agentId)} exec=${String(data.executionId || '').slice(0, 8)} (${String(data.durationMs ?? 0)}ms)`,
        );
        break;
      case 'agent:tool_call':
        console.log(
          `[${timestamp()}] TOOL  [${shortId}] ${String(data.agentId)}.${String(data.tool)}(${truncate(JSON.stringify(data.args ?? {}), 120)})`,
        );
        break;
      case 'agent:ask':
        console.log(
          `[${timestamp()}] ASK   [${shortId}] ${String(data.from)} -> ${String(data.to)}: ${truncate(String(data.task || ''), 120)}`,
        );
        break;
      case 'agent:reply':
        console.log(
          `[${timestamp()}] REPLY [${shortId}] ${String(data.from)} -> ${String(data.to)}: ${truncate(String(data.reply || ''), 120)}`,
        );
        break;
      case 'agent:handoff':
        console.log(
          `[${timestamp()}] HANDOFF [${shortId}] ${String(data.from)} -> ${String(data.to)}`,
        );
        break;
      case 'chat:message':
        console.log(
          `[${timestamp()}] CHAT  [${shortId}] ${String(data.from)} -> ${String(data.to)}: ${truncate(String(data.content || ''), 100)}`,
        );
        break;
      case 'agent:approval_required':
        console.log(
          `[${timestamp()}] HITL  [${shortId}] Waiting approval (${String(data.approvalId).slice(0, 8)}) for ${String(data.agentId)}.${String(data.tool)}`,
        );
        break;
      case 'agent:approval_denied':
        console.warn(
          `[${timestamp()}] HITL  [${shortId}] Denied ${String(data.agentId)}.${String(data.tool)}`,
        );
        break;
      case 'agent:warning':
        console.warn(
          `[${timestamp()}] WARN  [${shortId}] ${String(data.agentId || 'engine')}: ${truncate(String(data.reason || ''), 140)}`,
        );
        break;
      case 'team:complete':
        console.log(
          `[${timestamp()}] RUN   [${shortId}] Completed in ${String(data.totalTurns ?? 0)} turns`,
        );
        break;
      case 'team:error':
        console.error(
          `[${timestamp()}] RUN   [${shortId}] Error: ${truncate(String(data.message || ''), 180)}`,
        );
        break;
      default:
        break;
    }
  },
};
