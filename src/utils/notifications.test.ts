import test from 'node:test';
import assert from 'node:assert/strict';
import { SyncOutcomeSummary, SyncSettings } from '../types/sync';
import {
  buildSyncNotificationPayload,
  classifySyncNotificationCondition,
  shouldSendSyncNotification,
} from './notifications';

const baseSettings: SyncSettings = {
  mode: 'incremental',
  category: 'all',
  conflictPolicy: 'keep_newer',
  checksumAlgorithm: 'SHA-256',
  autoRetryOnDisconnect: true,
  maxRetries: 3,
  retryDelaySeconds: 2,
  syncOnWifiOnly: true,
  wifiSsid: 'HomeMesh_5GHz',
  syncOnChargingOnly: false,
  backgroundSyncEnabled: true,
  backgroundIntervalMinutes: 30,
  bandwidthLimitKbps: 0,
  deleteToTrashFirst: true,
  notifyOnComplete: true,
  simulateIntermittentNetwork: false,
};

const baseOutcome: SyncOutcomeSummary = {
  status: 'completed',
  totalPlanned: 10,
  uploadedCount: 0,
  uploadedBytes: 0,
  skippedCount: 10,
  skippedBytes: 50 * 1024 * 1024,
  deletedCount: 0,
  failedCount: 0,
  conflictKeptRemoteCount: 0,
  targetUnc: '\\\\100.64.0.10\\Backup',
  targetSubfolder: '/Camera',
};

test('classifySyncNotificationCondition covers uploaded, no_changes, error, and skipped_or_paused', () => {
  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'completed',
      outcome: { ...baseOutcome, uploadedCount: 4, uploadedBytes: 12 * 1024 * 1024 },
    }),
    'uploaded'
  );

  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'completed',
      outcome: baseOutcome,
    }),
    'no_changes'
  );

  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'warning',
      outcome: { ...baseOutcome, totalPlanned: 0, skippedCount: 0, skippedBytes: 0 },
    }),
    'no_changes'
  );

  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'failed',
      outcome: { ...baseOutcome, failedCount: 2 },
    }),
    'error'
  );

  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'warning',
      skipReason: 'wifi_required',
    }),
    'skipped_or_paused'
  );

  assert.equal(
    classifySyncNotificationCondition({
      jobName: 'Camera',
      isScheduledJob: true,
      resultStatus: 'cancelled',
      skipReason: 'cancelled',
    }),
    'skipped_or_paused'
  );
});

test('shouldSendSyncNotification enables all runs by default and respects per-condition disable toggles', () => {
  assert.equal(
    shouldSendSyncNotification(baseSettings, { condition: 'uploaded', isScheduledJob: true }),
    true
  );
  assert.equal(
    shouldSendSyncNotification(baseSettings, { condition: 'no_changes', isScheduledJob: true }),
    true
  );
  assert.equal(
    shouldSendSyncNotification(baseSettings, { condition: 'error', isScheduledJob: true }),
    true
  );
  assert.equal(
    shouldSendSyncNotification(baseSettings, {
      condition: 'skipped_or_paused',
      isScheduledJob: true,
    }),
    true
  );
  assert.equal(
    shouldSendSyncNotification(baseSettings, { condition: 'no_changes', isScheduledJob: false }),
    true
  );

  // Disable individual conditions selectively
  const quietNoChanges = { ...baseSettings, notifyWhenNoChanges: false };
  assert.equal(
    shouldSendSyncNotification(quietNoChanges, { condition: 'no_changes', isScheduledJob: true }),
    false
  );
  assert.equal(
    shouldSendSyncNotification(quietNoChanges, { condition: 'uploaded', isScheduledJob: true }),
    true
  );

  const quietManual = { ...baseSettings, notifyForManualSyncs: false };
  assert.equal(
    shouldSendSyncNotification(quietManual, { condition: 'uploaded', isScheduledJob: false }),
    false
  );
  assert.equal(
    shouldSendSyncNotification(quietManual, { condition: 'uploaded', isScheduledJob: true }),
    true
  );

  const quietPaused = { ...baseSettings, notifyOnSkippedOrPaused: false };
  assert.equal(
    shouldSendSyncNotification(quietPaused, { condition: 'skipped_or_paused', isScheduledJob: true }),
    false
  );
  assert.equal(
    shouldSendSyncNotification(quietPaused, { condition: 'error', isScheduledJob: true }),
    true
  );

  const masterOff = { ...baseSettings, notifyOnComplete: false };
  assert.equal(
    shouldSendSyncNotification(masterOff, { condition: 'error', isScheduledJob: true }),
    false
  );
});

test('buildSyncNotificationPayload generates descriptive titles, bodies, and channels per condition', () => {
  const uploadedPayload = buildSyncNotificationPayload({
    jobName: 'Nightly Camera',
    isScheduledJob: true,
    resultStatus: 'completed',
    targetSubfolder: '/Camera',
    outcome: { ...baseOutcome, uploadedCount: 5, uploadedBytes: 25 * 1024 * 1024, skippedCount: 12 },
  });
  assert.equal(uploadedPayload.channelId, 'smb_sync_reports');
  assert.match(uploadedPayload.title, /Backup Complete: Nightly Camera/);
  assert.match(uploadedPayload.body, /Synced 5 file\(s\)/);

  const zeroFilesPayload = buildSyncNotificationPayload({
    jobName: 'Nightly Camera',
    isScheduledJob: true,
    resultStatus: 'completed',
    targetSubfolder: '/Camera',
    outcome: baseOutcome,
  });
  assert.equal(zeroFilesPayload.channelId, 'smb_sync_reports');
  assert.match(zeroFilesPayload.title, /No New Files/);
  assert.match(zeroFilesPayload.body, /0 new files uploaded/);

  const errPayload = buildSyncNotificationPayload({
    jobName: 'Nightly Camera',
    isScheduledJob: true,
    resultStatus: 'failed',
    targetSubfolder: '/Camera',
    detailMessage: 'SMB Host unreachable over Tailscale.',
  });
  assert.equal(errPayload.channelId, 'smb_sync_alerts');
  assert.match(errPayload.title, /Backup Issue/);
  assert.match(errPayload.body, /Tailscale/);
});
