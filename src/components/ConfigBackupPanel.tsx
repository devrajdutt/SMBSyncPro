import React, { useRef, useState } from 'react';
import {
  KeyRound,
  Lock,
  Unlock,
  Download,
  Upload,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  FileKey2,
  HardDrive,
  CalendarClock,
  Sliders,
  Database,
  X,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import {
  AppConfigPayload,
  BackupContentsSummary,
  EncryptedConfigEnvelope,
  ExportConfigOptions,
  decryptAppConfig,
  parseEncryptedEnvelope,
  summarizeBackupPayload,
} from '../utils/configBackup';

export const ConfigBackupPanel: React.FC = () => {
  const {
    smbDrives,
    jobs,
    localFiles,
    remoteFiles,
    allLogs,
    isVaultConfigured,
    isVaultUnlocked,
    exportEncryptedConfiguration,
    importDecryptedConfiguration,
  } = useSync();

  // Export state
  const [exportOptions, setExportOptions] = useState<ExportConfigOptions>({
    includeDrives: true,
    includeJobs: true,
    includeSettings: true,
    includeMediaMetadata: true,
    includeDeviceAndLogs: true,
  });
  const [exportPassword, setExportPassword] = useState<string>('');
  const [exportConfirmPassword, setExportConfirmPassword] = useState<string>('');
  const [showExportPassword, setShowExportPassword] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  // Import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [rawBackupText, setRawBackupText] = useState<string>('');
  const [parsedEnvelope, setParsedEnvelope] = useState<EncryptedConfigEnvelope | null>(null);
  const [importPassword, setImportPassword] = useState<string>('');
  const [showImportPassword, setShowImportPassword] = useState<boolean>(false);
  const [isDecrypting, setIsDecrypting] = useState<boolean>(false);
  const [decryptedPayload, setDecryptedPayload] = useState<AppConfigPayload | null>(null);
  const [decryptedSummary, setDecryptedSummary] = useState<BackupContentsSummary | null>(null);
  const [restoreStrategy, setRestoreStrategy] = useState<'merge' | 'replace'>('merge');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const anySectionSelected = Object.values(exportOptions).some(Boolean);

  const handleToggleOption = (key: keyof ExportConfigOptions) => {
    setExportOptions(prev => ({ ...prev, [key]: !prev[key] }));
    setExportError(null);
  };

  const handleExportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError(null);
    setExportSuccess(null);

    if (!anySectionSelected) {
      setExportError('Select at least one configuration section to include in the backup.');
      return;
    }
    if (exportPassword.length < 6) {
      setExportError('Encryption password must be at least 6 characters.');
      return;
    }
    if (exportPassword !== exportConfirmPassword) {
      setExportError('Encryption passwords do not match.');
      return;
    }

    try {
      setIsExporting(true);
      const result = await exportEncryptedConfiguration(exportPassword, exportOptions);
      setExportPassword('');
      setExportConfirmPassword('');
      setExportSuccess(
        `Saved encrypted file "${result.filename}" (${result.summary.drivesCount} drives, ${result.summary.jobsCount} jobs, AES-256-GCM).`
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to encrypt and export configuration.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportError(null);
    setImportSuccess(null);
    setDecryptedPayload(null);
    setDecryptedSummary(null);

    try {
      const text = await file.text();
      const envelope = parseEncryptedEnvelope(text);
      setSelectedFileName(file.name);
      setRawBackupText(text);
      setParsedEnvelope(envelope);
    } catch (err) {
      setSelectedFileName(file.name);
      setRawBackupText('');
      setParsedEnvelope(null);
      setImportError(err instanceof Error ? err.message : 'Invalid encrypted backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleClearSelectedFile = () => {
    setSelectedFileName('');
    setRawBackupText('');
    setParsedEnvelope(null);
    setImportPassword('');
    setDecryptedPayload(null);
    setDecryptedSummary(null);
    setImportError(null);
  };

  const handleDecryptPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportSuccess(null);

    if (!rawBackupText || !parsedEnvelope) {
      setImportError('Select a valid encrypted (.smbsync) backup file first.');
      return;
    }
    if (!importPassword) {
      setImportError('Enter the backup password to decrypt.');
      return;
    }

    try {
      setIsDecrypting(true);
      const payload = await decryptAppConfig(rawBackupText, importPassword);
      const summary = summarizeBackupPayload(payload);
      setDecryptedPayload(payload);
      setDecryptedSummary(summary);
    } catch (err) {
      setDecryptedPayload(null);
      setDecryptedSummary(null);
      setImportError(err instanceof Error ? err.message : 'Failed to decrypt configuration file.');
    } finally {
      setIsDecrypting(false);
    }
  };

  const handleApplyRestore = () => {
    if (!decryptedPayload) return;

    const applied = importDecryptedConfiguration(decryptedPayload, restoreStrategy);
    setImportSuccess(
      `Restored configuration (${restoreStrategy === 'replace' ? 'replaced existing state' : 'merged with current setup'}): ${applied.drivesCount} SMB drives, ${applied.jobsCount} sync jobs, ${applied.localFilesCount + applied.remoteFilesCount} indexed file records.`
    );
    setSelectedFileName('');
    setRawBackupText('');
    setParsedEnvelope(null);
    setImportPassword('');
    setDecryptedPayload(null);
    setDecryptedSummary(null);
  };

  return (
    <section
      aria-labelledby="encrypted-config-heading"
      className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-700/70">
        <div>
          <h3 id="encrypted-config-heading" className="font-bold text-white text-sm flex items-center space-x-2">
            <KeyRound className="w-4 h-4 text-emerald-400" />
            <span>Encrypted Configuration Backup &amp; Restore</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Export or import SMB drives, credentials, sync jobs, policies, and indexed metadata using local AES-256-GCM password encryption.
          </p>
        </div>
        <span className="font-mono text-[11px] text-emerald-300 shrink-0">
          PBKDF2-SHA256 · AES-256-GCM
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* EXPORT PANEL */}
        <form onSubmit={handleExportSubmit} className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center space-x-2">
              <Lock className="w-4 h-4 text-blue-400" />
              <h4 className="font-semibold text-white text-sm">Export Encrypted Backup</h4>
            </div>

            <div className="space-y-2 text-xs">
              <span className="text-slate-400 block font-medium">Include in encrypted file:</span>

              <label className="flex items-center justify-between p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer hover:border-slate-700">
                <span className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeDrives}
                    onChange={() => handleToggleOption('includeDrives')}
                    className="rounded text-blue-500"
                  />
                  <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Mapped SMB Drives &amp; Credentials</span>
                </span>
                <span className="font-mono text-slate-400 tabular-nums">{smbDrives.length}</span>
              </label>

              <label className="flex items-center justify-between p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer hover:border-slate-700">
                <span className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeJobs}
                    onChange={() => handleToggleOption('includeJobs')}
                    className="rounded text-blue-500"
                  />
                  <CalendarClock className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Sync Jobs &amp; Schedules</span>
                </span>
                <span className="font-mono text-slate-400 tabular-nums">{jobs.length}</span>
              </label>

              <label className="flex items-center justify-between p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer hover:border-slate-700">
                <span className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeSettings}
                    onChange={() => handleToggleOption('includeSettings')}
                    className="rounded text-blue-500"
                  />
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>Sync Policies, Conflict &amp; Hash Rules</span>
                </span>
                <span className="font-mono text-slate-400">Included</span>
              </label>

              <label className="flex items-center justify-between p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer hover:border-slate-700">
                <span className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeMediaMetadata}
                    onChange={() => handleToggleOption('includeMediaMetadata')}
                    className="rounded text-blue-500"
                  />
                  <Database className="w-3.5 h-3.5 text-rose-400" />
                  <span>Media &amp; File Metadata (EXIF, SHA-256)</span>
                </span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {localFiles.length + remoteFiles.length}
                </span>
              </label>

              <label className="flex items-center justify-between p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer hover:border-slate-700">
                <span className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeDeviceAndLogs}
                    onChange={() => handleToggleOption('includeDeviceAndLogs')}
                    className="rounded text-blue-500"
                  />
                  <FileKey2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Device Storage Spec &amp; Sync Logs</span>
                </span>
                <span className="font-mono text-slate-400 tabular-nums">{allLogs.length}</span>
              </label>

              {isVaultConfigured && !isVaultUnlocked && exportOptions.includeDrives && (
                <div className="p-2.5 rounded-lg bg-cyan-950/40 border border-cyan-500/30 text-cyan-200 text-[11px] leading-snug">
                  Credential Vault is locked: exported drives will keep their AES-256-GCM vault ciphertexts and require your existing 6-10 digit Vault PIN after restore.
                </div>
              )}
            </div>

            <div className="space-y-2.5 text-xs pt-1">
              <div>
                <label htmlFor="config-export-password" className="text-slate-300 block mb-1 font-medium">
                  Encryption Password (min 6 chars)
                </label>
                <div className="relative">
                  <input
                    id="config-export-password"
                    type={showExportPassword ? 'text' : 'password'}
                    value={exportPassword}
                    onChange={e => {
                      setExportPassword(e.target.value);
                      setExportError(null);
                    }}
                    placeholder="Enter strong password to lock file"
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-3 pr-9 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowExportPassword(prev => !prev)}
                    aria-label={showExportPassword ? 'Hide encryption password' : 'Show encryption password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showExportPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="config-export-confirm" className="text-slate-300 block mb-1 font-medium">
                  Confirm Password
                </label>
                <input
                  id="config-export-confirm"
                  type={showExportPassword ? 'text' : 'password'}
                  value={exportConfirmPassword}
                  onChange={e => {
                    setExportConfirmPassword(e.target.value);
                    setExportError(null);
                  }}
                  placeholder="Re-enter encryption password"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {exportError && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{exportError}</span>
              </div>
            )}

            {exportSuccess && (
              <div role="status" className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 text-xs flex items-start space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{exportSuccess}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isExporting}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? 'Encrypting & Saving...' : 'Export Encrypted Backup (.smbsync)'}</span>
          </button>
        </form>

        {/* IMPORT PANEL */}
        <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center space-x-2">
              <Unlock className="w-4 h-4 text-emerald-400" />
              <h4 className="font-semibold text-white text-sm">Import &amp; Decrypt Backup</h4>
            </div>

            <input
              ref={fileInputRef}
              id="config-import-file"
              type="file"
              accept=".smbsync,.json,application/json"
              onChange={handleFileChange}
              className="sr-only"
            />

            {!parsedEnvelope ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-700 bg-slate-950/50 text-center space-y-2.5">
                <FileKey2 className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-xs text-slate-200 font-medium">
                  Load a saved <span className="font-mono text-emerald-300">.smbsync</span> encrypted backup file
                </div>
                <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Decrypted locally on your device with AES-256-GCM. Wrong passwords or modified files are rejected before changing any settings.
                </p>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-700 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-emerald-300 truncate">
                    {selectedFileName}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearSelectedFile}
                    aria-label="Clear selected backup file"
                    className="text-slate-400 hover:text-white p-0.5 rounded"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                  <span>{parsedEnvelope.cipher}</span>
                  <span aria-hidden="true">·</span>
                  <span>{parsedEnvelope.iterations.toLocaleString()} PBKDF2 rounds</span>
                  <span aria-hidden="true">·</span>
                  <span>Exported {new Date(parsedEnvelope.exportedAt).toLocaleString()}</span>
                </div>
              </div>
            )}

            {/* Password entry & Decrypt step */}
            {parsedEnvelope && !decryptedPayload && (
              <form onSubmit={handleDecryptPreview} className="space-y-3 text-xs">
                <div>
                  <label htmlFor="config-import-password" className="text-slate-300 block mb-1 font-medium">
                    Decryption Password
                  </label>
                  <div className="relative">
                    <input
                      id="config-import-password"
                      type={showImportPassword ? 'text' : 'password'}
                      value={importPassword}
                      onChange={e => {
                        setImportPassword(e.target.value);
                        setImportError(null);
                      }}
                      placeholder="Enter backup file password"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-3 pr-9 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowImportPassword(prev => !prev)}
                      aria-label={showImportPassword ? 'Hide decryption password' : 'Show decryption password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showImportPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isDecrypting}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition disabled:opacity-50"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{isDecrypting ? 'Decrypting...' : 'Decrypt & Preview Backup'}</span>
                </button>
              </form>
            )}

            {/* Decrypted Preview & Merge/Replace Strategy */}
            {decryptedPayload && decryptedSummary && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-2">
                  <div className="flex items-center space-x-1.5 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Decryption Verified — Ready to Restore</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300 font-mono tabular-nums">
                    <div>SMB Drives: <strong className="text-white">{decryptedSummary.drivesCount}</strong></div>
                    <div>Sync Jobs: <strong className="text-white">{decryptedSummary.jobsCount}</strong></div>
                    <div>Policies: <strong className="text-white">{decryptedSummary.hasSettings ? 'Yes' : 'Skipped'}</strong></div>
                    <div>Media/Files: <strong className="text-white">{decryptedSummary.localFilesCount + decryptedSummary.remoteFilesCount}</strong></div>
                    <div>Sync Logs: <strong className="text-white">{decryptedSummary.logsCount}</strong></div>
                    <div>Device Spec: <strong className="text-white">{decryptedSummary.hasDeviceStorage ? 'Yes' : 'Skipped'}</strong></div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-slate-300 font-medium block">Restore Mode:</span>
                  <label className="flex items-start space-x-2 p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreStrategy"
                      value="merge"
                      checked={restoreStrategy === 'merge'}
                      onChange={() => setRestoreStrategy('merge')}
                      className="mt-0.5 text-emerald-500"
                    />
                    <span>
                      <strong className="text-slate-100 block">Merge with Existing Setup</strong>
                      <span className="text-[11px] text-slate-400">Adds missing drives, jobs, and metadata while keeping current items.</span>
                    </span>
                  </label>

                  <label className="flex items-start space-x-2 p-2 rounded-lg bg-slate-950/60 border border-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreStrategy"
                      value="replace"
                      checked={restoreStrategy === 'replace'}
                      onChange={() => setRestoreStrategy('replace')}
                      className="mt-0.5 text-amber-500"
                    />
                    <span>
                      <strong className="text-slate-100 block">Replace Entire Configuration</strong>
                      <span className="text-[11px] text-slate-400">Overwrites included drives, jobs, settings, and metadata with backup contents.</span>
                    </span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleApplyRestore}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Apply Imported Configuration</span>
                </button>
              </div>
            )}

            {importError && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{importError}</span>
              </div>
            )}

            {importSuccess && (
              <div role="status" className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 text-xs flex items-start space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{importSuccess}</span>
              </div>
            )}
          </div>

          {!parsedEnvelope && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-600 flex items-center justify-center space-x-2 transition"
            >
              <Upload className="w-4 h-4 text-emerald-400" />
              <span>Choose Backup File (.smbsync)</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
