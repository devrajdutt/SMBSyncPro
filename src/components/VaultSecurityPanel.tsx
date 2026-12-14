import React, { useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  FolderCog,
  RefreshCw,
  Cpu,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { MAX_VAULT_PIN_LENGTH, validateVaultPin } from '../utils/credentialVault';
import { VaultAuthModal } from './VaultAuthModal';

export const VaultSecurityPanel: React.FC = () => {
  const {
    vaultMeta,
    isVaultConfigured,
    isVaultUnlocked,
    unencryptedDrivesCount,
    androidKeystoreStatus,
    lockCredentialVault,
    changeVaultPin,
    updateVaultAutoLockMinutes,
    enableKeystoreBackgroundSync,
    disableKeystoreBackgroundSync,
    persistentStorageInfo,
    syncPersistentStorageNow,
    requestAndroidStoragePermission,
  } = useSync();

  const [authModalMode, setAuthModalMode] = useState<'setup' | 'unlock' | null>(null);
  const [sealAfterUnlock, setSealAfterUnlock] = useState<boolean>(false);
  const [showChangePin, setShowChangePin] = useState<boolean>(false);
  const [currentPin, setCurrentPin] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [confirmNewPin, setConfirmNewPin] = useState<string>('');
  const [showPinFields, setShowPinFields] = useState<boolean>(false);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null);

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPanelError(null);
    setPanelSuccess(null);

    if (!currentPin) {
      setPanelError('Enter your current Vault PIN.');
      return;
    }

    const pinErr = validateVaultPin(newPin);
    if (pinErr) {
      setPanelError(pinErr);
      return;
    }
    if (newPin !== confirmNewPin) {
      setPanelError('New Vault PINs do not match.');
      return;
    }

    try {
      setIsBusy(true);
      await changeVaultPin(currentPin, newPin);
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setShowChangePin(false);
      setPanelSuccess('Vault PIN updated. Stored SMB drive ciphertexts remain encrypted cleanly.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed to update Vault PIN.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleManualPersistentSync = () => {
    setPanelError(null);
    const ok = syncPersistentStorageNow();
    if (ok) {
      setPanelSuccess(
        persistentStorageInfo.isNativeAndroid
          ? `Settings snapshot synced to ${persistentStorageInfo.primaryPath} and internal APK mirror.`
          : 'Settings snapshot synced to persistent storage.'
      );
    } else {
      setPanelError('Could not write persistent settings snapshot.');
    }
  };

  const handleToggleKeystore = () => {
    setPanelError(null);
    setPanelSuccess(null);

    if (vaultMeta?.keystoreBackgroundSync) {
      disableKeystoreBackgroundSync();
      setPanelSuccess('Android Keystore key wiped. Scheduled jobs now require the Vault to be unlocked manually.');
      return;
    }

    if (!isVaultUnlocked) {
      setSealAfterUnlock(true);
      setAuthModalMode('unlock');
      return;
    }

    try {
      const res = enableKeystoreBackgroundSync();
      setPanelSuccess(
        res.hardwareBacked
          ? 'Vault key sealed in hardware-backed Android Keystore. Scheduled overnight jobs can run even while UI is PIN-locked.'
          : 'Vault key sealed in Android Keystore for unattended scheduled jobs.'
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed enabling Android Keystore.');
    }
  };

  return (
    <section
      aria-labelledby="vault-security-heading"
      className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-700/70">
        <div>
          <h3 id="vault-security-heading" className="font-bold text-white text-sm flex items-center space-x-2">
            {isVaultConfigured ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-amber-400" />
            )}
            <span>SMB Credential Vault (6-10 Digit PIN Protection)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Encrypts stored SMB access passwords with AES-256-GCM and requires your 6-10 digit Vault PIN to open, read, modify, or set passwords.
          </p>
        </div>

        <span
          className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 self-start sm:self-auto ${
            !isVaultConfigured
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              : isVaultUnlocked
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
          }`}
        >
          {!isVaultConfigured
            ? 'Vault PIN Not Set'
            : isVaultUnlocked
            ? 'Vault Unlocked'
            : 'Vault Locked (Encrypted)'}
        </span>
      </div>

      {!isVaultConfigured ? (
        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-amber-200">
              {unencryptedDrivesCount > 0
                ? `${unencryptedDrivesCount} SMB drive password(s) currently stored unencrypted`
                : 'No 6-10 digit Vault PIN configured yet'}
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Set a 6-10 digit Vault PIN to encrypt all SMB access passwords at rest using AES-256-GCM (PBKDF2-SHA256) and protect reading, setting, or modifying credentials.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalMode('setup')}
            className="shrink-0 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 transition shadow-md shadow-emerald-600/20"
          >
            <KeyRound className="w-4 h-4" />
            <span>Set 6-10 Digit PIN &amp; Encrypt</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {/* Lock / Unlock + Auto-Lock Card */}
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white flex items-center space-x-1.5">
                  {isVaultUnlocked ? (
                    <Unlock className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Lock className="w-4 h-4 text-cyan-400" />
                  )}
                  <span>Vault PIN Access</span>
                </span>
                {isVaultUnlocked ? (
                  <button
                    type="button"
                    onClick={lockCredentialVault}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-semibold transition flex items-center space-x-1"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Lock Vault Now</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAuthModalMode('unlock')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition flex items-center space-x-1"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Unlock with PIN</span>
                  </button>
                )}
              </div>

              <div>
                <label htmlFor="vault-settings-autolock" className="text-slate-400 block mb-1">
                  Auto-Lock Timeout
                </label>
                <select
                  id="vault-settings-autolock"
                  value={vaultMeta?.autoLockMinutes ?? 5}
                  onChange={e => updateVaultAutoLockMinutes(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value={0}>Lock on every reload / app restart</option>
                  <option value={1}>1 minute idle (+ on reload)</option>
                  <option value={5}>5 minutes idle (+ on reload)</option>
                  <option value={15}>15 minutes idle (+ on reload)</option>
                </select>
              </div>
            </div>

            {/* PIN Encryption Summary Card */}
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white flex items-center space-x-1.5">
                    <KeyRound className="w-4 h-4 text-emerald-400" />
                    <span>6-10 Digit PIN Key Wrapping</span>
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-emerald-500/20 text-emerald-300 border-emerald-500/30">
                    Active
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Derives an AES-256-GCM wrapping key with 250,000 PBKDF2-SHA256 iterations and a 16-byte cryptographic salt. Zero plaintext SMB passwords are written to disk.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowChangePin(prev => !prev);
                  setPanelError(null);
                }}
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 text-xs font-semibold transition flex items-center justify-center space-x-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{showChangePin ? 'Hide Change Vault PIN' : 'Change 6-10 Digit Vault PIN'}</span>
              </button>
            </div>
          </div>

          {/* Android Hardware Keystore Card */}
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-semibold text-white">
                  Android Hardware Keystore (Overnight Scheduled Sync)
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    !androidKeystoreStatus.available
                      ? 'bg-slate-800 text-slate-300 border-slate-700'
                      : vaultMeta?.keystoreBackgroundSync && androidKeystoreStatus.enrolled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {!androidKeystoreStatus.available
                    ? 'Android APK Only'
                    : vaultMeta?.keystoreBackgroundSync && androidKeystoreStatus.enrolled
                    ? androidKeystoreStatus.hardwareBacked
                      ? 'Active · Hardware TEE'
                      : 'Active · Sealed Keystore'
                    : 'PIN-Only (Disabled)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {!androidKeystoreStatus.available
                  ? 'On the Android APK, seals a hardware-wrapped copy of your Vault key in Android Keystore so overnight scheduled backup jobs run without prompting for your PIN, while SMB passwords stay PIN-locked in the UI.'
                  : vaultMeta?.keystoreBackgroundSync && androidKeystoreStatus.enrolled
                  ? 'Your Vault master key is sealed inside Android Keystore. Scheduled overnight backups can unlock SMB drives automatically while UI password inspection/editing stays locked.'
                  : 'Enable Android Keystore sealing so scheduled jobs run overnight even after the Vault auto-locks.'}
              </p>
            </div>

            {androidKeystoreStatus.available && androidKeystoreStatus.supported && (
              <button
                type="button"
                onClick={handleToggleKeystore}
                className={`shrink-0 px-3.5 py-2 rounded-lg font-semibold text-xs border transition whitespace-nowrap ${
                  vaultMeta?.keystoreBackgroundSync
                    ? 'bg-slate-800 hover:bg-slate-700 text-rose-300 border-rose-500/30'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/40'
                }`}
              >
                {vaultMeta?.keystoreBackgroundSync
                  ? 'Disable & Wipe Keystore Key'
                  : 'Enable Android Keystore Sync'}
              </button>
            )}
          </div>

          {showChangePin && (
            <form
              onSubmit={handleChangePin}
              noValidate
              className="p-4 rounded-xl bg-slate-900/80 border border-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
            >
              <div>
                <label htmlFor="vault-current-pin" className="text-slate-300 block mb-1">
                  Current Vault PIN
                </label>
                <input
                  id="vault-current-pin"
                  type={showPinFields ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={MAX_VAULT_PIN_LENGTH}
                  value={currentPin}
                  onChange={e => setCurrentPin(e.target.value)}
                  placeholder="6-10 digits"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="vault-new-pin" className="text-slate-300 block mb-1">
                  New Vault PIN (6-10 digits)
                </label>
                <input
                  id="vault-new-pin"
                  type={showPinFields ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={MAX_VAULT_PIN_LENGTH}
                  value={newPin}
                  onChange={e => setNewPin(e.target.value)}
                  placeholder="6-10 digits"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="vault-confirm-new-pin" className="text-slate-300 block mb-1">
                  Confirm New PIN
                </label>
                <div className="relative">
                  <input
                    id="vault-confirm-new-pin"
                    type={showPinFields ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={MAX_VAULT_PIN_LENGTH}
                    value={confirmNewPin}
                    onChange={e => setConfirmNewPin(e.target.value)}
                    placeholder="Re-enter PIN"
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-3 pr-8 py-2 text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPinFields(p => !p)}
                    aria-label={showPinFields ? 'Hide PIN inputs' : 'Show PIN inputs'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showPinFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                >
                  Update Vault PIN
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Fixed On-Device Persistent Storage Across APK Updates */}
      <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-2.5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <FolderCog className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="font-semibold text-white">
              Persistent Settings Storage Across APK Updates
            </span>
          </div>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border self-start sm:self-auto ${
              persistentStorageInfo.activeBackend === 'android_external_documents'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : persistentStorageInfo.activeBackend === 'android_internal_mirror'
                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {persistentStorageInfo.activeBackend === 'android_external_documents'
              ? 'Android Shared Documents Active'
              : persistentStorageInfo.activeBackend === 'android_internal_mirror'
              ? 'Android App Files + Prefs Active'
              : 'Web Browser Local Storage'}
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          {persistentStorageInfo.isNativeAndroid
            ? 'Drives, encrypted vault keys, sync schedules, and policies automatically persist in fixed on-device Android storage so updating the APK keeps all your configuration intact.'
            : 'Inside the compiled Android APK, settings automatically persist to shared Android Documents storage (/Documents/SMBSyncPro/smbsyncpro_config.json) plus app-private files & SharedPreferences so APK updates never wipe your setup.'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] bg-slate-950/70 p-2.5 rounded-lg border border-slate-800">
          <div className="truncate">
            <span className="text-slate-500 block font-sans text-[10px]">Fixed Phone Path (APK)</span>
            <span className="text-cyan-300" title={persistentStorageInfo.primaryPath}>
              {persistentStorageInfo.primaryPath}
            </span>
          </div>
          <div className="truncate">
            <span className="text-slate-500 block font-sans text-[10px]">Backup Mirror / Last Synced</span>
            <span className="text-slate-300">
              {persistentStorageInfo.lastSavedAt
                ? `${new Date(persistentStorageInfo.lastSavedAt).toLocaleTimeString()} (${persistentStorageInfo.savedBytes} B)`
                : persistentStorageInfo.fallbackPath}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={handleManualPersistentSync}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-[11px] font-semibold flex items-center space-x-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Sync Settings Snapshot Now</span>
          </button>

          {persistentStorageInfo.isNativeAndroid && persistentStorageInfo.needsStoragePermission && (
            <button
              type="button"
              onClick={requestAndroidStoragePermission}
              className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition"
            >
              Grant Documents Folder Write Access
            </button>
          )}
        </div>
      </div>

      {panelError && (
        <div role="alert" className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{panelError}</span>
        </div>
      )}

      {panelSuccess && (
        <div role="status" className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 text-xs flex items-start space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{panelSuccess}</span>
        </div>
      )}

      <VaultAuthModal
        isOpen={authModalMode !== null}
        mode={authModalMode || 'unlock'}
        actionDescription={
          sealAfterUnlock
            ? 'Enter your 6-10 digit Vault PIN once to seal the decryption key inside Android Keystore'
            : undefined
        }
        onClose={() => {
          setAuthModalMode(null);
          setSealAfterUnlock(false);
        }}
        onSuccess={() => {
          if (sealAfterUnlock) {
            setSealAfterUnlock(false);
            try {
              const res = enableKeystoreBackgroundSync();
              setPanelSuccess(
                res.hardwareBacked
                  ? 'Vault key sealed in hardware-backed Android Keystore for unattended scheduled jobs.'
                  : 'Vault key sealed in Android Keystore for unattended scheduled jobs.'
              );
            } catch (err) {
              setPanelError(err instanceof Error ? err.message : 'Failed sealing key into Android Keystore.');
            }
          }
        }}
      />
    </section>
  );
};
