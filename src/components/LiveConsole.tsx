import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, GitBranch, Play, Plus, Sparkles, Square, Trash2, Users } from 'lucide-react';
import type { AgentRecord, SessionRecord, TeamRecord, TimelineItem } from '../types/studio';
import { TimelineFeed } from './TimelineFeed';

interface LiveConsoleProps {
  teams: TeamRecord[];
  agents: AgentRecord[];
  sessions: SessionRecord[];
  selectedTeamId: string;
  selectedSessionId: string;
  onSelectTeamId: (id: string) => void;
  onSelectSessionId: (id: string) => void;
  onCreateQuickSession: (teamId: string, title: string) => Promise<void>;
  isRunning: boolean;
  feed: TimelineItem[];
  onClearFeed: () => void;
  onStartRun: (prompt: string) => Promise<void>;
  onCancelRun: () => Promise<void>;
  onNavigateView: (view: 'teams' | 'sessions') => void;
}

const SAMPLE_PROMPTS: Record<string, Array<{ label: string; prompt: string }>> = {
  hierarchical: [
    {
      label: 'Server Cost & Tokyo Weather',
      prompt: 'If we buy 18 servers at $1,250 each and get a $2,400 bulk discount, what is the total cost? Also check the weather in Tokyo.',
    },
    {
      label: 'Quick Arithmetic Breakdown',
      prompt: 'Calculate (48 * 120) + 650 and summarize the budget in a shared note.',
    },
    {
      label: 'Testing Skill & Memory',
      prompt: 'Remember that production releases require 100% passing assertions, and produce a QA checklist using your testing skill.',
    },
  ],
  sequential: [
    {
      label: 'London Field Brief & Math',
      prompt: 'Check current weather in London, compute 24 * 85 for logistics units, and prepare the final briefing.',
    },
    {
      label: 'Berlin Operations Report',
      prompt: 'Gather weather conditions for Berlin and calculate (15 * 400) - 750 for the executive summary.',
    },
  ],
  autonomous: [
    {
      label: 'Host Disk Audit (Triggers HITL)',
      prompt: 'Check disk space using `df -h` and coordinate with peers to verify system health.',
    },
    {
      label: 'Multi-Peer Math & Notes',
      prompt: 'Calculate (125 * 4) + 50, check Tokyo weather, and collaborate to confirm the final summary.',
    },
  ],
};

export function LiveConsole({
  teams,
  agents,
  sessions,
  selectedTeamId,
  selectedSessionId,
  onSelectTeamId,
  onSelectSessionId,
  onCreateQuickSession,
  isRunning,
  feed,
  onClearFeed,
  onStartRun,
  onCancelRun,
  onNavigateView,
}: LiveConsoleProps) {
  const [prompt, setPrompt] = useState('');
  const [newSessionTitle, setNewSessionTitle] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const quickPrompts = selectedTeam ? SAMPLE_PROMPTS[selectedTeam.mode] ?? [] : [];
  const teamSessions = sessions.filter((s) => !selectedTeamId || s.team_id === selectedTeamId);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || !selectedTeamId || isRunning) return;
    await onStartRun(prompt.trim());
  };

  const handleQuickSession = async () => {
    if (!selectedTeamId || !newSessionTitle.trim()) return;
    await onCreateQuickSession(selectedTeamId, newSessionTitle.trim());
    setNewSessionTitle('');
    setCreatingSession(false);
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col bg-[#0B0F17]">
      {/* Compact Execution Controls Toolbar */}
      <div className="border-b border-slate-800/80 bg-[#0E131D] px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="console-team-select" className="text-xs font-medium text-slate-400">
                Team
              </label>
              <select
                id="console-team-select"
                value={selectedTeamId}
                disabled={isRunning}
                onChange={(e) => onSelectTeamId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              >
                {teams.length === 0 && <option value="">No teams</option>}
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.mode})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="console-session-select" className="text-xs font-medium text-slate-400">
                Session
              </label>
              <select
                id="console-session-select"
                value={selectedSessionId}
                disabled={isRunning}
                onChange={(e) => onSelectSessionId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              >
                <option value="">Ad-hoc run (no session)</option>
                {teamSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>

              {creatingSession ? (
                <div className="flex items-center gap-1.5">
                  <input
                    value={newSessionTitle}
                    onChange={(e) => setNewSessionTitle(e.target.value)}
                    placeholder="Session title..."
                    className="w-40 rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleQuickSession}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatingSession(false)}
                    className="text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!selectedTeamId || isRunning}
                  onClick={() => setCreatingSession(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-300 hover:border-indigo-500/50 hover:text-white disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Session
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            {selectedTeam && (
              <span className="hidden items-center gap-1.5 font-mono text-[11px] text-slate-400 md:inline-flex">
                {selectedTeam.mode === 'sequential' ? (
                  <ArrowRight className="h-3.5 w-3.5 text-indigo-400" />
                ) : selectedTeam.mode === 'hierarchical' ? (
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                ) : (
                  <Users className="h-3.5 w-3.5 text-indigo-400" />
                )}
                <span>
                  {selectedTeam.members.length} agents · max {selectedTeam.max_total_turns} turns
                </span>
              </span>
            )}
            {feed.length > 0 && !isRunning && (
              <button
                type="button"
                onClick={onClearFeed}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
            <span className="font-mono text-xs">
              {isRunning ? (
                <span className="font-medium text-indigo-300">Streaming</span>
              ) : (
                <span>Idle</span>
              )}
            </span>
          </div>
        </div>

        {/* Roster Strip & Quick Sample Prompts */}
        {selectedTeam && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
              {selectedTeam.members.map((member, idx) => {
                const fullAgent = agents.find((a) => a.id === member.agent_id);
                return (
                  <span key={member.agent_id} className="font-mono">
                    {selectedTeam.mode === 'sequential' ? `${idx + 1}. ` : ''}
                    <span className="text-slate-200">{member.agent_name || member.agent_id}</span>
                    {member.is_supervisor ? ' (Supervisor)' : ''}
                    <span className="text-slate-600"> · {member.model || fullAgent?.model}</span>
                  </span>
                );
              })}
            </div>

            {quickPrompts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                {quickPrompts.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setPrompt(sample.prompt)}
                    className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1 text-[11px] text-slate-300 transition-colors hover:border-indigo-500/50 hover:text-white disabled:opacity-50"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Live Execution Feed with Side-by-Side Concurrent Agent Boxes */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl">
          {!selectedTeam ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-[#111827]/40 p-10 text-center text-sm text-slate-400">
              <p>No teams configured yet. Assemble a team in the Teams view to begin.</p>
              <button
                type="button"
                onClick={() => onNavigateView('teams')}
                className="mt-3 inline-flex items-center gap-1.5 font-medium text-indigo-400 hover:text-indigo-300"
              >
                <span>Open Teams Builder</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <TimelineFeed items={feed} />
          )}
          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Prompt Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-800/90 bg-[#0E131D] px-6 py-4"
      >
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter a task for the selected agent team..."
            disabled={isRunning || !selectedTeamId}
            className="flex-1 rounded-xl border border-slate-700 bg-[#111827] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
          />
          {isRunning ? (
            <button
              type="button"
              onClick={onCancelRun}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop Run
            </button>
          ) : (
            <button
              type="submit"
              disabled={!selectedTeamId || !prompt.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4 fill-current" />
              Run Team
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
