import type { AgentTurnTimelineItem, RunEventRecord, TimelineItem } from '../types/studio';

function findLatestExecutionIndex(feed: TimelineItem[], executionId: string, agentId: string): number {
  for (let i = feed.length - 1; i >= 0; i--) {
    const item = feed[i];
    if (item.type === 'agent_turn') {
      if (executionId && item.executionId === executionId) return i;
      if (!executionId && item.agentId === agentId) return i;
    }
  }
  return -1;
}

function makeUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Pure event-stream reducer used by both Live Console SSE streaming and Run History replay.
 * Guarantees each concurrent agent execution keeps its own dedicated box keyed by executionId,
 * eliminating interleaved token box-switching.
 */
export function reduceTimelineEvent(
  prev: TimelineItem[],
  event: string,
  data: Record<string, any>,
  pendingTasksByChildExec?: Map<string, string>,
): TimelineItem[] {
  const next = [...prev];
  const executionId = data.executionId ? String(data.executionId) : '';
  const parentExecutionId = data.parentExecutionId ? String(data.parentExecutionId) : null;
  const agentId = data.agentId ? String(data.agentId) : '';

  const ensureAgentBoxIndex = (): number => {
    const idx = findLatestExecutionIndex(next, executionId, agentId);
    if (idx !== -1) {
      const target = next[idx] as AgentTurnTimelineItem;
      // If a parent supervisor already delegated children below this card, open a clean continuation card below!
      const hasInterveningChildren =
        target.hasSpawnedChildren &&
        next.slice(idx + 1).some((item) => item.type === 'agent_turn' && item.parentExecutionId === target.executionId);

      if (!hasInterveningChildren) {
        return idx;
      }

      const cont: AgentTurnTimelineItem = {
        id: makeUid('turn'),
        type: 'agent_turn',
        executionId: executionId || agentId,
        parentExecutionId: target.parentExecutionId ?? null,
        depth: target.depth,
        role: target.role,
        agentId: target.agentId,
        agentName: target.agentName,
        reasoning: '',
        content: '',
        toolCalls: [],
        status: 'streaming',
        isContinuation: true,
      };
      next.push(cont);
      return next.length - 1;
    }

    const created: AgentTurnTimelineItem = {
      id: makeUid('turn'),
      type: 'agent_turn',
      executionId: executionId || agentId,
      parentExecutionId,
      depth: typeof data.depth === 'number' ? data.depth : undefined,
      role: data.role ? String(data.role) : undefined,
      agentId,
      agentName: data.agentName ? String(data.agentName) : undefined,
      assignedTask: executionId ? pendingTasksByChildExec?.get(executionId) : undefined,
      reasoning: '',
      content: '',
      toolCalls: [],
      status: 'streaming',
    };
    next.push(created);
    return next.length - 1;
  };

  switch (event) {
    case 'agent:ask': {
      const childId = data.childExecutionId ? String(data.childExecutionId) : '';
      const pId = data.parentExecutionId ? String(data.parentExecutionId) : '';
      if (childId && pendingTasksByChildExec) {
        pendingTasksByChildExec.set(childId, String(data.task || ''));
      }
      if (pId) {
        const parentIdx = findLatestExecutionIndex(next, pId, String(data.from || ''));
        if (parentIdx !== -1) {
          const parentCard = next[parentIdx] as AgentTurnTimelineItem;
          next[parentIdx] = { ...parentCard, hasSpawnedChildren: true };
        }
      }
      // Show standalone ask banner only for legacy logs without childExecutionId linkage
      if (!childId) {
        next.push({
          id: makeUid('ask'),
          type: 'ask',
          from: String(data.from || ''),
          to: String(data.to || ''),
          task: String(data.task || ''),
          parentExecutionId,
          childExecutionId: null,
        });
      }
      return next;
    }

    case 'agent:start': {
      const assignedTask = executionId ? pendingTasksByChildExec?.get(executionId) : undefined;
      if (parentExecutionId) {
        const parentIdx = findLatestExecutionIndex(next, parentExecutionId, '');
        if (parentIdx !== -1) {
          const parentCard = next[parentIdx] as AgentTurnTimelineItem;
          next[parentIdx] = { ...parentCard, hasSpawnedChildren: true };
        }
      }
      next.push({
        id: makeUid('turn'),
        type: 'agent_turn',
        executionId: executionId || agentId,
        parentExecutionId,
        depth: typeof data.depth === 'number' ? data.depth : 0,
        role: data.role ? String(data.role) : undefined,
        agentId,
        agentName: data.agentName ? String(data.agentName) : undefined,
        assignedTask,
        reasoning: '',
        content: '',
        toolCalls: [],
        status: 'streaming',
      });
      return next;
    }

    case 'agent:reasoning_token': {
      const idx = ensureAgentBoxIndex();
      const current = next[idx] as AgentTurnTimelineItem;
      next[idx] = {
        ...current,
        reasoning: current.reasoning + String(data.token || ''),
      };
      return next;
    }

    case 'agent:token': {
      const idx = ensureAgentBoxIndex();
      const current = next[idx] as AgentTurnTimelineItem;
      next[idx] = {
        ...current,
        content: current.content + String(data.token || ''),
      };
      return next;
    }

    case 'agent:tool_call': {
      if (executionId) {
        const idx = ensureAgentBoxIndex();
        const current = next[idx] as AgentTurnTimelineItem;
        next[idx] = {
          ...current,
          toolCalls: [
            ...current.toolCalls,
            {
              id: makeUid('tc'),
              tool: String(data.tool || ''),
              args: (data.args as Record<string, unknown>) || {},
            },
          ],
        };
        return next;
      }
      next.push({
        id: makeUid('tc'),
        type: 'tool_call',
        agentId,
        tool: String(data.tool || ''),
        args: (data.args as Record<string, unknown>) || {},
      });
      return next;
    }

    case 'agent:complete': {
      const idx = findLatestExecutionIndex(next, executionId, agentId);
      if (idx !== -1) {
        const current = next[idx] as AgentTurnTimelineItem;
        next[idx] = {
          ...current,
          status: 'completed',
          durationMs: typeof data.durationMs === 'number' ? data.durationMs : current.durationMs,
        };
      }
      return next;
    }

    case 'agent:reply': {
      // Only show separate reply card for legacy traces without childExecutionId (since parallel boxes already show each worker's reply!)
      if (!data.childExecutionId) {
        next.push({
          id: makeUid('reply'),
          type: 'reply',
          from: String(data.from || ''),
          to: String(data.to || ''),
          reply: String(data.reply || ''),
        });
      }
      return next;
    }

    case 'agent:handoff':
      next.push({
        id: makeUid('handoff'),
        type: 'handoff',
        from: String(data.from || ''),
        to: String(data.to || ''),
        instructions: String(data.instructions || ''),
        autoForwarded: Boolean(data.autoForwarded),
      });
      return next;

    case 'chat:message':
      next.push({
        id: makeUid('chat'),
        type: 'chat',
        from: String(data.from || ''),
        to: String(data.to || ''),
        content: String(data.content || ''),
      });
      return next;

    case 'agent:warning':
      next.push({
        id: makeUid('warn'),
        type: 'warning',
        agentId: agentId || undefined,
        message: String(data.reason || ''),
      });
      return next;

    case 'agent:approval_denied':
      next.push({
        id: makeUid('denied'),
        type: 'approval_denied',
        agentId,
        tool: String(data.tool || ''),
        feedback: data.feedback ? String(data.feedback) : null,
      });
      return next;

    case 'team:complete':
      next.push({
        id: makeUid('final'),
        type: 'final',
        text: String(data.finalOutput || ''),
        totalTurns: typeof data.totalTurns === 'number' ? data.totalTurns : undefined,
      });
      return next;

    case 'team:error':
      next.push({
        id: makeUid('err'),
        type: 'error',
        message: String(data.message || 'Unknown error'),
      });
      return next;

    default:
      return next;
  }
}

export function eventsLogToTimeline(events: RunEventRecord[]): TimelineItem[] {
  let feed: TimelineItem[] = [];
  const taskMap = new Map<string, string>();
  for (const ev of events) {
    feed = reduceTimelineEvent(feed, ev.event, ev.data || {}, taskMap);
  }
  return feed;
}
