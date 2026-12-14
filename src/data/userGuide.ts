export type GuideTabTarget =
  | 'dashboard'
  | 'media'
  | 'jobs'
  | 'files'
  | 'drives'
  | 'settings'
  | 'logs';

export interface GuideStep {
  title: string;
  detail: string;
}

export interface GuideSection {
  id: string;
  chapter: string;
  title: string;
  summary: string;
  audience: string;
  relatedTab?: GuideTabTarget;
  relatedTabLabel?: string;
  steps: GuideStep[];
  tips?: string[];
  caution?: string;
}

export const USER_GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'quick-start',
    chapter: '01',
    title: 'Getting Started & Android Permissions',
    summary:
      'Install the native Android APK, grant media and storage permissions, and prepare your phone for automatic SMB network transfers.',
    audience: 'First-time setup',
    relatedTab: 'dashboard',
    relatedTabLabel: 'Open Dashboard',
    steps: [
      {
        title: 'Install or open the Android APK',
        detail:
          'Tap Get APK in the top bar (or open your existing installed app) to install SMB SyncPro on Android. Native APK mode unlocks direct TCP port 445 SMB2/SMB3 sockets, MediaStore photo discovery, and Hardware Keystore support.',
      },
      {
        title: 'Grant Photos & Videos access',
        detail:
          'Open Photos & Videos (or Sync Jobs) and tap Grant Photos Permission when prompted. Without Android media access, scheduled jobs cannot read newly captured camera photos or videos automatically.',
      },
      {
        title: 'Enable All Files Access (for move & cleanup)',
        detail:
          'Android 11+ restricts deleting original files outside app folders. If you use "Delete original files from phone after verified move" or "Remove synced files from phone", tap Grant All Files Access when prompted.',
      },
    ],
    tips: [
      'Disable battery optimization for SMB SyncPro in Android Settings so scheduled overnight sync jobs are not paused by OEM power savers.',
    ],
  },
  {
    id: 'smb-drives',
    chapter: '02',
    title: 'Connecting Windows, macOS & NAS SMB Drives',
    summary:
      'Add your PC shared folder or NAS (Synology, QNAP, TrueNAS, Samba) using its LAN or Tailscale IP address.',
    audience: 'Network storage setup',
    relatedTab: 'drives',
    relatedTabLabel: 'Open SMB Drives',
    steps: [
      {
        title: 'Share a folder on your PC or NAS',
        detail:
          'On Windows, right-click your destination folder -> Properties -> Sharing -> Advanced Sharing -> Share this folder, and grant Read/Write permissions to your user account. Confirm SMB2/SMB3 is enabled.',
      },
      {
        title: 'Discover or add the drive in SMB SyncPro',
        detail:
          'Go to SMB Drives and click Add SMB Drive (or Scan Local Network). Enter your host IP (e.g. 192.168.1.150 or a Tailscale IP), Share Name (e.g. FamilyShare), default Subfolder (e.g. /Phone_Backups), and username/password.',
      },
      {
        title: 'Run Test Connection',
        detail:
          'Click Test Connection to verify TCP port 445 reachability, SMB authentication, and free disk space on your target share before running your first job.',
      },
    ],
    tips: [
      'If your PC uses a Microsoft Account or local account under a Windows workgroup/domain, enter DOMAIN\\username or leave Domain empty for local accounts.',
      'Use a static LAN IP or DHCP reservation on your router so your PC address never changes between scheduled backups.',
      'For remote SMB drives reached over Tailscale (100.x.y.z or *.ts.net), enable Tailscale VPN Automation in Settings or per Sync Job.',
    ],
  },
  {
    id: 'photos-files',
    chapter: '03',
    title: 'Photos, Videos & Local File Catalog',
    summary:
      'Understand how SMB SyncPro scans device media, indexes non-photo documents, and tracks synced vs phone-only files.',
    audience: 'Daily usage',
    relatedTab: 'media',
    relatedTabLabel: 'Open Photos & Videos',
    steps: [
      {
        title: 'Automatic camera & media scanning',
        detail:
          'When you open Photos & Videos or run a scheduled Photos job on Android, the app refreshes your live MediaStore catalog (DCIM/Camera, Pictures, Movies, Screenshots) so newly clicked shots are detected immediately.',
      },
      {
        title: 'Adding documents and folders manually',
        detail:
          'In the Files tab, click Add / Import Local Files to pick PDFs, spreadsheets, ZIP archives, or custom directories for manual or scheduled sync.',
      },
      {
        title: 'Subfolder isolation across jobs',
        detail:
          'Sync comparison is scoped to each job target subfolder. Photos synced to /PhoneSync remain marked new for a job targeting /PhoneBackup until uploaded there.',
      },
    ],
  },
  {
    id: 'sync-modes',
    chapter: '04',
    title: 'Sync Modes & Conflict Resolution',
    summary:
      'Choose how additions, updates, and deletions behave between your phone and your SMB drive.',
    audience: 'Backup strategy',
    relatedTab: 'settings',
    relatedTabLabel: 'Open Sync Settings',
    steps: [
      {
        title: 'Incremental (Safest)',
        detail:
          'Uploads only new or modified phone files to SMB. Never removes files already stored on your network drive, even if you delete them from your phone later.',
      },
      {
        title: 'Mirror (Exact Copy)',
        detail:
          'Keeps the remote SMB subfolder identical to your phone selection. If you delete a file on your phone, Mirror deletes (or moves to .smb_trash/) the remote copy on SMB.',
      },
      {
        title: 'Full Backup (Snapshot)',
        detail:
          'Writes a timestamped snapshot directory on the SMB share with your files plus an optional Phone System Snapshot (Contacts, SMS, Call Logs, safe System Settings, and Installed Apps inventory). Non-rooted Android blocks access to third-party apps’ private /data/data sandboxes.',
      },
      {
        title: 'Conflict Resolution Policies',
        detail:
          'When both phone and SMB copies differ, choose Keep Newer (timestamp), Keep Local (phone overwrites SMB), Keep Remote (SMB wins), Keep Both (adds timestamp suffix), or Ask User (opens visual SHA-256 comparison dialog).',
      },
    ],
    caution:
      'Mirror mode removes remote files when phone originals disappear. For freeing phone space while keeping archives on SMB, always use Incremental mode or the dedicated cleanup tool.',
  },
  {
    id: 'sync-jobs',
    chapter: '05',
    title: 'Automated Sync Jobs & Move-After-Verify',
    summary:
      'Schedule independent Interval, Daily, or Weekly jobs with Wi-Fi, charging, and automatic post-move cleanup options.',
    audience: 'Automation',
    relatedTab: 'jobs',
    relatedTabLabel: 'Open Sync Jobs',
    steps: [
      {
        title: 'Create an independent Sync Job',
        detail:
          'Open Sync Jobs -> New Sync Job. Pick a Target SMB Drive, Subfolder, Data Category (Photos & Videos, Documents, App Backups, or Custom All), Sync Mode, and schedule (Interval, Daily at HH:MM, Weekly, or Manual).',
      },
      {
        title: 'Set network, Tailscale VPN & power guards',
        detail:
          'Enable Run on Wi-Fi Only and Run Only When Device is Charging as needed. If your SMB share is over Tailscale, configure Tailscale VPN Automation (Connect before sync / Disconnect after completion) in Settings or inside each Sync Job.',
      },
      {
        title: 'Optional: Delete original files after verified move',
        detail:
          'Enable "Delete original files from phone after verified move" on Incremental or Full Backup jobs to automatically remove each source phone file only after SMB readback confirms its SHA-256 checksum matches byte-for-byte.',
      },
      {
        title: 'Test immediately with Run Job Now',
        detail:
          'Use Run Job Now on any job card to execute an immediate transfer and verify the completion banner and Sync Logs receipts.',
      },
    ],
  },
  {
    id: 'remove-synced',
    chapter: '06',
    title: 'Remove Synced Files from Phone (Cleanup Tool)',
    summary:
      'Reclaim phone storage anytime by removing already-synced originals whose SMB copy is verified by byte size and SHA-256 checksum.',
    audience: 'Storage cleanup',
    relatedTab: 'files',
    relatedTabLabel: 'Open Files Explorer',
    steps: [
      {
        title: 'Open "Remove synced files from phone"',
        detail:
          'Launch the tool from Sync Jobs, Photos & Videos, Files, or Dashboard. The modal immediately audits your local catalog against verified remote SMB copies.',
      },
      {
        title: 'Verify pending checksums if needed',
        detail:
          'Only files whose byte size and 64-character SHA-256 digest match their SMB copy can be selected. Phone-only files or mismatches stay protected. Tap Verify Checksums to compute missing SHA-256 digests on demand.',
      },
      {
        title: 'Filter by type, date range, or extension',
        detail:
          'Toggle Photos, Videos, Documents, Backups, or Other independently, narrow by From Date / To Date, or filter by extensions (such as .jpg, .mp4, .pdf) before confirming permanent phone removal.',
      },
    ],
    caution:
      'Removing files from your phone is permanent on the device, while your verified copies remain safely archived on your SMB drive.',
  },
  {
    id: 'security-vault',
    chapter: '07',
    title: 'Credential Vault, Android Keystore & Config Backups',
    summary:
      'Protect saved SMB passwords with AES-GCM encryption, unlock unattended overnight sync via Hardware Keystore, and export encrypted backups.',
    audience: 'Security & privacy',
    relatedTab: 'settings',
    relatedTabLabel: 'Open Security Settings',
    steps: [
      {
        title: 'Set up the 6–10 digit Credential Vault PIN',
        detail:
          'In Settings -> Credential Vault Security, create a 6–10 digit PIN. All SMB share passwords are encrypted at rest with PBKDF2 + AES-256-GCM before being saved.',
      },
      {
        title: 'Enable Android Hardware Keystore for overnight jobs',
        detail:
          'If your Vault locks while you sleep, scheduled jobs targeting password-protected drives will pause unless Hardware Keystore unattended sync is enabled. Toggle Hardware Keystore Seal in Settings so scheduled background jobs can authenticate securely without keeping the UI unlocked.',
      },
      {
        title: 'Export encrypted configuration snapshots',
        detail:
          'Use Encrypted Configuration Export & Import in Settings to back up or migrate your SMB drive entries and sync job schedules across phones.',
      },
    ],
  },
  {
    id: 'updates-troubleshooting',
    chapter: '08',
    title: 'App Updates, Sync Logs & Troubleshooting',
    summary:
      'Keep your APK current without losing settings, audit every SHA-256 receipt in Sync Logs, and resolve common transfer issues.',
    audience: 'Maintenance',
    relatedTab: 'logs',
    relatedTabLabel: 'Open Sync Logs',
    steps: [
      {
        title: 'Update directly from AI Studio or GitHub Releases',
        detail:
          'In Settings -> App Updates, check for new releases from your configured AI Studio URL or GitHub repository. APKs use the same signing key so settings, drives, and jobs persist across upgrades.',
      },
      {
        title: 'Inspect SHA-256 audit receipts in Sync Logs',
        detail:
          'Open Sync Logs to filter records by Transferred, Skipped, Deleted Remote, or Deleted Local, search by filename or SHA-256 prefix, and export CSV/JSON reports.',
      },
      {
        title: 'Fix "0 files queued" or paused jobs',
        detail:
          'If a job reports 0 files to upload, confirm Photos & Videos permissions are granted, check that the selected category matches your files, verify the target subfolder does not already contain matching hashes, and ensure Wi-Fi/Charging toggles or Vault lock status allow execution.',
      },
    ],
  },
  {
    id: 'restore-from-smb',
    chapter: '09',
    title: 'Restore from SMB & New Phone Migration',
    summary:
      'Pull backed-up files, media, and Phone System Snapshots back down from any SMB share onto this device or a brand-new phone.',
    audience: 'Recovery & migration',
    relatedTab: 'dashboard',
    relatedTabLabel: 'Open Dashboard',
    steps: [
      {
        title: 'Launch Restore from SMB',
        detail:
          'Tap Restore from SMB on the Dashboard, Files Explorer, or Settings, pick a configured SMB drive, and scan the share for timestamped Snapshot folders or standard Backup Root directories.',
      },
      {
        title: 'Choose destination & conflict rules for files',
        detail:
          'Restore files into your Download/SMBSyncPro_Restored/ folder (safe on all Android versions) or original folders like /DCIM and /Documents (requires All Files Access on Android 11+). Choose Skip, Overwrite, or Rename to handle existing files.',
      },
      {
        title: 'Restore Phone System Snapshot (Contacts, Call Logs, Settings, SMS)',
        detail:
          'When Phone_System_Snapshot.json is detected in a container, restore Contacts, Call Logs, and safe System Settings natively into your phone. SMS text history is exported into a readable archive file inside Downloads because Android permits SMS database writes only from the active Default SMS app.',
      },
    ],
    caution:
      'On unrooted Android devices, third-party apps keep their private logins and databases inside OS-isolated /data/data directories. Reinstall those apps from Play Store or exported .apk installers using the snapshot inventory list.',
  },
];

export function buildUserGuideMarkdown(appVersion: string): string {
  const lines: string[] = [
    `# SMB SyncPro v${appVersion} — User Guide`,
    '',
    'Zero-loss CIFS/SMB 3.1.1 phone-to-network-drive synchronization with SHA-256 verification, automated schedules, hardware Keystore protection, and verified phone cleanup.',
    '',
    '## Table of Contents',
    ...USER_GUIDE_SECTIONS.map(
      (s) => `- ${s.chapter}. [${s.title}](#${s.id}) — ${s.summary}`
    ),
    '',
  ];

  for (const section of USER_GUIDE_SECTIONS) {
    lines.push(`## ${section.chapter}. ${section.title}`);
    lines.push('');
    lines.push(section.summary);
    lines.push('');
    section.steps.forEach((step, idx) => {
      lines.push(`${idx + 1}. **${step.title}** — ${step.detail}`);
    });
    if (section.tips && section.tips.length > 0) {
      lines.push('');
      lines.push('**Tips:**');
      section.tips.forEach((tip) => lines.push(`- ${tip}`));
    }
    if (section.caution) {
      lines.push('');
      lines.push(`> **Caution:** ${section.caution}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
