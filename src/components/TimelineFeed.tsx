import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CornerDownRight,
  Layers,
  MessageSquare,
  ShieldX,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AgentTurnTimelineItem, TimelineItem } from '../types/studio';

interface TimelineFeedProps {
  items: TimelineItem[];
  emptyTitle?: string;
  emptyDescription?: string;
}

function AgentStreamBox({ item }: { item: AgentTurnTimelineItem }) {
  const isCompleted = item.status === 'completed';

  return (
    <div
      className={`flex flex-col rounded-xl border bg-[#111827] p-4 transition-colors ${
        isCompleted ? 'border-slate-800/90' : 'border-indigo-500/45'
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-slate-800/80 pb-2 text-xs">
        <div className="min-w-0 flex items-center gap-2">
          <span className="truncate font-display text-sm font-semibold text-indigo-300">
            {item.agentName || item.agentId}
          </span>
          <span className="font-mono text-[11px] text-slate-500 truncate">{item.agentId}</span>
          {item.isContinuation && (
            <span className="font-mono text-[11px] text-slate-400">· Synthesis</span>
          )}
        </div>
        <div className="shrink-0 font-mono text-[11px] tabular-nums">
          {isCompleted ? (
            <span className="text-emerald-400">
              Completed{typeof item.durationMs === 'number' ? ` · ${item.durationMs}ms` : ''}
            </span>
          ) : (
            <span className="text-indigo-300">Streaming</span>
          )}
        </div>
      </div>

      {item.assignedTask && (
        <div className="mb-3 rounded-lg border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-xs text-slate-300">
          <div className="font-mono text-[11px] text-sky-300">Delegated Subtask</div>
          <div className="mt-0.5 leading-relaxed">{item.assignedTask}</div>
        </div>
      )}

      {item.reasoning && (
        <details
          open={!isCompleted || !item.content}
          className="mb-3 rounded-lg border border-slate-800/80 bg-[#0B0F17] px-3 py-2"
        >
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-400 hover:text-slate-200">
            Thinking Process
          </summary>
          <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-400">
            {item.reasoning}
          </pre>
        </details>
      )}

      {item.toolCalls.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {item.toolCalls.map((tc) => (
            <div
              key={tc.id}
              className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-xs"
            >
              <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 break-all font-mono text-[11px] text-amber-200">
                <span className="font-semibold text-amber-300">{tc.tool}</span>
                <span className="text-slate-400">({JSON.stringify(tc.args)})</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {item.content ? (
        <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
          {item.content}
        </div>
      ) : (
        !item.reasoning &&
        item.toolCalls.length === 0 && (
          <div className="text-xs text-slate-500">
            {isCompleted ? 'No direct text output emitted.' : 'Waiting for model stream...'}
          </div>
        )
      )}
    </div>
  );
}

type RenderSegment =
  | { kind: 'single'; item: TimelineItem }
  | { kind: 'parallel_group'; parentExecutionId: string; items: AgentTurnTimelineItem[] };

function groupParallelStreams(items: TimelineItem[]): RenderSegment[] {
  const segments: RenderSegment[] = [];
  let i = 0;

  while (i < items.length) {
    const current = items[i];
    if (current.type === 'agent_turn' && current.parentExecutionId) {
      const parentId = current.parentExecutionId;
      const group: AgentTurnTimelineItem[] = [current];
      let j = i + 1;
      while (j < items.length) {
        const candidate = items[j];
        if (candidate.type === 'agent_turn' && candidate.parentExecutionId === parentId) {
          group.push(candidate);
          j++;
        } else {
          break;
        }
      }

      if (group.length > 1) {
        segments.push({ kind: 'parallel_group', parentExecutionId: parentId, items: group });
        i = j;
        continue;
      }
    }

    segments.push({ kind: 'single', item: current });
    i++;
  }

  return segments;
}

export function TimelineFeed({
  items,
  emptyTitle = 'Ready to orchestrate',
  emptyDescription = 'Select a team above and submit a task prompt to watch agents collaborate in real time.',
}: TimelineFeedProps) {
  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#111827]/40 px-6 py-12 text-center">
        <h3 className="font-display text-base font-semibold text-slate-200">{emptyTitle}</h3>
        <p className="mt-2 max-w-md text-sm text-slate-400">{emptyDescription}</p>
      </div>
    );
  }

  const segments = groupParallelStreams(items);

  return (
    <div className="space-y-3.5">
      {segments.map((seg) => {
        if (seg.kind === 'parallel_group') {
          const activeCount = seg.items.filter((x) => x.status === 'streaming').length;
          return (
            <div
              key={`parallel_${seg.parentExecutionId}_${seg.items[0].id}`}
              className="rounded-xl border border-slate-800 bg-[#0D131F] p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-4 border-b border-slate-800/80 pb-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-slate-200">
                  <Layers className="h-3.5 w-3.5 text-sky-400" />
                  <span>Parallel Worker Streams</span>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {seg.items.length} concurrent lanes
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {activeCount > 0 ? `${activeCount} streaming` : 'All workers completed'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
                {seg.items.map((workerItem) => (
                  <AgentStreamBox key={workerItem.id} item={workerItem} />
                ))}
              </div>
            </div>
          );
        }

        const item = seg.item;

        if (item.type === 'agent_turn') {
          return <AgentStreamBox key={item.id} item={item} />;
        }

        if (item.type === 'tool_call') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5 text-xs"
            >
              <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 font-mono text-amber-200">
                <span className="text-amber-400">{item.agentId}</span>
                <span className="mx-1.5 text-slate-500">·</span>
                <span>
                  {item.tool}({JSON.stringify(item.args)})
                </span>
              </div>
            </div>
          );
        }

        if (item.type === 'ask') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-sky-500/25 bg-sky-500/5 px-3.5 py-2.5 text-xs"
            >
              <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-sky-300">
                  Ask Subtask: {item.from} → {item.to}
                </div>
                <div className="mt-1 text-slate-300">{item.task}</div>
              </div>
            </div>
          );
        }

        if (item.type === 'reply') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-[#0F1623] px-3.5 py-2.5 text-xs"
            >
              <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-emerald-400">
                  Worker Reply: {item.from} → {item.to}
                </div>
                <div className="mt-1 whitespace-pre-wrap text-slate-300">{item.reply}</div>
              </div>
            </div>
          );
        }

        if (item.type === 'handoff') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2.5 text-xs"
            >
              <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-indigo-300">
                  Handoff: {item.from} → {item.to}
                  {item.autoForwarded ? ' · auto-forwarded' : ''}
                </div>
                {item.instructions && (
                  <div className="mt-1 text-slate-300">{item.instructions}</div>
                )}
              </div>
            </div>
          );
        }

        if (item.type === 'chat') {
          const isPrivate = item.to !== 'all';
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-3 text-sm"
            >
              <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-mono text-xs text-emerald-300">
                  <span>
                    {item.from} → {item.to}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">
                    {isPrivate ? 'Private Direct Message' : 'Team Broadcast'}
                  </span>
                </div>
                <div className="mt-1 whitespace-pre-wrap text-slate-200">{item.content}</div>
              </div>
            </div>
          );
        }

        if (item.type === 'warning') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div>
                {item.agentId && <span className="font-mono text-amber-300">{item.agentId}: </span>}
                {item.message}
              </div>
            </div>
          );
        }

        if (item.type === 'approval_denied') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <ShieldX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <div>
                Denied <code className="font-mono">{item.tool}</code>
                {item.feedback ? ` — Guidance sent: "${item.feedback}"` : ''}
              </div>
            </div>
          );
        }

        if (item.type === 'error') {
          return (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-sm text-rose-200"
            >
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>{item.message}</div>
            </div>
          );
        }

        if (item.type === 'final') {
          return (
            <div
              key={item.id}
              className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4"
            >
              <div className="mb-2 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Final Output</span>
                </div>
                {typeof item.totalTurns === 'number' && item.totalTurns > 0 && (
                  <span className="font-mono text-xs text-emerald-400/80 tabular-nums">
                    {item.totalTurns} LLM turns
                  </span>
                )}
              </div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                {item.text}
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
