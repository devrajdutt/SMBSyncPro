import React, { useState, useEffect } from 'react';
import {
  Lock,
  Unlock,
  Eye,
  EyeOff,
  AlertTriangle,
  ShieldCheck,
  X,
  KeyRound,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import {
  MAX_VAULT_PIN_LENGTH,
  MIN_VAULT_PIN_LENGTH,
  validateVaultPin,
} from '../utils/credentialVault';

interface VaultAuthModalProps {
  isOpen: boolean;
  mode: 'unlock' | 'setup';
  actionDescription?: string;
  onClose: () => void;
  onSuccess?: () => void;
}

export const VaultAuthModal: React.FC<VaultAuthModalProps> = ({
  isOpen,
  mode,
  actionDescription,
  onClose,
  onSuccess,
}) => {
  const { setupCredentialVault, unlockCredentialVault, androidKeystoreStatus } = useSync();

  const [pin, setPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(5);
  const [enableKeystore, setEnableKeystore] = useState<boolean>(
    androidKeystoreStatus.available && androidKeystoreStatus.supported
  );
  const [showPin, setShowPin] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setConfirmPin('');
      setShowPin(false);
      setError(null);
      setEnableKeystore(androidKeystoreStatus.available && androidKeystoreStatus.supported);
    }
  }, [isOpen, mode, androidKeystoreStatus.available, androidKeystoreStatus.supported]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'setup') {
      const pinErr = validateVaultPin(pin);
      if (pinErr) {
        setError(pinErr);
        return;
      }
      if (pin !== confirmPin) {
        setError('Vault PINs do not match.');
        return;
      }
      try {
        setIsSubmitting(true);
        await setupCredentialVault(pin, autoLockMinutes, enableKeystore);
        setPin('');
        setConfirmPin('');
        onSuccess?.();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to initialize Credential Vault.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Unlock mode
    const unlockPinErr = validateVaultPin(pin);
    if (!pin) {
      setError('Enter your 6-10 digit Vault PIN.');
      return;
    }
    if (unlockPinErr && /^\d+$/.test(pin)) {
      setError(unlockPinErr);
      return;
    }

    try {
      setIsSubmitting(true);
      await unlockCredentialVault(pin);
      setPin('');
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlock Credential Vault.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-auth-modal-title"
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              {mode === 'setup' ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h3 id="vault-auth-modal-title" className="font-bold text-white text-base">
                {mode === 'setup' ? 'Set 6-10 Digit Vault PIN' : 'Enter Vault PIN to Unlock'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {actionDescription ||
                  (mode === 'setup'
                    ? 'Encrypts SMB drive passwords locally with AES-256-GCM'
                    : 'Enter your 6-10 digit PIN to open, read, modify, or set SMB passwords')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close vault authentication modal"
            className="text-slate-400 hover:text-white p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5 text-xs">
          <div>
            <label htmlFor="vault-modal-pin" className="text-slate-300 block mb-1 font-medium">
              {mode === 'setup'
                ? `Create Vault PIN (${MIN_VAULT_PIN_LENGTH}-${MAX_VAULT_PIN_LENGTH} numeric digits)`
                : `Vault PIN (${MIN_VAULT_PIN_LENGTH}-${MAX_VAULT_PIN_LENGTH} digits)`}
            </label>
            <div className="relative">
              <input
                id="vault-modal-pin"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="off"
                maxLength={MAX_VAULT_PIN_LENGTH}
                autoFocus
                value={pin}
                onChange={e => {
                  setPin(e.target.value);
                  setError(null);
                }}
                placeholder={mode === 'setup' ? 'Enter 6-10 digit numeric PIN' : 'Enter 6-10 digit Vault PIN'}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-3 pr-9 py-2.5 text-white font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPin(prev => !prev)}
                aria-label={showPin ? 'Hide vault PIN' : 'Show vault PIN'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="mt-1 text-[10px] text-slate-400 flex items-center justify-between">
              <span>Numbers 0-9 only · PBKDF2-SHA256 + AES-256-GCM</span>
              <span className="font-mono text-slate-300 tabular-nums">
                {pin.length}/{MAX_VAULT_PIN_LENGTH}
              </span>
            </div>
          </div>

          {mode === 'setup' && (
            <>
              <div>
                <label htmlFor="vault-modal-confirm" className="text-slate-300 block mb-1 font-medium">
                  Confirm Vault PIN
                </label>
                <input
                  id="vault-modal-confirm"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={MAX_VAULT_PIN_LENGTH}
                  value={confirmPin}
                  onChange={e => {
                    setConfirmPin(e.target.value);
                    setError(null);
                  }}
                  placeholder="Re-enter 6-10 digit Vault PIN"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2.5 text-white font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="vault-modal-autolock" className="text-slate-300 block mb-1 font-medium">
                  Auto-Lock Policy
                </label>
                <select
                  id="vault-modal-autolock"
                  value={autoLockMinutes}
                  onChange={e => setAutoLockMinutes(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value={0}>Lock on every app reload / close</option>
                  <option value={1}>Lock after 1 minute idle (and on reload)</option>
                  <option value={5}>Lock after 5 minutes idle (and on reload)</option>
                  <option value={15}>Lock after 15 minutes idle (and on reload)</option>
                </select>
              </div>

              <label
                className={`flex items-start space-x-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  androidKeystoreStatus.available && androidKeystoreStatus.supported
                    ? 'bg-slate-950/80 border-emerald-500/30 hover:border-emerald-500/50'
                    : 'bg-slate-950/40 border-slate-800 opacity-75 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={enableKeystore}
                  disabled={!androidKeystoreStatus.available || !androidKeystoreStatus.supported}
                  onChange={e => setEnableKeystore(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                />
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-200 text-xs">
                    Android Keystore Unattended Sync
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {androidKeystoreStatus.available && androidKeystoreStatus.supported
                      ? 'Seals the vault key inside Android Keystore so overnight scheduled jobs run while the UI stays PIN-locked.'
                      : 'Available inside the compiled Android APK (Android 6.0+ hardware Keystore).'}
                  </p>
                </div>
              </label>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center space-x-1.5 transition disabled:opacity-50"
            >
              {mode === 'setup' ? <KeyRound className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>
                {isSubmitting
                  ? mode === 'setup'
                    ? 'Encrypting...'
                    : 'Verifying...'
                  : mode === 'setup'
                  ? 'Set PIN & Encrypt'
                  : 'Unlock with PIN'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
