import React, { useState } from 'react';
import {
  CalendarClock,
  Plus,
  Play,
  Clock,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Edit2,
  Wifi,
  BatteryCharging,
  Layers,
  ArrowRight,
  ShieldCheck,
  Pause,
  Repeat,
  Sparkles,
  Network,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import {
  SyncJob,
  ScheduleType,
  SyncCategory,
  SyncMode,
  ConflictPolicy,
} from '../types/sync';
import { formatScheduleDescription } from '../utils/syncEngine';
import { isUnsafeMirrorDeleteCombo } from '../utils/syncedCleanup';
import { resolveTailscalePolicy } from '../utils/tailscale';
import { RemoveSyncedFilesModal } from './RemoveSyncedFilesModal';

type TailscaleModeOption = NonNullable<SyncJob['tailscaleMode']>;

export const SyncJobsView: React.FC = () => {
  const {
    jobs,
    addSyncJob,
    updateSyncJob,
    deleteSyncJob,
    toggleSyncJob,
    runSyncJob,
    getLastSyncError,
    getLastSyncOutcome,
    smbDrives,
    activeSession,
    nativeMediaPermissionGranted,
    requestNativeMediaAccess,
    isVaultConfigured,
    isVaultUnlocked,
    vaultMeta,
    settings,
    backgroundDaemonActive,
    backgroundSchedulerStatus,
    openBatteryOptimizationSettingsNow,
    openExactAlarmSettingsNow,
  } = useSync();

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState<boolean>(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [jobBanner, setJobBanner] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Form State
  const [name, setName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [category, setCategory] = useState<SyncCategory>('photos');
  const [mode, setMode] = useState<SyncMode>('incremental');
  const [targetDriveId, setTargetDriveId] = useState<string>(smbDrives[0]?.id || '');
  const [targetSubfolder, setTargetSubfolder] = useState<string>('/Backups');
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('keep_newer');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('daily');
  const [intervalMinutes, setIntervalMinutes] = useState<number>(60);
  const [timeOfDay, setTimeOfDay] = useState<string>('02:00');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0]); // Sunday
  const [wifiOnly, setWifiOnly] = useState<boolean>(true);
  const [chargingOnly, setChargingOnly] = useState<boolean>(true);
  const [deleteOriginalsAfterSync, setDeleteOriginalsAfterSync] = useState<boolean>(false);
  const [tailscaleMode, setTailscaleMode] = useState<TailscaleModeOption>('inherit');

  const isSyncing = activeSession?.status === 'running';

  const activeJobsCount = jobs.filter(j => j.enabled).length;

  // Find nearest next run time
  const scheduledJobs = jobs.filter(j => j.enabled && j.nextRunTime && j.nextRunTime > Date.now());
  scheduledJobs.sort((a, b) => (a.nextRunTime || 0) - (b.nextRunTime || 0));
  const nextDueJob = scheduledJobs[0];

  const formatCountdown = (targetTime?: number) => {
    if (!targetTime) return 'Manual / Not scheduled';
    const diffMs = targetTime - Date.now();
    if (diffMs <= 0) return 'Due now';
    const diffMins = Math.floor(diffMs / (1000 * 60));
    if (diffMins < 60) return `In ${diffMins} min${diffMins === 1 ? '' : 's'}`;
    const diffHours = Math.floor(diffMins / 60);
    const remMins = diffMins % 60;
    if (diffHours < 24) return `In ${diffHours}h ${remMins}m`;
    const diffDays = Math.floor(diffHours / 24);
    return `In ${diffDays} day${diffDays === 1 ? '' : 's'}`;
  };

  const handleOpenCreateModal = () => {
    setEditingJobId(null);
    setName('');
    setDescription('');
    setCategory('photos');
    setMode('incremental');
    setTargetDriveId(smbDrives[0]?.id || '');
    setTargetSubfolder('/Photos_Backup');
    setConflictPolicy('keep_newer');
    setScheduleType('daily');
    setIntervalMinutes(60);
    setTimeOfDay('02:00');
    setDaysOfWeek([0]);
    setWifiOnly(true);
    setChargingOnly(true);
    setDeleteOriginalsAfterSync(false);
    setTailscaleMode('inherit');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (job: SyncJob) => {
    setEditingJobId(job.id);
    setName(job.name);
    setDescription(job.description || '');
    setCategory(job.category);
    setMode(job.mode);
    setTargetDriveId(job.targetDriveId);
    setTargetSubfolder(job.targetSubfolder);
    setConflictPolicy(job.conflictPolicy);
    setScheduleType(job.schedule.type);
    setIntervalMinutes(job.schedule.intervalMinutes || 60);
    setTimeOfDay(job.schedule.timeOfDay || '02:00');
    setDaysOfWeek(job.schedule.daysOfWeek || [0]);
    setWifiOnly(job.wifiOnly);
    setChargingOnly(job.chargingOnly);
    setDeleteOriginalsAfterSync(job.mode === 'mirror' ? false : Boolean(job.deleteOriginalsAfterSync));
    setTailscaleMode(job.tailscaleMode || 'inherit');
    setIsModalOpen(true);
  };

  const handleSaveJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;

    const safeDeleteAfterSync = !isUnsafeMirrorDeleteCombo(mode, deleteOriginalsAfterSync) && deleteOriginalsAfterSync;

    const jobPayload = {
      name,
      description,
      enabled: true,
      category,
      mode,
      targetDriveId,
      targetSubfolder: targetSubfolder.startsWith('/') ? targetSubfolder : `/${targetSubfolder}`,
      conflictPolicy,
      schedule: {
        type: scheduleType,
        intervalMinutes: scheduleType === 'interval' ? Number(intervalMinutes) : undefined,
        timeOfDay: scheduleType === 'daily' || scheduleType === 'weekly' ? timeOfDay : undefined,
        daysOfWeek: scheduleType === 'weekly' ? daysOfWeek : undefined,
      },
      wifiOnly,
      chargingOnly,
      deleteOriginalsAfterSync: safeDeleteAfterSync,
      tailscaleMode,
    };

    if (editingJobId) {
      updateSyncJob(editingJobId, jobPayload);
    } else {
      addSyncJob(jobPayload);
    }

    setIsModalOpen(false);
  };

  const toggleDayOfWeek = (dayIndex: number) => {
    setDaysOfWeek(prev =>
      prev.includes(dayIndex)
        ? prev.length > 1 ? prev.filter(d => d !== dayIndex) : prev
        : [...prev, dayIndex].sort()
    );
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center space-x-2">
            <CalendarClock className="w-5 h-5 text-indigo-400" />
            <span>Sync Jobs & Independent Schedules</span>
          </h2>
          <p className="text-xs text-slate-400">
            Create independent sync jobs with separate targets, customized schedules (interval, daily, or weekly), and power rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsCleanupModalOpen(true)}
            className="min-h-[44px] flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-xs font-semibold transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove synced files from phone</span>
          </button>

          <button
            onClick={handleOpenCreateModal}
            className="min-h-[44px] flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/30 transition"
          >
            <Plus className="w-4 h-4" />
            <span>New Sync Job</span>
          </button>
        </div>
      </div>

      {jobBanner && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-center space-x-2 ${
            jobBanner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : jobBanner.type === 'warning'
              ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          {jobBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                jobBanner.type === 'warning' ? 'text-amber-400' : 'text-rose-400'
              }`}
            />
          )}
          <span>{jobBanner.text}</span>
        </div>
      )}

      {!nativeMediaPermissionGranted && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-start space-x-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-100">Photos &amp; Videos permission needed for automatic backups</p>
              <p className="text-amber-200/80 mt-0.5">
                Grant Android storage/media access so scheduled jobs can automatically read and back up newly taken camera photos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestNativeMediaAccess}
            className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0"
          >
            Grant Photos Permission
          </button>
        </div>
      )}

      {isVaultConfigured && !isVaultUnlocked && !vaultMeta?.keystoreBackgroundSync && activeJobsCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/40 flex items-start space-x-2.5 text-xs text-amber-200">
          <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-amber-100">
              Credential Vault is locked — overnight jobs need Keystore or unlock
            </p>
            <p className="text-amber-200/80 mt-0.5">
              Scheduled jobs targeting password-protected SMB drives will pause until you unlock the Vault with your PIN or enable Android Hardware Keystore unattended sync in Settings.
            </p>
          </div>
        </div>
      )}

      {backgroundSchedulerStatus.isNative &&
        (!backgroundSchedulerStatus.ignoringBatteryOptimizations ||
          !backgroundSchedulerStatus.canScheduleExactAlarms) &&
        activeJobsCount > 0 && (
          <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-start space-x-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-100">
                  Android background power settings needed for closed-app &amp; overnight syncs
                </p>
                <p className="text-amber-200/80 mt-0.5">
                  {!backgroundSchedulerStatus.ignoringBatteryOptimizations
                    ? 'Android / Samsung battery optimization can sleep scheduled alarms when the app is swiped closed. Allow Unrestricted battery for reliable headless runs.'
                    : 'Allow Exact Alarms so scheduled jobs wake Android at your exact configured time.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!backgroundSchedulerStatus.ignoringBatteryOptimizations && (
                <button
                  type="button"
                  onClick={() => openBatteryOptimizationSettingsNow()}
                  className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap"
                >
                  Allow Unrestricted Battery
                </button>
              )}
              {!backgroundSchedulerStatus.canScheduleExactAlarms && (
                <button
                  type="button"
                  onClick={() => openExactAlarmSettingsNow()}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/40 font-semibold text-xs whitespace-nowrap"
                >
                  Allow Exact Alarms
                </button>
              )}
            </div>
          </div>
        )}

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Active Scheduled Jobs</span>
          <div className="flex items-center justify-between">
            <span className="font-bold text-white text-xl font-mono">
              {activeJobsCount} <span className="text-xs font-normal text-slate-400">of {jobs.length} enabled</span>
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Earliest Upcoming Sync</span>
          <div className="font-bold text-cyan-400 text-base font-mono truncate">
            {nextDueJob ? (
              <span>{formatCountdown(nextDueJob.nextRunTime)} ({nextDueJob.name})</span>
            ) : (
              <span className="text-slate-400">No scheduled jobs due</span>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-800/80 border border-slate-700/80">
          <span className="text-slate-400 block mb-1">Background Execution Daemon</span>
          {!backgroundDaemonActive || !settings.backgroundSyncEnabled ? (
            <div className="flex items-center space-x-1.5 text-amber-400 font-semibold">
              <Pause className="w-4 h-4 shrink-0" />
              <span>Paused in Settings</span>
            </div>
          ) : backgroundSchedulerStatus.isNative ? (
            <div className="space-y-1">
              <div className="flex items-center space-x-1.5 text-emerald-400 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {backgroundSchedulerStatus.alarmScheduled && backgroundSchedulerStatus.nextAlarmAt > 0
                    ? `Android Alarm: ${new Date(backgroundSchedulerStatus.nextAlarmAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : backgroundSchedulerStatus.jobSchedulerActive
                    ? 'Android JobScheduler Armed'
                    : 'Waiting for enabled job'}
                </span>
              </div>
              {backgroundSchedulerStatus.lastNativeRunAt > 0 && (
                <p className="text-[11px] text-slate-400 truncate">
                  Last headless run ({backgroundSchedulerStatus.lastNativeRunStatus || 'done'}):{' '}
                  {new Date(backgroundSchedulerStatus.lastNativeRunAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
            </div>
          ) : (
            <div className="flex items-center space-x-1.5 text-emerald-400 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Web Preview Loop Active</span>
            </div>
          )}
        </div>
      </div>

      {/* Jobs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {jobs.map((job) => {
          const targetDrive = smbDrives.find(d => d.id === job.targetDriveId) || smbDrives[0];

          return (
            <div
              key={job.id}
              className={`min-w-0 p-5 rounded-2xl bg-slate-800/90 border transition shadow-sm flex flex-col justify-between ${
                job.enabled
                  ? 'border-slate-700 hover:border-slate-600 bg-gradient-to-b from-slate-800 to-slate-900'
                  : 'border-slate-800 bg-slate-900/50 opacity-70'
              }`}
            >
              <div className="min-w-0">
                {/* Header row with switch */}
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-2 min-w-0">
                      <h3 className="font-bold text-white text-base truncate min-w-0">{job.name}</h3>
                      <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        job.category === 'photos' ? 'bg-rose-500/10 text-rose-300 border-rose-500/20' :
                        job.category === 'documents' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' :
                        job.category === 'backup' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' :
                        'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
                      }`}>
                        {job.category.toUpperCase()}
                      </span>
                    </div>
                    {job.description && (
                      <p className="text-xs text-slate-400 mt-1 leading-snug break-words">{job.description}</p>
                    )}
                  </div>

                  {/* Toggle enable switch */}
                  <button
                    onClick={() => toggleSyncJob(job.id)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
                      job.enabled ? 'bg-blue-600' : 'bg-slate-700'
                    }`}
                    title={job.enabled ? 'Click to disable job' : 'Click to enable job'}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        job.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Target Drive & Folder Info */}
                <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-700/60 text-xs font-mono mb-3 space-y-1">
                  <div className="flex items-center space-x-1.5 text-slate-200 truncate">
                    <HardDrive className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">
                      {targetDrive ? `\\\\${targetDrive.host}\\${targetDrive.share}` : 'No target SMB drive assigned'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 pl-5 truncate">
                    Folder: <span className="text-cyan-300">{job.targetSubfolder}</span> &bull; Mode: <span className="text-slate-200 capitalize">{job.mode.replace('_', ' ')}</span>
                  </div>
                </div>

                {/* Schedule & Timing Card */}
                <div className="p-3 rounded-xl bg-indigo-950/20 border border-indigo-500/20 text-xs text-indigo-200 mb-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5 font-semibold text-indigo-300">
                      <Clock className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{formatScheduleDescription(job.schedule)}</span>
                    </div>
                    <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-indigo-900/40 text-indigo-200 border border-indigo-500/30">
                      {job.enabled ? formatCountdown(job.nextRunTime) : 'Paused'}
                    </span>
                  </div>

                  {job.lastRunSummary && (
                    <div className="text-[11px] text-slate-400 pt-1.5 border-t border-indigo-500/20 flex items-center justify-between">
                      <span className="truncate">Last run: {job.lastRunSummary}</span>
                      {job.lastRunTime && (
                        <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                          {new Date(job.lastRunTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Constraint Badges */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mb-4">
                  {job.wifiOnly && (
                    <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-slate-700/60 text-slate-300">
                      <Wifi className="w-3 h-3 text-blue-400" />
                      <span>Wi-Fi Only</span>
                    </span>
                  )}
                  {job.chargingOnly && (
                    <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-slate-700/60 text-slate-300">
                      <BatteryCharging className="w-3 h-3 text-amber-400" />
                      <span>Charging Only</span>
                    </span>
                  )}
                  {job.deleteOriginalsAfterSync && job.mode !== 'mirror' && (
                    <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <Trash2 className="w-3 h-3 text-amber-400" />
                      <span>Move &amp; Delete Originals</span>
                    </span>
                  )}
                  {(() => {
                    const tsPolicy = resolveTailscalePolicy(settings, job.tailscaleMode);
                    if (tsPolicy.connectBeforeSync) {
                      return (
                        <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          <Network className="w-3 h-3 text-cyan-400" />
                          <span>
                            {tsPolicy.disconnectAfterSync
                              ? 'Tailscale Auto (Connect & Disconnect)'
                              : 'Tailscale Auto-Connect'}
                          </span>
                        </span>
                      );
                    }
                    if (job.tailscaleMode === 'off') {
                      return (
                        <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                          <Network className="w-3 h-3 text-slate-500" />
                          <span>Tailscale Auto: Off</span>
                        </span>
                      );
                    }
                    return null;
                  })()}
                  <span className="text-[10px] text-slate-400">
                    Conflict: <span className="text-slate-300 font-medium">{job.conflictPolicy.replace('_', ' ')}</span>
                  </span>
                </div>
              </div>

              {/* Bottom Actions */}
              <div className="pt-3 border-t border-slate-700/60 flex items-center justify-between gap-2">
                <button
                  onClick={async () => {
                    setJobBanner(null);
                    const status = await runSyncJob(job.id);
                    const outcome = getLastSyncOutcome();
                    const movedNote =
                      outcome?.deletedLocalCount && outcome.deletedLocalCount > 0
                        ? ` (${outcome.deletedLocalCount} verified original${outcome.deletedLocalCount === 1 ? '' : 's'} removed from phone)`
                        : '';
                    if (status === 'completed') {
                      if (outcome && outcome.uploadedCount > 0) {
                        setJobBanner({
                          type: 'success',
                          text: `Job "${job.name}" uploaded ${outcome.uploadedCount} SHA-256 verified file(s) to ${outcome.targetUnc}${
                            outcome.skippedCount > 0 ? ` (${outcome.skippedCount} already synced)` : ''
                          }${movedNote}.`,
                        });
                      } else if (outcome && outcome.skippedCount > 0) {
                        setJobBanner({
                          type: 'success',
                          text: `Job "${job.name}" verified ${outcome.skippedCount} file(s) already matching ${outcome.targetUnc} (0 new uploads needed)${movedNote}.`,
                        });
                      } else {
                        setJobBanner({
                          type: 'success',
                          text: `Job "${job.name}" completed for ${job.category} (${job.targetSubfolder}).`,
                        });
                      }
                    } else if (status === 'warning') {
                      const emptyCatalog = outcome && outcome.status === 'completed' && outcome.totalPlanned === 0;
                      setJobBanner({
                        type: 'warning',
                        text: emptyCatalog
                          ? `Job "${job.name}" found 0 local ${job.category === 'all' ? 'files' : job.category} in app storage to upload to ${job.targetSubfolder}. Import files first.`
                          : `Job "${job.name}" paused: check Wi-Fi/Charging constraints in the job configuration.`,
                      });
                    } else if (status === 'failed') {
                      setJobBanner({
                        type: 'error',
                        text:
                          getLastSyncError() ||
                          `Job "${job.name}" failed: check SMB connectivity, Vault PIN unlock, or Audit Logs for details.`,
                      });
                    }
                  }}
                  disabled={isSyncing}
                  className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition shadow-sm disabled:opacity-50"
                  title="Execute this sync job immediately"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Run Job Now</span>
                </button>

                <button
                  onClick={() => handleOpenEditModal(job)}
                  className="p-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-300 hover:text-white transition"
                  title="Edit schedule and settings"
                >
                  <Edit2 className="w-4 h-4" />
                </button>

                {jobs.length > 1 && (
                  <button
                    onClick={() => deleteSyncJob(job.id)}
                    className="p-2 rounded-xl bg-slate-700 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 transition"
                    title="Delete job"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Job Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <CalendarClock className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-white text-base">
                  {editingJobId ? 'Edit Sync Job & Schedule' : 'Create New Scheduled Sync Job'}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveJob} className="space-y-4 text-xs">
              {/* Job Name & Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-slate-300 block mb-1 font-medium">Job Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Nightly Photos Backup, Hourly Docs Mirror"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-300 block mb-1 font-medium">Description (Optional)</label>
                  <input
                    type="text"
                    placeholder="Brief description of this job's purpose"
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Target SMB Drive & Subfolder */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-medium">Target SMB Drive</label>
                  <select
                    value={targetDriveId}
                    onChange={e => setTargetDriveId(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  >
                    {smbDrives.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} (\\\\{d.host}\\{d.share})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-medium">Subfolder on Share</label>
                  <input
                    type="text"
                    placeholder="/PhoneBackups"
                    value={targetSubfolder}
                    onChange={e => setTargetSubfolder(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Category & Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-medium">Data Category</label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value as SyncCategory)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="photos">Photos & Videos (Media Roll)</option>
                    <option value="documents">Documents, PDFs & Sheets</option>
                    <option value="backup">Full Phone Snapshot (Files, Contacts, SMS, Calls, Settings)</option>
                    <option value="all">All Storage Combined</option>
                    <option value="custom">Selective File Set</option>
                  </select>
                </div>

                <div>
                  <label className="text-slate-300 block mb-1 font-medium">Sync Mode</label>
                  <select
                    value={mode}
                    onChange={e => {
                      const nextMode = e.target.value as SyncMode;
                      setMode(nextMode);
                      if (nextMode === 'mirror') {
                        setDeleteOriginalsAfterSync(false);
                      }
                    }}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="incremental">Incremental (Add new only - Safest)</option>
                    <option value="mirror">Mirror (Sync deletions to remote)</option>
                    <option value="full_backup">Full Backup (Timestamped Container)</option>
                    <option value="selective">Selective Pick</option>
                  </select>
                </div>
              </div>

              {/* SCHEDULE CONFIGURATION PER JOB */}
              <div className="p-4 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-slate-200 font-semibold flex items-center space-x-1.5">
                    <Repeat className="w-4 h-4 text-indigo-400" />
                    <span>Schedule Type for this Job</span>
                  </label>
                  <span className="text-[11px] text-indigo-300 font-mono">Independent Schedule</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['interval', 'daily', 'weekly', 'manual'] as ScheduleType[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setScheduleType(st)}
                      className={`py-2 px-2.5 rounded-lg font-semibold text-xs capitalize transition ${
                        scheduleType === st
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-slate-900/60 text-slate-400 hover:text-white border border-slate-700'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {/* Interval options */}
                {scheduleType === 'interval' && (
                  <div className="pt-1">
                    <label className="text-slate-300 block mb-1">Repeat Frequency</label>
                    <select
                      value={intervalMinutes}
                      onChange={e => setIntervalMinutes(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value={15}>Every 15 minutes</option>
                      <option value={30}>Every 30 minutes</option>
                      <option value={60}>Every 1 hour</option>
                      <option value={120}>Every 2 hours</option>
                      <option value={360}>Every 6 hours</option>
                      <option value={720}>Every 12 hours</option>
                    </select>
                  </div>
                )}

                {/* Daily options */}
                {scheduleType === 'daily' && (
                  <div className="pt-1">
                    <label className="text-slate-300 block mb-1">Time of Day (24-hour)</label>
                    <input
                      type="time"
                      value={timeOfDay}
                      onChange={e => setTimeOfDay(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                {/* Weekly options */}
                {scheduleType === 'weekly' && (
                  <div className="pt-1 space-y-2">
                    <label className="text-slate-300 block">Days of the Week</label>
                    <div className="grid grid-cols-7 gap-1">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dayName, idx) => {
                        const isSelected = daysOfWeek.includes(idx);
                        return (
                          <button
                            key={dayName}
                            type="button"
                            onClick={() => toggleDayOfWeek(idx)}
                            className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-700'
                            }`}
                          >
                            {dayName}
                          </button>
                        );
                      })}
                    </div>
                    <div>
                      <label className="text-slate-300 block mb-1">Execution Time</label>
                      <input
                        type="time"
                        value={timeOfDay}
                        onChange={e => setTimeOfDay(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Conflict Policy & Constraints */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-medium">Conflict Policy</label>
                  <select
                    value={conflictPolicy}
                    onChange={e => setConflictPolicy(e.target.value as ConflictPolicy)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="keep_newer">Keep Newer (Timestamp comparison)</option>
                    <option value="keep_local">Keep Local (Phone overwrites SMB)</option>
                    <option value="keep_remote">Keep Remote (SMB wins)</option>
                    <option value="keep_both">Keep Both (Auto-rename)</option>
                    <option value="ask_user">Ask User (Interactive prompt)</option>
                  </select>
                </div>

                <div className="space-y-2 pt-5">
                  <label className="flex items-center space-x-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wifiOnly}
                      onChange={e => setWifiOnly(e.target.checked)}
                      className="rounded text-indigo-500"
                    />
                    <span>Run on Wi-Fi Only</span>
                  </label>

                  <label className="flex items-center space-x-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={chargingOnly}
                      onChange={e => setChargingOnly(e.target.checked)}
                      className="rounded text-indigo-500"
                    />
                    <span>Run Only When Device is Charging</span>
                  </label>
                </div>
              </div>

              {/* Move & Delete Originals Option */}
              <div className={`p-3.5 rounded-xl border space-y-1.5 ${
                mode === 'mirror'
                  ? 'bg-slate-900/60 border-slate-800 opacity-70'
                  : deleteOriginalsAfterSync
                  ? 'bg-amber-950/35 border-amber-500/40'
                  : 'bg-slate-800/60 border-slate-700/80'
              }`}>
                <label className={`flex items-start space-x-2.5 ${mode === 'mirror' ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={mode === 'mirror' ? false : deleteOriginalsAfterSync}
                    disabled={mode === 'mirror'}
                    onChange={e => setDeleteOriginalsAfterSync(e.target.checked)}
                    className="rounded text-amber-500 mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-100">
                      Delete original files from phone after verified move
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                      {mode === 'mirror'
                        ? 'Disabled in Mirror mode: mirror sync removes remote SMB copies when phone files disappear.'
                        : 'Only deletes each original phone file after SMB readback confirms its SHA-256 checksum matches byte-for-byte.'}
                    </p>
                  </div>
                </label>
              </div>

              {/* Tailscale VPN Automation Per Job */}
              <div className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/80 space-y-1.5">
                <label className="text-slate-200 font-semibold flex items-center space-x-1.5">
                  <Network className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Tailscale VPN Automation</span>
                </label>
                <select
                  value={tailscaleMode}
                  onChange={e => setTailscaleMode(e.target.value as TailscaleModeOption)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="inherit">
                    Use global Settings (
                    {settings.autoConnectTailscale
                      ? settings.autoDisconnectTailscale
                        ? 'Connect & Disconnect'
                        : 'Auto-Connect Only'
                      : 'Disabled'}
                    )
                  </option>
                  <option value="connect_and_disconnect">
                    Auto-Connect before job &amp; Disconnect after completion
                  </option>
                  <option value="connect_only">
                    Auto-Connect before job (Stay connected)
                  </option>
                  <option value="off">
                    Do not change Tailscale for this job
                  </option>
                </select>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Automatically starts your Tailscale tunnel before connecting to SMB and can tear it down cleanly after overnight backups complete.
                </p>
              </div>

              <div className="pt-4 border-t border-slate-800 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md"
                >
                  {editingJobId ? 'Save Changes' : 'Create Sync Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <RemoveSyncedFilesModal
        isOpen={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
      />
    </div>
  );
};
