import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Play, Square, Sparkles, ArrowRight, Users, GitBranch } from 'lucide-react';
import type { AgentRecord, TeamRecord, TimelineItem } from '../types/studio';
import { TimelineFeed } from './TimelineFeed';

interface LiveConsoleProps {
  teams: TeamRecord[];
  agents: AgentRecord[];
  selectedTeamId: string;
  onSelectTeamId: (id: string) => void;
  isRunning: boolean;
  feed: TimelineItem[];
  onStartRun: (prompt: string) => Promise<void>;
  onCancelRun: () => Promise<void>;
  onOpenBuilder: () => void;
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
  selectedTeamId,
  onSelectTeamId,
  isRunning,
  feed,
  onStartRun,
  onCancelRun,
  onOpenBuilder,
}: LiveConsoleProps) {
  const [prompt, setPrompt] = useState('');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const quickPrompts = selectedTeam ? SAMPLE_PROMPTS[selectedTeam.mode] ?? [] : [];

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || !selectedTeamId || isRunning) return;
    await onStartRun(prompt.trim());
  };

  return (
    <div className="grid h-[calc(100vh-4rem)] grid-cols-1 lg:grid-cols-[300px_1fr]">
      {/* Left Sidebar: Team Selection & Topology Blueprint */}
      <aside className="flex flex-col border-b border-slate-800/90 bg-[#0E131D] p-5 lg:border-b-0 lg:border-r lg:overflow-y-auto">
        <div className="space-y-5">
          <div>
            <label htmlFor="team-select" className="mb-1.5 block text-xs font-medium text-slate-400">
              Active Team
            </label>
            <select
              id="team-select"
              value={selectedTeamId}
              disabled={isRunning}
              onChange={(e) => onSelectTeamId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
            >
              {teams.length === 0 && <option value="">No teams configured</option>}
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} ({team.mode})
                </option>
              ))}
            </select>
          </div>

          {selectedTeam ? (
            <div className="space-y-4 border-t border-slate-800/80 pt-4">
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-medium text-slate-300">Topology</span>
                  <span className="font-mono capitalize text-indigo-300">{selectedTeam.mode}</span>
                </div>
                {selectedTeam.description && (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {selectedTeam.description}
                  </p>
                )}
                <div className="mt-2 text-xs text-slate-500 tabular-nums">
                  Max {selectedTeam.max_total_turns} turns · Depth {selectedTeam.max_recursion_depth}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-slate-300">
                  Roster ({selectedTeam.members.length})
                </div>
                <div className="space-y-2">
                  {selectedTeam.members.map((member, index) => {
                    const fullAgent = agents.find((a) => a.id === member.agent_id);
                    const toolCount = fullAgent?.tool_ids.length ?? 0;
                    return (
                      <div
                        key={member.agent_id}
                        className="rounded-lg border border-slate-800/90 bg-[#111827] px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-slate-100">
                            {selectedTeam.mode === 'sequential' && (
                              <span className="mr-1.5 font-mono text-indigo-400">
                                {index + 1}.
                              </span>
                            )}
                            {member.agent_name || member.agent_id}
                          </span>
                          {selectedTeam.mode === 'hierarchical' && (
                            <span
                              className={`text-[11px] font-medium whitespace-nowrap ${
                                member.is_supervisor ? 'text-indigo-300' : 'text-slate-500'
                              }`}
                            >
                              {member.is_supervisor ? 'Supervisor' : 'Worker'}
                            </span>
                          )}
                          {selectedTeam.mode === 'autonomous' && (
                            <span className="text-[11px] text-emerald-400/90 whitespace-nowrap">
                              Peer
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                          <span className="truncate">{member.model || fullAgent?.model || 'model'}</span>
                          <span>·</span>
                          <span className="whitespace-nowrap">
                            {toolCount} {toolCount === 1 ? 'tool' : 'tools'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {quickPrompts.length > 0 && (
                <div className="border-t border-slate-800/80 pt-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Sample Prompts</span>
                  </div>
                  <div className="space-y-2">
                    {quickPrompts.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        disabled={isRunning}
                        onClick={() => setPrompt(sample.prompt)}
                        className="w-full rounded-lg border border-slate-800 bg-[#111827] px-3 py-2 text-left transition-colors hover:border-indigo-500/40 hover:bg-[#151D2B] disabled:opacity-50"
                      >
                        <div className="text-xs font-medium text-slate-200">{sample.label}</div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                          {sample.prompt}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 text-xs text-slate-400">
              <p>No teams found yet. Build a provider, agents, and a team to start executing.</p>
              <button
                type="button"
                onClick={onOpenBuilder}
                className="mt-3 inline-flex items-center gap-1.5 font-medium text-indigo-400 hover:text-indigo-300"
              >
                <span>Open Studio Builder</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Live Execution Canvas */}
      <section className="flex min-h-0 flex-col bg-[#0B0F17]">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-6 py-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-400">
            {selectedTeam?.mode === 'sequential' ? (
              <ArrowRight className="h-3.5 w-3.5 text-indigo-400" />
            ) : selectedTeam?.mode === 'hierarchical' ? (
              <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
            ) : (
              <Users className="h-3.5 w-3.5 text-indigo-400" />
            )}
            <span className="font-medium text-slate-200">
              {selectedTeam ? selectedTeam.name : 'No Team Selected'}
            </span>
            {selectedTeam && (
              <>
                <span className="text-slate-600">·</span>
                <span className="capitalize">{selectedTeam.mode} orchestration</span>
              </>
            )}
          </div>
          <div className="text-xs text-slate-400">
            {isRunning ? (
              <span className="font-medium text-indigo-300">Streaming live events</span>
            ) : (
              <span>Idle</span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="mx-auto max-w-4xl">
            <TimelineFeed items={feed} />
            <div ref={feedEndRef} />
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-800/90 bg-[#0E131D] px-6 py-4"
        >
          <div className="mx-auto flex max-w-4xl items-center gap-3">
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
      </section>
    </div>
  );
}
