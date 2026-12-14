import { FileItem } from '../types/sync';

export interface FileClassificationResult {
  category: FileItem['category'];
  folderPrefix: string;
  inferredMimeType: string;
  isMedia: boolean;
  isVideo: boolean;
}

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|avi|webm|m4v|3gp|hevc)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|heic|heif|webp|gif|bmp|tiff|tif|dng|raw|arw|cr2|nef)$/i;
const BACKUP_EXT_RE = /\.(zip|tar|gz|tgz|bz2|xz|7z|rar|bak|backup|vcf|ics|sqlite|sqlite3|db|ab|apk|img|iso)$/i;
const DOCUMENT_EXT_RE = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|csv|tsv|md|markdown|rtf|json|xml|yaml|yml|log|epub|pages|numbers|key)$/i;

function getLowerExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

function inferDocumentMimeType(ext: string): string {
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'odt':
      return 'application/vnd.oasis.opendocument.text';
    case 'ods':
      return 'application/vnd.oasis.opendocument.spreadsheet';
    case 'odp':
      return 'application/vnd.oasis.opendocument.presentation';
    case 'csv':
      return 'text/csv';
    case 'tsv':
      return 'text/tab-separated-values';
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'txt':
    case 'log':
    case 'yaml':
    case 'yml':
      return 'text/plain';
    case 'rtf':
      return 'application/rtf';
    case 'json':
      return 'application/json';
    case 'xml':
      return 'application/xml';
    case 'epub':
      return 'application/epub+zip';
    default:
      return 'application/octet-stream';
  }
}

function inferBackupMimeType(ext: string): string {
  switch (ext) {
    case 'zip':
      return 'application/zip';
    case 'gz':
    case 'tgz':
      return 'application/gzip';
    case 'tar':
      return 'application/x-tar';
    case '7z':
      return 'application/x-7z-compressed';
    case 'rar':
      return 'application/vnd.rar';
    case 'vcf':
      return 'text/vcard';
    case 'ics':
      return 'text/calendar';
    case 'sqlite':
    case 'sqlite3':
    case 'db':
      return 'application/x-sqlite3';
    case 'apk':
      return 'application/vnd.android.package-archive';
    default:
      return 'application/octet-stream';
  }
}

function inferMediaMimeType(ext: string, isVideo: boolean): string {
  if (isVideo) {
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'mkv') return 'video/x-matroska';
    if (ext === 'avi') return 'video/x-msvideo';
    return 'video/mp4';
  }
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'heic':
      return 'image/heic';
    case 'heif':
      return 'image/heif';
    case 'bmp':
      return 'image/bmp';
    default:
      return 'image/jpeg';
  }
}

/**
 * Classifies any phone or SMB file into sync categories ('photos' | 'documents' | 'backup' | 'other')
 * using both MIME type and filename extension fallbacks (critical on Android WebView where Office/archive
 * files often report an empty MIME type or generic application/octet-stream).
 */
export function classifyFileEntry(
  fileName: string,
  rawMimeType?: string
): FileClassificationResult {
  const mime = (rawMimeType || '').trim().toLowerCase();
  const ext = getLowerExtension(fileName);
  const effectiveMime =
    mime && mime !== 'application/octet-stream' ? mime : '';

  const isVideo = effectiveMime.startsWith('video/') || VIDEO_EXT_RE.test(fileName);
  const isImage = effectiveMime.startsWith('image/') || IMAGE_EXT_RE.test(fileName);

  if (isVideo || isImage) {
    const isScreenshot = fileName.toLowerCase().includes('screenshot');
    return {
      category: 'photos',
      folderPrefix: isScreenshot ? '/Pictures/Screenshots' : '/DCIM/Camera',
      inferredMimeType: effectiveMime || inferMediaMimeType(ext, isVideo),
      isMedia: true,
      isVideo,
    };
  }

  const isBackup =
    BACKUP_EXT_RE.test(fileName) ||
    effectiveMime.includes('vcard') ||
    effectiveMime.includes('calendar') ||
    effectiveMime.includes('sqlite') ||
    effectiveMime.includes('zip') ||
    effectiveMime.includes('compressed') ||
    effectiveMime.includes('archive') ||
    effectiveMime.includes('android.package-archive');

  if (isBackup) {
    return {
      category: 'backup',
      folderPrefix: '/Backup',
      inferredMimeType: effectiveMime || inferBackupMimeType(ext),
      isMedia: false,
      isVideo: false,
    };
  }

  const isDocument =
    DOCUMENT_EXT_RE.test(fileName) ||
    effectiveMime.includes('pdf') ||
    effectiveMime.includes('document') ||
    effectiveMime.includes('wordprocessing') ||
    effectiveMime.includes('msword') ||
    effectiveMime.includes('sheet') ||
    effectiveMime.includes('excel') ||
    effectiveMime.includes('presentation') ||
    effectiveMime.includes('powerpoint') ||
    effectiveMime.startsWith('text/') ||
    effectiveMime === 'application/json' ||
    effectiveMime === 'application/xml' ||
    effectiveMime === 'application/rtf';

  if (isDocument) {
    return {
      category: 'documents',
      folderPrefix: '/Documents',
      inferredMimeType: effectiveMime || inferDocumentMimeType(ext),
      isMedia: false,
      isVideo: false,
    };
  }

  return {
    category: 'other',
    folderPrefix: '/Other',
    inferredMimeType: mime || 'application/octet-stream',
    isMedia: false,
    isVideo: false,
  };
}

export type PhoneFolderGroup =
  | 'camera'
  | 'screenshots'
  | 'movies'
  | 'pictures'
  | 'downloads'
  | 'documents'
  | 'messaging'
  | 'backups'
  | 'other';

export interface FolderGroupDescriptor {
  group: PhoneFolderGroup;
  label: string;
}

export function isDownloadPath(filePath?: string): boolean {
  if (!filePath) return false;
  const lower = filePath.trim().replace(/\\/g, '/').toLowerCase();
  return (
    lower === '/download' ||
    lower === '/downloads' ||
    lower.startsWith('/download/') ||
    lower.startsWith('/downloads/')
  );
}

export function isMessagingMediaPath(filePath?: string): boolean {
  if (!filePath) return false;
  const lower = filePath.trim().replace(/\\/g, '/').toLowerCase();
  return (
    lower.includes('/android/media/') ||
    lower.includes('/whatsapp/') ||
    lower.includes('/telegram/') ||
    lower.includes('/signal/') ||
    lower.includes('/viber/') ||
    lower.includes('/messenger/') ||
    lower.includes('/snapchat/')
  );
}

export function classifyFolderGroup(
  filePath?: string,
  category?: FileItem['category']
): FolderGroupDescriptor {
  const lower = (filePath || '').trim().replace(/\\/g, '/').toLowerCase();

  if (isMessagingMediaPath(lower)) {
    return { group: 'messaging', label: 'Messaging Apps (WhatsApp / Telegram)' };
  }
  if (isDownloadPath(lower)) {
    return { group: 'downloads', label: 'Downloads (/Download)' };
  }
  if (lower.includes('/screenshots/') || lower.includes('screenshot')) {
    return { group: 'screenshots', label: 'Screenshots' };
  }
  if (lower.startsWith('/dcim/') || lower === '/dcim') {
    return { group: 'camera', label: 'Camera (/DCIM)' };
  }
  if (lower.startsWith('/movies/') || lower === '/movies') {
    return { group: 'movies', label: 'Movies & Screen Recordings' };
  }
  if (lower.startsWith('/pictures/') || lower === '/pictures') {
    return { group: 'pictures', label: 'Pictures' };
  }
  if (lower.startsWith('/documents/') || lower === '/documents' || category === 'documents') {
    return { group: 'documents', label: 'Documents (/Documents)' };
  }
  if (lower.startsWith('/backup/') || lower === '/backup' || category === 'backup') {
    return { group: 'backups', label: 'Backups & Archives' };
  }
  if (category === 'photos') {
    return { group: 'camera', label: 'Camera & Photos' };
  }
  return { group: 'other', label: 'Other Folders' };
}

