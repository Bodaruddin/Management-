import { Platform } from 'react-native';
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
    if (segment && segment.length <= 60) {
      return sanitizeLocalFileName(`${segment}.pdf`);
    }
  } catch {
    // ignore malformed URI
  }
  return `study-material-${Date.now()}.pdf`;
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

async function readAndroidContentUriAsBase64(uri: string): Promise<string> {
  try {
    return await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch {
    // Some Android document providers require copying the content:// URI to cache first.
    const cacheRoot = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!cacheRoot) {
      throw new Error('Device cache directory is unavailable to read the selected PDF.');
    }
    const tempUri = `${cacheRoot}study_pick_${Date.now()}.pdf`;
    try {
      await FileSystem.copyAsync({ from: uri, to: tempUri });
      const base64 = await FileSystem.readAsStringAsync(tempUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return base64;
    } finally {
      await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => undefined);
    }
  }
}

async function pickPdfOnAndroid(): Promise<PickedPdfFile | null> {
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

  if (result.resultCode !== IntentLauncher.ResultCode.Success || !result.data) {
    return null;
  }

  const uri = String(result.data);
  const base64 = await readAndroidContentUriAsBase64(uri);
  const fileName = extractFileNameFromUri(uri);
  return validatePdfBase64Payload(base64, fileName);
}

/**
 * Picks a local PDF document on Android or Web, validates magic bytes + 5 MB cap,
 * and returns base64 + metadata ready for upload.
 */
export async function pickStudyMaterialPdf(): Promise<PickedPdfFile | null> {
  if (Platform.OS === 'web') {
    return pickPdfOnWeb();
  }
  if (Platform.OS === 'android') {
    return pickPdfOnAndroid();
  }
  throw new Error('Local PDF file picking is supported on Android and Web. On iOS, you can attach a web PDF link.');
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
