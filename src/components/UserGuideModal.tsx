import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Search,
  Download,
  X,
  ArrowRight,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ScrollText,
} from 'lucide-react';
import {
  USER_GUIDE_SECTIONS,
  GuideTabTarget,
  buildUserGuideMarkdown,
} from '../data/userGuide';
import { APP_VERSION } from '../version';

interface UserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab?: (tab: GuideTabTarget) => void;
  onOpenReleaseNotes?: () => void;
  initialSectionId?: string;
}

export const UserGuideModal: React.FC<UserGuideModalProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
  onOpenReleaseNotes,
  initialSectionId,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string>(
    initialSectionId || USER_GUIDE_SECTIONS[0].id
  );
  const [downloadedNotice, setDownloadedNotice] = useState<boolean>(false);

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return USER_GUIDE_SECTIONS;
    return USER_GUIDE_SECTIONS.filter((sec) => {
      const haystack = [
        sec.chapter,
        sec.title,
        sec.summary,
        sec.audience,
        sec.caution || '',
        ...(sec.tips || []),
        ...sec.steps.map((st) => `${st.title} ${st.detail}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery]);

  if (!isOpen) return null;

  const activeSection =
    filteredSections.find((s) => s.id === selectedId) ||
    filteredSections[0] ||
    null;

  const activeIdx = activeSection
    ? filteredSections.findIndex((s) => s.id === activeSection.id)
    : -1;

  const handleDownloadMarkdown = () => {
    const markdown = buildUserGuideMarkdown(APP_VERSION);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `SMB_SyncPro_v${APP_VERSION}_User_Guide.md`;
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
      aria-labelledby="user-guide-modal-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="user-guide-modal-title"
                className="text-base sm:text-lg font-bold text-white truncate"
              >
                SMB SyncPro User Guide
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Version {APP_VERSION} &middot; Complete Reference &amp; Troubleshooting
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {onOpenReleaseNotes && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReleaseNotes();
                }}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
                title="Open Release Notes"
              >
                <ScrollText className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="hidden sm:inline">Release Notes</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
              title="Download offline User Guide (.md)"
            >
              {downloadedNotice ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline text-emerald-300">Saved (.md)</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="hidden sm:inline">Download Guide</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close User Guide"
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
              placeholder="Search topics, SMB sharing, Keystore, SHA-256 cleanup, schedules..."
              aria-label="Search User Guide"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-xl pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Mobile Chapter Strip */}
        <div className="md:hidden border-b border-slate-800 px-3 py-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0 bg-slate-950/20">
          {filteredSections.map((sec) => {
            const isSelected = activeSection?.id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSelectedId(sec.id)}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition ${
                  isSelected
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="font-mono tabular-nums mr-1.5 opacity-80">
                  {sec.chapter}
                </span>
                <span>{sec.title.split('&')[0].trim()}</span>
              </button>
            );
          })}
        </div>

        {/* Body Layout */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Desktop Chapter Sidebar */}
          <aside className="hidden md:flex md:w-72 flex-col border-r border-slate-800 bg-slate-950/30 overflow-y-auto p-3 space-y-1 shrink-0">
            {filteredSections.map((sec) => {
              const isSelected = activeSection?.id === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedId(sec.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition flex items-start space-x-2.5 ${
                    isSelected
                      ? 'bg-blue-600/20 border border-blue-500/40 text-white'
                      : 'border border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono text-xs tabular-nums pt-0.5 shrink-0 ${
                      isSelected ? 'text-blue-400 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    {sec.chapter}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-snug">
                      {sec.title}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {sec.audience}
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Main Chapter Reading Pane */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6">
            {!activeSection ? (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-200">
                  No guide sections match &ldquo;{searchQuery}&rdquo;
                </p>
                <p className="text-xs text-slate-400">
                  Try searching for SMB, Keystore, Mirror, Checksum, or Permissions.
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
                    <span className="font-mono tabular-nums text-blue-400 font-semibold">
                      Chapter {activeSection.chapter}
                    </span>
                    <span aria-hidden="true">&middot;</span>
                    <span>{activeSection.audience}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h3 className="text-lg sm:text-xl font-bold text-white">
                      {activeSection.title}
                    </h3>
                    {activeSection.relatedTab && onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab(activeSection.relatedTab!);
                          onClose();
                        }}
                        className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition whitespace-nowrap self-start sm:self-auto shrink-0"
                      >
                        <span>{activeSection.relatedTabLabel || 'Open Section'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
                    {activeSection.summary}
                  </p>
                </div>

                {/* Numbered Steps */}
                <ol className="space-y-4">
                  {activeSection.steps.map((step, index) => (
                    <li
                      key={step.title}
                      className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/70 flex items-start space-x-3.5"
                    >
                      <span className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-700 text-cyan-400 font-mono text-xs font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        {index + 1}
                      </span>
                      <div className="space-y-1 min-w-0">
                        <h4 className="text-sm font-semibold text-white">
                          {step.title}
                        </h4>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          {step.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>

                {/* Practical Tips */}
                {activeSection.tips && activeSection.tips.length > 0 && (
                  <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-2">
                    <div className="text-xs font-semibold text-cyan-300">
                      Practical Notes
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4 leading-relaxed">
                      {activeSection.tips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Safety Caution */}
                {activeSection.caution && (
                  <div className="p-4 rounded-xl bg-amber-950/35 border border-amber-500/35 flex items-start space-x-3 text-xs text-amber-200 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-amber-100 block mb-0.5">
                        Important Safety Note
                      </span>
                      <span>{activeSection.caution}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer Chapter Navigation */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-800 bg-slate-900 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => {
              if (activeIdx > 0) setSelectedId(filteredSections[activeIdx - 1].id);
            }}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {activeIdx >= 0
              ? `${activeIdx + 1} / ${filteredSections.length}`
              : `0 / ${filteredSections.length}`}
          </span>

          <button
            type="button"
            disabled={activeIdx < 0 || activeIdx >= filteredSections.length - 1}
            onClick={() => {
              if (activeIdx >= 0 && activeIdx < filteredSections.length - 1) {
                setSelectedId(filteredSections[activeIdx + 1].id);
              }
            }}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition disabled:opacity-40"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
