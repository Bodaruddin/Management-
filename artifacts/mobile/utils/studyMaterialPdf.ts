import { Platform } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';

export const MAX_STUDY_MATERIAL_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

export interface PickedPdfFile {
  fileName: string;
  sizeBytes: number;
  base64: string;
  mimeType: 'application/pdf';
}

export function formatFileSize(bytes?: number | null): string {
  const num = Number(bytes ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeLocalFileName(raw: string | undefined, fallback = 'study-material.pdf'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\\\/]/g, '_')
    .replace(/[\r\n\t\x00-\x1f"<>|:*?]/g, '')
    .replace(/\s+/g, '_')
    .trim();
  const base = cleaned || fallback;
  const withExt = base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
  return withExt.slice(0, 100);
}

function estimateBase64Bytes(cleanBase64: string): number {
  const padding = cleanBase64.endsWith('==') ? 2 : cleanBase64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleanBase64.length * 3) / 4) - padding);
}

function validatePdfBase64Payload(rawBase64: string, fileName: string): PickedPdfFile {
  const cleanBase64 = String(rawBase64 ?? '')
    .trim()
    .replace(/^data:application\/pdf(?:;charset=[^;,]+)?;base64,/i, '')
    .replace(/\s+/g, '');
  if (!cleanBase64) {
    throw new Error('Selected PDF file is empty.');
  }
  const sizeBytes = estimateBase64Bytes(cleanBase64);
  if (sizeBytes > MAX_STUDY_MATERIAL_PDF_BYTES) {
    throw new Error('PDF file must be 5 MB or smaller. Please compress the PDF and try again.');
  }
  // Standard PDF files begin with "%PDF-" which encodes to "JVBERi0" in base64.
  if (!cleanBase64.startsWith('JVBERi0')) {
    throw new Error('Please choose a valid PDF (.pdf) document.');
  }
  return {
    fileName: sanitizeLocalFileName(fileName, 'study-material.pdf'),
    sizeBytes,
    base64: cleanBase64,
    mimeType: 'application/pdf',
  };
}

function extractFileNameFromUri(uri: string): string {
  try {
    const decoded = decodeURIComponent(uri);
    const segment = decoded.split(/[\/:]/).filter(Boolean).pop() || '';
    if (segment && /\.[a-z0-9]{2,5}$/i.test(segment)) {
      return sanitizeLocalFileName(segment);
    }
    if (segment && /^\d+$/.test(segment)) {
      return sanitizeLocalFileName(`study-material-${segment}.pdf`);
    }
    if (segment && segment.length <= 60) {
      return sanitizeLocalFileName(`${segment}.pdf`);
    }
  } catch {
    // ignore malformed URI
  }
  return `study-material-${Date.now()}.pdf`;
}

/**
 * Fallback helper when using expo-intent-launcher on older runtimes:
 * extracts an unredacted content:// or file:// URI if present.
 */
export function extractAndroidUriFromIntentResult(
  result: Pick<IntentLauncher.IntentLauncherResult, 'data' | 'extra'>,
): string | null {
  const candidates: string[] = [];
  if (typeof result.data === 'string' && result.data.trim()) {
    candidates.push(result.data.trim());
  }
  if (result.extra && typeof result.extra === 'object') {
    const extraObj = result.extra as Record<string, unknown>;
    const streamVal = extraObj['android.intent.extra.STREAM'];
    if (typeof streamVal === 'string' && streamVal.trim()) {
      candidates.push(streamVal.trim());
    }
    for (const val of Object.values(extraObj)) {
      if (typeof val === 'string' && /(?:content|file):\/\//i.test(val)) {
        candidates.push(val.trim());
      }
    }
  }

  for (const raw of candidates) {
    if (/^(?:content|file):\/\//i.test(raw) && !/\s/.test(raw) && !raw.endsWith('/...')) {
      return raw;
    }
    const datMatch = raw.match(/\bdat=((?:content|file):\/\/[^\s}"',]+)/i);
    if (datMatch?.[1] && !datMatch[1].endsWith('/...')) {
      return datMatch[1];
    }
    const anyUriMatch = raw.match(/((?:content|file):\/\/[^\s}"',]+)/i);
    if (anyUriMatch?.[1] && !anyUriMatch[1].endsWith('/...')) {
      return anyUriMatch[1];
    }
  }

  return null;
}

async function pickPdfOnWeb(): Promise<PickedPdfFile | null> {
  return new Promise<PickedPdfFile | null>((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('File picker is not available in this browser environment.'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    input.onchange = () => {
      settled = true;
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      if (file.size > MAX_STUDY_MATERIAL_PDF_BYTES) {
        reject(new Error('PDF file must be 5 MB or smaller. Please compress the PDF and try again.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
      reader.onload = () => {
        try {
          const resultStr = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = resultStr.indexOf(',');
          const rawB64 = commaIdx >= 0 ? resultStr.slice(commaIdx + 1) : resultStr;
          resolve(validatePdfBase64Payload(rawB64, file.name || 'study-material.pdf'));
        } catch (err) {
          reject(err);
        }
      };
      reader.readAsDataURL(file);
    };

    // Detect cancel on browsers that fire window focus after dialog dismissal
    const onFocusBack = () => {
      window.removeEventListener('focus', onFocusBack);
      setTimeout(() => {
        if (!settled) {
          cleanup();
          resolve(null);
        }
      }, 450);
    };
    window.addEventListener('focus', onFocusBack, { once: true });

    document.body.appendChild(input);
    input.click();
  });
}

async function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file data.'));
    reader.onload = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}

async function readNativeUriAsBase64(uri: string): Promise<string> {
  const base64Encoding = FileSystem.EncodingType?.Base64 ?? ('base64' as FileSystem.EncodingType);
  let lastErr: unknown = null;

  // Strategy 1: Modern expo-file-system File API (reads SAF content:// directly via ContentResolver)
  try {
    if (ExpoFile) {
      const fileObj: any = new ExpoFile(uri);
      if (typeof fileObj?.base64 === 'function') {
        const b64 = await fileObj.base64();
        if (b64) return b64;
      }
    }
  } catch (err) {
    lastErr = err;
  }

  // Strategy 2: StorageAccessFramework read (handles Android SAF content:// providers)
  if (
    uri.toLowerCase().startsWith('content://') &&
    FileSystem.StorageAccessFramework &&
    typeof FileSystem.StorageAccessFramework.readAsStringAsync === 'function'
  ) {
    try {
      const b64 = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, {
        encoding: base64Encoding,
      });
      if (b64) return b64;
    } catch (err) {
      lastErr = err;
    }
  }

  // Strategy 3: Direct FileSystem read (fast path for file:// and readable content:// URIs)
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: base64Encoding });
    if (b64) return b64;
  } catch (err) {
    lastErr = err;
  }

  // Strategy 4: Copy content:// URI into app cache directory and read the local copy
  const cacheRoot = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (cacheRoot) {
    const tempUri = `${cacheRoot}study_pick_${Date.now()}.pdf`;
    try {
      await FileSystem.copyAsync({ from: uri, to: tempUri });
      const b64 = await FileSystem.readAsStringAsync(tempUri, { encoding: base64Encoding });
      if (b64) return b64;
    } catch (err) {
      lastErr = err;
    } finally {
      await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => undefined);
    }
  }

  // Strategy 5: Native React Native fetch(content://...) via ContentResolver
  try {
    const resp = await fetch(uri);
    const blob = await resp.blob();
    const b64 = await readBlobAsBase64(blob);
    if (b64) return b64;
  } catch (err) {
    lastErr = err;
  }

  const detail = lastErr instanceof Error && lastErr.message ? ` (${lastErr.message})` : '';
  throw new Error(
    `Could not read the selected PDF file from device storage. Please try picking a PDF from Downloads or Internal Storage${detail}`,
  );
}

async function pickPdfWithExpoFileSystem(): Promise<PickedPdfFile | null> {
  const picked: any = await (ExpoFile as any).pickFileAsync({
    mimeTypes: ['application/pdf'],
    multipleFiles: false,
  });

  // Expo SDK 57 options API returns { result: File | null, canceled: boolean }
  // Older positional API may return a File instance directly or an array of Files.
  if (!picked || picked.canceled === true) {
    return null;
  }

  const fileObj: any = Array.isArray(picked)
    ? picked[0]
    : picked.result !== undefined
      ? Array.isArray(picked.result)
        ? picked.result[0]
        : picked.result
      : picked;

  if (!fileObj || !fileObj.uri) {
    return null;
  }

  const declaredSize = Number(fileObj.size ?? 0);
  if (Number.isFinite(declaredSize) && declaredSize > MAX_STUDY_MATERIAL_PDF_BYTES) {
    throw new Error('PDF file must be 5 MB or smaller. Please compress the PDF and try again.');
  }

  let base64 = '';
  try {
    if (typeof fileObj.base64 === 'function') {
      base64 = await fileObj.base64();
    }
  } catch {
    base64 = '';
  }

  if (!base64) {
    base64 = await readNativeUriAsBase64(String(fileObj.uri));
  }

  const rawName =
    typeof fileObj.name === 'string' && fileObj.name.trim()
      ? fileObj.name.trim()
      : extractFileNameFromUri(String(fileObj.uri));

  return validatePdfBase64Payload(base64, rawName);
}

async function pickPdfOnNative(): Promise<PickedPdfFile | null> {
  // Primary: Native expo-file-system File.pickFileAsync (Android SAF OpenDocument + iOS UIDocumentPicker).
  // Unlike expo-intent-launcher (whose Intent.toString() redacts URIs on Android 14+),
  // File.pickFileAsync preserves the real content:// URI and grants persistable read permission.
  if (ExpoFile && typeof (ExpoFile as any).pickFileAsync === 'function') {
    return pickPdfWithExpoFileSystem();
  }

  if (Platform.OS !== 'android') {
    throw new Error('Local PDF file picking is unavailable on this device. You can attach a web PDF link instead.');
  }

  const actions = [
    'android.intent.action.OPEN_DOCUMENT',
    'android.intent.action.GET_CONTENT',
  ];
  let result: IntentLauncher.IntentLauncherResult | null = null;
  let lastError: unknown = null;

  for (const action of actions) {
    try {
      result = await IntentLauncher.startActivityAsync(action, {
        type: 'application/pdf',
        category: 'android.intent.category.OPENABLE',
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      });
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!result) {
    throw new Error(
      lastError instanceof Error && lastError.message
        ? lastError.message
        : 'Could not open the device PDF file picker.',
    );
  }

  if (result.resultCode !== IntentLauncher.ResultCode.Success) {
    return null;
  }

  const uri = extractAndroidUriFromIntentResult(result);
  if (!uri) {
    throw new Error('Could not read the selected PDF location. Please update the app or select a PDF from Downloads.');
  }

  const base64 = await readNativeUriAsBase64(uri);
  const fileName = extractFileNameFromUri(uri);
  return validatePdfBase64Payload(base64, fileName);
}

/**
 * Picks a local PDF document on Android, iOS, or Web, validates magic bytes + 5 MB cap,
 * and returns base64 + metadata ready for upload.
 */
export async function pickStudyMaterialPdf(): Promise<PickedPdfFile | null> {
  if (Platform.OS === 'web') {
    return pickPdfOnWeb();
  }
  return pickPdfOnNative();
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Downloads a server-protected study material PDF via authenticatedFetch
 * and opens/shares or saves it cleanly on both Android/iOS and Web.
 */
export async function downloadAndOpenStudyMaterialPdf(
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>,
  endpointPath: string,
  fallbackFileName = 'study-material.pdf',
): Promise<void> {
  const separator = endpointPath.includes('?') ? '&' : '?';
  const res = await authenticatedFetch(`${endpointPath}${separator}format=base64`, {
    method: 'GET',
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Could not download PDF (${res.status}).`);
  }
  const base64 = typeof data?.base64 === 'string' ? data.base64 : '';
  if (!base64) {
    throw new Error('PDF file data was empty.');
  }
  const safeName = sanitizeLocalFileName(data?.fileName || fallbackFileName);

  if (Platform.OS === 'web') {
    const bytes = base64ToUint8Array(base64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
    return;
  }

  const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!baseDir) {
    throw new Error('Local storage directory is not available on this device.');
  }
  const targetUri = `${baseDir}${Date.now()}_${safeName}`;
  await FileSystem.writeAsStringAsync(targetUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing/PDF opening is unavailable on this device.');
  }
  await Sharing.shareAsync(targetUri, {
    mimeType: 'application/pdf',
    dialogTitle: safeName,
    UTI: 'com.adobe.pdf',
  });
}
