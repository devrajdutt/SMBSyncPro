import React from 'react';
import { AlertTriangle, Smartphone, HardDrive, ShieldCheck, ArrowRight } from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { formatBytes } from '../utils/syncEngine';
import { truncateHash } from '../utils/checksum';

export const ConflictModal: React.FC = () => {
  const { pendingConflict, resolveConflictPrompt } = useSync();

  if (!pendingConflict) return null;

  const { localFile, remoteFile } = pendingConflict;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-slate-900 border border-amber-500/50 rounded-2xl p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center space-x-3 pb-3 border-b border-slate-800">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-white text-base">File Conflict Detected</h3>
            <p className="text-xs text-slate-400">
              A file with this name already exists on the SMB share with different contents.
            </p>
          </div>
        </div>

        {/* File Name */}
        <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
          <span className="text-[11px] text-slate-400 block mb-0.5">Conflicting Path</span>
          <span className="font-mono text-xs font-semibold text-white break-all">{localFile.path}</span>
        </div>

        {/* Side by side comparison */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          {/* Phone Local Version */}
          <div className="p-3.5 rounded-xl bg-slate-800/80 border border-blue-500/30 space-y-2">
            <div className="flex items-center space-x-1.5 text-blue-400 font-bold">
              <Smartphone className="w-4 h-4" />
              <span>Phone Storage</span>
            </div>
            <div className="text-[11px] space-y-1">
              <div>
                <span className="text-slate-400">Modified:</span>
                <p className="font-medium text-slate-200">{new Date(localFile.modifiedAt).toLocaleString()}</p>
              </div>
              <div>
                <span className="text-slate-400">Size:</span>
                <p className="font-mono text-slate-200">{formatBytes(localFile.size)}</p>
              </div>
              <div>
                <span className="text-slate-400">Checksum:</span>
                <p className="font-mono text-cyan-300 text-[10px]">{truncateHash(localFile.checksum, 6, 4)}</p>
              </div>
            </div>
          </div>

          {/* Remote SMB Drive Version */}
          <div className="p-3.5 rounded-xl bg-slate-800/80 border border-cyan-500/30 space-y-2">
            <div className="flex items-center space-x-1.5 text-cyan-400 font-bold">
              <HardDrive className="w-4 h-4" />
              <span>SMB Network Drive</span>
            </div>
            <div className="text-[11px] space-y-1">
              <div>
                <span className="text-slate-400">Modified:</span>
                <p className="font-medium text-slate-200">{new Date(remoteFile.modifiedAt).toLocaleString()}</p>
              </div>
              <div>
                <span className="text-slate-400">Size:</span>
                <p className="font-mono text-slate-200">{formatBytes(remoteFile.size)}</p>
              </div>
              <div>
                <span className="text-slate-400">Checksum:</span>
                <p className="font-mono text-cyan-300 text-[10px]">{truncateHash(remoteFile.checksum, 6, 4)}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Resolution Options */}
        <div className="space-y-2 pt-1 text-xs">
          <span className="text-slate-400 font-medium block">Select Resolution Action:</span>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              onClick={() => resolveConflictPrompt('keep_local')}
              className="p-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition text-center flex flex-col items-center justify-center space-y-1 shadow-sm"
            >
              <span>Keep Phone</span>
              <span className="text-[10px] font-normal opacity-80">(Overwrite SMB)</span>
            </button>

            <button
              onClick={() => resolveConflictPrompt('keep_remote')}
              className="p-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold border border-slate-700 transition text-center flex flex-col items-center justify-center space-y-1"
            >
              <span>Keep SMB Drive</span>
              <span className="text-[10px] font-normal text-slate-400">(Skip upload)</span>
            </button>

            <button
              onClick={() => resolveConflictPrompt('keep_both')}
              className="p-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold transition text-center flex flex-col items-center justify-center space-y-1 shadow-sm"
            >
              <span>Keep Both</span>
              <span className="text-[10px] font-normal opacity-80">(Auto-rename)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
