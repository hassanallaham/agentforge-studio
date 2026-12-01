import { useCallback, useEffect, useState } from 'react';
import { ApprovalModal } from './components/ApprovalModal';
import { LiveConsole } from './components/LiveConsole';
import { RunHistory } from './components/RunHistory';
import { StudioBuilder } from './components/StudioBuilder';
import type {
  AgentRecord,
  PendingApproval,
  ProviderRecord,
  TeamRecord,
  TimelineItem,
  ToolRecord,
} from './types/studio';

type TabKey = 'console' | 'builder' | 'history';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('console');

  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [tools, setTools] = useState<ToolRecord[]>([]);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);

  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [feed, setFeed] = useState<TimelineItem[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  }, []);

  const refreshCatalog = useCallback(async () => {
    const [pRes, tRes, aRes, tmRes] = await Promise.all([
      fetch('/api/providers').then((r) => r.json()),
      fetch('/api/tools').then((r) => r.json()),
      fetch('/api/agents').then((r) => r.json()),
      fetch('/api/teams').then((r) => r.json()),
    ]);
    setProviders(pRes);
    setTools(tRes);
    setAgents(aRes);
    setTeams(tmRes);
    setSelectedTeamId((prev) => {
      if (prev && tmRes.some((t: TeamRecord) => t.id === prev)) return prev;
      return tmRes[0]?.id ?? '';
    });
  }, []);

  useEffect(() => {
    refreshCatalog().catch(() => notify('Failed to load workspace catalog.', true));
  }, [refreshCatalog, notify]);

  const appendOrUpdateStreamItem = (
    agentId: string,
    field: 'reasoning' | 'content',
    token: string,
  ) => {
    setFeed((prev) => {
      const copy = [...prev];
      const last = copy[copy.length - 1];
      if (last && last.type === 'agent_turn' && last.agentId === agentId) {
        copy[copy.length - 1] = {
          ...last,
          [field]: (last[field] || '') + token,
        };
        return copy;
      }
      return [
        ...copy,
        {
          id: crypto.randomUUID(),
          type: 'agent_turn',
          agentId,
          reasoning: field === 'reasoning' ? token : '',
          content: field === 'content' ? token : '',
        },
      ];
    });
  };

  const handleSSEEvent = (event: string, data: Record<string, any>) => {
    switch (event) {
      case 'team:started':
        setRunId(data.runId);
        break;
      case 'agent:start':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'agent_turn',
            agentId: data.agentId,
            agentName: data.agentName,
            reasoning: '',
            content: '',
          },
        ]);
        break;
      case 'agent:reasoning_token':
        appendOrUpdateStreamItem(data.agentId, 'reasoning', data.token);
        break;
      case 'agent:token':
        appendOrUpdateStreamItem(data.agentId, 'content', data.token);
        break;
      case 'agent:tool_call':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'tool_call',
            agentId: data.agentId,
            tool: data.tool,
            args: data.args || {},
          },
        ]);
        break;
      case 'agent:ask':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'ask',
            from: data.from,
            to: data.to,
            task: data.task,
          },
        ]);
        break;
      case 'agent:reply':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'reply',
            from: data.from,
            to: data.to,
            reply: data.reply,
          },
        ]);
        break;
      case 'agent:handoff':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'handoff',
            from: data.from,
            to: data.to,
            instructions: data.instructions || '',
            autoForwarded: Boolean(data.autoForwarded),
          },
        ]);
        break;
      case 'chat:message':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'chat',
            from: data.from,
            to: data.to,
            content: data.content,
          },
        ]);
        break;
      case 'agent:warning':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'warning',
            agentId: data.agentId,
            message: data.reason,
          },
        ]);
        break;
      case 'agent:approval_required':
        setPendingApproval(data as PendingApproval);
        break;
      case 'agent:approval_denied':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'approval_denied',
            agentId: data.agentId,
            tool: data.tool,
            feedback: data.feedback,
          },
        ]);
        break;
      case 'team:complete':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'final',
            text: data.finalOutput,
            totalTurns: data.totalTurns,
          },
        ]);
        break;
      case 'team:error':
        setFeed((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'error',
            message: data.message,
          },
        ]);
        break;
    }
  };

  const startRun = async (prompt: string) => {
    if (!selectedTeamId || isRunning) return;
    setIsRunning(true);
    setFeed([]);
    setRunId(null);

    try {
      const res = await fetch(`/api/teams/${selectedTeamId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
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

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex h-16 items-center justify-between gap-8 border-b border-slate-800/90 bg-[#0E131D] px-6">
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          AgentForge Studio
        </span>

        <nav className="flex items-center gap-6" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => setActiveTab('console')}
            className={`border-b-2 py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'console'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Live Console
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('builder')}
            className={`border-b-2 py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'builder'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Studio Builder
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`border-b-2 py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Run History
          </button>
        </nav>

        <div className="shrink-0">
          {isRunning ? (
            <button
              type="button"
              onClick={cancelRun}
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0"
            >
              Stop Run
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'builder' ? 'console' : 'builder')}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500 whitespace-nowrap shrink-0"
            >
              {activeTab === 'builder' ? 'Open Console' : 'Build Team'}
            </button>
          )}
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className={`fixed right-5 top-20 z-40 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.isError
              ? 'border-rose-500/40 bg-[#1A1118] text-rose-200'
              : 'border-emerald-500/40 bg-[#0F1B17] text-emerald-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <main>
        {activeTab === 'console' && (
          <LiveConsole
            teams={teams}
            agents={agents}
            selectedTeamId={selectedTeamId}
            onSelectTeamId={setSelectedTeamId}
            isRunning={isRunning}
            feed={feed}
            onStartRun={startRun}
            onCancelRun={cancelRun}
            onOpenBuilder={() => setActiveTab('builder')}
          />
        )}

        {activeTab === 'builder' && (
          <StudioBuilder
            providers={providers}
            tools={tools}
            agents={agents}
            teams={teams}
            onRefresh={refreshCatalog}
            onNotify={notify}
            onRunTeamInConsole={(teamId) => {
              setSelectedTeamId(teamId);
              setActiveTab('console');
            }}
          />
        )}

        {activeTab === 'history' && <RunHistory teams={teams} onNotify={notify} />}
      </main>

      {pendingApproval && (
        <ApprovalModal approval={pendingApproval} onDecision={submitApproval} />
      )}
    </div>
  );
}
