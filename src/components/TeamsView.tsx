import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Edit3, Play, Plus, Search, Trash2, X } from 'lucide-react';
import type { AgentRecord, TeamMode, TeamRecord } from '../types/studio';

interface TeamsViewProps {
  teams: TeamRecord[];
  agents: AgentRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onRunTeamInConsole: (teamId: string) => void;
}

export function TeamsView({
  teams,
  agents,
  onRefresh,
  onNotify,
  onRunTeamInConsole,
}: TeamsViewProps) {
  const [search, setSearch] = useState('');
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);

  const [teamForm, setTeamForm] = useState({
    name: '',
    description: '',
    mode: 'sequential' as TeamMode,
    max_total_turns: 20,
    max_recursion_depth: 4,
    members: [] as string[],
    supervisorId: '',
  });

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

  const resetTeamForm = () => {
    setEditingTeamId(null);
    setTeamForm({
      name: '',
      description: '',
      mode: 'sequential',
      max_total_turns: 20,
      max_recursion_depth: 4,
      members: [],
      supervisorId: '',
    });
  };

  const startEditTeam = (team: TeamRecord) => {
    setEditingTeamId(team.id);
    const orderedIds = team.members.map((m) => m.agent_id);
    const sup = team.members.find((m) => m.is_supervisor)?.agent_id ?? orderedIds[0] ?? '';
    setTeamForm({
      name: team.name,
      description: team.description || '',
      mode: team.mode,
      max_total_turns: team.max_total_turns,
      max_recursion_depth: team.max_recursion_depth,
      members: orderedIds,
      supervisorId: sup,
    });
  };

  const toggleTeamMember = (agentId: string) => {
    setTeamForm((prev) => {
      const exists = prev.members.includes(agentId);
      const nextMembers = exists
        ? prev.members.filter((id) => id !== agentId)
        : [...prev.members, agentId];
      let nextSup = prev.supervisorId;
      if (exists && prev.supervisorId === agentId) {
        nextSup = nextMembers[0] ?? '';
      } else if (!prev.supervisorId && nextMembers.length > 0) {
        nextSup = nextMembers[0];
      }
      return { ...prev, members: nextMembers, supervisorId: nextSup };
    });
  };

  const moveMember = (index: number, dir: -1 | 1) => {
    setTeamForm((prev) => {
      const arr = [...prev.members];
      const target = index + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[index], arr[target]] = [arr[target], arr[index]];
      return { ...prev, members: arr };
    });
  };

  const handleSaveTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (teamForm.members.length === 0) return;

    setSavingTeam(true);
    try {
      const payload = {
        name: teamForm.name,
        description: teamForm.description,
        mode: teamForm.mode,
        max_total_turns: Number(teamForm.max_total_turns),
        max_recursion_depth: Number(teamForm.max_recursion_depth),
        members: teamForm.members.map((agent_id, idx) => ({
          agent_id,
          step_order: idx,
          is_supervisor: teamForm.mode === 'hierarchical' && teamForm.supervisorId === agent_id,
        })),
      };

      const url = editingTeamId ? `/api/teams/${editingTeamId}` : '/api/teams';
      const method = editingTeamId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }

      const saved = (await res.json()) as TeamRecord;
      resetTeamForm();
      await onRefresh();
      onNotify(editingTeamId ? 'Team updated.' : `Team "${saved.name}" created.`);
    } finally {
      setSavingTeam(false);
    }
  };

  const handleDeleteTeam = async (teamId: string) => {
    const res = await fetch(`/api/teams/${teamId}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    if (editingTeamId === teamId) resetTeamForm();
    await onRefresh();
    onNotify('Team deleted.');
  };

  const filteredTeams = teams.filter(
    (t) =>
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.mode.toLowerCase().includes(search.toLowerCase()) ||
      (t.description || '').toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-[1400px] p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[460px_1fr]">
        {/* Left: Team Builder Form */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              {editingTeamId ? 'Edit Team' : 'Assemble Team'}
            </h2>
            {editingTeamId && (
              <button
                type="button"
                onClick={resetTeamForm}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Cancel edit
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Configure Sequential handoffs, Hierarchical supervisor delegation, or Autonomous peer chat.
          </p>

          <form onSubmit={handleSaveTeam} className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Team Name</label>
              <input
                required
                value={teamForm.name}
                onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                placeholder="e.g., Executive Analysis Squad"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Description</label>
              <input
                value={teamForm.description}
                onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
                placeholder="Optional purpose summary"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Orchestration Topology</label>
              <select
                value={teamForm.mode}
                onChange={(e) => setTeamForm({ ...teamForm, mode: e.target.value as TeamMode })}
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="sequential">1. Sequential Pipeline (Handoffs)</option>
                <option value="hierarchical">2. Hierarchical (Supervisor / Workers)</option>
                <option value="autonomous">3. Autonomous (Peer Group Chat)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Max Turns</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={teamForm.max_total_turns}
                  onChange={(e) =>
                    setTeamForm({ ...teamForm, max_total_turns: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Max Depth</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={teamForm.max_recursion_depth}
                  onChange={(e) =>
                    setTeamForm({ ...teamForm, max_recursion_depth: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs text-slate-400">Select Team Members</div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {agents.map((a) => {
                  const selected = teamForm.members.includes(a.id);
                  return (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs hover:border-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleTeamMember(a.id)}
                        className="accent-indigo-500"
                      />
                      <span className="truncate font-medium text-slate-200">{a.name}</span>
                      <span className="ml-auto font-mono text-[11px] text-slate-500">{a.model}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {teamForm.members.length > 0 && (
              <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                <div className="mb-2 text-xs font-medium text-slate-300">
                  {teamForm.mode === 'sequential'
                    ? 'Pipeline Step Order'
                    : teamForm.mode === 'hierarchical'
                      ? 'Designate Supervisor'
                      : 'Selected Autonomous Peers'}
                </div>
                <div className="space-y-1.5">
                  {teamForm.members.map((id, idx) => {
                    const ag = agents.find((a) => a.id === id);
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-md bg-[#111827] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate text-slate-200">
                          <span className="mr-1.5 font-mono text-indigo-400">{idx + 1}.</span>
                          {ag?.name || id}
                        </span>

                        {teamForm.mode === 'sequential' && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Move up"
                              onClick={() => moveMember(idx, -1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move down"
                              onClick={() => moveMember(idx, 1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {teamForm.mode === 'hierarchical' && (
                          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-indigo-300">
                            <input
                              type="radio"
                              name="supervisor_radio"
                              checked={teamForm.supervisorId === id}
                              onChange={() => setTeamForm({ ...teamForm, supervisorId: id })}
                              className="accent-indigo-500"
                            />
                            Supervisor
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={savingTeam || teamForm.members.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {editingTeamId ? 'Update Team' : 'Save Team'}
            </button>
          </form>
        </div>

        {/* Right: Teams Catalog */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Assembled Teams ({teams.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Launch any team directly into Live Console or adjust its members and guardrails.
              </p>
            </div>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search teams..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredTeams.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-800 px-6 py-12 text-center text-xs text-slate-400">
              No teams match your filter. Assemble one using the panel on the left.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {filteredTeams.map((t) => (
                <div
                  key={t.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    editingTeamId === t.id
                      ? 'border-indigo-500/60 bg-indigo-500/10'
                      : 'border-slate-800 bg-[#0B0F17]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <h4 className="truncate font-display text-sm font-semibold text-white">
                          {t.name}
                        </h4>
                        <span className="font-mono text-xs capitalize text-indigo-300">
                          {t.mode}
                        </span>
                      </div>
                      {t.description && (
                        <p className="mt-1 text-xs text-slate-400">{t.description}</p>
                      )}
                      <div className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                        {t.members.length} member(s) · max {t.max_total_turns} turns · depth {t.max_recursion_depth}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRunTeamInConsole(t.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Run
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit team ${t.name}`}
                        onClick={() => startEditTeam(t)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete team ${t.name}`}
                        onClick={() => handleDeleteTeam(t.id)}
                        className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400">
                    {t.members.map((m, i) => (
                      <span key={m.agent_id}>
                        {t.mode === 'sequential' ? `${i + 1}. ` : ''}
                        <span className="text-slate-200">{m.agent_name || m.agent_id}</span>
                        {m.is_supervisor ? ' (Supervisor)' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
