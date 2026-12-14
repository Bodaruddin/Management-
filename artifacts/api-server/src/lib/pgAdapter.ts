/**
 * PostgreSQL DataAdapter — wraps Drizzle ORM queries.
 */
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  eq, asc, and, or, desc, inArray, notInArray, isNull, isNotNull, lt, gte, lte, sql as drizzleSql,
} from "drizzle-orm";
import * as schema from "@workspace/db/schema";
import type { DataAdapter } from "./adapter.js";

type DB = NodePgDatabase<typeof schema>;

const {
  classesTable,
  sectionsTable,
  studentsTable,
  teachersTable,
  subjectsTable,
  attendanceRecordsTable,
  inactivationRequestsTable,
  examsTable,
  examResultsTable,
  feeTypesTable,
  feeRecordsTable,
  salaryRecordsTable,
  teacherAttendanceRecordsTable,
  teacherLeaveApplicationsTable,
  teacherHolidaysTable,
  expensesTable,
  promotionRecordsTable,
  appSettingsTable,
  markSubmissionsTable,
  markAuditLogTable,
  alumniTable,
} = schema;

function parseSinceDate(value?: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseLimit(value?: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(Math.floor(value), 5000);
}

function parseOffset(value?: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

const STUDENT_LITE_COLUMNS = {
  id: studentsTable.id,
  name: studentsTable.name,
  fatherName: studentsTable.fatherName,
  motherName: studentsTable.motherName,
  mobileNumber: studentsTable.mobileNumber,
  class: studentsTable.class,
  section: studentsTable.section,
  admissionNo: studentsTable.admissionNo,
  rollNumber: studentsTable.rollNumber,
  dateOfBirth: studentsTable.dateOfBirth,
  address: studentsTable.address,
  gender: studentsTable.gender,
  caste: studentsTable.caste,
  annualFee: studentsTable.annualFee,
  discountType: studentsTable.discountType,
  discountValue: studentsTable.discountValue,
  status: studentsTable.status,
  createdAt: studentsTable.createdAt,
  updatedAt: studentsTable.updatedAt,
};

const INACTIVATION_LITE_COLUMNS = {
  id: inactivationRequestsTable.id,
  studentId: inactivationRequestsTable.studentId,
  studentName: inactivationRequestsTable.studentName,
  studentClass: inactivationRequestsTable.studentClass,
  teacherId: inactivationRequestsTable.teacherId,
  teacherName: inactivationRequestsTable.teacherName,
  reason: inactivationRequestsTable.reason,
  documentName: inactivationRequestsTable.documentName,
  documentMimeType: inactivationRequestsTable.documentMimeType,
  status: inactivationRequestsTable.status,
  adminNote: inactivationRequestsTable.adminNote,
  createdAt: inactivationRequestsTable.createdAt,
  updatedAt: inactivationRequestsTable.updatedAt,
  reviewedAt: inactivationRequestsTable.reviewedAt,
  hasDocument: drizzleSql<boolean>`(${inactivationRequestsTable.documentBase64} IS NOT NULL AND ${inactivationRequestsTable.documentBase64} <> '')`,
};

const STUDENT_FULL_COLUMNS = {
  ...STUDENT_LITE_COLUMNS,
  photo: studentsTable.photo,
};

const TEACHER_LITE_COLUMNS = {
  id: teachersTable.id,
  name: teachersTable.name,
  subject: teachersTable.subject,
  mobileNumber: teachersTable.mobileNumber,
  salary: teachersTable.salary,
  username: teachersTable.username,
  joinDate: teachersTable.joinDate,
  permissions: teachersTable.permissions,
};

const TEACHER_FULL_COLUMNS = {
  ...TEACHER_LITE_COLUMNS,
  password: teachersTable.password,
  photo: teachersTable.photo,
};

const APP_SETTINGS_COLUMNS = {
  key: appSettingsTable.key,
  value: appSettingsTable.value,
  updatedAt: appSettingsTable.updatedAt,
};

const ATTENDANCE_COLUMNS = {
  id: attendanceRecordsTable.id,
  studentId: attendanceRecordsTable.studentId,
  studentName: attendanceRecordsTable.studentName,
  class: attendanceRecordsTable.class,
  date: attendanceRecordsTable.date,
  status: attendanceRecordsTable.status,
  takenBy: attendanceRecordsTable.takenBy,
};

const EXAM_COLUMNS = {
  id: examsTable.id,
  name: examsTable.name,
  class: examsTable.class,
  subjects: examsTable.subjects,
  subjectSchedule: examsTable.subjectSchedule,
  date: examsTable.date,
  maxMarks: examsTable.maxMarks,
  classSubjects: examsTable.classSubjects,
};

const EXAM_RESULT_COLUMNS = {
  id: examResultsTable.id,
  examId: examResultsTable.examId,
  studentId: examResultsTable.studentId,
  studentName: examResultsTable.studentName,
  class: examResultsTable.class,
  rollNumber: examResultsTable.rollNumber,
  marks: examResultsTable.marks,
};

const MARK_SUBMISSION_COLUMNS = {
  id: markSubmissionsTable.id,
  examId: markSubmissionsTable.examId,
  class: markSubmissionsTable.class,
  subject: markSubmissionsTable.subject,
  status: markSubmissionsTable.status,
  teacherId: markSubmissionsTable.teacherId,
  teacherName: markSubmissionsTable.teacherName,
  submittedAt: markSubmissionsTable.submittedAt,
  lockedBy: markSubmissionsTable.lockedBy,
  lockedAt: markSubmissionsTable.lockedAt,
};

const MARK_AUDIT_LOG_COLUMNS = {
  id: markAuditLogTable.id,
  examId: markAuditLogTable.examId,
  class: markAuditLogTable.class,
  subject: markAuditLogTable.subject,
  action: markAuditLogTable.action,
  actorId: markAuditLogTable.actorId,
  actorName: markAuditLogTable.actorName,
  actorRole: markAuditLogTable.actorRole,
  notes: markAuditLogTable.notes,
  createdAt: markAuditLogTable.createdAt,
};

const FEE_TYPE_COLUMNS = {
  id: feeTypesTable.id,
  name: feeTypesTable.name,
  amount: feeTypesTable.amount,
  description: feeTypesTable.description,
  category: feeTypesTable.category,
};

const FEE_RECORD_COLUMNS = {
  id: feeRecordsTable.id,
  studentId: feeRecordsTable.studentId,
  studentName: feeRecordsTable.studentName,
  class: feeRecordsTable.class,
  amount: feeRecordsTable.amount,
  date: feeRecordsTable.date,
  description: feeRecordsTable.description,
  feeTypeId: feeRecordsTable.feeTypeId,
  feeTypeName: feeRecordsTable.feeTypeName,
  collectedBy: feeRecordsTable.collectedBy,
  receiptNumber: feeRecordsTable.receiptNumber,
  paymentMethod: feeRecordsTable.paymentMethod,
  feeCategory: feeRecordsTable.feeCategory,
  discountApplied: feeRecordsTable.discountApplied,
};

const SALARY_RECORD_COLUMNS = {
  id: salaryRecordsTable.id,
  teacherId: salaryRecordsTable.teacherId,
  teacherName: salaryRecordsTable.teacherName,
  month: salaryRecordsTable.month,
  year: salaryRecordsTable.year,
  amount: salaryRecordsTable.amount,
  status: salaryRecordsTable.status,
  paidDate: salaryRecordsTable.paidDate,
  receiptNumber: salaryRecordsTable.receiptNumber,
};

const TEACHER_ATTENDANCE_COLUMNS = {
  id: teacherAttendanceRecordsTable.id,
  teacherId: teacherAttendanceRecordsTable.teacherId,
  teacherName: teacherAttendanceRecordsTable.teacherName,
  date: teacherAttendanceRecordsTable.date,
  status: teacherAttendanceRecordsTable.status,
  checkInAt: teacherAttendanceRecordsTable.checkInAt,
  checkOutAt: teacherAttendanceRecordsTable.checkOutAt,
  checkOutMethod: teacherAttendanceRecordsTable.checkOutMethod,
  checkInLatitude: teacherAttendanceRecordsTable.checkInLatitude,
  checkInLongitude: teacherAttendanceRecordsTable.checkInLongitude,
  checkOutLatitude: teacherAttendanceRecordsTable.checkOutLatitude,
  checkOutLongitude: teacherAttendanceRecordsTable.checkOutLongitude,
  autoCheckoutEnabled: teacherAttendanceRecordsTable.autoCheckoutEnabled,
  lastSchoolAt: teacherAttendanceRecordsTable.lastSchoolAt,
  lastSchoolLatitude: teacherAttendanceRecordsTable.lastSchoolLatitude,
  lastSchoolLongitude: teacherAttendanceRecordsTable.lastSchoolLongitude,
  distanceFromSchool: teacherAttendanceRecordsTable.distanceFromSchool,
  faceVerified: teacherAttendanceRecordsTable.faceVerified,
  faceVerificationMethod: teacherAttendanceRecordsTable.faceVerificationMethod,
  note: teacherAttendanceRecordsTable.note,
};

const TEACHER_AUTO_CHECKOUT_COLUMNS = {
  id: teacherAttendanceRecordsTable.id,
  teacherId: teacherAttendanceRecordsTable.teacherId,
  date: teacherAttendanceRecordsTable.date,
  checkInAt: teacherAttendanceRecordsTable.checkInAt,
  checkOutAt: teacherAttendanceRecordsTable.checkOutAt,
  checkInLatitude: teacherAttendanceRecordsTable.checkInLatitude,
  checkInLongitude: teacherAttendanceRecordsTable.checkInLongitude,
  lastSchoolAt: teacherAttendanceRecordsTable.lastSchoolAt,
  lastSchoolLatitude: teacherAttendanceRecordsTable.lastSchoolLatitude,
  lastSchoolLongitude: teacherAttendanceRecordsTable.lastSchoolLongitude,
};

const TEACHER_LEAVE_COLUMNS = {
  id: teacherLeaveApplicationsTable.id,
  teacherId: teacherLeaveApplicationsTable.teacherId,
  teacherName: teacherLeaveApplicationsTable.teacherName,
  startDate: teacherLeaveApplicationsTable.startDate,
  endDate: teacherLeaveApplicationsTable.endDate,
  reason: teacherLeaveApplicationsTable.reason,
  status: teacherLeaveApplicationsTable.status,
  adminNote: teacherLeaveApplicationsTable.adminNote,
  reviewedAt: teacherLeaveApplicationsTable.reviewedAt,
  createdAt: teacherLeaveApplicationsTable.createdAt,
};

const TEACHER_HOLIDAY_COLUMNS = {
  id: teacherHolidaysTable.id,
  date: teacherHolidaysTable.date,
  name: teacherHolidaysTable.name,
};

const EXPENSE_COLUMNS = {
  id: expensesTable.id,
  description: expensesTable.description,
  amount: expensesTable.amount,
  date: expensesTable.date,
  category: expensesTable.category,
};

const PROMOTION_COLUMNS = {
  id: promotionRecordsTable.id,
  studentId: promotionRecordsTable.studentId,
  studentName: promotionRecordsTable.studentName,
  fromClass: promotionRecordsTable.fromClass,
  toClass: promotionRecordsTable.toClass,
  promotedBy: promotionRecordsTable.promotedBy,
  promotedAt: promotionRecordsTable.promotedAt,
};

const ALUMNI_LITE_COLUMNS = {
  id: alumniTable.id,
  studentId: alumniTable.studentId,
  studentName: alumniTable.studentName,
  class: alumniTable.class,
  section: alumniTable.section,
  graduationYear: alumniTable.graduationYear,
  name: alumniTable.name,
  fatherName: alumniTable.fatherName,
  mobileNumber: alumniTable.mobileNumber,
  batch: alumniTable.batch,
  passOutClass: alumniTable.passOutClass,
  rollNumber: alumniTable.rollNumber,
  admissionNo: alumniTable.admissionNo,
  dateOfBirth: alumniTable.dateOfBirth,
  address: alumniTable.address,
  achievements: alumniTable.achievements,
  currentStatus: alumniTable.currentStatus,
};

const ALUMNI_FULL_COLUMNS = {
  ...ALUMNI_LITE_COLUMNS,
  photo: alumniTable.photo,
};

const INACTIVATION_FULL_COLUMNS = {
  id: inactivationRequestsTable.id,
  studentId: inactivationRequestsTable.studentId,
  studentName: inactivationRequestsTable.studentName,
  studentClass: inactivationRequestsTable.studentClass,
  teacherId: inactivationRequestsTable.teacherId,
  teacherName: inactivationRequestsTable.teacherName,
  reason: inactivationRequestsTable.reason,
  documentBase64: inactivationRequestsTable.documentBase64,
  documentName: inactivationRequestsTable.documentName,
  documentMimeType: inactivationRequestsTable.documentMimeType,
  status: inactivationRequestsTable.status,
  adminNote: inactivationRequestsTable.adminNote,
  createdAt: inactivationRequestsTable.createdAt,
  updatedAt: inactivationRequestsTable.updatedAt,
  reviewedAt: inactivationRequestsTable.reviewedAt,
};

export function createPgAdapter(db: DB): DataAdapter {
  return {
    // ── Classes ───────────────────────────────────────────────────────────────
    classes: {
      async list() {
        const rows = await db.select({ name: classesTable.name }).from(classesTable).orderBy(asc(classesTable.name));
        return rows.map((r) => r.name);
      },
      async create(name: string) {
        const [cls] = await db.insert(classesTable).values({ name }).returning({ name: classesTable.name });
        return cls;
      },
      async rename(oldName, newName) {
        const [updated] = await db
          .update(classesTable)
          .set({ name: newName })
          .where(eq(classesTable.name, oldName))
          .returning({ name: classesTable.name });
        return updated ?? null;
      },
      async delete(name) {
        const deleted = await db.delete(classesTable).where(eq(classesTable.name, name)).returning({ name: classesTable.name });
        return deleted.length > 0;
      },
    },

    // ── Sections ──────────────────────────────────────────────────────────────
    sections: {
      async list() {
        const [rows, assignedRows] = await Promise.all([
          db.select({ name: sectionsTable.name }).from(sectionsTable),
          db
            .selectDistinct({ name: studentsTable.section })
            .from(studentsTable)
            .where(and(isNotNull(studentsTable.section), drizzleSql`TRIM(${studentsTable.section}) <> ''`)),
        ]);
        return Array.from(new Set([
          ...rows.map((r) => r.name),
          ...assignedRows.map((r) => r.name).filter((name): name is string => Boolean(name?.trim())),
        ])).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
      },
      async create(name: string) {
        const [sec] = await db.insert(sectionsTable).values({ name }).returning({ name: sectionsTable.name });
        return sec;
      },
      async rename(oldName, newName) {
        return db.transaction(async (tx) => {
          const [updated] = await tx
            .update(sectionsTable)
            .set({ name: newName })
            .where(eq(sectionsTable.name, oldName))
            .returning({ name: sectionsTable.name });
          const reassigned = await tx
            .update(studentsTable)
            .set({ section: newName })
            .where(eq(studentsTable.section, oldName))
            .returning({ id: studentsTable.id });
          if (updated) {
            return updated;
          }
          if (reassigned.length === 0) {
            return null;
          }
          const [created] = await tx.insert(sectionsTable).values({ name: newName }).returning({ name: sectionsTable.name });
          return created;
        });
      },
      async delete(name) {
        return db.transaction(async (tx) => {
          const deleted = await tx.delete(sectionsTable).where(eq(sectionsTable.name, name)).returning({ name: sectionsTable.name });
          const cleared = await tx
            .update(studentsTable)
            .set({ section: null })
            .where(eq(studentsTable.section, name))
            .returning({ id: studentsTable.id });
          return deleted.length > 0 || cleared.length > 0;
        });
      },
    },

    // ── Students ──────────────────────────────────────────────────────────────
    students: {
      async list(includeGraduated = false, opts = {}) {
        const conditions: any[] = [];
        if (!includeGraduated) {
          conditions.push(drizzleSql`COALESCE(${studentsTable.status}, 'active') <> 'graduated'`);
        }
        if (opts.className) {
          const target = String(opts.className).trim().toLowerCase();
          conditions.push(drizzleSql`LOWER(TRIM(${studentsTable.class})) = ${target}`);
        }
        const since = parseSinceDate(opts.updatedSince);
        if (since) conditions.push(gte(studentsTable.updatedAt, since));
        let query: any = db.select(STUDENT_FULL_COLUMNS).from(studentsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(studentsTable.createdAt));
        const limit = parseLimit(opts.limit);
        const offset = parseOffset(opts.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async listLite(includeGraduated = false, opts = {}) {
        const conditions: any[] = [];
        if (!includeGraduated) {
          conditions.push(drizzleSql`COALESCE(${studentsTable.status}, 'active') <> 'graduated'`);
        }
        if (opts.className) {
          const target = String(opts.className).trim().toLowerCase();
          conditions.push(drizzleSql`LOWER(TRIM(${studentsTable.class})) = ${target}`);
        }
        const since = parseSinceDate(opts.updatedSince);
        if (since) conditions.push(gte(studentsTable.updatedAt, since));
        let query: any = db.select(STUDENT_LITE_COLUMNS).from(studentsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(studentsTable.createdAt));
        const limit = parseLimit(opts.limit);
        const offset = parseOffset(opts.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async getById(id: string) {
        const [row] = await db
          .select(STUDENT_FULL_COLUMNS)
          .from(studentsTable)
          .where(eq(studentsTable.id, String(id)))
          .limit(1);
        return row ?? null;
      },
      async getPhoto(id: string) {
        const [row] = await db
          .select({ photo: studentsTable.photo })
          .from(studentsTable)
          .where(eq(studentsTable.id, String(id)))
          .limit(1);
        return row?.photo ?? null;
      },
      async listByClassLite(className: string, includeGraduated = false) {
        const target = String(className ?? "").trim().toLowerCase();
        const classCond = drizzleSql`LOWER(TRIM(${studentsTable.class})) = ${target}`;
        const whereCond = includeGraduated
          ? classCond
          : and(classCond, drizzleSql`COALESCE(${studentsTable.status}, 'active') <> 'graduated'`);
        return db
          .select({
            id: studentsTable.id,
            name: studentsTable.name,
            class: studentsTable.class,
            section: studentsTable.section,
            rollNumber: studentsTable.rollNumber,
            status: studentsTable.status,
            admissionNo: studentsTable.admissionNo,
          })
          .from(studentsTable)
          .where(whereCond);
      },
      async findByAdmissionNo(admissionNo: string) {
        const target = String(admissionNo ?? "").trim().toLowerCase();
        if (!target) return null;
        const [row] = await db
          .select(STUDENT_FULL_COLUMNS)
          .from(studentsTable)
          .where(drizzleSql`LOWER(TRIM(COALESCE(${studentsTable.admissionNo}, ''))) = ${target}`)
          .limit(1);
        return row ?? null;
      },
      async create(data: any) {
        const gender = typeof data.gender === "string" ? (data.gender.trim() || null) : (data.gender ?? null);
        const caste = typeof data.caste === "string" ? (data.caste.trim() || null) : (data.caste ?? null);
        const values: any = {
          name: data.name, fatherName: data.fatherName ?? "", motherName: data.motherName ?? "",
          mobileNumber: data.mobileNumber ?? "", class: data.class, section: data.section ?? null,
          admissionNo: data.admissionNo ?? null, rollNumber: data.rollNumber,
          dateOfBirth: data.dateOfBirth ?? "", address: data.address ?? null, photo: data.photo ?? null,
          gender, caste,
          annualFee: data.annualFee ?? null, discountType: data.discountType ?? null,
          discountValue: data.discountValue ?? null,
          status: data.status ?? "active",
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(studentsTable).values(values).returning();
        return row;
      },
      async update(id, data: any) {
        // Build setValues from only the fields that are explicitly provided so
        // a partial update (e.g. only { class }) never nulls out other columns.
        const setValues: any = {};
        if (data.name !== undefined) setValues.name = data.name;
        if (data.fatherName !== undefined) setValues.fatherName = data.fatherName;
        if (data.motherName !== undefined) setValues.motherName = data.motherName;
        if (data.mobileNumber !== undefined) setValues.mobileNumber = data.mobileNumber;
        if (data.class !== undefined) setValues.class = data.class;
        if ("section" in data) setValues.section = data.section ?? null;
        if ("admissionNo" in data) setValues.admissionNo = data.admissionNo ?? null;
        if (data.rollNumber !== undefined) setValues.rollNumber = data.rollNumber;
        if (data.dateOfBirth !== undefined) setValues.dateOfBirth = data.dateOfBirth;
        if ("address" in data) setValues.address = data.address ?? null;
        if ("photo" in data) setValues.photo = data.photo ?? null;
        if ("gender" in data) {
          setValues.gender = typeof data.gender === "string" ? (data.gender.trim() || null) : (data.gender ?? null);
        }
        if ("caste" in data) {
          setValues.caste = typeof data.caste === "string" ? (data.caste.trim() || null) : (data.caste ?? null);
        }
        if ("annualFee" in data) setValues.annualFee = data.annualFee ?? null;
        if ("discountType" in data) setValues.discountType = data.discountType ?? null;
        if ("discountValue" in data) setValues.discountValue = data.discountValue ?? null;
        if (data.status !== undefined) setValues.status = data.status;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(studentsTable).set(setValues).where(eq(studentsTable.id, id)).returning();
        return row ?? null;
      },
      async delete(id) {
        await db.delete(studentsTable).where(eq(studentsTable.id, id));
      },
      async setStatus(id, status) {
        const [row] = await db
          .update(studentsTable)
          .set({ status })
          .where(eq(studentsTable.id, id))
          .returning();
        return row ?? null;
      },
    },

    // ── Teachers ──────────────────────────────────────────────────────────────
    teachers: {
      async list(opts = {}) {
        const conditions: any[] = [];
        const since = parseSinceDate(opts.updatedSince);
        if (since) conditions.push(gte(teachersTable.updatedAt, since));
        let query: any = db.select(TEACHER_FULL_COLUMNS).from(teachersTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(teachersTable.createdAt));
        const limit = parseLimit(opts.limit);
        const offset = parseOffset(opts.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async getById(id: string) {
        const [row] = await db
          .select(TEACHER_FULL_COLUMNS)
          .from(teachersTable)
          .where(eq(teachersTable.id, String(id)))
          .limit(1);
        return row ?? null;
      },
      async findByUsername(username: string) {
        const target = String(username ?? "").trim().toLowerCase();
        if (!target) return null;
        const [row] = await db
          .select(TEACHER_FULL_COLUMNS)
          .from(teachersTable)
          .where(drizzleSql`LOWER(TRIM(${teachersTable.username})) = ${target}`)
          .limit(1);
        return row ?? null;
      },
      async listLite(opts = {}) {
        const conditions: any[] = [];
        const since = parseSinceDate(opts.updatedSince);
        if (since) conditions.push(gte(teachersTable.updatedAt, since));
        let query: any = db.select(TEACHER_LITE_COLUMNS).from(teachersTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(teachersTable.createdAt));
        const limit = parseLimit(opts.limit);
        const offset = parseOffset(opts.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async create(data: any) {
        const values: any = {
          name: data.name, subject: data.subject ?? "", mobileNumber: data.mobileNumber ?? "",
          salary: data.salary ?? 0, username: data.username, password: data.password ?? "",
          joinDate: data.joinDate ?? "", photo: data.photo ?? null,
          permissions: data.permissions ?? {
            addStudent: false, feeCollection: false, manageClasses: false,
            manageExams: false, manageResults: false, promoteStudents: false, sendFeeReminder: false,
            allowMarkEdit: false, uploadStudyMaterial: false, giveAssignment: false, manageClassRoutine: false,
          },
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(teachersTable).values(values).returning();
        return row;
      },
      async update(id, data: any) {
        // Only update fields that are explicitly provided — a partial update
        // (e.g. only permissions) must not overwrite unrelated columns with null.
        const setValues: any = {};
        if (data.name !== undefined) setValues.name = data.name;
        if (data.subject !== undefined) setValues.subject = data.subject;
        if (data.mobileNumber !== undefined) setValues.mobileNumber = data.mobileNumber;
        if (data.salary !== undefined) setValues.salary = data.salary;
        if (data.username !== undefined) setValues.username = data.username;
        if (data.password !== undefined) setValues.password = data.password;
        if (data.joinDate !== undefined) setValues.joinDate = data.joinDate;
        if ("photo" in data) setValues.photo = data.photo ?? null;
        if (data.permissions !== undefined) setValues.permissions = data.permissions;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(teachersTable).set(setValues).where(eq(teachersTable.id, id)).returning();
        return row ?? null;
      },
      async updatePermissions(id, permissions) {
        const updated = await db
          .update(teachersTable)
          .set({ permissions })
          .where(eq(teachersTable.id, id))
          .returning({ id: teachersTable.id });
        return updated.length > 0;
      },
      async delete(id) {
        await db.delete(teachersTable).where(eq(teachersTable.id, id));
      },
    },

    // ── App Settings ───────────────────────────────────────────────────────────
    appSettings: {
      async get(key) {
        const [row] = await db.select(APP_SETTINGS_COLUMNS).from(appSettingsTable).where(eq(appSettingsTable.key, key)).limit(1);
        return row ?? null;
      },
      async set(key, value) {
        const updatedAt = new Date();
        // Avoid RETURNING * so multi-MB JSONB blobs (branding, QR chunks,
        // notifications, sessions) are not echoed back across Supabase egress.
        await db
          .insert(appSettingsTable)
          .values({ key, value, updatedAt })
          .onConflictDoUpdate({
            target: appSettingsTable.key,
            set: { value: drizzleSql`excluded.value`, updatedAt },
          });
        return { key, value, updatedAt };
      },
    },

    // ── Subjects ──────────────────────────────────────────────────────────────
    subjects: {
      async list() {
        const rows = await db.select({ name: subjectsTable.name }).from(subjectsTable).orderBy(asc(subjectsTable.name));
        return rows.map((r) => r.name);
      },
      async create(name, id) {
        const values: any = { name: String(name).trim() };
        if (id) values.id = id;
        const [row] = await db.insert(subjectsTable).values(values).returning({ name: subjectsTable.name });
        return row;
      },
      async delete(name) {
        await db.delete(subjectsTable).where(eq(subjectsTable.name, name));
      },
    },

    // ── Attendance ────────────────────────────────────────────────────────────
    attendance: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.date) conditions.push(eq(attendanceRecordsTable.date, filters.date));
        if (filters.className) conditions.push(eq(attendanceRecordsTable.class, filters.className));
        if (filters.studentId) conditions.push(eq(attendanceRecordsTable.studentId, filters.studentId));
        if (filters.fromDate) conditions.push(gte(attendanceRecordsTable.date, filters.fromDate));
        if (filters.toDate) conditions.push(lte(attendanceRecordsTable.date, filters.toDate));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(attendanceRecordsTable.updatedAt, since));
        let query: any = db.select(ATTENDANCE_COLUMNS).from(attendanceRecordsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(attendanceRecordsTable.date));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async listByStudent(studentId: string) {
        return db
          .select(ATTENDANCE_COLUMNS)
          .from(attendanceRecordsTable)
          .where(eq(attendanceRecordsTable.studentId, String(studentId)))
          .orderBy(asc(attendanceRecordsTable.date));
      },
      async getStudentSummary(studentId: string) {
        const rows = await db
          .select({
            status: attendanceRecordsTable.status,
            count: drizzleSql<number>`COUNT(*)::int`,
          })
          .from(attendanceRecordsTable)
          .where(eq(attendanceRecordsTable.studentId, String(studentId)))
          .groupBy(attendanceRecordsTable.status);
        let present = 0;
        let absent = 0;
        let holiday = 0;
        let leave = 0;
        for (const row of rows) {
          const count = Number(row.count ?? 0) || 0;
          if (row.status === "present") present += count;
          else if (row.status === "absent") absent += count;
          else if (row.status === "holiday") holiday += count;
          else if (row.status === "leave" || row.status === "inactive") leave += count;
        }
        return { present, absent, holiday, leave, totalClasses: present + absent };
      },
      async bulkUpsert(date, cls, records) {
        // Wrapped in a transaction so a crash between delete and insert
        // cannot leave attendance for this date/class partially wiped.
        return db.transaction(async (tx) => {
          await tx.delete(attendanceRecordsTable).where(
            and(eq(attendanceRecordsTable.date, date), eq(attendanceRecordsTable.class, cls)),
          );
          const values = records.map((r: any) => ({
            ...(r.id ? { id: r.id } : {}),
            studentId: r.studentId, studentName: r.studentName, class: r.class,
            date: r.date, status: r.status, takenBy: r.takenBy,
          }));
          return tx.insert(attendanceRecordsTable).values(values).returning();
        });
      },
      async reconcileGeneratedHolidays(date, records) {
        await db.transaction(async (tx) => {
          await tx.delete(attendanceRecordsTable).where(and(
            eq(attendanceRecordsTable.date, date),
            eq(attendanceRecordsTable.status, "holiday"),
            drizzleSql`${attendanceRecordsTable.takenBy} LIKE 'System — %'`,
          ));

          const existingRows = await tx
            .select({
              studentId: attendanceRecordsTable.studentId,
              class: attendanceRecordsTable.class,
              status: attendanceRecordsTable.status,
              takenBy: attendanceRecordsTable.takenBy,
            })
            .from(attendanceRecordsTable)
            .where(eq(attendanceRecordsTable.date, date));
          const occupied = new Set(
            existingRows
              .filter(row => !(
                row.status === "holiday" &&
                String(row.takenBy ?? "").startsWith("System — ")
              ))
              .map(row => JSON.stringify([row.studentId, row.class])),
          );
          const values: any[] = [];

          for (const record of records) {
            if (
              record.date !== date ||
              record.status !== "holiday" ||
              !String(record.takenBy ?? "").startsWith("System — ")
            ) {
              continue;
            }
            const key = JSON.stringify([record.studentId, record.class]);
            if (occupied.has(key)) continue;
            occupied.add(key);
            values.push({
              ...(record.id ? { id: record.id } : {}),
              studentId: record.studentId,
              studentName: record.studentName,
              class: record.class,
              date: record.date,
              status: record.status,
              takenBy: record.takenBy,
            });
          }

          if (values.length) {
            await tx.insert(attendanceRecordsTable).values(values);
          }
        });
      },
      async clearGeneratedHolidaysExcept(dates) {
        const predicates = [
          eq(attendanceRecordsTable.status, "holiday"),
          drizzleSql`${attendanceRecordsTable.takenBy} LIKE 'System — %'`,
        ];
        if (dates.length) predicates.push(notInArray(attendanceRecordsTable.date, dates));
        await db.delete(attendanceRecordsTable).where(and(...predicates));
      },
      async checkAndMarkInactive(date, cls, absentStudentIds) {
        if (!absentStudentIds.length) return [];

        // Get class absent limits from settings
        const settingRow = await db
          .select({ value: appSettingsTable.value })
          .from(appSettingsTable)
          .where(eq(appSettingsTable.key, "class_absent_limits"))
          .limit(1);
        const limits: Record<string, number> = (settingRow[0]?.value as any) ?? {};
        const limit = limits[cls];
        if (!limit || limit <= 0) return [];

        const inactivated: string[] = [];

        for (const studentId of absentStudentIds) {
          // Only fetch the most recent (limit + 1) rows needed to determine streak
          const records = await db
            .select({ date: attendanceRecordsTable.date, status: attendanceRecordsTable.status })
            .from(attendanceRecordsTable)
            .where(eq(attendanceRecordsTable.studentId, studentId))
            .orderBy(desc(attendanceRecordsTable.date))
            .limit(limit + 1);

          // Count consecutive absents from the most recent record
          let consecutiveAbsents = 0;
          for (const record of records) {
            if (record.status === "absent") {
              consecutiveAbsents++;
            } else {
              break; // present or holiday breaks the streak
            }
          }

          if (consecutiveAbsents >= limit) {
            // Mark student inactive only if currently active
            const [updated] = await db
              .update(studentsTable)
              .set({ status: "inactive" })
              .where(and(eq(studentsTable.id, studentId), eq(studentsTable.status, "active")))
              .returning({ id: studentsTable.id });
            if (updated) {
              // Keep the transition date in attendance history so reports can
              // show inactive days and include them in the denominator.
              await db
                .delete(attendanceRecordsTable)
                .where(and(
                  eq(attendanceRecordsTable.studentId, studentId),
                  eq(attendanceRecordsTable.date, date),
                ));
              const student = await db
                .select({ studentName: studentsTable.name })
                .from(studentsTable)
                .where(eq(studentsTable.id, studentId))
                .limit(1);
              await db.insert(attendanceRecordsTable).values({
                studentId,
                studentName: student[0]?.studentName ?? "",
                class: cls,
                date,
                status: "inactive",
                takenBy: "System",
              });
              inactivated.push(studentId);
            }
          }
        }

        return inactivated;
      },
    },

    // ── Inactivation Requests ─────────────────────────────────────────────────
    inactivationRequests: {
      async list() {
        return db
          .select(INACTIVATION_FULL_COLUMNS)
          .from(inactivationRequestsTable)
          .orderBy(desc(inactivationRequestsTable.createdAt));
      },
      async listLite(filters = {}) {
        const conditions: any[] = [];
        if (filters.status) conditions.push(eq(inactivationRequestsTable.status, filters.status));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(inactivationRequestsTable.updatedAt, since));
        let query: any = db.select(INACTIVATION_LITE_COLUMNS).from(inactivationRequestsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(desc(inactivationRequestsTable.createdAt));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async get(id) {
        const [row] = await db
          .select(INACTIVATION_FULL_COLUMNS)
          .from(inactivationRequestsTable)
          .where(eq(inactivationRequestsTable.id, id))
          .limit(1);
        return row ?? null;
      },
      async listByStudent(studentId) {
        return db
          .select(INACTIVATION_LITE_COLUMNS)
          .from(inactivationRequestsTable)
          .where(eq(inactivationRequestsTable.studentId, studentId))
          .orderBy(desc(inactivationRequestsTable.createdAt));
      },
      async create(data: any) {
        const values: any = {
          studentId: data.studentId,
          studentName: data.studentName ?? "",
          studentClass: data.studentClass ?? "",
          teacherId: data.teacherId,
          teacherName: data.teacherName ?? "",
          reason: data.reason,
          documentBase64: data.documentBase64 ?? null,
          documentName: data.documentName ?? null,
          documentMimeType: data.documentMimeType ?? null,
          status: "pending",
        };
        if (data.id) values.id = data.id;
        const [row] = await db
          .insert(inactivationRequestsTable)
          .values(values)
          .returning(INACTIVATION_LITE_COLUMNS);
        return row;
      },
      async updateStatus(id, status, adminNote) {
        const [row] = await db
          .update(inactivationRequestsTable)
          .set({
            status,
            adminNote: adminNote ?? null,
            reviewedAt: new Date(),
          })
          .where(eq(inactivationRequestsTable.id, id))
          .returning(INACTIVATION_LITE_COLUMNS);
        if (!row) return null;

        // If approved, reactivate the student
        if (status === "approved") {
          await db
            .update(studentsTable)
            .set({ status: "active" })
            .where(eq(studentsTable.id, row.studentId));
        }

        return row;
      },
      async clearDocument(id) {
        const [row] = await db
          .update(inactivationRequestsTable)
          .set({
            documentBase64: null,
            documentName: null,
            documentMimeType: null,
          })
          .where(eq(inactivationRequestsTable.id, id))
          .returning(INACTIVATION_LITE_COLUMNS);
        return row ?? null;
      },
      async delete(id) {
        const deleted = await db
          .delete(inactivationRequestsTable)
          .where(eq(inactivationRequestsTable.id, id))
          .returning({ id: inactivationRequestsTable.id });
        return deleted.length > 0;
      },
    },

    // ── Exams ─────────────────────────────────────────────────────────────────
    exams: {
      async list(opts = {}) {
        const since = parseSinceDate(opts.updatedSince);
        const query = db.select(EXAM_COLUMNS).from(examsTable).orderBy(asc(examsTable.date));
        return since ? query.where(gte(examsTable.updatedAt, since)) : query;
      },
      async create(data: any) {
        const values: any = {
          name: data.name, class: data.class, subjects: data.subjects ?? [],
          subjectSchedule: data.subjectSchedule ?? null,
          classSubjects: data.classSubjects ?? null,
          date: data.date ?? "", maxMarks: data.maxMarks ?? 100,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(examsTable).values(values).returning(EXAM_COLUMNS);
        return row;
      },
      async update(id, data: any) {
        // Only update fields that are explicitly provided.
        const setValues: any = {};
        if (data.name !== undefined) setValues.name = data.name;
        if (data.class !== undefined) setValues.class = data.class;
        if (data.subjects !== undefined) setValues.subjects = data.subjects;
        if ("subjectSchedule" in data) setValues.subjectSchedule = data.subjectSchedule ?? null;
        if ("classSubjects" in data) setValues.classSubjects = data.classSubjects ?? null;
        if (data.date !== undefined) setValues.date = data.date;
        if (data.maxMarks !== undefined) setValues.maxMarks = data.maxMarks;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(examsTable).set(setValues).where(eq(examsTable.id, id)).returning(EXAM_COLUMNS);
        return row ?? null;
      },
      async delete(id) {
        await db.delete(examsTable).where(eq(examsTable.id, id));
      },
    },

    // ── Exam Results ──────────────────────────────────────────────────────────
    examResults: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.examId) conditions.push(eq(examResultsTable.examId, filters.examId));
        if (filters.className) conditions.push(eq(examResultsTable.class, filters.className));
        if (filters.studentId) conditions.push(eq(examResultsTable.studentId, filters.studentId));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(examResultsTable.updatedAt, since));
        let query: any = db.select(EXAM_RESULT_COLUMNS).from(examResultsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(examResultsTable.createdAt));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async listByStudent(studentId: string) {
        return db
          .select(EXAM_RESULT_COLUMNS)
          .from(examResultsTable)
          .where(eq(examResultsTable.studentId, String(studentId)));
      },
      async listByExam(examId: string) {
        return db
          .select(EXAM_RESULT_COLUMNS)
          .from(examResultsTable)
          .where(eq(examResultsTable.examId, String(examId)));
      },
      async create(data: any) {
        const values: any = {
          examId: data.examId, studentId: data.studentId, studentName: data.studentName,
          class: data.class, rollNumber: data.rollNumber, marks: data.marks,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(examResultsTable).values(values).returning();
        return row;
      },
      async bulkUpsert(results) {
        const values = results.map((r: any) => ({
          ...(r.id ? { id: r.id } : {}),
          examId: r.examId, studentId: r.studentId, studentName: r.studentName,
          class: r.class, rollNumber: r.rollNumber, marks: r.marks,
        }));
        return db
          .insert(examResultsTable)
          .values(values)
          .onConflictDoUpdate({
            target: [examResultsTable.examId, examResultsTable.studentId],
            set: {
              // Use excluded.* so the incoming values actually replace the stored ones.
              // Previously this referenced the table columns directly, making every
              // conflict update a no-op that left old marks in place.
              marks: drizzleSql`excluded.marks`,
              studentName: drizzleSql`excluded.student_name`,
              rollNumber: drizzleSql`excluded.roll_number`,
            },
          })
          .returning();
      },
      /** Replace one subject's marks without touching other subjects. */
      async replaceSubjectMarks(examId, cls, subject, rows) {
        const existing = await db
          .select({
            id: examResultsTable.id,
            studentId: examResultsTable.studentId,
            marks: examResultsTable.marks,
          })
          .from(examResultsTable)
          .where(and(eq(examResultsTable.examId, examId), eq(examResultsTable.class, cls)));
        const byStudentId = new Map(rows.map((row) => [row.studentId, row]));

        for (const result of existing) {
          const nextMarks = { ...((result.marks ?? {}) as Record<string, unknown>) };
          delete nextMarks[subject];
          const replacement = byStudentId.get(result.studentId);
          if (replacement) nextMarks[subject] = replacement.mark;
          await db
            .update(examResultsTable)
            .set({ marks: nextMarks })
            .where(eq(examResultsTable.id, result.id));
          byStudentId.delete(result.studentId);
        }

        for (const row of byStudentId.values()) {
          await db.insert(examResultsTable).values({
            examId,
            studentId: row.studentId,
            studentName: row.studentName,
            class: cls,
            rollNumber: row.rollNumber,
            marks: { [subject]: row.mark },
          });
        }
      },
    },

    // ── Mark Submissions ──────────────────────────────────────────────────────
    markSubmissions: {
      async list(opts = {}) {
        const since = parseSinceDate(opts.updatedSince);
        const query = db.select(MARK_SUBMISSION_COLUMNS).from(markSubmissionsTable).orderBy(asc(markSubmissionsTable.createdAt));
        return since ? query.where(gte(markSubmissionsTable.updatedAt, since)) : query;
      },
      async get(examId, cls, subject) {
        const [row] = await db
          .select(MARK_SUBMISSION_COLUMNS)
          .from(markSubmissionsTable)
          .where(and(
            eq(markSubmissionsTable.examId, examId),
            eq(markSubmissionsTable.class, cls),
            eq(markSubmissionsTable.subject, subject),
          ))
          .limit(1);
        return row ?? null;
      },
      async upsert(data) {
        const values: any = {
          examId: data.examId,
          class: data.class,
          subject: data.subject,
          status: data.status,
          teacherId: data.teacherId ?? null,
          teacherName: data.teacherName ?? null,
          submittedAt: data.submittedAt ?? null,
          lockedBy: data.lockedBy ?? null,
          lockedAt: data.lockedAt ?? null,
        };
        const [row] = await db
          .insert(markSubmissionsTable)
          .values(values)
          .onConflictDoUpdate({
            target: [markSubmissionsTable.examId, markSubmissionsTable.class, markSubmissionsTable.subject],
            set: {
              status: drizzleSql`excluded.status`,
              teacherId: drizzleSql`excluded.teacher_id`,
              teacherName: drizzleSql`excluded.teacher_name`,
              submittedAt: drizzleSql`excluded.submitted_at`,
              lockedBy: drizzleSql`excluded.locked_by`,
              lockedAt: drizzleSql`excluded.locked_at`,
            },
          })
          .returning(MARK_SUBMISSION_COLUMNS);
        return row;
      },
    },

    // ── Mark Audit Log ────────────────────────────────────────────────────────
    markAuditLog: {
      async list(opts = {}) {
        const since = parseSinceDate(opts.updatedSince);
        let query: any = db.select(MARK_AUDIT_LOG_COLUMNS).from(markAuditLogTable);
        if (since) query = query.where(gte(markAuditLogTable.createdAt, since));
        query = query.orderBy(asc(markAuditLogTable.createdAt));
        const limit = parseLimit(opts.limit);
        if (limit !== undefined) query = query.limit(limit);
        return query;
      },
      async create(data) {
        const [row] = await db.insert(markAuditLogTable).values({
          examId: data.examId,
          class: data.class,
          subject: data.subject,
          action: data.action,
          actorId: data.actorId,
          actorName: data.actorName,
          actorRole: data.actorRole,
          notes: data.notes ?? null,
        }).returning(MARK_AUDIT_LOG_COLUMNS);
        return row;
      },
    },

    // ── Fee Types ─────────────────────────────────────────────────────────────
    feeTypes: {
      async list(opts = {}) {
        const since = parseSinceDate(opts.updatedSince);
        const query = db.select(FEE_TYPE_COLUMNS).from(feeTypesTable).orderBy(asc(feeTypesTable.createdAt));
        return since ? query.where(gte(feeTypesTable.updatedAt, since)) : query;
      },
      async create(data: any) {
        const values: any = {
          name: data.name, amount: data.amount ?? 0, description: data.description ?? "", category: data.category ?? null,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(feeTypesTable).values(values).returning(FEE_TYPE_COLUMNS);
        return row;
      },
      async update(id, data: any) {
        const setValues: any = {};
        if (data.name !== undefined) setValues.name = data.name;
        if (data.amount !== undefined) setValues.amount = data.amount;
        if (data.description !== undefined) setValues.description = data.description;
        if ("category" in data) setValues.category = data.category ?? null;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(feeTypesTable).set(setValues).where(eq(feeTypesTable.id, id)).returning(FEE_TYPE_COLUMNS);
        return row ?? null;
      },
      async delete(id) {
        await db.delete(feeTypesTable).where(eq(feeTypesTable.id, id));
      },
    },

    // ── Fee Records ───────────────────────────────────────────────────────────
    feeRecords: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.studentId) conditions.push(eq(feeRecordsTable.studentId, filters.studentId));
        if (filters.fromDate) conditions.push(gte(feeRecordsTable.date, filters.fromDate));
        if (filters.toDate) conditions.push(lte(feeRecordsTable.date, filters.toDate));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(feeRecordsTable.updatedAt, since));
        let query: any = db.select(FEE_RECORD_COLUMNS).from(feeRecordsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(feeRecordsTable.date));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async getById(id: string) {
        const [row] = await db
          .select(FEE_RECORD_COLUMNS)
          .from(feeRecordsTable)
          .where(eq(feeRecordsTable.id, String(id)))
          .limit(1);
        return row ?? null;
      },
      async findExistingRefs(ids: string[], receiptNumbers: string[]) {
        const cleanIds = Array.from(new Set(ids.map((v) => String(v ?? "").trim()).filter(Boolean)));
        const cleanReceipts = Array.from(new Set(receiptNumbers.map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean)));
        if (cleanIds.length === 0 && cleanReceipts.length === 0) {
          return { ids: new Set<string>(), receipts: new Set<string>() };
        }
        const conditions: any[] = [];
        if (cleanIds.length > 0) conditions.push(inArray(feeRecordsTable.id, cleanIds));
        if (cleanReceipts.length > 0) {
          conditions.push(inArray(drizzleSql`LOWER(TRIM(COALESCE(${feeRecordsTable.receiptNumber}, '')))`, cleanReceipts));
        }
        const rows = await db
          .select({ id: feeRecordsTable.id, receiptNumber: feeRecordsTable.receiptNumber })
          .from(feeRecordsTable)
          .where(conditions.length === 1 ? conditions[0] : or(...conditions));
        return {
          ids: new Set(rows.map((r) => String(r.id).trim()).filter(Boolean)),
          receipts: new Set(rows.map((r) => String(r.receiptNumber ?? "").trim().toLowerCase()).filter(Boolean)),
        };
      },
      async listByStudent(studentId: string) {
        return db
          .select(FEE_RECORD_COLUMNS)
          .from(feeRecordsTable)
          .where(eq(feeRecordsTable.studentId, String(studentId)))
          .orderBy(asc(feeRecordsTable.date));
      },
      async create(data: any) {
        const values: any = {
          studentId: data.studentId, studentName: data.studentName ?? "", class: data.class ?? "",
          amount: data.amount, date: data.date ?? "", description: data.description ?? "",
          feeTypeId: data.feeTypeId ?? null, feeTypeName: data.feeTypeName ?? null,
          collectedBy: data.collectedBy ?? "", receiptNumber: data.receiptNumber ?? null,
          paymentMethod: data.paymentMethod ?? null, feeCategory: data.feeCategory ?? null,
          discountApplied: data.discountApplied ?? null,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(feeRecordsTable).values(values).returning();
        return row;
      },
      async update(id, data: any) {
        const setValues: any = {};
        for (const key of ["amount", "date", "description", "paymentMethod"]) {
          if (data[key] !== undefined) setValues[key] = data[key];
        }
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db
          .update(feeRecordsTable)
          .set(setValues)
          .where(eq(feeRecordsTable.id, id))
          .returning();
        return row ?? null;
      },
      async delete(id) {
        await db.delete(feeRecordsTable).where(eq(feeRecordsTable.id, id));
      },
    },

    // ── Salary Records ────────────────────────────────────────────────────────
    salaryRecords: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.teacherId) conditions.push(eq(salaryRecordsTable.teacherId, filters.teacherId));
        if (filters.year !== undefined) conditions.push(eq(salaryRecordsTable.year, Number(filters.year)));
        if (filters.month) conditions.push(eq(salaryRecordsTable.month, filters.month));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(salaryRecordsTable.updatedAt, since));
        let query: any = db.select(SALARY_RECORD_COLUMNS).from(salaryRecordsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(salaryRecordsTable.createdAt));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async create(data: any) {
        const values: any = {
          teacherId: data.teacherId, teacherName: data.teacherName ?? "", month: data.month,
          year: data.year, amount: data.amount ?? 0, status: data.status ?? "pending",
          paidDate: data.paidDate ?? null, receiptNumber: data.receiptNumber ?? null,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(salaryRecordsTable).values(values).returning(SALARY_RECORD_COLUMNS);
        return row;
      },
      async update(id, data: any) {
        const setValues: any = {};
        if (data.month !== undefined) setValues.month = data.month;
        if (data.year !== undefined) setValues.year = Number(data.year);
        if (data.status !== undefined) setValues.status = data.status;
        if ("paidDate" in data) setValues.paidDate = data.paidDate ?? null;
        if ("receiptNumber" in data) setValues.receiptNumber = data.receiptNumber ?? null;
        if (data.amount !== undefined) setValues.amount = data.amount;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(salaryRecordsTable).set(setValues).where(eq(salaryRecordsTable.id, id)).returning(SALARY_RECORD_COLUMNS);
        return row ?? null;
      },
      async upsertByTeacher(teacherId, month, year, data) {
        const existing = await db
          .select({ id: salaryRecordsTable.id, amount: salaryRecordsTable.amount })
          .from(salaryRecordsTable)
          .where(and(
            eq(salaryRecordsTable.teacherId, teacherId),
            eq(salaryRecordsTable.month, month),
            eq(salaryRecordsTable.year, year),
          ))
          .limit(1);

        if (existing.length > 0) {
           const [row] = await db.update(salaryRecordsTable).set({
             status: data.status, paidDate: data.paidDate ?? null, receiptNumber: data.receiptNumber ?? null,
             amount: data.amount ?? existing[0].amount,
          }).where(eq(salaryRecordsTable.id, existing[0].id)).returning(SALARY_RECORD_COLUMNS);
          return { row, created: false };
        } else {
          const [row] = await db.insert(salaryRecordsTable).values({
            teacherId, teacherName: data.teacherName ?? "", month, year: Number(year),
            amount: data.amount ?? 0, status: data.status ?? "pending",
            paidDate: data.paidDate ?? null, receiptNumber: data.receiptNumber ?? null,
          }).returning(SALARY_RECORD_COLUMNS);
          return { row, created: true };
        }
      },
      async delete(id) {
        await db.delete(salaryRecordsTable).where(eq(salaryRecordsTable.id, id));
      },
    },

    // ── Teacher Attendance ─────────────────────────────────────────────────────
    teacherAttendance: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.teacherId) conditions.push(eq(teacherAttendanceRecordsTable.teacherId, filters.teacherId));
        if (filters.month) conditions.push(drizzleSql`${teacherAttendanceRecordsTable.date} LIKE ${filters.month + "%"}`);
        if (filters.fromDate) conditions.push(gte(teacherAttendanceRecordsTable.date, filters.fromDate));
        if (filters.toDate) conditions.push(lte(teacherAttendanceRecordsTable.date, filters.toDate));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(teacherAttendanceRecordsTable.updatedAt, since));
        let query: any = db.select(TEACHER_ATTENDANCE_COLUMNS).from(teacherAttendanceRecordsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(desc(teacherAttendanceRecordsTable.date));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async getByTeacherDate(teacherId, date) {
        const [row] = await db.select(TEACHER_ATTENDANCE_COLUMNS).from(teacherAttendanceRecordsTable)
          .where(and(eq(teacherAttendanceRecordsTable.teacherId, teacherId), eq(teacherAttendanceRecordsTable.date, date))).limit(1);
        return row ?? null;
      },
      async reconcileGeneratedHolidays(date, records) {
        await db.transaction(async (tx) => {
          await tx.delete(teacherAttendanceRecordsTable).where(and(
            eq(teacherAttendanceRecordsTable.date, date),
            eq(teacherAttendanceRecordsTable.status, "holiday"),
            eq(teacherAttendanceRecordsTable.faceVerificationMethod, "automatic_holiday"),
          ));

          const existingRows = await tx
            .select({
              teacherId: teacherAttendanceRecordsTable.teacherId,
              status: teacherAttendanceRecordsTable.status,
              faceVerificationMethod: teacherAttendanceRecordsTable.faceVerificationMethod,
            })
            .from(teacherAttendanceRecordsTable)
            .where(eq(teacherAttendanceRecordsTable.date, date));
          const occupied = new Set(
            existingRows
              .filter((row) => !(row.status === "holiday" && row.faceVerificationMethod === "automatic_holiday"))
              .map((row) => String(row.teacherId)),
          );
          const values: any[] = [];

          for (const record of records) {
            if (
              record.date !== date ||
              record.status !== "holiday" ||
              record.faceVerificationMethod !== "automatic_holiday"
            ) continue;
            const teacherId = String(record.teacherId ?? "");
            if (!teacherId || occupied.has(teacherId)) continue;
            occupied.add(teacherId);
            values.push({
              teacherId,
              teacherName: record.teacherName ?? "",
              date,
              status: "holiday",
              checkInAt: null,
              faceVerified: "false",
              faceVerificationMethod: "automatic_holiday",
              note: record.note ?? "System — Sunday",
            });
          }

          if (values.length) {
            await tx.insert(teacherAttendanceRecordsTable).values(values);
          }
        });
      },
      async clearGeneratedHolidaysExcept(dates) {
        const predicates = [
          eq(teacherAttendanceRecordsTable.status, "holiday"),
          eq(teacherAttendanceRecordsTable.faceVerificationMethod, "automatic_holiday"),
        ];
        if (dates.length) predicates.push(notInArray(teacherAttendanceRecordsTable.date, dates));
        await db.delete(teacherAttendanceRecordsTable).where(and(...predicates));
      },
      async create(data) {
        const values: any = {
          teacherId: data.teacherId, teacherName: data.teacherName ?? "", date: data.date,
          status: data.status ?? "present", checkInAt: data.checkInAt === null ? null : data.checkInAt ? new Date(data.checkInAt) : new Date(),
          checkInLatitude: data.checkInLatitude ?? null, checkInLongitude: data.checkInLongitude ?? null,
          autoCheckoutEnabled: false,
          distanceFromSchool: data.distanceFromSchool ?? null, faceVerified: String(Boolean(data.faceVerified)),
          faceVerificationMethod: data.faceVerificationMethod ?? null, note: data.note ?? null,
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(teacherAttendanceRecordsTable).values(values).returning();
        return row;
      },
      async createIfAbsent(teacherId, date, data) {
        try {
          const row = await this.create({ ...data, teacherId, date });
          return { row, created: true };
        } catch (error: any) {
          if (error?.code !== "23505") throw error;
          const row = await this.getByTeacherDate(teacherId, date);
          if (!row) throw error;
          return { row, created: false };
        }
      },
      async updateCheckOut(id, data) {
        const [row] = await db.update(teacherAttendanceRecordsTable).set({
          checkOutAt: data.checkOutAt ? new Date(data.checkOutAt) : new Date(),
          checkOutLatitude: data.checkOutLatitude ?? null, checkOutLongitude: data.checkOutLongitude ?? null,
          checkOutMethod: data.checkOutMethod ?? "manual",
        }).where(eq(teacherAttendanceRecordsTable.id, id)).returning();
        return row ?? null;
      },
      async setAutoCheckoutEnabled(id, teacherId, enabled) {
        const [row] = await db.update(teacherAttendanceRecordsTable)
          .set({ autoCheckoutEnabled: enabled })
          .where(and(
            eq(teacherAttendanceRecordsTable.id, id),
            eq(teacherAttendanceRecordsTable.teacherId, teacherId),
            isNull(teacherAttendanceRecordsTable.checkOutAt),
          ))
          .returning();
        return row ?? null;
      },
      async updateLastSchoolLocation(id, teacherId, data) {
        const at = new Date(data.at);
        const [row] = await db.update(teacherAttendanceRecordsTable)
          .set({
            lastSchoolAt: at,
            lastSchoolLatitude: data.latitude,
            lastSchoolLongitude: data.longitude,
          })
          .where(and(
            eq(teacherAttendanceRecordsTable.id, id),
            eq(teacherAttendanceRecordsTable.teacherId, teacherId),
            eq(teacherAttendanceRecordsTable.autoCheckoutEnabled, true),
            isNull(teacherAttendanceRecordsTable.checkOutAt),
            or(
              isNull(teacherAttendanceRecordsTable.lastSchoolAt),
              lt(teacherAttendanceRecordsTable.lastSchoolAt, at),
            ),
          ))
          .returning();
        return row ?? null;
      },
      async autoCheckOutIfOpen(id, data) {
        const [row] = await db.update(teacherAttendanceRecordsTable)
          .set({
            checkOutAt: new Date(data.checkOutAt),
            checkOutLatitude: data.checkOutLatitude,
            checkOutLongitude: data.checkOutLongitude,
            checkOutMethod: data.checkOutMethod,
          })
          .where(and(
            eq(teacherAttendanceRecordsTable.id, id),
            isNull(teacherAttendanceRecordsTable.checkOutAt),
          ))
          .returning();
        return row ?? null;
      },
      async listAutoCheckoutCandidates(date) {
        return db.select(TEACHER_AUTO_CHECKOUT_COLUMNS).from(teacherAttendanceRecordsTable).where(and(
          eq(teacherAttendanceRecordsTable.date, date),
          eq(teacherAttendanceRecordsTable.autoCheckoutEnabled, true),
          inArray(teacherAttendanceRecordsTable.status, ["present", "late"]),
          isNull(teacherAttendanceRecordsTable.checkOutAt),
        ));
      },
      async reset(teacherId) {
        const deleted = teacherId
          ? await db.delete(teacherAttendanceRecordsTable)
            .where(eq(teacherAttendanceRecordsTable.teacherId, teacherId))
            .returning({ id: teacherAttendanceRecordsTable.id })
          : await db.delete(teacherAttendanceRecordsTable)
            .returning({ id: teacherAttendanceRecordsTable.id });
        return deleted.length;
      },
    },

    // ── Teacher Leave Applications ─────────────────────────────────────────────
    teacherLeaveApplications: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.teacherId) conditions.push(eq(teacherLeaveApplicationsTable.teacherId, filters.teacherId));
        if (filters.status) conditions.push(eq(teacherLeaveApplicationsTable.status, filters.status));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(teacherLeaveApplicationsTable.updatedAt, since));
        const query = db.select(TEACHER_LEAVE_COLUMNS).from(teacherLeaveApplicationsTable).orderBy(desc(teacherLeaveApplicationsTable.createdAt));
        return conditions.length ? query.where(and(...conditions)) : query;
      },
      async create(data) {
        const values: any = {
          teacherId: data.teacherId, teacherName: data.teacherName ?? "", startDate: data.startDate,
          endDate: data.endDate, reason: data.reason, status: "pending",
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(teacherLeaveApplicationsTable).values(values).returning(TEACHER_LEAVE_COLUMNS);
        return row;
      },
      async update(id, teacherId, data) {
        const [row] = await db.update(teacherLeaveApplicationsTable)
          .set({ startDate: data.startDate, endDate: data.endDate, reason: data.reason })
          .where(and(
            eq(teacherLeaveApplicationsTable.id, id),
            eq(teacherLeaveApplicationsTable.teacherId, teacherId),
            eq(teacherLeaveApplicationsTable.status, "pending"),
          ))
          .returning(TEACHER_LEAVE_COLUMNS);
        return row ?? null;
      },
      async delete(id, teacherId) {
        const deleted = await db.delete(teacherLeaveApplicationsTable)
          .where(and(
            eq(teacherLeaveApplicationsTable.id, id),
            eq(teacherLeaveApplicationsTable.teacherId, teacherId),
            eq(teacherLeaveApplicationsTable.status, "pending"),
          ))
          .returning({ id: teacherLeaveApplicationsTable.id });
        return deleted.length > 0;
      },
      async updateStatus(id, status, adminNote) {
        const [row] = await db.update(teacherLeaveApplicationsTable)
          .set({ status, adminNote: adminNote ?? null, reviewedAt: new Date() })
          .where(eq(teacherLeaveApplicationsTable.id, id)).returning(TEACHER_LEAVE_COLUMNS);
        return row ?? null;
      },
    },

    // ── Teacher Holidays ───────────────────────────────────────────────────────
    teacherHolidays: {
      async list() {
        return db.select(TEACHER_HOLIDAY_COLUMNS).from(teacherHolidaysTable).orderBy(asc(teacherHolidaysTable.date));
      },
      async get(id) {
        const [row] = await db
          .select(TEACHER_HOLIDAY_COLUMNS)
          .from(teacherHolidaysTable)
          .where(eq(teacherHolidaysTable.id, id))
          .limit(1);
        return row ?? null;
      },
      async create(data) {
        const values: any = { date: data.date, name: data.name };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(teacherHolidaysTable).values(values).returning();
        return row;
      },
      async update(id, data) {
        const [row] = await db.update(teacherHolidaysTable).set({
          date: data.date, name: data.name,
        }).where(eq(teacherHolidaysTable.id, id)).returning();
        return row ?? null;
      },
      async delete(id) {
        await db.delete(teacherHolidaysTable).where(eq(teacherHolidaysTable.id, id));
      },
    },

    // ── Expenses ──────────────────────────────────────────────────────────────
    expenses: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.fromDate) conditions.push(gte(expensesTable.date, filters.fromDate));
        if (filters.toDate) conditions.push(lte(expensesTable.date, filters.toDate));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(expensesTable.updatedAt, since));
        let query: any = db.select(EXPENSE_COLUMNS).from(expensesTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(expensesTable.date));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async create(data: any) {
        const values: any = {
          description: data.description, amount: data.amount, date: data.date ?? "", category: data.category ?? "",
        };
        if (data.id) values.id = data.id;
        const [row] = await db.insert(expensesTable).values(values).returning(EXPENSE_COLUMNS);
        return row;
      },
      async update(id, data: any) {
        const [row] = await db.update(expensesTable).set({
          description: data.description,
          amount: data.amount,
          date: data.date ?? "",
          category: data.category ?? "",
        }).where(eq(expensesTable.id, id)).returning(EXPENSE_COLUMNS);
        return row ?? null;
      },
      async delete(id) {
        await db.delete(expensesTable).where(eq(expensesTable.id, id));
      },
    },

    // ── Alumni ────────────────────────────────────────────────────────────────
    alumni: {
      async list(filters = {}) {
        const conditions: any[] = [];
        if (filters.batch) conditions.push(eq(alumniTable.batch, filters.batch));
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(alumniTable.updatedAt, since));
        let query: any = filters.lite
          ? db.select(ALUMNI_LITE_COLUMNS).from(alumniTable)
          : db.select(ALUMNI_FULL_COLUMNS).from(alumniTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(alumniTable.batch), asc(alumniTable.name));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async syncGraduatedStudents() {
        const alumniRows = await db
          .select({ studentId: alumniTable.studentId })
          .from(alumniTable);
        const studentIds = Array.from(
          new Set(alumniRows.map(({ studentId }) => String(studentId ?? '')).filter(Boolean)),
        );
        if (studentIds.length === 0) return;
        await db
          .update(studentsTable)
          .set({ status: 'graduated', class: '', section: null })
          .where(inArray(studentsTable.id, studentIds));
      },
      async create(data: any) {
        const values: any = {
          studentId: data.studentId ?? data.id ?? `manual-${Date.now()}`,
          studentName: data.studentName ?? data.name ?? "",
          class: data.class ?? data.passOutClass ?? "",
          section: data.section ?? null,
          graduationYear: data.graduationYear ?? data.batch ?? "",
          name: data.name,
          fatherName: data.fatherName ?? "",
          mobileNumber: data.mobileNumber ?? "",
          batch: data.batch,
          passOutClass: data.passOutClass,
          rollNumber: data.rollNumber ?? "",
          admissionNo: data.admissionNo ?? null,
          dateOfBirth: data.dateOfBirth ?? "",
          address: data.address ?? null,
          photo: data.photo ?? null,
          achievements: data.achievements ?? null,
          currentStatus: data.currentStatus ?? null,
        };
        if (data.id) values.id = data.id;
        return db.transaction(async (tx) => {
          const [row] = await tx.insert(alumniTable).values(values).returning();
          if (data.studentId) {
            await tx.update(studentsTable)
              .set({ status: "graduated" })
              .where(eq(studentsTable.id, String(data.studentId)));
          }
          return row;
        });
      },
      async update(id, data: any) {
        // Only update fields that are explicitly provided.
        const setValues: any = {};
        if (data.name !== undefined) setValues.name = data.name;
        if (data.fatherName !== undefined) setValues.fatherName = data.fatherName ?? "";
        if (data.mobileNumber !== undefined) setValues.mobileNumber = data.mobileNumber ?? "";
        if (data.batch !== undefined) setValues.batch = data.batch;
        if (data.passOutClass !== undefined) setValues.passOutClass = data.passOutClass;
        if (data.rollNumber !== undefined) setValues.rollNumber = data.rollNumber ?? "";
        if ("admissionNo" in data) setValues.admissionNo = data.admissionNo ?? null;
        if (data.dateOfBirth !== undefined) setValues.dateOfBirth = data.dateOfBirth ?? "";
        if ("address" in data) setValues.address = data.address ?? null;
        if ("photo" in data) setValues.photo = data.photo ?? null;
        if ("achievements" in data) setValues.achievements = data.achievements ?? null;
        if ("currentStatus" in data) setValues.currentStatus = data.currentStatus ?? null;
        if (Object.keys(setValues).length === 0) return null;
        const [row] = await db.update(alumniTable).set(setValues).where(eq(alumniTable.id, id)).returning();
        return row ?? null;
      },
      async bulkCreate(records: any[]) {
        const values = records.map((data: any) => {
          const v: any = {
            studentId: data.studentId,
            studentName: data.studentName ?? data.name,
            class: data.class ?? data.passOutClass,
            section: data.section ?? null,
            graduationYear: data.graduationYear ?? data.batch,
            name: data.name,
            fatherName: data.fatherName ?? "",
            mobileNumber: data.mobileNumber ?? "",
            batch: data.batch,
            passOutClass: data.passOutClass,
            rollNumber: data.rollNumber ?? "",
            admissionNo: data.admissionNo ?? null,
            dateOfBirth: data.dateOfBirth ?? "",
            address: data.address ?? null,
            photo: data.photo ?? null,
            achievements: data.achievements ?? null,
            currentStatus: data.currentStatus ?? null,
          };
          if (data.id) v.id = data.id;
          return v;
        });
        const studentIds = Array.from(new Set(records.map((data: any) => String(data.studentId)).filter(Boolean)));
        return db.transaction(async (tx) => {
          const rows = await tx.insert(alumniTable).values(values).onConflictDoUpdate({
            target: alumniTable.studentId,
            set: {
              studentName: drizzleSql`excluded.student_name`,
              class: drizzleSql`excluded.class`,
              section: drizzleSql`excluded.section`,
              graduationYear: drizzleSql`excluded.graduation_year`,
              name: drizzleSql`excluded.name`,
              batch: drizzleSql`excluded.batch`,
              passOutClass: drizzleSql`excluded.pass_out_class`,
              rollNumber: drizzleSql`excluded.roll_number`,
              admissionNo: drizzleSql`excluded.admission_no`,
              dateOfBirth: drizzleSql`excluded.date_of_birth`,
              address: drizzleSql`excluded.address`,
              currentStatus: drizzleSql`excluded.current_status`,
            },
          }).returning();

          if (studentIds.length > 0) {
            await tx.update(studentsTable)
              .set({ status: "graduated" })
              .where(inArray(studentsTable.id, studentIds));
          }
          return rows;
        });
      },
      async delete(id) {
        await db.delete(alumniTable).where(eq(alumniTable.id, id));
      },
    },

    // ── Promotions ────────────────────────────────────────────────────────────
    promotions: {
      async list(filters = {}) {
        const conditions: any[] = [];
        const since = parseSinceDate(filters.updatedSince);
        if (since) conditions.push(gte(promotionRecordsTable.updatedAt, since));
        let query: any = db.select(PROMOTION_COLUMNS).from(promotionRecordsTable);
        if (conditions.length) query = query.where(and(...conditions));
        query = query.orderBy(asc(promotionRecordsTable.promotedAt));
        const limit = parseLimit(filters.limit);
        const offset = parseOffset(filters.offset);
        if (limit !== undefined) query = query.limit(limit);
        if (offset !== undefined) query = query.offset(offset);
        return query;
      },
      async promoteStudent(studentId, toClass, record) {
        await db.update(studentsTable).set({ class: toClass }).where(eq(studentsTable.id, studentId));
        const values: any = {
          studentId, studentName: record.studentName ?? "", fromClass: record.fromClass,
          toClass, promotedBy: record.promotedBy ?? "", promotedAt: record.promotedAt ?? "",
        };
        if (record.promotionId) values.id = record.promotionId;
        const [row] = await db.insert(promotionRecordsTable).values(values).returning();
        return row;
      },
      async bulkPromote(fromClass, toClass, records) {
        // Wrapped in a transaction so the student class update and the
        // promotion log insert are always in sync — no partial promotions.
        return db.transaction(async (tx) => {
          await tx.update(studentsTable).set({ class: toClass }).where(eq(studentsTable.class, fromClass));
          const values = records.map((r: any) => ({
            ...(r.id ? { id: r.id } : {}),
            studentId: r.studentId, studentName: r.studentName,
            fromClass, toClass, promotedBy: r.promotedBy ?? "", promotedAt: r.promotedAt ?? "",
          }));
          return tx.insert(promotionRecordsTable).values(values).returning();
        });
      },
    },
  };
}
