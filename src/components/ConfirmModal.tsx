import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { ConfirmActionState } from '../types/training';

interface ConfirmModalProps {
  action: ConfirmActionState | null;
  onClose: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({ action, onClose }) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!action) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await action.onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            {action.destructive ? (
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-blue-700 shrink-0" />
            )}
            <h2 id="confirm-modal-title" className="text-base font-semibold text-slate-900">
              {action.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-blue-700"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm text-slate-600">
          <p>{action.description}</p>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">{action.targetLabel}</p>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-800">
              {action.details.map((detail, idx) => (
                <li key={idx} className="font-mono break-all">
                  {detail}
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className={`rounded-md px-4 py-2 text-xs font-medium text-white focus-visible:outline-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 ${
              action.destructive
                ? 'bg-red-600 hover:bg-red-700 disabled:bg-red-400'
                : 'bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400'
            }`}
          >
            {submitting ? 'Applying...' : action.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
