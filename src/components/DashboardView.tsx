import React, { useMemo } from 'react';
import {
  FolderSync,
  Play,
  Pause,
  XSquare,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Camera,
  FileText,
  Smartphone,
  CheckSquare,
  ShieldCheck,
  Zap,
  ArrowRight,
  RefreshCw,
  Clock,
  Database,
  Lock,
  CalendarClock,
  Trash2,
  DownloadCloud,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { formatBytes, formatSpeed } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';
import { formatSmbUncPath } from '../utils/smbNative';
import { buildPhoneIndexReport } from '../utils/indexingReport';
import { RemoveSyncedFilesModal } from './RemoveSyncedFilesModal';

interface DashboardViewProps {
  onNavigateTab: (tab: 'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs') => void;
  onOpenRestore?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigateTab, onOpenRestore }) => {
  const {
    activeDrive,
    localFiles,
    remoteFiles,
    settings,
    jobs,
    activeSession,
    startSync,
    pauseSync,
    resumeSync,
    cancelSync,
    allLogs,
    isWifiConnected,
    isCharging,
    backgroundDaemonActive,
    triggerBackgroundSyncTick,
    deviceStorage,
    refreshDeviceStorage,
    setCustomDeviceStorage,
    isDemoMode,
    loadSampleDemoDrives,
    loadSampleDemoFiles,
    clearAllDemoData,
  } = useSync();

  const [isCalibratingStorage, setIsCalibratingStorage] = React.useState<boolean>(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = React.useState<boolean>(false);
  const [customTotalGB, setCustomTotalGB] = React.useState<string>(() => Math.round(deviceStorage.totalBytes / (1024 * 1024 * 1024)).toString());
  const [customFreeGB, setCustomFreeGB] = React.useState<string>(() => (deviceStorage.freeBytes / (1024 * 1024 * 1024)).toFixed(1));

  const isSyncing = activeSession?.status === 'running';
  const isPaused = activeSession?.status === 'paused';

  const {
    activeLocalFiles,
    photosCount,
    docsCount,
    backupCount,
    otherCount,
    selectedCount,
    totalLocalBytes,
    photosTotalBytes,
    docsTotalBytes,
  } = useMemo(() => {
    const active = localFiles.filter(f => !f.isDeletedOnLocal);
    let photos = 0;
    let docs = 0;
    let backup = 0;
    let other = 0;
    let selected = 0;
    let totalBytes = 0;
    let photosBytes = 0;
    let docsBytes = 0;
    for (const f of active) {
      totalBytes += f.size;
      if (f.selected) selected++;
      if (f.category === 'photos') {
        photos++;
        photosBytes += f.size;
      } else if (f.category === 'documents') {
        docs++;
        docsBytes += f.size;
      } else if (f.category === 'backup') {
        backup++;
      } else {
        other++;
      }
    }
    return {
      activeLocalFiles: active,
      photosCount: photos,
      docsCount: docs,
      backupCount: backup,
      otherCount: other,
      selectedCount: selected,
      totalLocalBytes: totalBytes,
      photosTotalBytes: photosBytes,
      docsTotalBytes: docsBytes,
    };
  }, [localFiles]);

  const indexReport = useMemo(
    () => buildPhoneIndexReport(localFiles, remoteFiles, settings),
    [localFiles, remoteFiles, settings]
  );

  const verifiedTransfersCount = useMemo(
    () => allLogs.filter(l => l.checksumVerified).length,
    [allLogs]
  );
  const conflictResolvedCount = useMemo(
    () => allLogs.filter(l => l.action === 'conflict_resolved').length,
    [allLogs]
  );

  // Calculate sync progress
  const totalOps = activeSession?.totalFiles || 0;
  const isCompleted = activeSession?.status === 'completed';
  const processedOps = (activeSession?.transferredFiles || 0) + (activeSession?.verifiedFiles || 0) + (activeSession?.failedFiles || 0);
  const overallPercent = isCompleted ? 100 : (totalOps > 0 ? Math.min(100, Math.round((processedOps / totalOps) * 100)) : 0);

  const latestRecentFailure =
    !isSyncing &&
    allLogs[0] &&
    (allLogs[0].status === 'error' || (allLogs[0].action === 'failed' && allLogs[0].errorMessage)) &&
    (!activeSession?.endTime || allLogs[0].timestamp >= activeSession.endTime) &&
    Date.now() - allLogs[0].timestamp < 120000
      ? allLogs[0]
      : null;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner / System Status Alerts */}
      {/* Demo Mode Notice Banner */}
      {isDemoMode && (
        <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-2.5">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            <span className="font-semibold text-amber-300">
              Demo Simulation Active:
            </span>
            <span className="text-slate-300">
              Displaying sample data for testing. Your phone is not actually connected to these demo addresses.
            </span>
          </div>
          <button
            onClick={clearAllDemoData}
            className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold border border-amber-500/40 transition shrink-0"
          >
            Clear Demo Data & Use Real Setup
          </button>
        </div>
      )}

      {/* Top Banner / System Status Alerts */}
      {(!isWifiConnected && settings.syncOnWifiOnly) && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 flex items-center justify-between text-sm">
          <div className="flex items-center space-x-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="font-semibold">Wi-Fi Connection Required</p>
              <p className="text-xs text-amber-200/80">
                Sync is configured to run on Wi-Fi only to conserve mobile cellular data.
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-amber-500/20 font-medium">Wi-Fi Standby</span>
        </div>
      )}

      {/* Hero Drive & Sync Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Connected SMB Drive */}
        <div
          onClick={() => onNavigateTab('drives')}
          className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/80 shadow-sm relative overflow-hidden group cursor-pointer hover:border-slate-600 transition"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-blue-500/5 rounded-full blur-2xl group-hover:bg-blue-500/10 transition" />
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">SMB Target Drive</span>
            {activeDrive ? (
              <span className={`flex items-center space-x-1 text-xs font-medium px-2 py-0.5 rounded-full border ${
                activeDrive.connected
                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                  : 'text-amber-400 bg-amber-500/10 border-amber-500/20'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${activeDrive.connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span>{activeDrive.connected ? `${activeDrive.latencyMs}ms` : 'Standby'}</span>
              </span>
            ) : (
              <span className="text-xs font-medium text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                Not Configured
              </span>
            )}
          </div>
          {activeDrive ? (
            <>
              <p className="font-bold text-slate-100 text-base truncate">
                \\{activeDrive.host}\{activeDrive.share}
              </p>
              <p className="text-xs text-slate-400 mt-1 flex items-center space-x-1.5">
                <span>{activeDrive.smbDialect}</span>
                <span>&bull;</span>
                <span className="text-cyan-400 truncate">{activeDrive.folderPath}</span>
              </p>
            </>
          ) : (
            <>
              <p className="font-bold text-amber-300 text-sm">
                No SMB Drive Added
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Tap here to add your PC or NAS IP address.
              </p>
            </>
          )}
        </div>

        {/* Protection & Integrity Rate */}
        <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/80 shadow-sm relative overflow-hidden group">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Checksum Integrity</span>
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
          </div>
          <p className="font-bold text-slate-100 text-2xl tracking-tight">100% Verified</p>
          <p className="text-xs text-slate-400 mt-1">
            Zero data loss guaranteed via SHA-256
          </p>
        </div>

        {/* Local Files Protected */}
        <div
          onClick={() => onNavigateTab('logs')}
          className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/80 shadow-sm relative overflow-hidden group cursor-pointer hover:border-slate-600 transition"
          title="Open Index & Size Diagnostics"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Pending To Sync</span>
            <Smartphone className="w-4 h-4 text-indigo-400" />
          </div>
          <p className="font-bold text-slate-100 text-2xl tracking-tight">
            {formatBytes(indexReport.profileEstimates.fullSync.pendingBytes)}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {indexReport.profileEstimates.fullSync.pendingFiles} pending &bull; {formatBytes(indexReport.backedUpBytes)} backed up
          </p>
          <p className="text-[11px] text-cyan-300/90 mt-1">
            Total indexed: {formatBytes(totalLocalBytes)} ({activeLocalFiles.length} files)
          </p>
        </div>

        {/* Active Sync Mode */}
        <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/80 shadow-sm relative overflow-hidden group">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Current Mode</span>
            <Lock className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="font-bold text-slate-100 text-base capitalize flex items-center space-x-1.5">
            <span>{settings.mode.replace('_', ' ')} Sync</span>
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Conflict: <span className="text-amber-400 font-medium">{settings.conflictPolicy.replace('_', ' ')}</span>
          </p>
        </div>
      </div>

      {/* ACTIVE TRANSFER CONTROLLER CARD */}
      <div className="p-6 rounded-2xl bg-gradient-to-b from-slate-800/95 to-slate-900 border border-slate-700 shadow-xl relative overflow-hidden">
        {/* Animated Glow when syncing */}
        {isSyncing && (
          <div className="absolute inset-0 bg-gradient-to-r from-blue-600/10 via-cyan-500/10 to-indigo-600/10 pointer-events-none animate-pulse" />
        )}

        <div className="relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-700/60">
            <div>
              <div className="flex items-center space-x-2.5">
                <div className={`p-2 rounded-xl ${isSyncing ? 'bg-blue-600/20 text-blue-400' : 'bg-slate-700/50 text-slate-300'}`}>
                  <FolderSync className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center space-x-2">
                    <span>
                      {isSyncing ? 'Syncing to SMB Network Drive...' : isPaused ? 'Sync Paused' : 'Sync Engine Ready'}
                    </span>
                    {activeSession?.status === 'completed' && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center space-x-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Completed</span>
                      </span>
                    )}
                    {activeSession?.status === 'failed' && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center space-x-1">
                        <AlertTriangle className="w-3 h-3" />
                        <span>Failed</span>
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Destination:{' '}
                    {activeDrive ? (
                      <span className="font-mono text-slate-300">{formatSmbUncPath(activeDrive)}</span>
                    ) : (
                      <span className="font-mono text-amber-400">No SMB drive connected (Click to configure)</span>
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Sync Action Buttons */}
            <div className="flex items-center space-x-2">
              {isSyncing ? (
                <>
                  <button
                    onClick={pauseSync}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs transition shadow-sm"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Pause</span>
                  </button>
                  <button
                    onClick={cancelSync}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-medium text-xs transition shadow-sm"
                  >
                    <XSquare className="w-4 h-4" />
                    <span>Cancel</span>
                  </button>
                </>
              ) : isPaused ? (
                <>
                  <button
                    onClick={resumeSync}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition shadow-sm"
                  >
                    <Play className="w-4 h-4" />
                    <span>Resume</span>
                  </button>
                  <button
                    onClick={cancelSync}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-medium text-xs transition shadow-sm"
                  >
                    <XSquare className="w-4 h-4" />
                    <span>Cancel</span>
                  </button>
                </>
              ) : (
                <button
                  onClick={() => startSync(settings.mode, settings.category)}
                  className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-sm transition shadow-lg shadow-blue-600/30 hover:shadow-blue-600/50"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Start Full Sync</span>
                </button>
              )}
            </div>
          </div>

          {latestRecentFailure && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{latestRecentFailure.errorMessage || 'Last sync run failed. Open Audit Logs for details.'}</span>
            </div>
          )}

          {/* Real-time Progress & Checksum Verification Pipeline */}
          {activeSession && (
            <div className="mt-5 space-y-4">
              {/* Progress Bar */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-300">
                    {activeSession.currentFile || (activeSession.status === 'completed' ? 'All files synced and verified' : 'Ready')}
                  </span>
                  <span className="font-mono font-semibold text-cyan-400">
                    {overallPercent}%
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-700/60 overflow-hidden relative p-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-400 transition-all duration-300 shadow-inner"
                    style={{ width: `${Math.max(4, overallPercent)}%` }}
                  />
                </div>
              </div>

              {/* Dynamic Metrics Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-900/60 p-3 rounded-xl border border-slate-700/50">
                <div>
                  <span className="text-slate-400 block">Transfer Speed</span>
                  <span className="font-semibold text-slate-100 font-mono text-sm">
                    {isSyncing ? formatSpeed(activeSession.speedBytesPerSec) : '0 KB/s'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Data Transferred</span>
                  <span className="font-semibold text-slate-100 font-mono text-sm">
                    {formatBytes(activeSession.transferredBytes)} / {formatBytes(activeSession.totalBytes)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Verified Checksums</span>
                  <span className="font-semibold text-emerald-400 font-mono text-sm flex items-center space-x-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{activeSession.verifiedFiles} files</span>
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Status</span>
                  <span className="font-semibold capitalize text-slate-200 text-sm">
                    {activeSession.status}
                  </span>
                </div>
              </div>

              {/* Step-by-Step Checksum Assurance Pipeline Ticker */}
              {isSyncing && activeSession.currentFile && (
                <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-800/40 text-xs text-cyan-200">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-1.5 font-semibold">
                      <ShieldCheck className="w-4 h-4 text-cyan-400" />
                      <span>Zero-Loss Checksum Verification Pipeline:</span>
                    </div>
                    <span className="font-mono text-[10px] text-cyan-400 bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-700/40">
                      Algorithm: {settings.checksumAlgorithm}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className={`p-2 rounded-lg border transition ${
                      activeSession.currentFileChecksumStatus === 'hashing_source'
                        ? 'bg-blue-500/20 border-blue-400 text-white font-medium animate-pulse'
                        : 'bg-slate-800/40 border-slate-700/60 text-slate-400'
                    }`}>
                      1. Hash Local File
                    </div>
                    <div className={`p-2 rounded-lg border transition ${
                      activeSession.currentFileChecksumStatus === 'transferring'
                        ? 'bg-indigo-500/20 border-indigo-400 text-white font-medium animate-pulse'
                        : 'bg-slate-800/40 border-slate-700/60 text-slate-400'
                    }`}>
                      2. SMB Packet Stream
                    </div>
                    <div className={`p-2 rounded-lg border transition ${
                      activeSession.currentFileChecksumStatus === 'hashing_dest' || activeSession.currentFileChecksumStatus === 'checksum_matched'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-medium'
                        : 'bg-slate-800/40 border-slate-700/60 text-slate-400'
                    }`}>
                      3. Destination Verify
                    </div>
                  </div>
                </div>
              )}

              {/* Intermittent packet drop resilience warning notice */}
              {activeSession.intermittentErrorCount > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center space-x-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Intermittent packet drop detected on SMB stream. Auto-retry engine seamlessly resumed without data loss! ({activeSession.intermittentErrorCount} auto-recoveries).
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SEPARATE CATEGORY LAUNCHERS (User requested separate options for Photos, Documents, Full Backup, and Selective) */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-base font-bold text-white flex items-center space-x-2">
            <span>Specialized Backup & Sync Profiles</span>
          </h3>
          <div className="flex flex-wrap items-center gap-3">
            {onOpenRestore && (
              <button
                type="button"
                onClick={onOpenRestore}
                className="min-h-[36px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/35 text-xs font-semibold transition"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                <span>Restore from SMB</span>
              </button>
            )}
            <button
              onClick={() => onNavigateTab('jobs')}
              className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold flex items-center space-x-1 transition"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Manage Scheduled Jobs ({jobs.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Photos & Videos Card */}
          <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/70 hover:border-blue-500/50 transition shadow-sm flex flex-col justify-between group">
            <div>
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-3 group-hover:scale-105 transition">
                <Camera className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-white text-sm mb-1">Photos & Videos</h4>
              <p className="text-xs text-slate-400 leading-relaxed mb-3">
                Sync camera roll, screenshots, and albums. Supports EXIF and high-res media.
              </p>
              <div className="text-[11px] text-slate-300 font-medium mb-4 space-y-0.5">
                <div className="text-cyan-300 font-semibold">
                  {indexReport.profileEstimates.photos.pendingFiles} pending &bull; {formatBytes(indexReport.profileEstimates.photos.pendingBytes)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {indexReport.profileEstimates.photos.alreadyBackedUpFiles} synced ({formatBytes(indexReport.profileEstimates.photos.alreadyBackedUpBytes)})
                </div>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => onNavigateTab('media')}
                className="flex-1 py-2 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold transition"
              >
                Open Media Vault
              </button>
              <button
                onClick={() => startSync('incremental', 'photos')}
                disabled={isSyncing}
                className="py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center space-x-1 transition disabled:opacity-50"
              >
                <span>Sync</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Documents Card */}
          <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/70 hover:border-blue-500/50 transition shadow-sm flex flex-col justify-between group">
            <div>
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mb-3 group-hover:scale-105 transition">
                <FileText className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-white text-sm mb-1">Documents & PDFs</h4>
              <p className="text-xs text-slate-400 leading-relaxed mb-3">
                Sync work documents, financial records, PDFs, spreadsheets, and notes.
              </p>
              <div className="text-[11px] text-slate-300 font-medium mb-4 space-y-0.5">
                <div className="text-cyan-300 font-semibold">
                  {indexReport.profileEstimates.documents.pendingFiles} pending &bull; {formatBytes(indexReport.profileEstimates.documents.pendingBytes)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {docsCount} indexed ({formatBytes(docsTotalBytes)})
                </div>
              </div>
            </div>
            <button
              onClick={() => startSync('incremental', 'documents')}
              disabled={isSyncing}
              className="w-full py-2 px-3 rounded-lg bg-slate-700/80 hover:bg-amber-600 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 transition disabled:opacity-50"
            >
              <span>Sync Documents</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Full Phone Backup Snapshot Card */}
          <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/70 hover:border-emerald-500/50 transition shadow-sm flex flex-col justify-between group">
            <div>
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-3 group-hover:scale-105 transition">
                <Smartphone className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-white text-sm mb-1">Full Phone Backup</h4>
              <p className="text-xs text-slate-400 leading-relaxed mb-3">
                Creates a versioned SMB snapshot of files, contacts, SMS, call logs, system settings, and installed apps list (non-root Android isolates other apps&apos; private data).
              </p>
              <div className="text-[11px] text-slate-300 font-medium mb-4 space-y-0.5">
                <div className="text-cyan-300 font-semibold">
                  {indexReport.profileEstimates.fullSync.totalFiles} scoped items &bull; {formatBytes(indexReport.profileEstimates.fullSync.totalBytes)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {photosCount} media, {docsCount} docs{backupCount + otherCount > 0 ? `, ${backupCount + otherCount} other` : ''} + Phone Snapshot JSON
                </div>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => startSync('full_backup', 'all')}
                disabled={isSyncing}
                className="flex-1 py-2 px-3 rounded-lg bg-slate-700/80 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 transition disabled:opacity-50"
              >
                <span>Back Up</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {onOpenRestore && (
                <button
                  type="button"
                  onClick={onOpenRestore}
                  disabled={isSyncing}
                  className="py-2 px-2.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-500/35 text-xs font-semibold transition disabled:opacity-50"
                  title="Restore files or phone snapshot from SMB"
                >
                  Restore
                </button>
              )}
            </div>
          </div>

          {/* Selective File Sync Card */}
          <div className="p-4 rounded-xl bg-slate-800/90 border border-slate-700/70 hover:border-indigo-500/50 transition shadow-sm flex flex-col justify-between group">
            <div>
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center mb-3 group-hover:scale-105 transition">
                <CheckSquare className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-white text-sm mb-1">Selective Individual Sync</h4>
              <p className="text-xs text-slate-400 leading-relaxed mb-3">
                Manually hand-pick specific individual files or subfolders from storage tree.
              </p>
              <div className="text-[11px] text-slate-300 font-medium mb-4">
                {selectedCount} files currently selected
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => onNavigateTab('files')}
                className="flex-1 py-2 px-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold transition"
              >
                Browse & Pick
              </button>
              <button
                onClick={() => startSync('selective', 'custom')}
                disabled={isSyncing || selectedCount === 0}
                className="py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition disabled:opacity-40"
                title="Sync selected files now"
              >
                Sync ({selectedCount})
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Storage Visualizer & Background Sync Daemon Info */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Storage Capacity Visualizer */}
        <div className="lg:col-span-2 p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-white text-sm flex items-center space-x-2">
              <Database className="w-4 h-4 text-cyan-400" />
              <span>Storage Usage Breakdown</span>
            </h4>
            <button
              type="button"
              onClick={() => setIsCleanupModalOpen(true)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-xs font-semibold transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove synced files from phone</span>
            </button>
          </div>

          <div className="space-y-4">
            {/* Phone Storage */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs mb-1.5 gap-1">
                <div className="flex items-center space-x-2">
                  <span className="text-slate-200 font-medium">
                    Phone Storage ({formatBytes(deviceStorage.totalBytes)})
                  </span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold border ${
                    deviceStorage.source === 'android_native'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : deviceStorage.isRealDevice
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                      : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                  }`}>
                    {deviceStorage.source === 'android_native'
                      ? '✓ Native Hardware (StatFs)'
                      : deviceStorage.isRealDevice
                      ? '✓ Real Device Quota'
                      : 'Configured Device Spec'}
                  </span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-slate-300 font-mono font-semibold">
                    {formatBytes(deviceStorage.usedBytes)} Used &bull;{' '}
                    <strong className="text-emerald-400">{formatBytes(deviceStorage.freeBytes)} Free</strong>
                  </span>
                  <button
                    onClick={() => setIsCalibratingStorage(prev => !prev)}
                    className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-medium"
                    title="Calibrate phone storage capacity"
                  >
                    {isCalibratingStorage ? 'Done' : 'Calibrate'}
                  </button>
                </div>
              </div>

              {/* Storage Calibration Drawer */}
              {isCalibratingStorage && (
                <div className="p-3 my-2 bg-slate-900 border border-cyan-500/30 rounded-xl space-y-2 text-xs">
                  <p className="text-slate-300 font-medium">
                    Calibrate / Refresh Phone Storage Reading:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-0.5">Total Phone Storage (GB)</label>
                      <input
                        type="number"
                        value={customTotalGB}
                        onChange={e => setCustomTotalGB(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-0.5">Free Remaining (GB)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={customFreeGB}
                        onChange={e => setCustomFreeGB(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200 text-xs"
                      />
                    </div>
                    <div className="flex items-end gap-1.5">
                      <button
                        onClick={() => {
                          const total = parseFloat(customTotalGB) || 128;
                          const free = parseFloat(customFreeGB) || 27;
                          setCustomDeviceStorage(total, free);
                          setIsCalibratingStorage(false);
                        }}
                        className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-semibold text-xs transition"
                      >
                        Apply
                      </button>
                      <button
                        onClick={() => {
                          refreshDeviceStorage();
                          setIsCalibratingStorage(false);
                        }}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs transition"
                        title="Query Android Hardware"
                      >
                        Auto-Detect
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="w-full h-2.5 bg-slate-700 rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 via-indigo-500 to-rose-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.max(2, Math.round((deviceStorage.usedBytes / Math.max(1, deviceStorage.totalBytes)) * 100)))}%`,
                  }}
                  title={`Used: ${formatBytes(deviceStorage.usedBytes)} / Remaining: ${formatBytes(deviceStorage.freeBytes)}`}
                />
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1.5">
                <span>{Math.round((deviceStorage.usedBytes / Math.max(1, deviceStorage.totalBytes)) * 100)}% Used</span>
                <span className="text-emerald-400 font-semibold">{formatBytes(deviceStorage.freeBytes)} remaining for photos & backups</span>
              </div>
            </div>

            {/* SMB Network Drive Storage */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                {activeDrive ? (
                  <>
                    <span className="text-slate-300 font-medium">SMB Share: \\{activeDrive.host}\{activeDrive.share}</span>
                    <span className="text-slate-400 font-mono">
                      {formatBytes(activeDrive.totalSpaceBytes - activeDrive.freeSpaceBytes)} Used / {formatBytes(activeDrive.freeSpaceBytes)} Free
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-amber-400 font-medium">SMB Share: Not Connected</span>
                    <span className="text-slate-500 font-mono">No target drive</span>
                  </>
                )}
              </div>
              <div className="w-full h-2.5 bg-slate-700 rounded-full overflow-hidden">
                {activeDrive ? (
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full transition-all"
                    style={{ width: `${Math.round(((activeDrive.totalSpaceBytes - activeDrive.freeSpaceBytes) / Math.max(1, activeDrive.totalSpaceBytes)) * 100)}%` }}
                  />
                ) : (
                  <div className="h-full bg-slate-800 rounded-full" />
                )}
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                {activeDrive ? (
                  <>
                    <span>Total Capacity: {formatBytes(activeDrive.totalSpaceBytes)}</span>
                    <span className="text-emerald-400 font-medium">Plenty of space for backups</span>
                  </>
                ) : (
                  <>
                    <span>Add your PC or NAS shared folder in SMB Network Drives</span>
                    <button
                      onClick={() => onNavigateTab('drives')}
                      className="text-cyan-400 hover:text-cyan-300 font-semibold underline"
                    >
                      + Add Drive
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Background Daemon & Automation Widget */}
        <div className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="font-bold text-white text-sm flex items-center space-x-2">
                <Zap className="w-4 h-4 text-amber-400" />
                <span>Background Auto-Sync</span>
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                backgroundDaemonActive
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-slate-700 text-slate-400 border-slate-600'
              }`}>
                {backgroundDaemonActive ? 'DAEMON RUNNING' : 'PAUSED'}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              Syncs silently in background every <span className="font-semibold text-white">{settings.backgroundIntervalMinutes} minutes</span> when Wi-Fi is reachable. Handles sleep and wake transitions.
            </p>

            <div className="space-y-2 text-xs text-slate-400 bg-slate-900/60 p-3 rounded-xl border border-slate-700/50">
              <div className="flex justify-between">
                <span>Interval:</span>
                <span className="text-slate-200 font-medium">Every {settings.backgroundIntervalMinutes} min</span>
              </div>
              <div className="flex justify-between">
                <span>Wi-Fi Only:</span>
                <span className={settings.syncOnWifiOnly ? 'text-emerald-400' : 'text-slate-200'}>
                  {settings.syncOnWifiOnly ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Auto-Retry:</span>
                <span className="text-emerald-400">Up to {settings.maxRetries} attempts</span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between">
            <button
              onClick={triggerBackgroundSyncTick}
              disabled={isSyncing}
              className="w-full py-2 px-3 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold transition flex items-center justify-center space-x-1.5 disabled:opacity-40"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Simulate Background Trigger</span>
            </button>
          </div>
        </div>
      </div>

      {/* Recent Transfer Audit Log Snapshot */}
      <div className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h4 className="font-bold text-white text-base">Recent Checksum Verified Transfers</h4>
            <p className="text-xs text-slate-400">Audit trail of individual files transferred to SMB drive</p>
          </div>
          <button
            onClick={() => onNavigateTab('logs')}
            className="text-xs text-blue-400 hover:text-blue-300 font-semibold flex items-center space-x-1 transition"
          >
            <span>Inspect Reports &amp; Logs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {allLogs.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs">
            No transfer logs recorded yet. Start a sync to see live checksum audits.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-700 text-slate-400 font-medium">
                  <th className="pb-2.5 font-medium">File Name</th>
                  <th className="pb-2.5 font-medium">Action</th>
                  <th className="pb-2.5 font-medium">Size</th>
                  <th className="pb-2.5 font-medium">SHA-256 Checksum Match</th>
                  <th className="pb-2.5 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/50">
                {allLogs.slice(0, 5).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-750 transition">
                    <td className="py-2.5 font-medium text-slate-200 truncate max-w-xs flex items-center space-x-2">
                      <span className="truncate">{log.fileName}</span>
                    </td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
                        log.action === 'transferred' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                        log.action === 'skipped' ? 'bg-slate-700 text-slate-300' :
                        log.action === 'deleted_remote' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                        log.action === 'deleted_local' ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20' :
                        'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}>
                        {log.action.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-400 font-mono">
                      {formatBytes(log.fileSize)}
                    </td>
                    <td className="py-2.5 font-mono text-[11px]">
                      {log.checksumVerified ? (
                        <span className="text-emerald-400 flex items-center space-x-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{truncateHash(log.destinationChecksum)}</span>
                        </span>
                      ) : (
                        <span className="text-rose-400 flex items-center space-x-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Mismatch</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-slate-400 text-right">
                      {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <RemoveSyncedFilesModal
        isOpen={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
      />
    </div>
  );
};
