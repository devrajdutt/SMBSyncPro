# SMB SyncPro — User Guide

Zero-loss CIFS/SMB 3.1.1 phone-to-network-drive synchronization with SHA-256 verification, independent scheduled jobs, AES-GCM Credential Vault + Android Keystore protection, and checksum-verified phone cleanup.

> **In-App Access:** You can open the searchable interactive **User Guide** anytime from **Settings → User Guide & Documentation**, the **Help / Guide** button in the top bar (optional), or the **User Guide** link in the app footer.

---

## 01. Getting Started & Android Permissions

1. **Install or open the Android APK** — Tap **Get APK** in the top bar to download and sideload `SMB_SyncPro_v2.4.apk` on Android. Native APK mode enables direct TCP port 445 SMB2/SMB3 sockets, automatic MediaStore camera roll discovery, and Android Hardware Keystore.
2. **Grant Photos & Videos access** — Open **Photos & Videos** or **Sync Jobs** and tap **Grant Photos Permission** when prompted so scheduled jobs can read newly captured photos and videos automatically.
3. **Enable All Files Access (for move & cleanup)** — On Android 11+, deleting original files outside app-private storage requires All Files Access. Grant it when prompted if you enable automatic post-move deletion or use **Remove synced files from phone**.

---

## 02. Connecting Windows, macOS & NAS SMB Drives

1. **Share a folder on your PC or NAS** — On Windows, right-click the target folder → **Properties → Sharing → Advanced Sharing → Share this folder**, and grant Read/Write access to your account.
2. **Discover or add the drive in SMB SyncPro** — Open **SMB Drives → Add SMB Drive** (or **Scan Local Network**). Enter the Host IP (LAN or Tailscale `100.x.y.z` / `*.ts.net`), Share Name, Subfolder path, and credentials.
3. **Run Test Connection** — Click **Test Connection** to confirm TCP 445 reachability, SMB2/SMB3 login, and free disk capacity.

---

## 03. Photos, Videos & Local File Catalog

1. **Automatic camera & media scanning** — Opening **Photos & Videos** or running a scheduled Photos job refreshes your Android MediaStore catalog automatically.
2. **Adding documents and folders manually** — In **Files**, use **Add / Import Local Files** to stage PDFs, Office files, or archives.
3. **Subfolder isolation across jobs** — File comparison is scoped to each job's target subfolder (`/PhoneSync` vs `/PhoneBackup`), so multiple jobs targeting different subfolders operate independently.

---

## 04. Sync Modes & Conflict Resolution

- **Incremental (Safest):** Uploads new and modified phone files only; never deletes existing files from your SMB drive.
- **Mirror (Exact Copy):** Keeps the remote SMB subfolder identical to your phone selection (optionally moves deleted SMB files into `.smb_trash/` first).
- **Full Backup (Snapshot):** Creates a distinct timestamped snapshot folder on the SMB drive for full recovery.
- **Conflict Policies:** Choose **Keep Newer**, **Keep Local**, **Keep Remote**, **Keep Both** (timestamped rename), or **Ask User** (interactive SHA-256 diff prompt).

> **Caution:** Mirror mode deletes remote copies when phone originals disappear. For offloading phone storage safely, use **Incremental** mode or **Remove synced files from phone**.

---

## 05. Automated Sync Jobs & Move-After-Verify

1. Open **Sync Jobs → New Sync Job** and configure Target Drive, Subfolder, Category, Sync Mode, and schedule (**Interval**, **Daily**, **Weekly**, or **Manual**).
2. Configure **Run on Wi-Fi Only**, **Run Only When Device is Charging**, and optional **Tailscale VPN Automation** (*Auto-Connect before job* and *Auto-Disconnect after completion*, controllable globally in **Settings** or per job).
3. **Delete original files from phone after verified move** *(optional on Incremental/Full Backup jobs)*: deletes each phone original only after SMB destination readback confirms a matching SHA-256 checksum. Automatically disabled in Mirror mode.

---

## 06. Remove Synced Files from Phone (Cleanup Tool)

1. Open **Remove synced files from phone** from **Sync Jobs**, **Photos & Videos**, **Files**, or **Dashboard**.
2. Filter eligible verified files by:
   - **File Types:** Photos, Videos, Documents, Backups, Other
   - **Date Range:** From Date / To Date
   - **File Extensions:** e.g. `.jpg, .mp4, .pdf`
3. If any file lacks a local or SMB SHA-256 hash, click **Verify Checksums** first. Phone-only files and checksum/size mismatches stay strictly protected and cannot be deleted.

---

## 07. Credential Vault, Android Keystore & Config Backups

1. Create a **6–10 digit Vault PIN** in **Settings** to encrypt stored SMB passwords with AES-256-GCM.
2. Enable **Android Hardware Keystore** unattended background sync in **Settings** so scheduled overnight jobs can authenticate to SMB even while the UI Vault is PIN-locked.
3. Use **Encrypted Configuration Export & Import** in **Settings** to back up drives and job schedules between devices.

---

## 08. App Updates, Sync Logs & Troubleshooting

- **App Updates:** Check for new APK updates in **Settings → App Updates** via your **AI Studio Public URL** or **GitHub Releases** while preserving saved drives and jobs.
- **Sync Logs:** Filter audit history by **Transferred**, **Skipped**, **Deleted Remote**, or **Deleted Local**, search by filename or SHA-256 digest, and export CSV or JSON logs.
- **Troubleshooting locked jobs / 0 files queued:** Verify media permissions are granted, check Wi-Fi/Charging constraints, confirm Keystore unattended sync is enabled if using a Vault PIN, and verify Windows Firewall allows TCP port 445 on Private networks.
