/**
 * Lightweight write-through TTL cache wrapper around DataAdapter.
 *
 * Eliminates repeated remote database round trips for hot read-heavy metadata
 * (auth sessions, student portal permissions/settings/notices/materials,
 * exams, fee types, classes, single-student lookups) while guaranteeing
 * immediate write-through invalidation on every mutation.
 *
 * Each active adapter instance receives its own isolated cache, so switching
 * database connections automatically starts from a clean slate.
 */
import type { DataAdapter } from "./adapter.js";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const SETTINGS_TTL_MS = 5 * 60_000;
const VOLATILE_SETTINGS_TTL_MS = 60_000;
const ENTITY_LIST_TTL_MS = 5 * 60_000;
const SINGLE_ROW_TTL_MS = 2 * 60_000;
const ALUMNI_SYNC_COOLDOWN_MS = 10 * 60_000;
const MAX_SETTINGS_ENTRIES = 160;
const MAX_ROW_ENTRIES = 400;

// Volatile settings still benefit from write-through caching (60s TTL) so
// repeated scheduler ticks and client polls hit memory instead of Supabase,
// while every write immediately updates the cache.
const VOLATILE_SETTING_KEYS = new Set([
  "student_manual_fee_payments",
  "student_razorpay_fee_orders",
  "teacher_notifications_v1",
  "student_portal_notices",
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

  return {
    ...adapter,

    appSettings: {
      async get(key: string) {
        if (isUncachedSettingKey(key)) {
          return adapter.appSettings.get(key);
        }
        const now = Date.now();
        const cached = settingsCache.get(key);
        if (cached && cached.expiresAt > now) {
          return cached.value;
        }
        const existing = settingsInFlight.get(key);
        if (existing) return existing;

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
          return adapter.students.list(includeGraduated, opts);
        }
        const key = includeGraduated ? "full:all" : "full:active";
        const now = Date.now();
        const cached = studentsListCache.get(key);
        if (cached && cached.expiresAt > now) return cached.value;
        const existing = studentsListInFlight.get(key);
        if (existing) return existing;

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
          return adapter.students.listLite(includeGraduated, opts);
        }
        const key = includeGraduated ? "lite:all" : "lite:active";
        const now = Date.now();
        const cached = studentsListCache.get(key);
        if (cached && cached.expiresAt > now) return cached.value;
        const existing = studentsListInFlight.get(key);
        if (existing) return existing;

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
          return cached.value;
        }
        const existing = studentByIdInFlight.get(key);
        if (existing) return existing;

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
          return adapter.teachers.list(opts);
        }
        const now = Date.now();
        if (teachersFullEntry && teachersFullEntry.expiresAt > now) {
          return teachersFullEntry.value;
        }
        if (teachersFullInFlight) return teachersFullInFlight;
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
          return cached.value;
        }
        const row = await adapter.teachers.getById(key);
        setBounded(teacherByIdCache, key, row ?? null, SINGLE_ROW_TTL_MS, MAX_ROW_ENTRIES);
        return row ?? null;
      },
      async listLite() {
        const now = Date.now();
        if (teachersLiteEntry && teachersLiteEntry.expiresAt > now) {
          return teachersLiteEntry.value;
        }
        if (teachersLiteInFlight) return teachersLiteInFlight;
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
          return adapter.exams.list(opts);
        }
        const now = Date.now();
        if (examsEntry && examsEntry.expiresAt > now) {
          return examsEntry.value;
        }
        if (examsInFlight) return examsInFlight;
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

    feeTypes: {
      ...adapter.feeTypes,
      async list(opts) {
        if (hasFilterOptions(opts as any)) {
          return adapter.feeTypes.list(opts);
        }
        const now = Date.now();
        if (feeTypesEntry && feeTypesEntry.expiresAt > now) {
          return feeTypesEntry.value;
        }
        if (feeTypesInFlight) return feeTypesInFlight;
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

    classes: {
      ...adapter.classes,
      async list() {
        const now = Date.now();
        if (classesEntry && classesEntry.expiresAt > now) {
          return classesEntry.value;
        }
        if (classesInFlight) return classesInFlight;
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
          return sectionsEntry.value;
        }
        if (sectionsInFlight) return sectionsInFlight;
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
          return subjectsEntry.value;
        }
        if (subjectsInFlight) return subjectsInFlight;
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
          return teacherHolidaysEntry.value;
        }
        if (teacherHolidaysInFlight) return teacherHolidaysInFlight;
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

    promotions: {
      ...adapter.promotions,
      async promoteStudent(studentId: string, toClass: string, record: any) {
        const res = await adapter.promotions.promoteStudent(studentId, toClass, record);
        invalidateStudents(studentId);
        return res;
      },
      async bulkPromote(fromClass: string, toClass: string, records: any[]) {
        const res = await adapter.promotions.bulkPromote(fromClass, toClass, records);
        invalidateStudents();
        return res;
      },
    },

    attendance: {
      ...adapter.attendance,
      async checkAndMarkInactive(date: string, cls: string, absentStudentIds: string[]) {
        const inactivatedIds = await adapter.attendance.checkAndMarkInactive(date, cls, absentStudentIds);
        for (const id of inactivatedIds) {
          invalidateStudents(String(id));
        }
        return inactivatedIds;
      },
    },

    inactivationRequests: {
      ...adapter.inactivationRequests,
      async updateStatus(id: string, status: "approved" | "rejected", adminNote?: string) {
        const updated = await adapter.inactivationRequests.updateStatus(id, status, adminNote);
        if (status === "approved" && updated?.studentId) {
          invalidateStudents(String(updated.studentId));
        }
        return updated;
      },
    },

    alumni: {
      ...adapter.alumni,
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
        if (data?.studentId) invalidateStudents(String(data.studentId));
        return res;
      },
      async bulkCreate(records: any[]) {
        const res = await adapter.alumni.bulkCreate(records);
        alumniSyncedAt = 0;
        invalidateStudents();
        return res;
      },
    },
  };
}
