import React, { useState } from 'react';
import { Bug, Mail, Copy, CheckCircle2, X } from 'lucide-react';
import { APP_VERSION, BUG_REPORT_EMAIL } from '../version';

interface BugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BugReportModal: React.FC<BugReportModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const mailtoHref = `mailto:${BUG_REPORT_EMAIL}?subject=${encodeURIComponent(
    `SMB SyncPro v${APP_VERSION} Bug Report`
  )}&body=${encodeURIComponent(
    `App Version: v${APP_VERSION}\nDevice / OS:\n\nWhat happened:\n\nSteps to reproduce:\n`
  )}`;

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(BUG_REPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bug-report-modal-title"
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Bug className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 id="bug-report-modal-title" className="text-base font-bold text-white truncate">
                Report a Bug
              </h2>
              <p className="text-xs text-slate-400">
                SMB SyncPro v{APP_VERSION}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Bug Report dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-slate-200">
          <p className="leading-relaxed">
            Found an issue or unexpected behavior? Please email{' '}
            <a
              href={mailtoHref}
              className="font-semibold text-cyan-300 hover:text-cyan-200 underline break-all"
            >
              {BUG_REPORT_EMAIL}
            </a>{' '}
            with details of what happened (and a screenshot or log export if available).
          </p>

          <div className="p-3.5 rounded-xl bg-slate-800/70 border border-slate-700/70 flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-slate-100 truncate">
              {BUG_REPORT_EMAIL}
            </span>
            <button
              type="button"
              onClick={handleCopyEmail}
              className="min-h-[40px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition shrink-0"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-300" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
          >
            Close
          </button>
          <a
            href={mailtoHref}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Send Email</span>
          </a>
        </div>
      </div>
    </div>
  );
};
