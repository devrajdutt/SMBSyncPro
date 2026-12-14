import React, { useState } from 'react';
import {
  HardDrive,
  Plus,
  CheckCircle2,
  AlertCircle,
  Activity,
  Trash2,
  Server,
  Key,
  Shield,
  ShieldCheck,
  ShieldAlert,
  FolderTree,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Copy,
  Check,
  KeyRound,
  Pencil,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { SMBDriveConfig } from '../types/sync';
import { formatBytes } from '../utils/syncEngine';
import { normalizeSmbCredentials } from '../utils/smbNative';
import { isTailscaleAddress } from '../utils/tailscale';
import { VaultAuthModal } from './VaultAuthModal';

type PendingVaultIntent =
  | { type: 'add' }
  | { type: 'edit'; drive: SMBDriveConfig }
  | { type: 'read'; driveId: string }
  | null;

export const SMBDrivesView: React.FC = () => {
  const {
    smbDrives,
    activeDrive,
    setActiveDriveId,
    addSMBDrive,
    updateSMBDrive,
    deleteSMBDrive,
    testSMBConnection,
    loadSampleDemoDrives,
    isVaultConfigured,
    isVaultUnlocked,
    unlockedDrivePasswords,
    unencryptedDrivesCount,
    lockCredentialVault,
    readDrivePassword,
  } = useSync();

  const [isDriveModalOpen, setIsDriveModalOpen] = useState<boolean>(false);
  const [editingDriveId, setEditingDriveId] = useState<string | null>(null);
  const [deleteCandidateDrive, setDeleteCandidateDrive] = useState<SMBDriveConfig | null>(null);
  const [testingDriveId, setTestingDriveId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; message: string } | null>(null);

  // Vault protection UI state
  const [vaultModalMode, setVaultModalMode] = useState<'setup' | 'unlock' | null>(null);
  const [vaultActionDesc, setVaultActionDesc] = useState<string | undefined>(undefined);
  const [pendingIntent, setPendingIntent] = useState<PendingVaultIntent>(null);
  const [revealedDriveIds, setRevealedDriveIds] = useState<Record<string, boolean>>({});
  const [copiedDriveId, setCopiedDriveId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [showModalPassword, setShowModalPassword] = useState<boolean>(false);
  const [isSavingDrive, setIsSavingDrive] = useState<boolean>(false);

  // Form state
  const [name, setName] = useState<string>('');
  const [host, setHost] = useState<string>('192.168.1.');
  const [share, setShare] = useState<string>('PhoneBackups');
  const [folderPath, setFolderPath] = useState<string>('/MobileSync');
  const [port, setPort] = useState<number>(445);
  const [domain, setDomain] = useState<string>('');
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [isGuest, setIsGuest] = useState<boolean>(false);
  const [smbDialect, setSmbDialect] = useState<'SMB 3.1.1' | 'SMB 3.0' | 'SMB 2.1'>('SMB 3.1.1');

  const openAddDriveModal = () => {
    setEditingDriveId(null);
    setName('');
    setHost('192.168.1.');
    setShare('PhoneBackups');
    setFolderPath('/MobileSync');
    setPort(445);
    setDomain('');
    setUsername('');
    setPassword('');
    setIsGuest(false);
    setSmbDialect('SMB 3.1.1');
    setShowModalPassword(false);
    setModalError(null);
    setIsDriveModalOpen(true);
  };

  const openEditDriveModal = (drive: SMBDriveConfig, explicitPassword?: string) => {
    setEditingDriveId(drive.id);
    setName(drive.name);
    setHost(drive.host);
    setShare(drive.share);
    setFolderPath(drive.folderPath);
    setPort(drive.port);
    setDomain(drive.domain);
    setUsername(drive.username);
    setPassword(
      explicitPassword !== undefined
        ? explicitPassword
        : readDrivePassword(drive.id) ?? drive.password ?? ''
    );
    setIsGuest(drive.isGuest);
    setSmbDialect(drive.smbDialect);
    setShowModalPassword(false);
    setModalError(null);
    setIsDriveModalOpen(true);
  };

  const handleProtectedAddClick = () => {
    if (isVaultConfigured && !isVaultUnlocked) {
      setPendingIntent({ type: 'add' });
      setVaultActionDesc('Enter your 6-10 digit Vault PIN to set a new SMB drive password');
      setVaultModalMode('unlock');
      return;
    }
    openAddDriveModal();
  };

  const handleProtectedEditClick = (drive: SMBDriveConfig) => {
    if (isVaultConfigured && !isVaultUnlocked) {
      setPendingIntent({ type: 'edit', drive });
      setVaultActionDesc(
        `Enter your 6-10 digit Vault PIN to edit \\\\${drive.host}\\${drive.share}`
      );
      setVaultModalMode('unlock');
      return;
    }
    openEditDriveModal(drive);
  };

  const handleProtectedReadClick = (drive: SMBDriveConfig) => {
    if (isVaultConfigured && !isVaultUnlocked) {
      setPendingIntent({ type: 'read', driveId: drive.id });
      setVaultActionDesc(
        `Enter your 6-10 digit Vault PIN to read the SMB access password for \\\\${drive.host}\\${drive.share}`
      );
      setVaultModalMode('unlock');
      return;
    }
    setRevealedDriveIds(prev => ({ ...prev, [drive.id]: !prev[drive.id] }));
  };

  const handleVaultAuthSuccess = () => {
    const intent = pendingIntent;
    setPendingIntent(null);
    if (!intent) return;

    if (intent.type === 'add') {
      openAddDriveModal();
    } else if (intent.type === 'edit') {
      openEditDriveModal(intent.drive);
    } else if (intent.type === 'read') {
      setRevealedDriveIds(prev => ({ ...prev, [intent.driveId]: true }));
    }
  };

  const handleCopyPassword = async (driveId: string) => {
    const secret = readDrivePassword(driveId);
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedDriveId(driveId);
      setTimeout(() => setCopiedDriveId(null), 2000);
    } catch {}
  };

  const handleTest = async (id: string) => {
    setTestingDriveId(id);
    setTestResult(null);
    const res = await testSMBConnection(id);
    setTestingDriveId(null);
    setTestResult({ id, success: res.success, message: res.message });
  };

  const handleConfirmDeleteDrive = () => {
    if (!deleteCandidateDrive) return;
    const id = deleteCandidateDrive.id;
    deleteSMBDrive(id);
    setDeleteCandidateDrive(null);
    if (testResult?.id === id) {
      setTestResult(null);
    }
    setRevealedDriveIds(prev => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleSaveDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const cleanHost = host.trim().replace(/^\\\\/, '').replace(/\/.*$/, '');
    const cleanShare = share.trim().replace(/^\\+/, '');
    const rawFolder = folderPath.trim() || '/';
    const cleanFolder = rawFolder.startsWith('/') ? rawFolder : `/${rawFolder}`;

    if (!cleanHost) {
      setModalError('Enter a valid SMB server IP address or hostname.');
      return;
    }
    if (!cleanShare) {
      setModalError('Enter a valid SMB share name.');
      return;
    }

    const normalizedCreds = normalizeSmbCredentials(username, domain, isGuest);

    try {
      setIsSavingDrive(true);
      if (editingDriveId) {
        await updateSMBDrive(editingDriveId, {
          name: name.trim() || `SMB (${cleanHost})`,
          host: cleanHost,
          share: cleanShare,
          folderPath: cleanFolder,
          port: Number(port) || 445,
          domain: normalizedCreds.domain,
          username: normalizedCreds.username,
          password: isGuest ? '' : password,
          isGuest,
          smbDialect,
        });
        if (testResult?.id === editingDriveId) {
          setTestResult(null);
        }
      } else {
        await addSMBDrive({
          name: name.trim() || `SMB (${cleanHost})`,
          host: cleanHost,
          share: cleanShare,
          folderPath: cleanFolder,
          port: Number(port) || 445,
          domain: normalizedCreds.domain,
          username: normalizedCreds.username,
          password: isGuest ? '' : password,
          isGuest,
          smbDialect,
          connected: false,
          latencyMs: 0,
          totalSpaceBytes: 2 * 1024 * 1024 * 1024 * 1024,
          freeSpaceBytes: 1.2 * 1024 * 1024 * 1024 * 1024,
          lastProbeTime: 0,
        });
      }

      setIsDriveModalOpen(false);
      setEditingDriveId(null);
      setPassword('');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to save SMB drive credentials.');
    } finally {
      setIsSavingDrive(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center space-x-2">
            <HardDrive className="w-5 h-5 text-cyan-400" />
            <span>Windows SMB Network Drives</span>
          </h2>
          <p className="text-xs text-slate-400">
            Configure, edit, or remove Windows file shares, Synology/QNAP NAS, or TrueNAS SMB servers with PIN-protected credentials and real SMB 3.1.1 / 2.1 verification on Android.
          </p>
        </div>

        <button
          type="button"
          onClick={handleProtectedAddClick}
          className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/30 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add SMB Drive</span>
        </button>
      </div>

      {/* Credential Vault 6-10 Digit PIN Guard Banner */}
      <div
        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          !isVaultConfigured
            ? 'bg-amber-950/30 border-amber-500/35'
            : isVaultUnlocked
            ? 'bg-emerald-950/25 border-emerald-500/30'
            : 'bg-cyan-950/30 border-cyan-500/35'
        }`}
      >
        <div className="flex items-start space-x-3 text-xs">
          <div
            className={`p-2 rounded-xl shrink-0 ${
              !isVaultConfigured
                ? 'bg-amber-500/15 text-amber-400'
                : isVaultUnlocked
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-cyan-500/15 text-cyan-400'
            }`}
          >
            {!isVaultConfigured ? (
              <ShieldAlert className="w-4 h-4" />
            ) : isVaultUnlocked ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
          </div>
          <div className="space-y-0.5">
            <div className="font-semibold text-white flex flex-wrap items-center gap-2">
              <span>
                {!isVaultConfigured
                  ? 'SMB Passwords Are Not Encrypted Yet'
                  : isVaultUnlocked
                  ? 'Credential Vault Unlocked (AES-256-GCM Active)'
                  : 'Credential Vault Locked (6-10 Digit PIN Required)'}
              </span>
              {unencryptedDrivesCount > 0 && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  {unencryptedDrivesCount} plaintext
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300">
              {!isVaultConfigured
                ? 'Set a 6-10 digit Vault PIN to encrypt all SMB access passwords at rest using AES-256-GCM.'
                : isVaultUnlocked
                ? 'SMB passwords are encrypted at rest and decrypted only in memory. Lock the vault when finished.'
                : 'Enter your 6-10 digit Vault PIN to view, copy, edit, or set SMB access passwords.'}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          {!isVaultConfigured ? (
            <button
              type="button"
              onClick={() => {
                setPendingIntent(null);
                setVaultActionDesc('Encrypt all SMB drive passwords with a 6-10 digit PIN');
                setVaultModalMode('setup');
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Set 6-10 Digit PIN &amp; Encrypt</span>
            </button>
          ) : isVaultUnlocked ? (
            <button
              type="button"
              onClick={() => {
                setRevealedDriveIds({});
                lockCredentialVault();
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Lock Vault</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPendingIntent(null);
                setVaultActionDesc('Enter your 6-10 digit PIN to read, modify, or set SMB passwords');
                setVaultModalMode('unlock');
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Unlock with PIN</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State when no drives are configured */}
      {smbDrives.length === 0 && (
        <div className="p-8 rounded-3xl bg-slate-900/90 border border-slate-800 text-center space-y-4 max-w-2xl mx-auto shadow-2xl">
          <div className="w-16 h-16 rounded-3xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center mx-auto shadow-lg shadow-cyan-500/10">
            <Server className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">No SMB Network Drives Configured</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-lg mx-auto">
              SMB SyncPro communicates directly with your Windows PC, Mac, Synology, or TrueNAS server on your Wi-Fi network. Add your drive details to start syncing your real phone files.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleProtectedAddClick}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-lg shadow-blue-600/30 transition flex items-center justify-center space-x-2"
            >
              <Plus className="w-4 h-4" />
              <span>Add Your Windows / NAS SMB Drive</span>
            </button>
            <button
              type="button"
              onClick={loadSampleDemoDrives}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 transition flex items-center justify-center space-x-2"
            >
              <span>Load Sample Demo Drives</span>
            </button>
          </div>
        </div>
      )}

      {/* Drives Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {smbDrives.map((drive) => {
          const isActive = drive.id === activeDrive?.id;
          const isTesting = testingDriveId === drive.id;
          const hasStoredPassword = Boolean(
            !drive.isGuest && (drive.encryptedPassword || drive.hasPassword || drive.password)
          );
          const isEncrypted = Boolean(drive.encryptedPassword);
          const decryptedPw = !isVaultConfigured
            ? drive.password
            : isVaultUnlocked
            ? unlockedDrivePasswords[drive.id]
            : undefined;
          const isRevealed = Boolean(revealedDriveIds[drive.id] && (!isVaultConfigured || isVaultUnlocked));

          return (
            <div
              key={drive.id}
              className={`p-5 rounded-2xl bg-slate-800/90 border transition shadow-sm flex flex-col justify-between ${
                isActive
                  ? 'border-cyan-500/80 bg-gradient-to-b from-slate-800 to-cyan-950/20 ring-1 ring-cyan-500/30'
                  : 'border-slate-700/80 hover:border-slate-600'
              }`}
            >
              <div>
                {/* Card Header */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center space-x-3">
                    <div className={`p-2.5 rounded-xl ${
                      isActive ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30' : 'bg-slate-700/60 text-slate-300'
                    }`}>
                      <Server className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-100 text-sm">{drive.name}</h3>
                      <div className="flex items-center space-x-2 text-[10px] text-slate-400">
                        <span className="font-mono text-cyan-400">{drive.smbDialect}</span>
                        <span>&bull;</span>
                        <span>Port {drive.port}</span>
                      </div>
                    </div>
                  </div>

                  {isActive && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 flex items-center space-x-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Active</span>
                    </span>
                  )}
                </div>

                {/* Path and details */}
                <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-700/60 space-y-1.5 text-xs font-mono mb-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-300 truncate font-semibold">
                      \\{drive.host}\{drive.share}
                    </span>
                    {isTailscaleAddress(drive.host) && (
                      <span className="shrink-0 font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        Tailscale
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center space-x-1">
                    <FolderTree className="w-3 h-3 text-cyan-400" />
                    <span className="truncate">{drive.folderPath}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center space-x-1 pt-1 border-t border-slate-800">
                    <Key className="w-3 h-3 text-amber-400" />
                    <span className="truncate">
                      User: {drive.isGuest ? 'Guest Access' : drive.domain ? `${drive.domain}\\${drive.username}` : drive.username}
                    </span>
                  </div>

                  {!drive.isGuest && (
                    <div className="pt-1.5 border-t border-slate-800/80 space-y-1.5 font-sans">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center space-x-1">
                          {isEncrypted ? (
                            <>
                              <Shield className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300 font-medium">AES-256 Encrypted</span>
                            </>
                          ) : hasStoredPassword ? (
                            <>
                              <ShieldAlert className="w-3 h-3 text-rose-400" />
                              <span className="text-rose-300 font-medium">Plaintext (Unprotected)</span>
                            </>
                          ) : (
                            <span className="text-slate-500">No password stored</span>
                          )}
                        </span>

                        {hasStoredPassword && (
                          <button
                            type="button"
                            onClick={() => handleProtectedReadClick(drive)}
                            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-semibold transition"
                          >
                            {isVaultConfigured && !isVaultUnlocked ? (
                              <>
                                <Lock className="w-3 h-3 text-cyan-400" />
                                <span>PIN to Read</span>
                              </>
                            ) : isRevealed ? (
                              <>
                                <EyeOff className="w-3 h-3 text-slate-400" />
                                <span>Hide</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3 text-emerald-400" />
                                <span>Read Password</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {isRevealed && decryptedPw && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-emerald-500/30 font-mono text-[11px] text-emerald-200">
                          <span className="truncate select-all">{decryptedPw}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyPassword(drive.id)}
                            aria-label={`Copy password for ${drive.name}`}
                            className="shrink-0 text-slate-400 hover:text-white"
                          >
                            {copiedDriveId === drive.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Storage usage bar */}
                <div className="mb-4">
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Free Space</span>
                    <span className="text-emerald-400 font-medium">
                      {formatBytes(drive.freeSpaceBytes)} / {formatBytes(drive.totalSpaceBytes)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 rounded-full"
                      style={{
                        width: `${Math.round(((drive.totalSpaceBytes - drive.freeSpaceBytes) / drive.totalSpaceBytes) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Test probe banner */}
                {testResult?.id === drive.id && (
                  <div className={`p-2.5 rounded-xl text-xs mb-3 flex items-start space-x-2 border ${
                    testResult.success
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                  }`}>
                    {testResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-snug min-w-0 [overflow-wrap:anywhere]">{testResult.message}</span>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-700/60 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={() => handleTest(drive.id)}
                    disabled={isTesting}
                    className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium transition disabled:opacity-50"
                    title="Test SMB network latency and share write permissions"
                  >
                    <Activity className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin text-cyan-400' : 'text-slate-400'}`} />
                    <span>{isTesting ? 'Probing...' : 'Test'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleProtectedEditClick(drive)}
                    className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-slate-700/80 hover:bg-slate-600 text-slate-200 text-xs font-medium transition"
                    aria-label={`Edit ${drive.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5 text-amber-400" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="flex items-center space-x-2">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => setActiveDriveId(drive.id)}
                      className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-xs font-semibold transition"
                    >
                      Set Active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeleteCandidateDrive(drive)}
                    className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/30 text-xs font-medium transition"
                    aria-label={`Delete ${drive.name}`}
                    title={`Delete ${drive.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit SMB Drive Modal */}
      {isDriveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="smb-drive-modal-title"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4 my-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <Server className="w-5 h-5 text-cyan-400" />
                <h3 id="smb-drive-modal-title" className="font-bold text-white text-base">
                  {editingDriveId ? 'Edit SMB Network Drive & Credentials' : 'Configure Windows SMB Network Share'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDriveModalOpen(false)}
                aria-label="Close SMB drive dialog"
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveDrive} noValidate className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="smb-drive-name" className="text-slate-300 block mb-1 font-medium">Friendly Drive Label</label>
                <input
                  id="smb-drive-name"
                  type="text"
                  placeholder="e.g. Living Room PC, Synology DS920+, Work Server"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="smb-drive-host" className="text-slate-300 block mb-1 font-medium">Server Host / IP Address</label>
                  <input
                    id="smb-drive-host"
                    type="text"
                    required
                    placeholder="192.168.1.150 or nas.local"
                    value={host}
                    onChange={e => setHost(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label htmlFor="smb-drive-port" className="text-slate-300 block mb-1 font-medium">SMB Port</label>
                  <input
                    id="smb-drive-port"
                    type="number"
                    value={port}
                    onChange={e => setPort(Number(e.target.value))}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="smb-drive-share" className="text-slate-300 block mb-1 font-medium">Share Name</label>
                  <input
                    id="smb-drive-share"
                    type="text"
                    required
                    placeholder="Backups or FamilyShare"
                    value={share}
                    onChange={e => setShare(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label htmlFor="smb-drive-folder" className="text-slate-300 block mb-1 font-medium">Folder Path inside Share</label>
                  <input
                    id="smb-drive-folder"
                    type="text"
                    placeholder="/PhoneSync"
                    value={folderPath}
                    onChange={e => setFolderPath(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="smb-drive-domain" className="text-slate-300 block mb-1 font-medium">Domain (Optional)</label>
                  <input
                    id="smb-drive-domain"
                    type="text"
                    placeholder="Blank for local / MS"
                    value={domain}
                    onChange={e => setDomain(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor="smb-drive-dialect" className="text-slate-300 block mb-1 font-medium">SMB Dialect</label>
                  <select
                    id="smb-drive-dialect"
                    value={smbDialect}
                    onChange={e => setSmbDialect(e.target.value as any)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="SMB 3.1.1">SMB 3.1.1 (Windows 11/10, Modern NAS - AES-128-GCM)</option>
                    <option value="SMB 3.0">SMB 3.0 (Windows Server 2012)</option>
                    <option value="SMB 2.1">SMB 2.1 (Legacy Compatibility)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2">
                <label className="flex items-center space-x-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isGuest}
                    onChange={e => setIsGuest(e.target.checked)}
                    className="rounded text-cyan-500 focus:ring-0"
                  />
                  <span>Guest / Anonymous SMB Share (No password required)</span>
                </label>
              </div>

              {!isGuest && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="smb-drive-username" className="text-slate-300 block mb-1 font-medium">Username</label>
                      <input
                        id="smb-drive-username"
                        type="text"
                        placeholder="phone_backup"
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div>
                      <label htmlFor="smb-drive-password" className="text-slate-300 block mb-1 font-medium">SMB Access Password</label>
                      <div className="relative">
                        <input
                          id="smb-drive-password"
                          type={showModalPassword ? 'text' : 'password'}
                          placeholder="••••••••"
                          value={password}
                          onChange={e => setPassword(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-3 pr-8 py-2 text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowModalPassword(p => !p)}
                          aria-label={showModalPassword ? 'Hide SMB access password' : 'Show SMB access password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        >
                          {showModalPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] flex items-center space-x-1.5">
                    {isVaultConfigured ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="text-emerald-300">
                          Password will be encrypted with AES-256-GCM before saving to device storage.
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="text-amber-300">
                          Set a 6-10 digit Vault PIN after saving to encrypt SMB credentials at rest.
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {modalError && (
                <div role="alert" className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="pt-4 border-t border-slate-800 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsDriveModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDrive}
                  className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition shadow-md disabled:opacity-50"
                >
                  {isSavingDrive ? 'Encrypting & Saving...' : editingDriveId ? 'Save Changes' : 'Save & Connect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteCandidateDrive && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-drive-dialog-title"
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-start space-x-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 id="delete-drive-dialog-title" className="font-bold text-white text-base">
                  Delete SMB Drive Location
                </h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Remove <strong className="text-white">{deleteCandidateDrive.name}</strong> (
                  <code className="text-cyan-300">\\{deleteCandidateDrive.host}\{deleteCandidateDrive.share}</code>)?
                  Its saved configuration and encrypted credentials will be removed from this device.
                </p>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={() => setDeleteCandidateDrive(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDrive}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition"
              >
                Delete Drive
              </button>
            </div>
          </div>
        </div>
      )}

      <VaultAuthModal
        isOpen={vaultModalMode !== null}
        mode={vaultModalMode || 'unlock'}
        actionDescription={vaultActionDesc}
        onClose={() => {
          setVaultModalMode(null);
          setPendingIntent(null);
        }}
        onSuccess={handleVaultAuthSuccess}
      />
    </div>
  );
};
