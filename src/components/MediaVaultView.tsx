import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Video,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Smartphone,
  Search,
  LayoutGrid,
  List,
  Upload,
  Download,
  Trash2,
  ShieldCheck,
  MapPin,
  Aperture,
  Clock,
  FolderOpen,
  X,
  Copy,
  Check,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import {
  MediaItemRecord,
  MediaLocationState,
} from '../types/sync';
import {
  reconcileMediaLibrary,
  computeMediaVaultSummary,
  filterAndSortMedia,
  formatDurationSeconds,
  formatResolution,
  MediaSortOption,
} from '../utils/mediaVault';
import { formatBytes } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';
import { formatSmbUncPath } from '../utils/smbNative';
import { paginateItems, formatShortDate } from '../utils/pagination';
import { RemoveSyncedFilesModal } from './RemoveSyncedFilesModal';

interface MediaVaultViewProps {
  onNavigateTab: (tab: 'dashboard' | 'media' | 'jobs' | 'files' | 'drives' | 'settings' | 'logs') => void;
}

const LOCATION_META: Record<
  MediaLocationState,
  {
    label: string;
    shortLabel: string;
    textClass: string;
    surfaceClass: string;
    description: string;
  }
> = {
  backed_up: {
    label: 'Backed Up (Phone + SMB)',
    shortLabel: 'Phone + SMB',
    textClass: 'text-emerald-300',
    surfaceClass: 'bg-emerald-950/60 border-emerald-500/40',
    description: 'Identical SHA-256 verified on both your phone and SMB drive.',
  },
  phone_only: {
    label: 'Phone Only (Not Backed Up)',
    shortLabel: 'Phone Only',
    textClass: 'text-amber-300',
    surfaceClass: 'bg-amber-950/60 border-amber-500/40',
    description: 'Exists only on your phone storage and has not been backed up to SMB yet.',
  },
  smb_only: {
    label: 'SMB Only (Other Source / Offloaded)',
    shortLabel: 'SMB Only',
    textClass: 'text-sky-300',
    surfaceClass: 'bg-sky-950/60 border-sky-500/40',
    description: 'Stored on your SMB drive from another camera/source or already freed from phone.',
  },
  conflict: {
    label: 'Checksum Mismatch (Needs Review)',
    shortLabel: 'Mismatch',
    textClass: 'text-rose-300',
    surfaceClass: 'bg-rose-950/60 border-rose-500/40',
    description: 'Different file versions exist on phone and SMB drive.',
  },
};

const MediaThumbnail: React.FC<{
  item: MediaItemRecord;
  className?: string;
}> = ({ item, className = 'w-full h-44' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [item.thumbnailUrl]);

  if (!item.thumbnailUrl || imgFailed) {
    return (
      <div
        className={`${className} bg-slate-950 flex flex-col items-center justify-center p-4 text-center border-b border-slate-800`}
      >
        {item.mediaType === 'video' ? (
          <Video className="w-8 h-8 text-slate-500 mb-2" />
        ) : (
          <ImageIcon className="w-8 h-8 text-slate-500 mb-2" />
        )}
        <span className="text-xs font-medium text-slate-400 truncate max-w-full px-2">
          {item.name}
        </span>
        <span className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
          {formatResolution(item.metadata.width, item.metadata.height)}
        </span>
      </div>
    );
  }

  return (
    <img
      src={item.thumbnailUrl}
      alt={item.name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${className} object-cover bg-slate-950`}
    />
  );
};

export const MediaVaultView: React.FC<MediaVaultViewProps> = ({ onNavigateTab }) => {
  const {
    localFiles,
    remoteFiles,
    activeDrive,
    availableBlobIds,
    isScanningSmb,
    isScanningPhoneMedia,
    nativeMediaPermissionGranted,
    refreshNativeDeviceCatalog,
    requestNativeMediaAccess,
    scanActiveSmbDrive,
    isDemoMode,
    addLocalFiles,
    addRemoteMediaFiles,
    deleteLocalFile,
    deleteRemoteFile,
    pullSmbMediaToPhone,
    syncSpecificMediaItems,
    loadSampleDemoFiles,
    loadSampleDemoDrives,
    smbDrives,
  } = useSync();

  const [locationFilter, setLocationFilter] = useState<'all' | MediaLocationState>('all');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<MediaSortOption>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [visibleCount, setVisibleCount] = useState<number>(60);

  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'free_phone' | 'delete_smb' | null>(null);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add SMB-only folder source modal state
  const [isAddSmbModalOpen, setIsAddSmbModalOpen] = useState<boolean>(false);
  const [smbSourceLabel, setSmbSourceLabel] = useState<string>('Sony A7 IV (DSLR)');
  const [smbFolderPath, setSmbFolderPath] = useState<string>('/Cameras/Sony_A7IV');
  const [smbSourceOrigin, setSmbSourceOrigin] = useState<'external_camera' | 'drone_cam' | 'shared_family'>('external_camera');
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState<boolean>(false);

  const phoneMediaInputRef = useRef<HTMLInputElement>(null);
  const smbMediaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVisibleCount(60);
  }, [locationFilter, mediaTypeFilter, sourceFilter, searchQuery, sortBy, viewMode]);

  const allMediaRecords = useMemo(
    () => reconcileMediaLibrary(localFiles, remoteFiles),
    [localFiles, remoteFiles]
  );

  const summary = useMemo(
    () => computeMediaVaultSummary(allMediaRecords),
    [allMediaRecords]
  );

  const filteredMedia = useMemo(
    () =>
      filterAndSortMedia(allMediaRecords, {
        location: locationFilter,
        mediaType: mediaTypeFilter,
        sourceOrigin: sourceFilter,
        query: searchQuery,
        sortBy,
      }),
    [allMediaRecords, locationFilter, mediaTypeFilter, sourceFilter, searchQuery, sortBy]
  );

  const pagedMedia = useMemo(
    () => paginateItems(filteredMedia, visibleCount, 60),
    [filteredMedia, visibleCount]
  );

  const selectedItem = useMemo(
    () => allMediaRecords.find(r => r.key === selectedItemKey) || null,
    [allMediaRecords, selectedItemKey]
  );

  const pendingBackupIds = useMemo(
    () =>
      allMediaRecords
        .filter(r => (r.locationState === 'phone_only' || r.locationState === 'conflict') && r.phoneFile)
        .map(r => r.phoneFile!.id),
    [allMediaRecords]
  );

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setBannerMessage({ type, text });
    setTimeout(() => {
      setBannerMessage(prev => (prev?.text === text ? null : prev));
    }, type === 'error' ? 9000 : 5000);
  };

  const handlePhoneMediaImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      await addLocalFiles(files);
      e.target.value = '';
      showFeedback('success', `Imported ${files.length} photo/video item${files.length > 1 ? 's' : ''} from phone storage with SHA-256 verification.`);
    }
  };

  const handleSmbMediaImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      await addRemoteMediaFiles(
        files,
        smbSourceLabel.trim() || 'External Camera',
        smbFolderPath.trim() || '/SMB_Archive',
        smbSourceOrigin
      );
      e.target.value = '';
      setIsAddSmbModalOpen(false);
      showFeedback('success', `Indexed ${files.length} SMB-only media file${files.length > 1 ? 's' : ''} under ${smbFolderPath}.`);
    }
  };

  const handleBackupPending = async (targetIds?: string[]) => {
    const idsToSync = targetIds || pendingBackupIds;
    if (idsToSync.length === 0) return;

    setIsBackingUp(true);
    const result = await syncSpecificMediaItems(idsToSync);
    setIsBackingUp(false);

    if (!result.success) {
      showFeedback('error', result.error || 'Could not back up media to SMB drive.');
      return;
    }

    showFeedback(
      'success',
      `Backed up ${idsToSync.length} media item${idsToSync.length > 1 ? 's' : ''} to ${activeDrive ? formatSmbUncPath(activeDrive) : 'SMB'} with SHA-256 checksum match.`
    );
  };

  const handleScanRealSmb = async () => {
    const res = await scanActiveSmbDrive();
    if (!res.success) {
      showFeedback('error', res.error || 'Could not scan real SMB share.');
      return;
    }
    if (!res.folderExists) {
      showFeedback(
        'error',
        `Connected to \\\\${activeDrive?.host}\\${activeDrive?.share}, but folder "${activeDrive?.folderPath || '/'}" does not exist on the SMB share yet. Back up files to create it automatically.`
      );
      return;
    }
    showFeedback(
      'success',
      `Verified ${activeDrive ? formatSmbUncPath(activeDrive) : 'SMB'}: ${res.fileCount} file${res.fileCount === 1 ? '' : 's'} currently exist on the SMB share.`
    );
  };

  const handlePullToPhone = async (remoteId: string, name: string) => {
    const res = await pullSmbMediaToPhone(remoteId);
    if (!res.success) {
      showFeedback('error', res.error || `Failed to download "${name}" from SMB share.`);
      return;
    }
    showFeedback('success', `Saved "${name}" to your phone gallery.`);
  };

  const handleDeleteFromSmb = async (remoteId: string, name: string, hasPhoneCopy: boolean) => {
    const res = await deleteRemoteFile(remoteId);
    setConfirmAction(null);
    if (!res.success) {
      showFeedback('error', res.error || `Failed to remove "${name}" from SMB drive.`);
      return;
    }
    if (!hasPhoneCopy) {
      setSelectedItemKey(null);
    }
    showFeedback('success', `Removed "${name}" from SMB drive.`);
  };

  const handleLoadSampleVault = () => {
    if (smbDrives.length === 0) {
      loadSampleDemoDrives();
    }
    loadSampleDemoFiles();
    showFeedback('success', 'Loaded sample multi-source photo & video vault (Phone Camera, Sony A7 IV, DJI Drone & Family Archive).');
  };

  const handleCopyHash = (hash: string) => {
    navigator.clipboard.writeText(hash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  const openInspector = (item: MediaItemRecord) => {
    setSelectedItemKey(item.key);
    setConfirmAction(null);
    setCopiedHash(false);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Hidden native pickers */}
      <input
        ref={phoneMediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handlePhoneMediaImport}
      />
      <input
        ref={smbMediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handleSmbMediaImport}
      />

      {/* Header & Top Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">
            Photos & Videos Vault
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Track backup coverage across your phone and SMB drive, inspect camera metadata, and browse photos from every source.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => phoneMediaInputRef.current?.click()}
            className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 transition whitespace-nowrap shrink-0"
          >
            <Smartphone className="w-3.5 h-3.5 text-blue-400" />
            <span>Add Phone Photos</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddSmbModalOpen(true)}
            className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 transition whitespace-nowrap shrink-0"
          >
            <HardDrive className="w-3.5 h-3.5 text-sky-400" />
            <span>Index SMB Source</span>
          </button>

          {activeDrive && (
            <button
              type="button"
              onClick={handleScanRealSmb}
              disabled={isScanningSmb}
              className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold border border-cyan-500/30 transition whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningSmb ? 'animate-spin' : ''}`} />
              <span>{isScanningSmb ? 'Scanning SMB...' : 'Scan Real SMB'}</span>
            </button>
          )}

          {typeof window !== 'undefined' && Boolean((window as any).AndroidBridge?.scanNativeDeviceMedia) && (
            <button
              type="button"
              onClick={async () => {
                const res = await refreshNativeDeviceCatalog('all');
                if (!res.permissionGranted) {
                  showFeedback('error', 'Android Photos & Videos permission is required to automatically scan newly captured photos.');
                } else {
                  showFeedback('success', `Scanned phone gallery: found ${res.scannedCount} media & document item${res.scannedCount === 1 ? '' : 's'}.`);
                }
              }}
              disabled={isScanningPhoneMedia}
              className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold border border-emerald-500/30 transition whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningPhoneMedia ? 'animate-spin' : ''}`} />
              <span>{isScanningPhoneMedia ? 'Scanning Phone...' : 'Scan Phone Media'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCleanupModalOpen(true)}
            className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold border border-amber-500/30 transition whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove synced files from phone</span>
          </button>

          {pendingBackupIds.length > 0 && (
            <button
              type="button"
              onClick={() => handleBackupPending()}
              disabled={isBackingUp}
              className="inline-flex items-center space-x-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Upload className={`w-3.5 h-3.5 ${isBackingUp ? 'animate-bounce' : ''}`} />
              <span>
                {isBackingUp ? 'Backing Up...' : `Back Up ${pendingBackupIds.length} Pending`}
              </span>
            </button>
          )}
        </div>
      </div>

      {!nativeMediaPermissionGranted && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-start space-x-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-100">Android Photos &amp; Videos permission needed</p>
              <p className="text-amber-200/80 mt-0.5">
                Allow media access so scheduled backup jobs and Media Vault automatically discover newly snapped photos without manual import.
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

      {/* Inline Status Feedback Banner */}
      {bannerMessage && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs ${
            bannerMessage.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center space-x-2">
            {bannerMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{bannerMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-white p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* At-a-Glance Backup Readiness Banner & 4-Column Summary Strip */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800">
          <div className="flex items-start space-x-3.5">
            <div
              className={`p-2.5 rounded-xl border shrink-0 ${
                summary.totalPhoneCount === 0
                  ? 'bg-slate-800 border-slate-700 text-slate-400'
                  : summary.allPhoneBackedUp
                  ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-950/60 border-amber-500/30 text-amber-400'
              }`}
            >
              {summary.totalPhoneCount === 0 ? (
                <Camera className="w-5 h-5" />
              ) : summary.allPhoneBackedUp ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>

            <div>
              <h3 className="text-base font-semibold text-white">
                {summary.totalItems === 0
                  ? 'No Photos or Videos Indexed Yet'
                  : summary.totalPhoneCount === 0
                  ? `Browsing ${summary.smbOnlyCount} SMB Archive Items (No Local Phone Media)`
                  : summary.allPhoneBackedUp
                  ? `All ${summary.totalPhoneCount} Phone Photos & Videos Backed Up`
                  : `${summary.phoneOnlyCount + summary.conflictCount} Phone Media Item${
                      summary.phoneOnlyCount + summary.conflictCount > 1 ? 's' : ''
                    } Not Backed Up Yet`}
              </h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 mt-1">
                <span>
                  Target SMB:{' '}
                  {activeDrive ? (
                    <span className="font-mono text-slate-200">
                      {formatSmbUncPath(activeDrive)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('drives')}
                      className="text-amber-300 hover:text-amber-200 underline font-medium"
                    >
                      No SMB Drive Connected — Configure Drive
                    </button>
                  )}
                </span>
                {summary.phoneOnlyBytes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-amber-300">
                      {formatBytes(summary.phoneOnlyBytes)} pending upload
                    </span>
                  </>
                )}
                {summary.sources.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Sources: {summary.sources.map(s => `${s.label} (${s.count})`).join(', ')}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {summary.totalPhoneCount > 0 && (
            <div className="flex items-center space-x-3 shrink-0">
              <div className="text-right">
                <div className="text-xs text-slate-400">Phone Backup</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    summary.allPhoneBackedUp ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {summary.backupCoveragePercent}%
                </div>
              </div>
              <div className="w-24 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    summary.allPhoneBackedUp ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${summary.backupCoveragePercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* 4-Column Tabular KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 text-xs">
          <div className="p-4">
            <span className="text-slate-400 block mb-1">Total Media Catalog</span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-lg font-bold text-white font-mono tabular-nums">
                {summary.totalItems}
              </span>
              <span className="text-slate-400 font-mono tabular-nums">
                {summary.photosCount} photos · {summary.videosCount} videos
              </span>
            </div>
          </div>

          <div className="p-4">
            <span className="text-slate-400 block mb-1">Both: Phone & SMB</span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-lg font-bold text-emerald-400 font-mono tabular-nums">
                {summary.backedUpCount}
              </span>
              <span className="text-slate-400 font-mono tabular-nums">
                {formatBytes(summary.backedUpBytes)}
              </span>
            </div>
          </div>

          <div className="p-4">
            <span className="text-slate-400 block mb-1">Phone Only (Unbacked)</span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span
                className={`text-lg font-bold font-mono tabular-nums ${
                  summary.phoneOnlyCount > 0 ? 'text-amber-300' : 'text-slate-300'
                }`}
              >
                {summary.phoneOnlyCount}
              </span>
              <span className="text-slate-400 font-mono tabular-nums">
                {formatBytes(summary.phoneOnlyBytes)}
              </span>
            </div>
          </div>

          <div className="p-4">
            <span className="text-slate-400 block mb-1">SMB Only (Other Sources)</span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-lg font-bold text-sky-300 font-mono tabular-nums">
                {summary.smbOnlyCount}
              </span>
              <span className="text-slate-400 font-mono tabular-nums">
                {formatBytes(summary.smbOnlyBytes)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Empty State vs Interactive Filter & Gallery */}
      {summary.totalItems === 0 ? (
        <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto text-slate-300">
            <Camera className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-semibold text-white">
              Your Media Vault Is Empty
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Import photos and videos from your phone, index external camera folders on your SMB share, or load the multi-source sample vault to preview backup tracking.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => phoneMediaInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition inline-flex items-center space-x-2"
            >
              <Smartphone className="w-4 h-4" />
              <span>Select Phone Photos & Videos</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddSmbModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition inline-flex items-center space-x-2"
            >
              <HardDrive className="w-4 h-4 text-sky-400" />
              <span>Index SMB Photos</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSampleVault}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition"
            >
              Load Sample Multi-Source Vault
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter Tabs & Controls */}
          <div className="space-y-3">
            {/* Location Segmented Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Filter media by storage location"
                className="flex items-center flex-wrap gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg"
              >
                {[
                  { id: 'all', label: `All Media (${summary.totalItems})` },
                  { id: 'backed_up', label: `Both: Phone & SMB (${summary.backedUpCount})` },
                  { id: 'phone_only', label: `Phone Only (${summary.phoneOnlyCount})` },
                  { id: 'smb_only', label: `SMB Only (${summary.smbOnlyCount})` },
                  { id: 'conflict', label: `Conflicts (${summary.conflictCount})` },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={locationFilter === tab.id}
                    onClick={() => setLocationFilter(tab.id as any)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition whitespace-nowrap shrink-0 ${
                      locationFilter === tab.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* View Mode Switcher */}
              <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Gallery grid view"
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                    viewMode === 'grid'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  aria-label="Metadata table view"
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                    viewMode === 'table'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Metadata Table</span>
                </button>
              </div>
            </div>

            {/* Secondary Controls: Search, Type, Source, Sort */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search photos and videos"
                  placeholder="Search by filename, camera model, location, or SMB folder..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Media Type Toggle */}
                <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                  {(['all', 'image', 'video'] as const).map(typeOpt => (
                    <button
                      key={typeOpt}
                      type="button"
                      onClick={() => setMediaTypeFilter(typeOpt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition whitespace-nowrap ${
                        mediaTypeFilter === typeOpt
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {typeOpt === 'all' ? 'All Types' : typeOpt === 'image' ? 'Photos' : 'Videos'}
                    </button>
                  ))}
                </div>

                {/* Source Filter */}
                <select
                  aria-label="Filter by source device"
                  value={sourceFilter}
                  onChange={e => setSourceFilter(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  <option value="all">All Sources ({summary.totalItems})</option>
                  {summary.sources.map(src => (
                    <option key={src.origin} value={src.origin}>
                      {src.label} ({src.count})
                    </option>
                  ))}
                </select>

                {/* Sort */}
                <select
                  aria-label="Sort media items"
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as MediaSortOption)}
                  className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="largest">Largest Size</option>
                  <option value="name">File Name (A–Z)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Filtered Empty State */}
          {filteredMedia.length === 0 ? (
            <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-200">
                No photos or videos match the current filters
              </p>
              <p className="text-xs text-slate-400">
                Try clearing your search query or switching to "All Media".
              </p>
              <button
                type="button"
                onClick={() => {
                  setLocationFilter('all');
                  setMediaTypeFilter('all');
                  setSourceFilter('all');
                  setSearchQuery('');
                }}
                className="mt-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition"
              >
                Reset Filters
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            /* GALLERY GRID VIEW */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {pagedMedia.visibleItems.map(item => {
                const loc = LOCATION_META[item.locationState];

                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-600 transition overflow-hidden flex flex-col justify-between group"
                  >
                    {/* Clickable Thumbnail Frame */}
                    <button
                      type="button"
                      onClick={() => openInspector(item)}
                      className="relative w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <MediaThumbnail item={item} className="w-full h-44" />

                      {/* Contrast Scrim for Video Duration & Resolution */}
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none" />

                      {/* Bottom Left: Explicit Location Status */}
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-medium border ${loc.surfaceClass} ${loc.textClass}`}
                        >
                          {item.locationState === 'backed_up' && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                          {item.locationState === 'phone_only' && <Smartphone className="w-3 h-3 shrink-0" />}
                          {item.locationState === 'smb_only' && <HardDrive className="w-3 h-3 shrink-0" />}
                          {item.locationState === 'conflict' && <AlertTriangle className="w-3 h-3 shrink-0" />}
                          <span>{loc.shortLabel}</span>
                        </span>

                        {item.mediaType === 'video' && (
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[11px] font-mono tabular-nums">
                            <Video className="w-3 h-3" />
                            <span>{formatDurationSeconds(item.metadata.durationSeconds)}</span>
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Clean Unboxed Metadata Block */}
                    <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <button
                          type="button"
                          onClick={() => openInspector(item)}
                          className="text-left w-full font-semibold text-sm text-slate-100 hover:text-blue-400 truncate block transition"
                          title={item.name}
                        >
                          {item.name}
                        </button>

                        {/* Clean unboxed typographic metadata with · separators */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-400 mt-1">
                          <span>{item.sourceLabel}</span>
                          {item.metadata.width && item.metadata.height && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {item.metadata.width}×{item.metadata.height}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(item.size)}</span>
                        </div>

                        <div className="text-[11px] text-slate-500 mt-1 truncate font-mono" title={item.smbPath || item.phonePath}>
                          {item.smbPath
                            ? `SMB: ${activeDrive ? formatSmbUncPath(activeDrive, item.smbPath) : item.smbPath}`
                            : `Phone: ${item.phonePath}`}
                        </div>
                        {!isDemoMode && item.phoneFile && item.locationState !== 'backed_up' && !item.phoneFile.nativeUri && !availableBlobIds.has(item.phoneFile.id) && (
                          <div className="text-[10px] text-amber-300 mt-1">
                            Re-select via &quot;Add Phone Photos&quot; to cache file bytes
                          </div>
                        )}
                      </div>

                      {/* Card Quick Action Row */}
                      <div className="pt-2.5 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400 font-mono tabular-nums text-[11px]">
                          {formatShortDate(item.takenAt)}
                        </span>

                        <div className="flex items-center space-x-2">
                          {(item.locationState === 'phone_only' || item.locationState === 'conflict') && item.phoneFile && (
                            <button
                              type="button"
                              onClick={() => handleBackupPending([item.phoneFile!.id])}
                              className="text-blue-400 hover:text-blue-300 font-semibold text-[11px] inline-flex items-center space-x-1"
                            >
                              <Upload className="w-3 h-3" />
                              <span>Back Up</span>
                            </button>
                          )}
                          {item.locationState === 'smb_only' && item.smbFile && (
                            <button
                              type="button"
                              onClick={() => handlePullToPhone(item.smbFile!.id, item.name)}
                              className="text-sky-400 hover:text-sky-300 font-semibold text-[11px] inline-flex items-center space-x-1"
                            >
                              <Download className="w-3 h-3" />
                              <span>Save to Phone</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openInspector(item)}
                            className="text-slate-300 hover:text-white text-[11px] font-medium inline-flex items-center space-x-0.5"
                          >
                            <span>Inspect</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* METADATA TABLE VIEW */
            <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/70 border-b border-slate-800 text-slate-400 font-semibold text-[11px]">
                    <tr>
                      <th className="py-2.5 px-4">File</th>
                      <th className="py-2.5 px-4">Location Status</th>
                      <th className="py-2.5 px-4">Camera / Source</th>
                      <th className="py-2.5 px-4">Resolution</th>
                      <th className="py-2.5 px-4 text-right">Size</th>
                      <th className="py-2.5 px-4">Date Taken</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {pagedMedia.visibleItems.map(item => {
                      const loc = LOCATION_META[item.locationState];
                      return (
                        <tr key={item.id} className="hover:bg-slate-800/40 transition">
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => openInspector(item)}
                              className="font-medium text-slate-100 hover:text-blue-400 text-left block truncate max-w-[220px]"
                              title={item.name}
                            >
                              {item.name}
                            </button>
                            <span className="text-[11px] text-slate-500 font-mono truncate block max-w-[220px]">
                              {item.smbPath || item.phonePath}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className={`inline-flex items-center space-x-1.5 font-medium ${loc.textClass}`}>
                              {item.locationState === 'backed_up' && <CheckCircle2 className="w-3.5 h-3.5" />}
                              {item.locationState === 'phone_only' && <Smartphone className="w-3.5 h-3.5" />}
                              {item.locationState === 'smb_only' && <HardDrive className="w-3.5 h-3.5" />}
                              {item.locationState === 'conflict' && <AlertTriangle className="w-3.5 h-3.5" />}
                              <span>{loc.shortLabel}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                            {item.metadata.cameraModel || item.sourceLabel}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {formatResolution(item.metadata.width, item.metadata.height)}
                            {item.mediaType === 'video' && item.metadata.durationSeconds
                              ? ` · ${formatDurationSeconds(item.metadata.durationSeconds)}`
                              : ''}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300 text-right whitespace-nowrap">
                            {formatBytes(item.size)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {formatShortDate(item.takenAt)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openInspector(item)}
                              className="text-blue-400 hover:text-blue-300 font-medium hover:underline"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pagedMedia.totalCount > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
              <span className="text-slate-400 font-mono tabular-nums">
                Showing {pagedMedia.shownCount} of {pagedMedia.totalCount} media items
              </span>
              <div className="flex items-center space-x-2">
                {visibleCount > 60 && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(60)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium border border-slate-700 transition"
                  >
                    Collapse
                  </button>
                )}
                {pagedMedia.hasMore && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(prev => prev + 60)}
                    className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition"
                  >
                    Show {pagedMedia.nextBatchCount} More ({pagedMedia.remainingCount} remaining)
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* MEDIA METADATA & STORAGE INSPECTOR MODAL */}
      {selectedItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${selectedItem.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 overflow-y-auto"
        >
          <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl my-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="truncate pr-4">
                <h3 className="font-bold text-white text-base truncate">
                  {selectedItem.name}
                </h3>
                <div className="flex items-center space-x-2 text-xs text-slate-400 mt-0.5">
                  <span>{selectedItem.sourceLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className={LOCATION_META[selectedItem.locationState].textClass}>
                    {LOCATION_META[selectedItem.locationState].label}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItemKey(null)}
                aria-label="Close media inspector"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800">
              {/* Left: Media Preview & Location Map */}
              <div className="p-5 space-y-4">
                <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 relative">
                  <MediaThumbnail item={selectedItem} className="w-full h-56" />
                  {selectedItem.mediaType === 'video' && (
                    <div className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded bg-black/80 text-white text-xs font-mono tabular-nums inline-flex items-center space-x-1.5">
                      <Video className="w-3.5 h-3.5" />
                      <span>Video · {formatDurationSeconds(selectedItem.metadata.durationSeconds)}</span>
                    </div>
                  )}
                </div>

                {/* Where This File Exists */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-300">
                    Storage & Backup Locations
                  </h4>

                  {/* Phone Copy */}
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-slate-200 inline-flex items-center space-x-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-blue-400" />
                        <span>Phone Storage</span>
                      </span>
                      <span
                        className={`font-semibold ${
                          selectedItem.phoneFile ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {selectedItem.phoneFile ? 'Present' : 'Not on Phone'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 break-all">
                      {selectedItem.phonePath || 'Not stored locally (SMB-only asset)'}
                    </p>
                  </div>

                  {/* SMB Copy */}
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-slate-200 inline-flex items-center space-x-1.5">
                        <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                        <span>SMB Drive Copy</span>
                      </span>
                      <span
                        className={`font-semibold ${
                          selectedItem.smbFile ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {selectedItem.smbFile ? 'Present' : 'Not Backed Up'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 break-all">
                      {selectedItem.smbPath
                        ? `${activeDrive ? formatSmbUncPath(activeDrive, selectedItem.smbPath) : selectedItem.smbPath}`
                        : `Pending upload to ${activeDrive ? formatSmbUncPath(activeDrive) : 'active SMB share'}`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right: EXIF Metadata, Checksum & Management Actions */}
              <div className="p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-4 text-xs">
                  <h4 className="text-xs font-semibold text-slate-300">
                    Camera & File Metadata
                  </h4>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <div>
                      <dt className="text-slate-500 flex items-center space-x-1">
                        <Camera className="w-3 h-3" />
                        <span>Camera / Source</span>
                      </dt>
                      <dd className="text-slate-100 font-medium mt-0.5">
                        {selectedItem.metadata.cameraModel || selectedItem.sourceLabel}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-slate-500 flex items-center space-x-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>Dimensions</span>
                      </dt>
                      <dd className="text-slate-100 font-mono tabular-nums mt-0.5">
                        {formatResolution(selectedItem.metadata.width, selectedItem.metadata.height)}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-slate-500 flex items-center space-x-1">
                        <Clock className="w-3 h-3" />
                        <span>Captured / Modified</span>
                      </dt>
                      <dd className="text-slate-100 font-mono tabular-nums mt-0.5">
                        {new Date(selectedItem.takenAt).toLocaleString()}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-slate-500">Exact Size</dt>
                      <dd className="text-slate-100 font-mono tabular-nums mt-0.5">
                        {formatBytes(selectedItem.size)} ({selectedItem.size.toLocaleString()} B)
                      </dd>
                    </div>

                    {(selectedItem.metadata.lens || selectedItem.metadata.aperture) && (
                      <div className="col-span-2">
                        <dt className="text-slate-500 flex items-center space-x-1">
                          <Aperture className="w-3 h-3" />
                          <span>Lens & Exposure</span>
                        </dt>
                        <dd className="text-slate-200 font-mono mt-0.5">
                          {[
                            selectedItem.metadata.lens,
                            selectedItem.metadata.focalLength,
                            selectedItem.metadata.aperture,
                            selectedItem.metadata.shutterSpeed,
                            selectedItem.metadata.iso ? `ISO ${selectedItem.metadata.iso}` : undefined,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </dd>
                      </div>
                    )}

                    {selectedItem.metadata.locationName && (
                      <div className="col-span-2">
                        <dt className="text-slate-500 flex items-center space-x-1">
                          <MapPin className="w-3 h-3" />
                          <span>Location</span>
                        </dt>
                        <dd className="text-slate-200 mt-0.5">
                          {selectedItem.metadata.locationName}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {/* Checksum Integrity Verification */}
                  <div className="pt-3 border-t border-slate-800">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-slate-400">SHA-256 Checksum</span>
                      <button
                        type="button"
                        onClick={() => handleCopyHash(selectedItem.checksumPhone || selectedItem.checksumSmb || '')}
                        className="text-cyan-400 hover:text-cyan-300 inline-flex items-center space-x-1"
                      >
                        {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-cyan-300 bg-slate-950 p-2 rounded border border-slate-800 break-all">
                      {truncateHash(selectedItem.checksumPhone || selectedItem.checksumSmb || '', 18, 12)}
                    </p>
                  </div>
                </div>

                {/* Contextual Management Actions */}
                <div className="pt-4 border-t border-slate-800 space-y-2.5">
                  {(selectedItem.locationState === 'phone_only' || selectedItem.locationState === 'conflict') && selectedItem.phoneFile && (
                    <button
                      type="button"
                      onClick={() => handleBackupPending([selectedItem.phoneFile!.id])}
                      disabled={isBackingUp}
                      className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition disabled:opacity-50"
                    >
                      <Upload className="w-4 h-4" />
                      <span>
                        {selectedItem.locationState === 'conflict'
                          ? 'Overwrite SMB Copy with Phone Version'
                          : 'Back Up to SMB Drive Now'}
                      </span>
                    </button>
                  )}

                  {selectedItem.locationState === 'smb_only' && selectedItem.smbFile && (
                    <button
                      type="button"
                      onClick={() => handlePullToPhone(selectedItem.smbFile!.id, selectedItem.name)}
                      className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Copy to Phone</span>
                    </button>
                  )}

                  {/* Safe Offload (only enabled when backed_up!) */}
                  {selectedItem.locationState === 'backed_up' && selectedItem.phoneFile && (
                    confirmAction === 'free_phone' ? (
                      <div className="p-2.5 rounded-lg bg-amber-950/50 border border-amber-500/40 flex items-center justify-between gap-2 text-xs">
                        <span className="text-amber-200">Remove phone copy? SMB copy stays intact.</span>
                        <div className="flex items-center space-x-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              deleteLocalFile(selectedItem.phoneFile!.id);
                              setConfirmAction(null);
                              showFeedback('success', `Freed ${formatBytes(selectedItem.size)} from phone. Safe SMB copy preserved.`);
                            }}
                            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction(null)}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('free_phone')}
                        className="w-full py-2 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center justify-center space-x-2 transition"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Free Phone Space (Keep Verified SMB Copy)</span>
                      </button>
                    )
                  )}

                  {/* Delete from SMB */}
                  {selectedItem.smbFile && (
                    confirmAction === 'delete_smb' ? (
                      <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 flex items-center justify-between gap-2 text-xs">
                        <span className="text-rose-200">Delete permanently from SMB share?</span>
                        <div className="flex items-center space-x-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteFromSmb(
                                selectedItem.smbFile!.id,
                                selectedItem.name,
                                Boolean(selectedItem.phoneFile)
                              )
                            }
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction(null)}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('delete_smb')}
                        className="w-full py-2 px-4 rounded-lg bg-transparent hover:bg-rose-950/40 text-rose-400 text-xs font-medium border border-rose-500/30 flex items-center justify-center space-x-2 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Copy from SMB Drive</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* INDEX SMB MEDIA SOURCE MODAL */}
      {isAddSmbModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Index photos and videos from an SMB source"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <FolderOpen className="w-5 h-5 text-sky-400" />
                <h3 className="font-bold text-white text-base">Index SMB Media Source</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddSmbModalOpen(false)}
                aria-label="Close dialog"
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Add photos or videos stored on your SMB drive from another camera, drone, or shared family folder so you can browse and inspect their metadata alongside your phone photos.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="smb-source-type" className="text-slate-300 block mb-1 font-medium">
                  Source Category
                </label>
                <select
                  id="smb-source-type"
                  value={smbSourceOrigin}
                  onChange={e => setSmbSourceOrigin(e.target.value as any)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="external_camera">External DSLR / Mirrorless Camera</option>
                  <option value="drone_cam">Drone / Action Camera</option>
                  <option value="shared_family">Shared Family / PC Archive</option>
                </select>
              </div>

              <div>
                <label htmlFor="smb-source-label" className="text-slate-300 block mb-1 font-medium">
                  Camera or Source Name
                </label>
                <input
                  id="smb-source-label"
                  type="text"
                  value={smbSourceLabel}
                  onChange={e => setSmbSourceLabel(e.target.value)}
                  placeholder="e.g. Sony A7 IV (DSLR)"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label htmlFor="smb-folder-path" className="text-slate-300 block mb-1 font-medium">
                  SMB Folder Path
                </label>
                <input
                  id="smb-folder-path"
                  type="text"
                  value={smbFolderPath}
                  onChange={e => setSmbFolderPath(e.target.value)}
                  placeholder="/Cameras/Sony_A7IV"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800 flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={() => setIsAddSmbModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => smbMediaInputRef.current?.click()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition inline-flex items-center space-x-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Select Media Files</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <RemoveSyncedFilesModal
        isOpen={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
        initialTypes={['photos', 'videos']}
      />
    </div>
  );
};
