import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { getAdapter } from "./dbManager.js";

// ─── AppSettings Storage Keys (works identically on PostgreSQL & Firebase) ────
const KEYS = {
  CREDENTIALS: "student_portal_credentials",
  PERMISSIONS: "student_access_permissions",
  EXAM_PUBLISHING: "student_exam_result_publishing",
  ADMIT_CARD_SETTINGS: "student_admit_card_settings",
  ADMIT_CARD_EXCEPTIONS: "student_admit_card_exceptions",
  AUDIT_LOG: "student_portal_audit_log",
  STUDY_MATERIALS: "student_study_materials",
  HOMEWORK: "student_homework_assignments",
  HOMEWORK_SUBMISSIONS: "student_homework_submissions",
  CLASS_ROUTINES: "student_class_routines",
  NOTICES: "student_school_notices",
  NOTICE_READ_STATE: "student_notice_read_state",
  NOTICE_DELETED_STATE: "student_notice_deleted_state",
  STUDENT_PUSH_DEVICES: "student_push_devices",
  HOLIDAYS: "student_school_holidays",
  DOCUMENT_BRANDING: "document_branding",
  AVATARS: "student_portal_avatars",
} as const;

export const ACCESS_DISABLED_MESSAGE =
  "Access is currently unavailable. Please contact your school administration.";

export const ADMIT_CARD_FEE_PENDING_MESSAGE =
  "Your admit card is currently unavailable because some fees are pending.";

export const ADMIT_CARD_READY_MESSAGE =
  "Congratulations! Your fees are fully paid. Your admit card is ready to download.";

// ─── Domain Types ──────────────────────────────────────────────────────────────
export interface StudentCredentialRecord {
  studentId: string;
  studentLoginId: string;
  passwordHash: string;
  salt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface StudentAccessPermissions {
  allowViewResults: boolean;
  allowDownloadMarksheet: boolean;
  allowViewAdmitCard: boolean;
  allowDownloadAdmitCard: boolean;
  allowViewAttendance: boolean;
  allowViewFees: boolean;
  allowHomeworkSubmission: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_STUDENT_PERMISSIONS: StudentAccessPermissions = {
  allowViewResults: true,
  allowDownloadMarksheet: true,
  allowViewAdmitCard: true,
  allowDownloadAdmitCard: true,
  allowViewAttendance: true,
  allowViewFees: true,
  allowHomeworkSubmission: true,
};

export interface ExamResultPublishConfig {
  examId: string;
  published: boolean;
  allowDownload: boolean;
  publishedAt?: string | null;
  updatedBy?: string;
}

export type RequiredFeeScope = "annual" | "all_applicable" | "selected_fee_types" | "annual_and_selected";

export interface AdmitCardSetting {
  examId: string;
  className: string; // "ALL" or specific class name
  generated: boolean;
  published: boolean;
  allowStudentDownload: boolean;
  requireFeeClearance: boolean;
  requiredFeeScope: RequiredFeeScope;
  requiredFeeTypeIds: string[];
  previousDuesRequired: number;
  updatedAt: string;
  updatedBy: string;
}

export interface AdmitCardException {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  examId: string;
  examName: string;
  reason: string;
  grantedByAdminId: string;
  grantedByAdminName: string;
  grantedAt: string;
  active: boolean;
}

export interface StudentPortalAuditEntry {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  target: string;
  details: string;
  timestamp: string;
}

export interface StudyMaterialItem {
  id: string;
  title: string;
  subject: string;
  className: string; // "ALL" or class name
  description: string;
  fileUrl: string;
  fileName: string;
  mimeType?: string;
  fileSize?: number;
  hasPdf?: boolean;
  uploadedBy: string;
  uploadedById?: string;
  uploadedByRole?: "admin" | "teacher";
  uploadedAt: string;
}

export interface StudyMaterialPdfRecord {
  materialId: string;
  fileName: string;
  mimeType: "application/pdf";
  sizeBytes: number;
  base64: string;
  buffer: Buffer;
}

export interface HomeworkAssignment {
  id: string;
  title: string;
  subject: string;
  className: string;
  instructions: string;
  dueDate: string;
  attachmentUrl?: string;
  allowSubmission: boolean;
  taskType?: "assignment" | "task" | "homework";
  createdBy: string;
  createdById?: string;
  createdByRole?: "admin" | "teacher";
  createdAt: string;
}

export interface HomeworkSubmission {
  id: string;
  homeworkId: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  answerText: string;
  attachmentUrl?: string;
  submittedAt: string;
  status: "submitted" | "reviewed";
  remarks?: string;
}

export interface ClassRoutineEntry {
  id: string;
  className: string;
  dayOfWeek: string; // Monday..Saturday
  period: number;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
  roomNo?: string;
  createdBy?: string;
  createdById?: string;
  createdByRole?: "admin" | "teacher";
  createdAt?: string;
}

export interface SchoolNotice {
  id: string;
  title: string;
  body: string;
  category: "exam" | "result" | "admit_card" | "fee" | "homework" | "material" | "holiday" | "general";
  targetClass: string; // "ALL" or class name
  targetStudentId?: string | null;
  targetStudentName?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SchoolHoliday {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  description?: string;
  createdBy: string;
  createdAt: string;
}

export interface FeeClearanceSummary {
  annualFee: number;
  discountAmount: number;
  netAnnualPayable: number;
  additionalFeesApplicable: number;
  previousDues: number;
  totalApplicableFees: number;
  annualPaid: number;
  additionalPaid: number;
  totalPaid: number;
  pendingAmount: number;
  feeStatus: "fully_paid" | "partially_paid" | "pending";
  isCleared: boolean;
  requiredFeeScope: RequiredFeeScope;
  requiredItems: Array<{
    label: string;
    required: number;
    paid: number;
    pending: number;
    cleared: boolean;
  }>;
  confirmedPayments: Array<{
    id: string;
    date: string;
    amount: number;
    feeTypeName: string;
    feeCategory: string;
    receiptNumber: string;
    paymentMethod: string;
    description: string;
  }>;
}

// ─── Password Hashing (scrypt + random salt + timingSafeEqual) ────────────────
export function hashStudentPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}

export function verifyStudentPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  try {
    const derived = scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, "hex");
    if (derived.length !== stored.length) return false;
    return timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString("hex")}`;
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await getAdapter().appSettings.get(key);
  if (!row || row.value === undefined || row.value === null) return fallback;
  return row.value as T;
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  await getAdapter().appSettings.set(key, value);
}

// ─── Credentials Store ────────────────────────────────────────────────────────
export async function getStudentCredentials(): Promise<StudentCredentialRecord[]> {
  const list = await readSetting<unknown>(KEYS.CREDENTIALS, []);
  return Array.isArray(list) ? (list as StudentCredentialRecord[]) : [];
}

export async function saveStudentCredentials(list: StudentCredentialRecord[]): Promise<void> {
  await writeSetting(KEYS.CREDENTIALS, list);
}

export function safeCredential(rec: StudentCredentialRecord) {
  return {
    studentId: rec.studentId,
    studentLoginId: rec.studentLoginId,
    isActive: rec.isActive,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    updatedBy: rec.updatedBy,
  };
}


// ─── Student Avatar Store (strict allowlist) ──────────────────────────────────
export const VALID_STUDENT_AVATAR_IDS = [
  "boy_scholar",
  "girl_scholar",
  "boy_glasses",
  "girl_glasses",
  "boy_cap",
  "girl_hijab",
  "boy_topi",
  "girl_artist",
  "boy_science",
  "girl_star",
  "owl_wisdom",
  "rocket_dreamer",
] as const;

export type StudentAvatarId = (typeof VALID_STUDENT_AVATAR_IDS)[number];

export function isValidStudentAvatarId(value: unknown): value is StudentAvatarId {
  return typeof value === "string" && (VALID_STUDENT_AVATAR_IDS as readonly string[]).includes(value);
}

export async function getStudentAvatarMap(): Promise<Record<string, StudentAvatarId>> {
  const raw = await readSetting<unknown>(KEYS.AVATARS, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, StudentAvatarId> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidStudentAvatarId(v)) {
      result[String(k)] = v;
    }
  }
  return result;
}

export async function getStudentAvatarId(studentId: string): Promise<StudentAvatarId | null> {
  const map = await getStudentAvatarMap();
  return map[String(studentId)] ?? null;
}

export async function setStudentAvatarId(
  studentId: string,
  avatarId: StudentAvatarId | null,
): Promise<StudentAvatarId | null> {
  const map = await getStudentAvatarMap();
  const key = String(studentId);
  if (avatarId === null) {
    delete map[key];
  } else {
    map[key] = avatarId;
  }
  await writeSetting(KEYS.AVATARS, map);
  return avatarId;
}

// ─── Permissions Store ────────────────────────────────────────────────────────
export async function getStudentPermissions(): Promise<StudentAccessPermissions> {
  const stored = await readSetting<Partial<StudentAccessPermissions>>(KEYS.PERMISSIONS, {});
  return {
    ...DEFAULT_STUDENT_PERMISSIONS,
    ...(stored && typeof stored === "object" ? stored : {}),
  };
}

export async function saveStudentPermissions(perms: StudentAccessPermissions): Promise<StudentAccessPermissions> {
  await writeSetting(KEYS.PERMISSIONS, perms);
  return perms;
}

// ─── Per-Exam Result Publishing ───────────────────────────────────────────────
export async function getExamPublishingMap(): Promise<Record<string, ExamResultPublishConfig>> {
  const raw = await readSetting<Record<string, ExamResultPublishConfig>>(KEYS.EXAM_PUBLISHING, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export async function saveExamPublishingMap(map: Record<string, ExamResultPublishConfig>): Promise<void> {
  await writeSetting(KEYS.EXAM_PUBLISHING, map);
}

// ─── Admit Card Settings & Exceptions ─────────────────────────────────────────
export async function getAdmitCardSettings(): Promise<AdmitCardSetting[]> {
  const raw = await readSetting<unknown>(KEYS.ADMIT_CARD_SETTINGS, []);
  return Array.isArray(raw) ? (raw as AdmitCardSetting[]) : [];
}

export async function saveAdmitCardSettings(list: AdmitCardSetting[]): Promise<void> {
  await writeSetting(KEYS.ADMIT_CARD_SETTINGS, list);
}

const ROMAN_TO_ARABIC: Record<string, string> = {
  i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6",
  vii: "7", viii: "8", ix: "9", x: "10", xi: "11", xii: "12",
};

export function normalizeClassKey(className: unknown): string {
  const raw = String(className ?? "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "all" || raw === "all classes") return "all";
  let cleaned = raw
    .replace(/^(?:class|std|standard|grade)\s*[-:.]?\s*/i, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .replace(/\s*(?:-|–|—)\s*(?:sec(?:tion)?\s*)?[a-z]$/i, "")
    .replace(/\s+sec(?:tion)?\s+[a-z]$/i, "")
    .replace(/^(\d+)(?:st|nd|rd|th)$/i, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (ROMAN_TO_ARABIC[cleaned]) {
    cleaned = ROMAN_TO_ARABIC[cleaned];
  }
  return cleaned;
}

export function findAdmitCardSetting(
  settings: AdmitCardSetting[],
  examId: string,
  className: string,
): AdmitCardSetting | null {
  const targetExamId = String(examId).trim();
  const targetClass = normalizeClassKey(className);
  const exact =
    settings.find(
      (s) =>
        String(s.examId).trim() === targetExamId &&
        normalizeClassKey(s.className) !== "all" &&
        normalizeClassKey(s.className) === targetClass,
    ) ?? null;
  const allRule =
    settings.find(
      (s) =>
        String(s.examId).trim() === targetExamId &&
        normalizeClassKey(s.className) === "all",
    ) ?? null;

  if (exact && allRule) {
    if (exact.published) return exact;
    if (allRule.published) {
      // Only let an unpublished exact-class override suppress a published ALL rule
      // if the exact-class override was explicitly updated AFTER the ALL rule was published.
      const exactTs = String(exact.updatedAt ?? "");
      const allTs = String(allRule.updatedAt ?? "");
      if (exactTs && allTs && exactTs > allTs) {
        return exact;
      }
      return allRule;
    }
    return exact;
  }
  return exact ?? allRule;
}

export async function getAdmitCardExceptions(): Promise<AdmitCardException[]> {
  const raw = await readSetting<unknown>(KEYS.ADMIT_CARD_EXCEPTIONS, []);
  return Array.isArray(raw) ? (raw as AdmitCardException[]) : [];
}

export async function saveAdmitCardExceptions(list: AdmitCardException[]): Promise<void> {
  await writeSetting(KEYS.ADMIT_CARD_EXCEPTIONS, list);
}

// ─── Audit Log ────────────────────────────────────────────────────────────────
export async function getPortalAuditLog(): Promise<StudentPortalAuditEntry[]> {
  const raw = await readSetting<unknown>(KEYS.AUDIT_LOG, []);
  return Array.isArray(raw) ? (raw as StudentPortalAuditEntry[]) : [];
}

export async function appendPortalAuditLog(entry: Omit<StudentPortalAuditEntry, "id" | "timestamp">): Promise<void> {
  const log = await getPortalAuditLog();
  log.unshift({
    id: makeId("audit"),
    ...entry,
    timestamp: new Date().toISOString(),
  });
  await writeSetting(KEYS.AUDIT_LOG, log.slice(0, 300));
}

// ─── Academic Content Stores ──────────────────────────────────────────────────
export async function getStudyMaterials(): Promise<StudyMaterialItem[]> {
  const raw = await readSetting<unknown>(KEYS.STUDY_MATERIALS, []);
  return Array.isArray(raw) ? (raw as StudyMaterialItem[]) : [];
}
export async function saveStudyMaterials(items: StudyMaterialItem[]): Promise<void> {
  await writeSetting(KEYS.STUDY_MATERIALS, items);
}

export const MAX_STUDY_MATERIAL_PDF_BYTES = 5 * 1024 * 1024; // 5 MB max PDF size
const STUDY_MATERIAL_PDF_CHUNK_CHARS = 450_000; // Fits safely under Firestore 1 MiB document limit

export function isSafeMaterialId(id: string): boolean {
  return /^mat_[a-zA-Z0-9_-]{4,80}$/.test(String(id ?? ""));
}

export function sanitizePdfFileName(raw: string | undefined, fallback = "study-material.pdf"): string {
  const cleaned = String(raw ?? "")
    .replace(/[\\/]/g, "_")
    .replace(/[\r\n\t\x00-\x1f"<>|:*?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned || fallback;
  const withExt = base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
  return withExt.slice(0, 120);
}

export function validateAndDecodePdfBase64(rawBase64: string): {
  cleanBase64: string;
  buffer: Buffer;
  sizeBytes: number;
} {
  const stripped = String(rawBase64 ?? "")
    .trim()
    .replace(/^data:application\/pdf(?:;charset=[^;,]+)?;base64,/i, "")
    .replace(/\s+/g, "");
  if (!stripped) {
    throw new Error("PDF file content is empty.");
  }
  const maxEncodedChars = Math.ceil((MAX_STUDY_MATERIAL_PDF_BYTES * 4) / 3) + 16;
  if (stripped.length > maxEncodedChars) {
    throw new Error("PDF file exceeds the 5 MB maximum upload size.");
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(stripped)) {
    throw new Error("Invalid PDF file encoding.");
  }
  const buffer = Buffer.from(stripped, "base64");
  if (buffer.length < 5) {
    throw new Error("PDF file appears corrupted or too small.");
  }
  if (buffer.length > MAX_STUDY_MATERIAL_PDF_BYTES) {
    throw new Error("PDF file exceeds the 5 MB maximum upload size.");
  }
  const magic = buffer.subarray(0, 5).toString("ascii");
  if (magic !== "%PDF-") {
    throw new Error("Only valid PDF (.pdf) documents are allowed.");
  }
  return {
    cleanBase64: buffer.toString("base64"),
    buffer,
    sizeBytes: buffer.length,
  };
}

function pdfManifestKey(materialId: string): string {
  return `student_portal_material_pdf_${materialId}`;
}

function pdfChunkKey(materialId: string, index: number): string {
  return `student_portal_material_pdf_${materialId}_c${index}`;
}

export async function saveStudyMaterialPdf(
  materialId: string,
  payload: { cleanBase64: string; fileName: string; sizeBytes: number },
): Promise<void> {
  if (!isSafeMaterialId(materialId)) {
    throw new Error("Invalid material identifier.");
  }
  const chunks: string[] = [];
  for (let i = 0; i < payload.cleanBase64.length; i += STUDY_MATERIAL_PDF_CHUNK_CHARS) {
    chunks.push(payload.cleanBase64.slice(i, i + STUDY_MATERIAL_PDF_CHUNK_CHARS));
  }
  const BATCH = 6;
  for (let start = 0; start < chunks.length; start += BATCH) {
    const slice = chunks.slice(start, start + BATCH);
    await Promise.all(
      slice.map((data, offset) => writeSetting(pdfChunkKey(materialId, start + offset), { data })),
    );
  }
  await writeSetting(pdfManifestKey(materialId), {
    materialId,
    fileName: payload.fileName,
    mimeType: "application/pdf",
    sizeBytes: payload.sizeBytes,
    chunkCount: chunks.length,
    uploadedAt: new Date().toISOString(),
    deleted: false,
  });
}

export async function getStudyMaterialPdf(materialId: string): Promise<StudyMaterialPdfRecord | null> {
  if (!isSafeMaterialId(materialId)) return null;
  const manifest = await readSetting<any>(pdfManifestKey(materialId), null);
  if (!manifest || manifest.deleted || !Number.isInteger(manifest.chunkCount) || manifest.chunkCount <= 0) {
    return null;
  }
  const indices = Array.from({ length: manifest.chunkCount }, (_, i) => i);
  const chunks = await Promise.all(
    indices.map((i) => readSetting<any>(pdfChunkKey(materialId, i), null)),
  );
  const parts: string[] = [];
  for (const chunk of chunks) {
    if (!chunk || typeof chunk.data !== "string") return null;
    parts.push(chunk.data);
  }
  const base64 = parts.join("");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return null;
  }
  return {
    materialId,
    fileName: sanitizePdfFileName(manifest.fileName),
    mimeType: "application/pdf",
    sizeBytes: buffer.length,
    base64,
    buffer,
  };
}

export async function deleteStudyMaterialPdf(materialId: string): Promise<void> {
  if (!isSafeMaterialId(materialId)) return;
  const manifest = await readSetting<any>(pdfManifestKey(materialId), null);
  const chunkCount = Number.isInteger(manifest?.chunkCount) ? manifest.chunkCount : 0;
  if (chunkCount > 0) {
    const indices = Array.from({ length: chunkCount }, (_, i) => i);
    await Promise.all(
      indices.map((i) => writeSetting(pdfChunkKey(materialId, i), { deleted: true }).catch(() => undefined)),
    );
  }
  if (manifest) {
    await writeSetting(pdfManifestKey(materialId), { deleted: true, chunkCount: 0 });
  }
}

export async function getHomeworkAssignments(): Promise<HomeworkAssignment[]> {
  const raw = await readSetting<unknown>(KEYS.HOMEWORK, []);
  return Array.isArray(raw) ? (raw as HomeworkAssignment[]) : [];
}
export async function saveHomeworkAssignments(items: HomeworkAssignment[]): Promise<void> {
  await writeSetting(KEYS.HOMEWORK, items);
}

export async function getHomeworkSubmissions(): Promise<HomeworkSubmission[]> {
  const raw = await readSetting<unknown>(KEYS.HOMEWORK_SUBMISSIONS, []);
  return Array.isArray(raw) ? (raw as HomeworkSubmission[]) : [];
}
export async function saveHomeworkSubmissions(items: HomeworkSubmission[]): Promise<void> {
  await writeSetting(KEYS.HOMEWORK_SUBMISSIONS, items);
}

export async function getClassRoutines(): Promise<ClassRoutineEntry[]> {
  const raw = await readSetting<unknown>(KEYS.CLASS_ROUTINES, []);
  return Array.isArray(raw) ? (raw as ClassRoutineEntry[]) : [];
}
export async function saveClassRoutines(items: ClassRoutineEntry[]): Promise<void> {
  await writeSetting(KEYS.CLASS_ROUTINES, items);
}

export async function getSchoolNotices(): Promise<SchoolNotice[]> {
  const raw = await readSetting<unknown>(KEYS.NOTICES, []);
  return Array.isArray(raw) ? (raw as SchoolNotice[]) : [];
}
export async function saveSchoolNotices(items: SchoolNotice[]): Promise<void> {
  await writeSetting(KEYS.NOTICES, items);
}

export async function addSystemNotice(notice: Omit<SchoolNotice, "id" | "createdAt">): Promise<SchoolNotice> {
  const notices = await getSchoolNotices();
  const created: SchoolNotice = {
    id: makeId("notice"),
    ...notice,
    createdAt: new Date().toISOString(),
  };
  notices.unshift(created);
  await saveSchoolNotices(notices.slice(0, 200));
  return created;
}

export interface StudentNoticeReadRecord {
  seenIds: string[];
  lastSeenAt: string;
}

const MAX_SEEN_NOTICE_IDS_PER_STUDENT = 250;

async function getStudentNoticeReadMap(): Promise<Record<string, StudentNoticeReadRecord>> {
  const raw = await readSetting<unknown>(KEYS.NOTICE_READ_STATE, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, StudentNoticeReadRecord>;
}

export async function getStudentSeenNoticeIds(studentId: string): Promise<Set<string>> {
  const key = String(studentId || "").trim();
  if (!key) return new Set();
  const map = await getStudentNoticeReadMap();
  const rec = map[key];
  if (!rec || !Array.isArray(rec.seenIds)) return new Set();
  return new Set(
    rec.seenIds
      .map((id) => String(id || "").trim())
      .filter(Boolean),
  );
}

export async function markStudentNoticesSeen(
  studentId: string,
  noticeIds: string[],
): Promise<StudentNoticeReadRecord> {
  const key = String(studentId || "").trim();
  const now = new Date().toISOString();
  if (!key) return { seenIds: [], lastSeenAt: now };

  const incoming = noticeIds
    .map((id) => String(id || "").trim())
    .filter(Boolean);

  const map = await getStudentNoticeReadMap();
  const existing = Array.isArray(map[key]?.seenIds)
    ? map[key].seenIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];

  const mergedSet = new Set(existing);
  let changed = !map[key];
  for (const id of incoming) {
    if (!mergedSet.has(id)) {
      mergedSet.add(id);
      changed = true;
    }
  }

  const mergedList = Array.from(mergedSet).slice(-MAX_SEEN_NOTICE_IDS_PER_STUDENT);
  const record: StudentNoticeReadRecord = {
    seenIds: mergedList,
    lastSeenAt: now,
  };

  if (changed) {
    map[key] = record;
    await writeSetting(KEYS.NOTICE_READ_STATE, map);
  }
  return record;
}

export interface StudentNoticeDeletedRecord {
  deletedIds: string[];
  updatedAt: string;
}

const MAX_DELETED_NOTICE_IDS_PER_STUDENT = 300;

async function getStudentNoticeDeletedMap(): Promise<Record<string, StudentNoticeDeletedRecord>> {
  const raw = await readSetting<unknown>(KEYS.NOTICE_DELETED_STATE, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, StudentNoticeDeletedRecord>;
}

export async function getStudentDeletedNoticeIds(studentId: string): Promise<Set<string>> {
  const key = String(studentId || "").trim();
  if (!key) return new Set();
  const map = await getStudentNoticeDeletedMap();
  const rec = map[key];
  if (!rec || !Array.isArray(rec.deletedIds)) return new Set();
  return new Set(
    rec.deletedIds
      .map((id) => String(id || "").trim())
      .filter(Boolean),
  );
}

export async function markStudentNoticesDeleted(
  studentId: string,
  noticeIds: string[],
): Promise<StudentNoticeDeletedRecord> {
  const key = String(studentId || "").trim();
  const now = new Date().toISOString();
  if (!key) return { deletedIds: [], updatedAt: now };

  const incoming = noticeIds
    .map((id) => String(id || "").trim())
    .filter(Boolean);

  const map = await getStudentNoticeDeletedMap();
  const existing = Array.isArray(map[key]?.deletedIds)
    ? map[key].deletedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];

  const mergedSet = new Set(existing);
  let changed = !map[key];
  for (const id of incoming) {
    if (!mergedSet.has(id)) {
      mergedSet.add(id);
      changed = true;
    }
  }

  const mergedList = Array.from(mergedSet).slice(-MAX_DELETED_NOTICE_IDS_PER_STUDENT);
  const record: StudentNoticeDeletedRecord = {
    deletedIds: mergedList,
    updatedAt: now,
  };

  if (changed) {
    map[key] = record;
    await writeSetting(KEYS.NOTICE_DELETED_STATE, map);
  }
  return record;
}

export function filterNoticesForStudent<
  T extends { id?: string; targetClass: string; targetStudentId?: string | null },
>(
  notices: T[],
  studentClass: unknown,
  studentId?: unknown,
  deletedIds?: Set<string>,
): T[] {
  const rawCls = String(studentClass ?? "").trim().toLowerCase();
  const normCls = normalizeClassKey(studentClass);
  const sid = String(studentId ?? "").trim();

  return notices.filter((n) => {
    const noticeId = String(n.id ?? "").trim();
    if (noticeId && deletedIds && deletedIds.has(noticeId)) {
      return false;
    }
    const targetSid = String(n.targetStudentId ?? "").trim();
    if (targetSid) {
      return Boolean(sid) && targetSid === sid;
    }
    const rawTarget = String(n.targetClass ?? "").trim().toLowerCase();
    if (rawTarget === "all" || rawTarget === "all classes") return true;
    if (rawCls && rawTarget === rawCls) return true;
    const normTarget = normalizeClassKey(n.targetClass);
    return Boolean(normCls) && normTarget === normCls;
  });
}

// ─── Student Push Device Registry & Expo Push Sender ─────────────────────────
export interface StudentPushDevice {
  studentId: string;
  token: string;
  updatedAt: string;
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export function isValidStudentExpoPushToken(token: string): boolean {
  return /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token.trim());
}

export async function getStudentPushDevices(): Promise<StudentPushDevice[]> {
  const raw = await readSetting<unknown>(KEYS.STUDENT_PUSH_DEVICES, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is StudentPushDevice => Boolean(d && typeof d === "object"))
    .map((d) => ({
      studentId: String(d.studentId ?? "").trim(),
      token: String(d.token ?? "").trim(),
      updatedAt: String(d.updatedAt ?? ""),
    }))
    .filter((d) => d.studentId.length > 0 && isValidStudentExpoPushToken(d.token));
}

export async function registerStudentPushDevice(
  studentId: string,
  token: string,
): Promise<StudentPushDevice> {
  const cleanId = String(studentId || "").trim();
  const cleanToken = String(token || "").trim();
  const now = new Date().toISOString();
  const devices = await getStudentPushDevices();
  const filtered = devices.filter((d) => d.token !== cleanToken);
  const record: StudentPushDevice = {
    studentId: cleanId,
    token: cleanToken,
    updatedAt: now,
  };
  filtered.unshift(record);
  await writeSetting(KEYS.STUDENT_PUSH_DEVICES, filtered.slice(0, 2000));
  return record;
}

export async function removeInvalidStudentPushTokens(invalidTokens: Set<string>): Promise<void> {
  if (invalidTokens.size === 0) return;
  const devices = await getStudentPushDevices();
  const next = devices.filter((d) => !invalidTokens.has(d.token));
  if (next.length !== devices.length) {
    await writeSetting(KEYS.STUDENT_PUSH_DEVICES, next);
  }
}

export async function sendStudentExpoPushNotifications(
  devices: StudentPushDevice[],
  payload: { noticeId: string; title: string; body: string; category?: string },
): Promise<{ accepted: number; failed: number }> {
  const uniqueTokens = Array.from(new Set(devices.map((d) => d.token).filter(isValidStudentExpoPushToken)));
  if (uniqueTokens.length === 0) {
    return { accepted: 0, failed: 0 };
  }

  let accepted = 0;
  let failed = 0;
  const invalidTokens = new Set<string>();

  for (let start = 0; start < uniqueTokens.length; start += 100) {
    const batch = uniqueTokens.slice(start, start + 100);
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Accept-Encoding": "gzip, deflate",
        },
        body: JSON.stringify(
          batch.map((token) => ({
            to: token,
            sound: "default",
            title: payload.title,
            body: payload.body,
            priority: "high",
            channelId: "school_alerts_v2",
            badge: 1,
            ttl: 86400,
            _displayInForeground: true,
            data: {
              noticeId: payload.noticeId,
              screen: "student-notices",
              category: payload.category ?? "general",
            },
          })),
        ),
        signal: AbortSignal.timeout(12_000),
      });

      if (!response.ok) {
        failed += batch.length;
        continue;
      }

      const json = (await response.json().catch(() => null)) as {
        data?: Array<{ status?: string; details?: { error?: string } }>;
      } | null;
      const tickets = Array.isArray(json?.data) ? json!.data : [];
      for (let i = 0; i < batch.length; i += 1) {
        const ticket = tickets[i];
        if (ticket?.status === "ok") {
          accepted += 1;
        } else {
          failed += 1;
          if (ticket?.details?.error === "DeviceNotRegistered") {
            invalidTokens.add(batch[i]);
          }
        }
      }
    } catch {
      failed += batch.length;
    }
  }

  if (invalidTokens.size > 0) {
    await removeInvalidStudentPushTokens(invalidTokens).catch(() => undefined);
  }

  return { accepted, failed };
}

export async function getSchoolHolidays(): Promise<SchoolHoliday[]> {
  const raw = await readSetting<unknown>(KEYS.HOLIDAYS, []);
  return Array.isArray(raw) ? (raw as SchoolHoliday[]) : [];
}
export async function saveSchoolHolidays(items: SchoolHoliday[]): Promise<void> {
  await writeSetting(KEYS.HOLIDAYS, items);
}

export async function getDocumentBranding(): Promise<Record<string, string | null>> {
  const raw = await readSetting<Record<string, string | null>>(KEYS.DOCUMENT_BRANDING, {
    logoDataUrl: null,
    signatureDataUrl: null,
    principalSignatureDataUrl: null,
    teacherSignatureDataUrl: null,
    examInChargeSignatureDataUrl: null,
  });
  return raw;
}

// ─── Strict Server-Side Fee Clearance Calculator ──────────────────────────────
function isConfirmedFeeRecord(rec: any): boolean {
  const amount = Number(rec?.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return false;
  const status = String(rec?.status ?? "confirmed").toLowerCase().trim();
  if (["pending", "failed", "cancelled", "canceled", "rejected", "waived"].includes(status)) {
    return false;
  }
  return true;
}

function isAnnualFeeRecord(rec: any, additionalTypeIds?: Set<string>, additionalTypeNames?: Set<string>): boolean {
  if (rec?.feeCategory === "annual") return true;
  if (rec?.feeCategory === "additional") return false;
  const typeId = String(rec?.feeTypeId ?? "").trim();
  const typeName = String(rec?.feeTypeName ?? "").toLowerCase().trim();
  if (typeName.includes("annual fee") || typeName.includes("tuition")) return true;
  if (typeId && additionalTypeIds?.has(typeId)) return false;
  if (typeName && additionalTypeNames?.has(typeName)) return false;
  // Legacy records without feeCategory or explicit additional feeType default to annual fee
  return true;
}

function isFeeTypeAnnualCategory(ft: any): boolean {
  if (ft?.category === "annual") return true;
  if (ft?.category === "additional") return false;
  const name = String(ft?.name ?? "").toLowerCase().trim();
  return name === "annual fee" || name === "annual tuition fee" || name.includes("annual fee");
}

export function calculateStudentFeeClearance(
  student: any,
  allFeeRecords: any[],
  allFeeTypes: any[],
  admitSetting?: Pick<AdmitCardSetting, "requiredFeeScope" | "requiredFeeTypeIds" | "previousDuesRequired"> | null,
): FeeClearanceSummary {
  const annualFee = Math.max(0, Number(student?.annualFee ?? 0) || 0);
  const discountType = student?.discountType === "percent" ? "percent" : "fixed";
  const discountValue = Math.max(0, Number(student?.discountValue ?? 0) || 0);
  const explicitDiscount = Math.max(0, Number(student?.discountAmount ?? student?.approvedDiscount ?? 0) || 0);
  const computedDiscount =
    discountValue > 0
      ? discountType === "percent"
        ? Math.round((annualFee * Math.min(100, discountValue)) / 100)
        : Math.min(annualFee, discountValue)
      : Math.min(annualFee, explicitDiscount);
  const discountAmount = Math.min(annualFee, computedDiscount);
  const netAnnualPayable = Math.max(0, annualFee - discountAmount);

  const studentRecords = allFeeRecords
    .filter((rec) => String(rec?.studentId) === String(student?.id) && isConfirmedFeeRecord(rec))
    .sort((a, b) => String(b?.date ?? "").localeCompare(String(a?.date ?? "")));

  const additionalTypeIds = new Set(
    allFeeTypes
      .filter((ft) => !isFeeTypeAnnualCategory(ft))
      .map((ft) => String(ft.id)),
  );
  const additionalTypeNames = new Set(
    allFeeTypes
      .filter((ft) => !isFeeTypeAnnualCategory(ft))
      .map((ft) => String(ft?.name ?? "").toLowerCase().trim())
      .filter(Boolean),
  );

  const annualPaid = studentRecords
    .filter((rec) => isAnnualFeeRecord(rec, additionalTypeIds, additionalTypeNames))
    .reduce((sum, rec) => sum + Number(rec.amount || 0), 0);

  const scope: RequiredFeeScope = admitSetting?.requiredFeeScope ?? "annual";
  const requiredTypeIds = new Set(
    Array.isArray(admitSetting?.requiredFeeTypeIds) ? admitSetting!.requiredFeeTypeIds.map(String) : [],
  );

  const selectedTypes = allFeeTypes.filter(
    (ft) => !ft?.waived && !ft?.cancelled && requiredTypeIds.has(String(ft.id)),
  );
  const selectedIncludesAnnual = selectedTypes.some((ft) => isFeeTypeAnnualCategory(ft));

  const requireAnnualFee =
    scope === "annual" ||
    scope === "all_applicable" ||
    scope === "annual_and_selected" ||
    (scope === "selected_fee_types" && (selectedIncludesAnnual || selectedTypes.length === 0));

  const applicableAdditionalTypes =
    scope === "all_applicable"
      ? allFeeTypes.filter((ft) => !ft?.waived && !ft?.cancelled && !isFeeTypeAnnualCategory(ft))
      : scope === "selected_fee_types" || scope === "annual_and_selected"
        ? selectedTypes.filter((ft) => !isFeeTypeAnnualCategory(ft))
        : [];

  const requiredItems: FeeClearanceSummary["requiredItems"] = [];

  const annualRequiredForScope = requireAnnualFee ? netAnnualPayable : 0;
  const annualPaidForScope = requireAnnualFee ? Math.min(netAnnualPayable, annualPaid) : 0;
  if (requireAnnualFee && netAnnualPayable > 0) {
    const annualPending = Math.max(0, netAnnualPayable - annualPaidForScope);
    requiredItems.push({
      label: "Annual Fee",
      required: netAnnualPayable,
      paid: annualPaidForScope,
      pending: annualPending,
      cleared: annualPending === 0,
    });
  }

  let additionalFeesApplicable = 0;
  let additionalPaid = 0;

  for (const ft of applicableAdditionalTypes) {
    const feeAmt = Math.max(0, Number(ft?.amount ?? 0) || 0);
    const ftNameNorm = String(ft?.name ?? "").toLowerCase().trim();
    additionalFeesApplicable += feeAmt;
    const paidForType = studentRecords
      .filter((rec) => {
        const recTypeId = String(rec.feeTypeId ?? "").trim();
        const recTypeName = String(rec.feeTypeName ?? "").toLowerCase().trim();
        const recDesc = String(rec.description ?? "").toLowerCase().trim();
        if (recTypeId && recTypeId === String(ft.id)) return true;
        if (ftNameNorm && recTypeName && (recTypeName === ftNameNorm || recTypeName.includes(ftNameNorm))) return true;
        if (!recTypeId && ftNameNorm && recDesc && recDesc.includes(ftNameNorm)) return true;
        return false;
      })
      .reduce((sum, rec) => sum + Number(rec.amount || 0), 0);
    const cappedPaid = Math.min(feeAmt, paidForType);
    additionalPaid += cappedPaid;
    const itemPending = Math.max(0, feeAmt - cappedPaid);
    requiredItems.push({
      label: String(ft?.name ?? "Exam Fee"),
      required: feeAmt,
      paid: cappedPaid,
      pending: itemPending,
      cleared: itemPending === 0,
    });
  }

  const explicitSettingPrevDues = Math.max(0, Number(admitSetting?.previousDuesRequired ?? 0) || 0);
  const studentPrevDues = Math.max(0, Number(student?.previousDues ?? 0) || 0);
  const previousDues = requireAnnualFee
    ? Math.max(studentPrevDues, explicitSettingPrevDues)
    : explicitSettingPrevDues;

  const extraAnnualSurplus = Math.max(0, annualPaid - annualRequiredForScope);
  const previousDuesPaid = Math.min(previousDues, extraAnnualSurplus);
  if (previousDues > 0) {
    const prevPending = Math.max(0, previousDues - previousDuesPaid);
    requiredItems.push({
      label: "Previous Dues",
      required: previousDues,
      paid: previousDuesPaid,
      pending: prevPending,
      cleared: prevPending === 0,
    });
  }

  const totalApplicableFees = annualRequiredForScope + additionalFeesApplicable + previousDues;
  const totalPaid = annualPaidForScope + additionalPaid + previousDuesPaid;
  const pendingAmount = Math.max(0, totalApplicableFees - totalPaid);

  const feeStatus: "fully_paid" | "partially_paid" | "pending" =
    totalApplicableFees === 0 || pendingAmount === 0
      ? "fully_paid"
      : totalPaid > 0
        ? "partially_paid"
        : "pending";

  const confirmedPayments = studentRecords.map((rec) => ({
    id: String(rec.id),
    date: String(rec.date ?? ""),
    amount: Number(rec.amount ?? 0),
    feeTypeName: String(rec.feeTypeName ?? rec.description ?? "Fee Payment"),
    feeCategory: String(rec.feeCategory ?? (isAnnualFeeRecord(rec, additionalTypeIds, additionalTypeNames) ? "annual" : "additional")),
    receiptNumber: String(rec.receiptNumber ?? ""),
    paymentMethod: String(rec.paymentMethod ?? "Cash"),
    description: String(rec.description ?? ""),
  }));

  return {
    annualFee,
    discountAmount,
    netAnnualPayable,
    additionalFeesApplicable,
    previousDues,
    totalApplicableFees,
    annualPaid,
    additionalPaid,
    totalPaid,
    pendingAmount,
    feeStatus,
    isCleared: pendingAmount === 0,
    requiredFeeScope: scope,
    requiredItems,
    confirmedPayments,
  };
}

// ─── Academic Helpers ─────────────────────────────────────────────────────────
export function getExamSubjectsForClassServer(exam: any, className: string): string[] {
  const target = normalizeClassKey(className);
  if (Array.isArray(exam?.classSubjects) && exam.classSubjects.length > 0) {
    const match = exam.classSubjects.find(
      (cs: any) => normalizeClassKey(cs?.class) === target,
    );
    if (match && Array.isArray(match.subjects)) return match.subjects.map(String);
  }
  return Array.isArray(exam?.subjects) ? exam.subjects.map(String) : [];
}

export function getExamScheduleForClassServer(exam: any, className: string): any[] {
  const target = normalizeClassKey(className);
  if (Array.isArray(exam?.classSubjects) && exam.classSubjects.length > 0) {
    const match = exam.classSubjects.find(
      (cs: any) => normalizeClassKey(cs?.class) === target,
    );
    if (match) {
      return match.subjectSchedule ?? match.subjectSchedules ?? exam.subjectSchedule ?? [];
    }
  }
  return Array.isArray(exam?.subjectSchedule) ? exam.subjectSchedule : [];
}

export function examAppliesToClass(exam: any, className: string): boolean {
  const target = normalizeClassKey(className);
  if (!target) return false;
  if (Array.isArray(exam?.classSubjects) && exam.classSubjects.length > 0) {
    return exam.classSubjects.some((cs: any) => {
      const k = normalizeClassKey(cs?.class);
      return k === "all" || k === target;
    });
  }
  const rawExamClass = String(exam?.class ?? "").trim();
  if (!rawExamClass) return true;
  const parts = rawExamClass.split(/[,;|]/).map((p) => normalizeClassKey(p)).filter(Boolean);
  if (parts.length === 0) return true;
  return parts.some((k) => k === "all" || k === target);
}

export function computeGrade(percentage: number): string {
  if (percentage >= 90) return "A+";
  if (percentage >= 80) return "A";
  if (percentage >= 70) return "B+";
  if (percentage >= 60) return "B";
  if (percentage >= 50) return "C";
  if (percentage >= 30) return "D";
  return "F";
}

export function getCurrentAcademicSession(): string {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

export function createEntityId(prefix: string): string {
  return makeId(prefix);
}
