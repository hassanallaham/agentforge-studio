import { useState, type FormEvent } from 'react';
import { BookOpen, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import type { AgentRecord, SkillRecord, ToolRecord } from '../types/studio';

interface SkillsViewProps {
  skills: SkillRecord[];
  tools: ToolRecord[];
  agents: AgentRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SkillsView({
  skills,
  tools,
  agents,
  onRefresh,
  onNotify,
}: SkillsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active'>('all');
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    display_name: '',
    description: '',
    instructions: '',
    recommended_tools: [] as string[],
    trigger_keywords_text: '',
    is_active: true,
  });

  const parseErrorMsg = async (res: Response) => {
    try {
      const data = await res.json();
      if (Array.isArray(data.details) && data.details.length > 0) {
        return data.details
          .map((d: { path: string; message: string }) => `${d.path}: ${d.message}`)
          .join(' · ');
      }
      return data.error || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  };

  const resetForm = () => {
    setEditingSkillId(null);
    setForm({
      name: '',
      display_name: '',
      description: '',
      instructions: '',
      recommended_tools: [],
      trigger_keywords_text: '',
      is_active: true,
    });
  };

  const startEdit = (skill: SkillRecord) => {
    setEditingSkillId(skill.id);
    setForm({
      name: skill.name,
      display_name: skill.display_name,
      description: skill.description,
      instructions: skill.instructions,
      recommended_tools: [...skill.recommended_tools],
      trigger_keywords_text: skill.trigger_keywords.join(', '),
      is_active: skill.is_active,
    });
  };

  const applyTestingTemplate = () => {
    setEditingSkillId(null);
    setForm({
      name: `qa_suite_${Math.floor(Math.random() * 900 + 100)}`,
      display_name: 'Custom API & Regression Testing',
      description: 'Validates endpoint payloads, error codes, and edge-case assertions before release.',
      instructions: [
        '## Scope',
        'Verify HTTP API contracts, database constraints, and error paths deterministically.',
        '',
        '## Test Checklist',
        '1. Exercise happy-path CRUD lifecycle (POST, GET, PUT, DELETE).',
        '2. Assert 400 validation errors on malformed or boundary inputs.',
        '3. Confirm isolated test database state leaves zero side effects.',
      ].join('\n'),
      recommended_tools: tools
        .filter((t) => ['tool_calculate_math', 'tool_execute_bash'].includes(t.id))
        .map((t) => t.id),
      trigger_keywords_text: 'test, regression, qa, validate, coverage',
      is_active: true,
    });
  };

  const toggleRecommendedTool = (toolId: string) => {
    setForm((prev) => ({
      ...prev,
      recommended_tools: prev.recommended_tools.includes(toolId)
        ? prev.recommended_tools.filter((id) => id !== toolId)
        : [...prev.recommended_tools, toolId],
    }));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const keywords = form.trigger_keywords_text
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const payload = {
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        display_name: form.display_name.trim(),
        description: form.description.trim(),
        instructions: form.instructions.trim(),
        recommended_tools: form.recommended_tools,
        trigger_keywords: keywords,
        is_active: form.is_active,
      };

      const url = editingSkillId ? `/api/skills/${editingSkillId}` : '/api/skills';
      const method = editingSkillId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        onNotify(await parseErrorMsg(res), true);
        return;
      }

      resetForm();
      await onRefresh();
      onNotify(editingSkillId ? 'Custom skill updated.' : 'Custom skill created.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (skillId: string) => {
    const res = await fetch(`/api/skills/${skillId}`, { method: 'DELETE' });
    if (!res.ok) {
      onNotify(await parseErrorMsg(res), true);
      return;
    }
    if (editingSkillId === skillId) resetForm();
    await onRefresh();
    onNotify('Custom skill deleted.');
  };

  const filteredSkills = skills.filter((s) => {
    if (statusFilter === 'active' && !s.is_active) return false;
    const q = search.toLowerCase();
    return (
      s.display_name.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.trigger_keywords.some((k) => k.toLowerCase().includes(q))
    );
  });

  const assignedAgentNamesForSkill = (skillId: string) =>
    agents.filter((a) => a.skill_ids?.includes(skillId)).map((a) => a.name);

  return (
    <div className="mx-auto max-w-[1400px] p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[470px_1fr]">
        {/* Left: Create / Edit Custom Skill */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              {editingSkillId ? 'Edit Custom Skill' : 'Create Custom Skill'}
            </h2>
            {editingSkillId ? (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Cancel edit
              </button>
            ) : (
              <button
                type="button"
                onClick={applyTestingTemplate}
                className="text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
              >
                Load Testing Template
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Package domain SOPs, checklists, trigger keywords, and recommended tools. Agents load assigned skills on demand via{' '}
            <code className="font-mono text-indigo-300">load_skill</code> or automatically on keyword match.
          </p>

          <form onSubmit={handleSave} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Display Name</label>
                <input
                  required
                  value={form.display_name}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                  placeholder="e.g., Security Audit Playbook"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Skill Slug (optional)</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="security_audit"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Catalog Summary (always shown in agent prompt)
              </label>
              <input
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="1-line description so the agent knows when to invoke this skill"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Trigger Keywords (comma-separated for auto-activation)
              </label>
              <input
                value={form.trigger_keywords_text}
                onChange={(e) => setForm({ ...form, trigger_keywords_text: e.target.value })}
                placeholder="test, qa, coverage, regression"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Skill Instructions &amp; Checklist (Markdown)
              </label>
              <textarea
                rows={7}
                required
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                placeholder="## Objective&#10;Describe step-by-step procedures, formatting rules, and verification assertions..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 text-xs text-slate-400">Recommended JS Tools</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {tools.map((t) => {
                  const checked = form.recommended_tools.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs hover:border-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRecommendedTool(t.id)}
                        className="accent-indigo-500"
                      />
                      <span className="truncate text-slate-200">{t.display_name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="accent-indigo-500"
              />
              <span>Skill is active and available for agent assignment</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {editingSkillId ? 'Update Custom Skill' : 'Create Custom Skill'}
            </button>
          </form>
        </div>

        {/* Right: Skills Library */}
        <div className="rounded-xl border border-slate-800/90 bg-[#111827] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Custom Skills Library ({skills.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Reusable playbooks including Software Testing &amp; QA Verification, Cost Modeling, and Triage.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-[#0B0F17] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === 'all'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('active')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === 'active'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Active
                </button>
              </div>

              <div className="relative w-52">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search skills or keywords..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredSkills.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-800 px-6 py-12 text-center text-xs text-slate-400">
              <BookOpen className="mx-auto mb-2 h-6 w-6 text-slate-600" />
              No skills match your filter. Create a custom skill on the left.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {filteredSkills.map((s) => {
                const assignedNames = assignedAgentNamesForSkill(s.id);
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      editingSkillId === s.id
                        ? 'border-indigo-500/60 bg-indigo-500/10'
                        : 'border-slate-800 bg-[#0B0F17]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-display text-sm font-semibold text-white">
                            {s.display_name}
                          </h4>
                          <span className="font-mono text-xs text-indigo-300">{s.name}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {s.is_active ? 'Active' : 'Disabled'}
                          {' · '}
                          {assignedNames.length > 0
                            ? `Assigned to ${assignedNames.join(', ')}`
                            : 'Not yet assigned to any agent'}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit skill ${s.display_name}`}
                          onClick={() => startEdit(s)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete skill ${s.display_name}`}
                          onClick={() => handleDelete(s.id)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-slate-300">{s.description}</p>

                    <div className="mt-3 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                      <div className="font-mono text-slate-500">
                        Keywords:{' '}
                        <span className="text-slate-300">
                          {s.trigger_keywords.length > 0 ? s.trigger_keywords.join(', ') : 'Manual load_skill only'}
                        </span>
                        {s.recommended_tools.length > 0 && (
                          <>
                            {' · '}Tools:{' '}
                            <span className="text-slate-300">
                              {s.recommended_tools
                                .map((tid) => tools.find((t) => t.id === tid)?.name || tid)
                                .join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                      <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800/90 bg-[#111827] p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                        {s.instructions}
                      </pre>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
