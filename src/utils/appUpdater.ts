import { APP_VERSION, APP_VERSION_CODE, DEFAULT_AI_STUDIO_URL } from '../version';
import { invokeAndroidAsync } from './smbNative';

export type UpdateSource = 'ai_studio' | 'github';

export interface UpdateConfig {
  updateSource: UpdateSource;
  aiStudioUrl: string;
  githubRepo: string; // "owner/repo"
  autoCheckOnLaunch: boolean;
  autoDownloadAndPromptInstall: boolean;
  lastCheckedAt?: number;
}

export interface InstalledVersionInfo {
  versionName: string;
  versionCode: number;
  isNativeAndroid: boolean;
  signingCertSha256?: string;
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browserDownloadUrl: string;
  contentType?: string;
}

export interface GitHubReleaseInfo {
  tagName: string;
  version: string;
  versionCode?: number;
  releaseName: string;
  body: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  source: UpdateSource;
  signingCertSha256?: string;
  apkAsset: GitHubReleaseAsset | null;
}

export interface UpdateCheckResult {
  success: boolean;
  source: UpdateSource;
  updateAvailable: boolean;
  installedVersion: string;
  installedCode: number;
  signingKeyMismatch?: boolean;
  latestRelease?: GitHubReleaseInfo;
  error?: string;
}

export const DEFAULT_UPDATE_CONFIG: UpdateConfig = {
  updateSource: 'ai_studio',
  aiStudioUrl: DEFAULT_AI_STUDIO_URL,
  githubRepo: '',
  autoCheckOnLaunch: false,
  autoDownloadAndPromptInstall: false,
};

/**
 * Resolves stored config safely across schema upgrades (defaults to 'ai_studio'
 * unless a legacy saved config already configured githubRepo without updateSource).
 */
export function resolveUpdateConfig(partial?: Partial<UpdateConfig> | null): UpdateConfig {
  const mergedSource: UpdateSource =
    partial?.updateSource === 'github' || partial?.updateSource === 'ai_studio'
      ? partial.updateSource
      : partial?.githubRepo && parseGitHubRepoSlug(partial.githubRepo)
      ? 'github'
      : 'ai_studio';

  return {
    updateSource: mergedSource,
    aiStudioUrl: normalizeAiStudioBaseUrl(partial?.aiStudioUrl || '') || DEFAULT_AI_STUDIO_URL,
    githubRepo: typeof partial?.githubRepo === 'string' ? partial.githubRepo : '',
    autoCheckOnLaunch: Boolean(partial?.autoCheckOnLaunch),
    autoDownloadAndPromptInstall: Boolean(partial?.autoDownloadAndPromptInstall),
    ...(typeof partial?.lastCheckedAt === 'number' ? { lastCheckedAt: partial.lastCheckedAt } : {}),
  };
}

/**
 * Normalizes a public AI Studio / Cloud Run base URL (HTTPS required).
 */
export function normalizeAiStudioBaseUrl(rawInput: string): string | null {
  let trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
  } catch {
    return null;
  }
}

/**
 * Normalizes a GitHub repository input from either "owner/repo" or "https://github.com/owner/repo(.git)".
 * Returns null if invalid.
 */
export function parseGitHubRepoSlug(rawInput: string): string | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  const withoutUrl = trimmed
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');

  const parts = withoutUrl.split('/').filter(Boolean);
  if (parts.length < 2) return null;

  const owner = parts[0];
  const repo = parts[1];
  const validPart = /^[a-zA-Z0-9._-]+$/;
  if (!validPart.test(owner) || !validPart.test(repo)) return null;

  return `${owner}/${repo}`;
}

/**
 * Extracts normalized numeric segments + optional build suffix from a version/tag string
 * such as "v2.5.1", "2.5.0-build.12", or "v2.5.0+208".
 */
export function parseVersionTuple(rawVersion: string): {
  major: number;
  minor: number;
  patch: number;
  build: number;
} {
  const cleaned = (rawVersion || '').trim().replace(/^v/i, '');
  const match = cleaned.match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-.+a-zA-Z]*?(\d+))?/);
  if (!match) {
    return { major: 0, minor: 0, patch: 0, build: 0 };
  }
  return {
    major: Number(match[1] || 0),
    minor: Number(match[2] || 0),
    patch: Number(match[3] || 0),
    build: Number(match[4] || 0),
  };
}

/**
 * Returns > 0 if candidateVersion is newer than currentVersion, 0 if equal, < 0 if older.
 */
export function compareVersions(candidateVersion: string, currentVersion: string): number {
  const a = parseVersionTuple(candidateVersion);
  const b = parseVersionTuple(currentVersion);
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return a.build - b.build;
}

/**
 * Picks the best APK binary asset from a GitHub Release's asset array.
 */
export function selectApkReleaseAsset(rawAssets: any[]): GitHubReleaseAsset | null {
  if (!Array.isArray(rawAssets)) return null;
  const apks = rawAssets
    .filter(
      a =>
        a &&
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.apk') &&
        typeof a.browser_download_url === 'string'
    )
    .map(a => ({
      name: a.name as string,
      size: Number(a.size) || 0,
      browserDownloadUrl: a.browser_download_url as string,
      contentType: typeof a.content_type === 'string' ? a.content_type : undefined,
    }));

  if (apks.length === 0) return null;

  const versioned = apks.find(a => /smb_syncpro_v[\d.]+/i.test(a.name));
  return versioned || apks[0];
}

export function normalizeGitHubReleasePayload(raw: any): GitHubReleaseInfo | null {
  if (!raw || typeof raw !== 'object' || !raw.tag_name) return null;
  const tagName = String(raw.tag_name);
  const cleanVer = tagName.replace(/^v/i, '');
  return {
    tagName,
    version: cleanVer,
    releaseName: String(raw.name || tagName),
    body: String(raw.body || ''),
    publishedAt: String(raw.published_at || raw.created_at || ''),
    htmlUrl: String(raw.html_url || ''),
    prerelease: Boolean(raw.prerelease),
    source: 'github',
    apkAsset: selectApkReleaseAsset(raw.assets || []),
  };
}

export function normalizeAiStudioManifestPayload(
  raw: any,
  baseUrl: string
): GitHubReleaseInfo | null {
  if (!raw || typeof raw !== 'object' || typeof raw.version !== 'string') return null;

  const cleanVersion = raw.version.trim().replace(/^v/i, '');
  if (!cleanVersion) return null;

  const versionCode = Number(raw.versionCode) || 0;
  const rawApkUrl = typeof raw.apkUrl === 'string' && raw.apkUrl.trim() ? raw.apkUrl.trim() : '/SMB_SyncPro_v2.4.apk';
  const fileName =
    typeof raw.apkFileName === 'string' && raw.apkFileName.trim()
      ? raw.apkFileName.trim()
      : 'SMB_SyncPro_v2.4.apk';

  let resolvedUrl: string;
  try {
    const full = new URL(rawApkUrl, `${baseUrl}/`);
    if (versionCode > 0) {
      full.searchParams.set('v', String(versionCode));
    }
    resolvedUrl = full.toString();
  } catch {
    resolvedUrl = `${baseUrl}/SMB_SyncPro_v2.4.apk${versionCode > 0 ? `?v=${versionCode}` : ''}`;
  }

  return {
    tagName: `v${cleanVersion}`,
    version: cleanVersion,
    versionCode,
    releaseName: `${String(raw.appName || 'SMB SyncPro')} v${cleanVersion}`,
    body: typeof raw.releaseNotes === 'string' ? raw.releaseNotes : '',
    publishedAt: typeof raw.builtAt === 'string' ? raw.builtAt : '',
    htmlUrl: baseUrl,
    prerelease: false,
    source: 'ai_studio',
    ...(typeof raw.signingCertSha256 === 'string' && raw.signingCertSha256.trim()
      ? { signingCertSha256: raw.signingCertSha256.trim().toLowerCase() }
      : {}),
    apkAsset: {
      name: fileName,
      size: Number(raw.apkSize) || 0,
      browserDownloadUrl: resolvedUrl,
      contentType: 'application/vnd.android.package-archive',
    },
  };
}

export function getInstalledAppVersionInfo(): InstalledVersionInfo {
  if (typeof window !== 'undefined') {
    const bridge = (window as any).AndroidBridge;
    if (bridge && typeof bridge.getInstalledAppVersion === 'function') {
      try {
        const parsed = JSON.parse(bridge.getInstalledAppVersion());
        if (parsed && parsed.versionName) {
          return {
            versionName: String(parsed.versionName),
            versionCode: Number(parsed.versionCode) || APP_VERSION_CODE,
            isNativeAndroid: true,
            ...(typeof parsed.signingCertSha256 === 'string' && parsed.signingCertSha256.trim()
              ? { signingCertSha256: parsed.signingCertSha256.trim().toLowerCase() }
              : {}),
          };
        }
      } catch {}
    }
    if (bridge && bridge.isNativeAndroid?.()) {
      return {
        versionName: APP_VERSION,
        versionCode: APP_VERSION_CODE,
        isNativeAndroid: true,
      };
    }
  }
  return {
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
    isNativeAndroid: false,
  };
}

async function fetchManifestTextViaNativeOrBrowser(
  url: string
): Promise<{ ok: boolean; status: number; body: string; error?: string }> {
  if (typeof window !== 'undefined') {
    const bridge = (window as any).AndroidBridge;
    if (
      bridge &&
      bridge.isNativeAndroid?.() &&
      (typeof bridge.fetchUrlText === 'function' || typeof bridge.invokeAsync === 'function')
    ) {
      try {
        const raw = await invokeAndroidAsync(
          'fetchUrlText',
          [url],
          () => bridge.fetchUrlText(url),
          30000
        );
        const parsed = JSON.parse(raw || '{}');
        return {
          ok: Boolean(parsed.ok),
          status: Number(parsed.status) || 0,
          body: typeof parsed.body === 'string' ? parsed.body : '',
          error: typeof parsed.error === 'string' ? parsed.error : undefined,
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          body: '',
          error: err instanceof Error ? err.message : 'Native Android manifest request failed.',
        };
      }
    }
  }

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const body = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    body,
    ...(!res.ok ? { error: `HTTP ${res.status}` } : {}),
  };
}

/**
 * Checks a published AI Studio / Cloud Run URL for `/version.json` and detects newer APKs
 * by either semver bump OR higher Android `versionCode`.
 */
export async function checkAiStudioForUpdates(
  urlInput: string,
  installed: InstalledVersionInfo = getInstalledAppVersionInfo()
): Promise<UpdateCheckResult> {
  const baseUrl = normalizeAiStudioBaseUrl(urlInput);
  if (!baseUrl) {
    return {
      success: false,
      source: 'ai_studio',
      updateAvailable: false,
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      error: 'Enter a valid HTTPS AI Studio public URL (e.g. https://smb-syncpro-phone-to-netwrok-sync.ai.studio).',
    };
  }

  const manifestUrl = `${baseUrl}/version.json?t=${Date.now()}`;

  try {
    const res = await fetchManifestTextViaNativeOrBrowser(manifestUrl);
    if (!res.ok) {
      return {
        success: false,
        source: 'ai_studio',
        updateAvailable: false,
        installedVersion: installed.versionName,
        installedCode: installed.versionCode,
        error: `Could not load ${baseUrl}/version.json (${res.error || `HTTP ${res.status}`}). Publish the latest build in AI Studio first.`,
      };
    }

    const trimmed = res.body.trim();
    if (trimmed.startsWith('<')) {
      return {
        success: false,
        source: 'ai_studio',
        updateAvailable: false,
        installedVersion: installed.versionName,
        installedCode: installed.versionCode,
        error: `The published AI Studio site (${baseUrl}) does not include version.json yet. Click Update / Publish in AI Studio once to deploy it.`,
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      return {
        success: false,
        source: 'ai_studio',
        updateAvailable: false,
        installedVersion: installed.versionName,
        installedCode: installed.versionCode,
        error: 'The AI Studio version.json response was not valid JSON.',
      };
    }

    const release = normalizeAiStudioManifestPayload(parsedJson, baseUrl);
    if (!release) {
      return {
        success: false,
        source: 'ai_studio',
        updateAvailable: false,
        installedVersion: installed.versionName,
        installedCode: installed.versionCode,
        error: 'AI Studio version.json did not contain valid version metadata.',
      };
    }

    const semverNewer = compareVersions(release.version, installed.versionName) > 0;
    const buildCodeNewer =
      compareVersions(release.version, installed.versionName) === 0 &&
      typeof release.versionCode === 'number' &&
      release.versionCode > installed.versionCode;
    const signingKeyMismatch = Boolean(
      installed.signingCertSha256 &&
        release.signingCertSha256 &&
        installed.signingCertSha256.toLowerCase() !== release.signingCertSha256.toLowerCase()
    );

    return {
      success: true,
      source: 'ai_studio',
      updateAvailable: (semverNewer || buildCodeNewer) && Boolean(release.apkAsset),
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      signingKeyMismatch,
      latestRelease: release,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Network error checking AI Studio URL.';
    const isCorsHint =
      typeof window !== 'undefined' &&
      !(window as any).AndroidBridge?.isNativeAndroid?.() &&
      /failed to fetch|networkerror|cors/i.test(rawMsg);

    return {
      success: false,
      source: 'ai_studio',
      updateAvailable: false,
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      error: isCorsHint
        ? `Browser security blocked cross-origin check from preview to ${baseUrl}. This direct check runs without restriction inside the installed Android APK or on ${baseUrl} directly.`
        : rawMsg,
    };
  }
}

/**
 * Queries GitHub Releases API for the configured repository and determines if a newer APK release exists.
 */
export async function checkGitHubForUpdates(
  repoInput: string,
  installed: InstalledVersionInfo = getInstalledAppVersionInfo()
): Promise<UpdateCheckResult> {
  const slug = parseGitHubRepoSlug(repoInput);
  if (!slug) {
    return {
      success: false,
      source: 'github',
      updateAvailable: false,
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      error: 'Enter a valid GitHub repository such as "username/smb-syncpro" or full GitHub URL.',
    };
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };

  try {
    let response = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
      headers,
      cache: 'no-store',
    });

    let releaseRaw: any = null;
    if (response.status === 404) {
      const listRes = await fetch(`https://api.github.com/repos/${slug}/releases?per_page=1`, {
        headers,
        cache: 'no-store',
      });
      if (listRes.ok) {
        const arr = await listRes.json();
        if (Array.isArray(arr) && arr.length > 0) {
          releaseRaw = arr[0];
        } else {
          return {
            success: true,
            source: 'github',
            updateAvailable: false,
            installedVersion: installed.versionName,
            installedCode: installed.versionCode,
            error: `Repository "${slug}" has no published GitHub Releases yet. Push to main or run the Release APK workflow in GitHub Actions.`,
          };
        }
      } else {
        response = listRes;
      }
    }

    if (!releaseRaw) {
      if (!response.ok) {
        if (response.status === 404) {
          return {
            success: false,
            source: 'github',
            updateAvailable: false,
            installedVersion: installed.versionName,
            installedCode: installed.versionCode,
            error: `Repository or release not found for "${slug}". Verify the repo name and ensure it is public (or has at least one Release).`,
          };
        }
        return {
          success: false,
          source: 'github',
          updateAvailable: false,
          installedVersion: installed.versionName,
          installedCode: installed.versionCode,
          error: `GitHub API returned HTTP ${response.status}.`,
        };
      }
      releaseRaw = await response.json();
    }

    const release = normalizeGitHubReleasePayload(releaseRaw);
    if (!release) {
      return {
        success: false,
        source: 'github',
        updateAvailable: false,
        installedVersion: installed.versionName,
        installedCode: installed.versionCode,
        error: 'GitHub release response did not include valid tag metadata.',
      };
    }

    const isNewer = compareVersions(release.tagName, installed.versionName) > 0;
    return {
      success: true,
      source: 'github',
      updateAvailable: isNewer && Boolean(release.apkAsset),
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      latestRelease: release,
      ...(!release.apkAsset
        ? {
            error: `Release ${release.tagName} exists on GitHub, but no .apk file is attached yet.`,
          }
        : {}),
    };
  } catch (err) {
    return {
      success: false,
      source: 'github',
      updateAvailable: false,
      installedVersion: installed.versionName,
      installedCode: installed.versionCode,
      error: err instanceof Error ? err.message : 'Network error checking GitHub Releases.',
    };
  }
}

export async function checkForUpdates(
  config: UpdateConfig,
  installed: InstalledVersionInfo = getInstalledAppVersionInfo()
): Promise<UpdateCheckResult> {
  if (config.updateSource === 'github') {
    return checkGitHubForUpdates(config.githubRepo, installed);
  }
  return checkAiStudioForUpdates(config.aiStudioUrl || DEFAULT_AI_STUDIO_URL, installed);
}

export async function triggerNativeOrBrowserApkUpdate(
  asset: GitHubReleaseAsset,
  versionTag: string
): Promise<{ started: boolean; mode: 'native_installer' | 'permission_settings' | 'browser_download'; message: string }> {
  if (typeof window !== 'undefined') {
    const bridge = (window as any).AndroidBridge;
    if (
      bridge &&
      bridge.isNativeAndroid?.() &&
      (typeof bridge.downloadAndInstallApkUpdate === 'function' ||
        typeof bridge.invokeAsync === 'function')
    ) {
      try {
        const fileName = asset.name || `SMB_SyncPro_${versionTag}.apk`;
        const raw = await invokeAndroidAsync(
          'downloadAndInstallApkUpdate',
          [asset.browserDownloadUrl, fileName],
          () => bridge.downloadAndInstallApkUpdate(asset.browserDownloadUrl, fileName),
          300000
        );
        const parsed = JSON.parse(raw || '{}');
        if (parsed.needsInstallPermission) {
          return {
            started: false,
            mode: 'permission_settings',
            message: parsed.message || 'Enable "Allow from this source" in Android Settings, then tap Install Update again.',
          };
        }
        if (parsed.success) {
          return {
            started: true,
            mode: 'native_installer',
            message: parsed.message || 'APK downloaded. Tap Update in Android’s installer prompt to finish.',
          };
        }
        return {
          started: false,
          mode: 'native_installer',
          message: parsed.error || 'Could not download/install APK update.',
        };
      } catch (err) {
        return {
          started: false,
          mode: 'native_installer',
          message: err instanceof Error ? err.message : 'Native Android update download failed.',
        };
      }
    }
  }

  // Browser / non-APK fallback: trigger direct APK download
  const link = document.createElement('a');
  link.href = asset.browserDownloadUrl;
  link.download = asset.name;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    started: true,
    mode: 'browser_download',
    message: `Started downloading ${asset.name}.`,
  };
}
