import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { isOfflineNetworkError } from '@/utils/offlineSync';

const STUDENT_CACHE_PREFIX = '@student_portal_cache:';
const AUTH_USER_KEY = '@school_auth_user';
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_ASYNC_STORAGE_FALLBACK_BYTES = 450_000;

interface MemoryCacheEntry {
  data: any;
  cachedAt: string;
  storedAtMs: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();
const etagCache = new Map<string, string>();
const inflightGets = new Map<string, Promise<StudentApiResult<any>>>();
const fileWriteChains = new Map<string, Promise<unknown>>();
let ensuredCacheDirPromise: Promise<string | null> | null = null;

let activeStudentCacheId: string | null = null;

export function setActiveStudentCacheId(studentId: string | null): void {
  activeStudentCacheId = studentId ? String(studentId) : null;
}

export interface StudentApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  message?: string;
  isAccessDisabled?: boolean;
  isFeePending?: boolean;
  fromCache?: boolean;
  cachedAt?: string | null;
}

export interface StudentFetchOptions {
  studentId?: string;
  allowCache?: boolean;
  /**
   * Set to true ONLY when live server verification is strictly mandatory
   * and cached fallback must be refused even when offline.
   */
  requireLive?: boolean;
}

export const ACCESS_UNAVAILABLE_TEXT =
  'Access is currently unavailable. Please contact your school administration.';

export const OFFLINE_NO_CACHE_TEXT =
  'You are offline and no previously saved data is available yet.';

export const OFFLINE_ACTION_TEXT =
  'You are offline. Please connect to the internet and try again.';

export function isStudentOfflineError(error: unknown): boolean {
  if (isOfflineNetworkError(error)) return true;
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('fetch failed') ||
    lower.includes('unknownhostexception') ||
    lower.includes('unable to resolve host') ||
    lower.includes('no address associated') ||
    lower.includes('sockettimeoutexception') ||
    lower.includes('connectexception') ||
    lower.includes('sslhandshakeexception') ||
    lower.includes('nsurlerrordomain')
  );
}

export function sanitizeStudentErrorMessage(
  error: unknown,
  fallback = OFFLINE_ACTION_TEXT,
): string {
  if (!error) return fallback;
  if (isStudentOfflineError(error)) {
    return fallback;
  }
  const raw =
    typeof error === 'string'
      ? error.trim()
      : error instanceof Error && typeof error.message === 'string'
        ? error.message.trim()
        : '';
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (
    lower.includes('java.net.') ||
    lower.includes('javax.net.') ||
    lower.includes('okhttp') ||
    lower.includes('unknownhost') ||
    lower.includes('unable to resolve host') ||
    lower.includes('no address associated') ||
    lower.includes('fetch failed') ||
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('typeerror:') ||
    lower.includes('aborterror')
  ) {
    return fallback;
  }
  return raw;
}

// ─── Native File-Backed Persistent Storage ────────────────────────────────────
// On Android, AsyncStorage uses SQLite with a 2 MB CursorWindow limit and a
// 6 MB total database cap — causing silent failures once student dashboard,
// profile photos, logos, or marksheet payloads accumulate.
// On native (Android/iOS), we store each cached endpoint as an atomic JSON
// file in FileSystem.documentDirectory/student_portal_cache_v2/, with legacy
// AsyncStorage read-through migration and Web fallback.

function getNativeStudentCacheDir(): string | null {
  if (Platform.OS === 'web') return null;
  const docDir = FileSystem.documentDirectory;
  if (typeof docDir !== 'string' || docDir.length === 0) return null;
  return `${docDir}student_portal_cache_v2/`;
}

async function ensureNativeStudentCacheDir(): Promise<string | null> {
  const dir = getNativeStudentCacheDir();
  if (!dir) return null;
  if (!ensuredCacheDirPromise) {
    ensuredCacheDirPromise = FileSystem.makeDirectoryAsync(dir, { intermediates: true })
      .then(() => dir)
      .catch(() => dir);
  }
  return ensuredCacheDirPromise;
}

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'x';
}

function hashStringHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function buildStudentFilePrefix(studentId: string): string {
  return `s_${sanitizeSegment(studentId)}_${hashStringHex(studentId)}__`;
}

function buildStudentCacheFileName(studentId: string, path: string): string {
  const slug = sanitizeSegment(path.replace(/^\/+/, ''));
  return `${buildStudentFilePrefix(studentId)}${slug}_${hashStringHex(path)}.json`;
}

function serializeKeyWrite<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = fileWriteChains.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.then(
    () => {
      if (fileWriteChains.get(key) === cleanup) {
        fileWriteChains.delete(key);
      }
    },
    () => {
      if (fileWriteChains.get(key) === cleanup) {
        fileWriteChains.delete(key);
      }
    },
  );
  fileWriteChains.set(key, cleanup);
  return next;
}

async function writeNativeCacheFile(studentId: string, path: string, serialized: string): Promise<boolean> {
  const dir = await ensureNativeStudentCacheDir();
  if (!dir) return false;
  const fileName = buildStudentCacheFileName(studentId, path);
  const targetUri = `${dir}${fileName}`;
  const tmpUri = `${dir}${fileName}.tmp`;
  await FileSystem.writeAsStringAsync(tmpUri, serialized);
  await FileSystem.deleteAsync(targetUri, { idempotent: true });
  await FileSystem.moveAsync({ from: tmpUri, to: targetUri });
  return true;
}

async function readNativeCacheFile(studentId: string, path: string): Promise<string | null> {
  const dir = getNativeStudentCacheDir();
  if (!dir) return null;
  const targetUri = `${dir}${buildStudentCacheFileName(studentId, path)}`;
  const info = await FileSystem.getInfoAsync(targetUri);
  if (!info.exists) return null;
  return FileSystem.readAsStringAsync(targetUri);
}

async function deleteNativeCacheFile(studentId: string, path: string): Promise<void> {
  const dir = getNativeStudentCacheDir();
  if (!dir) return;
  const fileName = buildStudentCacheFileName(studentId, path);
  await FileSystem.deleteAsync(`${dir}${fileName}`, { idempotent: true }).catch(() => undefined);
  await FileSystem.deleteAsync(`${dir}${fileName}.tmp`, { idempotent: true }).catch(() => undefined);
}

function shrinkForAsyncStorageFallback(data: unknown): unknown {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data;
  const copy: Record<string, unknown> = { ...(data as Record<string, unknown>) };
  for (const key of ['schoolLogoDataUrl', 'logoDataUrl', 'principalSignatureDataUrl', 'photo']) {
    const val = copy[key];
    if (typeof val === 'string' && val.length > 30_000) {
      copy[key] = null;
    }
  }
  if (copy.student && typeof copy.student === 'object' && !Array.isArray(copy.student)) {
    const s = { ...(copy.student as Record<string, unknown>) };
    if (typeof s.photo === 'string' && s.photo.length > 30_000) {
      s.photo = null;
    }
    copy.student = s;
  }
  return copy;
}

async function resolveCurrentStudentId(explicitId?: string): Promise<string | null> {
  if (explicitId) return String(explicitId);
  if (activeStudentCacheId) return activeStudentCacheId;
  try {
    const raw = await AsyncStorage.getItem(AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.role === 'student' && parsed?.id) {
      activeStudentCacheId = String(parsed.id);
      return activeStudentCacheId;
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

function buildCacheKey(studentId: string, path: string): string {
  return `${STUDENT_CACHE_PREFIX}${studentId}:${path}`;
}

export function peekStudentCache<T = any>(
  path: string,
  studentId?: string,
): { data: T; cachedAt: string; ageMs: number } | null {
  const sid = studentId ? String(studentId) : activeStudentCacheId;
  if (!sid) return null;
  const hit = memoryCache.get(buildCacheKey(sid, path));
  if (!hit) return null;
  return {
    data: hit.data as T,
    cachedAt: hit.cachedAt,
    ageMs: Math.max(0, Date.now() - hit.storedAtMs),
  };
}

export function getStudentCacheAgeMs(path: string, studentId?: string): number {
  const hit = peekStudentCache(path, studentId);
  return hit ? hit.ageMs : Number.POSITIVE_INFINITY;
}

export async function readStudentCache<T = any>(
  path: string,
  studentId?: string,
): Promise<{ data: T; cachedAt: string } | null> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return null;
    const key = buildCacheKey(sid, path);
    const memHit = memoryCache.get(key);
    if (memHit) {
      return { data: memHit.data as T, cachedAt: memHit.cachedAt };
    }

    // 1. Primary on native Android/iOS: read atomic JSON file from documentDirectory
    let raw: string | null = null;
    let cameFromLegacyAsyncStorage = false;
    if (getNativeStudentCacheDir()) {
      try {
        raw = await readNativeCacheFile(sid, path);
      } catch {
        raw = null;
      }
    }

    // 2. Fallback / legacy migration path: read from AsyncStorage
    if (!raw) {
      try {
        raw = await AsyncStorage.getItem(key);
        if (raw) cameFromLegacyAsyncStorage = true;
      } catch {
        raw = null;
      }
    }

    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.data !== undefined) {
      const cachedAt = String(parsed.cachedAt || '');
      const parsedMs = cachedAt ? Date.parse(cachedAt) : NaN;
      memoryCache.set(key, {
        data: parsed.data,
        cachedAt,
        storedAtMs: Number.isFinite(parsedMs) ? parsedMs : 0,
      });
      // Migrate legacy AsyncStorage entry into native file storage so future
      // offline boots don't depend on Android SQLite CursorWindow limits.
      if (cameFromLegacyAsyncStorage && getNativeStudentCacheDir()) {
        void serializeKeyWrite(key, async () => {
          try {
            const wrote = await writeNativeCacheFile(sid, path, raw as string);
            if (wrote) {
              await AsyncStorage.removeItem(key).catch(() => undefined);
            }
          } catch {
            // ignore best-effort migration
          }
        });
      }
      return { data: parsed.data as T, cachedAt };
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

async function writeStudentCache(
  path: string,
  data: unknown,
  studentId?: string,
  preservedCachedAt?: string,
): Promise<void> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return;
    const key = buildCacheKey(sid, path);
    const cachedAt = preservedCachedAt || new Date().toISOString();
    const parsedMs = Date.parse(cachedAt);
    memoryCache.set(key, {
      data,
      cachedAt,
      storedAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
    });

    await serializeKeyWrite(key, async () => {
      const payload = JSON.stringify({ data, cachedAt });

      // Primary path on Android/iOS: atomic JSON file (no 2 MB CursorWindow or 6 MB SQLite cap)
      if (getNativeStudentCacheDir()) {
        try {
          const wrote = await writeNativeCacheFile(sid, path, payload);
          if (wrote) {
            // Clean up any stale legacy AsyncStorage copy to keep SQLite lean
            await AsyncStorage.removeItem(key).catch(() => undefined);
            return;
          }
        } catch {
          // Fall through to AsyncStorage fallback
        }
      }

      // Fallback path (Web or if documentDirectory unavailable)
      const fallbackPayload =
        payload.length > MAX_ASYNC_STORAGE_FALLBACK_BYTES
          ? JSON.stringify({ data: shrinkForAsyncStorageFallback(data), cachedAt })
          : payload;
      await AsyncStorage.setItem(key, fallbackPayload);
    });
  } catch {
    // Best-effort offline cache write
  }
}

async function removeStudentCache(path: string, studentId?: string): Promise<void> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return;
    const key = buildCacheKey(sid, path);
    memoryCache.delete(key);
    etagCache.delete(key);
    await serializeKeyWrite(key, async () => {
      await deleteNativeCacheFile(sid, path);
      await AsyncStorage.removeItem(key).catch(() => undefined);
    });
  } catch {
    // ignore
  }
}

export async function clearStudentCacheForId(studentId: string): Promise<void> {
  if (!studentId) return;
  const prefix = `${STUDENT_CACHE_PREFIX}${studentId}:`;
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  for (const key of Array.from(etagCache.keys())) {
    if (key.startsWith(prefix)) etagCache.delete(key);
  }
  const dir = getNativeStudentCacheDir();
  if (dir) {
    try {
      const info = await FileSystem.getInfoAsync(dir);
      if (info.exists) {
        const files = await FileSystem.readDirectoryAsync(dir);
        const filePrefix = buildStudentFilePrefix(studentId);
        await Promise.all(
          files
            .filter((f) => f.startsWith(filePrefix))
            .map((f) => FileSystem.deleteAsync(`${dir}${f}`, { idempotent: true }).catch(() => undefined)),
        );
      }
    } catch {
      // ignore
    }
  }
  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove = keys.filter((k) => k.startsWith(prefix));
    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
  } catch {
    // ignore
  }
}

export async function patchStudentAvatarInCache(
  studentId: string,
  avatarId: string | null,
): Promise<void> {
  if (!studentId) return;
  const paths = ['/student/profile', '/student/dashboard'];
  await Promise.all(
    paths.map(async (path) => {
      try {
        const existing = await readStudentCache<any>(path, studentId);
        if (!existing?.data || typeof existing.data !== 'object') return;
        const patched = { ...existing.data };
        if (patched.student && typeof patched.student === 'object') {
          patched.student = { ...patched.student, avatarId };
        }
        if (patched.profile && typeof patched.profile === 'object') {
          patched.profile = { ...patched.profile, avatarId };
        }
        await writeStudentCache(path, patched, studentId, existing.cachedAt || undefined);
      } catch {
        // ignore best-effort cache patch
      }
    }),
  );
}

export async function patchStudentNoticesSeenInCache(
  studentId: string,
  seenNoticeIds: string[],
  markAllClear = false,
): Promise<void> {
  if (!studentId) return;
  const seenSet = new Set(seenNoticeIds.map((id) => String(id || '').trim()).filter(Boolean));
  const applyPatch = (data: any) => {
    if (!data || typeof data !== 'object' || !data.summary || typeof data.summary !== 'object') {
      return data;
    }
    const prevSummary = data.summary;
    let nextUnreadIds: string[];
    if (markAllClear) {
      nextUnreadIds = [];
    } else if (Array.isArray(prevSummary.unreadNoticeIds)) {
      nextUnreadIds = prevSummary.unreadNoticeIds
        .map((id: any) => String(id))
        .filter((id: string) => !seenSet.has(id));
    } else if (Array.isArray(prevSummary.activeNoticeIds)) {
      nextUnreadIds = prevSummary.activeNoticeIds
        .map((id: any) => String(id))
        .filter((id: string) => !seenSet.has(id));
    } else {
      nextUnreadIds = [];
    }

    return {
      ...data,
      summary: {
        ...prevSummary,
        noticesCount: nextUnreadIds.length,
        unreadNoticesCount: nextUnreadIds.length,
        unreadNoticeIds: nextUnreadIds,
      },
    };
  };

  try {
    const existing = await readStudentCache<any>('/student/dashboard', studentId);
    if (!existing?.data) return;
    const patched = applyPatch(existing.data);
    await writeStudentCache('/student/dashboard', patched, studentId, existing.cachedAt || undefined);
  } catch {
    // ignore best-effort cache patch
  }
}

export async function patchStudentNoticesDeletedInCache(
  studentId: string,
  deletedNoticeIds: string[],
): Promise<void> {
  if (!studentId || deletedNoticeIds.length === 0) return;
  const deletedSet = new Set(deletedNoticeIds.map((id) => String(id || '').trim()).filter(Boolean));
  if (deletedSet.size === 0) return;

  await Promise.all([
    (async () => {
      try {
        const existing = await readStudentCache<any>('/student/notices', studentId);
        if (!existing?.data || !Array.isArray(existing.data.notices)) return;
        const nextNotices = existing.data.notices.filter(
          (n: any) => !deletedSet.has(String(n?.id ?? '').trim()),
        );
        await writeStudentCache(
          '/student/notices',
          { ...existing.data, notices: nextNotices },
          studentId,
          existing.cachedAt || undefined,
        );
      } catch {
        // ignore best-effort cache patch
      }
    })(),
    (async () => {
      try {
        const existing = await readStudentCache<any>('/student/dashboard', studentId);
        if (!existing?.data || typeof existing.data !== 'object') return;
        const prev = existing.data;
        const prevSummary = prev.summary && typeof prev.summary === 'object' ? prev.summary : null;
        const nextRecent = Array.isArray(prev.recentNotices)
          ? prev.recentNotices.filter((n: any) => !deletedSet.has(String(n?.id ?? '').trim()))
          : prev.recentNotices;

        let nextSummary = prevSummary;
        if (prevSummary) {
          const nextActiveIds = Array.isArray(prevSummary.activeNoticeIds)
            ? prevSummary.activeNoticeIds
                .map((id: any) => String(id))
                .filter((id: string) => !deletedSet.has(id))
            : prevSummary.activeNoticeIds;
          const nextUnreadIds = Array.isArray(prevSummary.unreadNoticeIds)
            ? prevSummary.unreadNoticeIds
                .map((id: any) => String(id))
                .filter((id: string) => !deletedSet.has(id))
            : prevSummary.unreadNoticeIds;

          nextSummary = {
            ...prevSummary,
            ...(Array.isArray(nextActiveIds)
              ? { activeNoticeIds: nextActiveIds, totalNoticesCount: nextActiveIds.length }
              : {}),
            ...(Array.isArray(nextUnreadIds)
              ? {
                  unreadNoticeIds: nextUnreadIds,
                  unreadNoticesCount: nextUnreadIds.length,
                  noticesCount: nextUnreadIds.length,
                }
              : {}),
          };
        }

        await writeStudentCache(
          '/student/dashboard',
          { ...prev, summary: nextSummary, recentNotices: nextRecent },
          studentId,
          existing.cachedAt || undefined,
        );
      } catch {
        // ignore best-effort cache patch
      }
    })(),
  ]);
}

export async function clearAllStudentCaches(): Promise<void> {
  memoryCache.clear();
  etagCache.clear();
  inflightGets.clear();
  const dir = getNativeStudentCacheDir();
  if (dir) {
    try {
      await FileSystem.deleteAsync(dir, { idempotent: true });
      ensuredCacheDirPromise = null;
    } catch {
      // ignore
    }
  }
  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove = keys.filter((k) => k.startsWith(STUDENT_CACHE_PREFIX));
    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
  } catch {
    // ignore
  }
}

export async function studentApiFetch<T = any>(
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>,
  path: string,
  init?: RequestInit,
  options?: StudentFetchOptions,
): Promise<StudentApiResult<T>> {
  const method = (init?.method || 'GET').toUpperCase();
  const isLiveDownload = path.includes('/admit-cards/') && path.endsWith('/download');
  const canPersistCache = method === 'GET' && !isLiveDownload;
  const canFallbackToCache = canPersistCache && options?.requireLive !== true;
  const dedupeKey =
    method === 'GET' && !isLiveDownload && !init?.signal
      ? `${options?.studentId ?? activeStudentCacheId ?? 'anon'}:${path}:${options?.requireLive ? 'live' : 'std'}`
      : null;

  if (dedupeKey) {
    const inflight = inflightGets.get(dedupeKey);
    if (inflight) return inflight as Promise<StudentApiResult<T>>;
  }

  const run = async (): Promise<StudentApiResult<T>> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const resolvedSid = canPersistCache
        ? await resolveCurrentStudentId(options?.studentId)
        : null;
      const cacheKey = resolvedSid ? buildCacheKey(resolvedSid, path) : null;
      const storedEtag = cacheKey ? etagCache.get(cacheKey) : undefined;
      const hasCachedPayload = cacheKey ? memoryCache.has(cacheKey) : false;

      const mergedHeaders: Record<string, string> = {};
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((value, key) => {
            mergedHeaders[key] = value;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [key, value] of init.headers) {
            mergedHeaders[key] = value;
          }
        } else {
          Object.assign(mergedHeaders, init.headers as Record<string, string>);
        }
      }
      if (storedEtag && hasCachedPayload && !mergedHeaders['If-None-Match'] && !mergedHeaders['if-none-match']) {
        mergedHeaders['If-None-Match'] = storedEtag;
      }

      const res = await authenticatedFetch(path, {
        ...init,
        headers: mergedHeaders,
        signal: init?.signal ?? controller.signal,
      });

      if (res.status === 304 && canPersistCache) {
        const cached = await readStudentCache<T>(path, options?.studentId);
        if (cached) {
          const refreshedAt = new Date().toISOString();
          if (cacheKey) {
            memoryCache.set(cacheKey, {
              data: cached.data,
              cachedAt: refreshedAt,
              storedAtMs: Date.now(),
            });
          }
          return {
            ok: true,
            status: 200,
            data: cached.data,
            fromCache: false,
            cachedAt: refreshedAt,
          };
        }
      }

      const body: any = await res.json().catch(() => null);
      if (res.ok) {
        if (canPersistCache && body !== null) {
          const responseEtag = res.headers?.get?.('etag');
          if (cacheKey && responseEtag) {
            etagCache.set(cacheKey, responseEtag);
          }
          void writeStudentCache(path, body, options?.studentId);
        }
        return { ok: true, status: res.status, data: body as T, fromCache: false };
      }

      const code = typeof body?.error === 'string' ? body.error : undefined;
      const message =
        typeof body?.message === 'string'
          ? body.message
          : typeof body?.error === 'string'
            ? body.error
            : `Request failed (${res.status})`;

      if (res.status === 403 && (code === 'ACCESS_DISABLED' || code === 'FEE_PENDING')) {
        if (canPersistCache) void removeStudentCache(path, options?.studentId);
        return {
          ok: false,
          status: res.status,
          data: body as T | null,
          error: code,
          message,
          isAccessDisabled: code === 'ACCESS_DISABLED',
          isFeePending: code === 'FEE_PENDING',
        };
      }

      if (canFallbackToCache && res.status >= 500) {
        const cached = await readStudentCache<T>(path, options?.studentId);
        if (cached) {
          return { ok: true, status: 200, data: cached.data, fromCache: true, cachedAt: cached.cachedAt };
        }
      }

      return { ok: false, status: res.status, data: body as T | null, error: code, message };
    } catch (err: any) {
      if (canFallbackToCache) {
        const cached = await readStudentCache<T>(path, options?.studentId);
        if (cached) {
          return { ok: true, status: 200, data: cached.data, fromCache: true, cachedAt: cached.cachedAt };
        }
      }
      const friendlyFallback = isLiveDownload
        ? 'You are offline. Connect to the internet to download your admit card.'
        : method !== 'GET'
          ? OFFLINE_ACTION_TEXT
          : OFFLINE_NO_CACHE_TEXT;
      return {
        ok: false,
        status: 0,
        data: null,
        error: 'NETWORK_ERROR',
        message: sanitizeStudentErrorMessage(err, friendlyFallback),
      };
    } finally {
      clearTimeout(timeout);
    }
  };

  const promise = run();
  if (dedupeKey) {
    inflightGets.set(dedupeKey, promise);
    void promise.finally(() => {
      if (inflightGets.get(dedupeKey) === promise) {
        inflightGets.delete(dedupeKey);
      }
    });
  }
  return promise;
}

export function formatRupees(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}

export function formatClassLabel(className?: string | null, section?: string | null): string {
  const raw = String(className ?? '').trim();
  if (!raw) return '—';
  const base = /^class\s+/i.test(raw) ? raw : `Class ${raw}`;
  const sec = String(section ?? '').trim();
  return sec ? `${base} (${sec})` : base;
}

export function computeSubjectGrade(obtained: number, fullMarks: number, passed?: boolean): string {
  if (passed === false) return 'F';
  const pct = fullMarks > 0 ? (obtained / fullMarks) * 100 : 0;
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 30) return 'D';
  return 'F';
}
