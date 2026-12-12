import AsyncStorage from '@react-native-async-storage/async-storage';

const STUDENT_CACHE_PREFIX = '@student_portal_cache:';
const AUTH_USER_KEY = '@school_auth_user';
const REQUEST_TIMEOUT_MS = 25_000;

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
    if (parsed?.role === 'student' && parsed?.id) return String(parsed.id);
  } catch {
    // ignore malformed storage
  }
  return null;
}

function buildCacheKey(studentId: string, path: string): string {
  return `${STUDENT_CACHE_PREFIX}${studentId}:${path}`;
}

export async function readStudentCache<T = any>(
  path: string,
  studentId?: string,
): Promise<{ data: T; cachedAt: string } | null> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return null;
    const raw = await AsyncStorage.getItem(buildCacheKey(sid, path));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.data !== undefined) {
      return { data: parsed.data as T, cachedAt: String(parsed.cachedAt || '') };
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
    await AsyncStorage.setItem(
      buildCacheKey(sid, path),
      JSON.stringify({ data, cachedAt: new Date().toISOString() }),
    );
  } catch {
    // Best-effort offline cache write
  }
}

async function removeStudentCache(path: string, studentId?: string): Promise<void> {
  try {
    const sid = await resolveCurrentStudentId(studentId);
    if (!sid) return;
    await AsyncStorage.removeItem(buildCacheKey(sid, path));
  } catch {
    // ignore
  }
}

export async function clearStudentCacheForId(studentId: string): Promise<void> {
  if (!studentId) return;
  try {
    const prefix = `${STUDENT_CACHE_PREFIX}${studentId}:`;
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

export async function clearAllStudentCaches(): Promise<void> {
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
      if (canCache) void removeStudentCache(path, options?.studentId);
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
