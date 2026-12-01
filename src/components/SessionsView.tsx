import { useEffect, useState, type FormEvent } from 'react';
import { Edit3, Play, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  RunDetailRecord,
  SessionRecord,
  SessionStatus,
  TeamRecord,
} from '../types/studio';
import { eventsLogToTimeline } from '../utils/timelineReducer';
import { TimelineFeed } from './TimelineFeed';

interface SessionsViewProps {
  sessions: SessionRecord[];
  teams: TeamRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onOpenSessionInConsole: (session: SessionRecord) => void;
}

export function SessionsView({
  sessions,
  teams,
  onRefresh,
  onNotify,
  onOpenSessionInConsole,
}: SessionsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SessionStatus>('all');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [sessionDetail, setSessionDetail] = useState<SessionRecord | null>(null);
  const [selectedRunDetail, setSelectedRunDetail] = useState<RunDetailRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    team_id: '',
    description: '',
    status: 'active' as SessionStatus,
  });

  useEffect(() => {
    if (teams.length > 0 && !form.team_id) {
      setForm((prev) => ({ ...prev, team_id: teams[0].id }));
    }
  }, [teams, form.team_id]);

  useEffect(() => {
    if (sessions.length > 0 && (!selectedSessionId || !sessions.some((s) => s.id === selectedSessionId))) {
      setSelectedSessionId(sessions[0].id);
    } else if (sessions.length === 0) {
      setSelectedSessionId('');
      setSessionDetail(null);
      setSelectedRunDetail(null);
    }
  }, [sessions, selectedSessionId]);

  const loadSessionDetail = async (id: string) => {
    if (!id) return;
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/sessions/${id}`);
      if (res.ok) {
        const detail = (await res.json()) as SessionRecord;
        setSessionDetail(detail);
        if (detail.runs && detail.runs.length > 0) {
          const runRes = await fetch(`/api/runs/${detail.runs[0].id}`);
          if (runRes.ok) {
            setSelectedRunDetail((await runRes.json()) as RunDetailRecord);
          }
        } else {
          setSelectedRunDetail(null);
        }
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (selectedSessionId) {
      loadSessionDetail(selectedSessionId);
    }
  }, [selectedSessionId, sessions]);

  const parseErrorMsg = async (res: Response) => {
    try {
      const data = await res.json();
      if (Array.isArray(data.details) && data.details.length > 0) {
        return data.details.map((d: { path: string; message: string }) => `${d.path}: ${d.message}`).join(' · ');
      }
      return data.error || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  };

  const resetForm = () => {
    setEditingSessionId(null);
    setForm({
      title: '',
      team_id: teams[0]?.id ?? '',
      description: '',
      status: 'active',
    });
  };

  const startEdit = (s: SessionRecord) => {
    setEditingSessionId(s.id);
    setForm({
      title: s.title,
      team_id: s.team_id,
      description: s.description || '',
      status: s.status,
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editingSessionId ? `/api/sessions/${editingSessionId}` : '/api/sessions';
      const method = editingSessionId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      const saved = (await res.json()) as SessionRecord;
      resetForm();
      await onRefresh();
      setSelectedSessionId(saved.id);
      onNotify(editingSessionId ? 'Session updated.' : 'Session created.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    if (editingSessionId === id) resetForm();
    if (selectedSessionId === id) setSelectedSessionId('');
    await onRefresh();
    onNotify('Session deleted.');
  };

  const handleSelectRun = async (runId: string) => {
    const res = await fetch(`/api/runs/${runId}`);
    if (res.ok) {
      setSelectedRunDetail((await res.json()) as RunDetailRecord);
    }
  };

  const filteredSessions = sessions.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    const q = search.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      (s.team_name || '').toLowerCase().includes(q) ||
      (s.description || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-[1440px] p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[420px_1fr]">
        {/* Left: Session Form + Session List */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                {editingSessionId ? 'Edit Session' : 'Create Session'}
              </h2>
              {editingSessionId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Group multi-turn runs under named sessions bound to a team for organized tracking and replay.
            </p>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Session Title</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Q4 Infrastructure Cost Review"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_120px]">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Team</label>
                  <select
                    required
                    value={form.team_id}
                    onChange={(e) => setForm({ ...form, team_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.mode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as SessionStatus })}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Description</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional goal or notes"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving || teams.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {editingSessionId ? 'Update Session' : 'Create Session'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-300">
                Sessions ({sessions.length})
              </h3>
              <div className="flex items-center gap-1 rounded-lg bg-[#0B0F17] p-1">
                {(['all', 'active', 'archived'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-md px-2 py-1 text-[11px] capitalize transition-colors ${
                      statusFilter === st
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sessions..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="mt-3 space-y-2">
              {filteredSessions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-xs text-slate-400">
                  No sessions found. Create one above to track orchestration runs.
                </div>
              ) : (
                filteredSessions.map((s) => {
                  const active = selectedSessionId === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                        active
                          ? 'border-indigo-500/60 bg-indigo-500/10'
                          : 'border-slate-800/90 bg-[#0B0F17] hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-100">{s.title}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                            {s.team_name} · {s.status} · {s.run_count ?? 0} run(s)
                          </div>
                        </div>
                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label={`Open session ${s.title} in console`}
                            onClick={() => onOpenSessionInConsole(s)}
                            className="rounded p-1.5 text-indigo-400 hover:bg-indigo-500/10 hover:text-indigo-300"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit session ${s.title}`}
                            onClick={() => startEdit(s)}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete session ${s.title}`}
                            onClick={() => handleDelete(s.id)}
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Session Runs & Trace Inspector */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          {sessionDetail ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    {sessionDetail.title}
                  </h2>
                  <div className="mt-1 font-mono text-xs text-slate-400">
                    {sessionDetail.team_name} ({sessionDetail.team_mode}) · Status: {sessionDetail.status}
                  </div>
                  {sessionDetail.description && (
                    <p className="mt-1.5 text-xs text-slate-300">{sessionDetail.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSessionInConsole(sessionDetail)}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Run in Console
                </button>
              </div>

              {loadingDetail ? (
                <div className="py-12 text-center text-sm text-slate-500">Loading session runs...</div>
              ) : !sessionDetail.runs || sessionDetail.runs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 px-6 py-12 text-center text-xs text-slate-400">
                  <p>No runs recorded in this session yet.</p>
                  <button
                    type="button"
                    onClick={() => onOpenSessionInConsole(sessionDetail)}
                    className="mt-3 inline-flex items-center gap-1.5 font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Execute First Prompt in Live Console
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {sessionDetail.runs.map((r, i) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleSelectRun(r.id)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          selectedRunDetail?.id === r.id
                            ? 'border-indigo-500/60 bg-indigo-500/10 text-white'
                            : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="font-mono text-[11px] text-indigo-300 tabular-nums">
                          Run #{sessionDetail.runs!.length - i} · {r.status} · {r.total_turns_used} turns
                        </div>
                        <div className="mt-0.5 max-w-xs truncate text-slate-200">{r.user_prompt}</div>
                      </button>
                    ))}
                  </div>

                  {selectedRunDetail && (
                    <div className="border-t border-slate-800 pt-4">
                      <div className="mb-3 rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-200">
                        <span className="mr-2 font-mono text-slate-400">Prompt:</span>
                        {selectedRunDetail.user_prompt}
                      </div>
                      <TimelineFeed items={eventsLogToTimeline(selectedRunDetail.events_log)} />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-[360px] items-center justify-center text-sm text-slate-500">
              Select or create a session on the left to inspect its run trace.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
