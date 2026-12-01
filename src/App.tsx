import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Cpu,
  History,
  Layers,
  Menu,
  Play,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { AgentsView } from './components/AgentsView';
import { ApprovalModal } from './components/ApprovalModal';
import { LiveConsole } from './components/LiveConsole';
import { ProvidersView } from './components/ProvidersView';
import { RunHistory } from './components/RunHistory';
import { SessionsView } from './components/SessionsView';
import { SkillsView } from './components/SkillsView';
import { TeamsView } from './components/TeamsView';
import type {
  AgentRecord,
  PendingApproval,
  ProviderRecord,
  SessionRecord,
  SkillRecord,
  TeamRecord,
  TimelineItem,
  ToolRecord,
} from './types/studio';
import { reduceTimelineEvent } from './utils/timelineReducer';

type NavView = 'console' | 'sessions' | 'teams' | 'agents' | 'skills' | 'providers' | 'history';

const NAV_ITEMS: Array<{ key: NavView; label: string; icon: typeof Terminal }> = [
  { key: 'console', label: 'Live Console', icon: Terminal },
  { key: 'sessions', label: 'Sessions', icon: Layers },
  { key: 'teams', label: 'Teams', icon: Users },
  { key: 'agents', label: 'Agents', icon: Bot },
  { key: 'skills', label: 'Custom Skills', icon: BookOpen },
  { key: 'providers', label: 'Providers', icon: Cpu },
  { key: 'history', label: 'Run History', icon: History },
];

const VIEW_TITLES: Record<NavView, string> = {
  console: 'Live Console',
  sessions: 'Orchestration Sessions',
  teams: 'Multi-Agent Teams',
  agents: 'Agent Definitions & Memories',
  skills: 'Custom Agent Skills',
  providers: 'LLM Providers & Models',
  history: 'Run History & Replay',
};

export default function App() {
  const [activeView, setActiveView] = useState<NavView>('console');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [tools, setTools] = useState<ToolRecord[]>([]);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [feed, setFeed] = useState<TimelineItem[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);

  const pendingTaskMapRef = useRef<Map<string, string>>(new Map());

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  }, []);

  const refreshCatalog = useCallback(async () => {
    const [pRes, tRes, aRes, skRes, tmRes, sRes] = await Promise.all([
      fetch('/api/providers').then((r) => r.json()),
      fetch('/api/tools').then((r) => r.json()),
      fetch('/api/agents').then((r) => r.json()),
      fetch('/api/skills').then((r) => r.json()),
      fetch('/api/teams').then((r) => r.json()),
      fetch('/api/sessions').then((r) => r.json()),
    ]);
    setProviders(pRes);
    setTools(tRes);
    setAgents(aRes);
    setSkills(skRes);
    setTeams(tmRes);
    setSessions(sRes);

    setSelectedTeamId((prev) => {
      if (prev && tmRes.some((t: TeamRecord) => t.id === prev)) return prev;
      return tmRes[0]?.id ?? '';
    });
  }, []);

  useEffect(() => {
    refreshCatalog().catch(() => notify('Failed to load workspace catalog.', true));
  }, [refreshCatalog, notify]);

  const handleSelectTeam = (teamId: string) => {
    setSelectedTeamId(teamId);
    setSelectedSessionId((curr) => {
      if (!curr) return '';
      const stillMatches = sessions.some((s) => s.id === curr && s.team_id === teamId);
      return stillMatches ? curr : '';
    });
  };

  const handleCreateQuickSession = async (teamId: string, title: string) => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, team_id: teamId }),
    });
    if (!res.ok) {
      notify('Failed to create session.', true);
      return;
    }
    const created = (await res.json()) as SessionRecord;
    await refreshCatalog();
    setSelectedSessionId(created.id);
    notify(`Created session "${created.title}".`);
  };

  const handleSSEEvent = (event: string, data: Record<string, any>) => {
    if (event === 'team:started') {
      setRunId(data.runId);
      return;
    }
    if (event === 'agent:approval_required') {
      setPendingApproval(data as PendingApproval);
      return;
    }

    setFeed((prev) =>
      reduceTimelineEvent(prev, event, data, pendingTaskMapRef.current),
    );
  };

  const startRun = async (prompt: string) => {
    if (!selectedTeamId || isRunning) return;
    setIsRunning(true);
    setFeed([]);
    setRunId(null);
    pendingTaskMapRef.current = new Map();

    try {
      const res = await fetch(`/api/teams/${selectedTeamId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          ...(selectedSessionId ? { session_id: selectedSessionId } : {}),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({ error: 'Failed to start run' }));
        handleSSEEvent('team:error', { message: errData.error || 'Failed to start run' });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const evMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (evMatch && dataMatch) {
            handleSSEEvent(evMatch[1].trim(), JSON.parse(dataMatch[1]));
          }
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      handleSSEEvent('team:error', { message });
    } finally {
      setIsRunning(false);
      setPendingApproval(null);
      refreshCatalog().catch(() => undefined);
    }
  };

  const submitApproval = async (approved: boolean, feedback: string) => {
    if (!pendingApproval) return;
    const { runId: activeRunId, approvalId } = pendingApproval;
    setPendingApproval(null);

    const res = await fetch(`/api/runs/${activeRunId}/approvals/${approvalId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved, feedback }),
    });
    if (!res.ok) {
      notify('Failed to submit approval decision.', true);
    }
  };

  const cancelRun = async () => {
    if (!runId) return;
    await fetch(`/api/runs/${runId}/cancel`, { method: 'POST' });
    setIsRunning(false);
    setPendingApproval(null);
  };

  const getCountForView = (key: NavView): number | null => {
    if (key === 'sessions') return sessions.length;
    if (key === 'teams') return teams.length;
    if (key === 'agents') return agents.length;
    if (key === 'skills') return skills.length;
    if (key === 'providers') return providers.length;
    return null;
  };

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#0E131D] p-4">
      <div>
        <div className="mb-6 px-2 pt-1">
          <div className="font-display text-lg font-bold tracking-tight text-white">
            AgentForge Studio
          </div>
        </div>

        <nav className="space-y-1" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.key;
            const count = getCountForView(item.key);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveView(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-indigo-600/15 text-indigo-300'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {count !== null && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums">{count}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800/90 pt-4 text-xs text-slate-500">
        <div className="px-2 font-mono tabular-nums">
          {tools.length} tools · {providers.length} providers
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[250px] shrink-0 border-r border-slate-800/90 lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-[260px] border-r border-slate-800 bg-[#0E131D]">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Right Main Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0E131D] px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500">Workspace</span>
              <span className="text-slate-600">/</span>
              <h1 className="truncate font-display font-semibold text-white">
                {VIEW_TITLES[activeView]}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            {isRunning ? (
              <button
                type="button"
                onClick={cancelRun}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0"
              >
                Stop Run
              </button>
            ) : activeView !== 'console' ? (
              <button
                type="button"
                onClick={() => setActiveView('console')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Live Console
              </button>
            ) : null}
          </div>
        </header>

        {toast && (
          <div
            role="status"
            className={`fixed right-5 top-16 z-40 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl ${
              toast.isError
                ? 'border-rose-500/40 bg-[#1A1118] text-rose-200'
                : 'border-emerald-500/40 bg-[#0F1B17] text-emerald-200'
            }`}
          >
            {toast.text}
          </div>
        )}

        <main className="min-w-0 flex-1">
          {activeView === 'console' && (
            <LiveConsole
              teams={teams}
              agents={agents}
              sessions={sessions}
              selectedTeamId={selectedTeamId}
              selectedSessionId={selectedSessionId}
              onSelectTeamId={handleSelectTeam}
              onSelectSessionId={setSelectedSessionId}
              onCreateQuickSession={handleCreateQuickSession}
              isRunning={isRunning}
              feed={feed}
              onClearFeed={() => setFeed([])}
              onStartRun={startRun}
              onCancelRun={cancelRun}
              onNavigateView={(v) => setActiveView(v)}
            />
          )}

          {activeView === 'sessions' && (
            <SessionsView
              sessions={sessions}
              teams={teams}
              onRefresh={refreshCatalog}
              onNotify={notify}
              onOpenSessionInConsole={(sess) => {
                setSelectedTeamId(sess.team_id);
                setSelectedSessionId(sess.id);
                setActiveView('console');
              }}
            />
          )}

          {activeView === 'teams' && (
            <TeamsView
              teams={teams}
              agents={agents}
              onRefresh={refreshCatalog}
              onNotify={notify}
              onRunTeamInConsole={(teamId) => {
                handleSelectTeam(teamId);
                setActiveView('console');
              }}
            />
          )}

          {activeView === 'agents' && (
            <AgentsView
              agents={agents}
              providers={providers}
              tools={tools}
              skills={skills}
              onRefresh={refreshCatalog}
              onNotify={notify}
            />
          )}

          {activeView === 'skills' && (
            <SkillsView
              skills={skills}
              tools={tools}
              agents={agents}
              onRefresh={refreshCatalog}
              onNotify={notify}
            />
          )}

          {activeView === 'providers' && (
            <ProvidersView
              providers={providers}
              tools={tools}
              onRefresh={refreshCatalog}
              onNotify={notify}
            />
          )}

          {activeView === 'history' && (
            <RunHistory teams={teams} onNotify={notify} />
          )}
        </main>
      </div>

      {pendingApproval && (
        <ApprovalModal approval={pendingApproval} onDecision={submitApproval} />
      )}
    </div>
  );
}
