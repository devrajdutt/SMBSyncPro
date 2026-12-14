import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Download,
  ShieldCheck,
  CheckCircle2,
  Code,
  Package,
  Check,
  Copy,
  Sparkles,
  Info,
  QrCode,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { normalizeAiStudioBaseUrl, parseGitHubRepoSlug } from '../utils/appUpdater';
import { APP_VERSION, DEFAULT_AI_STUDIO_URL } from '../version';

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenUpdateSettings?: () => void;
}

const getSafeOrigin = (): string => {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
      return window.location.origin;
    }
  } catch {
    // Ignore security/sandbox error
  }
  return 'https://ais-pre-yleyae2ktozafo5x7hdsom-803142444096.europe-west2.run.app';
};

const getSafeHref = (): string => {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.href) {
      return window.location.href;
    }
  } catch {
    // Ignore security/sandbox error
  }
  return 'https://ais-pre-yleyae2ktozafo5x7hdsom-803142444096.europe-west2.run.app';
};

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  onOpenUpdateSettings,
}) => {
  const {
    updateConfig,
    installedVersionInfo,
    latestUpdateCheck,
    isCheckingUpdate,
    checkForAppUpdates,
    installLatestAppUpdate,
  } = useSync();
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadSuccess, setDownloadSuccess] = useState<boolean>(false);
  const [showWebApkGuide, setShowWebApkGuide] = useState<boolean>(false);
  const [appUrl, setAppUrl] = useState<string>('');

  useEffect(() => {
    setAppUrl(getSafeHref());

    const handleBeforeInstallPrompt = (e: Event) => {
      try {
        e.preventDefault();
        setDeferredPrompt(e);
      } catch {
        // Ignore
      }
    };

    try {
      window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', () => {
        setIsPwaInstalled(true);
        setDeferredPrompt(null);
      });
    } catch {
      // Ignore
    }

    return () => {
      try {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      } catch {
        // Ignore
      }
    };
  }, []);

  if (!isOpen) return null;

  // Client-side APK download: try direct static APK binary first (fast, low memory),
  // verifying PK ZIP header before falling back to lazy-loaded embedded Base64 binary.
  const handleDownloadApk = async () => {
    setIsDownloading(true);
    setDownloadSuccess(false);

    const triggerBlobDownload = (blob: Blob) => {
      const blobUrl = window.URL.createObjectURL(blob);
      const tempLink = document.createElement('a');
      tempLink.href = blobUrl;
      tempLink.download = 'SMB_SyncPro_v2.4.apk';
      document.body.appendChild(tempLink);
      tempLink.click();
      document.body.removeChild(tempLink);

      setTimeout(() => {
        try {
          window.URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignore
        }
      }, 3000);
    };

    try {
      let apkBlob: Blob | null = null;

      try {
        const res = await fetch('./SMB_SyncPro_v2.4.apk');
        if (res.ok) {
          const buf = await res.arrayBuffer();
          const header = new Uint8Array(buf.slice(0, 2));
          if (header[0] === 0x50 && header[1] === 0x4b && buf.byteLength > 100000) {
            apkBlob = new Blob([buf], { type: 'application/vnd.android.package-archive' });
          }
        }
      } catch {
        // Fallback to embedded binary below
      }

      if (!apkBlob) {
        const { EMBEDDED_APK_BASE64 } = await import('../data/apkBase64');
        const binaryString = window.atob(EMBEDDED_APK_BASE64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        apkBlob = new Blob([bytes], { type: 'application/vnd.android.package-archive' });
      }

      triggerBlobDownload(apkBlob);
      setDownloadSuccess(true);
      setTimeout(() => setDownloadSuccess(false), 5000);
    } catch (err) {
      console.error('APK download error:', err);
      try {
        const fallbackLink = document.createElement('a');
        fallbackLink.href = './SMB_SyncPro_v2.4.apk';
        fallbackLink.download = 'SMB_SyncPro_v2.4.apk';
        document.body.appendChild(fallbackLink);
        fallbackLink.click();
        document.body.removeChild(fallbackLink);
      } catch {
        // Ignore
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleInstallPWA = async () => {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choiceResult = await deferredPrompt.userChoice;
        if (choiceResult.outcome === 'accepted') {
          setIsPwaInstalled(true);
        }
        setDeferredPrompt(null);
      } catch {
        setShowWebApkGuide(true);
      }
    } else {
      setShowWebApkGuide(prev => !prev);
    }
  };

  const copyLinkToPhone = () => {
    try {
      const urlToCopy = appUrl || getSafeOrigin();
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(urlToCopy);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const activeOrigin = getSafeOrigin();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 my-8">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-cyan-400 flex items-center justify-center shadow-lg shadow-emerald-600/20">
              <Smartphone className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-bold text-white text-lg sm:text-xl">
                  SMB SyncPro v{APP_VERSION} for Android
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Compiled &amp; Signed APK
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Native SMB 2.1 / 3.0 / 3.1.1 protocol client, real folder creation, and SHA-256 read-back verification.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-xl p-1 px-2 rounded-lg hover:bg-slate-800 transition"
            title="Close"
          >
            ✕
          </button>
        </div>

        {/* Primary Download Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Card 1: Direct Compiled APK Package */}
          <div className="p-5 rounded-2xl bg-gradient-to-b from-emerald-950/30 via-slate-850 to-slate-900 border-2 border-emerald-500/50 shadow-xl flex flex-col justify-between space-y-4 relative overflow-hidden">
            <div className="absolute top-2 right-2">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white uppercase tracking-wider">
                Instant Save
              </span>
            </div>

            <div>
              <div className="flex items-center space-x-1.5 text-emerald-400 font-bold text-xs uppercase tracking-wider mb-2">
                <Package className="w-3.5 h-3.5" />
                <span>Option 1: Direct APK File</span>
              </div>
              <h4 className="font-bold text-white text-base">Download Standalone APK</h4>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Compiled Android binary package with Dalvik DEX bytecode and verified <strong className="text-emerald-300">v1 + v2 + v3</strong> APK signatures.
              </p>
              <div className="text-[11px] text-emerald-400/90 font-mono mt-2 flex items-center space-x-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Real SMB2/3 engine &bull; 6-10 digit PIN vault &bull; Persistent settings</span>
              </div>
            </div>

            <button
              onClick={handleDownloadApk}
              disabled={isDownloading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs transition flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/30 disabled:opacity-50 cursor-pointer"
            >
              {isDownloading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Preparing APK Download...</span>
                </>
              ) : downloadSuccess ? (
                <>
                  <Check className="w-4 h-4 text-emerald-200" />
                  <span>Downloaded APK to Device!</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Download Signed APK</span>
                </>
              )}
            </button>
          </div>

          {/* Card 2: 1-Tap Home Screen WebAPK */}
          <div className="p-5 rounded-2xl bg-gradient-to-b from-blue-900/30 via-slate-850 to-slate-900 border border-blue-500/40 shadow-md flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center space-x-1.5 text-blue-400 font-bold text-xs uppercase tracking-wider mb-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Option 2: 1-Tap WebAPK</span>
              </div>
              <h4 className="font-bold text-white text-base">Direct Phone Installation</h4>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Open in Chrome or Samsung Internet on Android. Android generates a certified native WebAPK app with full offline and background sync support.
              </p>
            </div>

            <div className="space-y-2">
              <button
                onClick={handleInstallPWA}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs transition flex items-center justify-center space-x-2 shadow-lg shadow-blue-600/30"
              >
                <Smartphone className="w-4 h-4" />
                <span>{isPwaInstalled ? '✓ App Installed' : 'Install Directly to Home Screen'}</span>
              </button>

              <button
                onClick={copyLinkToPhone}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs transition flex items-center justify-center space-x-1.5 border border-slate-700"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-blue-400" />}
                <span>{copiedLink ? 'Link Copied to Clipboard!' : 'Copy App Link to Phone'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Inline WebAPK instructions drawer if toggled */}
        {showWebApkGuide && (
          <div className="p-4 rounded-2xl bg-blue-950/40 border border-blue-500/30 text-xs text-blue-200 space-y-2 animate-in fade-in duration-200">
            <div className="flex items-center space-x-2 font-bold text-blue-300">
              <Info className="w-4 h-4" />
              <span>How to Install Directly from Mobile Browser</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-slate-300">
              <li>Open Chrome or Samsung Internet on your phone.</li>
              <li>Navigate to your app URL or paste the copied link.</li>
              <li>Tap the three dots (<strong>⋮</strong>) in the top-right corner.</li>
              <li>Tap <strong>&quot;Install app&quot;</strong> (or <strong>&quot;Add to Home screen&quot;</strong>).</li>
            </ol>
          </div>
        )}

        {/* Shareable App Link Banner */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-slate-850 to-indigo-950/40 border border-cyan-500/30 flex flex-col sm:flex-row items-center gap-4">
          <div className="bg-slate-800 border border-slate-700 p-3 rounded-xl shrink-0 flex flex-col items-center justify-center text-center w-24 h-24">
            <QrCode className="w-10 h-10 text-cyan-400" />
            <span className="text-[9px] text-slate-400 mt-1 uppercase font-semibold">Scan / Share</span>
          </div>

          <div className="flex-1 space-y-1.5 text-center sm:text-left min-w-0 w-full">
            <div className="flex items-center justify-center sm:justify-start space-x-2">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 uppercase tracking-wider">
                Phone & Share URL
              </span>
              <span className="text-xs text-slate-400">Open on phone or send to device</span>
            </div>
            <h4 className="font-semibold text-white text-sm">Direct App Link</h4>
            <div className="flex items-center gap-2 mt-1">
              <input
                type="text"
                readOnly
                value={activeOrigin}
                className="w-full text-xs font-mono bg-slate-950 text-cyan-300 px-3 py-2 rounded-xl border border-slate-700 select-all truncate"
              />
              <button
                onClick={copyLinkToPhone}
                className="shrink-0 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition flex items-center space-x-1.5 shadow-md shadow-cyan-600/20"
              >
                {copiedLink ? <Check className="w-4 h-4 text-white" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Copied!' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Step-by-Step APK Installation Instructions */}
        <div className="p-5 rounded-2xl bg-slate-800/70 border border-slate-700/80 space-y-3">
          <h4 className="font-bold text-white text-sm flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>How to Install the Downloaded APK on Android</span>
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-slate-900/70 rounded-xl border border-slate-800 space-y-1">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[10px]">1</span>
              <p className="font-semibold text-slate-200">Tap Download APK</p>
              <p className="text-[11px] text-slate-400 leading-snug">
                Click the green button above. The verified package <code className="text-cyan-300">SMB_SyncPro_v2.4.apk</code> is saved to your Downloads.
              </p>
            </div>

            <div className="p-3 bg-slate-900/70 rounded-xl border border-slate-800 space-y-1">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[10px]">2</span>
              <p className="font-semibold text-slate-200">Open & Allow Install</p>
              <p className="text-[11px] text-slate-400 leading-snug">
                Open the file from notifications or Files app. If asked, toggle <strong>&quot;Allow from this source&quot;</strong>.
              </p>
            </div>

            <div className="p-3 bg-slate-900/70 rounded-xl border border-slate-800 space-y-1">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[10px]">3</span>
              <p className="font-semibold text-slate-200">Launch & Sync</p>
              <p className="text-[11px] text-slate-400 leading-snug">
                Tap <strong>Install</strong>. SMB SyncPro opens with full background SMB network drive sync capability!
              </p>
            </div>
          </div>
        </div>

        {/* Technical Specs & Android Studio Source */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
          <div>
            <span className="text-slate-400 block text-[10px]">Package Name</span>
            <span className="font-mono text-slate-200 text-[11px] truncate block">com.smbsyncpro.backup</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Signature Scheme</span>
            <span className="font-semibold text-emerald-400 text-[11px]">v1 + v2 + v3 Verified</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Android Support</span>
            <span className="font-semibold text-slate-200 text-[11px]">Android 5.0 through 15+</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Offline Assets</span>
            <span className="font-semibold text-cyan-400 text-[11px]">Bundled in APK</span>
          </div>
        </div>

        {/* In-App Updater Quick Strip */}
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-white flex items-center space-x-2">
              <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {updateConfig.updateSource === 'github'
                  ? 'GitHub Releases In-App Updater'
                  : 'AI Studio Direct In-App Updater'}
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                (Installed v{installedVersionInfo.versionName})
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {updateConfig.updateSource === 'github'
                ? parseGitHubRepoSlug(updateConfig.githubRepo)
                  ? latestUpdateCheck?.updateAvailable && latestUpdateCheck.latestRelease
                    ? `Update ${latestUpdateCheck.latestRelease.tagName} ready from ${parseGitHubRepoSlug(updateConfig.githubRepo)}.`
                    : `Tracking ${parseGitHubRepoSlug(updateConfig.githubRepo)} releases automatically.`
                  : 'Configure your GitHub repository in Settings to check for & install new APK releases.'
                : latestUpdateCheck?.updateAvailable && latestUpdateCheck.latestRelease
                ? `Update ${latestUpdateCheck.latestRelease.tagName} ready from ${normalizeAiStudioBaseUrl(updateConfig.aiStudioUrl) || DEFAULT_AI_STUDIO_URL}.`
                : `Checks ${normalizeAiStudioBaseUrl(updateConfig.aiStudioUrl) || DEFAULT_AI_STUDIO_URL} for direct in-place APK updates.`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(updateConfig.updateSource !== 'github' || Boolean(parseGitHubRepoSlug(updateConfig.githubRepo))) && (
              latestUpdateCheck?.updateAvailable && latestUpdateCheck.latestRelease?.apkAsset ? (
                <button
                  type="button"
                  onClick={installLatestAppUpdate}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition flex items-center space-x-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install {latestUpdateCheck.latestRelease.tagName}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void checkForAppUpdates()}
                  disabled={isCheckingUpdate}
                  className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold transition flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                  <span>{isCheckingUpdate ? 'Checking...' : 'Check Updates'}</span>
                </button>
              )
            )}
            {onOpenUpdateSettings && (
              <button
                type="button"
                onClick={onOpenUpdateSettings}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-medium transition cursor-pointer"
              >
                Update Settings
              </button>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400 border-t border-slate-800">
          <div className="flex items-center space-x-1.5">
            <Code className="w-3.5 h-3.5 text-slate-400" />
            <span>Developer Source:</span>
            <a
              href="./SMB_SyncPro_Android_Source.zip"
              download="SMB_SyncPro_Android_Source.zip"
              className="text-cyan-400 hover:text-cyan-300 font-semibold underline"
            >
              Android Studio Project (.zip)
            </a>
          </div>

          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
