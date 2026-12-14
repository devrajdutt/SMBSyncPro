import React from 'react';
import {
  HardDrive,
  FolderSync,
  Files,
  Settings,
  History,
  Wifi,
  WifiOff,
  BatteryCharging,
  Battery,
  ShieldCheck,
  Radio,
  CalendarClock,
  Smartphone,
  Download,
  Images,
  Lock,
  Unlock,
  BookOpen,
  Heart,
  Bug,
  Network,
  Loader2,
  X,
  ScrollText,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { VaultAuthModal } from './VaultAuthModal';
import { DONATE_URL } from '../version';

interface NavbarProps {
  currentTab: 'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs';
  setCurrentTab: (tab: 'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs') => void;
  onOpenApkModal: () => void;
  onOpenGuide?: () => void;
  onOpenReleaseNotes?: () => void;
  onOpenBugReport?: () => void;
  showGuideShortcut?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  onOpenApkModal,
  onOpenGuide,
  onOpenReleaseNotes,
  onOpenBugReport,
  showGuideShortcut = true,
}) => {
  const [isVaultModalOpen, setIsVaultModalOpen] = React.useState(false);
  const [isTogglingTailscale, setIsTogglingTailscale] = React.useState(false);
  const [tailscaleNotice, setTailscaleNotice] = React.useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const {
    activeDrive,
    activeSession,
    isWifiConnected,
    setIsWifiConnected,
    isCharging,
    setIsCharging,
    backgroundDaemonActive,
    setBackgroundDaemonActive,
    jobs,
    isDemoMode,
    isVaultConfigured,
    isVaultUnlocked,
    lockCredentialVault,
    tailscaleStatus,
    refreshTailscaleStatus,
    connectTailscaleNow,
    disconnectTailscaleNow,
  } = useSync();

  const isSyncing = activeSession?.status === 'running';
  const isPaused = activeSession?.status === 'paused';
  const activeJobsCount = jobs.filter(j => j.enabled).length;

  React.useEffect(() => {
    if (!tailscaleNotice) return;
    const timer = setTimeout(() => setTailscaleNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [tailscaleNotice]);

  const handleToggleTailscale = async () => {
    if (isTogglingTailscale) return;
    const current = refreshTailscaleStatus();

    if (current.tunnelActive) {
      if (isSyncing || isPaused) {
        setTailscaleNotice({
          type: 'error',
          message: 'Sync is active — finish, pause, or cancel the sync before disconnecting Tailscale.',
        });
        return;
      }
      setIsTogglingTailscale(true);
      try {
        const res = await disconnectTailscaleNow();
        if (res.success) {
          setTailscaleNotice({
            type: 'info',
            message: 'Tailscale VPN tunnel disconnected.',
          });
        } else {
          setTailscaleNotice({
            type: 'error',
            message: res.error || 'Could not disconnect Tailscale VPN tunnel.',
          });
        }
      } finally {
        setIsTogglingTailscale(false);
      }
      return;
    }

    setIsTogglingTailscale(true);
    try {
      const res = await connectTailscaleNow();
      if (res.success) {
        setTailscaleNotice({
          type: 'success',
          message: res.alreadyActive
            ? `Tailscale already connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}.`
            : `Tailscale connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}.`,
        });
      } else {
        setTailscaleNotice({
          type: 'error',
          message: res.error || 'Could not start Tailscale VPN tunnel.',
        });
      }
    } finally {
      setIsTogglingTailscale(false);
    }
  };

  return (
    <>
    <header className="sticky top-0 z-40 bg-slate-900 border-b border-slate-800 text-white shadow-lg">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 h-16">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-2 sm:space-x-3 cursor-pointer min-w-0 overflow-hidden" onClick={() => setCurrentTab('dashboard')}>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-400 flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
              <FolderSync className={`w-4 h-4 sm:w-5 sm:h-5 text-white ${isSyncing ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0 overflow-hidden">
              <div className="flex items-center space-x-1.5 sm:space-x-2">
                <span className="font-bold text-sm sm:text-lg tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text text-transparent truncate">
                  SMB SyncPro
                </span>
                <span className="hidden sm:inline-block text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 whitespace-nowrap">
                  SMB 3.1.1
                </span>
                {isDemoMode && (
                  <span className="text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                    Demo
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400 hidden sm:block">
                Phone &bull; Windows Network Drive Sync
              </div>
            </div>
          </div>

          {/* Active SMB Drive Pill */}
          <div
            onClick={() => setCurrentTab('drives')}
            className={`hidden lg:flex items-center space-x-2.5 px-3 py-1.5 rounded-lg border cursor-pointer transition text-xs ${
              activeDrive
                ? 'bg-slate-800/80 border-slate-700/60 hover:border-slate-600'
                : 'bg-amber-950/20 border-amber-500/40 hover:border-amber-500/70'
            }`}
            title={activeDrive ? 'Click to manage SMB network drives' : 'Click to add your Windows SMB network drive'}
          >
            <HardDrive className={`w-3.5 h-3.5 ${activeDrive ? 'text-cyan-400' : 'text-amber-400'}`} />
            <div className="flex flex-col text-left">
              {activeDrive ? (
                <>
                  <span className="font-medium text-slate-200">
                    \\{activeDrive.host}\{activeDrive.share}
                  </span>
                  <div className="flex items-center space-x-1.5 text-[10px]">
                    <span className={`inline-block w-1.5 h-1.5 rounded-full ${activeDrive.connected ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50' : 'bg-amber-400'}`} />
                    <span className={activeDrive.connected ? 'text-emerald-400' : 'text-amber-400'}>
                      {activeDrive.connected ? `${activeDrive.latencyMs}ms ping` : 'Standby'}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <span className="font-medium text-amber-300">No SMB Drive</span>
                  <span className="text-[10px] text-slate-400">Click to connect PC/NAS</span>
                </>
              )}
            </div>
          </div>

          {/* Device, Network Status & APK Download button */}
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0 min-w-0 overflow-x-auto scrollbar-none">
            {isVaultConfigured && (
              <button
                type="button"
                onClick={() => (isVaultUnlocked ? lockCredentialVault() : setIsVaultModalOpen(true))}
                className={`flex items-center space-x-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                  isVaultUnlocked
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                    : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                }`}
                title={isVaultUnlocked ? 'Credential Vault Unlocked (Click to lock)' : 'Credential Vault Locked (Click to unlock)'}
              >
                {isVaultUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{isVaultUnlocked ? 'Vault Open' : 'Vault Locked'}</span>
              </button>
            )}

            {/* Optional User Guide Button */}
            {showGuideShortcut && onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="flex items-center space-x-1 px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap shrink-0"
                title="Open User Guide"
                aria-label="Open User Guide"
              >
                <BookOpen className="w-3.5 h-3.5 text-blue-400" />
                <span className="hidden md:inline">Guide</span>
              </button>
            )}

            {/* Release Notes / What's New Button (sm+ header; always reachable in Guide, Settings & Footer on small phones) */}
            {onOpenReleaseNotes && (
              <button
                type="button"
                onClick={onOpenReleaseNotes}
                className="hidden sm:inline-flex items-center space-x-1 px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition whitespace-nowrap shrink-0"
                title="Open Release Notes"
                aria-label="Open Release Notes"
              >
                <ScrollText className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden lg:inline">Release Notes</span>
              </button>
            )}

            {/* Tailscale VPN Quick Toggle */}
            <button
              type="button"
              onClick={handleToggleTailscale}
              disabled={isTogglingTailscale}
              aria-pressed={tailscaleStatus.tunnelActive}
              aria-label={
                tailscaleStatus.tunnelActive
                  ? 'Disconnect Tailscale VPN'
                  : 'Connect Tailscale VPN'
              }
              title={
                tailscaleStatus.tunnelActive
                  ? `Tailscale Connected${tailscaleStatus.tailscaleIp ? ` (${tailscaleStatus.tailscaleIp})` : ''} — Tap to disconnect`
                  : tailscaleStatus.installed || isDemoMode
                  ? 'Tailscale Disconnected — Tap to connect'
                  : 'Tailscale VPN Toggle (Install Tailscale & open in Android APK)'
              }
              className={`inline-flex items-center space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                tailscaleStatus.tunnelActive
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35'
                  : 'bg-slate-800 hover:bg-cyan-950/60 text-slate-300 hover:text-cyan-200 border-slate-700 hover:border-cyan-500/40'
              } ${isTogglingTailscale ? 'opacity-75 cursor-wait' : ''}`}
            >
              {isTogglingTailscale ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
              ) : (
                <Network
                  className={`w-3.5 h-3.5 shrink-0 ${
                    tailscaleStatus.tunnelActive ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
              )}
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  tailscaleStatus.tunnelActive
                    ? 'bg-emerald-400 shadow-sm shadow-emerald-400/60'
                    : 'bg-slate-500'
                }`}
              />
              <span className="hidden md:inline">
                {isTogglingTailscale
                  ? tailscaleStatus.tunnelActive
                    ? 'Stopping...'
                    : 'Connecting...'
                  : tailscaleStatus.tunnelActive
                  ? 'Tailscale On'
                  : 'Tailscale Off'}
              </span>
              <span className="md:hidden text-[11px]">
                {isTogglingTailscale ? '...' : 'VPN'}
              </span>
            </button>

            {/* Donate Link */}
            <a
              href={DONATE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold transition whitespace-nowrap shrink-0"
              title="Support development via Monzo"
              aria-label="Donate"
            >
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <span>Donate</span>
            </a>

            {/* Report Bug Button */}
            {onOpenBugReport && (
              <button
                type="button"
                onClick={onOpenBugReport}
                className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-semibold transition whitespace-nowrap shrink-0"
                title="Report a Bug"
                aria-label="Report Bug"
              >
                <Bug className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden lg:inline">Report Bug</span>
              </button>
            )}

            {/* Download APK Action Button */}
            <button
              onClick={onOpenApkModal}
              className="flex items-center space-x-1 sm:space-x-1.5 px-2 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold shadow-md shadow-emerald-600/20 transition whitespace-nowrap shrink-0"
              title="Download Android APK package"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Get APK</span>
            </button>

            {/* Background Daemon Toggle */}
            <button
              onClick={() => setBackgroundDaemonActive(!backgroundDaemonActive)}
              className={`flex items-center space-x-1 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-medium border transition ${
                backgroundDaemonActive
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
              title={backgroundDaemonActive ? 'Background Auto-Sync: Active' : 'Background Auto-Sync: Paused'}
            >
              <Radio className={`w-3.5 h-3.5 ${backgroundDaemonActive ? 'animate-pulse text-emerald-400' : 'text-slate-500'}`} />
              <span className="hidden xl:inline">{backgroundDaemonActive ? 'Scheduler On' : 'Scheduler Off'}</span>
            </button>

            {/* Wi-Fi Simulator Toggle */}
            <button
              onClick={() => setIsWifiConnected(!isWifiConnected)}
              className={`p-1.5 rounded-lg border transition ${
                isWifiConnected
                  ? 'bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20 hover:bg-rose-500/20'
              }`}
              title={isWifiConnected ? 'Wi-Fi: Connected (Click to toggle)' : 'Wi-Fi: Disconnected (Click to toggle)'}
            >
              {isWifiConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            </button>

            {/* Charging Simulator Toggle */}
            <button
              onClick={() => setIsCharging(!isCharging)}
              className={`p-1.5 rounded-lg border transition ${
                isCharging
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
              }`}
              title={isCharging ? 'Device: Charging (Click to toggle)' : 'Device: On Battery (Click to toggle)'}
            >
              {isCharging ? <BatteryCharging className="w-4 h-4" /> : <Battery className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex space-x-1 overflow-x-auto pb-2 scrollbar-none pt-1">
          <button
            onClick={() => setCurrentTab('dashboard')}
            className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'dashboard'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <FolderSync className="w-4 h-4" />
            <span>Dashboard</span>
          </button>

          <button
            onClick={() => setCurrentTab('media')}
            className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'media'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Images className="w-4 h-4" />
            <span>Photos & Videos</span>
          </button>

          <button
            onClick={() => setCurrentTab('jobs')}
            className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'jobs'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <CalendarClock className="w-4 h-4" />
            <span>Sync Jobs</span>
            {activeJobsCount > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {activeJobsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setCurrentTab('files')}
            className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'files'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Files className="w-4 h-4" />
            <span>Files</span>
          </button>

          <button
            onClick={() => setCurrentTab('drives')}
            className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'drives'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <HardDrive className="w-4 h-4" />
            <span>SMB Drives</span>
          </button>

          <button
            onClick={() => setCurrentTab('settings')}
            className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'settings'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Settings</span>
          </button>

          <button
            onClick={() => setCurrentTab('logs')}
            className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition ${
              currentTab === 'logs'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Sync Logs</span>
          </button>
        </nav>

        {tailscaleNotice && (
          <div
            role="status"
            className={`mb-2 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              tailscaleNotice.type === 'success'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : tailscaleNotice.type === 'error'
                ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                : 'bg-slate-800/90 border-slate-700 text-slate-200'
            }`}
          >
            <div className="flex items-center space-x-2 min-w-0">
              <Network className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">{tailscaleNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setTailscaleNotice(null)}
              className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white shrink-0"
              aria-label="Dismiss Tailscale notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
      <VaultAuthModal
        isOpen={isVaultModalOpen}
        mode="unlock"
        actionDescription="Unlock Credential Vault to read, modify, or set SMB passwords"
        onClose={() => setIsVaultModalOpen(false)}
      />
    </>
  );
};
