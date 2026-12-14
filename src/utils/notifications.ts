import { SyncOutcomeSummary, SyncSettings } from '../types/sync';
import { formatBytes } from './syncEngine';

export type SyncNotificationCondition =
  | 'uploaded'
  | 'no_changes'
  | 'error'
  | 'skipped_or_paused';

export type SyncNotificationChannel = 'smb_sync_reports' | 'smb_sync_alerts';

export interface SyncNotificationInput {
  jobName: string;
  isScheduledJob: boolean;
  resultStatus: 'completed' | 'failed' | 'warning' | 'cancelled';
  targetSubfolder?: string;
  outcome?: SyncOutcomeSummary | null;
  detailMessage?: string;
  skipReason?: 'wifi_required' | 'charging_required' | 'cancelled';
}

export interface SyncNotificationPayload {
  title: string;
  body: string;
  channelId: SyncNotificationChannel;
  condition: SyncNotificationCondition;
  notificationId: number;
  tag?: string;
}

export function classifySyncNotificationCondition(
  input: SyncNotificationInput
): SyncNotificationCondition {
  const outcome = input.outcome;
  if (input.skipReason === 'wifi_required' || input.skipReason === 'charging_required' || input.skipReason === 'cancelled') {
    return 'skipped_or_paused';
  }
  if (input.resultStatus === 'failed' || (outcome && outcome.failedCount > 0)) {
    return 'error';
  }
  if (input.resultStatus === 'cancelled') {
    return 'skipped_or_paused';
  }
  if (
    outcome &&
    (outcome.uploadedCount > 0 ||
      outcome.deletedCount > 0 ||
      (outcome.deletedLocalCount || 0) > 0)
  ) {
    return 'uploaded';
  }
  if (input.resultStatus === 'warning') {
    // 0 matching local files is still a completed run check with no files synced,
    // unless it was explicitly deferred for Wi-Fi/charging/cancelled above.
    if (outcome && outcome.totalPlanned === 0) {
      return 'no_changes';
    }
    return 'skipped_or_paused';
  }
  return 'no_changes';
}

export function shouldSendSyncNotification(
  settings: SyncSettings,
  params: {
    condition: SyncNotificationCondition;
    isScheduledJob: boolean;
  }
): boolean {
  if (settings.notifyOnComplete === false) {
    return false;
  }
  if (!params.isScheduledJob && settings.notifyForManualSyncs === false) {
    return false;
  }
  switch (params.condition) {
    case 'uploaded':
      return settings.notifyWhenFilesUploaded !== false;
    case 'no_changes':
      return settings.notifyWhenNoChanges !== false;
    case 'error':
      return settings.notifyOnErrors !== false;
    case 'skipped_or_paused':
      return settings.notifyOnSkippedOrPaused !== false;
    default:
      return true;
  }
}

function stableNotificationId(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  // Keep positive IDs away from reserved system/service IDs (1000..99999)
  return 1000 + (Math.abs(hash) % 90000);
}

export function buildSyncNotificationPayload(
  input: SyncNotificationInput
): SyncNotificationPayload {
  const condition = classifySyncNotificationCondition(input);
  const outcome = input.outcome;
  const folder = input.targetSubfolder || outcome?.targetSubfolder || '/';
  const label = input.jobName.trim() || 'SMB Backup Sync';

  let title = `Sync Update: ${label}`;
  let body = input.detailMessage || 'Backup job finished.';
  let channelId: SyncNotificationChannel = 'smb_sync_reports';

  if (condition === 'uploaded' && outcome) {
    const uploadedBytes = outcome.uploadedBytes ? ` (${formatBytes(outcome.uploadedBytes)})` : '';
    const cleanedSuffix =
      outcome.deletedLocalCount && outcome.deletedLocalCount > 0
        ? ` • Freed ${outcome.deletedLocalCount} local file(s)`
        : '';
    const verifiedSuffix =
      outcome.skippedCount > 0 ? ` • ${outcome.skippedCount} already verified` : '';
    title = `Backup Complete: ${label}`;
    if (outcome.uploadedCount > 0) {
      body = `Synced ${outcome.uploadedCount} file(s)${uploadedBytes} to ${folder}${verifiedSuffix}${cleanedSuffix}.`;
    } else {
      body = `Completed maintenance on ${folder} (${outcome.deletedCount} remote change(s)${cleanedSuffix}).`;
    }
  } else if (condition === 'no_changes') {
    title = `Backup Ran (No New Files): ${label}`;
    if (input.detailMessage) {
      body = input.detailMessage;
    } else if (outcome && outcome.skippedCount > 0) {
      const skippedBytes = outcome.skippedBytes ? ` (${formatBytes(outcome.skippedBytes)})` : '';
      body = `0 new files uploaded • ${outcome.skippedCount} existing file(s)${skippedBytes} verified on ${folder}.`;
    } else if (outcome && outcome.totalPlanned === 0) {
      body = `0 files queued for upload to ${folder}.`;
    } else {
      body = `Ran check against ${folder} — everything is already up to date.`;
    }
  } else if (condition === 'error') {
    channelId = 'smb_sync_alerts';
    title = `Backup Issue: ${label}`;
    if (outcome && outcome.failedCount > 0) {
      const uploadedPart =
        outcome.uploadedCount > 0 ? `${outcome.uploadedCount} uploaded, ` : '';
      const errDetail = outcome.errorMessage || input.detailMessage;
      body = `${uploadedPart}${outcome.failedCount} failed${errDetail ? ` — ${errDetail}` : ' — open Sync Logs for details.'}`;
    } else {
      body = input.detailMessage || outcome?.errorMessage || 'Sync failed — check SMB/Tailscale settings or Sync Logs.';
    }
  } else {
    channelId = 'smb_sync_alerts';
    if (input.skipReason === 'wifi_required') {
      title = `Backup Paused (Wi-Fi Off): ${label}`;
      body = 'Scheduled run skipped because Wi-Fi Only is required and Wi-Fi is currently disconnected.';
    } else if (input.skipReason === 'charging_required') {
      title = `Backup Paused (Not Charging): ${label}`;
      body = 'Scheduled run skipped because Charging Only is required and device is on battery.';
    } else if (input.skipReason === 'cancelled' || input.resultStatus === 'cancelled') {
      title = `Backup Cancelled: ${label}`;
      body = input.detailMessage || `Sync to ${folder} was cancelled before completion.`;
    } else {
      title = `Backup Paused: ${label}`;
      body = input.detailMessage || `Run for ${folder} did not complete.`;
    }
  }

  return {
    title,
    body,
    channelId,
    condition,
    notificationId: stableNotificationId(`${label}:${condition}`),
    tag: `job_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
  };
}
