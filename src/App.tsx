import React, { useState } from 'react';
import { SyncProvider } from './context/SyncContext';
import { ThemeProvider, useUiTheme } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { M3NavigationShell } from './components/M3NavigationShell';
import { DashboardView } from './components/DashboardView';
import { SyncJobsView } from './components/SyncJobsView';
import { FilesExplorerView } from './components/FilesExplorerView';
import { SMBDrivesView } from './components/SMBDrivesView';
import { SettingsView } from './components/SettingsView';
import { AuditLogsView } from './components/AuditLogsView';
import { MediaVaultView } from './components/MediaVaultView';
import { ConflictModal } from './components/ConflictModal';
import { ApkDownloadModal } from './components/ApkDownloadModal';
import { UserGuideModal } from './components/UserGuideModal';
import { ReleaseNotesModal } from './components/ReleaseNotesModal';
import { BugReportModal } from './components/BugReportModal';
import { RestoreModal } from './components/RestoreModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { APP_VERSION, DONATE_URL } from './version';

const SHOW_GUIDE_STORAGE_KEY = 'smbsyncpro_show_guide_shortcut';

function AppShell() {
  const { isM3 } = useUiTheme();
  const [currentTab, setCurrentTab] = useState<'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs'>('dashboard');
  const [isApkModalOpen, setIsApkModalOpen] = useState<boolean>(false);
  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(false);
  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState<boolean>(false);
  const [isBugReportOpen, setIsBugReportOpen] = useState<boolean>(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState<boolean>(false);
  const [showGuideShortcut, setShowGuideShortcut] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SHOW_GUIDE_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const handleToggleGuideShortcut = (enabled: boolean) => {
    setShowGuideShortcut(enabled);
    try {
      localStorage.setItem(SHOW_GUIDE_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage quota issues
    }
  };

  const tabContent = (
    <>
      {currentTab === 'dashboard' && (
        <DashboardView
          onNavigateTab={setCurrentTab}
          onOpenRestore={() => setIsRestoreModalOpen(true)}
        />
      )}
      {currentTab === 'media' && <MediaVaultView onNavigateTab={setCurrentTab} />}
      {currentTab === 'jobs' && <SyncJobsView />}
      {currentTab === 'files' && (
        <FilesExplorerView onOpenRestore={() => setIsRestoreModalOpen(true)} />
      )}
      {currentTab === 'drives' && <SMBDrivesView />}
      {currentTab === 'settings' && (
        <SettingsView
          onOpenGuide={() => setIsGuideOpen(true)}
          onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
          onOpenBugReport={() => setIsBugReportOpen(true)}
          onOpenRestore={() => setIsRestoreModalOpen(true)}
          showGuideShortcut={showGuideShortcut}
          onToggleGuideShortcut={handleToggleGuideShortcut}
        />
      )}
      {currentTab === 'logs' && <AuditLogsView />}
    </>
  );

  return (
    <>
      {isM3 ? (
        <M3NavigationShell
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          onOpenApkModal={() => setIsApkModalOpen(true)}
          onOpenGuide={() => setIsGuideOpen(true)}
          onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
          onOpenBugReport={() => setIsBugReportOpen(true)}
          onOpenRestore={() => setIsRestoreModalOpen(true)}
          showGuideShortcut={showGuideShortcut}
        >
          {tabContent}
        </M3NavigationShell>
      ) : (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
          <Navbar
            currentTab={currentTab}
            setCurrentTab={setCurrentTab}
            onOpenApkModal={() => setIsApkModalOpen(true)}
            onOpenGuide={() => setIsGuideOpen(true)}
            onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
            onOpenBugReport={() => setIsBugReportOpen(true)}
            showGuideShortcut={showGuideShortcut}
          />

          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
            {tabContent}
          </main>

          {/* Footer with subtle version, protocol status, and APK/Guide shortcuts */}
          <footer className="border-t border-slate-800/80 bg-slate-900/60 py-4 text-center text-xs text-slate-500">
            <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <span className="font-semibold text-slate-400">SMB SyncPro v{APP_VERSION}</span>
                <span>&bull;</span>
                <span>CIFS / SMB 3.1.1 Protocol Engine</span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => setIsGuideOpen(true)}
                  className="text-blue-400 hover:text-blue-300 font-semibold underline"
                >
                  User Guide
                </button>
                <span>&bull;</span>
                <button
                  type="button"
                  onClick={() => setIsReleaseNotesOpen(true)}
                  className="text-cyan-400 hover:text-cyan-300 font-semibold underline"
                >
                  Release Notes
                </button>
                <span>&bull;</span>
                <button
                  type="button"
                  onClick={() => setIsBugReportOpen(true)}
                  className="text-amber-400 hover:text-amber-300 font-semibold underline"
                >
                  Report Bug
                </button>
                <span>&bull;</span>
                <a
                  href={DONATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-rose-400 hover:text-rose-300 font-semibold underline"
                >
                  Donate
                </a>
                <span>&bull;</span>
                <button
                  onClick={() => setIsApkModalOpen(true)}
                  className="text-emerald-400 hover:text-emerald-300 font-semibold underline"
                >
                  Download Android APK (v{APP_VERSION})
                </button>
                <span>&bull;</span>
                <span className="text-emerald-400 font-medium">✓ SHA-256 Verified Zero Loss</span>
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* Global interactive conflict resolution modal */}
      <ConflictModal />

      {/* Optional Interactive User Guide Modal */}
      <ErrorBoundary fallbackTitle="User Guide">
        <UserGuideModal
          isOpen={isGuideOpen}
          onClose={() => setIsGuideOpen(false)}
          onNavigateTab={setCurrentTab}
          onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
        />
      </ErrorBoundary>

      {/* Release Notes & Changelog Modal */}
      <ErrorBoundary fallbackTitle="Release Notes">
        <ReleaseNotesModal
          isOpen={isReleaseNotesOpen}
          onClose={() => setIsReleaseNotesOpen(false)}
          onNavigateTab={setCurrentTab}
          onOpenUserGuide={() => setIsGuideOpen(true)}
        />
      </ErrorBoundary>

      {/* Bug Report Modal */}
      <ErrorBoundary fallbackTitle="Report a Bug">
        <BugReportModal
          isOpen={isBugReportOpen}
          onClose={() => setIsBugReportOpen(false)}
        />
      </ErrorBoundary>

      {/* Restore from SMB Wizard Modal */}
      <ErrorBoundary fallbackTitle="Restore from SMB">
        <RestoreModal
          isOpen={isRestoreModalOpen}
          onClose={() => setIsRestoreModalOpen(false)}
        />
      </ErrorBoundary>

      {/* Android APK Download and Sideloading Modal */}
      <ErrorBoundary fallbackTitle="APK Download Assistant">
        <ApkDownloadModal
          isOpen={isApkModalOpen}
          onClose={() => setIsApkModalOpen(false)}
          onOpenUpdateSettings={() => {
            setIsApkModalOpen(false);
            setCurrentTab('settings');
          }}
        />
      </ErrorBoundary>
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <SyncProvider>
        <AppShell />
      </SyncProvider>
    </ThemeProvider>
  );
}
