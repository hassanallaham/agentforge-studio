import { useEffect, useState, type FormEvent } from 'react';
import { DownloadCloud, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import type { AgentRecord, ProviderRecord, ReasoningMode, ToolRecord } from '../types/studio';

interface AgentsViewProps {
  agents: AgentRecord[];
  providers: ProviderRecord[];
  tools: ToolRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AgentsView({
  agents,
  providers,
  tools,
  onRefresh,
  onNotify,
}: AgentsViewProps) {
  const [search, setSearch] = useState('');
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [useCustomModel, setUseCustomModel] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);

  const [agentForm, setAgentForm] = useState({
    name: '',
    description: '',
    provider_id: '',
    model: '',
    reasoning_mode: 'default' as ReasoningMode,
    temperature: 0.7,
    system_prompt_template: 'You are {{AGENT_NAME}}, a focused specialist.',
    tool_ids: [] as string[],
  });

  const selectedProvider = providers.find((p) => p.id === agentForm.provider_id) ?? null;
  const providerModels = selectedProvider?.models ?? [];

  useEffect(() => {
    if (providers.length > 0 && !agentForm.provider_id) {
      const first = providers[0];
      setAgentForm((prev) => ({
        ...prev,
        provider_id: first.id,
        model: prev.model || first.models[0]?.model_id || 'fake-specialist-v1',
      }));
    }
  }, [providers, agentForm.provider_id]);

  const handleProviderSelect = (nextProviderId: string) => {
    const targetProv = providers.find((p) => p.id === nextProviderId);
    const modelsList = targetProv?.models ?? [];
    setAgentForm((prev) => ({
      ...prev,
      provider_id: nextProviderId,
      model: modelsList.length > 0 ? modelsList[0].model_id : prev.model,
    }));
    setUseCustomModel(modelsList.length === 0);
  };

  const handleFetchProviderModelsInline = async () => {
    if (!agentForm.provider_id) return;
    setFetchingModels(true);
    try {
      const res = await fetch(`/api/providers/${agentForm.provider_id}/models/fetch`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(data.error || 'Failed to fetch models from provider.', true);
        return;
      }
      await onRefresh();
      if (Array.isArray(data.models) && data.models.length > 0) {
        setAgentForm((prev) => ({ ...prev, model: data.models[0].model_id }));
        setUseCustomModel(false);
      }
      onNotify(`Loaded ${data.discovered_count ?? 0} present model(s).`);
    } finally {
      setFetchingModels(false);
    }
  };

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

  const resetAgentForm = () => {
    const defaultProv = providers[0];
    const defaultModels = defaultProv?.models ?? [];
    setEditingAgentId(null);
    setUseCustomModel(defaultModels.length === 0);
    setAgentForm({
      name: '',
      description: '',
      provider_id: defaultProv?.id ?? '',
      model: defaultModels[0]?.model_id ?? 'fake-specialist-v1',
      reasoning_mode: 'default',
      temperature: 0.7,
      system_prompt_template: 'You are {{AGENT_NAME}}, a focused specialist.',
      tool_ids: [],
    });
  };

  const startEditAgent = (agent: AgentRecord) => {
    const prov = providers.find((p) => p.id === agent.provider_id);
    const hasRegistered = Boolean(prov?.models.some((m) => m.model_id === agent.model));
    setEditingAgentId(agent.id);
    setUseCustomModel(!hasRegistered && (prov?.models.length ?? 0) === 0);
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

  const filteredAgents = agents.filter(
    (a) =>
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      a.description.toLowerCase().includes(search.toLowerCase()) ||
      a.model.toLowerCase().includes(search.toLowerCase()),
  );

  // Include current agent.model in dropdown options if editing an agent whose model isn't in provider_models yet
  const dropdownModels =
    agentForm.model && !providerModels.some((m) => m.model_id === agentForm.model)
      ? [
          {
            id: '__current__',
            provider_id: agentForm.provider_id,
            model_id: agentForm.model,
            display_name: `${agentForm.model} (current)`,
            state: 'custom',
            context_length: null,
            is_downloaded: false,
          },
          ...providerModels,
        ]
      : providerModels;

  return (
    <div className="mx-auto max-w-[1400px] p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[480px_1fr]">
        {/* Left: Agent Form */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              {editingAgentId ? 'Edit Agent' : 'Create Agent'}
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
            Select a provider to choose from its registered or fetched LM Studio models, assign tools, and define its persona.
          </p>

          <form onSubmit={handleSaveAgent} className="mt-4 space-y-3.5">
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
                Role Description (shared with supervisor & peers)
              </label>
              <input
                required
                value={agentForm.description}
                onChange={(e) => setAgentForm({ ...agentForm, description: e.target.value })}
                placeholder="Inspects system state and verifies arithmetic metrics"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">LLM Provider</label>
                <select
                  required
                  value={agentForm.provider_id}
                  onChange={(e) => handleProviderSelect(e.target.value)}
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
                <label className="mb-1 block text-xs text-slate-400">Reasoning Mode</label>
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

            {/* Dynamic Provider Model Selector + Inline LM Studio Fetch + Custom fallback */}
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs text-slate-400">
                  Model ({providerModels.length} available on provider)
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={fetchingModels || !agentForm.provider_id}
                    onClick={handleFetchProviderModelsInline}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 disabled:opacity-50"
                  >
                    <DownloadCloud className="h-3 w-3" />
                    {fetchingModels ? 'Fetching...' : 'Fetch Models'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseCustomModel((v) => !v)}
                    className="text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    {useCustomModel ? 'Use Dropdown' : 'Enter Custom ID'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-[1fr_92px] gap-3">
                {useCustomModel || dropdownModels.length === 0 ? (
                  <input
                    required
                    value={agentForm.model}
                    onChange={(e) => setAgentForm({ ...agentForm, model: e.target.value })}
                    placeholder="Type model ID (e.g., qwen2.5-coder-7b)"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                ) : (
                  <select
                    required
                    value={agentForm.model}
                    onChange={(e) => setAgentForm({ ...agentForm, model: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {dropdownModels.map((m) => (
                      <option key={m.id} value={m.model_id}>
                        {m.model_id} {m.state && m.state !== 'registered' ? `(${m.state})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  aria-label="Temperature"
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
                <div className="flex items-center gap-2">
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
              <div className="mb-1.5 text-xs text-slate-400">Assign JS Tools</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {tools.map((t) => {
                  const checked = agentForm.tool_ids.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs hover:border-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAgentTool(t.id)}
                        className="mt-0.5 accent-indigo-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-200">{t.display_name}</div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                          {t.name}
                          {t.requires_approval ? ' · HITL' : ''}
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
              <Plus className="h-4 w-4" />
              {editingAgentId ? 'Update Agent' : 'Create Agent'}
            </button>
          </form>
        </div>

        {/* Right: Configured Agents Grid/List */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Configured Agents ({agents.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Each agent can point to its own provider, model, reasoning mode, and tool set.
              </p>
            </div>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search agents or models..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredAgents.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-800 px-6 py-12 text-center text-xs text-slate-400">
              No agents match your filter. Create a new agent on the left.
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
              {filteredAgents.map((a) => (
                <div
                  key={a.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    editingAgentId === a.id
                      ? 'border-indigo-500/60 bg-indigo-500/10'
                      : 'border-slate-800 bg-[#0B0F17]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-display text-sm font-semibold text-white">
                          {a.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">{a.id}</div>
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

                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {a.description}
                    </p>
                  </div>

                  <div className="mt-3 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400">
                    <div className="truncate text-indigo-300">
                      {a.provider_name || a.provider_id} · {a.model}
                    </div>
                    <div className="mt-0.5 text-slate-500 tabular-nums">
                      Reasoning: {a.reasoning_mode} · Temp: {a.temperature} · {a.tool_ids.length} tool(s)
                    </div>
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
