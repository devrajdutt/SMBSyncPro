import { GuideTabTarget } from './userGuide';

export type ReleaseNoteCategory = 'Added' | 'Improved' | 'Fixed' | 'Security';

export interface ReleaseNoteChange {
  category: ReleaseNoteCategory;
  title: string;
  detail: string;
}

export interface ReleaseNoteEntry {
  id: string;
  version: string;
  buildNumber?: number;
  headline: string;
  summary: string;
  highlights: string[];
  changes: ReleaseNoteChange[];
  relatedTab?: GuideTabTarget;
  relatedTabLabel?: string;
}

export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    id: 'v2.5.19',
    version: '2.5.19',
    buildNumber: 224,
    headline: 'True Native Android Background Scheduler & Headless Sync Service',
    summary:
      'Scheduled sync jobs now wake Android and execute completely headlessly using AlarmManager, JobScheduler, and an Android Foreground Service—even when the app is closed, swiped away, or after device reboot.',
    highlights: [
      'Native Android AlarmManager + JobScheduler + BOOT_COMPLETED receiver schedules and runs overdue jobs without opening the UI',
      'Headless BackgroundSyncService streams SMB transfers with SHA-256 verification, Tailscale auto-connect/disconnect, and Android Keystore vault decryption',
      'One-tap Unrestricted Battery & Exact Alarm controls plus automatic UI reconciliation of logs, sessions, and job outcomes',
    ],
    relatedTab: 'jobs',
    relatedTabLabel: 'Open Sync Jobs & Schedule',
    changes: [
      {
        category: 'Added',
        title: 'Headless Native BackgroundSyncService & AlarmManager Scheduler',
        detail:
          'Added BroadcastReceiver, JobScheduler fallback, BOOT_COMPLETED re-arming, and a Foreground Service that scans device media/files and uploads directly via SMBJ while the app is closed.',
      },
      {
        category: 'Added',
        title: 'Battery Optimization & Exact Alarm Quick Controls',
        detail:
          'Added real native AlarmManager/battery exemption telemetry and one-tap OS settings prompts inside Sync Jobs and Settings.',
      },
      {
        category: 'Fixed',
        title: 'Unattended Vault Decryption & State Reconciliation',
        detail:
          'Preserved Android Hardware Keystore background unlock flags in on-device snapshots and merged headless job results seamlessly back into the UI on launch.',
      },
    ],
  },
  {
    id: 'v2.5.18',
    version: '2.5.18',
    buildNumber: 223,
    headline: 'Material Design 3 Layout Preview & Instant Classic Rollback',
    summary:
      'Added a full Material Design 3 visual & navigation pass (Dark, Light, and Android 12+ Material You dynamic wallpaper colors) while keeping all functional controls and an instant one-tap Classic Console rollback.',
    highlights: [
      'Responsive M3 Top App Bar, collapsible Left Navigation Rail (tablets/desktop), and Mobile Bottom Navigation Bar + Modal Sheet',
      'M3 tonal surface containers, pill CTAs, M3 switches, and Material 3 Light & Dark themes',
      'Android 12+ Material You wallpaper accent support plus instant Classic UI rollback in Settings or the top menu',
    ],
    relatedTab: 'settings',
    relatedTabLabel: 'Open Appearance Settings',
    changes: [
      {
        category: 'Added',
        title: 'Material Design 3 Shell & Adaptive Navigation',
        detail:
          'Introduced thumb-reachable Bottom Navigation + Floating Action Button on phones and a collapsible Navigation Rail on larger screens, keeping Tailscale, Vault, Scheduler, and Drive status accessible.',
      },
      {
        category: 'Added',
        title: 'Dark / Light M3 Themes & Android 12+ Dynamic Colors',
        detail:
          'Reads Android system wallpaper accents on Android 12+ devices and lets you switch anytime between Material 3 Dark, Material 3 Light, and the original Classic Console.',
      },
    ],
  },
  {
    id: 'v2.5.17',
    version: '2.5.17',
    buildNumber: 222,
    headline: 'Restore from SMB Wizard & Phone System Snapshot Backup',
    summary:
      'Added full end-to-end Restore from SMB for files and media alongside real Phone System Snapshot backup and restore (Contacts, SMS, Call Logs, System Settings, and Installed Apps Inventory).',
    highlights: [
      'Streaming chunked SMB-to-phone file restore supporting large videos & archives with SHA-256 verification and MediaStore indexing',
      'Choose Restore to /Download/SMBSyncPro_Restored or original device paths (/DCIM, /Documents) with Skip, Overwrite, or Rename policies',
      'Real Full Phone Snapshot exports Contacts (.vcf + JSON), SMS, Call Logs, safe System Settings, Installed Apps list, and optional user APKs',
    ],
    relatedTab: 'settings',
    relatedTabLabel: 'Configure Phone Snapshot & Restore',
    changes: [
      {
        category: 'Added',
        title: 'Interactive Restore from SMB Wizard',
        detail:
          'Browse Backup Roots and timestamped Snapshot folders on any SMB drive, preview sizes, restore selected or all files in streaming 64 KB chunks, and register restored photos/videos directly in Android Gallery.',
      },
      {
        category: 'Added',
        title: 'Phone System Snapshot Backup & Restore',
        detail:
          'Full Phone Backup jobs now write Phone_System_Snapshot.json and Contacts.vcf covering Contacts, SMS messages, Call Logs, System Settings, and Installed Apps (with granular toggles and native permission controls in Settings).',
      },
      {
        category: 'Improved',
        title: 'Accurate Non-Root Android Capability Messaging',
        detail:
          'Clearly states Android platform boundaries: third-party private app /data/data directories require root and cannot be read, while SMS direct database writes are restricted by Android to the active Default SMS app.',
      },
    ],
  },
  {
    id: 'v2.5.16',
    version: '2.5.16',
    buildNumber: 221,
    headline: 'Built-In Release Notes & Changelog Viewer',
    summary:
      'Added a searchable, offline-ready Release Notes viewer inside the app—matching the User Guide with version history navigation, categorized change breakdowns, and Markdown export.',
    highlights: [
      'Browse version-by-version changes from v2.4.0 through the latest release offline inside the APK',
      'Search releases by keyword (Tailscale, Keystore, notifications, SHA-256, cleanup)',
      'Download complete release notes as a portable Markdown (.md) file',
    ],
    relatedTab: 'settings',
    relatedTabLabel: 'Open Settings & Documentation',
    changes: [
      {
        category: 'Added',
        title: 'Interactive Release Notes Modal',
        detail:
          'Accessible directly from Settings, the User Guide header, desktop/tablet top bar, and app footer—complete with mobile strip navigation and desktop sidebar.',
      },
      {
        category: 'Added',
        title: 'Offline Markdown Changelog Export',
        detail:
          'Export the full SMB SyncPro version history to a clean .md document for reference or sharing alongside APK builds.',
      },
    ],
  },
  {
    id: 'v2.5.15',
    version: '2.5.15',
    buildNumber: 220,
    headline: 'Android Job Notifications with Per-Condition Controls',
    summary:
      'Every backup job run now posts a native Android notification summarizing what happened—including zero-change check runs—with individual toggles in Settings to mute specific conditions.',
    highlights: [
      'Fires native Android notifications every time a job runs, even when 0 new files needed syncing',
      'Granular checkboxes to disable alerts per condition (uploads, zero-change runs, errors, paused runs, or manual syncs)',
      'Tap any notification to jump directly into SMB SyncPro without launching duplicate windows',
    ],
    relatedTab: 'settings',
    relatedTabLabel: 'Configure Notifications',
    changes: [
      {
        category: 'Added',
        title: 'Native Notification Channels & Android 13+ Permission Prompt',
        detail:
          'Registers dedicated Backup Job Reports and Backup Errors & Alerts notification channels with a transparent monochrome status-bar sync icon and one-tap permission helper.',
      },
      {
        category: 'Added',
        title: 'Granular Notification Condition Toggles & Test Button',
        detail:
          'Disable notifications independently for uploaded runs, zero-new-file runs, error alerts, Wi-Fi/charging paused deferrals, or manual quick syncs—plus a Send Test Notification button.',
      },
      {
        category: 'Improved',
        title: 'Smart Deferral Throttling',
        detail:
          'Throttles repeated Wi-Fi/charging skip reminders for the same deferred job to avoid buzzing every minute while still alerting on the first pause and every actual run.',
      },
    ],
  },
  {
    id: 'v2.5.13',
    version: '2.5.13',
    buildNumber: 218,
    headline: 'One-Tap Tailscale VPN Toggle in Top Header Bar',
    summary:
      'Added a live Tailscale VPN connect/disconnect toggle right in the top navigation bar alongside Guide, Donate, and Bug Report controls.',
    highlights: [
      'See active Tailscale tunnel state & 100.x IP at a glance on mobile and desktop',
      'Toggle Tailscale on or off in one tap without leaving the current screen',
      'Automatic disconnect guard prevents breaking an active SMB upload mid-transfer',
    ],
    relatedTab: 'dashboard',
    relatedTabLabel: 'Open Dashboard',
    changes: [
      {
        category: 'Added',
        title: 'Header Tailscale VPN Quick Toggle',
        detail:
          'Connects or disconnects com.tailscale.ipn directly from the top bar and displays a brief dismissible confirmation banner underneath.',
      },
      {
        category: 'Improved',
        title: 'Live Tunnel Status Sync on App Focus',
        detail:
          'Automatically refreshes Tailscale status when returning to the app or toggling Tailscale from Android Quick Settings.',
      },
    ],
  },
  {
    id: 'v2.5.12',
    version: '2.5.12',
    buildNumber: 217,
    headline: 'Accurate Job Sizing, Index Diagnostics & Run Reports',
    summary:
      'Fixed inflated multi-GB job size estimates caused by cross-source scan duplicates and cache folders, and overhauled logging with persistent IndexedDB history and per-folder diagnostics.',
    highlights: [
      'Canonical deduplication eliminates double-counted files across MediaStore and folder scans',
      'Excludes WhatsApp/Telegram caches and /Download clutter from auto-sync by default (configurable in Settings)',
      'Expandable per-folder Run Reports, Index & Size Diagnostics, and 3,000-entry IndexedDB log retention',
    ],
    relatedTab: 'logs',
    relatedTabLabel: 'Open Reports & Diagnostics',
    changes: [
      {
        category: 'Fixed',
        title: 'Phantom 4–5 GB Sync Jobs Eliminated',
        detail:
          'Deduplicated overlapping MediaStore content URIs and filesystem paths, filtered trashed/pending Android files, and separated pending bytes from already-backed-up totals.',
      },
      {
        category: 'Added',
        title: 'Phone Indexing Scope Toggles',
        detail:
          'Added opt-in controls in Settings for messaging folders (WhatsApp/Telegram/Signal), /Download media in Photos sync, and /Download archives in Full Sync.',
      },
      {
        category: 'Improved',
        title: 'Run Reports & Index Diagnostics',
        detail:
          'Moved logs and up to 100 session reports to IndexedDB, condensed unchanged skip logs so errors stay visible, and added a breakdown of largest pending files.',
      },
    ],
  },
  {
    id: 'v2.5.11',
    version: '2.5.11',
    buildNumber: 216,
    headline: 'Non-Blocking Async Native Bridge & Zero-Freeze Navigation',
    summary:
      'Moved heavy MediaStore scans, SHA-256 hashing, and SMB operations off the Android UI main thread so navigating large libraries stays responsive.',
    highlights: [
      'Eliminated app freezes when opening Photos & Videos or scanning thousands of files',
      'Preserved verified SHA-256 receipts locally so already-synced files are skipped cleanly',
    ],
    relatedTab: 'media',
    relatedTabLabel: 'Open Photos & Videos',
    changes: [
      {
        category: 'Fixed',
        title: 'Asynchronous WebView Bridge (invokeAsync)',
        detail:
          'Replaced blocking synchronous WebView calls with background Java thread executors and deferred heavy startup checks so tab switching stays smooth.',
      },
      {
        category: 'Improved',
        title: 'Reliable Skip Detection for Already-Backed-Up Files',
        detail:
          'Reconciled native local scan records with persisted SHA-256 receipts and exact SMB byte sizes so previously backed-up files do not re-upload unnecessarily.',
      },
    ],
  },
  {
    id: 'v2.5.9',
    version: '2.5.9',
    buildNumber: 214,
    headline: 'Seamless In-Place APK Updates & Tailscale Sync Automation',
    summary:
      'Switched builds to a persistent release signing keystore with automatic version-code bumping, plus hands-free Tailscale VPN automation for overnight backups.',
    highlights: [
      'Install newer APK versions directly over your existing app without losing settings or history',
      'Optional auto-connect Tailscale before SMB sync and auto-disconnect once finished',
    ],
    relatedTab: 'jobs',
    relatedTabLabel: 'Open Sync Jobs',
    changes: [
      {
        category: 'Improved',
        title: 'Persistent Release Keystore & Auto-Incrementing VersionCode',
        detail:
          'Ensured every APK release is signed with the same persistent certificate and monotonic versionCode so Android allows clean in-place upgrades.',
      },
      {
        category: 'Added',
        title: 'Pre-Sync Tailscale Connect & Post-Sync Disconnect',
        detail:
          'Wakes Tailscale automatically before scheduled overnight jobs, verifies target SMB TCP reachability, and disconnects afterward only if the app started the tunnel.',
      },
    ],
  },
  {
    id: 'v2.5.4',
    version: '2.5.4',
    buildNumber: 209,
    headline: 'User Guide, Verified Phone Cleanup & Bug Reporting',
    summary:
      'Introduced the searchable 8-chapter User Guide, the "Remove synced files from phone" cleanup modal with granular filters, and one-tap Bug Report packaging.',
    highlights: [
      'Filter verified synced phone cleanup candidates by media type, date range, and extensions',
      'Interactive User Guide with chapter search, tab deep-links, and Markdown export',
    ],
    relatedTab: 'files',
    relatedTabLabel: 'Open Files Explorer',
    changes: [
      {
        category: 'Added',
        title: 'Verified Phone Cleanup Tool',
        detail:
          'Safely frees device storage by permitting deletion only after confirming an exact byte-size and 64-character SHA-256 match on the SMB destination.',
      },
      {
        category: 'Added',
        title: 'Interactive User Guide & Bug Report Dialog',
        detail:
          'Added in-app documentation covering Windows/NAS SMB sharing, permissions, Keystore, and troubleshooting alongside one-click diagnostic log reporting.',
      },
    ],
  },
  {
    id: 'v2.5.0',
    version: '2.5.0',
    buildNumber: 205,
    headline: 'Credential Vault & Android Hardware Keystore Sealing',
    summary:
      'Added AES-256-GCM encryption for saved SMB logins and Android Hardware Keystore sealing so unattended overnight jobs can unlock drives securely while the UI remains locked.',
    highlights: [
      '6–10 digit PIN protects stored SMB share credentials via PBKDF2-SHA256 + AES-256-GCM',
      'Android Keystore sealing unlocks scheduled overnight jobs securely in background',
      'Encrypted configuration backup export & import across devices',
    ],
    relatedTab: 'settings',
    relatedTabLabel: 'Open Security Settings',
    changes: [
      {
        category: 'Security',
        title: 'AES-256-GCM Vault & Hardware Keystore Helper',
        detail:
          'Strips plaintext passwords from storage and seals the master key in hardware-backed Android Keystore when opted in for background schedules.',
      },
      {
        category: 'Added',
        title: 'Encrypted Config Snapshot Export & Restore',
        detail:
          'Export and import SMB drive definitions, schedules, and settings protected by a password-encrypted JSON bundle.',
      },
    ],
  },
  {
    id: 'v2.4.0',
    version: '2.4.0',
    buildNumber: 200,
    headline: 'Native SMB 3.1.1 Engine, Media Vault & Scheduled Backups',
    summary:
      'Initial full-featured release delivering direct Android-to-PC/NAS backups over SMB 2.1/3.0/3.1.1 with SHA-256 verification and automated scheduling.',
    highlights: [
      'Native smbj TCP port 445 SMB2/SMB3 sockets with chunked streaming',
      'Photos & Videos Vault comparing Phone vs SMB backup coverage',
      'Incremental, Mirror, Full Snapshot, and Selective sync modes with conflict resolution',
    ],
    relatedTab: 'drives',
    relatedTabLabel: 'Open SMB Drives',
    changes: [
      {
        category: 'Added',
        title: 'Core SMB 3.1.1 Transfer & Checksum Pipeline',
        detail:
          'Built real Android MediaStore scanning, SMB upload/download/listing, post-transfer SHA-256 integrity checks, and resilient auto-retry handling.',
      },
      {
        category: 'Added',
        title: 'Scheduled Sync Jobs & Subfolder Isolation',
        detail:
          'Added Interval, Daily, Weekly, and Manual job profiles targeting isolated NAS subfolders with Wi-Fi and charging guards.',
      },
    ],
  },
];

export function buildReleaseNotesMarkdown(currentAppVersion: string): string {
  const lines: string[] = [
    `# SMB SyncPro v${currentAppVersion} — Release Notes`,
    '',
    'Complete changelog covering feature releases, fixes, and security improvements for SMB SyncPro.',
    '',
    '## Releases',
    ...RELEASE_NOTES.map(
      (r) =>
        `- **v${r.version}**${r.buildNumber ? ` (Build ${r.buildNumber})` : ''} — ${r.headline}`
    ),
    '',
  ];

  for (const note of RELEASE_NOTES) {
    lines.push(
      `## v${note.version}${note.buildNumber ? ` (Build ${note.buildNumber})` : ''} — ${note.headline}`
    );
    lines.push('');
    lines.push(note.summary);
    lines.push('');
    if (note.highlights.length > 0) {
      lines.push('**Highlights:**');
      note.highlights.forEach((h) => lines.push(`- ${h}`));
      lines.push('');
    }
    if (note.changes.length > 0) {
      lines.push('**Detailed Changes:**');
      note.changes.forEach((c) =>
        lines.push(`- **[${c.category}] ${c.title}** — ${c.detail}`)
      );
      lines.push('');
    }
  }

  return lines.join('\n');
}
