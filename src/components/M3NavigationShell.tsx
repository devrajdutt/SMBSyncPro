import React, { useEffect, useState } from 'react';
import {
  FolderSync,
  Images,
  CalendarClock,
  Files,
  HardDrive,
  Settings,
  History,
  MoreHorizontal,
  Play,
  Pause,
  DownloadCloud,
  Network,
  Loader2,
  Wifi,
  WifiOff,
  BatteryCharging,
  Battery,
  Radio,
  Lock,
  Unlock,
  Smartphone,
  BookOpen,
  ScrollText,
  Bug,
  Heart,
  Sun,
  Moon,
  LayoutTemplate,
  PanelLeft,
  X,
  RotateCcw,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { useUiTheme } from '../context/ThemeContext';
import { VaultAuthModal } from './VaultAuthModal';
import { APP_VERSION, DONATE_URL } from '../version';

export type AppTab = 'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs';

interface M3NavigationShellProps {
  currentTab: AppTab;
  setCurrentTab: (tab: AppTab) => void;
  onOpenApkModal: () => void;
  onOpenGuide: () => void;
  onOpenReleaseNotes: () => void;
  onOpenBugReport: () => void;
  onOpenRestore: () => void;
  showGuideShortcut?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: FolderSync },
  { id: 'media', label: 'Photos & Videos', shortLabel: 'Media', icon: Images },
  { id: 'jobs', label: 'Sync Jobs', shortLabel: 'Jobs', icon: CalendarClock },
  { id: 'files', label: 'Files Explorer', shortLabel: 'Files', icon: Files },
  { id: 'drives', label: 'SMB Drives', shortLabel: 'Drives', icon: HardDrive },
  { id: 'logs', label: 'Reports & Logs', shortLabel: 'Logs', icon: History },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export const M3NavigationShell: React.FC<M3NavigationShellProps> = ({
  currentTab,
  setCurrentTab,
  onOpenApkModal,
  onOpenGuide,
  onOpenReleaseNotes,
  onOpenBugReport,
  onOpenRestore,
  showGuideShortcut = true,
  children,
}) => {
  const {
    activeDrive,
    activeSession,
    settings,
    startSync,
    pauseSync,
    resumeSync,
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
  } = useUiSyncAndThemeBridge();

  const { uiTheme, setUiTheme, cycleThemeMode, rollbackToClassic } = useUiTheme();

  const [railExpanded, setRailExpanded] = useState<boolean>(true);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [desktopOverflowOpen, setDesktopOverflowOpen] = useState<boolean>(false);
  const [isVaultModalOpen, setIsVaultModalOpen] = useState<boolean>(false);
  const [isTogglingTailscale, setIsTogglingTailscale] = useState<boolean>(false);
  const [tailscaleNotice, setTailscaleNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const isSyncing = activeSession?.status === 'running';
  const isPaused = activeSession?.status === 'paused';
  const activeJobsCount = jobs.filter(j => j.enabled).length;

  const activeNavMeta = NAV_ITEMS.find(n => n.id === currentTab) || NAV_ITEMS[0];

  useEffect(() => {
    if (!tailscaleNotice) return;
    const t = setTimeout(() => setTailscaleNotice(null), 5000);
    return () => clearTimeout(t);
  }, [tailscaleNotice]);

  const handleToggleTailscale = async () => {
    if (isTogglingTailscale) return;
    const current = refreshTailscaleStatus();

    if (current.tunnelActive) {
      if (isSyncing || isPaused) {
        setTailscaleNotice({
          type: 'error',
          message: 'Finish, pause, or cancel the active sync before disconnecting Tailscale.',
        });
        return;
      }
      setIsTogglingTailscale(true);
      try {
        const res = await disconnectTailscaleNow();
        setTailscaleNotice(
          res.success
            ? { type: 'info', message: 'Tailscale VPN tunnel disconnected.' }
            : { type: 'error', message: res.error || 'Could not disconnect Tailscale.' }
        );
      } finally {
        setIsTogglingTailscale(false);
      }
      return;
    }

    setIsTogglingTailscale(true);
    try {
      const res = await connectTailscaleNow();
      setTailscaleNotice(
        res.success
          ? {
              type: 'success',
              message: res.alreadyActive
                ? `Tailscale already connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}.`
                : `Tailscale connected${res.tailscaleIp ? ` (${res.tailscaleIp})` : ''}.`,
            }
          : { type: 'error', message: res.error || 'Could not start Tailscale VPN tunnel.' }
      );
    } finally {
      setIsTogglingTailscale(false);
    }
  };

  const handlePrimaryFab = () => {
    if (isSyncing) {
      pauseSync();
    } else if (isPaused) {
      resumeSync();
    } else {
      void startSync(settings.mode, settings.category);
    }
  };

  const mobilePrimaryIds: AppTab[] = ['dashboard', 'media', 'jobs', 'files'];
  const mobileOverflowActive = !mobilePrimaryIds.includes(currentTab);

  return (
    <div
      className="min-h-screen flex flex-col font-sans"
      style={{ backgroundColor: 'var(--md-surface)', color: 'var(--md-on-surface)' }}
    >
      {/* M3 Top App Bar */}
      <header
        className="sticky top-0 z-40 h-16 border-b px-3 sm:px-5 flex items-center justify-between gap-2 backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--md-surface-container-low) 92%, transparent)',
          borderColor: 'var(--md-outline-variant)',
          color: 'var(--md-on-surface)',
        }}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {/* Desktop / Tablet Drawer Collapse Toggle */}
          <button
            type="button"
            onClick={() => setRailExpanded(prev => !prev)}
            className="hidden md:inline-flex w-10 h-10 rounded-full items-center justify-center m3-state-layer hover:bg-black/10 dark:hover:bg-white/10 transition shrink-0"
            title={railExpanded ? 'Collapse Navigation Rail' : 'Expand Navigation Drawer'}
            aria-label="Toggle Navigation Drawer"
          >
            <PanelLeft className="w-5 h-5" style={{ color: 'var(--md-on-surface-variant)' }} />
          </button>

          {/* Brand & Active Screen Headline */}
          <button
            type="button"
            onClick={() => setCurrentTab('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left group"
          >
            <div
              className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--md-primary-container)',
                color: 'var(--md-on-primary-container)',
              }}
            >
              <FolderSync className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm sm:text-base tracking-tight truncate">
                  SMB SyncPro
                </span>
                <span
                  className="hidden sm:inline text-xs font-medium truncate"
                  style={{ color: 'var(--md-on-surface-variant)' }}
                >
                  &bull; {activeNavMeta.label}
                </span>
                {isDemoMode && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                    Demo
                  </span>
                )}
              </div>
              <div
                className="text-[11px] truncate hidden sm:block"
                style={{ color: 'var(--md-on-surface-variant)' }}
              >
                SMB 3.1.1 &bull; v{APP_VERSION}
              </div>
            </div>
          </button>

          {/* Interactive Active SMB Target Chip-Button */}
          <button
            type="button"
            onClick={() => setCurrentTab('drives')}
            className="hidden lg:inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium m3-state-layer transition ml-2"
            style={{
              backgroundColor: 'var(--md-surface-container)',
              borderColor: 'var(--md-outline-variant)',
              color: 'var(--md-on-surface)',
            }}
            title="Manage SMB network drives"
          >
            <HardDrive className="w-3.5 h-3.5" style={{ color: 'var(--md-primary)' }} />
            <span className="font-mono max-w-[190px] truncate">
              {activeDrive ? `\\\\${activeDrive.host}\\${activeDrive.share}` : 'No SMB Drive'}
            </span>
            <span
              className="text-[11px]"
              style={{ color: activeDrive?.connected ? 'var(--md-success)' : 'var(--md-warning)' }}
            >
              {activeDrive ? (activeDrive.connected ? `${activeDrive.latencyMs}ms` : 'Standby') : 'Setup'}
            </span>
          </button>
        </div>

        {/* Right Utility Cluster (Functional Controls Kept Within Reach) */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {isVaultConfigured && (
            <button
              type="button"
              onClick={() => (isVaultUnlocked ? lockCredentialVault() : setIsVaultModalOpen(true))}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-full border text-xs font-semibold m3-state-layer transition"
              style={{
                backgroundColor: isVaultUnlocked
                  ? 'var(--md-tertiary-container)'
                  : 'var(--md-secondary-container)',
                color: isVaultUnlocked
                  ? 'var(--md-on-tertiary-container)'
                  : 'var(--md-on-secondary-container)',
                borderColor: 'var(--md-outline-variant)',
              }}
              title={isVaultUnlocked ? 'Credential Vault Unlocked (Tap to lock)' : 'Credential Vault Locked (Tap to unlock)'}
            >
              {isVaultUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isVaultUnlocked ? 'Vault Open' : 'Locked'}</span>
            </button>
          )}

          {/* Tailscale Quick Toggle */}
          <button
            type="button"
            onClick={handleToggleTailscale}
            disabled={isTogglingTailscale}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-full border text-xs font-semibold m3-state-layer transition"
            style={{
              backgroundColor: tailscaleStatus.tunnelActive
                ? 'var(--md-tertiary-container)'
                : 'var(--md-surface-container-high)',
              color: tailscaleStatus.tunnelActive
                ? 'var(--md-on-tertiary-container)'
                : 'var(--md-on-surface)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title={tailscaleStatus.tunnelActive ? 'Tailscale Connected — Tap to disconnect' : 'Connect Tailscale VPN'}
          >
            {isTogglingTailscale ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Network className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {tailscaleStatus.tunnelActive ? 'VPN On' : 'VPN Off'}
            </span>
          </button>

          {/* Scheduler / Wi-Fi / Charging Guards (Desktop/Tablet) */}
          <button
            type="button"
            onClick={() => setBackgroundDaemonActive(!backgroundDaemonActive)}
            className="hidden sm:inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-full border text-xs font-medium m3-state-layer transition"
            style={{
              backgroundColor: backgroundDaemonActive
                ? 'var(--md-secondary-container)'
                : 'var(--md-surface-container)',
              color: backgroundDaemonActive
                ? 'var(--md-on-secondary-container)'
                : 'var(--md-on-surface-variant)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title={backgroundDaemonActive ? 'Background Scheduler Active' : 'Background Scheduler Paused'}
          >
            <Radio className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{backgroundDaemonActive ? 'Auto' : 'Paused'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsWifiConnected(!isWifiConnected)}
            className="hidden sm:inline-flex w-9 h-9 rounded-full items-center justify-center border m3-state-layer transition"
            style={{
              backgroundColor: isWifiConnected
                ? 'var(--md-secondary-container)'
                : 'var(--md-error-container)',
              color: isWifiConnected
                ? 'var(--md-on-secondary-container)'
                : 'var(--md-on-error-container)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title={isWifiConnected ? 'Wi-Fi Connected (Tap to simulate offline)' : 'Wi-Fi Disconnected'}
          >
            {isWifiConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setIsCharging(!isCharging)}
            className="hidden md:inline-flex w-9 h-9 rounded-full items-center justify-center border m3-state-layer transition"
            style={{
              backgroundColor: isCharging
                ? 'var(--md-tertiary-container)'
                : 'var(--md-surface-container)',
              color: isCharging
                ? 'var(--md-on-tertiary-container)'
                : 'var(--md-on-surface-variant)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title={isCharging ? 'Device Charging' : 'On Battery'}
          >
            {isCharging ? <BatteryCharging className="w-4 h-4" /> : <Battery className="w-4 h-4" />}
          </button>

          {/* Theme Mode Cycle Button (M3 Dark -> M3 Light -> Classic) */}
          <button
            type="button"
            onClick={cycleThemeMode}
            className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-full border text-xs font-semibold m3-state-layer transition"
            style={{
              backgroundColor: 'var(--md-surface-container-high)',
              color: 'var(--md-on-surface)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title={`Theme: ${uiTheme === 'm3-dark' ? 'Material 3 Dark' : uiTheme === 'm3-light' ? 'Material 3 Light' : 'Classic'} — Click to switch`}
            aria-label="Switch Theme Mode"
          >
            {uiTheme === 'm3-light' ? (
              <Sun className="w-3.5 h-3.5" style={{ color: 'var(--md-primary)' }} />
            ) : (
              <Moon className="w-3.5 h-3.5" style={{ color: 'var(--md-primary)' }} />
            )}
            <span className="hidden lg:inline">
              {uiTheme === 'm3-light' ? 'Light' : 'M3 Dark'}
            </span>
          </button>

          {/* Get APK Primary Tonal Pill */}
          <button
            type="button"
            onClick={onOpenApkModal}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-full text-xs font-semibold m3-state-layer transition"
            style={{
              backgroundColor: 'var(--md-primary)',
              color: 'var(--md-on-primary)',
            }}
            title="Download Android APK"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Get APK</span>
          </button>

          {/* Desktop Overflow Menu */}
          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setDesktopOverflowOpen(prev => !prev)}
              className="w-9 h-9 rounded-full inline-flex items-center justify-center border m3-state-layer transition"
              style={{
                backgroundColor: 'var(--md-surface-container)',
                borderColor: 'var(--md-outline-variant)',
                color: 'var(--md-on-surface)',
              }}
              title="More tools & quick rollback"
              aria-label="More options"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {desktopOverflowOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDesktopOverflowOpen(false)}
                />
                <div
                  className="absolute right-0 mt-2 w-60 rounded-2xl border p-1.5 z-50 space-y-0.5 text-xs"
                  style={{
                    backgroundColor: 'var(--md-surface-container-high)',
                    borderColor: 'var(--md-outline-variant)',
                    boxShadow: 'var(--md-elevation-2)',
                    color: 'var(--md-on-surface)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopOverflowOpen(false);
                      onOpenRestore();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-medium"
                  >
                    <DownloadCloud className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
                    <span>Restore from SMB</span>
                  </button>
                  {showGuideShortcut && (
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopOverflowOpen(false);
                        onOpenGuide();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-medium"
                    >
                      <BookOpen className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
                      <span>User Guide</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopOverflowOpen(false);
                      onOpenReleaseNotes();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-medium"
                  >
                    <ScrollText className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
                    <span>Release Notes (v{APP_VERSION})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopOverflowOpen(false);
                      onOpenBugReport();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-medium"
                  >
                    <Bug className="w-4 h-4 text-amber-400" />
                    <span>Report a Bug</span>
                  </button>
                  <a
                    href={DONATE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setDesktopOverflowOpen(false)}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-medium"
                  >
                    <Heart className="w-4 h-4 text-rose-400" />
                    <span>Support / Donate</span>
                  </a>
                  <div
                    className="my-1 border-t"
                    style={{ borderColor: 'var(--md-outline-variant)' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopOverflowOpen(false);
                      rollbackToClassic();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 text-left font-semibold"
                  >
                    <RotateCcw className="w-4 h-4 text-amber-400" />
                    <span>Switch Back to Classic UI</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Tailscale Notice Toast */}
      {tailscaleNotice && (
        <div className="max-w-7xl w-full mx-auto px-4 pt-2">
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-2xl border text-xs flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--md-secondary-container)',
              color: 'var(--md-on-secondary-container)',
              borderColor: 'var(--md-outline-variant)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Network className="w-4 h-4 shrink-0" />
              <span className="truncate">{tailscaleNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setTailscaleNotice(null)}
              className="p-1 rounded-full hover:bg-black/10"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Body Grid: M3 Left Navigation Rail / Drawer (md+) + Main Content */}
      <div className="flex-1 flex min-h-0">
        <aside
          className={`hidden md:flex flex-col shrink-0 border-r transition-all duration-200 py-4 px-2.5 gap-3 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto ${
            railExpanded ? 'w-56' : 'w-[84px] items-center'
          }`}
          style={{
            backgroundColor: 'var(--md-surface-container-low)',
            borderColor: 'var(--md-outline-variant)',
          }}
        >
          {/* M3 Primary FAB in Rail */}
          <button
            type="button"
            onClick={handlePrimaryFab}
            className={`m3-state-layer inline-flex items-center justify-center gap-2 font-semibold text-xs shadow-sm transition ${
              railExpanded ? 'h-12 px-4 rounded-2xl w-full' : 'w-14 h-14 rounded-2xl'
            }`}
            style={{
              backgroundColor: 'var(--md-primary-container)',
              color: 'var(--md-on-primary-container)',
              boxShadow: 'var(--md-elevation-1)',
            }}
            title={isSyncing ? 'Pause Sync' : isPaused ? 'Resume Sync' : 'Start Sync Now'}
          >
            {isSyncing ? <Pause className="w-5 h-5 shrink-0" /> : <Play className="w-5 h-5 shrink-0" />}
            {railExpanded && (
              <span className="truncate">
                {isSyncing ? 'Pause Sync' : isPaused ? 'Resume Sync' : 'Start Sync'}
              </span>
            )}
          </button>

          {/* M3 Tonal Restore Action */}
          <button
            type="button"
            onClick={onOpenRestore}
            className={`m3-state-layer inline-flex items-center justify-center gap-2 font-semibold text-xs border transition ${
              railExpanded ? 'h-10 px-4 rounded-full w-full' : 'w-12 h-10 rounded-full'
            }`}
            style={{
              backgroundColor: 'var(--md-surface-container-high)',
              color: 'var(--md-on-surface)',
              borderColor: 'var(--md-outline-variant)',
            }}
            title="Restore from SMB"
          >
            <DownloadCloud className="w-4 h-4 shrink-0" style={{ color: 'var(--md-primary)' }} />
            {railExpanded && <span className="truncate">Restore from SMB</span>}
          </button>

          {/* Rail / Drawer Destinations */}
          <nav className={`flex flex-col gap-1.5 mt-1 ${railExpanded ? 'w-full' : 'items-center w-full'}`}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCurrentTab(item.id)}
                  className={`m3-state-layer group flex transition ${
                    railExpanded
                      ? 'items-center justify-between w-full px-3.5 py-2.5 rounded-full text-sm font-medium'
                      : 'flex-col items-center justify-center w-full py-1.5 gap-1'
                  }`}
                  style={
                    railExpanded && active
                      ? {
                          backgroundColor: 'var(--md-secondary-container)',
                          color: 'var(--md-on-secondary-container)',
                        }
                      : railExpanded
                      ? { color: 'var(--md-on-surface-variant)' }
                      : { color: active ? 'var(--md-on-surface)' : 'var(--md-on-surface-variant)' }
                  }
                >
                  {railExpanded ? (
                    <>
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-5 h-5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'jobs' && activeJobsCount > 0 && (
                        <span
                          className="text-[11px] font-mono px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--md-primary-container)',
                            color: 'var(--md-on-primary-container)',
                          }}
                        >
                          {activeJobsCount}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span
                        className="w-14 h-8 rounded-full flex items-center justify-center transition"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--md-secondary-container)',
                                color: 'var(--md-on-secondary-container)',
                              }
                            : undefined
                        }
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className={`text-[11px] leading-tight ${active ? 'font-semibold' : 'font-medium'}`}>
                        {item.shortLabel}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom Rail Helpers */}
          <div className={`mt-auto pt-3 border-t flex flex-col gap-1 ${railExpanded ? 'w-full' : 'items-center w-full'}`} style={{ borderColor: 'var(--md-outline-variant)' }}>
            {showGuideShortcut && (
              <button
                type="button"
                onClick={onOpenGuide}
                className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-full text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10 ${
                  railExpanded ? 'w-full justify-start' : 'justify-center'
                }`}
                style={{ color: 'var(--md-on-surface-variant)' }}
                title="User Guide"
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                {railExpanded && <span>User Guide</span>}
              </button>
            )}
            <button
              type="button"
              onClick={rollbackToClassic}
              className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-full text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10 ${
                railExpanded ? 'w-full justify-start' : 'justify-center'
              }`}
              style={{ color: 'var(--md-on-surface-variant)' }}
              title="Rollback UI to Classic Slate"
            >
              <LayoutTemplate className="w-4 h-4 shrink-0" />
              {railExpanded && <span>Classic UI</span>}
            </button>
          </div>
        </aside>

        {/* Main Scroll Workspace */}
        <div className="flex-1 flex flex-col min-w-0">
          <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 lg:px-8 py-5 pb-28 md:pb-8">
            {children}
          </main>

          {/* Clean M3 Footer (Desktop/Tablet) */}
          <footer
            className="hidden md:block border-t py-3.5 text-xs"
            style={{
              backgroundColor: 'var(--md-surface-container-low)',
              borderColor: 'var(--md-outline-variant)',
              color: 'var(--md-on-surface-variant)',
            }}
          >
            <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold" style={{ color: 'var(--md-on-surface)' }}>
                  SMB SyncPro v{APP_VERSION}
                </span>
                <span>&bull;</span>
                <span>Material 3 {uiTheme === 'm3-light' ? 'Light' : 'Dark'}</span>
                <span>&bull;</span>
                <span>CIFS / SMB 3.1.1</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={onOpenGuide} className="hover:underline font-medium" style={{ color: 'var(--md-primary)' }}>
                  User Guide
                </button>
                <button type="button" onClick={onOpenReleaseNotes} className="hover:underline font-medium" style={{ color: 'var(--md-primary)' }}>
                  Release Notes
                </button>
                <button type="button" onClick={onOpenBugReport} className="hover:underline font-medium">
                  Report Bug
                </button>
                <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className="hover:underline font-medium">
                  Donate
                </a>
                <button type="button" onClick={rollbackToClassic} className="hover:underline font-medium">
                  Switch to Classic UI
                </button>
              </div>
            </div>
          </footer>
        </div>
      </div>

      {/* Mobile Floating Action Button (M3 Squircle FAB above Bottom Navigation Bar) */}
      <button
        type="button"
        onClick={handlePrimaryFab}
        className="md:hidden fixed right-4 bottom-24 z-40 h-14 px-4 rounded-2xl inline-flex items-center gap-2 font-semibold text-sm m3-state-layer transition"
        style={{
          backgroundColor: 'var(--md-primary-container)',
          color: 'var(--md-on-primary-container)',
          boxShadow: 'var(--md-elevation-2)',
        }}
        title={isSyncing ? 'Pause Sync' : isPaused ? 'Resume Sync' : 'Start Sync'}
      >
        {isSyncing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        <span>{isSyncing ? 'Pause' : isPaused ? 'Resume' : 'Sync'}</span>
      </button>

      {/* Mobile M3 Bottom Navigation Bar */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-20 border-t px-1 grid grid-cols-5 items-center"
        style={{
          backgroundColor: 'var(--md-surface-container)',
          borderColor: 'var(--md-outline-variant)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        aria-label="Primary Navigation"
      >
        {NAV_ITEMS.filter(item => mobilePrimaryIds.includes(item.id)).map((item) => {
          const Icon = item.icon;
          const active = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                setCurrentTab(item.id);
              }}
              className="flex flex-col items-center justify-center gap-1 py-1.5 m3-state-layer"
              style={{ color: active ? 'var(--md-on-surface)' : 'var(--md-on-surface-variant)' }}
            >
              <span
                className="w-16 h-8 rounded-full flex items-center justify-center transition relative"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--md-secondary-container)',
                        color: 'var(--md-on-secondary-container)',
                      }
                    : undefined
                }
              >
                <Icon className="w-5 h-5" />
                {item.id === 'jobs' && activeJobsCount > 0 && (
                  <span
                    className="absolute -top-0.5 right-2.5 text-[10px] font-bold px-1.5 rounded-full"
                    style={{
                      backgroundColor: 'var(--md-primary)',
                      color: 'var(--md-on-primary)',
                    }}
                  >
                    {activeJobsCount}
                  </span>
                )}
              </span>
              <span className={`text-[11px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                {item.shortLabel}
              </span>
            </button>
          );
        })}

        {/* 5th slot: More M3 Sheet (Drives, Logs, Settings, Restore, Toggles, Rollback) */}
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-1 py-1.5 m3-state-layer"
          style={{
            color: mobileOverflowActive || mobileMoreOpen
              ? 'var(--md-on-surface)'
              : 'var(--md-on-surface-variant)',
          }}
        >
          <span
            className="w-16 h-8 rounded-full flex items-center justify-center transition"
            style={
              mobileOverflowActive || mobileMoreOpen
                ? {
                    backgroundColor: 'var(--md-secondary-container)',
                    color: 'var(--md-on-secondary-container)',
                  }
                : undefined
            }
          >
            <MoreHorizontal className="w-5 h-5" />
          </span>
          <span className={`text-[11px] leading-none ${mobileOverflowActive ? 'font-bold' : 'font-medium'}`}>
            More
          </span>
        </button>
      </nav>

      {/* Mobile M3 Modal Bottom Sheet for Overflow Destinations & Controls */}
      {mobileMoreOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-sm">
          <div className="flex-1" onClick={() => setMobileMoreOpen(false)} />
          <div
            className="rounded-t-[28px] border-t px-4 pt-3 pb-6 space-y-4 max-h-[82vh] overflow-y-auto"
            style={{
              backgroundColor: 'var(--md-surface-container-low)',
              borderColor: 'var(--md-outline-variant)',
              color: 'var(--md-on-surface)',
              boxShadow: 'var(--md-elevation-2)',
            }}
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-1 rounded-full mx-auto" style={{ backgroundColor: 'var(--md-outline)' }} />
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">More Tools &amp; Controls</h3>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="w-9 h-9 rounded-full inline-flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
                aria-label="Close sheet"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Secondary Tabs */}
            <div className="grid grid-cols-3 gap-2">
              {(['drives', 'logs', 'settings'] as AppTab[]).map((id) => {
                const item = NAV_ITEMS.find(n => n.id === id)!;
                const Icon = item.icon;
                const active = currentTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setCurrentTab(id);
                      setMobileMoreOpen(false);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border text-xs font-semibold m3-state-layer"
                    style={{
                      backgroundColor: active
                        ? 'var(--md-secondary-container)'
                        : 'var(--md-surface-container-high)',
                      color: active
                        ? 'var(--md-on-secondary-container)'
                        : 'var(--md-on-surface)',
                      borderColor: 'var(--md-outline-variant)',
                    }}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Quick System Controls */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBackgroundDaemonActive(!backgroundDaemonActive)}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border font-medium"
                style={{
                  backgroundColor: backgroundDaemonActive
                    ? 'var(--md-secondary-container)'
                    : 'var(--md-surface-container)',
                  borderColor: 'var(--md-outline-variant)',
                }}
              >
                <Radio className="w-4 h-4" />
                <span>{backgroundDaemonActive ? 'Auto On' : 'Paused'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsWifiConnected(!isWifiConnected)}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border font-medium"
                style={{
                  backgroundColor: isWifiConnected
                    ? 'var(--md-secondary-container)'
                    : 'var(--md-error-container)',
                  borderColor: 'var(--md-outline-variant)',
                }}
              >
                {isWifiConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                <span>{isWifiConnected ? 'Wi-Fi' : 'Offline'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCharging(!isCharging)}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border font-medium"
                style={{
                  backgroundColor: isCharging
                    ? 'var(--md-tertiary-container)'
                    : 'var(--md-surface-container)',
                  borderColor: 'var(--md-outline-variant)',
                }}
              >
                {isCharging ? <BatteryCharging className="w-4 h-4" /> : <Battery className="w-4 h-4" />}
                <span>{isCharging ? 'Charging' : 'Battery'}</span>
              </button>
            </div>

            {/* Actions */}
            <div className="space-y-1.5 text-sm">
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onOpenRestore();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-semibold"
                style={{
                  backgroundColor: 'var(--md-primary-container)',
                  color: 'var(--md-on-primary-container)',
                }}
              >
                <DownloadCloud className="w-5 h-5" />
                <span>Restore from SMB</span>
              </button>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenGuide();
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--md-surface-container)',
                    borderColor: 'var(--md-outline-variant)',
                  }}
                >
                  <BookOpen className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
                  <span>User Guide</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenReleaseNotes();
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--md-surface-container)',
                    borderColor: 'var(--md-outline-variant)',
                  }}
                >
                  <ScrollText className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
                  <span>Release Notes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenBugReport();
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--md-surface-container)',
                    borderColor: 'var(--md-outline-variant)',
                  }}
                >
                  <Bug className="w-4 h-4 text-amber-400" />
                  <span>Report Bug</span>
                </button>
                <a
                  href={DONATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMoreOpen(false)}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--md-surface-container)',
                    borderColor: 'var(--md-outline-variant)',
                  }}
                >
                  <Heart className="w-4 h-4 text-rose-400" />
                  <span>Donate</span>
                </a>
              </div>

              {/* Theme Switcher & Rollback right inside More sheet */}
              <div className="pt-2">
                <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--md-on-surface-variant)' }}>
                  Interface Theme (Try &amp; Rollback)
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setUiTheme('m3-dark')}
                    className="py-2.5 px-2 rounded-xl border font-semibold"
                    style={{
                      backgroundColor: uiTheme === 'm3-dark' ? 'var(--md-primary-container)' : 'var(--md-surface-container)',
                      color: uiTheme === 'm3-dark' ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                      borderColor: 'var(--md-outline-variant)',
                    }}
                  >
                    M3 Dark
                  </button>
                  <button
                    type="button"
                    onClick={() => setUiTheme('m3-light')}
                    className="py-2.5 px-2 rounded-xl border font-semibold"
                    style={{
                      backgroundColor: uiTheme === 'm3-light' ? 'var(--md-primary-container)' : 'var(--md-surface-container)',
                      color: uiTheme === 'm3-light' ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                      borderColor: 'var(--md-outline-variant)',
                    }}
                  >
                    M3 Light
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      rollbackToClassic();
                      setMobileMoreOpen(false);
                    }}
                    className="py-2.5 px-2 rounded-xl border font-semibold"
                    style={{
                      backgroundColor: 'var(--md-surface-container)',
                      borderColor: 'var(--md-outline-variant)',
                    }}
                  >
                    Classic
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <VaultAuthModal
        isOpen={isVaultModalOpen}
        mode="unlock"
        actionDescription="Unlock Credential Vault to read, modify, or set SMB passwords"
        onClose={() => setIsVaultModalOpen(false)}
      />
    </div>
  );
};

function useUiSyncAndThemeBridge() {
  return useSync();
}
