import React, { useEffect, useMemo, useState } from 'react';
import {
  History,
  Download,
  Trash2,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Copy,
  Check,
  BarChart3,
  FolderSearch,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Layers,
  HardDrive,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { SyncLogEntry, SyncSession } from '../types/sync';
import { formatBytes, formatDuration } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';
import { paginateItems, formatShortTime } from '../utils/pagination';
import { buildPhoneIndexReport } from '../utils/indexingReport';

type AuditSubTab = 'reports' | 'logs' | 'diagnostics';

export const AuditLogsView: React.FC = () => {
  const {
    allLogs,
    sessionHistory,
    localFiles,
    remoteFiles,
    settings,
    scanDiagnostics,
    isScanningPhoneMedia,
    refreshNativeDeviceCatalog,
    clearLogs,
    exportLogs,
  } = useSync();

  const [subTab, setSubTab] = useState<AuditSubTab>('reports');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [sessionFilter, setSessionFilter] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(80);
  const [inspectLog, setInspectLog] = useState<SyncLogEntry | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [expandedReportIds, setExpandedReportIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setVisibleCount(80);
  }, [actionFilter, searchQuery, sessionFilter]);

  const indexReport = useMemo(
    () => buildPhoneIndexReport(localFiles, remoteFiles, settings),
    [localFiles, remoteFiles, settings]
  );

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allLogs.filter(log => {
      if (sessionFilter && log.sessionId !== sessionFilter) return false;
      const matchesAction = actionFilter === 'all' || log.action === actionFilter;
      if (!matchesAction) return false;
      if (!q) return true;
      return (
        log.fileName.toLowerCase().includes(q) ||
        log.filePath.toLowerCase().includes(q) ||
        log.sourceChecksum.toLowerCase().includes(q) ||
        (log.reason && log.reason.toLowerCase().includes(q)) ||
        (log.jobName && log.jobName.toLowerCase().includes(q)) ||
        (log.folderGroup && log.folderGroup.toLowerCase().includes(q))
      );
    });
  }, [allLogs, actionFilter, searchQuery, sessionFilter]);

  const pagedLogs = useMemo(
    () => paginateItems(filteredLogs, visibleCount, 80),
    [filteredLogs, visibleCount]
  );

  const { verifiedCount, conflictCount, deletedCount, failedLogCount } = useMemo(() => {
    let verified = 0;
    let conflict = 0;
    let deleted = 0;
    let failed = 0;
    for (const l of allLogs) {
      if (l.checksumVerified && l.action === 'transferred') verified++;
      if (l.action === 'conflict_resolved') conflict++;
      if (l.action === 'deleted_remote') deleted++;
      if (l.action === 'failed') failed++;
    }
    return {
      verifiedCount: verified,
      conflictCount: conflict,
      deletedCount: deleted,
      failedLogCount: failed,
    };
  }, [allLogs]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedHash(id);
    setTimeout(() => setCopiedHash(null), 2000);
  };

  const toggleReportExpand = (sessionId: string) => {
    setExpandedReportIds(prev => ({ ...prev, [sessionId]: !prev[sessionId] }));
  };

  const openLogsForSession = (sessionId: string) => {
    setSessionFilter(sessionId);
    setActionFilter('all');
    setSubTab('logs');
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center space-x-2">
            <History className="w-5 h-5 text-blue-400" />
            <span>Sync Reports, Logs &amp; Index Diagnostics</span>
          </h2>
          <p className="text-xs text-slate-400">
            Inspect per-run sync reports, cryptographic SHA-256 transfer logs, and exact phone folder sizes before syncing.
          </p>
        </div>

        {/* Export & Clear Actions */}
        <div className="flex items-center space-x-2 self-start sm:self-auto">
          <button
            onClick={() => exportLogs('csv')}
            disabled={allLogs.length === 0}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition disabled:opacity-40"
            title="Download CSV spreadsheet"
          >
            <Download className="w-3.5 h-3.5 text-blue-400" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => exportLogs('json')}
            disabled={allLogs.length === 0 && sessionHistory.length === 0}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition disabled:opacity-40"
            title="Download JSON reports, diagnostics & audit logs"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export JSON</span>
          </button>
          <button
            onClick={clearLogs}
            disabled={allLogs.length === 0 && sessionHistory.length === 0}
            className="p-2 rounded-xl bg-slate-800 hover:bg-rose-900/30 text-slate-400 hover:text-rose-400 border border-slate-700 transition disabled:opacity-40"
            title="Clear all logs & session reports"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Recorded Run Reports</span>
          <span className="font-bold text-white text-lg font-mono">{sessionHistory.length}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Verified Uploads</span>
          <span className="font-bold text-emerald-400 text-lg font-mono flex items-center space-x-1">
            <CheckCircle2 className="w-4 h-4" />
            <span>{verifiedCount} files</span>
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Pending Right Now</span>
          <span className="font-bold text-cyan-300 text-lg font-mono">
            {formatBytes(indexReport.profileEstimates.fullSync.pendingBytes)}
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Errors / Conflicts</span>
          <span className="font-bold text-amber-400 text-lg font-mono">
            {failedLogCount} / {conflictCount}
            {deletedCount > 0 ? ` (${deletedCount} del)` : ''}
          </span>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-slate-900 border border-slate-800">
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
            subTab === 'reports'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Run Reports ({sessionHistory.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
            subTab === 'logs'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>File Audit Logs ({allLogs.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('diagnostics')}
          className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
            subTab === 'diagnostics'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
          }`}
        >
          <FolderSearch className="w-3.5 h-3.5" />
          <span>Index &amp; Size Diagnostics</span>
        </button>
      </div>

      {/* SUB-TAB 1: RUN REPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-3">
          {sessionHistory.length === 0 ? (
            <div className="p-12 rounded-2xl bg-slate-800/80 border border-slate-700 text-center text-xs text-slate-400">
              No completed sync runs recorded yet. Start a sync or run a scheduled job to generate detailed folder reports.
            </div>
          ) : (
            sessionHistory.map((session: SyncSession) => {
              const durationMs = Math.max(0, (session.endTime || Date.now()) - session.startTime);
              const isExpanded = Boolean(expandedReportIds[session.id]);
              const skippedFiles = session.skippedFiles ?? 0;
              const skippedBytes = session.skippedBytes ?? 0;
              const failedBytes = session.failedBytes ?? 0;
              const hasBreakdown = Boolean(session.folderBreakdown && session.folderBreakdown.length > 0);

              return (
                <div
                  key={session.id}
                  className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                            session.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : session.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {session.status}
                        </span>
                        <h3 className="font-bold text-white text-sm">
                          {session.jobName || `${session.category} (${session.mode.replace('_', ' ')})`}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 font-mono">
                        {formatShortTime(session.startTime)} &bull; {formatDuration(durationMs)} &bull;{' '}
                        {session.targetUnc || `\\\\${session.smbHost || ''}\\${session.smbShare || ''}`}
                      </p>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      {hasBreakdown && (
                        <button
                          type="button"
                          onClick={() => toggleReportExpand(session.id)}
                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition"
                        >
                          <span>{isExpanded ? 'Hide Folders' : 'Folder Breakdown'}</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openLogsForSession(session.id)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold transition"
                      >
                        View Run Logs
                      </button>
                    </div>
                  </div>

                  {/* Summary Numbers */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-900/60 p-3 rounded-xl border border-slate-700/60">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Uploaded &amp; Verified</span>
                      <span className="font-mono font-bold text-emerald-400">
                        {session.transferredFiles} files ({formatBytes(session.transferredBytes)})
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">Already On SMB (Skipped)</span>
                      <span className="font-mono font-bold text-slate-200">
                        {skippedFiles} files ({formatBytes(skippedBytes)})
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">Planned Queue Size</span>
                      <span className="font-mono font-bold text-cyan-300">
                        {formatBytes(session.totalBytes)} ({session.totalFiles} checked)
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">Failed / Phone Freed</span>
                      <span className={`font-mono font-bold ${session.failedFiles > 0 ? 'text-rose-400' : 'text-slate-300'}`}>
                        {session.failedFiles} failed{failedBytes > 0 ? ` (${formatBytes(failedBytes)})` : ''}
                        {session.deletedLocalFiles ? ` • ${session.deletedLocalFiles} freed` : ''}
                      </span>
                    </div>
                  </div>

                  {session.errorSummary && (
                    <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/30 text-rose-200 text-xs flex items-start space-x-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span className="font-mono text-[11px] break-words">{session.errorSummary}</span>
                    </div>
                  )}

                  {/* Per-Folder Breakdown */}
                  {isExpanded && session.folderBreakdown && (
                    <div className="overflow-x-auto rounded-xl border border-slate-700/70 bg-slate-900/50">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-900 text-slate-400 text-[10px] uppercase">
                          <tr>
                            <th className="py-2 px-3">Phone Folder Source</th>
                            <th className="py-2 px-3">Uploaded</th>
                            <th className="py-2 px-3">Skipped (Synced)</th>
                            <th className="py-2 px-3">Failed</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {session.folderBreakdown.map((fb) => (
                            <tr key={fb.folderGroup}>
                              <td className="py-2 px-3 font-medium text-slate-200">{fb.label}</td>
                              <td className="py-2 px-3 font-mono text-emerald-400">
                                {fb.uploadedCount} ({formatBytes(fb.uploadedBytes)})
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-300">
                                {fb.skippedCount} ({formatBytes(fb.skippedBytes)})
                              </td>
                              <td className={`py-2 px-3 font-mono ${fb.failedCount > 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                                {fb.failedCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUB-TAB 2: FILE AUDIT LOGS */}
      {subTab === 'logs' && (
        <div className="space-y-4">
          {sessionFilter && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-200 flex items-center justify-between">
              <span>
                Showing logs for run <span className="font-mono font-semibold">{sessionFilter}</span>
              </span>
              <button
                type="button"
                onClick={() => setSessionFilter(null)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-blue-300 font-semibold border border-blue-500/30 transition"
              >
                Show All Runs
              </button>
            </div>
          )}

          {/* Filter and Search Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
              {['all', 'transferred', 'skipped', 'deleted_remote', 'deleted_local', 'conflict_resolved', 'failed'].map((actionKey) => (
                <button
                  key={actionKey}
                  onClick={() => setActionFilter(actionKey)}
                  className={`px-3 py-1.5 rounded-lg font-medium capitalize whitespace-nowrap transition ${
                    actionFilter === actionKey
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
                  }`}
                >
                  {actionKey.replace('_', ' ')}
                </button>
              ))}
            </div>

            <div className="relative sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search file, path, job, folder, SHA..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Logs Table */}
          <div className="bg-slate-800/90 border border-slate-700 rounded-2xl overflow-hidden shadow-sm">
            {filteredLogs.length === 0 ? (
              <div className="text-center py-16 text-slate-400 text-xs">
                No transfer logs match your criteria. Run a sync to generate audit records.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/60 border-b border-slate-700 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">File Name, Path &amp; Source</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Size</th>
                      <th className="py-3 px-4">Source SHA-256</th>
                      <th className="py-3 px-4">SMB Destination SHA-256</th>
                      <th className="py-3 px-4">Integrity Status</th>
                      <th className="py-3 px-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/50">
                    {pagedLogs.visibleItems.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-750/50 transition">
                        <td className="py-3 px-4 text-slate-400 whitespace-nowrap font-mono text-[11px]">
                          {formatShortTime(log.timestamp)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-100 max-w-xs truncate" title={log.fileName}>
                            {log.fileName}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono truncate max-w-xs" title={log.filePath}>
                            {log.filePath}
                          </div>
                          {(log.folderGroup || log.jobName) && (
                            <div className="text-[10px] text-cyan-300/80 truncate max-w-xs mt-0.5">
                              {[log.jobName, log.folderGroup].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
                            log.action === 'transferred' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                            log.action === 'skipped' ? 'bg-slate-700 text-slate-300' :
                            log.action === 'deleted_remote' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                            log.action === 'deleted_local' ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20' :
                            log.action === 'failed' ? 'bg-red-500/20 text-red-300 border border-red-500/30' :
                            'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          }`}>
                            {log.action.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                          {formatBytes(log.fileSize)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-cyan-300 whitespace-nowrap">
                          {truncateHash(log.sourceChecksum, 6, 4)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-cyan-300 whitespace-nowrap">
                          {truncateHash(log.destinationChecksum, 6, 4)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {log.checksumVerified ? (
                            <span className="inline-flex items-center space-x-1 text-emerald-400 font-medium text-[11px] bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Matched</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 text-rose-400 font-medium text-[11px] bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Failed</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            onClick={() => setInspectLog(log)}
                            className="text-blue-400 hover:text-blue-300 font-medium hover:underline text-[11px]"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {pagedLogs.totalCount > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
              <span className="text-slate-400 font-mono tabular-nums">
                Showing {pagedLogs.shownCount} of {pagedLogs.totalCount} log entries
              </span>
              <div className="flex items-center space-x-2">
                {visibleCount > 80 && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(80)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium border border-slate-700 transition"
                  >
                    Collapse
                  </button>
                )}
                {pagedLogs.hasMore && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(prev => prev + 80)}
                    className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition"
                  >
                    Show {pagedLogs.nextBatchCount} More ({pagedLogs.remainingCount} remaining)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: INDEX & SIZE DIAGNOSTICS */}
      {subTab === 'diagnostics' && (
        <div className="space-y-5">
          {/* Scanner Summary Banner */}
          <div className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-white text-sm flex items-center space-x-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <span>Estimated Job Sizes vs Already Backed Up</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Shows exact pending upload sizes based on your current SMB drive index and folder scope rules.
                </p>
              </div>
              <button
                type="button"
                disabled={isScanningPhoneMedia}
                onClick={() => void refreshNativeDeviceCatalog('all')}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanningPhoneMedia ? 'animate-spin' : ''}`} />
                <span>{isScanningPhoneMedia ? 'Scanning Phone...' : 'Re-Scan Phone Index'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {[
                {
                  title: 'Photos & Videos Sync',
                  est: indexReport.profileEstimates.photos,
                  note: settings.includeDownloadMediaInPhotos
                    ? 'Includes Camera, Screenshots, Pictures, Movies & /Download media'
                    : 'Camera, Screenshots, Pictures & Movies (/Download videos excluded)',
                },
                {
                  title: 'Documents & PDFs Sync',
                  est: indexReport.profileEstimates.documents,
                  note: 'Documents, PDFs, Office files & Archives',
                },
                {
                  title: 'All-Files Sync (Incremental)',
                  est: indexReport.profileEstimates.fullSync,
                  note: settings.includeDownloadsInFullSync
                    ? 'All indexed folders including /Download'
                    : 'Camera, Docs, Screenshots & Pictures (/Download excluded)',
                },
              ].map((card) => (
                <div key={card.title} className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/70 space-y-1.5">
                  <div className="font-semibold text-white">{card.title}</div>
                  <div className="text-lg font-mono font-bold text-cyan-300">
                    {formatBytes(card.est.pendingBytes)} pending
                  </div>
                  <div className="text-[11px] text-slate-300 font-mono">
                    {card.est.pendingFiles} to upload &bull; {card.est.alreadyBackedUpFiles} already synced ({formatBytes(card.est.alreadyBackedUpBytes)})
                  </div>
                  <div className="text-[10px] text-slate-400">{card.note}</div>
                </div>
              ))}
            </div>

            {scanDiagnostics && (
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 text-xs flex flex-wrap gap-x-5 gap-y-1.5 text-slate-300">
                <span>
                  Last scan: <strong className="text-white font-mono">{formatShortTime(scanDiagnostics.scannedAt)}</strong>
                </span>
                <span>
                  Duplicate paths collapsed: <strong className="text-cyan-300 font-mono">{scanDiagnostics.duplicatePathsRemoved}</strong>
                </span>
                <span>
                  Cache/trash skipped: <strong className="text-slate-200 font-mono">{scanDiagnostics.excludedCacheOrTrashCount}</strong>
                </span>
                <span>
                  Messaging media excluded:{' '}
                  <strong className="text-amber-300 font-mono">
                    {scanDiagnostics.excludedMessagingCount} ({formatBytes(scanDiagnostics.excludedMessagingBytes)})
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Per-Folder Size Breakdown */}
          <div className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-3">
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <HardDrive className="w-4 h-4 text-emerald-400" />
              <span>Storage Breakdown by Phone Folder</span>
            </h3>
            {indexReport.folderBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">No local files indexed yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-700/70">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/70 text-slate-400 text-[10px] uppercase">
                    <tr>
                      <th className="py-2.5 px-3">Folder Group</th>
                      <th className="py-2.5 px-3">Total Indexed</th>
                      <th className="py-2.5 px-3">Already on SMB</th>
                      <th className="py-2.5 px-3">Remaining to Sync</th>
                      <th className="py-2.5 px-3">Auto-Sync Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/50">
                    {indexReport.folderBreakdown.map((fg) => (
                      <tr key={fg.group} className="hover:bg-slate-900/30">
                        <td className="py-2.5 px-3 font-semibold text-slate-100">{fg.label}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-300">
                          {fg.totalCount} ({formatBytes(fg.totalBytes)})
                        </td>
                        <td className="py-2.5 px-3 font-mono text-emerald-400">
                          {fg.backedUpCount} ({formatBytes(fg.backedUpBytes)})
                        </td>
                        <td className="py-2.5 px-3 font-mono text-cyan-300">
                          {fg.pendingCount} ({formatBytes(fg.pendingBytes)})
                        </td>
                        <td className="py-2.5 px-3">
                          {fg.excludedByDefault ? (
                            <span className="text-[11px] text-amber-300 font-medium">
                              {fg.exclusionNote || 'Excluded by default'}
                            </span>
                          ) : (
                            <span className="text-[11px] text-emerald-300 font-medium">Included</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Top Largest Pending Files */}
          <div className="p-5 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-3">
            <div>
              <h3 className="font-bold text-white text-sm">Largest Pending Files Not Yet on SMB</h3>
              <p className="text-xs text-slate-400">
                Highlights the biggest unsynced files contributing to pending transfer sizes.
              </p>
            </div>
            {indexReport.largestPendingFiles.length === 0 ? (
              <p className="text-xs text-emerald-300 py-2">
                All indexed files match your SMB share index (0 pending large files).
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-700/70">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/70 text-slate-400 text-[10px] uppercase">
                    <tr>
                      <th className="py-2.5 px-3">File Name &amp; Path</th>
                      <th className="py-2.5 px-3">Folder Source</th>
                      <th className="py-2.5 px-3">Size</th>
                      <th className="py-2.5 px-3">Included In</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/50">
                    {indexReport.largestPendingFiles.map((pf) => (
                      <tr key={pf.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-100 truncate max-w-xs" title={pf.name}>
                            {pf.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate max-w-xs" title={pf.path}>
                            {pf.path}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{pf.folderLabel}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-amber-300 whitespace-nowrap">
                          {formatBytes(pf.size)}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-300">
                          {pf.includedInPhotosSync
                            ? 'Photos & Full Sync'
                            : pf.includedInFullSync
                            ? 'Full Sync / Docs only'
                            : 'Excluded (Manual Selective only)'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inspect Log Modal */}
      {inspectLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-white text-base">Transfer Audit Certificate</h3>
              </div>
              <button
                onClick={() => setInspectLog(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-400 block mb-0.5">Target File Path</span>
                <p className="font-mono text-slate-200 bg-slate-800 p-2 rounded-lg break-all">
                  {inspectLog.filePath}
                </p>
              </div>

              {(inspectLog.jobName || inspectLog.folderGroup) && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-800 p-2.5 rounded-lg">
                    <span className="text-slate-400 block text-[10px]">Job Profile</span>
                    <span className="font-semibold text-slate-100 text-[11px]">
                      {inspectLog.jobName || 'Manual Sync'}
                    </span>
                  </div>
                  <div className="bg-slate-800 p-2.5 rounded-lg">
                    <span className="text-slate-400 block text-[10px]">Folder Source</span>
                    <span className="font-semibold text-cyan-300 text-[11px]">
                      {inspectLog.folderGroup || 'Device Storage'}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-slate-800 p-2.5 rounded-lg">
                  <span className="text-slate-400 block text-[10px]">Action</span>
                  <span className="font-semibold text-white uppercase text-[11px]">{inspectLog.action.replace('_', ' ')}</span>
                </div>
                <div className="bg-slate-800 p-2.5 rounded-lg">
                  <span className="text-slate-400 block text-[10px]">Transfer Size</span>
                  <span className="font-semibold text-white font-mono text-[11px]">{formatBytes(inspectLog.fileSize)}</span>
                </div>
                <div className="bg-slate-800 p-2.5 rounded-lg">
                  <span className="text-slate-400 block text-[10px]">Duration</span>
                  <span className="font-semibold text-white font-mono text-[11px]">{formatDuration(inspectLog.durationMs)}</span>
                </div>
              </div>

              {inspectLog.reason && (
                <div className="p-3 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200">
                  <span className="text-slate-400 block text-[10px] mb-0.5">Decision Reason</span>
                  <div className="text-[11px]">{inspectLog.reason}</div>
                </div>
              )}

              {/* Conflict info if applicable */}
              {inspectLog.conflictDetails && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
                  <div className="font-bold text-amber-300 text-[11px]">Conflict Policy Triggered:</div>
                  <div className="mt-1 text-[11px]">{inspectLog.conflictDetails.resolution}</div>
                </div>
              )}

              {/* Error Message & Tailscale/VPN diagnostics */}
              {inspectLog.errorMessage && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 space-y-1">
                  <div className="font-bold text-rose-300 text-[11px] flex items-center space-x-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    <span>Error / Failure Diagnosis:</span>
                  </div>
                  <div className="text-[11px] leading-relaxed font-mono">{inspectLog.errorMessage}</div>
                </div>
              )}

              {/* SHA-256 Comparisons */}
              {inspectLog.action !== 'failed' && (
                <div className="space-y-2 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Source SHA-256 Checksum (Phone)</span>
                      <button
                        onClick={() => handleCopy(inspectLog.sourceChecksum, 'src')}
                        className="text-cyan-400 hover:text-cyan-300 flex items-center space-x-1"
                      >
                        {copiedHash === 'src' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3 text-cyan-400" />}
                        <span>Copy</span>
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-cyan-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 break-all select-all">
                      {inspectLog.sourceChecksum}
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Destination SHA-256 Checksum (SMB Share)</span>
                      <button
                        onClick={() => handleCopy(inspectLog.destinationChecksum, 'dst')}
                        className="text-cyan-400 hover:text-cyan-300 flex items-center space-x-1"
                      >
                        {copiedHash === 'dst' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3 text-cyan-400" />}
                        <span>Copy</span>
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-emerald-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 break-all select-all">
                      {inspectLog.destinationChecksum}
                    </p>
                  </div>
                </div>
              )}

              {inspectLog.checksumVerified ? (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center space-x-2 text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-medium">
                    Byte-for-byte cryptographic equivalence verified. Zero file loss.
                  </span>
                </div>
              ) : (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center space-x-2 text-rose-300">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="text-[11px] font-medium">
                    Integrity not verified: connection was interrupted or target was unreachable.
                  </span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setInspectLog(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
              >
                Close Audit Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
