import AsyncStorage from '@react-native-async-storage/async-storage';

const STUDENT_CACHE_PREFIX = '@student_portal_cache:';
const AUTH_USER_KEY = '@school_auth_user';
const REQUEST_TIMEOUT_MS = 25_000;

interface MemoryCacheEntry {
  data: any;
  cachedAt: string;
  storedAtMs: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();
const inflightGets = new Map<string, Promise<StudentApiResult<any>>>();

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
}

export const ACCESS_UNAVAILABLE_TEXT =
  'Access is currently unavailable. Please contact your school administration.';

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
    const raw = await AsyncStorage.getItem(key);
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
      return { data: parsed.data as T, cachedAt };
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

async function writeStudentCache(path: string, data: unknown, studentId?: string): Promise<void> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return;
    const key = buildCacheKey(sid, path);
    const cachedAt = new Date().toISOString();
    memoryCache.set(key, { data, cachedAt, storedAtMs: Date.now() });
    await AsyncStorage.setItem(
      key,
      JSON.stringify({ data, cachedAt }),
    );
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
    await AsyncStorage.removeItem(key);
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
        const key = buildCacheKey(studentId, path);
        const memHit = memoryCache.get(key);
        if (memHit?.data && typeof memHit.data === 'object') {
          const patched = { ...memHit.data };
          if (patched.student && typeof patched.student === 'object') {
            patched.student = { ...patched.student, avatarId };
          }
          if (patched.profile && typeof patched.profile === 'object') {
            patched.profile = { ...patched.profile, avatarId };
          }
          memoryCache.set(key, { ...memHit, data: patched });
        }
        const raw = await AsyncStorage.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed?.data || typeof parsed.data !== 'object') return;
        if (parsed.data.student && typeof parsed.data.student === 'object') {
          parsed.data.student = { ...parsed.data.student, avatarId };
        }
        if (parsed.data.profile && typeof parsed.data.profile === 'object') {
          parsed.data.profile = { ...parsed.data.profile, avatarId };
        }
        await AsyncStorage.setItem(key, JSON.stringify(parsed));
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
    const key = buildCacheKey(studentId, '/student/dashboard');
    const memHit = memoryCache.get(key);
    if (memHit?.data) {
      memoryCache.set(key, { ...memHit, data: applyPatch(memHit.data) });
    }
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed?.data) return;
    parsed.data = applyPatch(parsed.data);
    await AsyncStorage.setItem(key, JSON.stringify(parsed));
  } catch {
    // ignore best-effort cache patch
  }
}

export async function clearAllStudentCaches(): Promise<void> {
  memoryCache.clear();
  inflightGets.clear();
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
  const canCache = method === 'GET' && !isLiveDownload && options?.allowCache !== false;
  const dedupeKey =
    method === 'GET' && !isLiveDownload && !init?.signal
      ? `${options?.studentId ?? activeStudentCacheId ?? 'anon'}:${path}:${options?.allowCache === false ? 'live' : 'std'}`
      : null;

  if (dedupeKey) {
    const inflight = inflightGets.get(dedupeKey);
    if (inflight) return inflight as Promise<StudentApiResult<T>>;
  }

  const run = async (): Promise<StudentApiResult<T>> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await authenticatedFetch(path, {
        ...init,
        signal: init?.signal ?? controller.signal,
      });
      const body: any = await res.json().catch(() => null);
      if (res.ok) {
        if (canCache && body !== null) {
          void writeStudentCache(path, body, options?.studentId);
        } else if (method === 'GET' && !isLiveDownload && body !== null) {
          // Even when allowCache is false (forced live refresh), update cache with fresh server response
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
        if (method === 'GET' && !isLiveDownload) void removeStudentCache(path, options?.studentId);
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

      if (canCache && res.status >= 500) {
        const cached = await readStudentCache<T>(path, options?.studentId);
        if (cached) {
          return { ok: true, status: 200, data: cached.data, fromCache: true, cachedAt: cached.cachedAt };
        }
      }

      return { ok: false, status: res.status, data: body as T | null, error: code, message };
    } catch (err: any) {
      if (canCache) {
        const cached = await readStudentCache<T>(path, options?.studentId);
        if (cached) {
          return { ok: true, status: 200, data: cached.data, fromCache: true, cachedAt: cached.cachedAt };
        }
      }
      return {
        ok: false,
        status: 0,
        data: null,
        error: 'NETWORK_ERROR',
        message: err?.message || 'You appear to be offline and no previously saved data is available yet.',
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
