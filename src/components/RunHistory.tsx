import { useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import type {
  RunDetailRecord,
  RunEventRecord,
  RunSummaryRecord,
  TeamRecord,
  TimelineItem,
} from '../types/studio';
import { TimelineFeed } from './TimelineFeed';

interface RunHistoryProps {
  teams: TeamRecord[];
  onNotify: (msg: string, isError?: boolean) => void;
}

export function eventsLogToTimeline(events: RunEventRecord[]): TimelineItem[] {
  const feed: TimelineItem[] = [];

  const appendToken = (agentId: string, field: 'reasoning' | 'content', token: string) => {
    const last = feed[feed.length - 1];
    if (last && last.type === 'agent_turn' && last.agentId === agentId) {
      last[field] = (last[field] || '') + token;
      return;
    }
    feed.push({
      id: `${agentId}_${feed.length}`,
      type: 'agent_turn',
      agentId,
      reasoning: field === 'reasoning' ? token : '',
      content: field === 'content' ? token : '',
    });
  };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const d = ev.data || {};
    switch (ev.event) {
      case 'agent:start':
        feed.push({
          id: `ev_${i}`,
          type: 'agent_turn',
          agentId: String(d.agentId || ''),
          agentName: d.agentName ? String(d.agentName) : undefined,
          reasoning: '',
          content: '',
        });
        break;
      case 'agent:reasoning_token':
        appendToken(String(d.agentId || ''), 'reasoning', String(d.token || ''));
        break;
      case 'agent:token':
        appendToken(String(d.agentId || ''), 'content', String(d.token || ''));
        break;
      case 'agent:tool_call':
        feed.push({
          id: `ev_${i}`,
          type: 'tool_call',
          agentId: String(d.agentId || ''),
          tool: String(d.tool || ''),
          args: (d.args as Record<string, unknown>) || {},
        });
        break;
      case 'agent:ask':
        feed.push({
          id: `ev_${i}`,
          type: 'ask',
          from: String(d.from || ''),
          to: String(d.to || ''),
          task: String(d.task || ''),
        });
        break;
      case 'agent:reply':
        feed.push({
          id: `ev_${i}`,
          type: 'reply',
          from: String(d.from || ''),
          to: String(d.to || ''),
          reply: String(d.reply || ''),
        });
        break;
      case 'agent:handoff':
        feed.push({
          id: `ev_${i}`,
          type: 'handoff',
          from: String(d.from || ''),
          to: String(d.to || ''),
          instructions: String(d.instructions || ''),
          autoForwarded: Boolean(d.autoForwarded),
        });
        break;
      case 'chat:message':
        feed.push({
          id: `ev_${i}`,
          type: 'chat',
          from: String(d.from || ''),
          to: String(d.to || ''),
          content: String(d.content || ''),
        });
        break;
      case 'agent:warning':
        feed.push({
          id: `ev_${i}`,
          type: 'warning',
          agentId: d.agentId ? String(d.agentId) : undefined,
          message: String(d.reason || ''),
        });
        break;
      case 'agent:approval_denied':
        feed.push({
          id: `ev_${i}`,
          type: 'approval_denied',
          agentId: String(d.agentId || ''),
          tool: String(d.tool || ''),
          feedback: d.feedback ? String(d.feedback) : null,
        });
        break;
      case 'team:complete':
        feed.push({
          id: `ev_${i}`,
          type: 'final',
          text: String(d.finalOutput || ''),
          totalTurns: typeof d.totalTurns === 'number' ? d.totalTurns : undefined,
        });
        break;
      case 'team:error':
        feed.push({
          id: `ev_${i}`,
          type: 'error',
          message: String(d.message || 'Unknown error'),
        });
        break;
    }
  }

  return feed;
}

export function RunHistory({ teams, onNotify }: RunHistoryProps) {
  const [runs, setRuns] = useState<RunSummaryRecord[]>([]);
  const [filterTeamId, setFilterTeamId] = useState('');
  const [selectedRun, setSelectedRun] = useState<RunDetailRecord | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadRuns = async () => {
    setLoadingList(true);
    try {
      const qs = filterTeamId ? `?teamId=${encodeURIComponent(filterTeamId)}` : '';
      const res = await fetch(`/api/runs${qs}`);
      if (res.ok) {
        const data = (await res.json()) as RunSummaryRecord[];
        setRuns(data);
        if (data.length > 0 && (!selectedRun || !data.some((r) => r.id === selectedRun.id))) {
          await loadRunDetail(data[0].id);
        } else if (data.length === 0) {
          setSelectedRun(null);
        }
      }
    } finally {
      setLoadingList(false);
    }
  };

  const loadRunDetail = async (runId: string) => {
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/runs/${runId}`);
      if (res.ok) {
        setSelectedRun((await res.json()) as RunDetailRecord);
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    const res = await fetch(`/api/runs/${runId}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify('Failed to delete run record.', true);
      return;
    }
    if (selectedRun?.id === runId) setSelectedRun(null);
    await loadRuns();
    onNotify('Run deleted from history.');
  };

  useEffect(() => {
    loadRuns();
  }, [filterTeamId]);

  const statusColor = (status: RunSummaryRecord['status']) => {
    if (status === 'completed') return 'text-emerald-400';
    if (status === 'running') return 'text-indigo-400';
    if (status === 'cancelled') return 'text-amber-400';
    return 'text-rose-400';
  };

  return (
    <div className="grid h-[calc(100vh-4rem)] grid-cols-1 lg:grid-cols-[380px_1fr]">
      {/* Left List of Runs */}
      <aside className="flex flex-col border-b border-slate-800/90 bg-[#0E131D] p-5 lg:border-b-0 lg:border-r lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-white">Run History</h2>
          <button
            type="button"
            onClick={loadRuns}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div className="mt-3">
          <select
            value={filterTeamId}
            onChange={(e) => setFilterTeamId(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Teams</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.mode})
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 space-y-2">
          {loadingList && runs.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">Loading runs...</div>
          ) : runs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              No recorded team runs yet. Execute a team in the Live Console to populate replay history.
            </div>
          ) : (
            runs.map((run) => {
              const active = selectedRun?.id === run.id;
              return (
                <div
                  key={run.id}
                  onClick={() => loadRunDetail(run.id)}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                    active
                      ? 'border-indigo-500/60 bg-indigo-500/10'
                      : 'border-slate-800/90 bg-[#111827] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-slate-100">
                      {run.team_name}
                    </span>
                    <span className={`text-[11px] font-medium capitalize ${statusColor(run.status)}`}>
                      {run.status}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs text-slate-400">{run.user_prompt}</div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-slate-500 tabular-nums">
                    <span>
                      {run.team_mode} · {run.total_turns_used} turns
                    </span>
                    <button
                      type="button"
                      aria-label="Delete run"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteRun(run.id);
                      }}
                      className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Replay Viewer */}
      <section className="flex min-h-0 flex-col bg-[#0B0F17]">
        {selectedRun ? (
          <>
            <div className="border-b border-slate-800/80 px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    {selectedRun.team_name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                    <span className="capitalize">{selectedRun.team_mode}</span>
                    <span>·</span>
                    <span className={`capitalize ${statusColor(selectedRun.status)}`}>
                      {selectedRun.status}
                    </span>
                    <span>·</span>
                    <span>{selectedRun.total_turns_used} LLM turns</span>
                    <span>·</span>
                    <span>{selectedRun.started_at}</span>
                  </div>
                </div>
                <span className="font-mono text-xs text-slate-500">{selectedRun.id}</span>
              </div>
              <div className="mt-3 rounded-lg border border-slate-800 bg-[#111827] px-3.5 py-2.5 text-sm text-slate-200">
                <span className="mr-2 font-mono text-xs text-slate-400">Prompt:</span>
                {selectedRun.user_prompt}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="mx-auto max-w-4xl">
                {loadingDetail ? (
                  <div className="py-12 text-center text-sm text-slate-500">Loading replay timeline...</div>
                ) : (
                  <TimelineFeed
                    items={eventsLogToTimeline(selectedRun.events_log)}
                    emptyTitle="No recorded events"
                    emptyDescription="This run finished before any replay events were logged."
                  />
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
            Select a historical run on the left to inspect its replay timeline.
          </div>
        )}
      </section>
    </div>
  );
}
