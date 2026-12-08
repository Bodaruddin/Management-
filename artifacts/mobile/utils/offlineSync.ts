import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

// ─── Storage Locations ────────────────────────────────────────────────────────
// On Android, AsyncStorage uses SQLite with a 2 MB CursorWindow limit per
// multiGet and a 6 MB default total database size cap — which silently fails
// once school records include student/teacher photos or branding signatures.
// On native (Android/iOS), we store the cache and offline queue as atomic JSON
// files in FileSystem.documentDirectory (no 2 MB / 6 MB SQLite cap), with
// single-key AsyncStorage fallback for Web and legacy migration.
const CACHE_META_KEY = '@school_offline_cache_v1_meta';
const CACHE_SLICE_KEYS = {
  core: '@school_offline_cache_v1_core',
  students: '@school_offline_cache_v1_students',
  attendance: '@school_offline_cache_v1_attendance',
  exams: '@school_offline_cache_v1_exams',
  fees: '@school_offline_cache_v1_fees',
  finance: '@school_offline_cache_v1_finance',
  teacher: '@school_offline_cache_v1_teacher',
} as const;

export const OFFLINE_QUEUE_KEY = '@school_offline_queue_v1';

const CACHE_FILE_NAME = 'school_offline_cache_v2.json';
const CACHE_TMP_FILE_NAME = 'school_offline_cache_v2.tmp.json';
const QUEUE_FILE_NAME = 'school_offline_queue_v2.json';
const QUEUE_TMP_FILE_NAME = 'school_offline_queue_v2.tmp.json';

const MAX_ASYNC_SLICE_BYTES = 800_000; // Keep Web/AsyncStorage fallback slices safely under 1 MB
const SYNC_REQUEST_TIMEOUT_MS = 20_000;
const PING_TIMEOUT_MS = 8_000;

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

interface NativeCachePayload {
  meta: OfflineCacheMeta;
  state: Record<string, any>;
}

function getNativeDocDir(): string | null {
  if (Platform.OS === 'web') return null;
  const dir = FileSystem.documentDirectory;
  return typeof dir === 'string' && dir.length > 0 ? dir : null;
}

async function writeFileAtomic(fileName: string, tmpFileName: string, content: string): Promise<boolean> {
  const dir = getNativeDocDir();
  if (!dir) return false;
  const targetUri = `${dir}${fileName}`;
  const tmpUri = `${dir}${tmpFileName}`;
  await FileSystem.writeAsStringAsync(tmpUri, content);
  await FileSystem.deleteAsync(targetUri, { idempotent: true });
  await FileSystem.moveAsync({ from: tmpUri, to: targetUri });
  return true;
}

async function readNativeFile(fileName: string): Promise<string | null> {
  const dir = getNativeDocDir();
  if (!dir) return null;
  const targetUri = `${dir}${fileName}`;
  const info = await FileSystem.getInfoAsync(targetUri);
  if (!info.exists) return null;
  return FileSystem.readAsStringAsync(targetUri);
}

// ─── Meaningful State Guard ───────────────────────────────────────────────────
const STATE_COLLECTION_KEYS = [
  'classes',
  'sections',
  'students',
  'teachers',
  'subjects',
  'feeTypes',
  'attendanceRecords',
  'exams',
  'examResults',
  'feeRecords',
  'expenses',
  'salaryRecords',
  'promotionRecords',
  'markSubmissions',
  'inactivationRequests',
  'alumni',
  'teacherAttendanceRecords',
  'teacherLeaves',
  'teacherHolidays',
] as const;

export function hasMeaningfulAppState(state: Record<string, any> | null | undefined): boolean {
  if (!state || typeof state !== 'object') return false;
  for (const key of STATE_COLLECTION_KEYS) {
    const val = state[key];
    if (Array.isArray(val) && val.length > 0) return true;
  }
  return false;
}

// ─── Network Error Classification ─────────────────────────────────────────────
export function isOfflineNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true;
  if (typeof error === 'object') {
    const maybeStatus = (error as { status?: number }).status;
    if (typeof maybeStatus === 'number') {
      if (maybeStatus >= 400 && maybeStatus < 500) return false;
      return maybeStatus === 0 || maybeStatus >= 500;
    }
    const name = String((error as { name?: string }).name ?? '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();

  // Explicit 4xx HTTP errors from our API helpers are server rejections, NOT offline
  if (/failed:\s*4\d\d\b/.test(lower)) return false;
  if (/failed:\s*5\d\d\b/.test(lower)) return true;

  return (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('load failed') ||
    lower.includes('offline') ||
    lower.includes('internet') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('eai_again') ||
    lower.includes('enetunreach') ||
    lower.includes('ehostunreach') ||
    lower.includes('socket') ||
    lower.includes('cannot connect') ||
    lower.includes('unable to resolve host') ||
    lower.includes('no address associated') ||
    lower.includes('failed to connect') ||
    lower.includes('connection refused') ||
    lower.includes('connection reset') ||
    lower.includes('connection abort') ||
    lower.includes('unreachable') ||
    lower.includes('java.net.') ||
    lower.includes('nsurlerror')
  );
}

// ─── Serialized Cache & Queue Operations ──────────────────────────────────────
let cacheOpChain: Promise<unknown> = Promise.resolve();
function serializeCacheOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = cacheOpChain.then(fn, fn);
  cacheOpChain = next.then(() => undefined, () => undefined);
  return next;
}

let queueOpChain: Promise<unknown> = Promise.resolve();
function serializeQueueOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueOpChain.then(fn, fn);
  queueOpChain = next.then(() => undefined, () => undefined);
  return next;
}

function stripLargeDataUrls<T>(items: T[]): T[] {
  if (!Array.isArray(items)) return items;
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy = { ...(item as Record<string, unknown>) };
    for (const key of ['photo', 'documentBase64']) {
      const val = copy[key];
      if (typeof val === 'string' && val.length > 20_000) {
        delete copy[key];
      }
    }
    return copy as T;
  });
}

function stripLargeBranding(branding: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!branding || typeof branding !== 'object') return null;
  const copy = { ...branding };
  for (const key of Object.keys(copy)) {
    const val = copy[key];
    if (typeof val === 'string' && val.length > 40_000) {
      copy[key] = null;
    }
  }
  return copy;
}

function safeSerializeSlice(value: unknown, fallbackShrink?: () => unknown): string {
  const json = JSON.stringify(value);
  if (json.length <= MAX_ASYNC_SLICE_BYTES || !fallbackShrink) {
    return json;
  }
  return JSON.stringify(fallbackShrink());
}

async function readExistingMeta(): Promise<OfflineCacheMeta | null> {
  try {
    const nativeRaw = await readNativeFile(CACHE_FILE_NAME);
    if (nativeRaw) {
      const parsed = JSON.parse(nativeRaw) as Partial<NativeCachePayload>;
      if (parsed?.meta) return parsed.meta;
    }
  } catch {
    // Ignore native meta read failure
  }
  try {
    const raw = await AsyncStorage.getItem(CACHE_META_KEY);
    return raw ? (JSON.parse(raw) as OfflineCacheMeta) : null;
  } catch {
    return null;
  }
}

export async function saveCachedAppState(
  state: Record<string, any>,
  lastSyncedAt?: string | null,
  options?: { allowEmpty?: boolean },
): Promise<void> {
  return serializeCacheOp(async () => {
    try {
      // Never wipe an existing local cache with an empty initial DEFAULT_STATE
      if (!options?.allowEmpty && !hasMeaningfulAppState(state)) {
        return;
      }

      const existingMeta = await readExistingMeta();
      const meta: OfflineCacheMeta = {
        savedAt: new Date().toISOString(),
        lastSyncedAt: lastSyncedAt === undefined ? (existingMeta?.lastSyncedAt ?? null) : lastSyncedAt,
      };

      // Primary path on Android/iOS: atomic JSON file in app documentDirectory
      // (no 2 MB CursorWindow or 6 MB AsyncStorage SQLite cap).
      if (getNativeDocDir()) {
        try {
          const payload: NativeCachePayload = { meta, state };
          const wrote = await writeFileAtomic(
            CACHE_FILE_NAME,
            CACHE_TMP_FILE_NAME,
            JSON.stringify(payload),
          );
          if (wrote) return;
        } catch (nativeErr) {
          console.warn('[OfflineSync] Native file cache write failed, falling back to AsyncStorage:', nativeErr);
        }
      }

      // Fallback path (Web or if documentDirectory unavailable):
      // Write slices individually so no single SQLite transaction/row blows up.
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
      const attendanceSlice = { attendanceRecords: state.attendanceRecords ?? [] };
      const examsSlice = {
        exams: state.exams ?? [],
        examResults: state.examResults ?? [],
        markSubmissions: state.markSubmissions ?? [],
        markAuditLog: state.markAuditLog ?? [],
      };
      const feesSlice = { feeRecords: state.feeRecords ?? [] };
      const financeSlice = {
        expenses: state.expenses ?? [],
        salaryRecords: state.salaryRecords ?? [],
      };
      const teacherSlice = {
        teacherAttendanceRecords: state.teacherAttendanceRecords ?? [],
        teacherLeaves: state.teacherLeaves ?? [],
        teacherHolidays: state.teacherHolidays ?? [],
      };

      const entries: Array<[string, string]> = [
        [CACHE_META_KEY, JSON.stringify(meta)],
        [
          CACHE_SLICE_KEYS.core,
          safeSerializeSlice(coreSlice, () => ({
            ...coreSlice,
            teachers: stripLargeDataUrls(coreSlice.teachers),
            documentBranding: stripLargeBranding(coreSlice.documentBranding),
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
      ];

      for (const [key, val] of entries) {
        await AsyncStorage.setItem(key, val);
      }
    } catch (error) {
      console.warn('[OfflineSync] Failed to save local cache:', error);
    }
  });
}

export async function loadCachedAppState<T extends Record<string, any>>(
  defaultState: T,
): Promise<{ state: T; meta: OfflineCacheMeta } | null> {
  // 1. Primary path on Android/iOS: read full JSON file directly from documentDirectory
  if (getNativeDocDir()) {
    try {
      const raw = await readNativeFile(CACHE_FILE_NAME);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<NativeCachePayload>;
        if (parsed?.state && typeof parsed.state === 'object' && hasMeaningfulAppState(parsed.state)) {
          const merged: T = {
            ...defaultState,
            ...parsed.state,
            documentBranding: parsed.state.documentBranding ?? defaultState.documentBranding,
            studentAttendanceHolidaySettings:
              parsed.state.studentAttendanceHolidaySettings ?? defaultState.studentAttendanceHolidaySettings,
            teacherAttendanceSettings:
              parsed.state.teacherAttendanceSettings ?? defaultState.teacherAttendanceSettings,
          };
          const meta: OfflineCacheMeta = parsed.meta ?? {
            savedAt: new Date().toISOString(),
            lastSyncedAt: null,
          };
          return { state: merged, meta };
        }
      }
    } catch (nativeErr) {
      console.warn('[OfflineSync] Native file cache read failed, trying AsyncStorage fallback:', nativeErr);
    }
  }

  // 2. Fallback / migration path: read each AsyncStorage key ONE AT A TIME
  // (never multiGet across all slices, which trips Android's 2 MB CursorWindow).
  try {
    const metaRaw = await AsyncStorage.getItem(CACHE_META_KEY);
    if (!metaRaw) return null;

    const meta = JSON.parse(metaRaw) as OfflineCacheMeta;
    const readSlice = async (key: string): Promise<Record<string, any>> => {
      try {
        const raw = await AsyncStorage.getItem(key);
        return raw ? (JSON.parse(raw) as Record<string, any>) : {};
      } catch {
        return {};
      }
    };

    const core = await readSlice(CACHE_SLICE_KEYS.core);
    const students = await readSlice(CACHE_SLICE_KEYS.students);
    const attendance = await readSlice(CACHE_SLICE_KEYS.attendance);
    const exams = await readSlice(CACHE_SLICE_KEYS.exams);
    const fees = await readSlice(CACHE_SLICE_KEYS.fees);
    const finance = await readSlice(CACHE_SLICE_KEYS.finance);
    const teacher = await readSlice(CACHE_SLICE_KEYS.teacher);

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

    if (!hasMeaningfulAppState(merged)) {
      return null;
    }

    return { state: merged, meta };
  } catch (error) {
    console.warn('[OfflineSync] Failed to load local cache:', error);
    return null;
  }
}

export async function clearCachedAppState(): Promise<void> {
  return serializeCacheOp(async () => {
    try {
      const dir = getNativeDocDir();
      if (dir) {
        await FileSystem.deleteAsync(`${dir}${CACHE_FILE_NAME}`, { idempotent: true });
        await FileSystem.deleteAsync(`${dir}${CACHE_TMP_FILE_NAME}`, { idempotent: true });
      }
      await AsyncStorage.multiRemove([
        CACHE_META_KEY,
        ...Object.values(CACHE_SLICE_KEYS),
      ]);
    } catch {
      // Ignore storage clear errors
    }
  });
}

// ─── Persistent FIFO Offline Write Queue ──────────────────────────────────────
export async function loadOfflineQueue(): Promise<OfflineMutation[]> {
  if (getNativeDocDir()) {
    try {
      const raw = await readNativeFile(QUEUE_FILE_NAME);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as OfflineMutation[];
      }
    } catch {
      // Fall through to AsyncStorage migration check
    }
  }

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
  const serialized = JSON.stringify(queue);
  if (getNativeDocDir()) {
    try {
      const wrote = await writeFileAtomic(QUEUE_FILE_NAME, QUEUE_TMP_FILE_NAME, serialized);
      if (wrote) {
        // Keep legacy key clean once migrated to native file storage
        await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY).catch(() => undefined);
        return;
      }
    } catch (nativeErr) {
      console.warn('[OfflineSync] Native queue write failed, falling back to AsyncStorage:', nativeErr);
    }
  }
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, serialized);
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
    const dir = getNativeDocDir();
    if (dir) {
      await FileSystem.deleteAsync(`${dir}${QUEUE_FILE_NAME}`, { idempotent: true }).catch(() => undefined);
      await FileSystem.deleteAsync(`${dir}${QUEUE_TMP_FILE_NAME}`, { idempotent: true }).catch(() => undefined);
    }
    await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY).catch(() => undefined);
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
