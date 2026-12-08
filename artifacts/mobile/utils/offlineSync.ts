import AsyncStorage from '@react-native-async-storage/async-storage';

// ─── Storage Keys (partitioned to stay well under Android 2MB SQLite row limit) ──
const CACHE_PREFIX = '@school_offline_cache_v1_';
const CACHE_META_KEY = `${CACHE_PREFIX}meta`;
const CACHE_SLICE_KEYS = {
  core: `${CACHE_PREFIX}core`,
  students: `${CACHE_PREFIX}students`,
  attendance: `${CACHE_PREFIX}attendance`,
  exams: `${CACHE_PREFIX}exams`,
  fees: `${CACHE_PREFIX}fees`,
  finance: `${CACHE_PREFIX}finance`,
  teacher: `${CACHE_PREFIX}teacher`,
} as const;

export const OFFLINE_QUEUE_KEY = '@school_offline_queue_v1';

const MAX_SLICE_BYTES = 1_400_000; // Safe margin below Android 2MB CursorWindow limit
const SYNC_REQUEST_TIMEOUT_MS = 12_000;
const PING_TIMEOUT_MS = 5_000;

export interface OfflineMutation {
  id: string;
  method: 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  allowNotFound?: boolean;
  requiresAuth?: boolean;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

export interface OfflineCacheMeta {
  savedAt: string;
  lastSyncedAt: string | null;
}

export interface FlushQueueResult {
  online: boolean;
  syncedCount: number;
  remainingCount: number;
}

// ─── Network Error Classification ─────────────────────────────────────────────
export function isOfflineNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && error !== null) {
    const maybeStatus = (error as { status?: number }).status;
    if (typeof maybeStatus === 'number') {
      // 502/503/504 are transient server/gateway outages; 4xx are real server rejections
      return maybeStatus === 502 || maybeStatus === 503 || maybeStatus === 504;
    }
    const name = String((error as { name?: string }).name ?? '');
    if (name === 'AbortError' || name === 'TimeoutError') return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();

  // Explicit 4xx HTTP errors from our API helpers are server rejections, NOT offline
  if (/failed:\s*4\d\d\b/.test(lower)) return false;
  if (/failed:\s*(502|503|504)\b/.test(lower)) return true;

  return (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('offline') ||
    lower.includes('internet connection') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('socket') ||
    lower.includes('cannot connect')
  );
}

// ─── Partitioned Local AppState Cache ─────────────────────────────────────────
function stripLargeDataUrls<T>(items: T[]): T[] {
  if (!Array.isArray(items)) return items;
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy = { ...(item as Record<string, unknown>) };
    for (const key of ['photo', 'documentBase64']) {
      const val = copy[key];
      if (typeof val === 'string' && val.length > 30_000) {
        delete copy[key];
      }
    }
    return copy as T;
  });
}

function safeSerializeSlice(value: unknown, fallbackShrink?: () => unknown): string {
  const json = JSON.stringify(value);
  if (json.length <= MAX_SLICE_BYTES || !fallbackShrink) {
    return json;
  }
  return JSON.stringify(fallbackShrink());
}

export async function saveCachedAppState(
  state: Record<string, any>,
  lastSyncedAt?: string | null,
): Promise<void> {
  try {
    const existingMetaRaw = await AsyncStorage.getItem(CACHE_META_KEY);
    let prevSyncedAt: string | null = null;
    if (existingMetaRaw) {
      try {
        prevSyncedAt = (JSON.parse(existingMetaRaw) as OfflineCacheMeta).lastSyncedAt ?? null;
      } catch {
        prevSyncedAt = null;
      }
    }

    const meta: OfflineCacheMeta = {
      savedAt: new Date().toISOString(),
      lastSyncedAt: lastSyncedAt === undefined ? prevSyncedAt : lastSyncedAt,
    };

    const coreSlice = {
      classes: state.classes ?? [],
      sections: state.sections ?? [],
      teachers: state.teachers ?? [],
      subjects: state.subjects ?? [],
      feeTypes: state.feeTypes ?? [],
      classAbsentLimits: state.classAbsentLimits ?? {},
      documentBranding: state.documentBranding ?? null,
      studentAttendanceHolidaySettings: state.studentAttendanceHolidaySettings ?? null,
      teacherAttendanceSettings: state.teacherAttendanceSettings ?? null,
    };

    const studentsSlice = {
      students: state.students ?? [],
      alumni: state.alumni ?? [],
      promotionRecords: state.promotionRecords ?? [],
      inactivationRequests: state.inactivationRequests ?? [],
    };

    const attendanceSlice = {
      attendanceRecords: state.attendanceRecords ?? [],
    };

    const examsSlice = {
      exams: state.exams ?? [],
      examResults: state.examResults ?? [],
      markSubmissions: state.markSubmissions ?? [],
      markAuditLog: state.markAuditLog ?? [],
    };

    const feesSlice = {
      feeRecords: state.feeRecords ?? [],
    };

    const financeSlice = {
      expenses: state.expenses ?? [],
      salaryRecords: state.salaryRecords ?? [],
    };

    const teacherSlice = {
      teacherAttendanceRecords: state.teacherAttendanceRecords ?? [],
      teacherLeaves: state.teacherLeaves ?? [],
      teacherHolidays: state.teacherHolidays ?? [],
    };

    await AsyncStorage.multiSet([
      [CACHE_META_KEY, JSON.stringify(meta)],
      [
        CACHE_SLICE_KEYS.core,
        safeSerializeSlice(coreSlice, () => ({
          ...coreSlice,
          teachers: stripLargeDataUrls(coreSlice.teachers),
        })),
      ],
      [
        CACHE_SLICE_KEYS.students,
        safeSerializeSlice(studentsSlice, () => ({
          ...studentsSlice,
          students: stripLargeDataUrls(studentsSlice.students),
          alumni: stripLargeDataUrls(studentsSlice.alumni),
          inactivationRequests: stripLargeDataUrls(studentsSlice.inactivationRequests),
        })),
      ],
      [CACHE_SLICE_KEYS.attendance, JSON.stringify(attendanceSlice)],
      [CACHE_SLICE_KEYS.exams, JSON.stringify(examsSlice)],
      [CACHE_SLICE_KEYS.fees, JSON.stringify(feesSlice)],
      [CACHE_SLICE_KEYS.finance, JSON.stringify(financeSlice)],
      [CACHE_SLICE_KEYS.teacher, JSON.stringify(teacherSlice)],
    ]);
  } catch (error) {
    console.warn('[OfflineSync] Failed to save local cache:', error);
  }
}

export async function loadCachedAppState<T extends Record<string, any>>(
  defaultState: T,
): Promise<{ state: T; meta: OfflineCacheMeta } | null> {
  try {
    const keys = [CACHE_META_KEY, ...Object.values(CACHE_SLICE_KEYS)];
    const entries = await AsyncStorage.multiGet(keys);
    const map = new Map<string, string | null>(entries);
    const metaRaw = map.get(CACHE_META_KEY);
    if (!metaRaw) return null;

    const meta = JSON.parse(metaRaw) as OfflineCacheMeta;
    const parseSlice = (key: string): Record<string, any> => {
      const raw = map.get(key);
      if (!raw) return {};
      try {
        return JSON.parse(raw) as Record<string, any>;
      } catch {
        return {};
      }
    };

    const core = parseSlice(CACHE_SLICE_KEYS.core);
    const students = parseSlice(CACHE_SLICE_KEYS.students);
    const attendance = parseSlice(CACHE_SLICE_KEYS.attendance);
    const exams = parseSlice(CACHE_SLICE_KEYS.exams);
    const fees = parseSlice(CACHE_SLICE_KEYS.fees);
    const finance = parseSlice(CACHE_SLICE_KEYS.finance);
    const teacher = parseSlice(CACHE_SLICE_KEYS.teacher);

    const merged: T = {
      ...defaultState,
      ...core,
      ...students,
      ...attendance,
      ...exams,
      ...fees,
      ...finance,
      ...teacher,
      documentBranding: core.documentBranding ?? defaultState.documentBranding,
      studentAttendanceHolidaySettings:
        core.studentAttendanceHolidaySettings ?? defaultState.studentAttendanceHolidaySettings,
      teacherAttendanceSettings:
        core.teacherAttendanceSettings ?? defaultState.teacherAttendanceSettings,
    };

    return { state: merged, meta };
  } catch (error) {
    console.warn('[OfflineSync] Failed to load local cache:', error);
    return null;
  }
}

export async function clearCachedAppState(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([
      CACHE_META_KEY,
      ...Object.values(CACHE_SLICE_KEYS),
    ]);
  } catch {
    // Ignore storage clear errors
  }
}

// ─── Persistent FIFO Offline Write Queue ──────────────────────────────────────
let queueOpChain: Promise<unknown> = Promise.resolve();

function serializeQueueOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueOpChain.then(fn, fn);
  queueOpChain = next.then(() => undefined, () => undefined);
  return next;
}

export async function loadOfflineQueue(): Promise<OfflineMutation[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

async function persistOfflineQueue(queue: OfflineMutation[]): Promise<void> {
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export async function enqueueOfflineMutation(
  mutation: Omit<OfflineMutation, 'id' | 'createdAt' | 'attempts'>,
): Promise<OfflineMutation[]> {
  return serializeQueueOp(async () => {
    const queue = await loadOfflineQueue();
    const entry: OfflineMutation = {
      ...mutation,
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      attempts: 0,
    };
    const nextQueue = [...queue, entry];
    await persistOfflineQueue(nextQueue);
    return nextQueue;
  });
}

export async function clearOfflineQueue(): Promise<void> {
  return serializeQueueOp(async () => {
    await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY);
  });
}

export async function checkServerReachable(apiBase: string): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBase}/api/db-connections/active`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function flushOfflineQueue(options: {
  apiBase: string;
  authToken?: string | null;
}): Promise<FlushQueueResult> {
  return serializeQueueOp(async () => {
    const queue = await loadOfflineQueue();
    if (queue.length === 0) {
      return { online: true, syncedCount: 0, remainingCount: 0 };
    }

    let syncedCount = 0;
    const remaining: OfflineMutation[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), SYNC_REQUEST_TIMEOUT_MS);

      try {
        const headers: Record<string, string> = {};
        if (item.body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }
        if (item.requiresAuth && options.authToken) {
          headers.Authorization = `Bearer ${options.authToken}`;
        }

        const res = await fetch(`${options.apiBase}/api${item.path}`, {
          method: item.method,
          headers,
          ...(item.body !== undefined ? { body: JSON.stringify(item.body) } : {}),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (res.ok) {
          syncedCount += 1;
          continue;
        }

        // Treat already-deleted 404 or already-created 409 as resolved idempotently
        if (
          (item.method === 'DELETE' && res.status === 404 && item.allowNotFound !== false) ||
          res.status === 409
        ) {
          syncedCount += 1;
          continue;
        }

        // Transient server error -> keep this item and everything after it for retry
        if (res.status >= 500) {
          remaining.push(
            { ...item, attempts: item.attempts + 1, lastError: `HTTP ${res.status}` },
            ...queue.slice(i + 1),
          );
          await persistOfflineQueue(remaining);
          return { online: false, syncedCount, remainingCount: remaining.length };
        }

        // Unrecoverable 4xx (e.g. validation / record removed on server) -> log and drop so queue doesn't jam
        console.warn(`[OfflineSync] Dropping rejected mutation ${item.method} ${item.path} (${res.status})`);
        continue;
      } catch (error) {
        clearTimeout(timeoutId);
        // Network unreachable / timeout -> preserve FIFO order and retry later
        remaining.push(
          {
            ...item,
            attempts: item.attempts + 1,
            lastError: error instanceof Error ? error.message : 'Network error',
          },
          ...queue.slice(i + 1),
        );
        await persistOfflineQueue(remaining);
        return { online: false, syncedCount, remainingCount: remaining.length };
      }
    }

    await persistOfflineQueue(remaining);
    return { online: true, syncedCount, remainingCount: remaining.length };
  });
}
