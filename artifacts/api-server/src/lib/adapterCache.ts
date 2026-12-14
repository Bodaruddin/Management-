/**
 * Write-through TTL cache wrapper around DataAdapter.
 *
 * Eliminates repeated Supabase round trips for read-heavy tables, per-student
 * portal reads, settings blobs, and bootstrap queries while guaranteeing
 * immediate write-through invalidation on every mutation.
 *
 * Also feeds privacy-safe hit/miss counters into egressMonitor so admins can
 * measure real cache hit ratios via GET /api/admin/egress-metrics.
 */
import type { DataAdapter } from "./adapter.js";
import { recordDbAccess } from "./egressMonitor.js";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const SETTINGS_TTL_MS = 10 * 60_000;
const VOLATILE_SETTINGS_TTL_MS = 5 * 60_000;
const ENTITY_LIST_TTL_MS = 5 * 60_000;
const VOLATILE_LIST_TTL_MS = 3 * 60_000;
const SINGLE_ROW_TTL_MS = 3 * 60_000;
const STUDENT_PORTAL_ROW_TTL_MS = 2 * 60_000;
const ALUMNI_SYNC_COOLDOWN_MS = 15 * 60_000;
const MAX_SETTINGS_ENTRIES = 160;
const MAX_ROW_ENTRIES = 400;
const MAX_FILTERED_LIST_ENTRIES = 64;

// All app_settings writes go through appSettings.set(), which immediately
// updates the cache. Moderate 5-minute TTL on faster-moving settings prevents
// 1,440/day scheduler/poll re-reads while remaining safe across restarts.
const VOLATILE_SETTING_KEYS = new Set([
  "student_manual_fee_payments",
  "student_razorpay_fee_orders",
  "student_school_notices",
  "student_notice_read_state",
  "student_notice_deleted_state",
]);

function isUncachedSettingKey(key: string): boolean {
  return key.startsWith("student_portal_material_pdf_") && key.includes("_c");
}

function ttlForSettingKey(key: string): number {
  return VOLATILE_SETTING_KEYS.has(key) ? VOLATILE_SETTINGS_TTL_MS : SETTINGS_TTL_MS;
}

function hasFilterOptions(opts?: Record<string, unknown>): boolean {
  if (!opts) return false;
  return Object.values(opts).some((value) => value !== undefined && value !== null && value !== "");
}

function buildFilterCacheKey(opts?: Record<string, unknown>): string | null {
  if (!opts || !hasFilterOptions(opts)) return "__all__";
  // Do not cache incremental `?since=` queries (each timestamp is unique).
  if (opts.updatedSince) return null;
  const entries = Object.entries(opts)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

function setBounded<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number, maxSize: number) {
  if (map.size >= maxSize && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function withAdapterCache(adapter: DataAdapter): DataAdapter {
  const settingsCache = new Map<string, CacheEntry<any | null>>();
  const settingsInFlight = new Map<string, Promise<any | null>>();

  const studentByIdCache = new Map<string, CacheEntry<any | null>>();
  const studentByIdInFlight = new Map<string, Promise<any | null>>();
  const studentsListCache = new Map<string, CacheEntry<any[]>>();
  const studentsListInFlight = new Map<string, Promise<any[]>>();

  const teacherByIdCache = new Map<string, CacheEntry<any | null>>();
  let teachersFullEntry: CacheEntry<any[]> | null = null;
  let teachersFullInFlight: Promise<any[]> | null = null;
  let teachersLiteEntry: CacheEntry<any[]> | null = null;
  let teachersLiteInFlight: Promise<any[]> | null = null;

  let examsEntry: CacheEntry<any[]> | null = null;
  let examsInFlight: Promise<any[]> | null = null;

  let feeTypesEntry: CacheEntry<any[]> | null = null;
  let feeTypesInFlight: Promise<any[]> | null = null;

  let classesEntry: CacheEntry<string[]> | null = null;
  let classesInFlight: Promise<string[]> | null = null;

  let sectionsEntry: CacheEntry<string[]> | null = null;
  let sectionsInFlight: Promise<string[]> | null = null;

  let subjectsEntry: CacheEntry<string[]> | null = null;
  let subjectsInFlight: Promise<string[]> | null = null;

  let teacherHolidaysEntry: CacheEntry<any[]> | null = null;
  let teacherHolidaysInFlight: Promise<any[]> | null = null;

  // Bounded write-through caches for high-volume operational tables
  const attendanceListCache = new Map<string, CacheEntry<any[]>>();
  const attendanceListInFlight = new Map<string, Promise<any[]>>();
  const attendanceByStudentCache = new Map<string, CacheEntry<any[]>>();
  const attendanceByStudentInFlight = new Map<string, Promise<any[]>>();
  const attendanceSummaryCache = new Map<string, CacheEntry<{
    present: number;
    absent: number;
    holiday: number;
    leave: number;
    totalClasses: number;
  }>>();
  const attendanceSummaryInFlight = new Map<string, Promise<{
    present: number;
    absent: number;
    holiday: number;
    leave: number;
    totalClasses: number;
  }>>();

  const feeRecordsListCache = new Map<string, CacheEntry<any[]>>();
  const feeRecordsListInFlight = new Map<string, Promise<any[]>>();
  const feeRecordsByStudentCache = new Map<string, CacheEntry<any[]>>();
  const feeRecordsByStudentInFlight = new Map<string, Promise<any[]>>();

  const examResultsListCache = new Map<string, CacheEntry<any[]>>();
  const examResultsListInFlight = new Map<string, Promise<any[]>>();
  const examResultsByStudentCache = new Map<string, CacheEntry<any[]>>();
  const examResultsByStudentInFlight = new Map<string, Promise<any[]>>();
  const examResultsByExamCache = new Map<string, CacheEntry<any[]>>();
  const examResultsByExamInFlight = new Map<string, Promise<any[]>>();

  const teacherAttendanceListCache = new Map<string, CacheEntry<any[]>>();
  const teacherAttendanceListInFlight = new Map<string, Promise<any[]>>();

  const expensesListCache = new Map<string, CacheEntry<any[]>>();
  const expensesListInFlight = new Map<string, Promise<any[]>>();

  const salaryRecordsListCache = new Map<string, CacheEntry<any[]>>();
  const salaryRecordsListInFlight = new Map<string, Promise<any[]>>();

  const promotionsListCache = new Map<string, CacheEntry<any[]>>();
  const promotionsListInFlight = new Map<string, Promise<any[]>>();

  const alumniListCache = new Map<string, CacheEntry<any[]>>();
  const alumniListInFlight = new Map<string, Promise<any[]>>();

  const inactivationLiteCache = new Map<string, CacheEntry<any[]>>();
  const inactivationLiteInFlight = new Map<string, Promise<any[]>>();

  let markSubmissionsEntry: CacheEntry<any[]> | null = null;
  let markSubmissionsInFlight: Promise<any[]> | null = null;

  let markAuditLogEntry: CacheEntry<any[]> | null = null;
  let markAuditLogInFlight: Promise<any[]> | null = null;

  const teacherLeavesListCache = new Map<string, CacheEntry<any[]>>();
  const teacherLeavesListInFlight = new Map<string, Promise<any[]>>();

  let alumniSyncedAt = 0;
  let alumniSyncInFlight: Promise<void> | null = null;

  const invalidateStudents = (id?: string) => {
    studentsListCache.clear();
    sectionsEntry = null;
    if (id) {
      studentByIdCache.delete(String(id));
    } else {
      studentByIdCache.clear();
    }
  };

  const invalidateTeachers = (id?: string) => {
    teachersLiteEntry = null;
    teachersFullEntry = null;
    if (id) {
      teacherByIdCache.delete(String(id));
    } else {
      teacherByIdCache.clear();
    }
  };

  const invalidateAttendance = (studentIds?: string[]) => {
    attendanceListCache.clear();
    if (studentIds && studentIds.length > 0) {
      for (const sid of studentIds) {
        attendanceByStudentCache.delete(String(sid));
        attendanceSummaryCache.delete(String(sid));
      }
    } else {
      attendanceByStudentCache.clear();
      attendanceSummaryCache.clear();
    }
  };

  const invalidateFeeRecords = (studentId?: string) => {
    feeRecordsListCache.clear();
    if (studentId) {
      feeRecordsByStudentCache.delete(String(studentId));
    } else {
      feeRecordsByStudentCache.clear();
    }
  };

  const invalidateExamResults = (studentIds?: string[], examIds?: string[]) => {
    examResultsListCache.clear();
    if (studentIds && studentIds.length > 0) {
      for (const sid of studentIds) examResultsByStudentCache.delete(String(sid));
    } else {
      examResultsByStudentCache.clear();
    }
    if (examIds && examIds.length > 0) {
      for (const eid of examIds) examResultsByExamCache.delete(String(eid));
    } else {
      examResultsByExamCache.clear();
    }
  };

  const invalidateTeacherAttendance = () => {
    teacherAttendanceListCache.clear();
  };

  return {
    ...adapter,

    appSettings: {
      async get(key: string) {
        if (isUncachedSettingKey(key)) {
          recordDbAccess("appSettings", false);
          return adapter.appSettings.get(key);
        }
        const now = Date.now();
        const cached = settingsCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("appSettings", true);
          return cached.value;
        }
        const existing = settingsInFlight.get(key);
        if (existing) {
          recordDbAccess("appSettings", true);
          return existing;
        }

        recordDbAccess("appSettings", false);
        const promise = adapter.appSettings
          .get(key)
          .then((row) => {
            setBounded(settingsCache, key, row ?? null, ttlForSettingKey(key), MAX_SETTINGS_ENTRIES);
            return row ?? null;
          })
          .finally(() => {
            settingsInFlight.delete(key);
          });
        settingsInFlight.set(key, promise);
        return promise;
      },
      async set(key: string, value: any) {
        const row = await adapter.appSettings.set(key, value);
        if (!isUncachedSettingKey(key)) {
          setBounded(
            settingsCache,
            key,
            row ?? { key, value, updatedAt: new Date().toISOString() },
            ttlForSettingKey(key),
            MAX_SETTINGS_ENTRIES,
          );
        } else {
          settingsCache.delete(key);
        }
        return row;
      },
    },

    students: {
      ...adapter.students,
      async list(includeGraduated = false, opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("students", false);
          return adapter.students.list(includeGraduated, opts);
        }
        const key = includeGraduated ? "full:all" : "full:active";
        const now = Date.now();
        const cached = studentsListCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("students", true);
          return cached.value;
        }
        const existing = studentsListInFlight.get(key);
        if (existing) {
          recordDbAccess("students", true);
          return existing;
        }

        recordDbAccess("students", false);
        const promise = adapter.students
          .list(includeGraduated)
          .then((rows) => {
            studentsListCache.set(key, { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS });
            return rows;
          })
          .finally(() => {
            studentsListInFlight.delete(key);
          });
        studentsListInFlight.set(key, promise);
        return promise;
      },
      async listLite(includeGraduated = false, opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("students", false);
          return adapter.students.listLite(includeGraduated, opts);
        }
        const key = includeGraduated ? "lite:all" : "lite:active";
        const now = Date.now();
        const cached = studentsListCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("students", true);
          return cached.value;
        }
        const existing = studentsListInFlight.get(key);
        if (existing) {
          recordDbAccess("students", true);
          return existing;
        }

        recordDbAccess("students", false);
        const promise = adapter.students
          .listLite(includeGraduated)
          .then((rows) => {
            studentsListCache.set(key, { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS });
            return rows;
          })
          .finally(() => {
            studentsListInFlight.delete(key);
          });
        studentsListInFlight.set(key, promise);
        return promise;
      },
      async getById(id: string) {
        const key = String(id);
        const now = Date.now();
        const cached = studentByIdCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("students", true);
          return cached.value;
        }
        const existing = studentByIdInFlight.get(key);
        if (existing) {
          recordDbAccess("students", true);
          return existing;
        }

        recordDbAccess("students", false);
        const promise = adapter.students
          .getById(key)
          .then((row) => {
            setBounded(studentByIdCache, key, row ?? null, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
            return row ?? null;
          })
          .finally(() => {
            studentByIdInFlight.delete(key);
          });
        studentByIdInFlight.set(key, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.students.create(data);
        invalidateStudents(created?.id ? String(created.id) : undefined);
        if (created?.id) {
          setBounded(studentByIdCache, String(created.id), created, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
        }
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.students.update(id, data);
        invalidateStudents(id);
        if (updated) {
          setBounded(studentByIdCache, String(id), updated, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
        }
        return updated;
      },
      async delete(id: string) {
        await adapter.students.delete(id);
        invalidateStudents(id);
      },
      async setStatus(id: string, status: "active" | "inactive" | "graduated") {
        const updated = await adapter.students.setStatus(id, status);
        invalidateStudents(id);
        if (updated) {
          setBounded(studentByIdCache, String(id), updated, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
        }
        return updated;
      },
    },

    teachers: {
      ...adapter.teachers,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("teachers", false);
          return adapter.teachers.list(opts);
        }
        const now = Date.now();
        if (teachersFullEntry && teachersFullEntry.expiresAt > now) {
          recordDbAccess("teachers", true);
          return teachersFullEntry.value;
        }
        if (teachersFullInFlight) {
          recordDbAccess("teachers", true);
          return teachersFullInFlight;
        }
        recordDbAccess("teachers", false);
        teachersFullInFlight = adapter.teachers
          .list()
          .then((rows) => {
            teachersFullEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            teachersFullInFlight = null;
          });
        return teachersFullInFlight;
      },
      async getById(id: string) {
        const key = String(id);
        const now = Date.now();
        const cached = teacherByIdCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("teachers", true);
          return cached.value;
        }
        recordDbAccess("teachers", false);
        const row = await adapter.teachers.getById(key);
        setBounded(teacherByIdCache, key, row ?? null, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
        return row ?? null;
      },
      async listLite(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("teachers", false);
          return adapter.teachers.listLite(opts);
        }
        const now = Date.now();
        if (teachersLiteEntry && teachersLiteEntry.expiresAt > now) {
          recordDbAccess("teachers", true);
          return teachersLiteEntry.value;
        }
        if (teachersLiteInFlight) {
          recordDbAccess("teachers", true);
          return teachersLiteInFlight;
        }
        recordDbAccess("teachers", false);
        teachersLiteInFlight = adapter.teachers
          .listLite()
          .then((rows) => {
            teachersLiteEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            teachersLiteInFlight = null;
          });
        return teachersLiteInFlight;
      },
      async create(data: any) {
        const created = await adapter.teachers.create(data);
        invalidateTeachers(created?.id);
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.teachers.update(id, data);
        invalidateTeachers(id);
        return updated;
      },
      async updatePermissions(id: string, permissions: Record<string, unknown>) {
        const ok = await adapter.teachers.updatePermissions(id, permissions);
        invalidateTeachers(id);
        return ok;
      },
      async delete(id: string) {
        await adapter.teachers.delete(id);
        invalidateTeachers(id);
      },
    },

    exams: {
      ...adapter.exams,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("exams", false);
          return adapter.exams.list(opts);
        }
        const now = Date.now();
        if (examsEntry && examsEntry.expiresAt > now) {
          recordDbAccess("exams", true);
          return examsEntry.value;
        }
        if (examsInFlight) {
          recordDbAccess("exams", true);
          return examsInFlight;
        }
        recordDbAccess("exams", false);
        examsInFlight = adapter.exams
          .list()
          .then((rows) => {
            examsEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            examsInFlight = null;
          });
        return examsInFlight;
      },
      async create(data: any) {
        const created = await adapter.exams.create(data);
        examsEntry = null;
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.exams.update(id, data);
        examsEntry = null;
        return updated;
      },
      async delete(id: string) {
        await adapter.exams.delete(id);
        examsEntry = null;
      },
    },

    examResults: {
      ...adapter.examResults,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("examResults", false);
          return adapter.examResults.list(filters);
        }
        const now = Date.now();
        const cached = examResultsListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("examResults", true);
          return cached.value;
        }
        const existing = examResultsListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("examResults", true);
          return existing;
        }
        recordDbAccess("examResults", false);
        const promise = adapter.examResults
          .list(filters)
          .then((rows) => {
            setBounded(examResultsListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            examResultsListInFlight.delete(cacheKey);
          });
        examResultsListInFlight.set(cacheKey, promise);
        return promise;
      },
      async listByStudent(studentId: string) {
        const key = String(studentId);
        const now = Date.now();
        const cached = examResultsByStudentCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("examResults", true);
          return cached.value;
        }
        const existing = examResultsByStudentInFlight.get(key);
        if (existing) {
          recordDbAccess("examResults", true);
          return existing;
        }
        recordDbAccess("examResults", false);
        const promise = adapter.examResults
          .listByStudent(key)
          .then((rows) => {
            setBounded(examResultsByStudentCache, key, rows, STUDENT_PORTAL_ROW_TTL_MS, MAX_ROW_ENTRIES);
            return rows;
          })
          .finally(() => {
            examResultsByStudentInFlight.delete(key);
          });
        examResultsByStudentInFlight.set(key, promise);
        return promise;
      },
      async listByExam(examId: string) {
        const key = String(examId);
        const now = Date.now();
        const cached = examResultsByExamCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("examResults", true);
          return cached.value;
        }
        const existing = examResultsByExamInFlight.get(key);
        if (existing) {
          recordDbAccess("examResults", true);
          return existing;
        }
        recordDbAccess("examResults", false);
        const promise = adapter.examResults
          .listByExam(key)
          .then((rows) => {
            setBounded(examResultsByExamCache, key, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            examResultsByExamInFlight.delete(key);
          });
        examResultsByExamInFlight.set(key, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.examResults.create(data);
        invalidateExamResults(
          data?.studentId ? [String(data.studentId)] : undefined,
          data?.examId ? [String(data.examId)] : undefined,
        );
        return created;
      },
      async bulkUpsert(results: any[]) {
        const upserted = await adapter.examResults.bulkUpsert(results);
        const studentIds = Array.from(new Set(results.map((r) => String(r?.studentId ?? "")).filter(Boolean)));
        const examIds = Array.from(new Set(results.map((r) => String(r?.examId ?? "")).filter(Boolean)));
        invalidateExamResults(studentIds, examIds);
        return upserted;
      },
      async replaceSubjectMarks(examId, cls, subject, rows) {
        await adapter.examResults.replaceSubjectMarks(examId, cls, subject, rows);
        invalidateExamResults(undefined, [String(examId)]);
      },
    },

    feeTypes: {
      ...adapter.feeTypes,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("feeTypes", false);
          return adapter.feeTypes.list(opts);
        }
        const now = Date.now();
        if (feeTypesEntry && feeTypesEntry.expiresAt > now) {
          recordDbAccess("feeTypes", true);
          return feeTypesEntry.value;
        }
        if (feeTypesInFlight) {
          recordDbAccess("feeTypes", true);
          return feeTypesInFlight;
        }
        recordDbAccess("feeTypes", false);
        feeTypesInFlight = adapter.feeTypes
          .list()
          .then((rows) => {
            feeTypesEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            feeTypesInFlight = null;
          });
        return feeTypesInFlight;
      },
      async create(data: any) {
        const created = await adapter.feeTypes.create(data);
        feeTypesEntry = null;
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.feeTypes.update(id, data);
        feeTypesEntry = null;
        return updated;
      },
      async delete(id: string) {
        await adapter.feeTypes.delete(id);
        feeTypesEntry = null;
      },
    },

    feeRecords: {
      ...adapter.feeRecords,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("feeRecords", false);
          return adapter.feeRecords.list(filters);
        }
        const now = Date.now();
        const cached = feeRecordsListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("feeRecords", true);
          return cached.value;
        }
        const existing = feeRecordsListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("feeRecords", true);
          return existing;
        }
        recordDbAccess("feeRecords", false);
        const promise = adapter.feeRecords
          .list(filters)
          .then((rows) => {
            setBounded(feeRecordsListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            feeRecordsListInFlight.delete(cacheKey);
          });
        feeRecordsListInFlight.set(cacheKey, promise);
        return promise;
      },
      async listByStudent(studentId: string) {
        const key = String(studentId);
        const now = Date.now();
        const cached = feeRecordsByStudentCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("feeRecords", true);
          return cached.value;
        }
        const existing = feeRecordsByStudentInFlight.get(key);
        if (existing) {
          recordDbAccess("feeRecords", true);
          return existing;
        }
        recordDbAccess("feeRecords", false);
        const promise = adapter.feeRecords
          .listByStudent(key)
          .then((rows) => {
            setBounded(feeRecordsByStudentCache, key, rows, STUDENT_PORTAL_ROW_TTL_MS, MAX_ROW_ENTRIES);
            return rows;
          })
          .finally(() => {
            feeRecordsByStudentInFlight.delete(key);
          });
        feeRecordsByStudentInFlight.set(key, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.feeRecords.create(data);
        invalidateFeeRecords(data?.studentId ? String(data.studentId) : undefined);
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.feeRecords.update(id, data);
        invalidateFeeRecords(updated?.studentId ? String(updated.studentId) : undefined);
        return updated;
      },
      async delete(id: string) {
        await adapter.feeRecords.delete(id);
        invalidateFeeRecords();
      },
    },

    classes: {
      ...adapter.classes,
      async list() {
        const now = Date.now();
        if (classesEntry && classesEntry.expiresAt > now) {
          recordDbAccess("classes", true);
          return classesEntry.value;
        }
        if (classesInFlight) {
          recordDbAccess("classes", true);
          return classesInFlight;
        }
        recordDbAccess("classes", false);
        classesInFlight = adapter.classes
          .list()
          .then((rows) => {
            classesEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            classesInFlight = null;
          });
        return classesInFlight;
      },
      async create(name: string) {
        const created = await adapter.classes.create(name);
        classesEntry = null;
        return created;
      },
      async rename(oldName: string, newName: string) {
        const updated = await adapter.classes.rename(oldName, newName);
        classesEntry = null;
        invalidateStudents();
        return updated;
      },
      async delete(name: string) {
        const deleted = await adapter.classes.delete(name);
        classesEntry = null;
        return deleted;
      },
    },

    sections: {
      ...adapter.sections,
      async list() {
        const now = Date.now();
        if (sectionsEntry && sectionsEntry.expiresAt > now) {
          recordDbAccess("sections", true);
          return sectionsEntry.value;
        }
        if (sectionsInFlight) {
          recordDbAccess("sections", true);
          return sectionsInFlight;
        }
        recordDbAccess("sections", false);
        sectionsInFlight = adapter.sections
          .list()
          .then((rows) => {
            sectionsEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            sectionsInFlight = null;
          });
        return sectionsInFlight;
      },
      async create(name: string) {
        const created = await adapter.sections.create(name);
        sectionsEntry = null;
        return created;
      },
      async rename(oldName: string, newName: string) {
        const updated = await adapter.sections.rename(oldName, newName);
        sectionsEntry = null;
        invalidateStudents();
        return updated;
      },
      async delete(name: string) {
        const deleted = await adapter.sections.delete(name);
        sectionsEntry = null;
        invalidateStudents();
        return deleted;
      },
    },

    subjects: {
      ...adapter.subjects,
      async list() {
        const now = Date.now();
        if (subjectsEntry && subjectsEntry.expiresAt > now) {
          recordDbAccess("subjects", true);
          return subjectsEntry.value;
        }
        if (subjectsInFlight) {
          recordDbAccess("subjects", true);
          return subjectsInFlight;
        }
        recordDbAccess("subjects", false);
        subjectsInFlight = adapter.subjects
          .list()
          .then((rows) => {
            subjectsEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            subjectsInFlight = null;
          });
        return subjectsInFlight;
      },
      async create(name: string, id?: string) {
        const created = await adapter.subjects.create(name, id);
        subjectsEntry = null;
        return created;
      },
      async delete(name: string) {
        await adapter.subjects.delete(name);
        subjectsEntry = null;
      },
    },

    teacherHolidays: {
      ...adapter.teacherHolidays,
      async list() {
        const now = Date.now();
        if (teacherHolidaysEntry && teacherHolidaysEntry.expiresAt > now) {
          recordDbAccess("teacherHolidays", true);
          return teacherHolidaysEntry.value;
        }
        if (teacherHolidaysInFlight) {
          recordDbAccess("teacherHolidays", true);
          return teacherHolidaysInFlight;
        }
        recordDbAccess("teacherHolidays", false);
        teacherHolidaysInFlight = adapter.teacherHolidays
          .list()
          .then((rows) => {
            teacherHolidaysEntry = { value: rows, expiresAt: Date.now() + ENTITY_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            teacherHolidaysInFlight = null;
          });
        return teacherHolidaysInFlight;
      },
      async create(data: any) {
        const created = await adapter.teacherHolidays.create(data);
        teacherHolidaysEntry = null;
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.teacherHolidays.update(id, data);
        teacherHolidaysEntry = null;
        return updated;
      },
      async delete(id: string) {
        await adapter.teacherHolidays.delete(id);
        teacherHolidaysEntry = null;
      },
    },

    attendance: {
      ...adapter.attendance,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("attendance", false);
          return adapter.attendance.list(filters);
        }
        const now = Date.now();
        const cached = attendanceListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("attendance", true);
          return cached.value;
        }
        const existing = attendanceListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("attendance", true);
          return existing;
        }
        recordDbAccess("attendance", false);
        const promise = adapter.attendance
          .list(filters)
          .then((rows) => {
            setBounded(attendanceListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            attendanceListInFlight.delete(cacheKey);
          });
        attendanceListInFlight.set(cacheKey, promise);
        return promise;
      },
      async listByStudent(studentId: string) {
        const key = String(studentId);
        const now = Date.now();
        const cached = attendanceByStudentCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("attendance", true);
          return cached.value;
        }
        const existing = attendanceByStudentInFlight.get(key);
        if (existing) {
          recordDbAccess("attendance", true);
          return existing;
        }
        recordDbAccess("attendance", false);
        const promise = adapter.attendance
          .listByStudent(key)
          .then((rows) => {
            setBounded(attendanceByStudentCache, key, rows, STUDENT_PORTAL_ROW_TTL_MS, MAX_ROW_ENTRIES);
            return rows;
          })
          .finally(() => {
            attendanceByStudentInFlight.delete(key);
          });
        attendanceByStudentInFlight.set(key, promise);
        return promise;
      },
      async getStudentSummary(studentId: string) {
        const key = String(studentId);
        const now = Date.now();
        const cached = attendanceSummaryCache.get(key);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("attendanceSummary", true);
          return cached.value;
        }
        const existing = attendanceSummaryInFlight.get(key);
        if (existing) {
          recordDbAccess("attendanceSummary", true);
          return existing;
        }
        recordDbAccess("attendanceSummary", false);
        const promise = adapter.attendance
          .getStudentSummary(key)
          .then((summary) => {
            setBounded(attendanceSummaryCache, key, summary, STUDENT_PORTAL_ROW_TTL_MS, MAX_ROW_ENTRIES);
            return summary;
          })
          .finally(() => {
            attendanceSummaryInFlight.delete(key);
          });
        attendanceSummaryInFlight.set(key, promise);
        return promise;
      },
      async bulkUpsert(date: string, cls: string, records: any[]) {
        const rows = await adapter.attendance.bulkUpsert(date, cls, records);
        const studentIds = Array.from(new Set(records.map((r) => String(r?.studentId ?? "")).filter(Boolean)));
        invalidateAttendance(studentIds.length > 0 ? studentIds : undefined);
        return rows;
      },
      async reconcileGeneratedHolidays(date: string, records: any[]) {
        await adapter.attendance.reconcileGeneratedHolidays(date, records);
        invalidateAttendance();
      },
      async clearGeneratedHolidaysExcept(dates: string[]) {
        await adapter.attendance.clearGeneratedHolidaysExcept(dates);
        invalidateAttendance();
      },
      async checkAndMarkInactive(date: string, cls: string, absentStudentIds: string[]) {
        const inactivatedIds = await adapter.attendance.checkAndMarkInactive(date, cls, absentStudentIds);
        if (inactivatedIds.length > 0) {
          invalidateAttendance(inactivatedIds.map(String));
        }
        for (const id of inactivatedIds) {
          invalidateStudents(String(id));
        }
        return inactivatedIds;
      },
    },

    teacherAttendance: {
      ...adapter.teacherAttendance,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("teacherAttendance", false);
          return adapter.teacherAttendance.list(filters);
        }
        const now = Date.now();
        const cached = teacherAttendanceListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("teacherAttendance", true);
          return cached.value;
        }
        const existing = teacherAttendanceListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("teacherAttendance", true);
          return existing;
        }
        recordDbAccess("teacherAttendance", false);
        const promise = adapter.teacherAttendance
          .list(filters)
          .then((rows) => {
            setBounded(teacherAttendanceListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            teacherAttendanceListInFlight.delete(cacheKey);
          });
        teacherAttendanceListInFlight.set(cacheKey, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.teacherAttendance.create(data);
        invalidateTeacherAttendance();
        return created;
      },
      async createIfAbsent(teacherId: string, date: string, data: any) {
        const res = await adapter.teacherAttendance.createIfAbsent(teacherId, date, data);
        if (res.created) invalidateTeacherAttendance();
        return res;
      },
      async reconcileGeneratedHolidays(date: string, records: any[]) {
        await adapter.teacherAttendance.reconcileGeneratedHolidays(date, records);
        invalidateTeacherAttendance();
      },
      async clearGeneratedHolidaysExcept(dates: string[]) {
        await adapter.teacherAttendance.clearGeneratedHolidaysExcept(dates);
        invalidateTeacherAttendance();
      },
      async updateCheckOut(id: string, data: any) {
        const updated = await adapter.teacherAttendance.updateCheckOut(id, data);
        if (updated) invalidateTeacherAttendance();
        return updated;
      },
      async setAutoCheckoutEnabled(id: string, teacherId: string, enabled: boolean) {
        const updated = await adapter.teacherAttendance.setAutoCheckoutEnabled(id, teacherId, enabled);
        if (updated) invalidateTeacherAttendance();
        return updated;
      },
      async updateLastSchoolLocation(id, teacherId, data) {
        const updated = await adapter.teacherAttendance.updateLastSchoolLocation(id, teacherId, data);
        if (updated) invalidateTeacherAttendance();
        return updated;
      },
      async autoCheckOutIfOpen(id, data) {
        const updated = await adapter.teacherAttendance.autoCheckOutIfOpen(id, data);
        if (updated) invalidateTeacherAttendance();
        return updated;
      },
      async reset(teacherId?: string) {
        const count = await adapter.teacherAttendance.reset(teacherId);
        invalidateTeacherAttendance();
        return count;
      },
    },

    teacherLeaveApplications: {
      ...adapter.teacherLeaveApplications,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("teacherLeaves", false);
          return adapter.teacherLeaveApplications.list(filters);
        }
        const now = Date.now();
        const cached = teacherLeavesListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("teacherLeaves", true);
          return cached.value;
        }
        const existing = teacherLeavesListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("teacherLeaves", true);
          return existing;
        }
        recordDbAccess("teacherLeaves", false);
        const promise = adapter.teacherLeaveApplications
          .list(filters)
          .then((rows) => {
            setBounded(teacherLeavesListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            teacherLeavesListInFlight.delete(cacheKey);
          });
        teacherLeavesListInFlight.set(cacheKey, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.teacherLeaveApplications.create(data);
        teacherLeavesListCache.clear();
        return created;
      },
      async update(id: string, teacherId: string, data: any) {
        const updated = await adapter.teacherLeaveApplications.update(id, teacherId, data);
        teacherLeavesListCache.clear();
        return updated;
      },
      async delete(id: string, teacherId: string) {
        const ok = await adapter.teacherLeaveApplications.delete(id, teacherId);
        if (ok) teacherLeavesListCache.clear();
        return ok;
      },
      async updateStatus(id: string, status: "approved" | "rejected", adminNote?: string) {
        const updated = await adapter.teacherLeaveApplications.updateStatus(id, status, adminNote);
        teacherLeavesListCache.clear();
        return updated;
      },
    },

    expenses: {
      ...adapter.expenses,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("expenses", false);
          return adapter.expenses.list(filters);
        }
        const now = Date.now();
        const cached = expensesListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("expenses", true);
          return cached.value;
        }
        const existing = expensesListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("expenses", true);
          return existing;
        }
        recordDbAccess("expenses", false);
        const promise = adapter.expenses
          .list(filters)
          .then((rows) => {
            setBounded(expensesListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            expensesListInFlight.delete(cacheKey);
          });
        expensesListInFlight.set(cacheKey, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.expenses.create(data);
        expensesListCache.clear();
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.expenses.update(id, data);
        expensesListCache.clear();
        return updated;
      },
      async delete(id: string) {
        await adapter.expenses.delete(id);
        expensesListCache.clear();
      },
    },

    salaryRecords: {
      ...adapter.salaryRecords,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("salaryRecords", false);
          return adapter.salaryRecords.list(filters);
        }
        const now = Date.now();
        const cached = salaryRecordsListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("salaryRecords", true);
          return cached.value;
        }
        const existing = salaryRecordsListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("salaryRecords", true);
          return existing;
        }
        recordDbAccess("salaryRecords", false);
        const promise = adapter.salaryRecords
          .list(filters)
          .then((rows) => {
            setBounded(salaryRecordsListCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            salaryRecordsListInFlight.delete(cacheKey);
          });
        salaryRecordsListInFlight.set(cacheKey, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.salaryRecords.create(data);
        salaryRecordsListCache.clear();
        return created;
      },
      async update(id: string, data: any) {
        const updated = await adapter.salaryRecords.update(id, data);
        salaryRecordsListCache.clear();
        return updated;
      },
      async upsertByTeacher(teacherId, month, year, data) {
        const res = await adapter.salaryRecords.upsertByTeacher(teacherId, month, year, data);
        salaryRecordsListCache.clear();
        return res;
      },
      async delete(id: string) {
        await adapter.salaryRecords.delete(id);
        salaryRecordsListCache.clear();
      },
    },

    promotions: {
      ...adapter.promotions,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("promotions", false);
          return adapter.promotions.list(filters);
        }
        const now = Date.now();
        const cached = promotionsListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("promotions", true);
          return cached.value;
        }
        const existing = promotionsListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("promotions", true);
          return existing;
        }
        recordDbAccess("promotions", false);
        const promise = adapter.promotions
          .list(filters)
          .then((rows) => {
            setBounded(promotionsListCache, cacheKey, rows, ENTITY_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            promotionsListInFlight.delete(cacheKey);
          });
        promotionsListInFlight.set(cacheKey, promise);
        return promise;
      },
      async promoteStudent(studentId: string, toClass: string, record: any) {
        const res = await adapter.promotions.promoteStudent(studentId, toClass, record);
        promotionsListCache.clear();
        invalidateStudents(studentId);
        return res;
      },
      async bulkPromote(fromClass: string, toClass: string, records: any[]) {
        const res = await adapter.promotions.bulkPromote(fromClass, toClass, records);
        promotionsListCache.clear();
        invalidateStudents();
        return res;
      },
    },

    markSubmissions: {
      ...adapter.markSubmissions,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("markSubmissions", false);
          return adapter.markSubmissions.list(opts);
        }
        const now = Date.now();
        if (markSubmissionsEntry && markSubmissionsEntry.expiresAt > now) {
          recordDbAccess("markSubmissions", true);
          return markSubmissionsEntry.value;
        }
        if (markSubmissionsInFlight) {
          recordDbAccess("markSubmissions", true);
          return markSubmissionsInFlight;
        }
        recordDbAccess("markSubmissions", false);
        markSubmissionsInFlight = adapter.markSubmissions
          .list()
          .then((rows) => {
            markSubmissionsEntry = { value: rows, expiresAt: Date.now() + VOLATILE_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            markSubmissionsInFlight = null;
          });
        return markSubmissionsInFlight;
      },
      async upsert(data) {
        const row = await adapter.markSubmissions.upsert(data);
        markSubmissionsEntry = null;
        return row;
      },
    },

    markAuditLog: {
      ...adapter.markAuditLog,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          recordDbAccess("markAuditLog", false);
          return adapter.markAuditLog.list(opts);
        }
        const now = Date.now();
        if (markAuditLogEntry && markAuditLogEntry.expiresAt > now) {
          recordDbAccess("markAuditLog", true);
          return markAuditLogEntry.value;
        }
        if (markAuditLogInFlight) {
          recordDbAccess("markAuditLog", true);
          return markAuditLogInFlight;
        }
        recordDbAccess("markAuditLog", false);
        markAuditLogInFlight = adapter.markAuditLog
          .list()
          .then((rows) => {
            markAuditLogEntry = { value: rows, expiresAt: Date.now() + VOLATILE_LIST_TTL_MS };
            return rows;
          })
          .finally(() => {
            markAuditLogInFlight = null;
          });
        return markAuditLogInFlight;
      },
      async create(data) {
        const row = await adapter.markAuditLog.create(data);
        markAuditLogEntry = null;
        return row;
      },
    },

    inactivationRequests: {
      ...adapter.inactivationRequests,
      async listLite(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("inactivationRequests", false);
          return adapter.inactivationRequests.listLite(filters);
        }
        const now = Date.now();
        const cached = inactivationLiteCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("inactivationRequests", true);
          return cached.value;
        }
        const existing = inactivationLiteInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("inactivationRequests", true);
          return existing;
        }
        recordDbAccess("inactivationRequests", false);
        const promise = adapter.inactivationRequests
          .listLite(filters)
          .then((rows) => {
            setBounded(inactivationLiteCache, cacheKey, rows, VOLATILE_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            inactivationLiteInFlight.delete(cacheKey);
          });
        inactivationLiteInFlight.set(cacheKey, promise);
        return promise;
      },
      async create(data: any) {
        const created = await adapter.inactivationRequests.create(data);
        inactivationLiteCache.clear();
        return created;
      },
      async updateStatus(id: string, status: "approved" | "rejected", adminNote?: string) {
        const updated = await adapter.inactivationRequests.updateStatus(id, status, adminNote);
        inactivationLiteCache.clear();
        if (status === "approved" && updated?.studentId) {
          invalidateStudents(String(updated.studentId));
        }
        return updated;
      },
      async clearDocument(id: string) {
        const updated = await adapter.inactivationRequests.clearDocument(id);
        inactivationLiteCache.clear();
        return updated;
      },
      async delete(id: string) {
        const ok = await adapter.inactivationRequests.delete(id);
        if (ok) inactivationLiteCache.clear();
        return ok;
      },
    },

    alumni: {
      ...adapter.alumni,
      async list(filters) {
        const cacheKey = buildFilterCacheKey(filters as any);
        if (!cacheKey) {
          recordDbAccess("alumni", false);
          return adapter.alumni.list(filters);
        }
        const now = Date.now();
        const cached = alumniListCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          recordDbAccess("alumni", true);
          return cached.value;
        }
        const existing = alumniListInFlight.get(cacheKey);
        if (existing) {
          recordDbAccess("alumni", true);
          return existing;
        }
        recordDbAccess("alumni", false);
        const promise = adapter.alumni
          .list(filters)
          .then((rows) => {
            setBounded(alumniListCache, cacheKey, rows, ENTITY_LIST_TTL_MS, MAX_FILTERED_LIST_ENTRIES);
            return rows;
          })
          .finally(() => {
            alumniListInFlight.delete(cacheKey);
          });
        alumniListInFlight.set(cacheKey, promise);
        return promise;
      },
      async syncGraduatedStudents() {
        const now = Date.now();
        if (now - alumniSyncedAt < ALUMNI_SYNC_COOLDOWN_MS) return;
        if (alumniSyncInFlight) return alumniSyncInFlight;
        alumniSyncInFlight = adapter.alumni
          .syncGraduatedStudents()
          .then(() => {
            alumniSyncedAt = Date.now();
            invalidateStudents();
          })
          .finally(() => {
            alumniSyncInFlight = null;
          });
        return alumniSyncInFlight;
      },
      async create(data: any) {
        const res = await adapter.alumni.create(data);
        alumniSyncedAt = 0;
        alumniListCache.clear();
        if (data?.studentId) invalidateStudents(String(data.studentId));
        return res;
      },
      async bulkCreate(records: any[]) {
        const res = await adapter.alumni.bulkCreate(records);
        alumniSyncedAt = 0;
        alumniListCache.clear();
        invalidateStudents();
        return res;
      },
      async update(id: string, data: any) {
        const res = await adapter.alumni.update(id, data);
        alumniListCache.clear();
        return res;
      },
      async delete(id: string) {
        await adapter.alumni.delete(id);
        alumniListCache.clear();
      },
    },
  };
}
