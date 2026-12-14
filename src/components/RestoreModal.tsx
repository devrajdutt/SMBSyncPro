import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  DownloadCloud,
  RefreshCw,
  HardDrive,
  FolderDown,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Search,
  ShieldCheck,
  Users,
  MessageSquare,
  PhoneCall,
  Settings as SettingsIcon,
  Package,
  XCircle,
  Lock,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import {
  PhoneSystemSnapshotRestoreResult,
  PhoneSystemSnapshotSummary,
  RestoreConflictPolicy,
  RestoreOutcomeSummary,
  RestoreTargetMode,
} from '../types/sync';
import { formatBytes } from '../utils/syncEngine';
import { NativeSmbRemoteEntry, isRealSmbBridgeAvailable, requestAllFilesAccessPermission } from '../utils/smbNative';
import {
  DiscoveredBackupContainer,
  buildRestoreCandidates,
  discoverBackupContainers,
} from '../utils/restorePlanner';

interface RestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RestoreModal: React.FC<RestoreModalProps> = ({ isOpen, onClose }) => {
  const {
    smbDrives,
    activeDrive,
    isVaultConfigured,
    isVaultUnlocked,
    phoneBackupPermissionStatus,
    refreshPhoneBackupPermissionStatus,
    requestPhoneBackupPermissionsNow,
    openWriteSystemSettingsNow,
    restoreProgress,
    scanDriveForRestore,
    inspectRemoteSnapshot,
    restoreFilesFromSmb,
    cancelRestore,
    restoreSystemSnapshot,
  } = useSync();

  const [selectedDriveId, setSelectedDriveId] = useState<string>(activeDrive?.id || smbDrives[0]?.id || '');
  const [activeSection, setActiveSection] = useState<'files' | 'snapshot'>('files');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedEntries, setScannedEntries] = useState<NativeSmbRemoteEntry[]>([]);
  const [selectedContainerId, setSelectedContainerId] = useState<string>('');

  const [filterCategory, setFilterCategory] = useState<'all' | 'photos' | 'documents' | 'other'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [targetMode, setTargetMode] = useState<RestoreTargetMode>('original_paths');
  const [conflictPolicy, setConflictPolicy] = useState<RestoreConflictPolicy>('skip');
  const [restoreOutcome, setRestoreOutcome] = useState<RestoreOutcomeSummary | null>(null);

  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState<boolean>(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [snapshotSummary, setSnapshotSummary] = useState<PhoneSystemSnapshotSummary | null>(null);
  const [restoreContactsOpt, setRestoreContactsOpt] = useState<boolean>(true);
  const [restoreCallLogsOpt, setRestoreCallLogsOpt] = useState<boolean>(true);
  const [restoreSettingsOpt, setRestoreSettingsOpt] = useState<boolean>(true);
  const [exportSmsOpt, setExportSmsOpt] = useState<boolean>(true);
  const [isRestoringSnapshot, setIsRestoringSnapshot] = useState<boolean>(false);
  const [snapshotOutcome, setSnapshotOutcome] = useState<PhoneSystemSnapshotRestoreResult | null>(null);
  const [showAppsList, setShowAppsList] = useState<boolean>(false);

  const isNativeAndroid = isRealSmbBridgeAvailable();

  useEffect(() => {
    if (!isOpen) return;
    if (!selectedDriveId && (activeDrive?.id || smbDrives[0]?.id)) {
      setSelectedDriveId(activeDrive?.id || smbDrives[0]?.id || '');
    }
    refreshPhoneBackupPermissionStatus();
  }, [isOpen, activeDrive?.id, smbDrives.length]);

  const selectedDrive = useMemo(
    () => smbDrives.find(d => d.id === selectedDriveId) || activeDrive || smbDrives[0] || null,
    [smbDrives, selectedDriveId, activeDrive]
  );

  const containers: DiscoveredBackupContainer[] = useMemo(
    () => discoverBackupContainers(scannedEntries, selectedDrive?.folderPath || '/'),
    [scannedEntries, selectedDrive?.folderPath]
  );

  const activeContainer = useMemo(
    () => containers.find(c => c.id === selectedContainerId) || containers[0] || null,
    [containers, selectedContainerId]
  );

  const candidates = useMemo(() => {
    if (!activeContainer) return [];
    return buildRestoreCandidates(
      scannedEntries,
      selectedDrive?.folderPath || '/',
      activeContainer.prefix,
      targetMode,
      filterCategory,
      searchQuery
    );
  }, [scannedEntries, selectedDrive?.folderPath, activeContainer, targetMode, filterCategory, searchQuery]);

  const totalCandidateBytes = useMemo(
    () => candidates.reduce((sum, c) => sum + c.size, 0),
    [candidates]
  );

  if (!isOpen) return null;

  const isRestoringFiles = restoreProgress.status === 'running';
  const vaultLocked = isVaultConfigured && !isVaultUnlocked;

  const handleScanSmb = async () => {
    if (!selectedDrive) {
      setScanError('Add and configure an SMB drive first.');
      return;
    }
    setIsScanning(true);
    setScanError(null);
    setRestoreOutcome(null);
    setSnapshotOutcome(null);
    setSnapshotSummary(null);
    setSnapshotError(null);

    const res = await scanDriveForRestore(selectedDrive.id);
    setIsScanning(false);

    if (!res.success) {
      setScanError(res.error || 'Failed scanning SMB share.');
      setScannedEntries([]);
      return;
    }

    setScannedEntries(res.entries);
    const discovered = discoverBackupContainers(res.entries, selectedDrive.folderPath || '/');
    if (discovered.length > 0) {
      setSelectedContainerId(discovered[0].id);
      if (discovered[0].snapshotJsonSharePath && isNativeAndroid) {
        setIsLoadingSnapshot(true);
        const snapRes = await inspectRemoteSnapshot(selectedDrive.id, discovered[0].snapshotJsonSharePath);
        setIsLoadingSnapshot(false);
        if (snapRes.success && snapRes.summary) {
          setSnapshotSummary(snapRes.summary);
        } else if (snapRes.error) {
          setSnapshotError(snapRes.error);
        }
      }
    } else {
      setSelectedContainerId('');
    }
  };

  const handleSelectContainer = async (container: DiscoveredBackupContainer) => {
    setSelectedContainerId(container.id);
    setRestoreOutcome(null);
    setSnapshotOutcome(null);
    setSnapshotSummary(null);
    setSnapshotError(null);

    if (container.snapshotJsonSharePath && selectedDrive && isNativeAndroid) {
      setIsLoadingSnapshot(true);
      const snapRes = await inspectRemoteSnapshot(selectedDrive.id, container.snapshotJsonSharePath);
      setIsLoadingSnapshot(false);
      if (snapRes.success && snapRes.summary) {
        setSnapshotSummary(snapRes.summary);
      } else if (snapRes.error) {
        setSnapshotError(snapRes.error);
      }
    }
  };

  const handleStartFileRestore = async () => {
    if (!selectedDrive || candidates.length === 0) return;
    setRestoreOutcome(null);
    const outcome = await restoreFilesFromSmb({
      driveId: selectedDrive.id,
      items: candidates,
      conflictPolicy,
      targetMode,
    });
    setRestoreOutcome(outcome);
  };

  const handleRestoreSnapshotData = async () => {
    if (!selectedDrive || !activeContainer?.snapshotJsonSharePath) return;
    setIsRestoringSnapshot(true);
    setSnapshotOutcome(null);
    const res = await restoreSystemSnapshot({
      driveId: selectedDrive.id,
      snapshotSharePath: activeContainer.snapshotJsonSharePath,
      restoreContacts: restoreContactsOpt,
      restoreCallLogs: restoreCallLogsOpt,
      restoreSystemSettings: restoreSettingsOpt,
      exportSmsArchive: exportSmsOpt,
    });
    setIsRestoringSnapshot(false);
    setSnapshotOutcome(res);
    refreshPhoneBackupPermissionStatus();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-modal-title"
    >
      <div className="w-full max-w-4xl rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-800/90 border-b border-slate-700/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <DownloadCloud className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="restore-modal-title" className="text-base sm:text-lg font-bold text-white truncate">
                Restore Backup from SMB Share
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Stream files, media, contacts, call logs, and preferences back onto this phone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isRestoringFiles || isRestoringSnapshot}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/70 transition disabled:opacity-40"
            aria-label="Close restore wizard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {!isNativeAndroid && (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-100">Web Preview Mode</p>
                <p className="mt-0.5 text-amber-200/80">
                  Direct SMB streaming into Android phone folders (/DCIM, /Documents, Contacts, Call Logs) runs inside the installed Android APK. You can still preview backup discovery below if demo files are loaded.
                </p>
              </div>
            </div>
          )}

          {vaultLocked && (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-100">Credential Vault is Locked</p>
                <p className="mt-0.5 text-amber-200/80">
                  Unlock your Credential Vault in Settings or SMB Drives before scanning or restoring from password-protected SMB shares.
                </p>
              </div>
            </div>
          )}

          {/* Step 1: Select Drive & Scan */}
          <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/70 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Source SMB Drive
                </label>
                <select
                  value={selectedDrive?.id || ''}
                  onChange={e => setSelectedDriveId(e.target.value)}
                  disabled={isScanning || isRestoringFiles}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  {smbDrives.length === 0 ? (
                    <option value="">No SMB drives configured</option>
                  ) : (
                    smbDrives.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} (\\{d.host}\{d.share}{d.folderPath || '/'})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="sm:self-end">
                <button
                  type="button"
                  onClick={handleScanSmb}
                  disabled={!selectedDrive || isScanning || isRestoringFiles}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
                  <span>{isScanning ? 'Scanning SMB Share...' : 'Scan SMB for Backups'}</span>
                </button>
              </div>
            </div>

            {scanError && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{scanError}</span>
              </div>
            )}

            {/* Discovered Backups Selector */}
            {containers.length > 0 && (
              <div className="pt-2 border-t border-slate-700/70 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    Detected Backups &amp; Folders ({containers.length})
                  </span>
                  <span className="text-slate-400">
                    {scannedEntries.length} total remote files
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {containers.map(c => {
                    const active = activeContainer?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectContainer(c)}
                        disabled={isRestoringFiles}
                        className={`text-left p-3 rounded-xl border transition ${
                          active
                            ? 'bg-emerald-950/35 border-emerald-500/60 text-white'
                            : 'bg-slate-900/70 border-slate-700/70 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs truncate">{c.label}</span>
                          {c.snapshotJsonSharePath && (
                            <span className="text-[10px] font-medium text-emerald-400 shrink-0">
                              + Phone Snapshot
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400 flex items-center gap-2">
                          <span>{c.fileCount} files</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>{formatBytes(c.totalBytes)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Section Tabs when a backup is scanned */}
          {activeContainer && (
            <>
              <div className="flex items-center gap-1 p-1 bg-slate-800 rounded-xl border border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setActiveSection('files')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition ${
                    activeSection === 'files'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <FolderDown className="w-4 h-4 text-emerald-400" />
                  <span>Files &amp; Media ({candidates.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('snapshot')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition ${
                    activeSection === 'snapshot'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-4 h-4 text-cyan-400" />
                  <span>
                    Contacts, SMS, Calls &amp; Settings
                    {snapshotSummary ? ' (Found)' : ''}
                  </span>
                </button>
              </div>

              {activeSection === 'files' && (
                <div className="space-y-4">
                  {/* Restore Destination & Conflict Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/70">
                      <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                        Destination on This Phone
                      </label>
                      <select
                        value={targetMode}
                        onChange={e => setTargetMode(e.target.value as RestoreTargetMode)}
                        disabled={isRestoringFiles}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        <option value="original_paths">
                          Original Phone Folders (/DCIM, /Pictures, /Documents, /Download)
                        </option>
                        <option value="restored_folder">
                          Dedicated Safe Folder (/Download/SMBSyncPro_Restored/...)
                        </option>
                      </select>
                      <p className="text-[11px] text-slate-400 mt-1.5">
                        {targetMode === 'original_paths'
                          ? 'Restores files into their matching folders and indexes photos/videos in Android Gallery.'
                          : 'Keeps existing folders untouched by restoring everything cleanly under Downloads.'}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/70">
                      <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                        If File Already Exists on Phone
                      </label>
                      <select
                        value={conflictPolicy}
                        onChange={e => setConflictPolicy(e.target.value as RestoreConflictPolicy)}
                        disabled={isRestoringFiles}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        <option value="skip">Skip existing matching files (Recommended)</option>
                        <option value="rename">Keep both (Save as &quot;filename (restored)&quot;)</option>
                        <option value="overwrite">Overwrite existing files on phone</option>
                      </select>
                      <p className="text-[11px] text-slate-400 mt-1.5">
                        Streams directly to disk with SHA-256 verification (supports large 4K videos).
                      </p>
                    </div>
                  </div>

                  {/* All Files Access hint */}
                  {isNativeAndroid &&
                    targetMode === 'original_paths' &&
                    !phoneBackupPermissionStatus.allFilesAccessGranted && (
                      <div className="p-3 rounded-xl bg-slate-800/70 border border-amber-500/35 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="text-amber-200">
                          <span className="font-semibold text-amber-100">All Files Access recommended:</span>{' '}
                          Granting All Files Access lets Android restore custom folders like /Documents directly into their original paths.
                        </div>
                        <button
                          type="button"
                          onClick={() => requestAllFilesAccessPermission()}
                          className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shrink-0 transition"
                        >
                          Open All Files Access
                        </button>
                      </div>
                    )}

                  {/* Category filter & Search */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1 p-1 bg-slate-800/80 rounded-lg border border-slate-700/70">
                      {(['all', 'photos', 'documents', 'other'] as const).map(cat => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setFilterCategory(cat)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition ${
                            filterCategory === cat
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {cat === 'photos' ? 'Media' : cat}
                        </button>
                      ))}
                    </div>

                    <div className="relative flex-1 sm:max-w-xs">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Filter backed-up files..."
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Preview Table */}
                  <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-800/70 border-b border-slate-700/70 flex items-center justify-between text-xs text-slate-300">
                      <span className="font-semibold">
                        Ready to restore: {candidates.length} files
                      </span>
                      <span className="font-mono text-emerald-300">
                        {formatBytes(totalCandidateBytes)}
                      </span>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/80">
                      {candidates.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          No files match the current filter inside this backup.
                        </div>
                      ) : (
                        candidates.slice(0, 80).map(item => (
                          <div
                            key={item.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="text-slate-200 font-medium truncate">{item.name}</div>
                              <div className="text-[11px] text-slate-400 font-mono truncate">
                                &rarr; /{item.targetPhoneRelPath}
                              </div>
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                              {formatBytes(item.size)}
                            </span>
                          </div>
                        ))
                      )}
                      {candidates.length > 80 && (
                        <div className="px-3.5 py-2 text-center text-[11px] text-slate-400 bg-slate-900/40">
                          + {candidates.length - 80} more files queued in this restore set
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Progress / Outcome */}
                  {isRestoringFiles && (
                    <div className="p-4 rounded-xl bg-slate-800/80 border border-emerald-500/40 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">
                          Restoring {restoreProgress.processedFiles}/{restoreProgress.totalFiles} files...
                        </span>
                        <span className="font-mono text-emerald-300">
                          {formatBytes(restoreProgress.restoredBytes)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-200"
                          style={{
                            width: `${
                              restoreProgress.totalFiles > 0
                                ? Math.round((restoreProgress.processedFiles / restoreProgress.totalFiles) * 100)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      {restoreProgress.currentFile && (
                        <p className="text-[11px] text-slate-400 font-mono truncate">
                          {restoreProgress.currentFile}
                        </p>
                      )}
                    </div>
                  )}

                  {restoreOutcome && !isRestoringFiles && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                        restoreOutcome.failedCount > 0 && restoreOutcome.restoredCount === 0
                          ? 'bg-rose-950/35 border-rose-500/35 text-rose-200'
                          : 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          Restore {restoreOutcome.status}: {restoreOutcome.restoredCount} restored (
                          {formatBytes(restoreOutcome.restoredBytes)}), {restoreOutcome.skippedCount} skipped,{' '}
                          {restoreOutcome.failedCount} failed
                        </span>
                      </div>
                      {restoreOutcome.errors.length > 0 && (
                        <div className="text-[11px] text-rose-300 space-y-0.5 pl-6">
                          {restoreOutcome.errors.slice(0, 3).map((e, idx) => (
                            <div key={idx}>{e}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 pt-1">
                    {isRestoringFiles ? (
                      <button
                        type="button"
                        onClick={cancelRestore}
                        className="px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold transition"
                      >
                        Stop Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartFileRestore}
                        disabled={candidates.length === 0 || !isNativeAndroid || vaultLocked}
                        className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition disabled:opacity-50"
                      >
                        <DownloadCloud className="w-4 h-4" />
                        <span>
                          Restore {candidates.length} {candidates.length === 1 ? 'File' : 'Files'} to Phone
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeSection === 'snapshot' && (
                <div className="space-y-4">
                  {isLoadingSnapshot ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                      Reading Phone_System_Snapshot.json from SMB share...
                    </div>
                  ) : !activeContainer.snapshotJsonSharePath ? (
                    <div className="p-5 rounded-xl bg-slate-800/50 border border-slate-700/70 text-xs text-slate-300 space-y-1.5">
                      <p className="font-semibold text-white">No Phone System Snapshot in this folder</p>
                      <p className="text-slate-400">
                        Select a <span className="font-mono text-slate-200">Full_Backup_*</span> folder created with v2.5.17+ to restore Contacts, Call Logs, System Settings, SMS archives, and see your Installed Apps list.
                      </p>
                    </div>
                  ) : snapshotError ? (
                    <div className="p-4 rounded-xl bg-rose-950/35 border border-rose-500/30 text-xs text-rose-200">
                      {snapshotError}
                    </div>
                  ) : snapshotSummary ? (
                    <>
                      {/* Snapshot Summary Header */}
                      <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/70 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-white">
                              Snapshot from {snapshotSummary.deviceModel}
                            </h3>
                            <p className="text-[11px] text-slate-400">
                              Android {snapshotSummary.androidVersion || '?'} &middot; Exported{' '}
                              {new Date(snapshotSummary.exportedAt).toLocaleString()}
                            </p>
                          </div>
                          <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Verified Snapshot Ready</span>
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/60">
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-blue-400" />
                              <span>Contacts</span>
                            </div>
                            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
                              {snapshotSummary.counts.contacts}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/60">
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                              <span>SMS</span>
                            </div>
                            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
                              {snapshotSummary.counts.smsMessages}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/60">
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <PhoneCall className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Call Logs</span>
                            </div>
                            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
                              {snapshotSummary.counts.callLogs}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/60">
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <SettingsIcon className="w-3.5 h-3.5 text-amber-400" />
                              <span>System Prefs</span>
                            </div>
                            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
                              {snapshotSummary.counts.systemSettingsKeys}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/60">
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <Package className="w-3.5 h-3.5 text-indigo-400" />
                              <span>User Apps</span>
                            </div>
                            <div className="text-base font-bold text-white mt-0.5 tabular-nums">
                              {snapshotSummary.counts.installedApps}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Android Permissions Check */}
                      {isNativeAndroid && (
                        <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5">
                            <p className="font-semibold text-slate-200">Android Restore Permissions</p>
                            <p className="text-[11px] text-slate-400">
                              Contacts: {phoneBackupPermissionStatus.contactsGranted ? 'Granted' : 'Needed'} &middot; Call Logs:{' '}
                              {phoneBackupPermissionStatus.callLogGranted ? 'Granted' : 'Needed'} &middot; System Prefs:{' '}
                              {phoneBackupPermissionStatus.writeSettingsGranted ? 'Granted' : 'Optional'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {(!phoneBackupPermissionStatus.contactsGranted ||
                              !phoneBackupPermissionStatus.callLogGranted) && (
                              <button
                                type="button"
                                onClick={requestPhoneBackupPermissionsNow}
                                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition"
                              >
                                Grant Contacts &amp; Call Log
                              </button>
                            )}
                            {!phoneBackupPermissionStatus.writeSettingsGranted && (
                              <button
                                type="button"
                                onClick={openWriteSystemSettingsNow}
                                className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold transition"
                              >
                                Allow System Settings
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Restore Toggles */}
                      <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/70 space-y-2.5 text-xs">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={restoreContactsOpt}
                            onChange={e => setRestoreContactsOpt(e.target.checked)}
                            className="mt-0.5 accent-emerald-500"
                          />
                          <span>
                            <strong className="text-slate-200">Restore Contacts ({snapshotSummary.counts.contacts})</strong>
                            <span className="block text-[11px] text-slate-400">
                              Inserts missing contacts into Android Contacts (skips existing numbers/names).
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={restoreCallLogsOpt}
                            onChange={e => setRestoreCallLogsOpt(e.target.checked)}
                            className="mt-0.5 accent-emerald-500"
                          />
                          <span>
                            <strong className="text-slate-200">Restore Call History ({snapshotSummary.counts.callLogs})</strong>
                            <span className="block text-[11px] text-slate-400">
                              Restores incoming/outgoing/missed call records while skipping duplicates.
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={restoreSettingsOpt}
                            onChange={e => setRestoreSettingsOpt(e.target.checked)}
                            className="mt-0.5 accent-emerald-500"
                          />
                          <span>
                            <strong className="text-slate-200">
                              Restore Display &amp; Sound System Settings ({snapshotSummary.counts.systemSettingsKeys} keys)
                            </strong>
                            <span className="block text-[11px] text-slate-400">
                              Applies screen timeout, brightness mode, haptic feedback, sound effects, rotation, and 12/24h time.
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={exportSmsOpt}
                            onChange={e => setExportSmsOpt(e.target.checked)}
                            className="mt-0.5 accent-emerald-500"
                          />
                          <span>
                            <strong className="text-slate-200">
                              Save SMS Messages Archive ({snapshotSummary.counts.smsMessages}) to Downloads
                            </strong>
                            <span className="block text-[11px] text-slate-400">
                              Android restricts direct SMS database writes to the active Default SMS app, so SMB SyncPro saves your full SMS history to Download/SMBSyncPro_Restored/SMS_Messages_Restored.txt.
                            </span>
                          </span>
                        </label>
                      </div>

                      {/* Installed Apps Inventory */}
                      {snapshotSummary.installedApps.length > 0 && (
                        <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setShowAppsList(v => !v)}
                            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-slate-800/60 transition"
                          >
                            <span>
                              Installed Apps Inventory from Old Phone ({snapshotSummary.installedApps.length} apps)
                            </span>
                            <span className="text-cyan-400">{showAppsList ? 'Hide' : 'View List'}</span>
                          </button>
                          {showAppsList && (
                            <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/80 border-t border-slate-800">
                              {snapshotSummary.installedApps.map(app => (
                                <div
                                  key={app.packageName}
                                  className="px-4 py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="text-slate-200 font-medium truncate">{app.appName}</div>
                                    <div className="text-[11px] text-slate-500 font-mono truncate">
                                      {app.packageName}
                                    </div>
                                  </div>
                                  <span className="text-[11px] text-slate-400 shrink-0">
                                    {app.versionName ? `v${app.versionName}` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {snapshotOutcome && (
                        <div
                          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                            snapshotOutcome.success
                              ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                              : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
                          }`}
                        >
                          {snapshotOutcome.success ? (
                            <>
                              <div className="font-semibold flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>
                                  Restored {snapshotOutcome.contactsRestored} contacts (
                                  {snapshotOutcome.contactsSkipped} skipped), {snapshotOutcome.callLogsRestored} call logs,{' '}
                                  {snapshotOutcome.settingsApplied} system preferences
                                  {snapshotOutcome.smsSavedCount > 0
                                    ? `, and saved ${snapshotOutcome.smsSavedCount} SMS to Downloads`
                                    : ''}.
                                </span>
                              </div>
                              {snapshotOutcome.warnings.map((w, idx) => (
                                <p key={idx} className="text-[11px] text-amber-200/90 pl-6">
                                  {w}
                                </p>
                              ))}
                            </>
                          ) : (
                            <div>{snapshotOutcome.error || 'Failed restoring phone snapshot.'}</div>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleRestoreSnapshotData}
                          disabled={isRestoringSnapshot || !isNativeAndroid}
                          className="px-5 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition disabled:opacity-50"
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>
                            {isRestoringSnapshot
                              ? 'Restoring Phone Snapshot...'
                              : 'Restore Selected Phone Data'}
                          </span>
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
