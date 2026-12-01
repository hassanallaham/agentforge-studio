import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Edit3, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type {
  AgentRecord,
  ProviderRecord,
  ProviderType,
  ReasoningMode,
  TeamMode,
  TeamRecord,
  ToolRecord,
} from '../types/studio';

interface StudioBuilderProps {
  providers: ProviderRecord[];
  tools: ToolRecord[];
  agents: AgentRecord[];
  teams: TeamRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onRunTeamInConsole: (teamId: string) => void;
}

const PROVIDER_PRESETS: Array<{
  label: string;
  name: string;
  provider_type: ProviderType;
  base_url: string;
}> = [
  { label: 'Fake Simulator', name: 'Fake LLM Simulator', provider_type: 'fake', base_url: 'fake://local' },
  { label: 'OpenAI', name: 'OpenAI', provider_type: 'openai', base_url: 'https://api.openai.com/v1' },
  { label: 'Ollama', name: 'Local Ollama', provider_type: 'qwen_vllm', base_url: 'http://localhost:11434/v1' },
  { label: 'OpenRouter', name: 'OpenRouter', provider_type: 'openrouter', base_url: 'https://openrouter.ai/api/v1' },
];

export function StudioBuilder({
  providers,
  tools,
  agents,
  teams,
  onRefresh,
  onNotify,
  onRunTeamInConsole,
}: StudioBuilderProps) {
  // Provider form
  const [provForm, setProvForm] = useState({
    name: '',
    provider_type: 'fake' as ProviderType,
    base_url: 'fake://local',
    api_key: '',
  });
  const [savingProvider, setSavingProvider] = useState(false);

  // Agent form (create or edit)
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [agentForm, setAgentForm] = useState({
    name: '',
    description: '',
    provider_id: '',
    model: 'fake-specialist-v1',
    reasoning_mode: 'default' as ReasoningMode,
    temperature: 0.7,
    system_prompt_template: 'You are {{AGENT_NAME}}, a focused specialist.',
    tool_ids: [] as string[],
  });
  const [savingAgent, setSavingAgent] = useState(false);

  // Team form (create or edit)
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamForm, setTeamForm] = useState({
    name: '',
    description: '',
    mode: 'sequential' as TeamMode,
    max_total_turns: 20,
    max_recursion_depth: 4,
    members: [] as string[],
    supervisorId: '',
  });
  const [savingTeam, setSavingTeam] = useState(false);

  useEffect(() => {
    if (providers.length > 0 && !agentForm.provider_id) {
      setAgentForm((prev) => ({ ...prev, provider_id: providers[0].id }));
    }
  }, [providers, agentForm.provider_id]);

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

  // --- PROVIDER HANDLERS ---
  const handleSaveProvider = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProvider(true);
    try {
      const res = await fetch('/api/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(provForm),
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      setProvForm({ name: '', provider_type: 'fake', base_url: 'fake://local', api_key: '' });
      await onRefresh();
      onNotify('Provider saved with encrypted key storage.');
    } finally {
      setSavingProvider(false);
    }
  };

  const handleDeleteProvider = async (providerId: string) => {
    const res = await fetch(`/api/providers/${providerId}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    await onRefresh();
    onNotify('Provider removed.');
  };

  // --- AGENT HANDLERS ---
  const resetAgentForm = () => {
    setEditingAgentId(null);
    setAgentForm({
      name: '',
      description: '',
      provider_id: providers[0]?.id ?? '',
      model: 'fake-specialist-v1',
      reasoning_mode: 'default',
      temperature: 0.7,
      system_prompt_template: 'You are {{AGENT_NAME}}, a focused specialist.',
      tool_ids: [],
    });
  };

  const startEditAgent = (agent: AgentRecord) => {
    setEditingAgentId(agent.id);
    setAgentForm({
      name: agent.name,
      description: agent.description,
      provider_id: agent.provider_id,
      model: agent.model,
      reasoning_mode: agent.reasoning_mode,
      temperature: agent.temperature ?? 0.7,
      system_prompt_template: agent.system_prompt_template,
      tool_ids: [...agent.tool_ids],
    });
  };

  const toggleAgentTool = (toolId: string) => {
    setAgentForm((prev) => ({
      ...prev,
      tool_ids: prev.tool_ids.includes(toolId)
        ? prev.tool_ids.filter((id) => id !== toolId)
        : [...prev.tool_ids, toolId],
    }));
  };

  const insertPlaceholder = (token: string) => {
    setAgentForm((prev) => ({
      ...prev,
      system_prompt_template: prev.system_prompt_template.trimEnd() + `\n${token}`,
    }));
  };

  const handleSaveAgent = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
      const url = editingAgentId ? `/api/agents/${editingAgentId}` : '/api/agents';
      const method = editingAgentId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(agentForm),
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      resetAgentForm();
      await onRefresh();
      onNotify(editingAgentId ? 'Agent updated.' : 'Agent created.');
    } finally {
      setSavingAgent(false);
    }
  };

  const handleDeleteAgent = async (agentId: string) => {
    const res = await fetch(`/api/agents/${agentId}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    if (editingAgentId === agentId) resetAgentForm();
    await onRefresh();
    onNotify('Agent deleted.');
  };

  // --- TEAM HANDLERS ---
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

  const handleSyncTools = async () => {
    const res = await fetch('/api/tools/sync', { method: 'POST' });
    if (res.ok) {
      await onRefresh();
      onNotify('Synced custom JS tools from disk.');
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ================= COLUMN 1: PROVIDERS ================= */}
        <section className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <h2 className="font-display text-base font-semibold text-white">01. LLM Providers</h2>
            <p className="mt-1 text-xs text-slate-400">
              Mix fake simulators with OpenAI-compatible endpoints per agent. Keys are encrypted at rest.
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setProvForm((f) => ({
                      ...f,
                      name: preset.name,
                      provider_type: preset.provider_type,
                      base_url: preset.base_url,
                    }))
                  }
                  className="rounded-md border border-slate-700 bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-indigo-500/50 hover:text-white whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveProvider} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Provider Name</label>
                <input
                  required
                  value={provForm.name}
                  onChange={(e) => setProvForm({ ...provForm, name: e.target.value })}
                  placeholder="e.g., Fake Simulator or OpenAI"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Reasoning Dialect</label>
                <select
                  value={provForm.provider_type}
                  onChange={(e) =>
                    setProvForm({ ...provForm, provider_type: e.target.value as ProviderType })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="fake">Fake LLM Simulator (Dev/Test)</option>
                  <option value="openai">OpenAI / Standard</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="qwen_vllm">Qwen / vLLM</option>
                  <option value="custom">Custom OpenAI-Compatible</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Base URL</label>
                <input
                  required
                  value={provForm.base_url}
                  onChange={(e) => setProvForm({ ...provForm, base_url: e.target.value })}
                  placeholder="fake://local or https://api.openai.com/v1"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  API Key {provForm.provider_type === 'fake' && '(not required for simulator)'}
                </label>
                <input
                  type="password"
                  value={provForm.api_key}
                  onChange={(e) => setProvForm({ ...provForm, api_key: e.target.value })}
                  placeholder="sk-..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingProvider}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Save Provider
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300">
                Registered Providers ({providers.length})
              </h3>
              <button
                type="button"
                onClick={handleSyncTools}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
              >
                <RefreshCw className="h-3 w-3" />
                Sync JS Tools ({tools.length})
              </button>
            </div>
            <div className="mt-3 divide-y divide-slate-800/80">
              {providers.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-200">{p.name}</div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {p.provider_type} · {p.base_url}
                      {p.has_api_key ? ` · key ${p.api_key_masked}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete provider ${p.name}`}
                    onClick={() => handleDeleteProvider(p.id)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ================= COLUMN 2: AGENTS ================= */}
        <section className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                {editingAgentId ? 'Edit Agent' : '02. Create Agent'}
              </h2>
              {editingAgentId && (
                <button
                  type="button"
                  onClick={resetAgentForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel edit
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Assign tools, reasoning level, and persona prompt templates.
            </p>

            <form onSubmit={handleSaveAgent} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Agent Name</label>
                <input
                  required
                  value={agentForm.name}
                  onChange={(e) => setAgentForm({ ...agentForm, name: e.target.value })}
                  placeholder="e.g., Security Auditor"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Role Description (shared with peers & supervisor)
                </label>
                <input
                  required
                  value={agentForm.description}
                  onChange={(e) => setAgentForm({ ...agentForm, description: e.target.value })}
                  placeholder="Inspects system state and verifies arithmetic metrics"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Provider</label>
                  <select
                    required
                    value={agentForm.provider_id}
                    onChange={(e) => setAgentForm({ ...agentForm, provider_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Reasoning</label>
                  <select
                    value={agentForm.reasoning_mode}
                    onChange={(e) =>
                      setAgentForm({ ...agentForm, reasoning_mode: e.target.value as ReasoningMode })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="default">Default</option>
                    <option value="off">Off (Answer First)</option>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-[1fr_100px] gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Model ID</label>
                  <input
                    required
                    value={agentForm.model}
                    onChange={(e) => setAgentForm({ ...agentForm, model: e.target.value })}
                    placeholder="gpt-4o-mini"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Temp</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="2"
                    value={agentForm.temperature}
                    onChange={(e) =>
                      setAgentForm({ ...agentForm, temperature: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs text-slate-400">System Prompt Template</label>
                  <div className="flex items-center gap-1.5">
                    {['{{TEAM_PROTOCOL}}', '{{AGENT_NAME}}'].map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => insertPlaceholder(tok)}
                        className="font-mono text-[10px] text-indigo-400 hover:text-indigo-300"
                      >
                        +{tok}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  value={agentForm.system_prompt_template}
                  onChange={(e) =>
                    setAgentForm({ ...agentForm, system_prompt_template: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 text-xs text-slate-400">Assign Custom JS Tools</div>
                <div className="space-y-1.5">
                  {tools.map((t) => {
                    const checked = agentForm.tool_ids.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs hover:border-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAgentTool(t.id)}
                          className="mt-0.5 accent-indigo-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-200">{t.display_name}</span>
                            {t.requires_approval && (
                              <span className="text-[11px] font-medium text-amber-400 whitespace-nowrap">
                                Requires approval
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {t.name} · {t.file_path}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingAgent || providers.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                {editingAgentId ? 'Update Agent' : 'Create Agent'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <h3 className="text-xs font-semibold text-slate-300">
              Configured Agents ({agents.length})
            </h3>
            <div className="mt-3 divide-y divide-slate-800/80">
              {agents.map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-200">{a.name}</div>
                    <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">{a.description}</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      {a.model} · {a.tool_ids.length} tools · reasoning: {a.reasoning_mode}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Edit agent ${a.name}`}
                      onClick={() => startEditAgent(a)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete agent ${a.name}`}
                      onClick={() => handleDeleteAgent(a.id)}
                      className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ================= COLUMN 3: TEAMS ================= */}
        <section className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                {editingTeamId ? 'Edit Team' : '03. Assemble Team'}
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
              Choose Sequential handoffs, Hierarchical supervisor delegation, or Autonomous peer chat.
            </p>

            <form onSubmit={handleSaveTeam} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Team Name</label>
                <input
                  required
                  value={teamForm.name}
                  onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                  placeholder="e.g., DevOps Squad"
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
                <label className="mb-1 block text-xs text-slate-400">Collaboration Topology</label>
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
                <div className="mb-1.5 text-xs text-slate-400">Select Team Agents</div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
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
                        <span className="ml-auto font-mono text-[11px] text-slate-500">
                          {a.id}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {teamForm.members.length > 0 && (
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                  <div className="mb-2 text-xs font-medium text-slate-300">
                    {teamForm.mode === 'sequential'
                      ? 'Pipeline Order'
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
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                {editingTeamId ? 'Update Team' : 'Save Team'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <h3 className="text-xs font-semibold text-slate-300">
              Assembled Teams ({teams.length})
            </h3>
            <div className="mt-3 divide-y divide-slate-800/80">
              {teams.map((t) => (
                <div key={t.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-200">{t.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {t.mode} · {t.members.length} agents · max {t.max_total_turns} turns
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Run team ${t.name}`}
                      onClick={() => onRunTeamInConsole(t.id)}
                      className="rounded-md p-1.5 text-indigo-400 hover:bg-indigo-500/10 hover:text-indigo-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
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
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
