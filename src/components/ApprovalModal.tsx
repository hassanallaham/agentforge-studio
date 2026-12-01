import { useState } from 'react';
import { ShieldAlert, Check, X } from 'lucide-react';
import type { PendingApproval } from '../types/studio';

interface ApprovalModalProps {
  approval: PendingApproval;
  onDecision: (approved: boolean, feedback: string) => Promise<void>;
}

export function ApprovalModal({ approval, onDecision }: ApprovalModalProps) {
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (approved: boolean) => {
    setSubmitting(true);
    try {
      await onDecision(approved, feedback);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-amber-500/40 bg-[#111827] p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="approval-modal-title" className="font-display text-lg font-semibold text-white">
              Tool Execution Approval Required
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              <span className="font-medium text-white">{approval.agentName}</span>{' '}
              <span className="text-slate-400">({approval.agentId})</span> wants to execute{' '}
              <code className="font-mono text-amber-300">{approval.tool}</code>.
            </p>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 text-xs font-medium text-slate-400">Arguments</div>
          <pre className="max-h-48 overflow-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-3 font-mono text-xs text-slate-200">
            {JSON.stringify(approval.args, null, 2)}
          </pre>
        </div>

        <div className="mt-4">
          <label htmlFor="approval-guidance" className="mb-1.5 block text-xs font-medium text-slate-400">
            Optional Guidance or Correction (sent to agent if denied)
          </label>
          <input
            id="approval-guidance"
            type="text"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="e.g., Do not modify files; run ls -la instead"
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submit(false)}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <X className="h-4 w-4" />
            Deny & Guide Agent
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submit(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" />
            Approve & Execute
          </button>
        </div>
      </div>
    </div>
  );
}
