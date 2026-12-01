import { useEffect, useState, type FormEvent } from 'react';
import { DownloadCloud, Edit3, Plus, RefreshCw, Search, Trash2, Wrench, X } from 'lucide-react';
import type { ProviderModelRecord, ProviderRecord, ProviderType, ToolRecord } from '../types/studio';

interface ProvidersViewProps {
  providers: ProviderRecord[];
  tools: ToolRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const PROVIDER_PRESETS: Array<{
  label: string;
  name: string;
  provider_type: ProviderType;
  base_url: string;
}> = [
  { label: 'LM Studio', name: 'LM Studio (Local)', provider_type: 'lmstudio', base_url: 'http://localhost:1234/v1' },
  { label: 'llama.cpp', name: 'llama.cpp Server', provider_type: 'llamacpp', base_url: 'http://localhost:8080/v1' },
  { label: 'Ollama', name: 'Ollama (Local)', provider_type: 'ollama', base_url: 'http://localhost:11434/v1' },
  { label: 'Fake Simulator', name: 'Fake LLM Simulator', provider_type: 'fake', base_url: 'fake://local' },
  { label: 'OpenAI', name: 'OpenAI', provider_type: 'openai', base_url: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', name: 'OpenRouter', provider_type: 'openrouter', base_url: 'https://openrouter.ai/api/v1' },
];

export function ProvidersView({ providers, tools, onRefresh, onNotify }: ProvidersViewProps) {
  const [search, setSearch] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [provForm, setProvForm] = useState({
    name: '',
    provider_type: 'lmstudio' as ProviderType,
    base_url: 'http://localhost:1234/v1',
    api_key: '',
  });
  const [savingProvider, setSavingProvider] = useState(false);

  // Per-provider models CRUD & discovery
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [modelForm, setModelForm] = useState({
    model_id: '',
    display_name: '',
    context_length: '',
  });
  const [savingModel, setSavingModel] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);

  useEffect(() => {
    if (providers.length > 0 && (!selectedProviderId || !providers.some((p) => p.id === selectedProviderId))) {
      setSelectedProviderId(providers[0].id);
    }
  }, [providers, selectedProviderId]);

  const selectedProvider = providers.find((p) => p.id === selectedProviderId) ?? null;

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

  const resetProviderForm = () => {
    setEditingProviderId(null);
    setProvForm({
      name: '',
      provider_type: 'lmstudio',
      base_url: 'http://localhost:1234/v1',
      api_key: '',
    });
  };

  const startEditProvider = (p: ProviderRecord) => {
    setEditingProviderId(p.id);
    setSelectedProviderId(p.id);
    setProvForm({
      name: p.name,
      provider_type: p.provider_type,
      base_url: p.base_url,
      api_key: '',
    });
  };

  const handleSaveProvider = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProvider(true);
    try {
      const payload: Record<string, string> = {
        name: provForm.name,
        provider_type: provForm.provider_type,
        base_url: provForm.base_url,
      };
      if (!editingProviderId || provForm.api_key.trim() !== '') {
        payload.api_key = provForm.api_key;
      }

      const url = editingProviderId ? `/api/providers/${editingProviderId}` : '/api/providers';
      const method = editingProviderId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      const saved = (await res.json()) as ProviderRecord;
      resetProviderForm();
      await onRefresh();
      setSelectedProviderId(saved.id);
      onNotify(editingProviderId ? 'Provider updated.' : 'Provider created.');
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
    if (editingProviderId === providerId) resetProviderForm();
    await onRefresh();
    onNotify('Provider deleted.');
  };

  const resetModelForm = () => {
    setEditingModelId(null);
    setModelForm({ model_id: '', display_name: '', context_length: '' });
  };

  const startEditModel = (m: ProviderModelRecord) => {
    setEditingModelId(m.id);
    setModelForm({
      model_id: m.model_id,
      display_name: m.display_name,
      context_length: m.context_length ? String(m.context_length) : '',
    });
  };

  const handleSaveModel = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedProvider) return;
    setSavingModel(true);
    try {
      const payload: Record<string, unknown> = {
        model_id: modelForm.model_id.trim(),
        display_name: modelForm.display_name.trim() || modelForm.model_id.trim(),
      };
      if (modelForm.context_length.trim()) {
        payload.context_length = Number(modelForm.context_length.trim());
      }

      const url = editingModelId
        ? `/api/providers/${selectedProvider.id}/models/${editingModelId}`
        : `/api/providers/${selectedProvider.id}/models`;
      const method = editingModelId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      resetModelForm();
      await onRefresh();
      onNotify(editingModelId ? 'Model updated.' : 'Model added to provider.');
    } finally {
      setSavingModel(false);
    }
  };

  const handleDeleteModel = async (modelRowId: string) => {
    if (!selectedProvider) return;
    const res = await fetch(`/api/providers/${selectedProvider.id}/models/${modelRowId}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    if (editingModelId === modelRowId) resetModelForm();
    await onRefresh();
    onNotify('Model removed from provider.');
  };

  const handleFetchDownloadedModels = async () => {
    if (!selectedProvider) return;
    setFetchingModels(true);
    try {
      const res = await fetch(`/api/providers/${selectedProvider.id}/models/fetch`, {
        method: 'POST',
      });
      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }
      const data = await res.json();
      await onRefresh();
      onNotify(`Synced ${data.discovered_count ?? 0} present model(s) from ${selectedProvider.name}.`);
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSyncTools = async () => {
    const res = await fetch('/api/tools/sync', { method: 'POST' });
    if (res.ok) {
      await onRefresh();
      onNotify('Synced custom JS tools from disk.');
    }
  };

  const filteredProviders = providers.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.provider_type.toLowerCase().includes(search.toLowerCase()) ||
      p.base_url.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[420px_1fr]">
        {/* Left: Provider Form + Registered Providers List */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                {editingProviderId ? 'Edit LLM Provider' : 'Add LLM Provider'}
              </h2>
              {editingProviderId && (
                <button
                  type="button"
                  onClick={resetProviderForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Configure local servers (LM Studio, llama.cpp, Ollama) or cloud APIs. Keys are encrypted with AES-256-GCM.
            </p>

            {!editingProviderId && (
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
            )}

            <form onSubmit={handleSaveProvider} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Provider Name</label>
                <input
                  required
                  value={provForm.name}
                  onChange={(e) => setProvForm({ ...provForm, name: e.target.value })}
                  placeholder="e.g., LM Studio (Local)"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Provider Type / Dialect</label>
                <select
                  value={provForm.provider_type}
                  onChange={(e) =>
                    setProvForm({ ...provForm, provider_type: e.target.value as ProviderType })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="lmstudio">LM Studio (Local)</option>
                  <option value="llamacpp">llama.cpp Server</option>
                  <option value="ollama">Ollama (Local)</option>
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
                  placeholder="http://localhost:1234/v1"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  API Key {editingProviderId ? '(leave blank to keep existing)' : '(optional for local servers)'}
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
                {editingProviderId ? 'Update Provider' : 'Save Provider'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-300">
                Registered Providers ({providers.length})
              </h3>
              <div className="relative w-40">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter..."
                  className="w-full rounded-md border border-slate-700 bg-[#0B0F17] py-1 pl-8 pr-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {filteredProviders.map((p) => {
                const active = selectedProviderId === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedProviderId(p.id);
                      resetModelForm();
                    }}
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3 transition-colors ${
                      active
                        ? 'border-indigo-500/60 bg-indigo-500/10'
                        : 'border-slate-800/90 bg-[#0B0F17] hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-100">{p.name}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                        {p.provider_type} · {p.base_url}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                        {p.models?.length ?? 0} model(s)
                        {p.has_api_key ? ` · key ${p.api_key_masked}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`Edit provider ${p.name}`}
                        onClick={() => startEditProvider(p)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete provider ${p.name}`}
                        onClick={() => handleDeleteProvider(p.id)}
                        className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Selected Provider Models CRUD + Fetch Downloaded Models + Active Tools */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            {selectedProvider ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Models for {selectedProvider.name}
                    </h2>
                    <div className="mt-1 font-mono text-xs text-slate-400">
                      {selectedProvider.provider_type} · {selectedProvider.base_url}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={fetchingModels}
                    onClick={handleFetchDownloadedModels}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <DownloadCloud className="h-4 w-4" />
                    {fetchingModels ? 'Fetching...' : 'Fetch Present Models'}
                  </button>
                </div>

                {/* Add / Edit LLM Model form */}
                <form
                  onSubmit={handleSaveModel}
                  className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 sm:grid-cols-[1fr_1fr_110px_auto]"
                >
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Model ID</label>
                    <input
                      required
                      value={modelForm.model_id}
                      onChange={(e) => setModelForm({ ...modelForm, model_id: e.target.value })}
                      placeholder="e.g., qwen2.5-coder-7b-instruct"
                      className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Display Name</label>
                    <input
                      value={modelForm.display_name}
                      onChange={(e) => setModelForm({ ...modelForm, display_name: e.target.value })}
                      placeholder="Optional label"
                      className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Context Len</label>
                    <input
                      type="number"
                      min={1}
                      value={modelForm.context_length}
                      onChange={(e) => setModelForm({ ...modelForm, context_length: e.target.value })}
                      placeholder="32768"
                      className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end gap-1.5">
                    <button
                      type="submit"
                      disabled={savingModel}
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {editingModelId ? 'Save' : 'Add Model'}
                    </button>
                    {editingModelId && (
                      <button
                        type="button"
                        onClick={resetModelForm}
                        className="inline-flex h-[34px] items-center rounded-lg border border-slate-700 px-2.5 text-xs text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                {/* Registered / Downloaded Models Table */}
                <div className="mt-4">
                  {selectedProvider.models.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-800 px-6 py-10 text-center text-xs text-slate-400">
                      <p>
                        No models registered for <strong>{selectedProvider.name}</strong> yet.
                      </p>
                      <p className="mt-1 text-slate-500">
                        Click &ldquo;Fetch Present Models&rdquo; above while LM Studio / Ollama / llama.cpp is running, or add a Model ID manually.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-800 bg-[#0E131D] text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Model ID</th>
                            <th className="px-4 py-2.5 font-medium">Display Name</th>
                            <th className="px-4 py-2.5 font-medium">State</th>
                            <th className="px-4 py-2.5 text-right font-medium">Context</th>
                            <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 bg-[#0B0F17]">
                          {selectedProvider.models.map((m) => (
                            <tr key={m.id} className="hover:bg-[#111827]/70">
                              <td className="px-4 py-2.5 font-mono text-slate-100">{m.model_id}</td>
                              <td className="px-4 py-2.5 text-slate-300">{m.display_name}</td>
                              <td className="px-4 py-2.5 font-mono text-slate-400">{m.state}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-400 tabular-nums">
                                {m.context_length ? m.context_length.toLocaleString() : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Edit model ${m.model_id}`}
                                    onClick={() => startEditModel(m)}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Delete model ${m.model_id}`}
                                    onClick={() => handleDeleteModel(m.id)}
                                    className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">
                Select or create a provider on the left to manage its LLM models.
              </div>
            )}
          </div>

          {/* Local JS Tools Directory Panel */}
          <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-amber-400" />
                <h3 className="font-display text-sm font-semibold text-white">
                  Registered JS Tools ({tools.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={handleSyncTools}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-500/50 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Disk Tools
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {tools.map((t) => (
                <div key={t.id} className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-100">{t.display_name}</span>
                    {t.requires_approval && (
                      <span className="font-mono text-[11px] text-amber-400">Approval gated</span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {t.name} · {t.file_path}
                  </div>
                  <p className="mt-1.5 text-slate-400">{t.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
