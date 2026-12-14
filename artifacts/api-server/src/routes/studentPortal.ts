import { createHash } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { getAdapter } from "../lib/dbManager.js";
import {
  bearerToken,
  createAuthSession,
  findAuthSession,
  revokeStudentSessions,
  type AuthSession,
} from "../lib/authSessions.js";
import {
  ACCESS_DISABLED_MESSAGE,
  ADMIT_CARD_FEE_PENDING_MESSAGE,
  ADMIT_CARD_READY_MESSAGE,
  addSystemNotice,
  appendPortalAuditLog,
  calculateStudentFeeClearance,
  computeGrade,
  createEntityId,
  examAppliesToClass,
  filterNoticesForStudent,
  findAdmitCardSetting,
  getAdmitCardExceptions,
  getAdmitCardSettings,
  getClassRoutines,
  getCurrentAcademicSession,
  getDocumentBranding,
  getExamPublishingMap,
  getExamScheduleForClassServer,
  getExamSubjectsForClassServer,
  getHomeworkAssignments,
  getHomeworkSubmissions,
  getPortalAuditLog,
  getSchoolHolidays,
  getSchoolNotices,
  getStudentAvatarId,
  getStudentCredentials,
  getStudentDeletedNoticeIds,
  getStudentPushDevices,
  getStudentSeenNoticeIds,
  isValidStudentAvatarId,
  isValidStudentExpoPushToken,
  getStudentPermissions,
  markStudentNoticesDeleted,
  markStudentNoticesSeen,
  registerStudentPushDevice,
  sendStudentExpoPushNotifications,
  deleteStudyMaterialPdf,
  getStudyMaterialPdf,
  getStudyMaterials,
  hashStudentPassword,
  isSafeMaterialId,
  sanitizePdfFileName,
  saveStudyMaterialPdf,
  validateAndDecodePdfBase64,
  normalizeClassKey,
  safeCredential,
  saveAdmitCardExceptions,
  saveAdmitCardSettings,
  saveClassRoutines,
  saveExamPublishingMap,
  saveHomeworkAssignments,
  saveHomeworkSubmissions,
  saveSchoolHolidays,
  saveSchoolNotices,
  saveStudentCredentials,
  saveStudentPermissions,
  saveStudyMaterials,
  setStudentAvatarId,
  verifyStudentPassword,
  type AdmitCardSetting,
  type RequiredFeeScope,
} from "../lib/studentPortalStore.js";
import {
  buildAdminPaymentConfig,
  buildPublicPaymentConfig,
  createRazorpayOrderRemote,
  deleteManualPaymentSubmission,
  deleteManualQrImage,
  encryptPaymentSecret,
  escapeHtml,
  generateCheckoutToken,
  getManualPaymentSubmissions,
  getManualQrImageDataUrl,
  getPaymentSettings,
  getRazorpayOrders,
  hashCheckoutToken,
  pruneOrphanApprovedManualPaymentsUsingAdapter,
  resolveEffectiveRazorpayCredentials,
  safeJsonForScript,
  saveManualPaymentSubmissions,
  saveManualQrImage,
  savePaymentSettings,
  saveRazorpayOrders,
  verifyRazorpaySignature,
  type ManualPaymentSubmission,
  type RazorpayOrderRecord,
} from "../lib/studentPaymentStore.js";
import {
  deleteAdminAlertsByPaymentIds,
  markAdminAlertsReadByPaymentId,
  sendAdminManualPaymentAlert,
} from "../lib/teacherNotifications.js";

const router = Router();

function sendJsonWithEtag(req: Request, res: Response, payload: unknown): void {
  const serialized = JSON.stringify(payload);
  const etag = `W/"${createHash("sha1").update(serialized).digest("base64url")}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "private, no-cache");
  const ifNoneMatch = String(req.get("if-none-match") ?? "").trim();
  if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === etag.replace(/^W\//, ""))) {
    res.status(304).end();
    return;
  }
  res.json(payload);
}

// ─── Role Auth Guards ─────────────────────────────────────────────────────────
async function requireSession(
  authorization: string | undefined,
  allowedRoles: Array<"admin" | "teacher" | "student">,
  res: Response,
): Promise<AuthSession | null> {
  const session = await findAuthSession(bearerToken(authorization));
  if (!session) {
    res.status(401).json({ error: "SESSION_REQUIRED", message: "Please sign in to continue." });
    return null;
  }
  if (!allowedRoles.includes(session.role)) {
    res.status(403).json({ error: "FORBIDDEN", message: "You do not have permission for this action." });
    return null;
  }
  return session;
}

async function resolveAdminActorName(adminId: string): Promise<string> {
  try {
    const setting = await getAdapter().appSettings.get("admin_users");
    if (Array.isArray(setting?.value)) {
      const match = setting.value.find((u: any) => String(u?.id) === String(adminId));
      if (match?.name) return String(match.name);
    }
  } catch {
    // fallback
  }
  return "Administrator";
}

async function resolveStaffActorName(session: AuthSession): Promise<string> {
  if (session.role === "admin") return resolveAdminActorName(session.userId);
  try {
    const t = await getAdapter().teachers.getById(String(session.userId));
    if (t?.name) return String(t.name);
  } catch {
    // fallback
  }
  return "Teacher";
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function resolveTeacherStudyMaterialAccess(
  session: AuthSession,
): Promise<{ allowed: boolean; teacher: any | null }> {
  if (session.role === "admin") return { allowed: true, teacher: null };
  if (session.role !== "teacher") return { allowed: false, teacher: null };
  try {
    const teacher = await getAdapter().teachers.getById(String(session.userId));
    return {
      allowed: teacher?.permissions?.uploadStudyMaterial === true,
      teacher,
    };
  } catch {
    return { allowed: false, teacher: null };
  }
}

async function resolveTeacherAssignmentAccess(
  session: AuthSession,
): Promise<{ allowed: boolean; teacher: any | null }> {
  if (session.role === "admin") return { allowed: true, teacher: null };
  if (session.role !== "teacher") return { allowed: false, teacher: null };
  try {
    const teacher = await getAdapter().teachers.getById(String(session.userId));
    return {
      allowed: teacher?.permissions?.giveAssignment === true,
      teacher,
    };
  } catch {
    return { allowed: false, teacher: null };
  }
}

async function resolveTeacherClassRoutineAccess(
  session: AuthSession,
): Promise<{ allowed: boolean; teacher: any | null }> {
  if (session.role === "admin") return { allowed: true, teacher: null };
  if (session.role !== "teacher") return { allowed: false, teacher: null };
  try {
    const teacher = await getAdapter().teachers.getById(String(session.userId));
    return {
      allowed: teacher?.permissions?.manageClassRoutine === true,
      teacher,
    };
  } catch {
    return { allowed: false, teacher: null };
  }
}

function sendPdfResponse(
  req: any,
  res: Response,
  pdf: { fileName: string; mimeType: "application/pdf"; sizeBytes: number; base64: string; buffer: Buffer },
): void {
  const safeName = sanitizePdfFileName(pdf.fileName);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (String(req.query?.format ?? "").toLowerCase() === "base64") {
    res.json({
      fileName: safeName,
      mimeType: pdf.mimeType,
      sizeBytes: pdf.sizeBytes,
      base64: pdf.base64,
    });
    return;
  }
  const asciiFallback = safeName.replace(/[^ -~]/g, "_").replace(/["\\]/g, "_");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
  );
  res.setHeader("Content-Length", String(pdf.buffer.length));
  res.send(pdf.buffer);
}

async function getAuthenticatedStudent(authorization: string | undefined, res: Response) {
  const session = await requireSession(authorization, ["student"], res);
  if (!session) return null;
  const [student, credentials] = await Promise.all([
    getAdapter().students.getById(String(session.userId)),
    getStudentCredentials(),
  ]);
  const cred = credentials.find((c) => c.studentId === session.userId);
  if (!cred || !cred.isActive) {
    res.status(401).json({ error: "ACCOUNT_DISABLED", message: "Your student account is disabled." });
    return null;
  }
  if (!student) {
    res.status(404).json({ error: "STUDENT_NOT_FOUND", message: "Student record not found." });
    return null;
  }
  return { session, student, credential: cred };
}

function buildStudentExamResultPayload(student: any, exam: any, result: any) {
  const subjects = getExamSubjectsForClassServer(exam, student.class);
  const schedule = getExamScheduleForClassServer(exam, student.class);
  const marksMap: Record<string, number> =
    result?.marks && typeof result.marks === "object" ? result.marks : {};

  const subjectList = subjects.length > 0 ? subjects : Object.keys(marksMap);
  const subjectRows = subjectList.map((subject) => {
    const schedMatch = schedule.find(
      (s: any) => String(s?.subject ?? "").toLowerCase() === subject.toLowerCase(),
    );
    const fullMarks = Number(schedMatch?.maxMarks ?? exam?.maxMarks ?? 100) || 100;
    const obtainedMarks = Number(marksMap[subject] ?? 0) || 0;
    const passMarks = Math.ceil(fullMarks * 0.3);
    const passed = obtainedMarks >= passMarks;
    const subjectPct = fullMarks > 0 ? Number(((obtainedMarks / fullMarks) * 100).toFixed(1)) : 0;
    const subjectGrade = passed ? computeGrade(subjectPct) : "F";
    return {
      name: subject,
      subject,
      fullMarks,
      obtainedMarks,
      passMarks,
      percentage: subjectPct,
      grade: subjectGrade,
      passed,
    };
  });

  const totalFullMarks = subjectRows.reduce((s, r) => s + r.fullMarks, 0);
  const totalObtainedMarks = subjectRows.reduce((s, r) => s + r.obtainedMarks, 0);
  const percentage =
    totalFullMarks > 0 ? Number(((totalObtainedMarks / totalFullMarks) * 100).toFixed(1)) : 0;
  const grade = computeGrade(percentage);
  const passed = subjectRows.length > 0 && subjectRows.every((r) => r.passed) && percentage >= 30;

  return {
    examId: String(exam.id),
    examName: String(exam.name),
    examDate: String(exam.date ?? ""),
    className: String(student.class ?? ""),
    subjects: subjectRows,
    totalFullMarks,
    totalObtainedMarks,
    percentage,
    grade,
    status: passed ? "PASS" : "FAIL",
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. STUDENT AUTHENTICATION
// ═════════════════════════════════════════════════════════════════════════════

router.post("/student/auth/login", async (req, res) => {
  try {
    const rawId = String(req.body?.studentId ?? req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");

    if (!rawId || !password) {
      res.status(400).json({ error: "Please enter Student ID and password." });
      return;
    }

    const credentials = await getStudentCredentials();
    const lower = rawId.toLowerCase();

    // Fast path: match by explicit studentLoginId without scanning students table
    let cred = credentials.find((c) => c.studentLoginId.toLowerCase() === lower);
    let student: any | null = null;

    if (!cred) {
      // Fallback: allow login using the student's admission number
      const byAdm = await getAdapter().students.findByAdmissionNo(rawId);
      if (byAdm) {
        cred = credentials.find((c) => String(c.studentId) === String(byAdm.id));
        student = byAdm;
      }
    }

    if (!cred) {
      res.status(401).json({ error: "Invalid Student ID or password." });
      return;
    }
    if (!cred.isActive) {
      res.status(403).json({
        error: "Your student account is currently disabled. Please contact school administration.",
      });
      return;
    }

    if (!verifyStudentPassword(password, cred.passwordHash, cred.salt)) {
      res.status(401).json({ error: "Invalid Student ID or password." });
      return;
    }

    if (!student) {
      student = await getAdapter().students.getById(String(cred.studentId));
    }
    if (!student) {
      res.status(404).json({ error: "Linked student record no longer exists." });
      return;
    }

    const [{ sessionToken, expiresAt }, avatarId] = await Promise.all([
      createAuthSession(String(student.id), "student"),
      getStudentAvatarId(String(student.id)),
    ]);
    res.json({
      valid: true,
      sessionToken,
      expiresAt: new Date(expiresAt).toISOString(),
      student: {
        id: String(student.id),
        name: String(student.name ?? ""),
        studentLoginId: cred.studentLoginId,
        class: String(student.class ?? ""),
        section: String(student.section ?? ""),
        rollNumber: String(student.rollNumber ?? ""),
        admissionNo: String(student.admissionNo ?? ""),
        photo: student.photo ?? null,
        avatarId,
      },
    });
  } catch (err: any) {
    if (err?.code === "NO_DB_CONNECTION") {
      res.status(503).json({ error: "DATABASE_NOT_READY" });
      return;
    }
    res.status(500).json({ error: "Could not sign in right now. Please try again." });
  }
});

router.post("/student/auth/change-password", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const currentPassword = String(req.body?.currentPassword ?? "");
  const newPassword = String(req.body?.newPassword ?? "");

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "Current password and new password are required." });
    return;
  }
  if (newPassword.length < 4 || newPassword.length > 64) {
    res.status(400).json({ error: "New password must be between 4 and 64 characters." });
    return;
  }

  if (!verifyStudentPassword(currentPassword, ctx.credential.passwordHash, ctx.credential.salt)) {
    res.status(400).json({ error: "Current password is incorrect." });
    return;
  }

  const { hash, salt } = hashStudentPassword(newPassword);
  const credentials = await getStudentCredentials();
  const next = credentials.map((c) =>
    c.studentId === ctx.student.id
      ? {
          ...c,
          passwordHash: hash,
          salt,
          updatedAt: new Date().toISOString(),
          updatedBy: `Student (${ctx.credential.studentLoginId})`,
        }
      : c,
  );
  await saveStudentCredentials(next);
  res.json({ success: true });
});

function buildStudentDynamicFeeNotices(
  student: any,
  feeSummary: ReturnType<typeof calculateStudentFeeClearance> | null,
): Array<{
  id: string;
  title: string;
  body: string;
  category: string;
  targetClass: string;
  createdBy: string;
  createdAt: string;
}> {
  if (!feeSummary || feeSummary.totalApplicableFees <= 0) return [];
  if (feeSummary.pendingAmount > 0) {
    const pendingRounded = Math.round(feeSummary.pendingAmount);
    return [
      {
        id: `live_fee_pending_${pendingRounded}`,
        title: "Fee Payment Pending",
        body: `You have ₹${feeSummary.pendingAmount.toLocaleString("en-IN")} pending out of ₹${feeSummary.totalApplicableFees.toLocaleString("en-IN")}. Clear dues to keep admit card downloads unlocked.`,
        category: "fee",
        targetClass: String(student.class ?? ""),
        createdBy: "Fee Department",
        createdAt: new Date().toISOString(),
      },
    ];
  }
  const totalRounded = Math.round(feeSummary.totalApplicableFees);
  return [
    {
      id: `live_fee_paid_${totalRounded}`,
      title: "Fees Fully Paid",
      body: `All applicable fees (₹${feeSummary.totalApplicableFees.toLocaleString("en-IN")}) are fully cleared. Thank you!`,
      category: "fee",
      targetClass: String(student.class ?? ""),
      createdBy: "Fee Department",
      createdAt: new Date().toISOString(),
    },
  ];
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. STUDENT PORTAL ENDPOINTS (STRICT SELF-DATA ISOLATION + BACKEND PERMISSIONS)
// ═════════════════════════════════════════════════════════════════════════════

router.get("/student/dashboard", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const { student, credential } = ctx;
  const studentId = String(student.id);
  const permissions = await getStudentPermissions();
  const [
    attendanceSummary,
    examsAll,
    resultsAll,
    publishingMap,
    feeRecordsAll,
    feeTypesAll,
    notices,
    homework,
    materials,
    holidays,
    branding,
    avatarId,
    seenNoticeIds,
    deletedNoticeIds,
  ] = await Promise.all([
    permissions.allowViewAttendance
      ? getAdapter().attendance.getStudentSummary(studentId)
      : Promise.resolve({ present: 0, absent: 0, holiday: 0, leave: 0, totalClasses: 0 }),
    getAdapter().exams.list(),
    permissions.allowViewResults ? getAdapter().examResults.listByStudent(studentId) : Promise.resolve([]),
    permissions.allowViewResults ? getExamPublishingMap() : Promise.resolve({} as Record<string, any>),
    permissions.allowViewFees ? getAdapter().feeRecords.listByStudent(studentId) : Promise.resolve([]),
    permissions.allowViewFees ? getAdapter().feeTypes.list() : Promise.resolve([]),
    getSchoolNotices(),
    getHomeworkAssignments(),
    getStudyMaterials(),
    getSchoolHolidays(),
    getDocumentBranding(),
    getStudentAvatarId(studentId),
    getStudentSeenNoticeIds(studentId),
    getStudentDeletedNoticeIds(studentId),
  ]);

  // Attendance summary (SQL-aggregated; only if allowed)
  const presentDays = attendanceSummary.present;
  const absentDays = attendanceSummary.absent;
  const holidayDays = attendanceSummary.holiday;
  const totalClassDays = attendanceSummary.totalClasses;
  const attendancePercentage =
    totalClassDays > 0 ? Math.round((presentDays / totalClassDays) * 100) : 0;

  // Overall Performance (STRICTLY from published exams, and only when allowViewResults is ON)
  const myExams = examsAll.filter((e: any) => examAppliesToClass(e, student.class));
  let overallPerformance: number | null = null;
  let publishedResultsCount = 0;

  if (permissions.allowViewResults) {
    const publishedExamIds = new Set(
      myExams.filter((e: any) => publishingMap[String(e.id)]?.published === true).map((e: any) => String(e.id)),
    );
    const myPublishedResults = resultsAll.filter(
      (r: any) => String(r.studentId) === String(student.id) && publishedExamIds.has(String(r.examId)),
    );
    publishedResultsCount = myPublishedResults.length;
    if (myPublishedResults.length > 0) {
      let sumPct = 0;
      for (const r of myPublishedResults) {
        const exam = myExams.find((e: any) => String(e.id) === String(r.examId));
        if (!exam) continue;
        const built = buildStudentExamResultPayload(student, exam, r);
        sumPct += built.percentage;
      }
      overallPerformance = Math.round(sumPct / myPublishedResults.length);
    }
  }

  // Upcoming exams
  const todayISO = new Date().toISOString().split("T")[0];
  const upcomingExams = myExams
    .filter((e: any) => String(e.date ?? "") >= todayISO)
    .sort((a: any, b: any) => String(a.date ?? "").localeCompare(String(b.date ?? "")))
    .map((e: any) => {
      const sched = getExamScheduleForClassServer(e, student.class);
      const firstTime = sched[0]?.time || (sched[0]?.startTime ? `${sched[0].startTime}${sched[0].endTime ? ` – ${sched[0].endTime}` : ""}` : "09:00 AM");
      return {
        id: String(e.id),
        name: String(e.name),
        date: String(e.date ?? ""),
        time: firstTime,
        subjectCount: getExamSubjectsForClassServer(e, student.class).length,
      };
    });

  // Fee status summary (server-calculated, gated by allowViewFees)
  const feeSummary = permissions.allowViewFees
    ? calculateStudentFeeClearance(student, feeRecordsAll, feeTypesAll)
    : null;

  const classNotices = filterNoticesForStudent(notices, student.class, studentId, deletedNoticeIds);
  const dynamicFeeNotices = buildStudentDynamicFeeNotices(student, feeSummary).filter(
    (n) => !deletedNoticeIds.has(String(n.id)),
  );
  const activeNoticeIds = [
    ...dynamicFeeNotices.map((n) => String(n.id)),
    ...classNotices.map((n) => String(n.id)),
  ];
  const unreadNoticeIds = activeNoticeIds.filter((id) => !seenNoticeIds.has(id));
  const classHomework = homework.filter(
    (h) => h.className === "ALL" || h.className.toLowerCase() === String(student.class).toLowerCase(),
  );
  const classMaterials = materials.filter(
    (m) =>
      normalizeClassKey(m.className) === "all" ||
      normalizeClassKey(m.className) === normalizeClassKey(student.class),
  );

  sendJsonWithEtag(req, res, {
    student: {
      id: String(student.id),
      studentLoginId: credential.studentLoginId,
      name: String(student.name ?? ""),
      class: String(student.class ?? ""),
      section: String(student.section ?? ""),
      rollNumber: String(student.rollNumber ?? ""),
      admissionNo: String(student.admissionNo ?? ""),
      photo: student.photo ?? null,
      avatarId,
    },
    academicSession: getCurrentAcademicSession(),
    schoolLogoDataUrl: branding?.logoDataUrl ?? null,
    permissions,
    summary: {
      attendancePercentage: permissions.allowViewAttendance ? attendancePercentage : null,
      totalClasses: permissions.allowViewAttendance ? totalClassDays : null,
      presentDays: permissions.allowViewAttendance ? presentDays : null,
      absentDays: permissions.allowViewAttendance ? absentDays : null,
      holidayDays: permissions.allowViewAttendance ? holidayDays : null,
      overallPerformance,
      publishedResultsCount,
      upcomingExamsCount: upcomingExams.length,
      noticesCount: unreadNoticeIds.length,
      unreadNoticesCount: unreadNoticeIds.length,
      totalNoticesCount: activeNoticeIds.length,
      activeNoticeIds,
      unreadNoticeIds,
      homeworkCount: classHomework.length,
      materialsCount: classMaterials.length,
      holidaysCount: holidays.length,
      feeStatus: feeSummary?.feeStatus ?? null,
      pendingFees: feeSummary?.pendingAmount ?? null,
    },
    upcomingExams: upcomingExams.slice(0, 5),
    recentNotices: classNotices.slice(0, 5),
  });
});

router.get("/student/profile", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;
  const { student, credential } = ctx;
  const avatarId = await getStudentAvatarId(String(student.id));
  const rawGender = typeof student.gender === "string" ? student.gender.trim() : "";
  const rawCaste = typeof student.caste === "string" ? student.caste.trim() : "";
  const profilePayload = {
    id: String(student.id),
    studentLoginId: credential.studentLoginId,
    name: String(student.name ?? ""),
    fatherName: String(student.fatherName ?? ""),
    motherName: String(student.motherName ?? ""),
    class: String(student.class ?? ""),
    section: String(student.section ?? ""),
    rollNumber: String(student.rollNumber ?? ""),
    admissionNo: String(student.admissionNo ?? ""),
    dateOfBirth: String(student.dateOfBirth ?? ""),
    gender: rawGender,
    caste: rawCaste,
    mobileNumber: String(student.mobileNumber ?? ""),
    phone: String(student.mobileNumber ?? ""),
    address: String(student.address ?? ""),
    photo: student.photo ?? null,
    avatarId,
    status: String(student.status ?? "active"),
    academicSession: getCurrentAcademicSession(),
  };
  res.setHeader("Cache-Control", "no-store");
  res.json({
    student: profilePayload,
    profile: profilePayload,
  });
});

router.put("/student/profile/avatar", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const raw = req.body?.avatarId;
  if (raw === null || raw === undefined || raw === "") {
    const saved = await setStudentAvatarId(String(ctx.student.id), null);
    res.json({ success: true, avatarId: saved });
    return;
  }
  if (!isValidStudentAvatarId(raw)) {
    res.status(400).json({ error: "Invalid avatar selection." });
    return;
  }
  const saved = await setStudentAvatarId(String(ctx.student.id), raw);
  res.json({ success: true, avatarId: saved });
});

router.get("/student/attendance", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const permissions = await getStudentPermissions();
  if (!permissions.allowViewAttendance) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const mine = (await getAdapter().attendance.listByStudent(String(ctx.student.id)))
    .sort((a: any, b: any) => String(b.date ?? "").localeCompare(String(a.date ?? "")));

  const present = mine.filter((r: any) => r.status === "present").length;
  const absent = mine.filter((r: any) => r.status === "absent").length;
  const holiday = mine.filter((r: any) => r.status === "holiday").length;
  const leave = mine.filter((r: any) => r.status === "leave" || r.status === "inactive").length;
  const totalClasses = present + absent;
  const percentage = totalClasses > 0 ? Math.round((present / totalClasses) * 100) : 0;

  sendJsonWithEtag(req, res, {
    summary: { present, absent, holiday, leave, totalClasses, percentage },
    records: mine.map((r: any) => ({
      id: String(r.id),
      date: String(r.date ?? ""),
      status: String(r.status ?? ""),
      takenBy: String(r.takenBy ?? ""),
    })),
  });
});

router.get("/student/results", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const permissions = await getStudentPermissions();
  if (!permissions.allowViewResults) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const [examsAll, resultsAll, publishingMap] = await Promise.all([
    getAdapter().exams.list(),
    getAdapter().examResults.listByStudent(String(ctx.student.id)),
    getExamPublishingMap(),
  ]);

  // STRICT: Only return exams explicitly published by Admin for students
  const publishedResults = examsAll
    .filter((exam: any) => {
      if (!examAppliesToClass(exam, ctx.student.class)) return false;
      const pub = publishingMap[String(exam.id)];
      return pub?.published === true;
    })
    .map((exam: any) => {
      const rec = resultsAll.find(
        (r: any) =>
          String(r.examId) === String(exam.id) && String(r.studentId) === String(ctx.student.id),
      );
      if (!rec) return null;
      const pub = publishingMap[String(exam.id)];
      const built = buildStudentExamResultPayload(ctx.student, exam, rec);
      return {
        ...built,
        publishedAt: pub?.publishedAt ?? null,
        canDownloadMarksheet: Boolean(permissions.allowDownloadMarksheet && pub?.allowDownload !== false),
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => String(b.examDate).localeCompare(String(a.examDate)));

  sendJsonWithEtag(req, res, {
    allowDownloadMarksheet: permissions.allowDownloadMarksheet,
    academicSession: getCurrentAcademicSession(),
    student: {
      id: String(ctx.student.id),
      name: String(ctx.student.name ?? ""),
      fatherName: String(ctx.student.fatherName ?? ""),
      motherName: String(ctx.student.motherName ?? ""),
      class: String(ctx.student.class ?? ""),
      section: String(ctx.student.section ?? ""),
      rollNumber: String(ctx.student.rollNumber ?? ""),
      admissionNo: String(ctx.student.admissionNo ?? ""),
      dateOfBirth: String(ctx.student.dateOfBirth ?? ""),
    },
    results: publishedResults,
  });
});

router.get("/student/results/:examId/marksheet", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const examId = String(req.params.examId ?? "");
  const [permissions, publishingMap, examsAll, resultsAll, classmates, branding] = await Promise.all([
    getStudentPermissions(),
    getExamPublishingMap(),
    getAdapter().exams.list(),
    getAdapter().examResults.listByExam(examId),
    getAdapter().students.listByClassLite(String(ctx.student.class ?? ""), true),
    getDocumentBranding(),
  ]);

  if (!permissions.allowViewResults || !permissions.allowDownloadMarksheet) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const pub = publishingMap[examId];
  if (!pub?.published || pub.allowDownload === false) {
    res.status(403).json({
      error: "RESULT_NOT_PUBLISHED",
      message: "Marksheet download is not currently published for this examination.",
    });
    return;
  }

  const exam = examsAll.find((e: any) => String(e.id) === examId);
  if (!exam || !examAppliesToClass(exam, ctx.student.class)) {
    res.status(404).json({ error: "EXAM_NOT_FOUND", message: "Examination not found." });
    return;
  }

  const rec = resultsAll.find(
    (r: any) => String(r.examId) === examId && String(r.studentId) === String(ctx.student.id),
  );
  if (!rec) {
    res.status(404).json({ error: "RESULT_NOT_FOUND", message: "Your result for this exam is not available yet." });
    return;
  }

  const result = buildStudentExamResultPayload(ctx.student, exam, rec);
  const classScores = classmates
    .map((st: any) => {
      const r = resultsAll.find(
        (row: any) => String(row.examId) === examId && String(row.studentId) === String(st.id),
      );
      if (!r) return null;
      const built = buildStudentExamResultPayload(st, exam, r);
      return { studentId: String(st.id), total: built.totalObtainedMarks, pct: built.percentage };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.total - a.total || b.pct - a.pct);
  const rankIdx = classScores.findIndex((c: any) => c.studentId === String(ctx.student.id));

  res.json({
    student: {
      id: String(ctx.student.id),
      name: String(ctx.student.name ?? ""),
      fatherName: String(ctx.student.fatherName ?? ""),
      motherName: String(ctx.student.motherName ?? ""),
      class: String(ctx.student.class ?? ""),
      section: String(ctx.student.section ?? ""),
      rollNumber: String(ctx.student.rollNumber ?? ""),
      admissionNo: String(ctx.student.admissionNo ?? ""),
      dateOfBirth: String(ctx.student.dateOfBirth ?? ""),
      mobileNumber: String(ctx.student.mobileNumber ?? ""),
      photo: ctx.student.photo ?? null,
    },
    academicSession: getCurrentAcademicSession(),
    result: {
      ...result,
      rank: rankIdx >= 0 ? rankIdx + 1 : null,
      totalRankedStudents: classScores.length,
    },
    branding,
  });
});

// ─── Smart Admit Card List & Live Server-Verified Download ────────────────────
router.get("/student/admit-cards", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const [permissions, examsAll, admitSettings, exceptions, feeRecordsAll, feeTypesAll] = await Promise.all([
    getStudentPermissions(),
    getAdapter().exams.list(),
    getAdmitCardSettings(),
    getAdmitCardExceptions(),
    getAdapter().feeRecords.listByStudent(String(ctx.student.id)),
    getAdapter().feeTypes.list(),
  ]);

  if (!permissions.allowViewAdmitCard) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const myExams = examsAll
    .filter((e: any) => {
      if (examAppliesToClass(e, ctx.student.class)) return true;
      // Also include any exam where Admin explicitly published an admit card
      // for ALL classes or for this student's specific class.
      const setting = findAdmitCardSetting(admitSettings, String(e.id), String(ctx.student.class));
      return Boolean(setting?.published);
    })
    .sort((a: any, b: any) => String(b.date ?? "").localeCompare(String(a.date ?? "")));

  const cards = myExams
    .map((exam: any) => {
      const setting = findAdmitCardSetting(admitSettings, String(exam.id), String(ctx.student.class));
      if (!setting || !setting.published) {
        return null;
      }

      const feeSummary = calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll, setting);
      const activeException = exceptions.find(
        (ex) =>
          ex.active &&
          String(ex.studentId) === String(ctx.student.id) &&
          String(ex.examId) === String(exam.id),
      );

      const condition1AdminPermission = Boolean(
        permissions.allowViewAdmitCard && permissions.allowDownloadAdmitCard,
      );
      const condition2Published = Boolean(
        setting.published && setting.allowStudentDownload,
      );
      const condition3FeeCleared = Boolean(
        !setting.requireFeeClearance || feeSummary.isCleared || activeException,
      );

      const canDownload = condition1AdminPermission && condition2Published && condition3FeeCleared;

      let statusMessage = ADMIT_CARD_READY_MESSAGE;
      if (!condition1AdminPermission) {
        statusMessage =
          "Admit card PDF download is currently disabled by school administration. Please contact your school office.";
      } else if (!setting.allowStudentDownload) {
        statusMessage =
          "Student PDF download is currently disabled for this examination. Please contact your school administration.";
      } else if (!condition3FeeCleared) {
        statusMessage = ADMIT_CARD_FEE_PENDING_MESSAGE;
      } else if (activeException && !feeSummary.isCleared) {
        statusMessage = `Special admin approval granted (${activeException.reason}). Your admit card is ready to download.`;
      }

      return {
        examId: String(exam.id),
        examName: String(exam.name),
        examDate: String(exam.date ?? ""),
        className: String(ctx.student.class ?? ""),
        schedule: getExamScheduleForClassServer(exam, ctx.student.class),
        subjects: getExamSubjectsForClassServer(exam, ctx.student.class),
        requireFeeClearance: setting.requireFeeClearance,
        requiredFeeScope: setting.requiredFeeScope,
        conditions: {
          adminPermission: condition1AdminPermission,
          published: condition2Published,
          feeCleared: condition3FeeCleared,
          exceptionGranted: Boolean(activeException),
          exceptionReason: activeException?.reason ?? null,
          exceptionApprovedBy: activeException?.grantedByAdminName ?? null,
        },
        canDownload,
        statusMessage,
        feeSummary,
      };
    })
    .filter(Boolean);

  res.json({
    allowDownloadAdmitCard: permissions.allowDownloadAdmitCard,
    admitCards: cards,
  });
});

router.get("/student/admit-cards/:examId/download", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const examId = String(req.params.examId ?? "");
  // RE-CHECK ALL 3 CONDITIONS LIVE ON SERVER EVERY TIME STUDENT ATTEMPTS DOWNLOAD
  const [permissions, examsAll, admitSettings, exceptions, feeRecordsAll, feeTypesAll, branding] =
    await Promise.all([
      getStudentPermissions(),
      getAdapter().exams.list(),
      getAdmitCardSettings(),
      getAdmitCardExceptions(),
      getAdapter().feeRecords.listByStudent(String(ctx.student.id)),
      getAdapter().feeTypes.list(),
      getDocumentBranding(),
    ]);

  // Condition 1: Admin Permission
  if (!permissions.allowViewAdmitCard || !permissions.allowDownloadAdmitCard) {
    res.status(403).json({
      error: "ACCESS_DISABLED",
      message: ACCESS_DISABLED_MESSAGE,
    });
    return;
  }

  const setting = findAdmitCardSetting(admitSettings, examId, String(ctx.student.class));
  const exam = examsAll.find((e: any) => String(e.id).trim() === examId.trim());
  const publishedForStudent = Boolean(setting && setting.published);
  if (!exam || (!examAppliesToClass(exam, ctx.student.class) && !publishedForStudent)) {
    res.status(404).json({ error: "EXAM_NOT_FOUND", message: "Examination not found." });
    return;
  }

  // Condition 2: Published Admit Card with Student Download enabled
  if (!setting || !setting.published || !setting.allowStudentDownload) {
    res.status(403).json({
      error: "ADMIT_CARD_NOT_PUBLISHED",
      message: ACCESS_DISABLED_MESSAGE,
    });
    return;
  }

  // Condition 3: Live Server-Side Fee Clearance OR Active Admin Exception
  const feeSummary = calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll, setting);
  const activeException = exceptions.find(
    (ex) =>
      ex.active &&
      String(ex.studentId) === String(ctx.student.id) &&
      String(ex.examId) === examId,
  );

  if (setting.requireFeeClearance && !feeSummary.isCleared && !activeException) {
    res.status(403).json({
      error: "FEE_PENDING",
      message: ADMIT_CARD_FEE_PENDING_MESSAGE,
      feeSummary,
    });
    return;
  }

  const subjects = getExamSubjectsForClassServer(exam, ctx.student.class);
  const schedule = getExamScheduleForClassServer(exam, ctx.student.class);

  res.json({
    verified: true,
    verifiedAt: new Date().toISOString(),
    academicSession: getCurrentAcademicSession(),
    student: {
      id: String(ctx.student.id),
      name: String(ctx.student.name ?? ""),
      fatherName: String(ctx.student.fatherName ?? ""),
      motherName: String(ctx.student.motherName ?? ""),
      class: String(ctx.student.class ?? ""),
      section: String(ctx.student.section ?? ""),
      rollNumber: String(ctx.student.rollNumber ?? ""),
      admissionNo: String(ctx.student.admissionNo ?? ""),
      dateOfBirth: String(ctx.student.dateOfBirth ?? ""),
      photo: ctx.student.photo ?? null,
    },
    exam: {
      id: String(exam.id),
      name: String(exam.name),
      date: String(exam.date ?? ""),
      maxMarks: Number(exam.maxMarks ?? 100),
      subjects,
      schedule,
    },
    branding,
    feeCleared: feeSummary.isCleared,
    exceptionApplied: Boolean(activeException),
  });
});

// ─── Student Fee Payment Helpers ──────────────────────────────────────────────
function buildStudentPayableItems(student: any, feeRecordsAll: any[], feeTypesAll: any[]) {
  const myRecords = feeRecordsAll.filter((r: any) => String(r.studentId) === String(student.id));
  const items: Array<{
    key: string;
    feeCategory: "annual" | "additional";
    feeTypeId: string | null;
    name: string;
    totalAmount: number;
    paidAmount: number;
    pendingAmount: number;
  }> = [];

  const annualFee = Math.max(0, Number(student.annualFee ?? 0) || 0);
  const discountType = student?.discountType === "percent" ? "percent" : "fixed";
  const discountValue = Math.max(0, Number(student?.discountValue ?? 0) || 0);
  const explicitDiscount = Math.max(0, Number(student.discountAmount ?? student.approvedDiscount ?? 0) || 0);
  const discount =
    discountValue > 0
      ? discountType === "percent"
        ? Math.round((annualFee * Math.min(100, discountValue)) / 100)
        : Math.min(annualFee, discountValue)
      : Math.min(annualFee, explicitDiscount);
  const netAnnual = Math.max(0, annualFee - discount);
  const annualPaid = myRecords
    .filter(
      (r: any) =>
        r.feeCategory === "annual" ||
        (!r.feeCategory && String(r.feeTypeName ?? r.description ?? "").toLowerCase().includes("annual")),
    )
    .reduce((sum: number, r: any) => sum + (Number(r.amount) || 0), 0);

  const annualFeeType = feeTypesAll.find(
    (ft: any) =>
      ft?.category === "annual" || String(ft?.name ?? "").toLowerCase().includes("annual fee"),
  );

  items.push({
    key: "annual",
    feeCategory: "annual",
    feeTypeId: annualFeeType ? String(annualFeeType.id) : null,
    name: annualFeeType?.name ? String(annualFeeType.name) : "Annual Fee",
    totalAmount: netAnnual,
    paidAmount: annualPaid,
    pendingAmount: Math.max(0, netAnnual - annualPaid),
  });

  for (const ft of feeTypesAll) {
    if (!ft || !ft.id) continue;
    const isAnnual =
      ft.category === "annual" || String(ft.name ?? "").toLowerCase().includes("annual fee");
    if (isAnnual) continue;
    const ftId = String(ft.id);
    const ftName = String(ft.name ?? "School Fee");
    const ftTotal = Math.max(0, Number(ft.amount ?? 0) || 0);
    const ftPaid = myRecords
      .filter(
        (r: any) =>
          String(r.feeTypeId ?? "") === ftId ||
          (!r.feeTypeId && String(r.feeTypeName ?? "").toLowerCase() === ftName.toLowerCase()),
      )
      .reduce((sum: number, r: any) => sum + (Number(r.amount) || 0), 0);

    items.push({
      key: `ft_${ftId}`,
      feeCategory: "additional",
      feeTypeId: ftId,
      name: ftName,
      totalAmount: ftTotal,
      paidAmount: ftPaid,
      pendingAmount: Math.max(0, ftTotal - ftPaid),
    });
  }

  return items;
}

function generateReceiptNumber(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${ymd}-${rand}`;
}

// ─── Fee Details & Online / Manual QR Fee Payment ─────────────────────────────
router.get("/student/fees", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  try {
    const permissions = await getStudentPermissions();
    if (!permissions.allowViewFees) {
      res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
      return;
    }

    const [feeRecordsAll, feeTypesAll, branding, paymentSettings, qrImageDataUrl, allManualPayments] =
      await Promise.all([
        getAdapter().feeRecords.listByStudent(String(ctx.student.id)),
        getAdapter().feeTypes.list(),
        getDocumentBranding(),
        getPaymentSettings(),
        getManualQrImageDataUrl(),
        getManualPaymentSubmissions(),
      ]);

    const summary = calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll, {
      requiredFeeScope: "annual",
      requiredFeeTypeIds: [],
      previousDuesRequired: 0,
    });

    const payableItems = buildStudentPayableItems(ctx.student, feeRecordsAll, feeTypesAll);
    const paymentConfig = buildPublicPaymentConfig(paymentSettings, qrImageDataUrl);
    // Approved manual payments appear ONLY in Payment History (never as an "Approved" card under Manual Submissions).
    const manualPayments = allManualPayments
      .filter((m) => {
        if (String(m.studentId) !== String(ctx.student.id)) return false;
        const status = String(m.status ?? "pending").trim().toLowerCase();
        return status !== "approved";
      })
      .slice(0, 40);

    res.json({
      student: {
        id: String(ctx.student.id),
        name: String(ctx.student.name ?? ""),
        class: String(ctx.student.class ?? ""),
        rollNumber: String(ctx.student.rollNumber ?? ""),
        fatherName: String(ctx.student.fatherName ?? ""),
        mobileNumber: String(ctx.student.mobileNumber ?? ""),
      },
      summary,
      payableItems,
      paymentConfig,
      manualPayments,
      branding,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Could not load student fee details." });
  }
});

// ─── Student Payment: Create Razorpay Order ───────────────────────────────────
router.post("/student/payments/razorpay/create-order", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const permissions = await getStudentPermissions();
  if (!permissions.allowViewFees) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const [settings, feeRecordsAll, feeTypesAll] = await Promise.all([
    getPaymentSettings(),
    getAdapter().feeRecords.listByStudent(String(ctx.student.id)),
    getAdapter().feeTypes.list(),
  ]);

  const creds = resolveEffectiveRazorpayCredentials(settings);
  if (!settings.razorpayEnabled || !creds.keyId || !creds.keySecret) {
    res.status(400).json({ error: "Online Razorpay payment is currently disabled by school administration." });
    return;
  }

  const amount = Math.round(Number(req.body?.amount ?? 0));
  if (!Number.isFinite(amount) || amount < 1 || amount > 500_000) {
    res.status(400).json({ error: "Please enter a valid payment amount between ₹1 and ₹5,00,000." });
    return;
  }

  const payableItems = buildStudentPayableItems(ctx.student, feeRecordsAll, feeTypesAll);
  const requestedCategory = req.body?.feeCategory === "additional" ? "additional" : "annual";
  const requestedFeeTypeId = req.body?.feeTypeId ? String(req.body.feeTypeId).trim() : null;

  const matchedItem =
    requestedCategory === "annual"
      ? payableItems.find((i) => i.feeCategory === "annual")
      : payableItems.find((i) => i.feeCategory === "additional" && i.feeTypeId === requestedFeeTypeId);

  if (!matchedItem) {
    res.status(400).json({ error: "Selected fee type is invalid or no longer available." });
    return;
  }

  if (matchedItem.feeCategory === "annual" && matchedItem.totalAmount > 0 && amount > matchedItem.pendingAmount) {
    res.status(400).json({
      error: `Amount exceeds remaining annual fee balance (₹${matchedItem.pendingAmount.toLocaleString("en-IN")}).`,
    });
    return;
  }

  try {
    const internalId = createEntityId("rzp");
    const amountPaise = amount * 100;
    const remoteOrder = await createRazorpayOrderRemote({
      keyId: creds.keyId,
      keySecret: creds.keySecret,
      amountPaise,
      receipt: `STU_${ctx.student.id}_${Date.now()}`.slice(0, 40),
      notes: {
        studentId: String(ctx.student.id),
        studentName: String(ctx.student.name ?? "").slice(0, 80),
        className: String(ctx.student.class ?? "").slice(0, 40),
        feeTypeName: matchedItem.name.slice(0, 80),
      },
    });

    const checkoutToken = generateCheckoutToken();
    const orderRecord: RazorpayOrderRecord = {
      id: internalId,
      razorpayOrderId: remoteOrder.id,
      studentId: String(ctx.student.id),
      studentName: String(ctx.student.name ?? ""),
      className: String(ctx.student.class ?? ""),
      rollNumber: String(ctx.student.rollNumber ?? ""),
      feeCategory: matchedItem.feeCategory,
      feeTypeId: matchedItem.feeTypeId,
      feeTypeName: matchedItem.name,
      amount,
      amountPaise,
      currency: "INR",
      status: "created",
      checkoutTokenHash: hashCheckoutToken(checkoutToken),
      checkoutExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
    };

    const existingOrders = await getRazorpayOrders();
    existingOrders.unshift(orderRecord);
    await saveRazorpayOrders(existingOrders);

    const safeReturnUrl = sanitizePaymentReturnUrl(req.body?.returnUrl);
    res.status(201).json({
      orderId: orderRecord.razorpayOrderId,
      amount,
      amountPaise,
      currency: "INR",
      feeTypeName: matchedItem.name,
      checkoutPath: `/api/student/payments/razorpay/checkout/${encodeURIComponent(orderRecord.razorpayOrderId)}?ct=${encodeURIComponent(checkoutToken)}&ru=${encodeURIComponent(safeReturnUrl)}`,
    });
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || "Could not create Razorpay payment order. Please check gateway credentials.",
    });
  }
});

const DEFAULT_APP_PAYMENT_RETURN_URL = "schoolmanagement://student/fees";

function sanitizePaymentReturnUrl(raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (!value || value.length > 300 || /[\r\n\t\s"'<>\\]/.test(value)) {
    return DEFAULT_APP_PAYMENT_RETURN_URL;
  }
  try {
    const parsed = new URL(value);
    const proto = parsed.protocol.toLowerCase();
    // Strictly allow only our registered app deep-link scheme (and Expo Go dev scheme)
    if (proto === "schoolmanagement:" || proto === "exp:" || proto === "exps:") {
      // Strip any existing query/hash so only server-controlled status parameters are attached
      return `${parsed.protocol}//${parsed.host}${parsed.pathname || ""}`;
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_APP_PAYMENT_RETURN_URL;
}

function buildPaymentReturnHref(
  baseReturnUrl: string,
  status: "success" | "cancelled",
  receiptNumber?: string,
  orderId?: string,
): string {
  const safeBase = sanitizePaymentReturnUrl(baseReturnUrl);
  const params = [`payment=${encodeURIComponent(status)}`];
  if (receiptNumber) params.push(`receipt=${encodeURIComponent(receiptNumber)}`);
  if (orderId) params.push(`orderId=${encodeURIComponent(orderId)}`);
  return `${safeBase}?${params.join("&")}`;
}

function formatCheckoutClassLabel(className: string): string {
  const clean = String(className ?? "").trim();
  if (!clean) return "";
  return /^class\s+/i.test(clean) ? clean : `Class ${clean}`;
}

// ─── Student Payment: Signed Razorpay Hosted Checkout Page ────────────────────
router.get("/student/payments/razorpay/checkout/:orderId", async (req, res) => {
  const orderId = String(req.params.orderId ?? "").trim();
  const token = String(req.query?.ct ?? "").trim();
  const safeReturnUrl = sanitizePaymentReturnUrl(req.query?.ru);
  if (!orderId || !token) {
    res.status(400).type("html").send("<h1>Invalid payment session</h1>");
    return;
  }

  const [orders, settings] = await Promise.all([getRazorpayOrders(), getPaymentSettings()]);
  const order = orders.find((o) => o.razorpayOrderId === orderId);
  if (!order) {
    res.status(404).type("html").send("<h1>Payment order not found</h1>");
    return;
  }

  if (order.status === "paid") {
    const doneHref = buildPaymentReturnHref(
      safeReturnUrl,
      "success",
      order.receiptNumber || order.razorpayPaymentId || "",
      order.razorpayOrderId,
    );
    const donePayload = safeJsonForScript({ href: doneHref });
    res
      .status(200)
      .type("html")
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Payment Completed</title><style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f0fdf4;color:#14532d;padding:24px}.card{background:#fff;border:1px solid #bbf7d0;border-radius:18px;max-width:400px;width:100%;padding:24px;text-align:center;box-shadow:0 12px 30px rgba(20,83,45,.08)}a.btn{display:inline-block;margin-top:16px;background:#059669;color:#fff;text-decoration:none;border-radius:12px;padding:13px 22px;font-weight:700;font-size:15px}</style></head><body><div class="card"><h2>Payment Already Completed</h2><p>Receipt: <strong>${escapeHtml(order.receiptNumber || order.razorpayPaymentId || "")}</strong></p><p>Redirecting you back to the app...</p><a class="btn" href="${escapeHtml(doneHref)}">Return to App</a></div><script>const d=${donePayload};setTimeout(function(){window.location.replace(d.href);},700);</script></body></html>`,
      );
    return;
  }

  const expired = new Date(order.checkoutExpiresAt).getTime() < Date.now();
  if (expired || order.checkoutTokenHash !== hashCheckoutToken(token)) {
    res.status(403).type("html").send("<h1>Payment link expired or invalid. Please retry from the app.</h1>");
    return;
  }

  const creds = resolveEffectiveRazorpayCredentials(settings);
  if (!creds.keyId || !creds.keySecret) {
    res.status(503).type("html").send("<h1>Razorpay gateway is not configured.</h1>");
    return;
  }

  const classLabel = formatCheckoutClassLabel(order.className);
  const cancelHref = buildPaymentReturnHref(safeReturnUrl, "cancelled", "", order.razorpayOrderId);
  const configPayload = safeJsonForScript({
    key: creds.keyId,
    amount: order.amountPaise,
    currency: order.currency,
    name: "DR. APJ ABDUL KALAM JATIYA VIDYALAYA",
    description: `${order.feeTypeName} — ${order.studentName}${classLabel ? ` (${classLabel})` : ""}`,
    order_id: order.razorpayOrderId,
    prefill: { name: order.studentName },
    notes: {
      studentId: order.studentId,
      className: order.className,
      feeTypeName: order.feeTypeName,
    },
    theme: { color: "#1E3A8A" },
    checkoutToken: token,
    returnUrl: safeReturnUrl,
  });

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Fee Payment — DR. APJ ABDUL KALAM JATIYA VIDYALAYA</title>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a;padding:20px}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:18px;max-width:420px;width:100%;padding:24px;box-shadow:0 12px 30px rgba(15,23,42,.08);text-align:center}
    h1{font-size:18px;margin:0 0 6px}
    .sub{font-size:13px;color:#475569;margin:0 0 18px}
    .amt{font-size:30px;font-weight:800;color:#1e3a8a;margin:12px 0}
    .btn{background:#1e3a8a;color:#fff;border:none;border-radius:12px;padding:13px 20px;font-size:15px;font-weight:700;width:100%;cursor:pointer}
    .btn-return{display:none;margin-top:14px;background:#059669;color:#fff;text-decoration:none;border-radius:12px;padding:13px 20px;font-size:15px;font-weight:700;box-sizing:border-box;width:100%}
    .btn-return.show{display:block}
    .btn-back{display:inline-block;margin-top:12px;color:#475569;text-decoration:none;font-size:13px;font-weight:600}
    .msg{margin-top:14px;font-size:13px;line-height:1.5;padding:10px 12px;border-radius:10px;display:none}
    .ok{display:block;background:#dcfce7;color:#166534}
    .err{display:block;background:#fee2e2;color:#991b1b}
  </style>
</head>
<body>
  <div class="card">
    <h1>DR. APJ ABDUL KALAM JATIYA VIDYALAYA</h1>
    <p class="sub">${escapeHtml(order.feeTypeName)} • ${escapeHtml(order.studentName)}${classLabel ? ` (${escapeHtml(classLabel)})` : ""}</p>
    <div class="amt">&#8377;${escapeHtml(order.amount.toLocaleString("en-IN"))}</div>
    <button id="payBtn" class="btn">Pay Securely with Razorpay</button>
    <div id="status" class="msg"></div>
    <a id="returnBtn" class="btn-return" href="${escapeHtml(cancelHref)}">Return to App</a>
    <a id="backBtn" class="btn-back" href="${escapeHtml(cancelHref)}">Cancel &amp; Return to App</a>
  </div>
  <script>
    const cfg = ${configPayload};
    const statusEl = document.getElementById('status');
    const payBtn = document.getElementById('payBtn');
    const returnBtn = document.getElementById('returnBtn');
    const backBtn = document.getElementById('backBtn');
    function buildReturnUrl(paymentStatus, receiptNo) {
      let url = cfg.returnUrl + '?payment=' + encodeURIComponent(paymentStatus) + '&orderId=' + encodeURIComponent(cfg.order_id);
      if (receiptNo) url += '&receipt=' + encodeURIComponent(receiptNo);
      return url;
    }
    function showStatus(text, ok) {
      statusEl.textContent = text;
      statusEl.className = 'msg ' + (ok ? 'ok' : 'err');
    }
    function redirectToApp(url) {
      returnBtn.setAttribute('href', url);
      returnBtn.className = 'btn-return show';
      backBtn.style.display = 'none';
      setTimeout(function() {
        try { window.location.replace(url); } catch (_) { window.location.href = url; }
      }, 850);
    }
    async function verifyOnServer(resp) {
      payBtn.disabled = true;
      showStatus('Verifying payment with school server...', true);
      try {
        const r = await fetch('/api/student/payments/razorpay/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpaySignature: resp.razorpay_signature,
            checkoutToken: cfg.checkoutToken
          })
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Verification failed');
        const receiptNo = data.receiptNumber || '';
        payBtn.style.display = 'none';
        showStatus('Payment Successful! Receipt No: ' + receiptNo + '. Returning to the app...', true);
        redirectToApp(buildReturnUrl('success', receiptNo));
      } catch (e) {
        payBtn.disabled = false;
        showStatus(e.message || 'Verification failed. Contact school admin with your payment ID.', false);
      }
    }
    function launch() {
      if (typeof Razorpay === 'undefined') {
        showStatus('Razorpay Checkout failed to load. Check internet connection and retry.', false);
        return;
      }
      const rzp = new Razorpay({
        key: cfg.key,
        amount: cfg.amount,
        currency: cfg.currency,
        name: cfg.name,
        description: cfg.description,
        order_id: cfg.order_id,
        prefill: cfg.prefill,
        notes: cfg.notes,
        theme: cfg.theme,
        handler: verifyOnServer
      });
      rzp.on('payment.failed', function(res) {
        showStatus((res && res.error && res.error.description) || 'Payment was not completed.', false);
      });
      rzp.open();
    }
    payBtn.addEventListener('click', launch);
    window.addEventListener('load', function() { setTimeout(launch, 250); });
  </script>
</body>
</html>`);
});

// ─── Student Payment: Verify Razorpay Signature & Credit Official Fee Record ──
router.post("/student/payments/razorpay/verify", async (req, res) => {
  const razorpayOrderId = String(req.body?.razorpayOrderId ?? req.body?.razorpay_order_id ?? "").trim();
  const razorpayPaymentId = String(req.body?.razorpayPaymentId ?? req.body?.razorpay_payment_id ?? "").trim();
  const razorpaySignature = String(req.body?.razorpaySignature ?? req.body?.razorpay_signature ?? "").trim();
  const checkoutToken = String(req.body?.checkoutToken ?? "").trim();

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    res.status(400).json({ error: "Missing Razorpay verification details." });
    return;
  }

  // Allow verification via valid student session OR valid single-use checkoutToken bound to the order
  let sessionStudentId: string | null = null;
  if (req.get("authorization")) {
    const session = await findAuthSession(bearerToken(req.get("authorization")));
    if (session && session.role === "student") {
      sessionStudentId = String(session.userId);
    }
  }

  const [orders, settings] = await Promise.all([getRazorpayOrders(), getPaymentSettings()]);
  const orderIdx = orders.findIndex((o) => o.razorpayOrderId === razorpayOrderId);
  if (orderIdx < 0) {
    res.status(404).json({ error: "Payment order not found." });
    return;
  }
  const order = orders[orderIdx];

  const authorizedBySession = Boolean(sessionStudentId && sessionStudentId === String(order.studentId));
  const authorizedByToken = Boolean(
    checkoutToken && order.checkoutTokenHash === hashCheckoutToken(checkoutToken),
  );
  if (!authorizedBySession && !authorizedByToken) {
    res.status(403).json({ error: "Unauthorized payment verification request." });
    return;
  }

  // Idempotency: if already credited, return the existing receipt without double-crediting
  if (order.status === "paid" && order.feeRecordId) {
    res.json({
      verified: true,
      alreadyRecorded: true,
      receiptNumber: order.receiptNumber,
      feeRecordId: order.feeRecordId,
      amount: order.amount,
    });
    return;
  }

  const creds = resolveEffectiveRazorpayCredentials(settings);
  const validSig = verifyRazorpaySignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    keySecret: creds.keySecret,
  });
  if (!validSig) {
    res.status(400).json({ error: "Razorpay signature verification failed." });
    return;
  }

  const receiptNumber = generateReceiptNumber("RZP");
  const todayISO = new Date().toISOString().split("T")[0];

  const createdFeeRecord = await getAdapter().feeRecords.create({
    studentId: order.studentId,
    studentName: order.studentName,
    class: order.className,
    amount: order.amount,
    date: todayISO,
    description: `${order.feeTypeName} (Razorpay: ${razorpayPaymentId})`,
    feeTypeId: order.feeTypeId,
    feeTypeName: order.feeTypeName,
    collectedBy: "Razorpay Online",
    receiptNumber,
    paymentMethod: "Razorpay",
    feeCategory: order.feeCategory,
  });

  orders[orderIdx] = {
    ...order,
    status: "paid",
    razorpayPaymentId,
    receiptNumber,
    feeRecordId: String(createdFeeRecord?.id ?? ""),
    paidAt: new Date().toISOString(),
  };
  await saveRazorpayOrders(orders);

  await appendPortalAuditLog({
    action: "RAZORPAY_FEE_PAYMENT_VERIFIED",
    actorId: order.studentId,
    actorName: order.studentName,
    actorRole: "student",
    target: `${order.studentName} (${order.className}) — ${order.feeTypeName}`,
    details: `₹${order.amount} paid via Razorpay (${razorpayPaymentId}), Receipt ${receiptNumber}`,
  });

  res.json({
    verified: true,
    receiptNumber,
    feeRecordId: String(createdFeeRecord?.id ?? ""),
    amount: order.amount,
  });
});

// ─── Student Payment: Submit Manual QR / UPI Payment with Transaction No ──────
router.post("/student/payments/manual/submit", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const permissions = await getStudentPermissions();
  if (!permissions.allowViewFees) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const [settings, qrImageDataUrl, feeRecordsAll, feeTypesAll, existingList] = await Promise.all([
    getPaymentSettings(),
    getManualQrImageDataUrl(),
    getAdapter().feeRecords.listByStudent(String(ctx.student.id)),
    getAdapter().feeTypes.list(),
    getManualPaymentSubmissions(),
  ]);

  if (!settings.manualEnabled || (!qrImageDataUrl && !settings.manualUpiId.trim())) {
    res.status(400).json({ error: "Manual QR / UPI payment is currently disabled by school administration." });
    return;
  }

  const amount = Math.round(Number(req.body?.amount ?? 0));
  const transactionId = String(req.body?.transactionId ?? "").trim().replace(/\s+/g, "");
  const payerNote = String(req.body?.payerNote ?? "").trim().slice(0, 200);

  if (!Number.isFinite(amount) || amount < 1 || amount > 500_000) {
    res.status(400).json({ error: "Please enter a valid payment amount between ₹1 and ₹5,00,000." });
    return;
  }
  if (transactionId.length < 4 || transactionId.length > 80 || !/^[A-Za-z0-9._:/-]+$/.test(transactionId)) {
    res.status(400).json({
      error: "Please enter a valid Transaction / UTR Number (4–80 letters/digits).",
    });
    return;
  }

  // Block duplicate UTR/Transaction ID if already pending or approved
  const dup = existingList.find(
    (m) => m.status !== "rejected" && m.transactionId.toLowerCase() === transactionId.toLowerCase(),
  );
  if (dup) {
    res.status(409).json({
      error: "This Transaction / UTR Number has already been submitted. Please verify your reference number.",
    });
    return;
  }

  const payableItems = buildStudentPayableItems(ctx.student, feeRecordsAll, feeTypesAll);
  const requestedCategory = req.body?.feeCategory === "additional" ? "additional" : "annual";
  const requestedFeeTypeId = req.body?.feeTypeId ? String(req.body.feeTypeId).trim() : null;
  const matchedItem =
    requestedCategory === "annual"
      ? payableItems.find((i) => i.feeCategory === "annual")
      : payableItems.find((i) => i.feeCategory === "additional" && i.feeTypeId === requestedFeeTypeId);

  if (!matchedItem) {
    res.status(400).json({ error: "Selected fee type is invalid or no longer available." });
    return;
  }

  if (matchedItem.feeCategory === "annual" && matchedItem.totalAmount > 0 && amount > matchedItem.pendingAmount) {
    res.status(400).json({
      error: `Amount exceeds remaining annual fee balance (₹${matchedItem.pendingAmount.toLocaleString("en-IN")}).`,
    });
    return;
  }

  const submission: ManualPaymentSubmission = {
    id: createEntityId("mpay"),
    studentId: String(ctx.student.id),
    studentName: String(ctx.student.name ?? ""),
    className: String(ctx.student.class ?? ""),
    rollNumber: String(ctx.student.rollNumber ?? ""),
    feeCategory: matchedItem.feeCategory,
    feeTypeId: matchedItem.feeTypeId,
    feeTypeName: matchedItem.name,
    amount,
    transactionId,
    payerNote: payerNote || undefined,
    status: "pending",
    submittedAt: new Date().toISOString(),
  };

  existingList.unshift(submission);
  await saveManualPaymentSubmissions(existingList);

  try {
    await sendAdminManualPaymentAlert({
      paymentId: submission.id,
      studentId: submission.studentId,
      studentName: submission.studentName,
      className: submission.className,
      rollNumber: submission.rollNumber,
      feeTypeName: submission.feeTypeName,
      amount: submission.amount,
      transactionId: submission.transactionId,
    });
  } catch {
    // Non-fatal: manual payment submission is already saved
  }

  await appendPortalAuditLog({
    action: "MANUAL_FEE_PAYMENT_SUBMITTED",
    actorId: String(ctx.student.id),
    actorName: String(ctx.student.name ?? "Student"),
    actorRole: "student",
    target: `${ctx.student.name} (${ctx.student.class}) — ${matchedItem.name}`,
    details: `₹${amount} submitted with UTR/Txn ${transactionId} (pending admin verification)`,
  });

  res.status(201).json({ submission });
});

// ─── Exam Schedule, Study Materials, Homework, Routine, Holidays, Notices, Leaderboard ──
router.get("/student/exam-schedule", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const examsAll = await getAdapter().exams.list();
  const list = examsAll
    .filter((e: any) => examAppliesToClass(e, ctx.student.class))
    .sort((a: any, b: any) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
    .map((exam: any) => ({
      id: String(exam.id),
      name: String(exam.name),
      date: String(exam.date ?? ""),
      maxMarks: Number(exam.maxMarks ?? 100),
      subjects: getExamSubjectsForClassServer(exam, ctx.student.class),
      schedule: getExamScheduleForClassServer(exam, ctx.student.class),
    }));

  res.json({ exams: list });
});

router.get("/student/study-materials", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentClassKey = normalizeClassKey(ctx.student.class);
  const all = await getStudyMaterials();
  const mine = all.filter(
    (m) => normalizeClassKey(m.className) === "all" || normalizeClassKey(m.className) === studentClassKey,
  );
  res.json({ materials: mine });
});

router.get("/student/study-materials/:id/pdf", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const materialId = String(req.params.id ?? "").trim();
  if (!isSafeMaterialId(materialId)) {
    res.status(400).json({ error: "INVALID_MATERIAL_ID", message: "Invalid study material ID." });
    return;
  }

  const all = await getStudyMaterials();
  const item = all.find((m) => m.id === materialId);
  if (!item) {
    res.status(404).json({ error: "NOT_FOUND", message: "Study material not found." });
    return;
  }
  const studentClassKey = normalizeClassKey(ctx.student.class);
  const allowedClass =
    normalizeClassKey(item.className) === "all" ||
    normalizeClassKey(item.className) === studentClassKey;
  if (!allowedClass) {
    res.status(403).json({ error: "FORBIDDEN", message: "This study material is not assigned to your class." });
    return;
  }
  if (!item.hasPdf) {
    res.status(404).json({ error: "PDF_NOT_ATTACHED", message: "No PDF document is attached to this study material." });
    return;
  }
  const pdf = await getStudyMaterialPdf(materialId);
  if (!pdf) {
    res.status(404).json({ error: "PDF_NOT_FOUND", message: "The attached PDF file could not be found." });
    return;
  }
  sendPdfResponse(req, res, pdf);
});

router.get("/student/homework", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const [permissions, allHomework, allSubmissions] = await Promise.all([
    getStudentPermissions(),
    getHomeworkAssignments(),
    getHomeworkSubmissions(),
  ]);

  const studentClassKey = normalizeClassKey(ctx.student.class);
  const mine = allHomework
    .filter(
      (h) =>
        normalizeClassKey(h.className) === "all" ||
        normalizeClassKey(h.className) === studentClassKey,
    )
    .map((hw) => {
      const sub = allSubmissions.find(
        (s) => s.homeworkId === hw.id && String(s.studentId) === String(ctx.student.id),
      );
      return {
        ...hw,
        canSubmit: Boolean(permissions.allowHomeworkSubmission && hw.allowSubmission),
        mySubmission: sub ?? null,
      };
    });

  res.json({
    allowHomeworkSubmission: permissions.allowHomeworkSubmission,
    homework: mine,
  });
});

router.post("/student/homework/:id/submit", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const homeworkId = String(req.params.id ?? "").trim();
  const answerText = String(req.body?.answerText ?? "").trim().slice(0, 4000);
  const attachmentUrl = String(req.body?.attachmentUrl ?? "").trim().slice(0, 1000);

  if (!answerText && !attachmentUrl) {
    res.status(400).json({ error: "Please write your answer or attach a link before submitting." });
    return;
  }
  if (attachmentUrl && !isSafeHttpUrl(attachmentUrl)) {
    res.status(400).json({ error: "Attachment link must be a valid http:// or https:// URL." });
    return;
  }

  const [permissions, allHomework, allSubmissions] = await Promise.all([
    getStudentPermissions(),
    getHomeworkAssignments(),
    getHomeworkSubmissions(),
  ]);

  const hw = allHomework.find((h) => h.id === homeworkId);
  if (!hw) {
    res.status(404).json({ error: "Homework assignment not found." });
    return;
  }
  const studentClassKey = normalizeClassKey(ctx.student.class);
  if (
    normalizeClassKey(hw.className) !== "all" &&
    normalizeClassKey(hw.className) !== studentClassKey
  ) {
    res.status(403).json({ error: "ACCESS_DENIED", message: "This assignment is not assigned to your class." });
    return;
  }
  if (!permissions.allowHomeworkSubmission || !hw.allowSubmission) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: "Homework submission is disabled." });
    return;
  }

  const existingIdx = allSubmissions.findIndex(
    (s) => s.homeworkId === homeworkId && String(s.studentId) === String(ctx.student.id),
  );
  const nextSub = {
    id: existingIdx >= 0 ? allSubmissions[existingIdx].id : createEntityId("hwsub"),
    homeworkId,
    studentId: String(ctx.student.id),
    studentName: String(ctx.student.name ?? ""),
    className: String(ctx.student.class ?? ""),
    rollNumber: String(ctx.student.rollNumber ?? ""),
    answerText,
    attachmentUrl: attachmentUrl || undefined,
    submittedAt: new Date().toISOString(),
    status: "submitted" as const,
  };

  if (existingIdx >= 0) {
    allSubmissions[existingIdx] = nextSub;
  } else {
    allSubmissions.unshift(nextSub);
  }
  await saveHomeworkSubmissions(allSubmissions);
  res.json({ submission: nextSub });
});

router.get("/student/routine", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentClassKey = normalizeClassKey(ctx.student.class);
  const all = await getClassRoutines();
  const mine = all
    .filter((r) => {
      const entryKey = normalizeClassKey(r.className);
      return entryKey === studentClassKey || entryKey === "all";
    })
    .sort((a, b) => a.period - b.period);
  res.json({ routine: mine, className: String(ctx.student.class ?? "") });
});

router.get("/student/holidays", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const [configuredHolidays, attendanceAll] = await Promise.all([
    getSchoolHolidays(),
    getAdapter().attendance.listByStudent(String(ctx.student.id)),
  ]);

  const seenDates = new Set(configuredHolidays.map((h) => h.date));
  const derivedFromAttendance = attendanceAll
    .filter((r: any) => String(r.studentId) === String(ctx.student.id) && r.status === "holiday" && !seenDates.has(r.date))
    .map((r: any) => {
      seenDates.add(r.date);
      return {
        id: `att_hol_${r.date}`,
        title: String(r.takenBy || "School Holiday").replace(/^System\s*—\s*/i, ""),
        date: String(r.date),
        description: "Recorded on school attendance calendar",
        createdBy: "School Calendar",
        createdAt: String(r.date),
      };
    });

  const merged = [...configuredHolidays, ...derivedFromAttendance].sort((a, b) =>
    String(b.date).localeCompare(String(a.date)),
  );
  res.json({ holidays: merged });
});

router.get("/student/notices", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentId = String(ctx.student.id);
  const permissions = await getStudentPermissions();
  const [notices, feeRecordsAll, feeTypesAll, seenNoticeIds, deletedNoticeIds] = await Promise.all([
    getSchoolNotices(),
    permissions.allowViewFees ? getAdapter().feeRecords.listByStudent(studentId) : Promise.resolve([]),
    permissions.allowViewFees ? getAdapter().feeTypes.list() : Promise.resolve([]),
    getStudentSeenNoticeIds(studentId),
    getStudentDeletedNoticeIds(studentId),
  ]);

  const classNotices = filterNoticesForStudent(notices, ctx.student.class, studentId, deletedNoticeIds);
  const feeSummary = permissions.allowViewFees
    ? calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll)
    : null;
  const dynamicAlerts = buildStudentDynamicFeeNotices(ctx.student, feeSummary).filter(
    (n) => !deletedNoticeIds.has(String(n.id)),
  );

  const allNotices = [...dynamicAlerts, ...classNotices];
  const allNoticeIds = allNotices.map((n) => String(n.id));
  const unreadBeforeView = allNoticeIds.filter((id) => !seenNoticeIds.has(id)).length;
  const isPeek = String(req.query.peek ?? "") === "1";

  const enrichedNotices = allNotices.map((n) => ({
    ...n,
    isRead: seenNoticeIds.has(String(n.id)),
  }));

  if (!isPeek && allNoticeIds.length > 0) {
    await markStudentNoticesSeen(studentId, allNoticeIds);
  }

  res.json({
    notices: enrichedNotices,
    unreadBeforeView,
    unreadCount: isPeek ? unreadBeforeView : 0,
  });
});

router.post("/student/notices/mark-seen", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentId = String(ctx.student.id);
  const rawIds = Array.isArray(req.body?.noticeIds)
    ? req.body.noticeIds.map((id: unknown) => String(id ?? "").trim()).filter(Boolean)
    : [];

  let idsToMark = rawIds;
  if (idsToMark.length === 0) {
    const permissions = await getStudentPermissions();
    const [notices, feeRecordsAll, feeTypesAll, deletedNoticeIds] = await Promise.all([
      getSchoolNotices(),
      permissions.allowViewFees ? getAdapter().feeRecords.listByStudent(studentId) : Promise.resolve([]),
      permissions.allowViewFees ? getAdapter().feeTypes.list() : Promise.resolve([]),
      getStudentDeletedNoticeIds(studentId),
    ]);
    const classNotices = filterNoticesForStudent(notices, ctx.student.class, studentId, deletedNoticeIds);
    const feeSummary = permissions.allowViewFees
      ? calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll)
      : null;
    const dynamicAlerts = buildStudentDynamicFeeNotices(ctx.student, feeSummary).filter(
      (n) => !deletedNoticeIds.has(String(n.id)),
    );
    idsToMark = [
      ...dynamicAlerts.map((n) => String(n.id)),
      ...classNotices.map((n) => String(n.id)),
    ];
  }

  const record = await markStudentNoticesSeen(studentId, idsToMark);
  res.json({
    success: true,
    unreadNoticesCount: 0,
    seenCount: record.seenIds.length,
    lastSeenAt: record.lastSeenAt,
  });
});

router.delete("/student/notices/:id", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentId = String(ctx.student.id);
  const noticeId = String(req.params.id ?? "").trim();
  if (!noticeId) {
    res.status(400).json({ error: "Notification ID is required." });
    return;
  }

  await Promise.all([
    markStudentNoticesDeleted(studentId, [noticeId]),
    markStudentNoticesSeen(studentId, [noticeId]),
  ]);

  res.json({ deleted: true, id: noticeId });
});

router.post("/student/notices/delete-all", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const studentId = String(ctx.student.id);
  const rawIds = Array.isArray(req.body?.noticeIds)
    ? req.body.noticeIds.map((id: unknown) => String(id ?? "").trim()).filter(Boolean)
    : [];

  let idsToDelete = rawIds;
  if (idsToDelete.length === 0) {
    const permissions = await getStudentPermissions();
    const [notices, feeRecordsAll, feeTypesAll, deletedNoticeIds] = await Promise.all([
      getSchoolNotices(),
      permissions.allowViewFees ? getAdapter().feeRecords.listByStudent(studentId) : Promise.resolve([]),
      permissions.allowViewFees ? getAdapter().feeTypes.list() : Promise.resolve([]),
      getStudentDeletedNoticeIds(studentId),
    ]);
    const classNotices = filterNoticesForStudent(notices, ctx.student.class, studentId, deletedNoticeIds);
    const feeSummary = permissions.allowViewFees
      ? calculateStudentFeeClearance(ctx.student, feeRecordsAll, feeTypesAll)
      : null;
    const dynamicAlerts = buildStudentDynamicFeeNotices(ctx.student, feeSummary).filter(
      (n) => !deletedNoticeIds.has(String(n.id)),
    );
    idsToDelete = [
      ...dynamicAlerts.map((n) => String(n.id)),
      ...classNotices.map((n) => String(n.id)),
    ];
  }

  if (idsToDelete.length > 0) {
    await Promise.all([
      markStudentNoticesDeleted(studentId, idsToDelete),
      markStudentNoticesSeen(studentId, idsToDelete),
    ]);
  }

  res.json({
    deleted: true,
    deletedCount: idsToDelete.length,
    deletedIds: idsToDelete,
  });
});

router.post("/student/notifications/device", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const token = String(req.body?.token ?? "").trim();
  if (!isValidStudentExpoPushToken(token)) {
    res.status(400).json({ error: "A valid Expo push token is required." });
    return;
  }

  const record = await registerStudentPushDevice(String(ctx.student.id), token);
  res.json({ registered: true, updatedAt: record.updatedAt });
});

router.get("/student/leaderboard", async (req, res) => {
  const ctx = await getAuthenticatedStudent(req.get("authorization"), res);
  if (!ctx) return;

  const permissions = await getStudentPermissions();
  if (!permissions.allowViewResults) {
    res.status(403).json({ error: "ACCESS_DISABLED", message: ACCESS_DISABLED_MESSAGE });
    return;
  }

  const [examsAll, publishingMap, classmates] = await Promise.all([
    getAdapter().exams.list(),
    getExamPublishingMap(),
    getAdapter().students.listByClassLite(String(ctx.student.class ?? ""), false),
  ]);

  const publishedExams = examsAll.filter(
    (e: any) => examAppliesToClass(e, ctx.student.class) && publishingMap[String(e.id)]?.published === true,
  );
  const publishedIds = new Set(publishedExams.map((e: any) => String(e.id)));
  const examResultBatches = await Promise.all(
    publishedExams.map((e: any) => getAdapter().examResults.listByExam(String(e.id))),
  );
  const resultsAll = examResultBatches.flat();

  const rankings = classmates
    .map((st: any) => {
      const stResults = resultsAll.filter(
        (r: any) => String(r.studentId) === String(st.id) && publishedIds.has(String(r.examId)),
      );
      if (stResults.length === 0) return null;
      let totalObt = 0;
      let totalFull = 0;
      for (const r of stResults) {
        const exam = publishedExams.find((e: any) => String(e.id) === String(r.examId));
        if (!exam) continue;
        const built = buildStudentExamResultPayload(st, exam, r);
        totalObt += built.totalObtainedMarks;
        totalFull += built.totalFullMarks;
      }
      const percentage = totalFull > 0 ? Number(((totalObt / totalFull) * 100).toFixed(1)) : 0;
      return {
        studentId: String(st.id),
        isMe: String(st.id) === String(ctx.student.id),
        name: String(st.name ?? ""),
        rollNumber: String(st.rollNumber ?? ""),
        examsCount: stResults.length,
        percentage,
        grade: computeGrade(percentage),
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.percentage - a.percentage)
    .map((item: any, idx: number) => ({ rank: idx + 1, ...item }));

  res.json({
    className: ctx.student.class,
    publishedExamsCount: publishedExams.length,
    leaderboard: rankings,
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. ADMIN STUDENT PORTAL CONTROLS (PERMISSIONS, ACCOUNTS, PUBLISHING, ADMIT CARDS)
// ═════════════════════════════════════════════════════════════════════════════

router.get("/admin/student-portal/overview", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const [
    permissions,
    credentials,
    publishingMap,
    admitSettings,
    exceptions,
    auditLog,
    materials,
    homework,
    notices,
    routine,
    holidays,
    exams,
    feeTypes,
    classes,
    teachers,
  ] = await Promise.all([
    getStudentPermissions(),
    getStudentCredentials(),
    getExamPublishingMap(),
    getAdmitCardSettings(),
    getAdmitCardExceptions(),
    getPortalAuditLog(),
    getStudyMaterials(),
    getHomeworkAssignments(),
    getSchoolNotices(),
    getClassRoutines(),
    getSchoolHolidays(),
    getAdapter().exams.list(),
    getAdapter().feeTypes.list(),
    getAdapter().classes.list(),
    getAdapter().teachers.listLite(),
  ]);

  res.json({
    permissions,
    credentials: credentials.map(safeCredential),
    examPublishing: publishingMap,
    admitCardSettings: admitSettings,
    admitCardExceptions: exceptions,
    auditLog: auditLog.slice(0, 60),
    materials,
    homework,
    notices,
    routine,
    holidays,
    exams,
    feeTypes,
    classes,
    teachers: teachers.map((t: any) => ({
      id: String(t.id),
      name: String(t.name ?? ""),
      subject: String(t.subject ?? ""),
      username: String(t.username ?? ""),
      uploadStudyMaterial: t.permissions?.uploadStudyMaterial === true,
      giveAssignment: t.permissions?.giveAssignment === true,
      manageClassRoutine: t.permissions?.manageClassRoutine === true,
    })),
    paymentConfig: null,
    manualPayments: [],
  });
});

// ─── Admin Payment Gateway (Razorpay) & Manual QR Management ──────────────────
router.get("/admin/student-portal/payment-settings", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  try {
    const settings = await getPaymentSettings();
    const versionTag = `${settings.updatedAt ?? "0"}:${settings.manualQrUpdatedAt ?? "0"}:${settings.hasManualQrImage ? 1 : 0}`;
    const etag = `W/"paycfg-${versionTag}"`;
    res.set("ETag", etag);
    res.set("Cache-Control", "private, no-cache");
    if (req.get("if-none-match") === etag) {
      res.status(304).end();
      return;
    }
    const qrImageDataUrl = await getManualQrImageDataUrl();
    res.json({ paymentConfig: buildAdminPaymentConfig(settings, qrImageDataUrl) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Could not load payment gateway settings." });
  }
});

router.put("/admin/student-portal/payment-settings", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  try {
    const actorName = await resolveAdminActorName(session.userId);
    const current = await getPaymentSettings();
    const body = req.body ?? {};

    let qrMimeType = current.manualQrMimeType ?? null;
    let qrUpdatedAt = current.manualQrUpdatedAt ?? null;
    let hasManualQrImage = current.hasManualQrImage;

    if (body.removeManualQrImage === true) {
      await deleteManualQrImage();
      qrMimeType = null;
      qrUpdatedAt = null;
      hasManualQrImage = false;
    } else if (typeof body.manualQrImageBase64 === "string" && body.manualQrImageBase64.trim()) {
      try {
        const savedQr = await saveManualQrImage(body.manualQrImageBase64);
        qrMimeType = savedQr.mimeType;
        qrUpdatedAt = savedQr.updatedAt;
        hasManualQrImage = true;
      } catch (err: any) {
        res.status(400).json({ error: err?.message || "Invalid QR code image." });
        return;
      }
    }

    let nextSecretEnc = current.razorpayKeySecretEnc;
    if (body.clearRazorpayKeySecret === true) {
      nextSecretEnc = "";
    } else if (typeof body.razorpayKeySecret === "string" && body.razorpayKeySecret.trim()) {
      nextSecretEnc = encryptPaymentSecret(body.razorpayKeySecret.trim());
    }

    const nextKeyId =
      typeof body.razorpayKeyId === "string" ? body.razorpayKeyId.trim().slice(0, 100) : current.razorpayKeyId;
    const nextMode: "test" | "live" =
      body.razorpayMode === "live" ? "live" : body.razorpayMode === "test" ? "test" : current.razorpayMode;

    const nextSettings = {
      ...current,
      razorpayEnabled:
        typeof body.razorpayEnabled === "boolean" ? body.razorpayEnabled : current.razorpayEnabled,
      razorpayMode: nextMode,
      razorpayKeyId: nextKeyId,
      razorpayKeySecretEnc: nextSecretEnc,
      manualEnabled:
        typeof body.manualEnabled === "boolean" ? body.manualEnabled : current.manualEnabled,
      manualUpiId:
        typeof body.manualUpiId === "string" ? body.manualUpiId.trim().slice(0, 120) : current.manualUpiId,
      manualPayeeName:
        typeof body.manualPayeeName === "string"
          ? body.manualPayeeName.trim().slice(0, 120) || current.manualPayeeName
          : current.manualPayeeName,
      manualInstructions:
        typeof body.manualInstructions === "string"
          ? body.manualInstructions.trim().slice(0, 600)
          : current.manualInstructions,
      manualQrMimeType: qrMimeType,
      manualQrUpdatedAt: qrUpdatedAt,
      hasManualQrImage,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };

    await savePaymentSettings(nextSettings);
    const qrImageDataUrl = await getManualQrImageDataUrl();

    try {
      await appendPortalAuditLog({
        action: "UPDATE_PAYMENT_GATEWAY_SETTINGS",
        actorId: session.userId,
        actorName,
        actorRole: "admin",
        target: "Student Fee Payment Settings",
        details: `razorpay=${nextSettings.razorpayEnabled ? nextSettings.razorpayMode : "off"}, manualQR=${nextSettings.manualEnabled ? "on" : "off"}, qrUploaded=${Boolean(qrImageDataUrl)}`,
      });
    } catch {
      // Best-effort audit log; never block saving verified settings.
    }

    res.json({ paymentConfig: buildAdminPaymentConfig(nextSettings, qrImageDataUrl) });
  } catch (err: any) {
    res.status(500).json({
      error: err?.message || "Could not save payment gateway settings on the server.",
    });
  }
});

router.get("/admin/student-portal/manual-payments", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  res.setHeader("Cache-Control", "no-store");
  const statusFilter = String(req.query?.status ?? "all").trim().toLowerCase();
  let list: ManualPaymentSubmission[];
  try {
    list = await pruneOrphanApprovedManualPaymentsUsingAdapter(getAdapter());
  } catch {
    list = await getManualPaymentSubmissions();
  }

  const normalized = list.map((m) => {
    const st = String(m.status ?? "pending").trim().toLowerCase();
    const status: "pending" | "approved" | "rejected" =
      st === "approved" ? "approved" : st === "rejected" ? "rejected" : "pending";
    return { ...m, status };
  });

  const filtered =
    statusFilter === "pending" || statusFilter === "approved" || statusFilter === "rejected"
      ? normalized.filter((m) => m.status === statusFilter)
      : normalized;
  res.json({ manualPayments: filtered });
});

router.delete("/admin/student-portal/manual-payments/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const id = String(req.params.id ?? "").trim();
  const removed = await deleteManualPaymentSubmission(id);
  if (!removed) {
    res.status(404).json({ error: "Manual payment submission not found." });
    return;
  }

  if (removed.feeRecordId) {
    await getAdapter().feeRecords.delete(removed.feeRecordId).catch(() => undefined);
  }
  await deleteAdminAlertsByPaymentIds([id]).catch(() => undefined);
  res.json({ success: true });
});

router.post("/admin/student-portal/manual-payments/:id/review", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const id = String(req.params.id ?? "").trim();
  const decision = String(req.body?.decision ?? "").toLowerCase();
  const remarks = String(req.body?.remarks ?? "").trim().slice(0, 300);

  if (decision !== "approved" && decision !== "rejected") {
    res.status(400).json({ error: "Decision must be either 'approved' or 'rejected'." });
    return;
  }

  const list = await getManualPaymentSubmissions();
  const idx = list.findIndex((m) => m.id === id);
  if (idx < 0) {
    res.status(404).json({ error: "Manual payment submission not found." });
    return;
  }

  const target = list[idx];
  const currentStatus = String(target.status ?? "pending").trim().toLowerCase();
  if (currentStatus !== "pending") {
    res.status(409).json({
      error: `This payment submission has already been ${currentStatus}.`,
      submission: target,
    });
    return;
  }

  const actorName = await resolveAdminActorName(session.userId);
  const nowISO = new Date().toISOString();

  if (decision === "approved") {
    const receiptNumber = generateReceiptNumber("MQR");
    const createdFeeRecord = await getAdapter().feeRecords.create({
      studentId: target.studentId,
      studentName: target.studentName,
      class: target.className,
      amount: target.amount,
      date: nowISO.split("T")[0],
      description: `${target.feeTypeName} (Manual UPI/QR UTR: ${target.transactionId})`,
      feeTypeId: target.feeTypeId,
      feeTypeName: target.feeTypeName,
      collectedBy: `${actorName} (Verified QR)`,
      receiptNumber,
      paymentMethod: "UPI / QR",
      feeCategory: target.feeCategory,
    });

    list[idx] = {
      ...target,
      status: "approved",
      reviewedAt: nowISO,
      reviewedBy: actorName,
      adminRemarks: remarks || "Payment verified and approved.",
      feeRecordId: String(createdFeeRecord?.id ?? ""),
      receiptNumber,
    };
    await saveManualPaymentSubmissions(list);
    await markAdminAlertsReadByPaymentId(id, session.userId).catch(() => undefined);

    await appendPortalAuditLog({
      action: "MANUAL_FEE_PAYMENT_APPROVED",
      actorId: session.userId,
      actorName,
      actorRole: "admin",
      target: `${target.studentName} (${target.className}) — ${target.feeTypeName}`,
      details: `Approved ₹${target.amount}, UTR ${target.transactionId}, Receipt ${receiptNumber}`,
    });

    res.json({ submission: list[idx], feeRecord: createdFeeRecord });
    return;
  }

  // Rejected — do NOT credit feeRecords
  list[idx] = {
    ...target,
    status: "rejected",
    reviewedAt: nowISO,
    reviewedBy: actorName,
    adminRemarks: remarks || "Transaction could not be verified. Please contact the school fee counter.",
  };
  await saveManualPaymentSubmissions(list);
  await markAdminAlertsReadByPaymentId(id, session.userId).catch(() => undefined);

  await appendPortalAuditLog({
    action: "MANUAL_FEE_PAYMENT_REJECTED",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: `${target.studentName} (${target.className}) — ${target.feeTypeName}`,
    details: `Rejected ₹${target.amount}, UTR ${target.transactionId}${remarks ? ` — ${remarks}` : ""}`,
  });

  await addSystemNotice({
    title: "Manual Fee Payment Rejected",
    body: `${target.studentName}: Your manual payment of ₹${target.amount.toLocaleString("en-IN")} (UTR: ${target.transactionId}) was rejected. Reason: ${list[idx].adminRemarks}`,
    category: "fee",
    targetClass: target.className || "ALL",
    createdBy: actorName,
  });

  res.json({ submission: list[idx] });
});

router.put("/admin/student-portal/permissions", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const actorName = await resolveAdminActorName(session.userId);
  const current = await getStudentPermissions();
  const body = req.body ?? {};
  const next = {
    allowViewResults: typeof body.allowViewResults === "boolean" ? body.allowViewResults : current.allowViewResults,
    allowDownloadMarksheet:
      typeof body.allowDownloadMarksheet === "boolean"
        ? body.allowDownloadMarksheet
        : current.allowDownloadMarksheet,
    allowViewAdmitCard:
      typeof body.allowViewAdmitCard === "boolean" ? body.allowViewAdmitCard : current.allowViewAdmitCard,
    allowDownloadAdmitCard:
      typeof body.allowDownloadAdmitCard === "boolean"
        ? body.allowDownloadAdmitCard
        : current.allowDownloadAdmitCard,
    allowViewAttendance:
      typeof body.allowViewAttendance === "boolean" ? body.allowViewAttendance : current.allowViewAttendance,
    allowViewFees: typeof body.allowViewFees === "boolean" ? body.allowViewFees : current.allowViewFees,
    allowHomeworkSubmission:
      typeof body.allowHomeworkSubmission === "boolean"
        ? body.allowHomeworkSubmission
        : current.allowHomeworkSubmission,
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };

  await saveStudentPermissions(next);
  await appendPortalAuditLog({
    action: "UPDATE_STUDENT_PERMISSIONS",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: "Student Access Permissions",
    details: JSON.stringify({
      results: next.allowViewResults,
      marksheetPdf: next.allowDownloadMarksheet,
      admitView: next.allowViewAdmitCard,
      admitPdf: next.allowDownloadAdmitCard,
      attendance: next.allowViewAttendance,
      fees: next.allowViewFees,
    }),
  });
  res.json({ permissions: next });
});

// ─── Admin Student Credentials Management ─────────────────────────────────────
router.post("/admin/student-portal/credentials", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const studentId = String(req.body?.studentId ?? "").trim();
  const studentLoginId = String(req.body?.studentLoginId ?? "").trim();
  const password = String(req.body?.password ?? "");
  const isActive = req.body?.isActive !== false;

  if (!studentId || !studentLoginId) {
    res.status(400).json({ error: "studentId and studentLoginId are required." });
    return;
  }

  const [student, credentials] = await Promise.all([
    getAdapter().students.getById(studentId),
    getStudentCredentials(),
  ]);

  if (!student) {
    res.status(404).json({ error: "Student not found." });
    return;
  }

  const conflict = credentials.find(
    (c) => c.studentId !== studentId && c.studentLoginId.toLowerCase() === studentLoginId.toLowerCase(),
  );
  if (conflict) {
    res.status(409).json({ error: `Student ID "${studentLoginId}" is already assigned to another student.` });
    return;
  }

  const existing = credentials.find((c) => c.studentId === studentId);
  if (!existing && password.length < 4) {
    res.status(400).json({ error: "Password must be at least 4 characters." });
    return;
  }

  const actorName = await resolveAdminActorName(session.userId);
  const now = new Date().toISOString();
  const pw = password
    ? hashStudentPassword(password)
    : { hash: existing!.passwordHash, salt: existing!.salt };

  const record = {
    studentId,
    studentLoginId,
    passwordHash: pw.hash,
    salt: pw.salt,
    isActive,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    updatedBy: actorName,
  };

  const next = existing
    ? credentials.map((c) => (c.studentId === studentId ? record : c))
    : [...credentials, record];
  await saveStudentCredentials(next);

  if (!isActive || (existing && password)) {
    await revokeStudentSessions(studentId);
  }

  await appendPortalAuditLog({
    action: existing ? "UPDATE_STUDENT_CREDENTIAL" : "CREATE_STUDENT_CREDENTIAL",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: `${student.name} (${studentLoginId})`,
    details: isActive ? "Account active" : "Account disabled",
  });

  res.json({ credential: safeCredential(record) });
});

router.post("/admin/student-portal/credentials/bulk-generate", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const targetClass = String(req.body?.className ?? "ALL").trim();
  const defaultPassword = String(req.body?.defaultPassword ?? "123456").trim();
  if (defaultPassword.length < 4) {
    res.status(400).json({ error: "Default password must be at least 4 characters." });
    return;
  }

  const [students, credentials] = await Promise.all([
    getAdapter().students.listLite(false),
    getStudentCredentials(),
  ]);

  const existingByStudent = new Set(credentials.map((c) => c.studentId));
  const usedLoginIds = new Set(credentials.map((c) => c.studentLoginId.toLowerCase()));
  const actorName = await resolveAdminActorName(session.userId);
  const now = new Date().toISOString();

  const targets = students.filter((s: any) => {
    if (s.status === "graduated") return false;
    if (existingByStudent.has(String(s.id))) return false;
    if (targetClass !== "ALL" && String(s.class).toLowerCase() !== targetClass.toLowerCase()) return false;
    return true;
  });

  const createdList: Array<{ studentId: string; name: string; className: string; studentLoginId: string }> = [];
  const next = [...credentials];

  for (const st of targets) {
    const cleanClass = String(st.class ?? "STU").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const cleanRoll = String(st.rollNumber ?? "0").replace(/[^a-zA-Z0-9]/g, "");
    let candidate = String(st.admissionNo ?? "").trim() || `STU-${cleanClass}-${cleanRoll}`;
    let suffix = 1;
    while (usedLoginIds.has(candidate.toLowerCase())) {
      candidate = `STU-${cleanClass}-${cleanRoll}-${suffix++}`;
    }
    usedLoginIds.add(candidate.toLowerCase());
    const { hash, salt } = hashStudentPassword(defaultPassword);
    next.push({
      studentId: String(st.id),
      studentLoginId: candidate,
      passwordHash: hash,
      salt,
      isActive: true,
      createdAt: now,
      updatedAt: now,
      updatedBy: actorName,
    });
    createdList.push({
      studentId: String(st.id),
      name: String(st.name ?? ""),
      className: String(st.class ?? ""),
      studentLoginId: candidate,
    });
  }

  await saveStudentCredentials(next);
  if (createdList.length > 0) {
    await appendPortalAuditLog({
      action: "BULK_GENERATE_STUDENT_CREDENTIALS",
      actorId: session.userId,
      actorName,
      actorRole: "admin",
      target: targetClass === "ALL" ? "All Classes" : targetClass,
      details: `Generated ${createdList.length} student login account(s)`,
    });
  }

  res.json({ createdCount: createdList.length, created: createdList });
});

router.delete("/admin/student-portal/credentials/:studentId", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const studentId = String(req.params.studentId ?? "");
  const credentials = await getStudentCredentials();
  const remaining = credentials.filter((c) => c.studentId !== studentId);
  await saveStudentCredentials(remaining);
  await revokeStudentSessions(studentId);
  res.json({ deleted: true });
});

// ─── Admin Per-Exam Result Publishing ─────────────────────────────────────────
router.put("/admin/student-portal/exam-publishing/:examId", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const examId = String(req.params.examId ?? "");
  const published = Boolean(req.body?.published);
  const allowDownload = req.body?.allowDownload !== false;
  const actorName = await resolveAdminActorName(session.userId);

  const [map, exams] = await Promise.all([getExamPublishingMap(), getAdapter().exams.list()]);
  const exam = exams.find((e: any) => String(e.id) === examId);
  if (!exam) {
    res.status(404).json({ error: "Examination not found." });
    return;
  }

  const wasPublished = map[examId]?.published === true;
  map[examId] = {
    examId,
    published,
    allowDownload,
    publishedAt: published ? map[examId]?.publishedAt || new Date().toISOString() : null,
    updatedBy: actorName,
  };
  await saveExamPublishingMap(map);

  if (published && !wasPublished) {
    await addSystemNotice({
      title: `Results Published: ${exam.name}`,
      body: `Examination results for ${exam.name} are now available in the My Results section.`,
      category: "result",
      targetClass: exam.class || "ALL",
      createdBy: actorName,
    });
  }

  await appendPortalAuditLog({
    action: published ? "PUBLISH_EXAM_RESULT" : "HIDE_EXAM_RESULT",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: String(exam.name),
    details: `published=${published}, allowDownload=${allowDownload}`,
  });

  res.json({ config: map[examId] });
});

// ─── Admin Admit Card Settings & Individual Exceptions ────────────────────────
router.put("/admin/student-portal/admit-cards", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const examId = String(req.body?.examId ?? "").trim();
  const className = String(req.body?.className ?? "ALL").trim() || "ALL";
  if (!examId) {
    res.status(400).json({ error: "examId is required." });
    return;
  }

  const [settings, exams] = await Promise.all([getAdmitCardSettings(), getAdapter().exams.list()]);
  const exam = exams.find((e: any) => String(e.id) === examId);
  if (!exam) {
    res.status(404).json({ error: "Examination not found." });
    return;
  }

  const actorName = await resolveAdminActorName(session.userId);
  const targetClassKey = normalizeClassKey(className);
  const prev = settings.find(
    (s) => String(s.examId) === examId && normalizeClassKey(s.className) === targetClassKey,
  );

  const scopeRaw = String(req.body?.requiredFeeScope ?? prev?.requiredFeeScope ?? "annual");
  const requiredFeeScope: RequiredFeeScope =
    scopeRaw === "all_applicable" ||
    scopeRaw === "selected_fee_types" ||
    scopeRaw === "annual_and_selected"
      ? scopeRaw
      : "annual";

  const requireFeeClearance =
    typeof req.body?.requireFeeClearance === "boolean"
      ? req.body.requireFeeClearance
      : (prev?.requireFeeClearance ?? true);

  const requiredFeeTypeIds = Array.isArray(req.body?.requiredFeeTypeIds)
    ? Array.from(new Set(req.body.requiredFeeTypeIds.map(String).filter(Boolean)))
    : (prev?.requiredFeeTypeIds ?? []);

  if (
    requireFeeClearance &&
    (requiredFeeScope === "selected_fee_types" || requiredFeeScope === "annual_and_selected") &&
    requiredFeeTypeIds.length === 0
  ) {
    res.status(400).json({
      error: "Please select at least one required fee type for this examination.",
    });
    return;
  }

  const nextPublished =
    typeof req.body?.published === "boolean" ? req.body.published : (prev?.published ?? false);
  const nextGenerated = nextPublished
    ? true
    : typeof req.body?.generated === "boolean"
      ? req.body.generated
      : (prev?.generated ?? true);

  const nextSetting: AdmitCardSetting = {
    examId,
    className: targetClassKey === "all" ? "ALL" : className,
    generated: nextGenerated,
    published: nextPublished,
    allowStudentDownload:
      typeof req.body?.allowStudentDownload === "boolean"
        ? req.body.allowStudentDownload
        : (prev?.allowStudentDownload ?? true),
    requireFeeClearance,
    requiredFeeScope,
    requiredFeeTypeIds,
    previousDuesRequired: Math.max(
      0,
      Number(req.body?.previousDuesRequired ?? prev?.previousDuesRequired ?? 0) || 0,
    ),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };

  const filtered = settings.filter(
    (s) => !(String(s.examId) === examId && normalizeClassKey(s.className) === targetClassKey),
  );
  filtered.unshift(nextSetting);
  await saveAdmitCardSettings(filtered);

  if (nextSetting.published && !prev?.published) {
    await addSystemNotice({
      title: `Admit Card Published: ${exam.name}`,
      body: `Admit cards for ${exam.name}${className !== "ALL" ? ` (${className})` : ""} are now published. Open Admit Card to check eligibility and download.`,
      category: "admit_card",
      targetClass: className,
      createdBy: actorName,
    });
  }

  await appendPortalAuditLog({
    action: "UPDATE_ADMIT_CARD_SETTINGS",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: `${exam.name} (${className})`,
    details: `generated=${nextSetting.generated}, published=${nextSetting.published}, feeClearance=${nextSetting.requireFeeClearance}, scope=${nextSetting.requiredFeeScope}`,
  });

  res.json({ setting: nextSetting });
});

router.post("/admin/student-portal/admit-cards/exceptions", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const studentId = String(req.body?.studentId ?? "").trim();
  const examId = String(req.body?.examId ?? "").trim();
  const reason = String(req.body?.reason ?? "").trim();

  if (!studentId || !examId || !reason) {
    res.status(400).json({ error: "studentId, examId, and reason are required." });
    return;
  }

  const [student, exams, exceptions] = await Promise.all([
    getAdapter().students.getById(studentId),
    getAdapter().exams.list(),
    getAdmitCardExceptions(),
  ]);

  const exam = exams.find((e: any) => String(e.id) === examId);
  if (!student || !exam) {
    res.status(404).json({ error: "Student or Examination not found." });
    return;
  }

  const actorName = await resolveAdminActorName(session.userId);
  const created = {
    id: createEntityId("admit_exc"),
    studentId,
    studentName: String(student.name ?? ""),
    className: String(student.class ?? ""),
    rollNumber: String(student.rollNumber ?? ""),
    examId,
    examName: String(exam.name ?? ""),
    reason,
    grantedByAdminId: session.userId,
    grantedByAdminName: actorName,
    grantedAt: new Date().toISOString(),
    active: true,
  };

  // Replace any prior exception for same student+exam
  const remaining = exceptions.filter(
    (e) => !(String(e.studentId) === studentId && String(e.examId) === examId),
  );
  remaining.unshift(created);
  await saveAdmitCardExceptions(remaining);

  await appendPortalAuditLog({
    action: "GRANT_ADMIT_CARD_FEE_EXCEPTION",
    actorId: session.userId,
    actorName,
    actorRole: "admin",
    target: `${student.name} (${student.class}) — ${exam.name}`,
    details: `Reason: ${reason}`,
  });

  res.json({ exception: created });
});

router.delete("/admin/student-portal/admit-cards/exceptions/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const id = String(req.params.id ?? "");
  const exceptions = await getAdmitCardExceptions();
  const target = exceptions.find((e) => e.id === id);
  const remaining = exceptions.filter((e) => e.id !== id);
  await saveAdmitCardExceptions(remaining);

  if (target) {
    const actorName = await resolveAdminActorName(session.userId);
    await appendPortalAuditLog({
      action: "REVOKE_ADMIT_CARD_FEE_EXCEPTION",
      actorId: session.userId,
      actorName,
      actorRole: "admin",
      target: `${target.studentName} — ${target.examName}`,
      details: "Exception revoked",
    });
  }
  res.json({ deleted: true });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. STAFF (ADMIN & TEACHER) CONTENT MANAGEMENT: MATERIALS, HOMEWORK, NOTICES, ROUTINE, HOLIDAYS
// ═════════════════════════════════════════════════════════════════════════════

router.get("/staff/student-portal/materials", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherStudyMaterialAccess(session);
  const [list, classes, subjects] = await Promise.all([
    access.allowed ? getStudyMaterials() : Promise.resolve([]),
    getAdapter().classes.list().catch(() => []),
    getAdapter().subjects.list().catch(() => []),
  ]);

  res.json({
    canUpload: access.allowed,
    role: session.role,
    teacherSubject: access.teacher?.subject ? String(access.teacher.subject) : "",
    materials: list,
    classes,
    subjects,
  });
});

router.post("/staff/student-portal/materials", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherStudyMaterialAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can upload study materials.",
    });
    return;
  }

  const title = String(req.body?.title ?? "").trim().slice(0, 160);
  const subject = String(req.body?.subject ?? "").trim().slice(0, 100);
  const className = String(req.body?.className ?? "ALL").trim().slice(0, 60) || "ALL";
  const description = String(req.body?.description ?? "").trim().slice(0, 1500);
  const fileUrl = String(req.body?.fileUrl ?? "").trim().slice(0, 1000);
  const rawFileName = String(req.body?.fileName ?? title).trim();
  const pdfBase64 = typeof req.body?.pdfBase64 === "string" ? req.body.pdfBase64.trim() : "";

  if (!title || !subject) {
    res.status(400).json({ error: "Title and subject are required." });
    return;
  }

  if (fileUrl && !isSafeHttpUrl(fileUrl)) {
    res.status(400).json({ error: "Resource URL must start with http:// or https://." });
    return;
  }

  if (session.role === "teacher" && !pdfBase64 && !fileUrl) {
    res.status(400).json({ error: "Please attach a PDF document (or provide a valid resource link)." });
    return;
  }

  let decodedPdf: { cleanBase64: string; buffer: Buffer; sizeBytes: number } | null = null;
  let finalFileName = rawFileName || title;
  if (pdfBase64) {
    try {
      decodedPdf = validateAndDecodePdfBase64(pdfBase64);
      finalFileName = sanitizePdfFileName(rawFileName, `${title}.pdf`);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Invalid PDF document." });
      return;
    }
  }

  const materialId = createEntityId("mat");
  if (decodedPdf) {
    await saveStudyMaterialPdf(materialId, {
      cleanBase64: decodedPdf.cleanBase64,
      fileName: finalFileName,
      sizeBytes: decodedPdf.sizeBytes,
    });
  }

  const actorName = await resolveStaffActorName(session);
  const list = await getStudyMaterials();
  const item = {
    id: materialId,
    title,
    subject,
    className,
    description,
    fileUrl,
    fileName: finalFileName,
    mimeType: decodedPdf ? "application/pdf" : undefined,
    fileSize: decodedPdf ? decodedPdf.sizeBytes : undefined,
    hasPdf: Boolean(decodedPdf),
    uploadedBy: actorName,
    uploadedById: session.userId,
    uploadedByRole: session.role as "admin" | "teacher",
    uploadedAt: new Date().toISOString(),
  };
  list.unshift(item);
  await saveStudyMaterials(list);

  await appendPortalAuditLog({
    action: "STUDY_MATERIAL_UPLOADED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${title} (${subject} • ${className})`,
    details: decodedPdf
      ? `PDF uploaded (${finalFileName}, ${Math.max(1, Math.round(decodedPdf.sizeBytes / 1024))} KB)`
      : fileUrl
        ? "External resource link added"
        : "Study note added",
  });

  await addSystemNotice({
    title: `New Study Material: ${title}`,
    body: `${subject} study material${decodedPdf ? " (PDF)" : ""} uploaded by ${actorName}.`,
    category: "material",
    targetClass: className,
    createdBy: actorName,
  });

  res.status(201).json({ material: item });
});

router.get("/staff/student-portal/materials/:id/pdf", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherStudyMaterialAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required to access study material PDFs.",
    });
    return;
  }

  const materialId = String(req.params.id ?? "").trim();
  if (!isSafeMaterialId(materialId)) {
    res.status(400).json({ error: "Invalid study material ID." });
    return;
  }

  const list = await getStudyMaterials();
  const item = list.find((m) => m.id === materialId);
  if (!item || !item.hasPdf) {
    res.status(404).json({ error: "Attached PDF not found for this study material." });
    return;
  }

  const pdf = await getStudyMaterialPdf(materialId);
  if (!pdf) {
    res.status(404).json({ error: "PDF file could not be loaded." });
    return;
  }

  sendPdfResponse(req, res, pdf);
});

router.delete("/staff/student-portal/materials/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherStudyMaterialAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required to manage study materials.",
    });
    return;
  }

  const materialId = String(req.params.id ?? "").trim();
  const list = await getStudyMaterials();
  const target = list.find((m) => m.id === materialId);
  if (!target) {
    res.status(404).json({ error: "Study material not found." });
    return;
  }

  if (session.role === "teacher" && target.uploadedById !== session.userId) {
    res.status(403).json({
      error: "FORBIDDEN",
      message: "Teachers can only delete study materials that they uploaded.",
    });
    return;
  }

  await saveStudyMaterials(list.filter((m) => m.id !== materialId));
  if (target.hasPdf) {
    await deleteStudyMaterialPdf(materialId);
  }

  const actorName = await resolveStaffActorName(session);
  await appendPortalAuditLog({
    action: "STUDY_MATERIAL_DELETED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${target.title} (${target.subject})`,
    details: "Study material removed",
  });

  res.json({ deleted: true });
});

router.get("/staff/student-portal/homework", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherAssignmentAccess(session);
  const [list, submissions, classes, subjects] = await Promise.all([
    access.allowed ? getHomeworkAssignments() : Promise.resolve([]),
    access.allowed ? getHomeworkSubmissions() : Promise.resolve([]),
    getAdapter().classes.list().catch(() => []),
    getAdapter().subjects.list().catch(() => []),
  ]);

  const countMap = new Map<string, number>();
  for (const sub of submissions) {
    countMap.set(sub.homeworkId, (countMap.get(sub.homeworkId) ?? 0) + 1);
  }

  res.json({
    canAssign: access.allowed,
    role: session.role,
    teacherSubject: access.teacher?.subject ? String(access.teacher.subject) : "",
    homework: list.map((item) => ({
      ...item,
      submissionCount: countMap.get(item.id) ?? 0,
    })),
    classes,
    subjects,
  });
});

router.post("/staff/student-portal/homework", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherAssignmentAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can give assignments or tasks.",
    });
    return;
  }

  const title = String(req.body?.title ?? "").trim().slice(0, 180);
  const subject = String(req.body?.subject ?? "").trim().slice(0, 100);
  const className = String(req.body?.className ?? "ALL").trim().slice(0, 60) || "ALL";
  const instructions = String(req.body?.instructions ?? "").trim().slice(0, 4000);
  const dueDate = String(req.body?.dueDate ?? "").trim().slice(0, 20);
  const attachmentUrl = String(req.body?.attachmentUrl ?? "").trim().slice(0, 1000);
  const allowSubmission = req.body?.allowSubmission !== false;
  const rawTaskType = String(req.body?.taskType ?? "assignment").trim().toLowerCase();
  const taskType: "assignment" | "task" | "homework" =
    rawTaskType === "task" || rawTaskType === "homework" ? rawTaskType : "assignment";

  if (!title || !subject || !dueDate) {
    res.status(400).json({ error: "Title, subject, and due date are required." });
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    res.status(400).json({ error: "Due date must be in YYYY-MM-DD format." });
    return;
  }
  if (attachmentUrl && !isSafeHttpUrl(attachmentUrl)) {
    res.status(400).json({ error: "Attachment link must be a valid http:// or https:// URL." });
    return;
  }

  const actorName = await resolveStaffActorName(session);
  const list = await getHomeworkAssignments();
  const item = {
    id: createEntityId("hw"),
    title,
    subject,
    className,
    instructions,
    dueDate,
    attachmentUrl: attachmentUrl || undefined,
    allowSubmission,
    taskType,
    createdBy: actorName,
    createdById: session.userId,
    createdByRole: session.role as "admin" | "teacher",
    createdAt: new Date().toISOString(),
  };
  list.unshift(item);
  await saveHomeworkAssignments(list);

  await appendPortalAuditLog({
    action: "ASSIGNMENT_CREATED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${title} (${subject} • ${className})`,
    details: `${taskType} due ${dueDate}`,
  });

  const label = taskType === "task" ? "Task" : taskType === "homework" ? "Homework" : "Assignment";
  await addSystemNotice({
    title: `New ${label}: ${title}`,
    body: `${subject} ${label.toLowerCase()} due on ${dueDate}. ${instructions.slice(0, 120)}`,
    category: "homework",
    targetClass: className,
    createdBy: actorName,
  });

  res.status(201).json({ homework: item });
});

router.delete("/staff/student-portal/homework/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherAssignmentAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can manage assignments.",
    });
    return;
  }

  const homeworkId = String(req.params.id ?? "").trim();
  const list = await getHomeworkAssignments();
  const target = list.find((h) => h.id === homeworkId);
  if (!target) {
    res.status(404).json({ error: "Assignment not found." });
    return;
  }

  if (
    session.role === "teacher" &&
    (!target.createdById || String(target.createdById) !== String(session.userId))
  ) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Teachers can only delete assignments or tasks that they created.",
    });
    return;
  }

  await saveHomeworkAssignments(list.filter((h) => h.id !== homeworkId));

  const actorName = await resolveStaffActorName(session);
  await appendPortalAuditLog({
    action: "ASSIGNMENT_DELETED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${target.title} (${target.subject})`,
    details: "Assignment removed",
  });

  res.json({ deleted: true });
});

router.get("/staff/student-portal/homework/:id/submissions", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherAssignmentAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can view assignment submissions.",
    });
    return;
  }

  const all = await getHomeworkSubmissions();
  res.json({ submissions: all.filter((s) => s.homeworkId === String(req.params.id)) });
});

const VALID_NOTICE_CATEGORIES = new Set([
  "exam",
  "result",
  "admit_card",
  "fee",
  "homework",
  "material",
  "holiday",
  "general",
]);

router.get("/staff/student-portal/notifications/overview", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const adapter = getAdapter();
  const [classes, studentsLite, notices, pushDevices] = await Promise.all([
    adapter.classes.list(),
    adapter.students.listLite(false),
    getSchoolNotices(),
    getStudentPushDevices(),
  ]);

  const tokenCountByStudent = new Map<string, number>();
  for (const d of pushDevices) {
    tokenCountByStudent.set(d.studentId, (tokenCountByStudent.get(d.studentId) ?? 0) + 1);
  }

  const activeStudents = studentsLite
    .filter((s: any) => String(s.status ?? "active").toLowerCase() !== "inactive")
    .map((s: any) => ({
      id: String(s.id),
      name: String(s.name ?? ""),
      class: String(s.class ?? ""),
      section: String(s.section ?? ""),
      rollNumber: String(s.rollNumber ?? ""),
      hasPushToken: (tokenCountByStudent.get(String(s.id)) ?? 0) > 0,
    }))
    .sort((a: any, b: any) => {
      const clsCmp = a.class.localeCompare(b.class, undefined, { numeric: true });
      if (clsCmp !== 0) return clsCmp;
      return a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }) || a.name.localeCompare(b.name);
    });

  res.json({
    classes,
    students: activeStudents,
    notices: notices.slice(0, 50),
    registeredDeviceCount: pushDevices.length,
    registeredStudentCount: tokenCountByStudent.size,
  });
});

router.post("/staff/student-portal/notices", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const title = String(req.body?.title ?? "").trim().slice(0, 120);
  const body = String(req.body?.body ?? "").trim().slice(0, 1000);
  const rawCategory = String(req.body?.category ?? "general").trim().toLowerCase();
  const category = (VALID_NOTICE_CATEGORIES.has(rawCategory) ? rawCategory : "general") as any;
  const rawTargetStudentId = String(req.body?.targetStudentId ?? "").trim();

  if (!title || !body) {
    res.status(400).json({ error: "Title and message are required." });
    return;
  }

  let targetClass = String(req.body?.targetClass ?? "ALL").trim() || "ALL";
  let targetStudentId: string | null = null;
  let targetStudentName: string | null = null;

  const studentsLite = await getAdapter().students.listLite(false);
  const activeStudents = studentsLite.filter(
    (s: any) => String(s.status ?? "active").toLowerCase() !== "inactive",
  );

  let targetStudents: any[] = [];
  if (rawTargetStudentId) {
    const matched = activeStudents.find((s: any) => String(s.id) === rawTargetStudentId);
    if (!matched) {
      res.status(404).json({ error: "Selected student not found." });
      return;
    }
    targetStudentId = String(matched.id);
    targetStudentName = String(matched.name ?? "").trim() || "Student";
    targetClass = String(matched.class ?? targetClass).trim() || "ALL";
    targetStudents = [matched];
  } else if (targetClass.toUpperCase() === "ALL") {
    targetClass = "ALL";
    targetStudents = activeStudents;
  } else {
    const normTarget = normalizeClassKey(targetClass);
    targetStudents = activeStudents.filter(
      (s: any) =>
        String(s.class ?? "").trim().toLowerCase() === targetClass.toLowerCase() ||
        (normTarget && normalizeClassKey(s.class) === normTarget),
    );
  }

  const actorName = await resolveStaffActorName(session);
  const notice = await addSystemNotice({
    title,
    body,
    category,
    targetClass,
    targetStudentId,
    targetStudentName,
    createdBy: actorName,
  });

  // Best-effort Expo Push Notification delivery to matching registered student devices
  const targetStudentIdSet = new Set(targetStudents.map((s: any) => String(s.id)));
  const allStudentDevices = await getStudentPushDevices();
  const matchingDevices = allStudentDevices.filter((d) => targetStudentIdSet.has(d.studentId));
  const pushResult = await sendStudentExpoPushNotifications(matchingDevices, {
    noticeId: notice.id,
    title: notice.title,
    body: notice.body,
    category: notice.category,
  });

  res.status(201).json({
    notice,
    recipientCount: targetStudents.length,
    pushAccepted: pushResult.accepted,
    pushFailed: pushResult.failed,
  });
});

router.put("/staff/student-portal/notices/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const id = String(req.params.id ?? "").trim();
  const title = String(req.body?.title ?? "").trim().slice(0, 120);
  const body = String(req.body?.body ?? "").trim().slice(0, 1000);
  const rawCategory = req.body?.category !== undefined ? String(req.body.category).trim().toLowerCase() : null;

  if (!title || !body) {
    res.status(400).json({ error: "Title and message are required." });
    return;
  }

  const list = await getSchoolNotices();
  const idx = list.findIndex((n) => n.id === id);
  if (idx === -1) {
    res.status(404).json({ error: "Student notification not found." });
    return;
  }

  const updated = {
    ...list[idx],
    title,
    body,
    category: (rawCategory && VALID_NOTICE_CATEGORIES.has(rawCategory) ? rawCategory : list[idx].category) as any,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  await saveSchoolNotices(list);

  res.json({ notice: updated });
});

router.delete("/staff/student-portal/notices/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;
  const list = await getSchoolNotices();
  await saveSchoolNotices(list.filter((n) => n.id !== String(req.params.id)));
  res.json({ deleted: true });
});

const VALID_ROUTINE_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function normalizeRoutineDay(raw: unknown): string {
  const cleaned = String(raw ?? "").trim().toLowerCase();
  const match = VALID_ROUTINE_DAYS.find((d) => d.toLowerCase() === cleaned || d.toLowerCase().startsWith(cleaned.slice(0, 3)));
  return match ?? "Monday";
}

router.get("/staff/student-portal/routine", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherClassRoutineAccess(session);
  const adapter = getAdapter();
  const [routine, classes, subjects, teachersLite] = await Promise.all([
    access.allowed ? getClassRoutines() : Promise.resolve([]),
    adapter.classes.list(),
    adapter.subjects.list(),
    adapter.teachers.listLite(),
  ]);

  res.json({
    canManage: access.allowed,
    routine,
    classes,
    subjects,
    teachers: teachersLite.map((t: any) =>
      session.role === "admin"
        ? {
            id: String(t.id),
            name: String(t.name ?? ""),
            subject: String(t.subject ?? ""),
            username: String(t.username ?? ""),
            manageClassRoutine: t.permissions?.manageClassRoutine === true,
          }
        : {
            id: String(t.id),
            name: String(t.name ?? ""),
            subject: String(t.subject ?? ""),
          },
    ),
    teacherName: access.teacher?.name ? String(access.teacher.name) : "",
    teacherSubject: access.teacher?.subject ? String(access.teacher.subject) : "",
  });
});

router.post("/staff/student-portal/routine", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherClassRoutineAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can add or manage class routine.",
    });
    return;
  }

  const className = String(req.body?.className ?? "").trim().slice(0, 60);
  const dayOfWeek = normalizeRoutineDay(req.body?.dayOfWeek);
  const period = Math.min(12, Math.max(1, Math.round(Number(req.body?.period ?? 1) || 1)));
  const startTime = String(req.body?.startTime ?? "").trim().slice(0, 24);
  const endTime = String(req.body?.endTime ?? "").trim().slice(0, 24);
  const subject = String(req.body?.subject ?? "").trim().slice(0, 80);
  const teacherName = String(req.body?.teacherName ?? "").trim().slice(0, 80);
  const roomNo = String(req.body?.roomNo ?? "").trim().slice(0, 32);

  if (!className || !subject || !startTime) {
    res.status(400).json({ error: "Class, subject, and start time are required." });
    return;
  }

  const actorName = await resolveStaffActorName(session);
  const list = await getClassRoutines();
  const entry = {
    id: createEntityId("rout"),
    className,
    dayOfWeek,
    period,
    startTime,
    endTime,
    subject,
    teacherName: teacherName || (session.role === "teacher" ? actorName : ""),
    roomNo: roomNo || undefined,
    createdBy: actorName,
    createdById: session.userId,
    createdByRole: session.role as "admin" | "teacher",
    createdAt: new Date().toISOString(),
  };
  list.push(entry);
  await saveClassRoutines(list);

  await appendPortalAuditLog({
    action: "CLASS_ROUTINE_CREATED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${className} • ${dayOfWeek} P${period} (${subject})`,
    details: `${startTime}${endTime ? ` - ${endTime}` : ""}`,
  });

  res.status(201).json({ entry });
});

router.delete("/staff/student-portal/routine/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin", "teacher"], res);
  if (!session) return;

  const access = await resolveTeacherClassRoutineAccess(session);
  if (!access.allowed) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Admin permission is required before you can manage class routine.",
    });
    return;
  }

  const routineId = String(req.params.id ?? "").trim();
  const list = await getClassRoutines();
  const target = list.find((r) => r.id === routineId);
  if (!target) {
    res.status(404).json({ error: "Class routine entry not found." });
    return;
  }

  if (
    session.role === "teacher" &&
    (!target.createdById || String(target.createdById) !== String(session.userId))
  ) {
    res.status(403).json({
      error: "PERMISSION_DENIED",
      message: "Teachers can only delete class routine periods that they created.",
    });
    return;
  }

  await saveClassRoutines(list.filter((r) => r.id !== routineId));

  const actorName = await resolveStaffActorName(session);
  await appendPortalAuditLog({
    action: "CLASS_ROUTINE_DELETED",
    actorId: session.userId,
    actorName,
    actorRole: session.role,
    target: `${target.className} • ${target.dayOfWeek} P${target.period} (${target.subject})`,
    details: "Routine period removed",
  });

  res.json({ deleted: true });
});

router.post("/staff/student-portal/holidays", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;

  const title = String(req.body?.title ?? "").trim();
  const date = String(req.body?.date ?? "").trim();
  const endDate = String(req.body?.endDate ?? "").trim();
  const description = String(req.body?.description ?? "").trim();

  if (!title || !date) {
    res.status(400).json({ error: "Holiday title and date are required." });
    return;
  }

  const actorName = await resolveAdminActorName(session.userId);
  const list = await getSchoolHolidays();
  const holiday = {
    id: createEntityId("hol"),
    title,
    date,
    endDate: endDate || undefined,
    description: description || undefined,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
  };
  list.unshift(holiday);
  await saveSchoolHolidays(list);

  await addSystemNotice({
    title: `School Holiday: ${title}`,
    body: `School will remain closed on ${date}${endDate ? ` to ${endDate}` : ""}. ${description}`,
    category: "holiday",
    targetClass: "ALL",
    createdBy: actorName,
  });

  res.json({ holiday });
});

router.delete("/staff/student-portal/holidays/:id", async (req, res) => {
  const session = await requireSession(req.get("authorization"), ["admin"], res);
  if (!session) return;
  const list = await getSchoolHolidays();
  await saveSchoolHolidays(list.filter((h) => h.id !== String(req.params.id)));
  res.json({ deleted: true });
});

export default router;
