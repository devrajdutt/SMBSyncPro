import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Files,
  Camera,
  FileText,
  Smartphone,
  CheckSquare,
  Square,
  Upload,
  Trash2,
  HardDrive,
  Copy,
  Check,
  Search,
  Filter,
  Eye,
  ShieldCheck,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  DownloadCloud,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { FileItem, SyncCategory } from '../types/sync';
import { formatBytes } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';
import { formatSmbUncPath } from '../utils/smbNative';
import { paginateItems, formatShortDate } from '../utils/pagination';
import { RemoveSyncedFilesModal } from './RemoveSyncedFilesModal';

interface FilesExplorerViewProps {
  onOpenRestore?: () => void;
}

export const FilesExplorerView: React.FC<FilesExplorerViewProps> = ({ onOpenRestore }) => {
  const {
    localFiles,
    remoteFiles,
    availableBlobIds,
    isScanningSmb,
    scanActiveSmbDrive,
    isDemoMode,
    getLastSyncError,
    addLocalFiles,
    deleteLocalFile,
    toggleFileSelection,
    selectAllFiles,
    startSync,
    activeSession,
    activeDrive,
    loadSampleDemoFiles,
  } = useSync();

  const [activeTab, setActiveTab] = useState<'local' | 'remote'>('local');
  const [selectedCategory, setSelectedCategory] = useState<SyncCategory | 'other'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(60);
  const [inspectFile, setInspectFile] = useState<FileItem | null>(null);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [scanBanner, setScanBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isSyncing = activeSession?.status === 'running';

  useEffect(() => {
    setVisibleCount(60);
  }, [activeTab, selectedCategory, searchQuery]);

  const activeLocalCount = useMemo(
    () => localFiles.reduce((acc, f) => acc + (f.isDeletedOnLocal ? 0 : 1), 0),
    [localFiles]
  );

  const remoteByPathMap = useMemo(() => {
    const map = new Map<string, FileItem>();
    for (const rf of remoteFiles) {
      map.set(rf.path, rf);
    }
    return map;
  }, [remoteFiles]);

  const currentFilesList = activeTab === 'local' ? localFiles : remoteFiles;

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return currentFilesList.filter(file => {
      if (activeTab === 'local' && file.isDeletedOnLocal) return false;
      const matchesCategory =
        selectedCategory === 'all' ||
        selectedCategory === 'custom' ||
        file.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        file.name.toLowerCase().includes(q) ||
        file.path.toLowerCase().includes(q)
      );
    });
  }, [currentFilesList, activeTab, selectedCategory, searchQuery]);

  const pagedFiles = useMemo(
    () => paginateItems(filteredFiles, visibleCount, 60),
    [filteredFiles, visibleCount]
  );

  const matchingSelectedFiles = useMemo(
    () =>
      localFiles.filter(
        f =>
          f.selected &&
          !f.isDeletedOnLocal &&
          (selectedCategory === 'all' || selectedCategory === 'custom' || f.category === selectedCategory)
      ),
    [localFiles, selectedCategory]
  );
  const selectedCount = matchingSelectedFiles.length;
  const selectedBytes = useMemo(
    () => matchingSelectedFiles.reduce((sum, f) => sum + f.size, 0),
    [matchingSelectedFiles]
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      const added = await addLocalFiles(filesArray);
      e.target.value = '';
      if (added.length > 0) {
        const counts = added.reduce<Record<string, number>>((acc, item) => {
          acc[item.category] = (acc[item.category] || 0) + 1;
          return acc;
        }, {});
        const summaryParts = [
          counts.photos ? `${counts.photos} media` : '',
          counts.documents ? `${counts.documents} doc${counts.documents > 1 ? 's' : ''}` : '',
          counts.backup ? `${counts.backup} backup${counts.backup > 1 ? 's' : ''}` : '',
          counts.other ? `${counts.other} other` : '',
        ].filter(Boolean);
        setScanBanner({
          type: 'success',
          text: `Added ${added.length} file${added.length > 1 ? 's' : ''} (${summaryParts.join(', ')}) with SHA-256 checksums.`,
        });
      }
    }
  };

  const handleSyncSelected = async () => {
    setScanBanner(null);
    const syncCategory: SyncCategory =
      selectedCategory === 'other' ? 'custom' : selectedCategory;
    const targetIds = matchingSelectedFiles.map(f => f.id);
    const result = await startSync('selective', syncCategory, {
      selectiveIds: targetIds,
    });
    if (result === 'failed') {
      const errReason = getLastSyncError();
      setScanBanner({
        type: 'error',
        text:
          errReason ||
          `Could not sync selected files to ${activeDrive ? formatSmbUncPath(activeDrive) : 'SMB'}. Check Audit Logs or Vault PIN.`,
      });
      return;
    }
    if (result === 'completed') {
      setScanBanner({
        type: 'success',
        text: `Synced ${targetIds.length} selected file${targetIds.length === 1 ? '' : 's'} to ${activeDrive ? formatSmbUncPath(activeDrive) : 'SMB'} with SHA-256 verification.`,
      });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  const handleScanRemote = async () => {
    setScanBanner(null);
    const res = await scanActiveSmbDrive();
    if (!res.success) {
      setScanBanner({ type: 'error', text: res.error || 'Could not scan SMB drive.' });
      return;
    }
    if (!res.folderExists) {
      setScanBanner({
        type: 'error',
        text: `Connected to \\\\${activeDrive?.host}\\${activeDrive?.share}, but folder "${activeDrive?.folderPath || '/'}" does not exist yet on the SMB server.`,
      });
      return;
    }
    setScanBanner({
      type: 'success',
      text: `Scanned ${activeDrive ? formatSmbUncPath(activeDrive) : 'SMB'}: ${res.fileCount} verified file${res.fileCount === 1 ? '' : 's'} present.`,
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header & View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center space-x-2">
            <Files className="w-5 h-5 text-blue-400" />
            <span>File Explorer & Selective Sync</span>
          </h2>
          <p className="text-xs text-slate-400">
            Browse files on phone storage or remote SMB drive. Hand-pick individual items to sync.
          </p>
        </div>

        {/* Tab switch: Phone Local Storage vs SMB Network Storage + Restore */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onOpenRestore && (
            <button
              type="button"
              onClick={onOpenRestore}
              className="min-h-[38px] inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition shadow-sm"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              <span>Restore from SMB</span>
            </button>
          )}
          <div className="flex items-center space-x-1 p-1 bg-slate-800 rounded-xl border border-slate-700">
            <button
              onClick={() => setActiveTab('local')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'local'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Phone Storage ({activeLocalCount})</span>
            </button>
            <button
              onClick={() => setActiveTab('remote')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'remote'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>SMB Drive ({remoteFiles.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Selective Action Bar (When on Local Phone tab) */}
      {activeTab === 'local' && (
        <div className="p-4 rounded-xl bg-gradient-to-r from-blue-900/30 to-indigo-900/20 border border-blue-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">
                Individual Selection Mode: <span className="text-blue-400">{selectedCount} files chosen</span>
              </div>
              <div className="text-xs text-slate-300">
                Total payload: <span className="font-mono font-medium">{formatBytes(selectedBytes)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap gap-y-2">
            <button
              onClick={() => selectAllFiles(true, selectedCategory)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
            >
              Select All Shown
            </button>
            <button
              onClick={() => selectAllFiles(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
            >
              Deselect All
            </button>
            <button
              type="button"
              onClick={() => setIsCleanupModalOpen(true)}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold border border-amber-500/30 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove synced files from phone</span>
            </button>
            <button
              onClick={handleSyncSelected}
              disabled={isSyncing || selectedCount === 0}
              className="flex items-center space-x-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/30 transition disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Sync Selected Now</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'remote' && (
        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Target SMB Folder</div>
              <div className="text-xs font-mono text-cyan-300 truncate">
                {activeDrive ? formatSmbUncPath(activeDrive) : 'No SMB Drive Selected'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleScanRemote}
            disabled={isScanningSmb || !activeDrive}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-xs font-semibold transition disabled:opacity-40 self-start sm:self-auto shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanningSmb ? 'animate-spin' : ''}`} />
            <span>{isScanningSmb ? 'Scanning SMB Share...' : 'Scan Real SMB'}</span>
          </button>
        </div>
      )}

      {scanBanner && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-center space-x-2 ${
            scanBanner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          {scanBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{scanBanner.text}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Category Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              selectedCategory === 'all'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
            }`}
          >
            All Categories
          </button>
          <button
            onClick={() => setSelectedCategory('photos')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              selectedCategory === 'photos'
                ? 'bg-rose-600/30 text-rose-300 border border-rose-500/40'
                : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
            }`}
          >
            <Camera className="w-3.5 h-3.5 text-rose-400" />
            <span>Photos & Videos</span>
          </button>
          <button
            onClick={() => setSelectedCategory('documents')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              selectedCategory === 'documents'
                ? 'bg-amber-600/30 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>Documents</span>
          </button>
          <button
            onClick={() => setSelectedCategory('backup')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition shrink-0 ${
              selectedCategory === 'backup'
                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
            <span>Backups & Archives</span>
          </button>
          <button
            onClick={() => setSelectedCategory('other')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition shrink-0 ${
              selectedCategory === 'other'
                ? 'bg-cyan-600/30 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200 bg-slate-800/60'
            }`}
          >
            <Files className="w-3.5 h-3.5 text-cyan-400" />
            <span>Other Files</span>
          </button>
        </div>

        {/* Search & Custom File Import */}
        <div className="flex items-center space-x-2">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by file or path..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {activeTab === 'local' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileUpload}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition shrink-0"
                title="Add real files from your device to test checksum generation"
              >
                <Upload className="w-3.5 h-3.5 text-blue-400" />
                <span className="hidden sm:inline">Add Files</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Files Grid / List */}
      {filteredFiles.length === 0 ? (
        <div className="p-10 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-3">
          <Files className="w-10 h-10 text-slate-500 mx-auto" />
          <h4 className="text-base font-semibold text-slate-200">
            {activeTab === 'local' ? 'No Local Files Added Yet' : 'No Remote Files on SMB Share'}
          </h4>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {activeTab === 'local'
              ? 'Tap "Select Files from Phone" to choose real photos, documents, or videos directly from your Android phone storage.'
              : 'Files synced to your SMB network drive will appear here after a sync session.'}
          </p>
          {activeTab === 'local' && (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-md shadow-blue-600/20 transition flex items-center space-x-1.5"
              >
                <Upload className="w-4 h-4" />
                <span>Select Real Files from Phone</span>
              </button>
              <button
                onClick={loadSampleDemoFiles}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 transition"
              >
                <span>🧪 Load Sample Files</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pagedFiles.visibleItems.map((file) => {
          const isSelected = activeTab === 'local' && !!file.selected;

          return (
            <div
              key={file.id}
              className={`p-4 rounded-xl bg-slate-800/90 border transition shadow-sm relative group flex flex-col justify-between ${
                isSelected
                  ? 'border-blue-500/60 bg-blue-950/20'
                  : 'border-slate-700/80 hover:border-slate-600'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2.5">
                  {/* Category icon or thumbnail */}
                  <div className="flex items-center space-x-3 truncate">
                    {file.thumbnailUrl ? (
                      <img
                        src={file.thumbnailUrl}
                        alt={file.name}
                        className="w-10 h-10 rounded-lg object-cover border border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                        file.category === 'photos' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                        file.category === 'documents' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                        file.category === 'backup' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                        'bg-slate-700/50 text-slate-400 border border-slate-600/50'
                      }`}>
                        {file.category === 'photos' && <Camera className="w-5 h-5" />}
                        {file.category === 'documents' && <FileText className="w-5 h-5" />}
                        {file.category === 'backup' && <Smartphone className="w-5 h-5" />}
                        {file.category === 'other' && <Files className="w-5 h-5" />}
                      </div>
                    )}

                    <div className="truncate">
                      <p className="font-semibold text-slate-100 text-xs truncate" title={file.name}>
                        {file.name}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono truncate" title={file.path}>
                        {file.path}
                      </p>
                    </div>
                  </div>

                  {/* Checkbox (Local Tab only) */}
                  {activeTab === 'local' && (
                    <button
                      onClick={() => toggleFileSelection(file.id)}
                      className="p-1 text-slate-400 hover:text-white transition"
                      title={isSelected ? 'Deselect file' : 'Select file for sync'}
                    >
                      {isSelected ? (
                        <CheckSquare className="w-5 h-5 text-blue-500 fill-blue-500/20" />
                      ) : (
                        <Square className="w-5 h-5 text-slate-500 hover:text-slate-400" />
                      )}
                    </button>
                  )}
                </div>

                {/* Metadata Row */}
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-700/60 gap-2">
                  <span className="font-mono text-slate-300 font-medium">{formatBytes(file.size)}</span>
                  <div className="flex items-center space-x-2">
                    {activeTab === 'local' && (() => {
                      const remoteMatch = remoteByPathMap.get(file.path);
                      if (remoteMatch && remoteMatch.checksum === file.checksum && remoteMatch.size === file.size) {
                        return (
                          <span className="text-[10px] font-semibold text-emerald-300">
                            ✓ Backed Up
                          </span>
                        );
                      }
                      if (remoteMatch) {
                        return (
                          <span className="text-[10px] font-semibold text-rose-300">
                            Mismatch
                          </span>
                        );
                      }
                      return (
                        <span className="text-[10px] font-semibold text-amber-300">
                          Pending
                        </span>
                      );
                    })()}
                    <span>{formatShortDate(file.modifiedAt)}</span>
                  </div>
                </div>

                {/* SHA-256 Checksum preview */}
                <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-slate-900/60 border border-slate-700/40 flex items-center justify-between text-[10px] font-mono">
                  <div className="flex items-center space-x-1 text-cyan-300">
                    <ShieldCheck className="w-3 h-3 text-cyan-400" />
                    <span>SHA: {truncateHash(file.checksum, 6, 4)}</span>
                  </div>
                  <button
                    onClick={() => setInspectFile(file)}
                    className="text-slate-400 hover:text-cyan-300 text-[10px] underline ml-2"
                  >
                    Inspect
                  </button>
                </div>
                {activeTab === 'local' && !isDemoMode && !file.nativeUri && !availableBlobIds.has(file.id) && (
                  <p className="mt-1.5 text-[10px] text-amber-300">
                    Binary bytes not cached locally — re-select file to upload to SMB.
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="mt-3 pt-2.5 border-t border-slate-700/40 flex items-center justify-between text-xs">
                {activeTab === 'local' ? (
                  <>
                    <button
                      onClick={() => setInspectFile(file)}
                      className="text-slate-400 hover:text-slate-200 flex items-center space-x-1 text-[11px]"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Details</span>
                    </button>
                    <button
                      onClick={() => deleteLocalFile(file.id)}
                      className="text-rose-400 hover:text-rose-300 flex items-center space-x-1 text-[11px] transition"
                      title="Delete from phone (Tests Mirror mode deletion on remote SMB!)"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete from Phone</span>
                    </button>
                  </>
                ) : (
                  <div className="w-full text-right text-[11px] text-emerald-400 flex items-center justify-end space-x-1">
                    <HardDrive className="w-3 h-3" />
                    <span>Stored on SMB Share</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {pagedFiles.totalCount > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
          <span className="text-slate-400 font-mono tabular-nums">
            Showing {pagedFiles.shownCount} of {pagedFiles.totalCount} files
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
            {pagedFiles.hasMore && (
              <button
                type="button"
                onClick={() => setVisibleCount(prev => prev + 60)}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition"
              >
                Show {pagedFiles.nextBatchCount} More ({pagedFiles.remainingCount} remaining)
              </button>
            )}
          </div>
        </div>
      )}
      </>
      )}

      {/* File Details & Full Checksum Inspector Modal */}
      {inspectFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2.5">
                <ShieldCheck className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-white text-base">File Integrity & Checksum Audit</h3>
              </div>
              <button
                onClick={() => setInspectFile(null)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-400 block mb-0.5">File Name & Path</span>
                <p className="font-mono text-slate-200 bg-slate-800 p-2 rounded-lg break-all">
                  {inspectFile.path}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-800 p-2.5 rounded-lg">
                  <span className="text-slate-400 block text-[11px]">Exact Size</span>
                  <span className="font-mono text-slate-200 font-semibold">
                    {inspectFile.size.toLocaleString()} bytes ({formatBytes(inspectFile.size)})
                  </span>
                </div>
                <div className="bg-slate-800 p-2.5 rounded-lg">
                  <span className="text-slate-400 block text-[11px]">Last Modified</span>
                  <span className="text-slate-200 font-semibold">
                    {new Date(inspectFile.modifiedAt).toLocaleString()}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-slate-400">Cryptographic SHA-256 Checksum</span>
                  <button
                    onClick={() => copyToClipboard(inspectFile.checksum)}
                    className="flex items-center space-x-1 text-cyan-400 hover:text-cyan-300 text-[11px]"
                  >
                    {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedHash ? 'Copied' : 'Copy Hash'}</span>
                  </button>
                </div>
                <p className="font-mono text-[11px] text-cyan-300 bg-slate-950 p-3 rounded-lg border border-cyan-900/50 break-all select-all">
                  {inspectFile.checksum}
                </p>
                <p className="text-[10px] text-slate-400 mt-1">
                  This SHA-256 hash is compared byte-for-byte against the remote SMB drive destination after transfer. Any deviation triggers an automatic re-transfer.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setInspectFile(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
              >
                Close Inspector
              </button>
            </div>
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
