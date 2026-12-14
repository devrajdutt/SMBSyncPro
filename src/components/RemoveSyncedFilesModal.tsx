import React, { useEffect, useMemo, useState } from 'react';
import {
  Trash2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Camera,
  Video,
  FileText,
  Archive,
  File as FileIcon,
  Calendar,
  Filter,
  RefreshCw,
  HardDrive,
  X,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { CleanupMediaType } from '../types/sync';
import { formatBytes } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';
import { paginateItems, formatShortDate } from '../utils/pagination';
import {
  VerifiedSyncedAnalysis,
  filterSyncedCleanupCandidates,
  findVerifiedSyncedLocalFiles,
  parseExtensionFilters,
} from '../utils/syncedCleanup';
import {
  getAllFilesAccessStatus,
  requestAllFilesAccessPermission,
} from '../utils/smbNative';

interface RemoveSyncedFilesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTypes?: CleanupMediaType[];
}

const ALL_TYPES: Array<{
  id: CleanupMediaType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'photos', label: 'Photos', icon: Camera },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'backup', label: 'Backups', icon: Archive },
  { id: 'other', label: 'Other', icon: FileIcon },
];

export const RemoveSyncedFilesModal: React.FC<RemoveSyncedFilesModalProps> = ({
  isOpen,
  onClose,
  initialTypes,
}) => {
  const {
    localFiles,
    remoteFiles,
    smbDrives,
    activeDrive,
    deleteVerifiedSyncedLocalFiles,
    verifyChecksumsForCleanup,
  } = useSync();

  const [selectedTypes, setSelectedTypes] = useState<CleanupMediaType[]>(
    () => initialTypes && initialTypes.length > 0
      ? initialTypes
      : ['photos', 'videos', 'documents', 'backup', 'other']
  );
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [extensionsInput, setExtensionsInput] = useState<string>('');
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
  const [isConfirmOpen, setIsConfirmOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [visibleCount, setVisibleCount] = useState<number>(60);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
    needsAllFilesAccess?: boolean;
  } | null>(null);

  useEffect(() => {
    setVisibleCount(60);
  }, [isOpen, selectedTypes, dateFrom, dateTo, extensionsInput]);

  const analysis: VerifiedSyncedAnalysis = useMemo(
    () =>
      isOpen
        ? findVerifiedSyncedLocalFiles(localFiles, remoteFiles, smbDrives, activeDrive)
        : {
            verifiedCandidates: [],
            needsChecksumVerification: [],
            unverifiedLocalOnlyCount: 0,
            checksumMismatchCount: 0,
            totalVerifiedBytes: 0,
          },
    [isOpen, localFiles, remoteFiles, smbDrives, activeDrive]
  );

  const countsByType = useMemo(() => {
    const map: Record<CleanupMediaType, { count: number; bytes: number }> = {
      photos: { count: 0, bytes: 0 },
      videos: { count: 0, bytes: 0 },
      documents: { count: 0, bytes: 0 },
      backup: { count: 0, bytes: 0 },
      other: { count: 0, bytes: 0 },
    };
    for (const c of analysis.verifiedCandidates) {
      map[c.mediaType].count += 1;
      map[c.mediaType].bytes += c.localFile.size;
    }
    return map;
  }, [analysis.verifiedCandidates]);

  const availableExtensions = useMemo(() => {
    const set = new Set<string>();
    for (const c of analysis.verifiedCandidates) {
      if (c.extension) set.add(c.extension);
    }
    return Array.from(set).sort().slice(0, 12);
  }, [analysis.verifiedCandidates]);

  const matchingCandidates = useMemo(
    () =>
      filterSyncedCleanupCandidates(analysis.verifiedCandidates, {
        types: selectedTypes,
        dateFrom,
        dateTo,
        extensions: extensionsInput,
      }),
    [analysis.verifiedCandidates, selectedTypes, dateFrom, dateTo, extensionsInput]
  );

  const pagedCandidates = useMemo(
    () => paginateItems(matchingCandidates, visibleCount, 60),
    [matchingCandidates, visibleCount]
  );

  const selectedCandidates = useMemo(
    () => matchingCandidates.filter(c => !deselectedIds.has(c.localFile.id)),
    [matchingCandidates, deselectedIds]
  );

  const selectedBytes = useMemo(
    () => selectedCandidates.reduce((sum, c) => sum + c.localFile.size, 0),
    [selectedCandidates]
  );

  if (!isOpen) return null;

  const activeExtensionChips = new Set(parseExtensionFilters(extensionsInput));

  const toggleType = (t: CleanupMediaType) => {
    setIsConfirmOpen(false);
    setSelectedTypes(prev =>
      prev.includes(t) ? prev.filter(item => item !== t) : [...prev, t]
    );
  };

  const toggleExtensionChip = (ext: string) => {
    setIsConfirmOpen(false);
    const current = parseExtensionFilters(extensionsInput);
    const exists = current.includes(ext);
    const next = exists ? current.filter(e => e !== ext) : [...current, ext];
    setExtensionsInput(next.map(e => `.${e}`).join(', '));
  };

  const toggleFileRow = (id: string) => {
    setIsConfirmOpen(false);
    setDeselectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAllMatching = () => {
    setDeselectedIds(prev => {
      const next = new Set(prev);
      for (const c of matchingCandidates) {
        next.delete(c.localFile.id);
      }
      return next;
    });
  };

  const deselectAllMatching = () => {
    setIsConfirmOpen(false);
    setDeselectedIds(prev => {
      const next = new Set(prev);
      for (const c of matchingCandidates) {
        next.add(c.localFile.id);
      }
      return next;
    });
  };

  const handleVerifyPending = async () => {
    setIsVerifying(true);
    setFeedback(null);
    try {
      const res = await verifyChecksumsForCleanup();
      const totalVerified = res.verifiedLocalCount + res.verifiedRemoteCount;
      if (totalVerified > 0) {
        setFeedback({
          type: 'success',
          text: `Computed SHA-256 checksums for ${totalVerified} file reference(s). Eligible verified matches are now listed below.`,
        });
      } else if (res.error) {
        setFeedback({
          type: 'error',
          text: res.error,
        });
      } else {
        setFeedback({
          type: 'warning',
          text: 'No additional path-and-size SMB matches could be verified right now. Sync or scan your SMB share first.',
        });
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleExecuteDelete = async () => {
    if (selectedCandidates.length === 0) return;
    setIsDeleting(true);
    setFeedback(null);
    try {
      const ids = selectedCandidates.map(c => c.localFile.id);
      const res = await deleteVerifiedSyncedLocalFiles(ids);
      setIsConfirmOpen(false);
      if (res.deletedCount > 0 && res.failedCount === 0) {
        setFeedback({
          type: 'success',
          text: `Removed ${res.deletedCount} checksum-verified file${res.deletedCount === 1 ? '' : 's'} from phone storage (${formatBytes(res.freedBytes)} freed). SMB copies remain safely archived.`,
        });
      } else if (res.deletedCount > 0 && res.failedCount > 0) {
        setFeedback({
          type: 'warning',
          text: `Removed ${res.deletedCount} verified file(s) (${formatBytes(res.freedBytes)} freed), but ${res.failedCount} failed: ${res.errors[0] || ''}`,
          needsAllFilesAccess: res.needsAllFilesAccess,
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.errors[0] || 'Could not remove selected files from phone storage.',
          needsAllFilesAccess: res.needsAllFilesAccess,
        });
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const allFilesAccess = getAllFilesAccessStatus();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-synced-title"
    >
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start space-x-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="remove-synced-title" className="font-bold text-white text-base leading-snug">
                Remove Synced Files from Phone
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Deletes phone originals only when byte size and SHA-256 checksum match an archived copy on SMB.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
            aria-label="Close Remove synced files dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {/* Verification Coverage Banner */}
          <div className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center space-x-2 text-emerald-300 font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="tabular-nums">
                  {analysis.verifiedCandidates.length} checksum-verified phone file
                  {analysis.verifiedCandidates.length === 1 ? '' : 's'} ({formatBytes(analysis.totalVerifiedBytes)})
                </span>
              </div>
              {analysis.needsChecksumVerification.length > 0 && (
                <button
                  type="button"
                  onClick={handleVerifyPending}
                  disabled={isVerifying}
                  className="inline-flex items-center justify-center space-x-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 font-semibold transition disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                  <span>
                    {isVerifying
                      ? 'Computing SHA-256...'
                      : `Verify ${analysis.needsChecksumVerification.length} Pending Match${analysis.needsChecksumVerification.length === 1 ? '' : 'es'}`}
                  </span>
                </button>
              )}
            </div>

            {(analysis.unverifiedLocalOnlyCount > 0 ||
              analysis.checksumMismatchCount > 0 ||
              analysis.needsChecksumVerification.length > 0) && (
              <p className="text-[11px] text-slate-400 leading-relaxed tabular-nums">
                Protected &amp; excluded:{' '}
                {analysis.unverifiedLocalOnlyCount > 0
                  ? `${analysis.unverifiedLocalOnlyCount} phone-only (never backed up)`
                  : ''}
                {analysis.unverifiedLocalOnlyCount > 0 && analysis.checksumMismatchCount > 0 ? ' · ' : ''}
                {analysis.checksumMismatchCount > 0
                  ? `${analysis.checksumMismatchCount} checksum/size mismatch`
                  : ''}
                {(analysis.unverifiedLocalOnlyCount > 0 || analysis.checksumMismatchCount > 0) &&
                analysis.needsChecksumVerification.length > 0
                  ? ' · '
                  : ''}
                {analysis.needsChecksumVerification.length > 0
                  ? `${analysis.needsChecksumVerification.length} awaiting SHA-256 check`
                  : ''}
                .
              </p>
            )}
          </div>

          {allFilesAccess.isNative && !allFilesAccess.granted && (
            <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-amber-200">
              <div className="flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="text-[11px] leading-relaxed">
                  Android 11+ Scoped Storage may require &ldquo;All files access&rdquo; to delete camera photos or downloads automatically.
                </span>
              </div>
              <button
                type="button"
                onClick={() => requestAllFilesAccessPermission()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[11px] whitespace-nowrap shrink-0"
              >
                Grant All Files Access
              </button>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : feedback.type === 'warning'
                  ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              <div className="flex items-start space-x-2">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
              {feedback.needsAllFilesAccess && (
                <button
                  type="button"
                  onClick={() => requestAllFilesAccessPermission()}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[11px] shrink-0"
                >
                  Open Android Settings
                </button>
              )}
            </div>
          )}

          {/* File Types Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center space-x-1.5">
                <Filter className="w-3.5 h-3.5 text-blue-400" />
                <span>File Types to Remove</span>
              </span>
              <div className="flex items-center space-x-3 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setIsConfirmOpen(false);
                    setSelectedTypes(['photos', 'videos']);
                  }}
                  className="text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  Photos &amp; Videos Only
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsConfirmOpen(false);
                    setSelectedTypes(['photos', 'videos', 'documents', 'backup', 'other']);
                  }}
                  className="text-slate-400 hover:text-white font-medium"
                >
                  All Types
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ALL_TYPES.map(({ id, label, icon: Icon }) => {
                const active = selectedTypes.includes(id);
                const info = countsByType[id];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleType(id)}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left transition flex flex-col justify-between ${
                      active
                        ? 'bg-blue-600/20 border-blue-500/60 text-white'
                        : 'bg-slate-800/50 border-slate-700/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold flex items-center space-x-1.5 truncate">
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
                        <span>{label}</span>
                      </span>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">{info.count}</span>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-400 mt-1">
                      {formatBytes(info.bytes)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date Range & File Extension Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/70">
            <div>
              <label htmlFor="cleanup-date-from" className="text-slate-300 font-medium flex items-center space-x-1 mb-1">
                <Calendar className="w-3 h-3 text-slate-400" />
                <span>From Date</span>
              </label>
              <input
                id="cleanup-date-from"
                type="date"
                value={dateFrom}
                onChange={e => {
                  setIsConfirmOpen(false);
                  setDateFrom(e.target.value);
                }}
                className="w-full min-h-[40px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="cleanup-date-to" className="text-slate-300 font-medium flex items-center space-x-1 mb-1">
                <Calendar className="w-3 h-3 text-slate-400" />
                <span>To Date</span>
              </label>
              <input
                id="cleanup-date-to"
                type="date"
                value={dateTo}
                onChange={e => {
                  setIsConfirmOpen(false);
                  setDateTo(e.target.value);
                }}
                className="w-full min-h-[40px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="cleanup-ext-filter" className="text-slate-300 font-medium">
                  File Extensions
                </label>
                {(dateFrom || dateTo || extensionsInput) && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsConfirmOpen(false);
                      setDateFrom('');
                      setDateTo('');
                      setExtensionsInput('');
                    }}
                    className="text-[10px] text-cyan-400 hover:underline"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
              <input
                id="cleanup-ext-filter"
                type="text"
                placeholder=".jpg, .mp4, .pdf"
                value={extensionsInput}
                onChange={e => {
                  setIsConfirmOpen(false);
                  setExtensionsInput(e.target.value);
                }}
                className="w-full min-h-[40px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            {availableExtensions.length > 0 && (
              <div className="sm:col-span-3 flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-700/50">
                <span className="text-[10px] text-slate-400 mr-1">Available extensions:</span>
                {availableExtensions.map(ext => {
                  const active = activeExtensionChips.has(ext);
                  return (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => toggleExtensionChip(ext)}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] border transition ${
                        active
                          ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                      }`}
                    >
                      .{ext}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Matching Verified Files Preview */}
          <div className="border border-slate-700/80 rounded-xl overflow-hidden bg-slate-950/60">
            <div className="px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="font-semibold text-slate-200 tabular-nums">
                Matching Verified Files ({matchingCandidates.length})
              </div>
              {matchingCandidates.length > 0 && (
                <div className="flex items-center space-x-3 text-[11px]">
                  <button
                    type="button"
                    onClick={selectAllMatching}
                    className="text-blue-400 hover:text-blue-300 font-medium"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={deselectAllMatching}
                    className="text-slate-400 hover:text-white font-medium"
                  >
                    Deselect All
                  </button>
                </div>
              )}
            </div>

            {matchingCandidates.length === 0 ? (
              <div className="p-6 text-center text-slate-400 space-y-1">
                <HardDrive className="w-6 h-6 text-slate-600 mx-auto mb-1.5" />
                <p className="font-medium text-slate-300">
                  No checksum-verified phone files match your current filters.
                </p>
                <p className="text-[11px] text-slate-500">
                  Sync files to SMB first or broaden your file type, date range, or extension criteria.
                </p>
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/80">
                {pagedCandidates.visibleItems.map(item => {
                  const checked = !deselectedIds.has(item.localFile.id);
                  return (
                    <label
                      key={item.localFile.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-900/70 cursor-pointer min-h-[44px]"
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFileRow(item.localFile.id)}
                          className="rounded text-blue-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            {item.localFile.name}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono truncate">
                            {formatShortDate(item.timestampMs)} &middot; SHA-256{' '}
                            <span className="text-emerald-400">{truncateHash(item.localFile.checksum, 6, 4)}</span>{' '}
                            &middot; SMB: {item.smbLocationLabel}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-300 shrink-0 tabular-nums">
                        {formatBytes(item.localFile.size)}
                      </span>
                    </label>
                  );
                })}
                {pagedCandidates.hasMore && (
                  <div className="p-2.5 text-center bg-slate-900/70">
                    <button
                      type="button"
                      onClick={() => setVisibleCount(prev => prev + 60)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-300 text-[11px] font-semibold border border-slate-700 transition"
                    >
                      Show {pagedCandidates.nextBatchCount} More ({pagedCandidates.remainingCount} remaining)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {isConfirmOpen && selectedCandidates.length > 0 && (
            <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-2 text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-rose-100">
                    Permanently delete {selectedCandidates.length} verified original
                    {selectedCandidates.length === 1 ? '' : 's'} from phone?
                  </p>
                  <p className="text-[11px] text-rose-200/80 mt-0.5">
                    This frees {formatBytes(selectedBytes)} on your device. Verified SHA-256 copies remain safely stored on SMB.
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsConfirmOpen(false)}
                  disabled={isDeleting}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteDelete}
                  disabled={isDeleting}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-md disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete from Phone'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900/95 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="text-xs text-slate-400 tabular-nums">
            Selected:{' '}
            <span className="font-semibold text-white">
              {selectedCandidates.length} file{selectedCandidates.length === 1 ? '' : 's'}
            </span>{' '}
            &middot; <span className="font-mono text-emerald-400">{formatBytes(selectedBytes)}</span> reclaimable
          </div>
          <div className="flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
            >
              Close
            </button>
            {!isConfirmOpen && (
              <button
                type="button"
                onClick={() => setIsConfirmOpen(true)}
                disabled={selectedCandidates.length === 0 || isDeleting}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center space-x-1.5 transition shadow-md disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  Remove {selectedCandidates.length} File{selectedCandidates.length === 1 ? '' : 's'} ({formatBytes(selectedBytes)})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
