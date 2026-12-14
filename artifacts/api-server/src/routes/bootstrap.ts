import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";
import { logger } from "../lib/logger.js";
import {
  getStudentHolidaySettings,
  syncStudentHolidayAttendance,
} from "../lib/studentHolidayAttendance.js";
import { syncTeacherSundayAttendance } from "../lib/teacherHolidayAttendance.js";

const router = Router();
const CLASS_ABSENT_LIMITS_KEY = "class_absent_limits";
const DOCUMENT_BRANDING_KEY = "document_branding";
const TEACHER_ATTENDANCE_SETTINGS_KEY = "teacher_attendance_settings";

const EMPTY_DOCUMENT_BRANDING = {
  logoDataUrl: null,
  signatureDataUrl: null,
  principalSignatureDataUrl: null,
  teacherSignatureDataUrl: null,
  examInChargeSignatureDataUrl: null,
};

const DEFAULT_TEACHER_ATTENDANCE_SETTINGS = {
  schoolLatitude: null,
  schoolLongitude: null,
  radiusMeters: 500,
  checkInStart: "08:00",
  checkInEnd: "09:30",
  checkOutStart: "15:00",
  checkOutEnd: "18:00",
  requireFaceVerification: true,
  allowLateCheckIn: false,
  sundayHoliday: true,
  workingDaysPerMonth: 26,
  lateGraceMinutes: 0,
  lateDeductionAmount: 0,
  deductionType: "daily_rate",
};

const TIME_SETTING_KEYS = ["checkInStart", "checkInEnd", "checkOutStart", "checkOutEnd"] as const;

function normalizeTime(value: unknown): string | null {
  const normalized = String(value ?? "").trim().toUpperCase().replace(/\s+/g, " " );
  const twelveHour = normalized.match(/^(\d{1,2})(?::([0-5]\d))?\s*(AM|PM)$/);
  if (twelveHour) {
    const hour = Number(twelveHour[1]);
    if (hour < 1 || hour > 12) return null;
    const minute = twelveHour[2] ?? "00";
    const hour24 = (hour % 12) + (twelveHour[3] === "PM" ? 12 : 0);
    return `${String(hour24).padStart(2, "0")}:${minute}`;
  }
  const twentyFourHour = normalized.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return twentyFourHour ? `${twentyFourHour[1]}:${twentyFourHour[2]}` : null;
}

function readTeacherAttendanceSettings(value: unknown) {
  let savedValue = value;
  if (typeof savedValue === "string") {
    try { savedValue = JSON.parse(savedValue); } catch { savedValue = {}; }
  }
  const settings = {
    ...DEFAULT_TEACHER_ATTENDANCE_SETTINGS,
    ...(savedValue && typeof savedValue === "object" && !Array.isArray(savedValue) ? savedValue : {}),
  };
  for (const key of TIME_SETTING_KEYS) {
    settings[key] = normalizeTime(settings[key]) ?? DEFAULT_TEACHER_ATTENDANCE_SETTINGS[key];
  }
  settings.sundayHoliday = settings.sundayHoliday !== false;
  return settings;
}

router.get("/bootstrap", async (req, res) => {
  const adapter = getAdapter();
  const updatedSince = typeof req.query.since === "string" && req.query.since.trim()
    ? req.query.since.trim()
    : undefined;
  const includePhotos = req.query.includePhotos !== "false";
  const fromDate = typeof req.query.fromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate)
    ? req.query.fromDate
    : undefined;
  const attendanceFromDate =
    typeof req.query.attendanceFromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.attendanceFromDate)
      ? req.query.attendanceFromDate
      : fromDate;
  const serverTime = new Date().toISOString();

  // Keep the legacy alumni repair before the single data load instead of
  // repeating it while several client requests are in flight.
  if (!updatedSince) {
    await adapter.alumni.syncGraduatedStudents();
  }

  const sinceOpts = updatedSince ? { updatedSince } : undefined;
  const dateAndSinceOpts = updatedSince || fromDate ? { fromDate, updatedSince } : undefined;
  const attendanceOpts = updatedSince || attendanceFromDate
    ? { fromDate: attendanceFromDate, updatedSince }
    : undefined;

  const [
    classes,
    sections,
    students,
    teachers,
    subjects,
    feeTypes,
    attendance,
    exams,
    results,
    fees,
    expenses,
    salaries,
    promotions,
    markSubmissions,
    markAuditLog,
    inactivationRequests,
    classAbsentLimitsSetting,
    documentBrandingSetting,
    alumni,
    teacherAttendance,
    teacherLeaves,
    teacherHolidays,
    teacherAttendanceSettingsSetting,
    studentAttendanceHolidaySettings,
  ] = await Promise.all([
    adapter.classes.list(),
    adapter.sections.list(),
    includePhotos ? adapter.students.list(true, sinceOpts) : adapter.students.listLite(true, sinceOpts),
    adapter.teachers.list(sinceOpts),
    adapter.subjects.list(),
    adapter.feeTypes.list(sinceOpts),
    adapter.attendance.list(attendanceOpts),
    adapter.exams.list(sinceOpts),
    adapter.examResults.list(sinceOpts),
    adapter.feeRecords.list(dateAndSinceOpts),
    adapter.expenses.list(dateAndSinceOpts),
    adapter.salaryRecords.list(sinceOpts),
    adapter.promotions.list(sinceOpts),
    adapter.markSubmissions.list(sinceOpts),
    adapter.markAuditLog.list(sinceOpts),
    adapter.inactivationRequests.listLite(sinceOpts),
    adapter.appSettings.get(CLASS_ABSENT_LIMITS_KEY),
    adapter.appSettings.get(DOCUMENT_BRANDING_KEY),
    adapter.alumni.list({ ...(sinceOpts ?? {}), lite: !includePhotos }),
    adapter.teacherAttendance.list(attendanceOpts),
    adapter.teacherLeaveApplications.list(sinceOpts),
    adapter.teacherHolidays.list(),
    adapter.appSettings.get(TEACHER_ATTENDANCE_SETTINGS_KEY),
    getStudentHolidaySettings(adapter),
  ]);

  // On incremental syncs, avoid resending multi-hundred-KB base64 logo & signature
  // images when documentBranding has not been modified since the client's last sync.
  let documentBrandingUnchanged = false;
  if (updatedSince && documentBrandingSetting?.updatedAt) {
    const sinceMs = Date.parse(updatedSince);
    const brandingMs = Date.parse(String(documentBrandingSetting.updatedAt));
    if (Number.isFinite(sinceMs) && Number.isFinite(brandingMs) && brandingMs < sinceMs) {
      documentBrandingUnchanged = true;
    }
  }

  const teacherAttendanceSettings = readTeacherAttendanceSettings(teacherAttendanceSettingsSetting?.value);
  res.json({
    serverTime,
    ...(updatedSince ? { incremental: true, since: updatedSince } : {}),
    ...(attendanceFromDate ? { attendanceFromDate } : {}),
    classes,
    sections,
    students,
    teachers,
    subjects,
    feeTypes,
    attendance,
    exams,
    results,
    fees,
    expenses,
    salaries,
    promotions,
    markSubmissions,
    markAuditLog,
    inactivationRequests,
    classAbsentLimits: classAbsentLimitsSetting?.value ?? {},
    ...(documentBrandingUnchanged
      ? { documentBrandingUnchanged: true }
      : { documentBranding: { ...EMPTY_DOCUMENT_BRANDING, ...(documentBrandingSetting?.value ?? {}) } }),
    alumni,
    teacherAttendance,
    teacherLeaves,
    teacherHolidays,
    teacherAttendanceSettings,
    studentAttendanceHolidaySettings,
  });

  // Holiday materialization can touch thousands of historical rows. Do not
  // make the client wait for that maintenance work before it can see the
  // existing Supabase data.
  if (!updatedSince) {
    void syncStudentHolidayAttendance(adapter).catch((error) => {
      logger.warn({ error }, "Background student holiday attendance sync failed");
    });
    void syncTeacherSundayAttendance(adapter, teacherAttendanceSettings.sundayHoliday !== false).catch((error) => {
      logger.warn({ error }, "Background teacher Sunday holiday attendance sync failed");
    });
  }
});

export default router;
