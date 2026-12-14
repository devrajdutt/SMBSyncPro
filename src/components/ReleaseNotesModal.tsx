import React, { useMemo, useState } from 'react';
import {
  ScrollText,
  Search,
  Download,
  X,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import {
  RELEASE_NOTES,
  ReleaseNoteCategory,
  buildReleaseNotesMarkdown,
} from '../data/releaseNotes';
import { GuideTabTarget } from '../data/userGuide';
import { APP_VERSION } from '../version';

interface ReleaseNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab?: (tab: GuideTabTarget) => void;
  onOpenUserGuide?: () => void;
  initialReleaseId?: string;
}

const CATEGORY_BADGE_CLASS: Record<ReleaseNoteCategory, string> = {
  Added: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  Improved: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
  Fixed: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  Security: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
};

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
  onOpenUserGuide,
  initialReleaseId,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string>(
    initialReleaseId || RELEASE_NOTES[0].id
  );
  const [downloadedNotice, setDownloadedNotice] = useState<boolean>(false);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return RELEASE_NOTES;
    return RELEASE_NOTES.filter((note) => {
      const haystack = [
        `v${note.version}`,
        note.buildNumber ? `build ${note.buildNumber}` : '',
        note.headline,
        note.summary,
        ...note.highlights,
        ...note.changes.map((c) => `${c.category} ${c.title} ${c.detail}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery]);

  if (!isOpen) return null;

  const activeNote =
    filteredNotes.find((n) => n.id === selectedId) ||
    filteredNotes[0] ||
    null;

  const activeIdx = activeNote
    ? filteredNotes.findIndex((n) => n.id === activeNote.id)
    : -1;

  const handleDownloadMarkdown = () => {
    const markdown = buildReleaseNotesMarkdown(APP_VERSION);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `SMB_SyncPro_v${APP_VERSION}_Release_Notes.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloadedNotice(true);
    setTimeout(() => setDownloadedNotice(false), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-notes-modal-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="release-notes-modal-title"
                className="text-base sm:text-lg font-bold text-white truncate"
              >
                SMB SyncPro Release Notes
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Installed / Current v{APP_VERSION} &middot; Version History &amp; What&apos;s New
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {onOpenUserGuide && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUserGuide();
                }}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
                title="Open User Guide"
              >
                <BookOpen className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="hidden sm:inline">User Guide</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
              title="Download offline Release Notes (.md)"
            >
              {downloadedNotice ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline text-emerald-300">Saved (.md)</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="hidden sm:inline">Download Notes</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Release Notes"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-800 bg-slate-950/40 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search versions, notifications, Tailscale, Keystore, SHA-256, cleanup..."
              aria-label="Search Release Notes"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        {/* Mobile Version Strip */}
        <div className="md:hidden border-b border-slate-800 px-3 py-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0 bg-slate-950/20">
          {filteredNotes.map((note, idx) => {
            const isSelected = activeNote?.id === note.id;
            return (
              <button
                key={note.id}
                type="button"
                onClick={() => setSelectedId(note.id)}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition ${
                  isSelected
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="font-mono tabular-nums">v{note.version}</span>
                {idx === 0 && !searchQuery.trim() && (
                  <span className="ml-1.5 text-[10px] opacity-85">Latest</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body Layout */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Desktop Version Sidebar */}
          <aside className="hidden md:flex md:w-72 flex-col border-r border-slate-800 bg-slate-950/30 overflow-y-auto p-3 space-y-1 shrink-0">
            {filteredNotes.map((note, idx) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => setSelectedId(note.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition flex items-start justify-between gap-2 ${
                    isSelected
                      ? 'bg-cyan-600/20 border border-cyan-500/40 text-white'
                      : 'border border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-xs tabular-nums font-semibold ${
                          isSelected ? 'text-cyan-300' : 'text-slate-200'
                        }`}
                      >
                        v{note.version}
                      </span>
                      {idx === 0 && !searchQuery.trim() && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          Latest
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {note.headline}
                    </div>
                  </div>
                  {note.buildNumber && (
                    <span className="font-mono text-[10px] text-slate-500 shrink-0 pt-0.5">
                      #{note.buildNumber}
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          {/* Main Release Detail Pane */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6">
            {!activeNote ? (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-200">
                  No release notes match &ldquo;{searchQuery}&rdquo;
                </p>
                <p className="text-xs text-slate-400">
                  Try searching for Tailscale, Notifications, Keystore, Diagnostics, or Cleanup.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition"
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-2 pb-4 border-b border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono tabular-nums text-cyan-400 font-semibold">
                      Version {activeNote.version}
                    </span>
                    {activeNote.buildNumber && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span className="font-mono">Build {activeNote.buildNumber}</span>
                      </>
                    )}
                    {activeNote.id === RELEASE_NOTES[0].id && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span className="text-emerald-400 font-semibold">Current Release</span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h3 className="text-lg sm:text-xl font-bold text-white">
                      {activeNote.headline}
                    </h3>
                    {activeNote.relatedTab && onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab(activeNote.relatedTab!);
                          onClose();
                        }}
                        className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        <span>{activeNote.relatedTabLabel || 'Open Section'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
                    {activeNote.summary}
                  </p>
                </div>

                {/* Key Highlights */}
                {activeNote.highlights.length > 0 && (
                  <div className="p-4 rounded-xl bg-slate-800/45 border border-slate-700/60 space-y-2">
                    <div className="text-xs font-semibold text-cyan-300 flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Release Highlights</span>
                    </div>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-200 list-disc pl-4 leading-relaxed">
                      {activeNote.highlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Categorized Change Breakdown */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    What Changed
                  </div>
                  <div className="space-y-3">
                    {activeNote.changes.map((change) => (
                      <div
                        key={change.title}
                        className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/70 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${
                              CATEGORY_BADGE_CLASS[change.category]
                            }`}
                          >
                            {change.category}
                          </span>
                          <h4 className="text-sm font-semibold text-white">
                            {change.title}
                          </h4>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          {change.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer Release Navigation */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-800 bg-slate-900 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => {
              if (activeIdx > 0) setSelectedId(filteredNotes[activeIdx - 1].id);
            }}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Newer Release</span>
          </button>

          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {activeIdx >= 0
              ? `${activeIdx + 1} / ${filteredNotes.length}`
              : `0 / ${filteredNotes.length}`}
          </span>

          <button
            type="button"
            disabled={activeIdx < 0 || activeIdx >= filteredNotes.length - 1}
            onClick={() => {
              if (activeIdx >= 0 && activeIdx < filteredNotes.length - 1) {
                setSelectedId(filteredNotes[activeIdx + 1].id);
              }
            }}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition disabled:opacity-40"
          >
            <span>Older Release</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
