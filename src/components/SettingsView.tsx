import React from 'react';
import {
  Settings,
  ShieldCheck,
  RefreshCw,
  Wifi,
  BatteryCharging,
  Sliders,
  Layers,
  AlertCircle,
  HelpCircle,
  Clock,
  Sparkles,
  Zap,
  BookOpen,
  Download,
  Heart,
  ExternalLink,
  Bug,
  Network,
  Power,
  CheckCircle2,
  FolderSearch,
  Bell,
  ScrollText,
  Smartphone,
  DownloadCloud,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { SyncMode, ConflictPolicy, ChecksumAlgorithm, PhoneBackupOptions } from '../types/sync';
import { ConfigBackupPanel } from './ConfigBackupPanel';
import { VaultSecurityPanel } from './VaultSecurityPanel';
import { AppUpdatesPanel } from './AppUpdatesPanel';
import { AppearancePanel } from './AppearancePanel';
import { buildUserGuideMarkdown } from '../data/userGuide';
import { buildReleaseNotesMarkdown } from '../data/releaseNotes';
import { APP_VERSION, DONATE_URL } from '../version';
import { isTailscaleAddress } from '../utils/tailscale';

interface SettingsViewProps {
  onOpenGuide?: () => void;
  onOpenReleaseNotes?: () => void;
  onOpenBugReport?: () => void;
  onOpenRestore?: () => void;
  showGuideShortcut?: boolean;
  onToggleGuideShortcut?: (enabled: boolean) => void;
}

const DEFAULT_PHONE_BACKUP_OPTIONS: PhoneBackupOptions = {
  includeContacts: true,
  includeSms: true,
  includeCallLogs: true,
  includeSystemSettings: true,
  includeAppInventory: true,
  includeUserApks: false,
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  onOpenGuide,
  onOpenReleaseNotes,
  onOpenBugReport,
  onOpenRestore,
  showGuideShortcut = true,
  onToggleGuideShortcut,
}) => {
  const {
    settings,
    updateSettings,
    backgroundDaemonActive,
    setBackgroundDaemonActive,
    activeDrive,
    tailscaleStatus,
    refreshTailscaleStatus,
    connectTailscaleNow,
    disconnectTailscaleNow,
    scanDiagnostics,
    isScanningPhoneMedia,
    refreshNativeDeviceCatalog,
    notificationStatus,
    requestNotificationPermissionNow,
    openNotificationSettingsNow,
    sendTestNotification,
    phoneBackupPermissionStatus,
    requestPhoneBackupPermissionsNow,
    openWriteSystemSettingsNow,
    backgroundSchedulerStatus,
    rescheduleBackgroundSyncNow,
    openBatteryOptimizationSettingsNow,
    openExactAlarmSettingsNow,
  } = useSync();

  const phoneBackupOpts = settings.phoneBackupOptions || DEFAULT_PHONE_BACKUP_OPTIONS;
  const updatePhoneBackupOpt = (patch: Partial<PhoneBackupOptions>) => {
    updateSettings({
      phoneBackupOptions: {
        ...phoneBackupOpts,
        ...patch,
      },
    });
  };

  const [isTestingTailscale, setIsTestingTailscale] = React.useState<'connect' | 'disconnect' | null>(null);
  const [tailscaleActionFeedback, setTailscaleActionFeedback] = React.useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [notifFeedback, setNotifFeedback] = React.useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const handleGrantNotificationPermission = async () => {
    setNotifFeedback(null);
    const updated = await requestNotificationPermissionNow();
    if (updated.permissionGranted && updated.systemNotificationsEnabled) {
      setNotifFeedback({
        type: 'success',
        message: 'Android notification permission is enabled.',
      });
    } else if (updated.isNative && !updated.permissionGranted) {
      setNotifFeedback({
        type: 'error',
        message:
          'Permission not granted yet. If Android did not show a prompt, tap "Notification Settings" to allow notifications for SMB SyncPro.',
      });
    } else if (!updated.systemNotificationsEnabled) {
      setNotifFeedback({
        type: 'error',
        message: 'System notifications are currently turned off for SMB SyncPro in Android settings.',
      });
    } else {
      setNotifFeedback({
        type: 'info',
        message: updated.permissionGranted
          ? 'Browser notifications enabled.'
          : 'Allow notifications in your browser or install the Android APK.',
      });
    }
  };

  const handleSendTestNotification = async () => {
    setNotifFeedback(null);
    const res = await sendTestNotification();
    if (res.success) {
      setNotifFeedback({
        type: 'success',
        message:
          res.method === 'android'
            ? 'Test notification posted to your Android notification shade.'
            : 'Test browser notification sent.',
      });
    } else {
      setNotifFeedback({
        type: 'error',
        message: res.error || 'Could not post test notification.',
      });
    }
  };

  const handleTestTailscaleConnect = async () => {
    setIsTestingTailscale('connect');
    setTailscaleActionFeedback(null);
    const res = await connectTailscaleNow(activeDrive?.host, activeDrive?.port);
    setIsTestingTailscale(null);
    if (res.success && res.tunnelActive) {
      setTailscaleActionFeedback({
        type: 'success',
        message: res.alreadyActive
          ? `Tailscale tunnel already connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}.`
          : `Tailscale tunnel connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}${
              res.hostReachable && activeDrive ? ` • ${activeDrive.host}:${activeDrive.port} reachable` : ''
            }.`,
      });
    } else {
      setTailscaleActionFeedback({
        type: 'error',
        message:
          res.error ||
          'Tailscale tunnel did not come up in time. Confirm Tailscale is signed in with Unrestricted battery optimization.',
      });
    }
  };

  const handleTestTailscaleDisconnect = async () => {
    setIsTestingTailscale('disconnect');
    setTailscaleActionFeedback(null);
    const res = await disconnectTailscaleNow();
    setIsTestingTailscale(null);
    if (res.success) {
      setTailscaleActionFeedback({
        type: 'info',
        message: 'Requested Tailscale VPN disconnect.',
      });
    } else {
      setTailscaleActionFeedback({
        type: 'error',
        message: res.error || 'Could not disconnect Tailscale automatically.',
      });
    }
  };

  const handleDownloadGuide = () => {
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
  };

  const handleDownloadReleaseNotes = () => {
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
  };

  return (
    <div className="space-y-6 pb-12 max-w-4xl mx-auto">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center space-x-2">
          <Settings className="w-5 h-5 text-blue-400" />
          <span>Sync Settings & Policies</span>
        </h2>
        <p className="text-xs text-slate-400">
          Configure synchronization behavior, conflict resolution rules, network resilience, and checksum validation.
        </p>
      </div>

      {/* Material Design 3 Preview & Classic Rollback */}
      <AppearancePanel />

      {/* Interactive User Guide & Release Notes */}
      <section className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-blue-400" />
              <span>User Guide &amp; Release Notes</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Step-by-step setup instructions, Android permissions, version-by-version release notes, and offline Markdown downloads.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Open User Guide</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadGuide}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Guide (.md)</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60">
          <div>
            <div className="font-semibold text-white text-xs flex items-center space-x-1.5">
              <ScrollText className="w-3.5 h-3.5 text-cyan-400" />
              <span>What&apos;s New &amp; Release Notes (v{APP_VERSION})</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Browse every version update, bug fix, and security addition offline inside the app.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {onOpenReleaseNotes && (
              <button
                type="button"
                onClick={onOpenReleaseNotes}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition whitespace-nowrap"
              >
                <ScrollText className="w-3.5 h-3.5" />
                <span>Open Release Notes</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadReleaseNotes}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Notes (.md)</span>
            </button>
          </div>
        </div>

        {onToggleGuideShortcut && (
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer text-xs gap-3">
            <div>
              <span className="font-semibold text-white block">
                Show &ldquo;Guide&rdquo; button in top toolbar
              </span>
              <span className="text-[11px] text-slate-400">
                Keep quick access visible in the header or turn it off to open the guide only from Settings or the footer.
              </span>
            </div>
            <input
              type="checkbox"
              checked={showGuideShortcut}
              onChange={(e) => onToggleGuideShortcut(e.target.checked)}
              className="w-4 h-4 rounded text-blue-600 shrink-0"
            />
          </label>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-700/60">
          <div>
            <div className="font-semibold text-white text-xs flex items-center space-x-1.5">
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <span>Support &amp; Bug Reports</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Report bugs directly by email or leave an optional tip via Monzo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {onOpenBugReport && (
              <button
                type="button"
                onClick={onOpenBugReport}
                className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 text-xs font-semibold transition whitespace-nowrap"
              >
                <Bug className="w-3.5 h-3.5 text-amber-400" />
                <span>Report Bug</span>
              </button>
            )}
            <a
              href={DONATE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 text-xs font-semibold transition whitespace-nowrap"
            >
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <span>Donate</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>
        </div>
      </section>

      {/* SMB Credential Vault (6-10 Digit PIN Protection) */}
      <VaultSecurityPanel />

      {/* App Updates & GitHub Releases */}
      <AppUpdatesPanel />

      {/* Encrypted Configuration Export & Import */}
      <ConfigBackupPanel />

      {/* Full Phone Backup Snapshot & Restore from SMB */}
      <section className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <Smartphone className="w-4 h-4 text-cyan-400" />
              <span>Full Phone Snapshot &amp; Restore from SMB</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Include Contacts, SMS, Call Logs, System Preferences, and Installed App Lists in Full Backup runs, or restore files and snapshots to a phone.
            </p>
          </div>
          {onOpenRestore && (
            <button
              type="button"
              onClick={onOpenRestore}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition shrink-0"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              <span>Open Restore from SMB</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void requestPhoneBackupPermissionsNow()}
            className="min-h-[40px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Grant Contacts, SMS &amp; Call Log Permissions</span>
          </button>

          {phoneBackupPermissionStatus.isNative && (
            <button
              type="button"
              onClick={() => openWriteSystemSettingsNow()}
              className="min-h-[40px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {phoneBackupPermissionStatus.writeSettingsGranted
                  ? 'Modify System Settings Allowed'
                  : 'Allow Modify System Settings'}
              </span>
            </button>
          )}
        </div>

        {phoneBackupPermissionStatus.isNative && (
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-700/70 text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Contacts:{' '}
              <strong className={phoneBackupPermissionStatus.contactsGranted ? 'text-emerald-400' : 'text-amber-300'}>
                {phoneBackupPermissionStatus.contactsGranted ? 'Granted' : 'Needed'}
              </strong>
            </span>
            <span>
              SMS Read:{' '}
              <strong className={phoneBackupPermissionStatus.smsReadGranted ? 'text-emerald-400' : 'text-amber-300'}>
                {phoneBackupPermissionStatus.smsReadGranted ? 'Granted' : 'Needed'}
              </strong>
            </span>
            <span>
              Call Logs:{' '}
              <strong className={phoneBackupPermissionStatus.callLogGranted ? 'text-emerald-400' : 'text-amber-300'}>
                {phoneBackupPermissionStatus.callLogGranted ? 'Granted' : 'Needed'}
              </strong>
            </span>
            <span>
              System Settings:{' '}
              <strong className={phoneBackupPermissionStatus.writeSettingsGranted ? 'text-emerald-400' : 'text-slate-300'}>
                {phoneBackupPermissionStatus.writeSettingsGranted ? 'Write Allowed' : 'Read-Only'}
              </strong>
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">Contacts (vCard .vcf + JSON)</span>
              <span className="text-[11px] text-slate-400">Back up and restore phone contacts cleanly across phones.</span>
            </div>
            <input
              type="checkbox"
              checked={phoneBackupOpts.includeContacts}
              onChange={(e) => updatePhoneBackupOpt({ includeContacts: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">SMS Messages Archive</span>
              <span className="text-[11px] text-slate-400">Exports readable text history; restores to Downloads unless default SMS app.</span>
            </div>
            <input
              type="checkbox"
              checked={phoneBackupOpts.includeSms}
              onChange={(e) => updatePhoneBackupOpt({ includeSms: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">Call Logs History</span>
              <span className="text-[11px] text-slate-400">Backs up and restores incoming, outgoing, and missed call records.</span>
            </div>
            <input
              type="checkbox"
              checked={phoneBackupOpts.includeCallLogs}
              onChange={(e) => updatePhoneBackupOpt({ includeCallLogs: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">Android System Settings</span>
              <span className="text-[11px] text-slate-400">Saves safe Settings.System keys (brightness, timeouts, sound/vibration).</span>
            </div>
            <input
              type="checkbox"
              checked={phoneBackupOpts.includeSystemSettings}
              onChange={(e) => updatePhoneBackupOpt({ includeSystemSettings: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">Installed Apps List (Inventory)</span>
              <span className="text-[11px] text-slate-400">Records package names, app labels, and versions in the snapshot manifest.</span>
            </div>
            <input
              type="checkbox"
              checked={phoneBackupOpts.includeAppInventory}
              onChange={(e) => updatePhoneBackupOpt({ includeAppInventory: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">Include User App APK Installers</span>
              <span className="text-[11px] text-slate-400">Exports base .apk installers for side-loading (can add several GB on SMB).</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(phoneBackupOpts.includeUserApks)}
              onChange={(e) => updatePhoneBackupOpt({ includeUserApks: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed bg-slate-900/50 border border-slate-700/60 rounded-xl p-3">
          <strong className="text-slate-200">Android Platform Scope Note:</strong> Standard non-rooted Android isolates each installed app&apos;s private internal sandbox (<span className="font-mono text-slate-300">/data/data/&lt;package&gt;</span>), so SMB SyncPro cannot read or restore logins or databases owned by third-party apps. Photos, documents, Contacts, SMS, Call Logs, safe System Settings, and app inventories/APKs are backed up directly and honestly.
        </p>
      </section>

      {/* Sync Mode Selection Section */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-white text-sm flex items-center space-x-2">
            <Layers className="w-4 h-4 text-cyan-400" />
            <span>Default Synchronization Mode</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Choose how changes between your phone and the SMB drive folder are reconciled.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          {/* Incremental */}
          <div
            onClick={() => updateSettings({ mode: 'incremental' })}
            className={`p-4 rounded-xl border cursor-pointer transition flex flex-col justify-between ${
              settings.mode === 'incremental'
                ? 'bg-blue-600/15 border-blue-500 text-white ring-1 ring-blue-500/40'
                : 'bg-slate-900/60 border-slate-700/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-sm">Incremental</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Safest
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Only adds new or modified files to SMB. Never deletes or removes any files already on the remote drive.
              </p>
            </div>
          </div>

          {/* Mirror */}
          <div
            onClick={() => updateSettings({ mode: 'mirror' })}
            className={`p-4 rounded-xl border cursor-pointer transition flex flex-col justify-between ${
              settings.mode === 'mirror'
                ? 'bg-blue-600/15 border-blue-500 text-white ring-1 ring-blue-500/40'
                : 'bg-slate-900/60 border-slate-700/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-sm">Mirror</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Exact Copy
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Keeps folder identical to phone. If you delete a photo or doc on your phone, it is removed from SMB share.
              </p>
            </div>
          </div>

          {/* Full Backup */}
          <div
            onClick={() => updateSettings({ mode: 'full_backup' })}
            className={`p-4 rounded-xl border cursor-pointer transition flex flex-col justify-between ${
              settings.mode === 'full_backup'
                ? 'bg-blue-600/15 border-blue-500 text-white ring-1 ring-blue-500/40'
                : 'bg-slate-900/60 border-slate-700/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-sm">Full Backup</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  Snapshot
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Creates a distinct, timestamped snapshot directory on the SMB drive for complete phone recovery.
              </p>
            </div>
          </div>
        </div>

        {settings.mode === 'mirror' && (
          <div className="pt-2">
            <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.deleteToTrashFirst}
                onChange={e => updateSettings({ deleteToTrashFirst: e.target.checked })}
                className="rounded text-blue-500"
              />
              <span>Move deleted files to remote `.smb_trash/` folder before permanent purge</span>
            </label>
          </div>
        )}
      </div>

      {/* Conflict Resolution Policies */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-white text-sm flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-400" />
            <span>Conflict Resolution Policy</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Defines automatic or interactive behavior when a file exists on both the phone and SMB drive with different timestamps or contents.
          </p>
        </div>

        <div className="space-y-2.5 pt-1 text-xs">
          {[
            {
              id: 'keep_newer',
              title: 'Keep Newer (Recommended)',
              desc: 'Compares last modified timestamps; whichever copy is more recent will overwrite the older one.',
            },
            {
              id: 'keep_local',
              title: 'Keep Local (Phone Always Wins)',
              desc: 'Always overwrite the SMB network copy with the phone version, even if SMB was modified later.',
            },
            {
              id: 'keep_remote',
              title: 'Keep Remote (Network Drive Wins)',
              desc: 'Preserves the copy on the SMB share and skips transferring conflicting local changes.',
            },
            {
              id: 'keep_both',
              title: 'Keep Both (Auto-Rename with Suffix)',
              desc: 'Saves both copies by uploading the phone file with a timestamped suffix: e.g. "photo_phone_conflict_20261024.jpg".',
            },
            {
              id: 'ask_user',
              title: 'Ask User (Interactive Dialog)',
              desc: 'Pauses sync and opens a visual comparison dialog displaying dates, sizes, and hashes for manual decision.',
            },
          ].map((item) => (
            <label
              key={item.id}
              className={`flex items-start space-x-3 p-3 rounded-xl border cursor-pointer transition ${
                settings.conflictPolicy === item.id
                  ? 'bg-amber-500/10 border-amber-500/40 text-white'
                  : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:border-slate-600'
              }`}
            >
              <input
                type="radio"
                name="conflictPolicy"
                value={item.id}
                checked={settings.conflictPolicy === item.id}
                onChange={() => updateSettings({ conflictPolicy: item.id as ConflictPolicy })}
                className="mt-0.5 text-amber-500"
              />
              <div>
                <span className="font-semibold text-slate-100 block">{item.title}</span>
                <span className="text-[11px] text-slate-400 leading-snug">{item.desc}</span>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Network & Intermittent Connectivity Handling */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-5">
        <div>
          <h3 className="font-bold text-white text-sm flex items-center space-x-2">
            <Wifi className="w-4 h-4 text-emerald-400" />
            <span>Background Automation & Connectivity Rules</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Control background execution, power constraints, and resilience against intermittent Wi-Fi drops.
          </p>
        </div>

        <div className="space-y-4 text-xs">
          {/* Background Run Toggle */}
          <div className="flex items-center justify-between p-3.5 bg-slate-900/60 rounded-xl border border-slate-700/60">
            <div>
              <span className="font-semibold text-white block">Run in Background</span>
              <span className="text-slate-400 text-[11px]">
                Keeps syncing photos and files via Android&apos;s native AlarmManager &amp; Foreground Service even when the app is closed or swiped away.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.backgroundSyncEnabled}
              onChange={e => {
                updateSettings({ backgroundSyncEnabled: e.target.checked });
                setBackgroundDaemonActive(e.target.checked);
              }}
              className="w-4 h-4 rounded text-blue-600"
            />
          </div>

          {backgroundSchedulerStatus.isNative && (
            <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-700/70 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-white flex items-center space-x-1.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Native Android Scheduler Status</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${
                    backgroundSchedulerStatus.ignoringBatteryOptimizations
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {backgroundSchedulerStatus.ignoringBatteryOptimizations
                    ? 'Battery: Unrestricted'
                    : 'Battery: Restricted (May Sleep)'}
                </span>
              </div>

              <div className="text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Next Wakeup:{' '}
                  <strong className="text-cyan-300">
                    {backgroundSchedulerStatus.alarmScheduled && backgroundSchedulerStatus.nextAlarmAt > 0
                      ? `${new Date(backgroundSchedulerStatus.nextAlarmAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}${backgroundSchedulerStatus.nextJobName ? ` (${backgroundSchedulerStatus.nextJobName})` : ''}`
                      : 'None armed'}
                  </strong>
                </span>
                <span>
                  Exact Alarms:{' '}
                  <strong className={backgroundSchedulerStatus.canScheduleExactAlarms ? 'text-emerald-400' : 'text-amber-300'}>
                    {backgroundSchedulerStatus.canScheduleExactAlarms ? 'Allowed' : 'Permission Needed'}
                  </strong>
                </span>
                <span>
                  JobScheduler Fallback:{' '}
                  <strong className={backgroundSchedulerStatus.jobSchedulerActive ? 'text-emerald-400' : 'text-slate-400'}>
                    {backgroundSchedulerStatus.jobSchedulerActive ? 'Active' : 'Idle'}
                  </strong>
                </span>
              </div>

              {backgroundSchedulerStatus.lastNativeRunSummary && (
                <p className="text-[11px] text-slate-400">
                  Last headless run ({backgroundSchedulerStatus.lastNativeRunStatus || 'info'} at{' '}
                  {backgroundSchedulerStatus.lastNativeRunAt > 0
                    ? new Date(backgroundSchedulerStatus.lastNativeRunAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'unknown'}
                  ): {backgroundSchedulerStatus.lastNativeRunSummary}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {!backgroundSchedulerStatus.ignoringBatteryOptimizations && (
                  <button
                    type="button"
                    onClick={() => openBatteryOptimizationSettingsNow()}
                    className="min-h-[38px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition"
                  >
                    <BatteryCharging className="w-3.5 h-3.5" />
                    <span>Allow Unrestricted Battery</span>
                  </button>
                )}
                {!backgroundSchedulerStatus.canScheduleExactAlarms && (
                  <button
                    type="button"
                    onClick={() => openExactAlarmSettingsNow()}
                    className="min-h-[38px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/40 font-semibold transition"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Allow Exact Alarms</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => rescheduleBackgroundSyncNow()}
                  className="min-h-[38px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Re-Arm Schedule</span>
                </button>
              </div>
            </div>
          )}

          {/* Sync Frequency */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-slate-300 block mb-1 font-medium">Background Sync Interval</label>
              <select
                value={settings.backgroundIntervalMinutes}
                onChange={e => updateSettings({ backgroundIntervalMinutes: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value={15}>Every 15 minutes</option>
                <option value={30}>Every 30 minutes (Standard)</option>
                <option value={60}>Every 1 hour</option>
                <option value={360}>Every 6 hours</option>
                <option value={1440}>Daily (Once per day)</option>
              </select>
            </div>

            <div>
              <label className="text-slate-300 block mb-1 font-medium">Auto-Retry on Intermittent Disconnect</label>
              <select
                value={settings.maxRetries}
                onChange={e => updateSettings({ maxRetries: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value={1}>1 Retry attempt</option>
                <option value={3}>3 Retry attempts with exponential backoff</option>
                <option value={5}>5 Retry attempts (High Resilience)</option>
                <option value={10}>10 Retry attempts</option>
              </select>
            </div>
          </div>

          {/* Wi-Fi & Charging constraints */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center space-x-2.5 p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.syncOnWifiOnly}
                onChange={e => updateSettings({ syncOnWifiOnly: e.target.checked })}
                className="rounded text-blue-600"
              />
              <div>
                <span className="font-semibold text-white block">Sync on Wi-Fi Only</span>
                <span className="text-[11px] text-slate-400">Never consume cellular 4G/5G data</span>
              </div>
            </label>

            <label className="flex items-center space-x-2.5 p-3 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.syncOnChargingOnly}
                onChange={e => updateSettings({ syncOnChargingOnly: e.target.checked })}
                className="rounded text-blue-600"
              />
              <div>
                <span className="font-semibold text-white block">Sync Only When Charging</span>
                <span className="text-[11px] text-slate-400">Conserves battery life during daytime</span>
              </div>
            </label>
          </div>

          {/* Interactive Network Drop Simulator Toggle */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-amber-950/40 to-slate-900 border border-amber-500/30">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center space-x-2 font-bold text-amber-300">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>Interactive Test: Simulate Intermittent Packet Drops</span>
                </div>
                <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                  Turn this ON to test the app's real-time error recovery. During sync, packet loss will be simulated to showcase the automatic retry, seamless resume, and checksum verification without corrupting files.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.simulateIntermittentNetwork}
                onChange={e => updateSettings({ simulateIntermittentNetwork: e.target.checked })}
                className="w-5 h-5 rounded text-amber-500 shrink-0 mt-1"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Tailscale VPN Automation (Android APK) */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <Network className="w-4 h-4 text-cyan-400" />
              <span>Tailscale VPN Automation (Android APK)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Automatically bring up your Tailscale tunnel before SMB sync jobs start and optionally disconnect once transfers finish.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border ${
                tailscaleStatus.tunnelActive
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : tailscaleStatus.installed
                  ? 'bg-slate-900 text-slate-300 border-slate-700'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              {tailscaleStatus.tunnelActive
                ? `Connected${tailscaleStatus.tailscaleIp ? ` (${tailscaleStatus.tailscaleIp})` : ''}`
                : tailscaleStatus.installed
                ? 'Tunnel Disconnected'
                : 'Tailscale Not Detected'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              const snap = refreshTailscaleStatus();
              setTailscaleActionFeedback({
                type: 'info',
                message: snap.tunnelActive
                  ? `Tailscale tunnel active${snap.tailscaleIp ? ` (${snap.tailscaleIp})` : ''}.`
                  : snap.installed
                  ? 'Tailscale is installed and currently disconnected.'
                  : 'Tailscale Android package (com.tailscale.ipn) not detected on this device.',
              });
            }}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
            <span>Refresh Status</span>
          </button>

          <button
            type="button"
            disabled={isTestingTailscale !== null}
            onClick={handleTestTailscaleConnect}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold transition"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{isTestingTailscale === 'connect' ? 'Connecting...' : 'Connect Tailscale'}</span>
          </button>

          <button
            type="button"
            disabled={isTestingTailscale !== null}
            onClick={handleTestTailscaleDisconnect}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/50 disabled:opacity-50 text-slate-200 hover:text-rose-200 border border-slate-700 hover:border-rose-500/40 font-semibold transition"
          >
            <Power className="w-3.5 h-3.5 text-rose-400" />
            <span>{isTestingTailscale === 'disconnect' ? 'Disconnecting...' : 'Disconnect Tailscale'}</span>
          </button>
        </div>

        {tailscaleActionFeedback && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-xs flex items-start space-x-2 ${
              tailscaleActionFeedback.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                : tailscaleActionFeedback.type === 'error'
                ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                : 'bg-slate-900 border-slate-700 text-slate-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
            <span>{tailscaleActionFeedback.message}</span>
          </div>
        )}

        <div className="space-y-3 text-xs pt-1">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Auto-connect Tailscale before sync
              </span>
              <span className="text-[11px] text-slate-400">
                Wakes Tailscale (`com.tailscale.ipn`) and waits for the tunnel before starting SMB uploads or scheduled overnight backups.
                {activeDrive && isTailscaleAddress(activeDrive.host)
                  ? ` Active drive ${activeDrive.host} uses a Tailscale address.`
                  : ''}
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.autoConnectTailscale)}
              onChange={(e) => updateSettings({ autoConnectTailscale: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Auto-disconnect Tailscale after sync completes
              </span>
              <span className="text-[11px] text-slate-400">
                Closes the Tailscale VPN tunnel once the sync job finishes (whether it succeeds, finds nothing new, or fails).
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.autoDisconnectTailscale)}
              onChange={(e) => updateSettings({ autoDisconnectTailscale: e.target.checked })}
              className="w-4 h-4 rounded text-cyan-500 shrink-0"
            />
          </label>

          {settings.autoDisconnectTailscale && (
            <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/40 border border-slate-700/50 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-200 block">
                  Only disconnect if SMB SyncPro turned Tailscale on
                </span>
                <span className="text-[11px] text-slate-400">
                  Recommended: preserves Tailscale when you turned it on manually earlier, while disconnecting cleanly after overnight auto-connects.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.tailscaleDisconnectOnlyIfStartedByApp !== false}
                onChange={(e) =>
                  updateSettings({ tailscaleDisconnectOnlyIfStartedByApp: e.target.checked })
                }
                className="w-4 h-4 rounded text-cyan-500 shrink-0"
              />
            </label>
          )}
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Note: Keep Tailscale signed in on Android and set to <span className="text-slate-200 font-medium">Unrestricted</span> battery optimization so background broadcasts from scheduled jobs connect reliably while the screen is off. Per-job overrides can also be set inside <span className="text-slate-200 font-medium">Sync Jobs</span>.
        </p>
      </div>

      {/* Android Job Notifications */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <Bell className="w-4 h-4 text-emerald-400" />
              <span>Android Job Notifications</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Post a system notification whenever a backup job runs, even when 0 new files needed syncing. Uncheck any condition below to quiet specific alerts.
            </p>
          </div>

          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border shrink-0 self-start sm:self-auto ${
              notificationStatus.permissionGranted && notificationStatus.systemNotificationsEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            {notificationStatus.isNative
              ? notificationStatus.permissionGranted && notificationStatus.systemNotificationsEnabled
                ? 'Android Alerts Allowed'
                : !notificationStatus.systemNotificationsEnabled
                ? 'Blocked in Android Settings'
                : 'Permission Required'
              : notificationStatus.permissionGranted
              ? 'Browser Alerts Allowed'
              : 'Android APK / Permission Needed'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(!notificationStatus.permissionGranted || !notificationStatus.systemNotificationsEnabled) && (
            <button
              type="button"
              onClick={handleGrantNotificationPermission}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Grant Notification Permission</span>
            </button>
          )}

          {notificationStatus.isNative && (
            <button
              type="button"
              onClick={() => openNotificationSettingsNow()}
              className="min-h-[44px] inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition"
            >
              <Settings className="w-3.5 h-3.5 text-slate-400" />
              <span>Notification Settings</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSendTestNotification}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-emerald-950/60 text-emerald-300 border border-emerald-500/35 font-semibold transition"
          >
            <Bell className="w-3.5 h-3.5 text-emerald-400" />
            <span>Send Test Notification</span>
          </button>
        </div>

        {notifFeedback && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-xs flex items-start space-x-2 ${
              notifFeedback.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                : notifFeedback.type === 'error'
                ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                : 'bg-slate-900 border-slate-700 text-slate-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{notifFeedback.message}</span>
          </div>
        )}

        <div className="space-y-2.5 text-xs pt-1">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/75 border border-slate-700 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Enable backup job notifications
              </span>
              <span className="text-[11px] text-slate-400">
                Master switch for all Android system notifications when backup jobs run.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.notifyOnComplete !== false}
              onChange={(e) => updateSettings({ notifyOnComplete: e.target.checked })}
              className="w-4 h-4 rounded text-emerald-500 shrink-0"
            />
          </label>

          <div className={`space-y-2 pl-2 sm:pl-3 border-l-2 border-slate-700/70 ${settings.notifyOnComplete === false ? 'opacity-50 pointer-events-none' : ''}`}>
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/55 border border-slate-700/60 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-100 block">
                  Notify when files are uploaded or cleaned up
                </span>
                <span className="text-[11px] text-slate-400">
                  Shows uploaded file count, total MB/GB transferred, and destination folder.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyWhenFilesUploaded !== false}
                onChange={(e) => updateSettings({ notifyWhenFilesUploaded: e.target.checked })}
                className="w-4 h-4 rounded text-emerald-500 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/55 border border-slate-700/60 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-100 block">
                  Notify when job runs with 0 new files synced
                </span>
                <span className="text-[11px] text-slate-400">
                  Confirms scheduled jobs actually ran overnight even if everything was already backed up.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyWhenNoChanges !== false}
                onChange={(e) => updateSettings({ notifyWhenNoChanges: e.target.checked })}
                className="w-4 h-4 rounded text-emerald-500 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/55 border border-slate-700/60 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-100 block">
                  Notify on errors or failed transfers
                </span>
                <span className="text-[11px] text-slate-400">
                  High-priority alert if SMB is unreachable, Tailscale failed to connect, Vault is locked, or files failed verification.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnErrors !== false}
                onChange={(e) => updateSettings({ notifyOnErrors: e.target.checked })}
                className="w-4 h-4 rounded text-emerald-500 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/55 border border-slate-700/60 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-100 block">
                  Notify when scheduled run is paused or cancelled (e.g., Wi-Fi / Charging required)
                </span>
                <span className="text-[11px] text-slate-400">
                  Alerts once when a due job cannot start because Wi-Fi or charging constraints are unmet, or if cancelled mid-run.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnSkippedOrPaused !== false}
                onChange={(e) => updateSettings({ notifyOnSkippedOrPaused: e.target.checked })}
                className="w-4 h-4 rounded text-emerald-500 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/55 border border-slate-700/60 cursor-pointer gap-3">
              <div>
                <span className="font-semibold text-slate-100 block">
                  Also notify for manual syncs started from Dashboard
                </span>
                <span className="text-[11px] text-slate-400">
                  Uncheck to limit notifications strictly to scheduled Sync Jobs.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyForManualSyncs !== false}
                onChange={(e) => updateSettings({ notifyForManualSyncs: e.target.checked })}
                className="w-4 h-4 rounded text-emerald-500 shrink-0"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Checksum & Integrity Guarantees */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-white text-sm flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span>Zero-Loss Checksum Verification Engine</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Every transferred file undergoes mandatory post-transfer verification against destination SMB file system.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-1">
          <div>
            <label className="text-slate-300 block mb-1 font-medium">Hashing Algorithm</label>
            <select
              value={settings.checksumAlgorithm}
              onChange={e => updateSettings({ checksumAlgorithm: e.target.value as ChecksumAlgorithm })}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
            >
              <option value="SHA-256">SHA-256 (Cryptographic Integrity - 256-bit)</option>
              <option value="MD5">MD5 (Legacy Fast Hash - 128-bit)</option>
              <option value="CRC32">CRC32 (Basic Polynomial Check)</option>
            </select>
          </div>

          <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-700/60 flex flex-col justify-center">
            <span className="font-semibold text-emerald-400 text-xs flex items-center space-x-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Strict Zero-Loss Transfer Enforced</span>
            </span>
            <span className="text-[11px] text-slate-400 mt-1">
              If the destination checksum does not match the source hash byte-for-byte, the file is automatically quarantined and scheduled for re-transmission.
            </span>
          </div>
        </div>
      </div>

      {/* Phone Indexing Scope & Audit Logging */}
      <div className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white text-sm flex items-center space-x-2">
              <FolderSearch className="w-4 h-4 text-indigo-400" />
              <span>Phone Indexing Scope &amp; Audit Logging</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Keep Photos &amp; Full Sync jobs compact by excluding chat caches and download folders unless you explicitly opt in.
            </p>
          </div>
          <button
            type="button"
            disabled={isScanningPhoneMedia}
            onClick={() => void refreshNativeDeviceCatalog('all')}
            className="min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 text-xs font-semibold transition shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-400 ${isScanningPhoneMedia ? 'animate-spin' : ''}`} />
            <span>{isScanningPhoneMedia ? 'Scanning Phone...' : 'Re-Scan Phone Index'}</span>
          </button>
        </div>

        {scanDiagnostics && (
          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-700/70 text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Indexed: <strong className="text-white">{scanDiagnostics.indexedFileCount} files</strong>
            </span>
            <span>
              Duplicates filtered: <strong className="text-cyan-300">{scanDiagnostics.duplicatePathsRemoved}</strong>
            </span>
            <span>
              Cache/trash skipped: <strong className="text-slate-200">{scanDiagnostics.excludedCacheOrTrashCount}</strong>
            </span>
            {!scanDiagnostics.includeMessagingMedia && scanDiagnostics.excludedMessagingCount > 0 && (
              <span>
                Messaging excluded: <strong className="text-amber-300">{scanDiagnostics.excludedMessagingCount} files</strong>
              </span>
            )}
          </div>
        )}

        <div className="space-y-3 text-xs pt-1">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Include WhatsApp, Telegram &amp; Signal media folders
              </span>
              <span className="text-[11px] text-slate-400">
                Off by default. Turning this ON includes forwarded videos/stickers inside Android/media and chat folders in the index and sync jobs.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.includeMessagingMedia)}
              onChange={(e) => updateSettings({ includeMessagingMedia: e.target.checked })}
              className="w-4 h-4 rounded text-indigo-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Include /Download videos &amp; images in Photos &amp; Videos sync
              </span>
              <span className="text-[11px] text-slate-400">
                Off by default so browser-downloaded clips don&apos;t inflate your camera roll backup. Camera, Screenshots, and Pictures are always included.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.includeDownloadMediaInPhotos)}
              onChange={(e) => updateSettings({ includeDownloadMediaInPhotos: e.target.checked })}
              className="w-4 h-4 rounded text-indigo-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Include /Download folder in All-Files &amp; Full Backup jobs
              </span>
              <span className="text-[11px] text-slate-400">
                Off by default so large APK installers, ZIP archives, and downloaded videos aren&apos;t uploaded automatically unless opted in (or picked manually).
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.includeDownloadsInFullSync)}
              onChange={(e) => updateSettings({ includeDownloadsInFullSync: e.target.checked })}
              className="w-4 h-4 rounded text-indigo-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3">
            <div>
              <span className="font-semibold text-white block">
                Log every skipped unchanged file in audit history
              </span>
              <span className="text-[11px] text-slate-400">
                Off by default. Keeps the first 20 skips plus a condensed summary per run so thousands of already-synced files never crowd out upload or error logs.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.logSkippedFiles)}
              onChange={(e) => updateSettings({ logSkippedFiles: e.target.checked })}
              className="w-4 h-4 rounded text-indigo-500 shrink-0"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
