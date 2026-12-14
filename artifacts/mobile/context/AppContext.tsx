import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { AppState as NativeAppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_CONFIG_KEY, PendingDbConfig, useDbSetup } from '@/context/DbSetupContext';
import { getApiBase } from '@/constants/api';
import { AUTH_TOKEN_KEY, useAuth } from '@/context/AuthContext';
import {
  offerTeacherAutoCheckout,
  stopTeacherAutoCheckout,
} from '@/utils/teacherAutoCheckout';
import {
  checkServerReachable,
  enqueueOfflineMutation,
  flushOfflineQueue,
  hasMeaningfulAppState,
  isOfflineNetworkError,
  loadCachedAppState,
  loadOfflineQueue,
  saveCachedAppState,
} from '@/utils/offlineSync';

// ─── Types ───────────────────────────────────────────────────────────────────
export interface Student {
  id: string;
  name: string;
  fatherName: string;
  motherName: string;
  mobileNumber: string;
  class: string;
  section?: string;
  admissionNo?: string;
  rollNumber: string;
  dateOfBirth: string;
  address?: string;
  photo?: string;
  gender?: string;
  caste?: string;
  annualFee?: number;
  discountType?: 'fixed' | 'percent';
  discountValue?: number;
  status?: 'active' | 'inactive' | 'graduated';
}

export const STUDENT_GENDER_OPTIONS = ['Male', 'Female', 'Other'] as const;
export const STUDENT_CASTE_OPTIONS = ['General', 'OBC', 'SC', 'ST', 'Other'] as const;

/**
 * Sort roll numbers in the order people expect to see them:
 * 1, 2, 10 instead of the text order 1, 10, 2.
 * Blank or non-numeric roll numbers remain deterministic after numeric ones.
 */
export function compareStudentRollNumbers(a: Pick<Student, 'rollNumber' | 'name'>, b: Pick<Student, 'rollNumber' | 'name'>): number {
  const aRoll = String(a.rollNumber ?? '').trim();
  const bRoll = String(b.rollNumber ?? '').trim();
  const aNumber = Number(aRoll);
  const bNumber = Number(bRoll);
  const aIsNumeric = aRoll !== '' && Number.isFinite(aNumber);
  const bIsNumeric = bRoll !== '' && Number.isFinite(bNumber);

  if (aIsNumeric && bIsNumeric && aNumber !== bNumber) return aNumber - bNumber;
  if (aIsNumeric !== bIsNumeric) return aIsNumeric ? -1 : 1;

  const rollOrder = aRoll.localeCompare(bRoll, undefined, { numeric: true, sensitivity: 'base' });
  return rollOrder || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

export function isGraduatedStudent(student: Pick<Student, 'status'>): boolean {
  return student.status === 'graduated';
}

export function isActiveStudent(student: Pick<Student, 'status'>): boolean {
  return (student.status ?? 'active') === 'active';
}

export function getStudentFeeInfo(student: Student, feeRecords: FeeRecord[]) {
  const annualFee = student.annualFee ?? 0;
  const discountType = student.discountType ?? 'fixed';
  const discountValue = student.discountValue ?? 0;
  const discountAmount = discountType === 'percent'
    ? Math.round((annualFee * discountValue) / 100)
    : discountValue;
  const finalPayable = Math.max(0, annualFee - discountAmount);
  // Only Annual Fee payments count toward the due balance
  const annualRecords = feeRecords.filter(f =>
    f.studentId === student.id && (
      f.feeCategory === 'annual' ||
      (!f.feeCategory && f.feeTypeName?.toLowerCase().includes('annual fee'))
    )
  );
  const totalPaid = annualRecords.reduce((s, f) => s + f.amount, 0);
  const remaining = Math.max(0, finalPayable - totalPaid);
  const status: 'paid' | 'partial' | 'pending' | 'no-fee' =
    annualFee === 0 ? 'no-fee'
    : remaining === 0 ? 'paid'
    : totalPaid > 0 ? 'partial'
    : 'pending';
  return { annualFee, discountAmount, discountValue, discountType, finalPayable, totalPaid, remaining, status };
}

export interface Teacher {
  id: string;
  name: string;
  subject: string;
  mobileNumber: string;
  salary: number;
  username: string;
  password: string;
  joinDate: string;
  photo?: string;
  permissions: {
    addStudent: boolean;
    feeCollection: boolean;
    manageClasses: boolean;
    manageExams: boolean;
    manageResults: boolean;
    promoteStudents: boolean;
    sendFeeReminder: boolean;
    allowMarkEdit: boolean;
    reEnrollFace: boolean;
    facelessAttendance: boolean;
    uploadStudyMaterial: boolean;
    giveAssignment: boolean;
    manageClassRoutine: boolean;
  };
}

export interface PromotionRecord {
  id: string;
  studentId: string;
  studentName: string;
  fromClass: string;
  toClass: string;
  promotedBy: string;
  promotedAt: string;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  class: string;
  date: string;
  status: 'present' | 'absent' | 'holiday' | 'inactive';
  takenBy: string;
}

export interface TeacherAttendanceSettings {
  schoolLatitude: number | null;
  schoolLongitude: number | null;
  radiusMeters: number;
  checkInStart: string;
  checkInEnd: string;
  checkOutStart: string;
  checkOutEnd: string;
  requireFaceVerification: boolean;
  allowLateCheckIn: boolean;
  sundayHoliday: boolean;
  workingDaysPerMonth: number;
  lateGraceMinutes: number;
  lateDeductionAmount: number;
  deductionType: 'daily_rate' | 'fixed';
}

export interface TeacherAttendanceRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  date: string;
  status: 'present' | 'late' | 'absent' | 'leave' | 'holiday';
  checkInAt?: string;
  checkOutAt?: string;
  checkOutMethod?: 'manual' | 'automatic_location' | 'automatic_end_of_day';
  autoCheckoutEnabled?: boolean;
  checkInLatitude?: number;
  checkInLongitude?: number;
  checkOutLatitude?: number;
  checkOutLongitude?: number;
  distanceFromSchool?: number;
  faceVerified: boolean;
  faceVerificationMethod?: string;
  note?: string;
}

export interface TeacherLeaveApplication {
  id: string;
  teacherId: string;
  teacherName: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface TeacherHoliday {
  id: string;
  date: string;
  name: string;
  createdAt?: string;
}

export interface StudentAttendanceHolidaySettings {
  sundayHoliday: boolean;
  holidays: TeacherHoliday[];
}

export interface TeacherPayrollResult {
  teacherId: string;
  teacherName: string;
  month: string;
  year: number;
  baseSalary: number;
  presentDays: number;
  lateDays: number;
  absentDays: number;
  excludedHolidayDays: number;
  excludedLeaveDays: number;
  absentDeduction: number;
  lateDeduction: number;
  payableAmount: number;
  salaryRecord?: SalaryRecord;
}

export interface InactivationRequest {
  id: string;
  studentId: string;
  studentName: string;
  studentClass: string;
  teacherId: string;
  teacherName: string;
  reason: string;
  documentBase64?: string;
  hasDocument?: boolean;
  documentName?: string;
  documentMimeType?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface SubjectSchedule {
  subject: string;
  date: string;
  maxMarks: number;
  time?: string;
  startTime?: string;
  endTime?: string;
}

/** Per-class subject assignment added to an exam after creation. */
export interface ClassSubjectAssignment {
  class: string;
  subjects: string[];
  subjectSchedule?: SubjectSchedule[];
  subjectSchedules?: SubjectSchedule[];
}

export interface Exam {
  id: string;
  name: string;
  class: string;
  subjects: string[];
  subjectSchedule?: SubjectSchedule[];
  /** Optional multi-class assignment: Exam → Class → Subjects. */
  classSubjects?: ClassSubjectAssignment[];
  date: string;
  maxMarks: number;
}

/**
 * Return the subjects for a specific class on this exam.
 * Checks classSubjects first; falls back to exam.subjects.
 */
export function getExamSubjectsForClass(exam: Exam, className: string): string[] {
  if (exam.classSubjects && exam.classSubjects.length > 0) {
    const entry = exam.classSubjects.find(cs => cs.class === className);
    if (entry) return entry.subjects;
  }
  return exam.subjects;
}

/**
 * Return the subjectSchedule for a specific class on this exam.
 */
export function getExamScheduleForClass(exam: Exam, className: string): SubjectSchedule[] | undefined {
  if (exam.classSubjects && exam.classSubjects.length > 0) {
    const entry = exam.classSubjects.find(cs => cs.class === className);
    if (entry) return entry.subjectSchedule ?? entry.subjectSchedules ?? exam.subjectSchedule;
  }
  return exam.subjectSchedule;
}

/** Return the configured maximum for one subject, with legacy fallback support. */
export function getSubjectMaxMarksForClass(
  exam: Exam,
  subject: string,
  className?: string | null,
): number {
  const schedule = getExamScheduleForClass(exam, className ?? exam.class)
    ?.find(item => item.subject === subject);
  const scheduledMax = Number(
    schedule?.maxMarks
      ?? (schedule as SubjectSchedule & { max_marks?: number } | undefined)?.max_marks,
  );
  if (Number.isFinite(scheduledMax) && scheduledMax > 0) return scheduledMax;

  const examMax = Number(exam.maxMarks);
  return Number.isFinite(examMax) && examMax > 0 ? examMax : 100;
}

export interface ExamResult {
  id: string;
  examId: string;
  studentId: string;
  studentName: string;
  class: string;
  rollNumber: string;
  marks: Record<string, number>;
}

/** Per-subject submission status record (draft → submitted → locked). */
export interface MarkSubmission {
  id: string;
  examId: string;
  class: string;
  subject: string;
  /** 'draft' | 'submitted' | 'locked' */
  status: string;
  teacherId?: string;
  teacherName?: string;
  submittedAt?: string;
  lockedBy?: string;
  lockedAt?: string;
}

export interface MarkAuditEntry {
  id: string;
  examId: string;
  class: string;
  subject: string;
  /** 'submit' | 'lock' | 'unlock' */
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  notes?: string;
  createdAt: string;
}

export interface FeeType {
  id: string;
  name: string;
  amount: number;
  description: string;
  category?: 'annual' | 'additional';
}

export interface FeeRecord {
  id: string;
  studentId: string;
  studentName: string;
  class: string;
  amount: number;
  date: string;
  description: string;
  feeTypeId?: string;
  feeTypeName?: string;
  collectedBy: string;
  receiptNumber?: string;
  paymentMethod?: string;
  feeCategory?: 'annual' | 'additional';
  discountApplied?: number;
}

export interface Expense {
  id: string;
  description: string;
  amount: number;
  date: string;
  category: string;
}

export interface SalaryRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  month: string;
  year: number;
  amount: number;
  status: 'paid' | 'pending';
  paidDate?: string;
  receiptNumber?: string;
}

const salaryMonthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function compareSalaryRecordsNewestFirst(a: SalaryRecord, b: SalaryRecord): number {
  const periodOrder = b.year - a.year
    || salaryMonthNames.indexOf(b.month) - salaryMonthNames.indexOf(a.month);
  if (periodOrder !== 0) return periodOrder;

  return (b.paidDate ?? '').localeCompare(a.paidDate ?? '');
}

export interface Alumni {
  id: string;
  studentId?: string;
  studentName?: string;
  class?: string;
  section?: string;
  graduationYear?: string;
  name: string;
  fatherName: string;
  mobileNumber: string;
  batch: string;
  passOutClass: string;
  rollNumber: string;
  admissionNo?: string;
  dateOfBirth: string;
  address?: string;
  photo?: string;
  achievements?: string;
  currentStatus?: string;
  createdAt?: string;
}

export function alumniToStudent(alumni: Alumni): Student {
  return {
    id: alumni.studentId ?? alumni.id,
    name: alumni.name,
    fatherName: alumni.fatherName ?? '',
    motherName: '',
    mobileNumber: alumni.mobileNumber ?? '',
    class: alumni.class ?? alumni.passOutClass ?? '',
    section: alumni.section,
    admissionNo: alumni.admissionNo,
    rollNumber: alumni.rollNumber ?? '',
    dateOfBirth: alumni.dateOfBirth ?? '',
    address: alumni.address,
    photo: alumni.photo,
    status: 'graduated',
  };
}

interface AppState {
  students: Student[];
  teachers: Teacher[];
  classes: string[];
  sections: string[];
  subjects: string[];
  feeTypes: FeeType[];
  attendanceRecords: AttendanceRecord[];
  exams: Exam[];
  examResults: ExamResult[];
  feeRecords: FeeRecord[];
  expenses: Expense[];
  salaryRecords: SalaryRecord[];
  promotionRecords: PromotionRecord[];
  markSubmissions: MarkSubmission[];
  markAuditLog: MarkAuditEntry[];
  inactivationRequests: InactivationRequest[];
  classAbsentLimits: Record<string, number>;
  documentBranding: DocumentBranding;
  alumni: Alumni[];
  teacherAttendanceRecords: TeacherAttendanceRecord[];
  teacherLeaves: TeacherLeaveApplication[];
  teacherHolidays: TeacherHoliday[];
  studentAttendanceHolidaySettings: StudentAttendanceHolidaySettings;
  teacherAttendanceSettings: TeacherAttendanceSettings;
}

export interface DocumentBranding {
  logoDataUrl: string | null;
  signatureDataUrl: string | null; // legacy – kept for backward compat
  principalSignatureDataUrl: string | null;
  teacherSignatureDataUrl: string | null;
  examInChargeSignatureDataUrl: string | null;
}

interface AppContextType extends AppState {
  isOffline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  syncPendingChanges: () => Promise<boolean>;
  reportConnectivity: (online: boolean) => void;
  addStudent: (s: Omit<Student, 'id'>) => Promise<Student>;
  updateStudent: (id: string, s: Partial<Student>) => Promise<void>;
  deleteStudent: (id: string) => void;
  addTeacher: (t: Omit<Teacher, 'id'>) => Promise<Teacher>;
  updateTeacher: (id: string, t: Partial<Teacher>) => Promise<Teacher>;
  refreshTeachers: () => Promise<void>;
  deleteTeacher: (id: string) => void;
  addClass: (name: string) => Promise<void>;
  updateClass: (oldName: string, newName: string) => Promise<void>;
  deleteClass: (name: string) => Promise<void>;
  addSection: (name: string) => Promise<void>;
  updateSection: (oldName: string, newName: string) => Promise<void>;
  deleteSection: (name: string) => Promise<void>;
  addSubject: (name: string) => void;
  deleteSubject: (name: string) => void;
  addFeeType: (f: Omit<FeeType, 'id'>) => void;
  updateFeeType: (id: string, f: Partial<FeeType>) => void;
  deleteFeeType: (id: string) => void;
  addAttendance: (records: Omit<AttendanceRecord, 'id'>[]) => void;
  addExam: (e: Omit<Exam, 'id'>) => void;
  updateExam: (id: string, e: Partial<Exam>) => void;
  deleteExam: (id: string) => void;
  saveExamResults: (results: Omit<ExamResult, 'id'>[]) => void;
  resetExamMarks: (params: {
    examId: string;
    class: string;
    subjects: string[];
    adminId: string;
    adminName: string;
  }) => Promise<void>;
  refreshExamMarks: () => Promise<void>;
  submitSubjectMarks: (params: {
    examId: string; class: string; subject: string;
    teacherId: string; teacherName: string;
    marks: Array<{ studentId: string; studentName: string; rollNumber: string; mark: number | null }>;
  }) => Promise<void>;
  lockSubject: (examId: string, cls: string, subject: string, adminId: string, adminName: string) => Promise<void>;
  unlockSubject: (examId: string, cls: string, subject: string, adminId: string, adminName: string) => Promise<void>;
  addFeeRecord: (r: Omit<FeeRecord, 'id'>) => FeeRecord;
  updateFeeRecord: (id: string, r: Partial<FeeRecord>) => void;
  deleteFeeRecord: (id: string) => void;
  refreshAllData: () => Promise<boolean>;
  addExpense: (e: Omit<Expense, 'id'>) => void;
  updateExpense: (id: string, changes: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;
  updateSalaryStatus: (teacherId: string, month: string, year: number, status: 'paid' | 'pending') => SalaryRecord;
  addSalaryRecord: (r: Omit<SalaryRecord, 'id'>) => SalaryRecord;
  updateSalaryRecord: (id: string, changes: Partial<SalaryRecord>) => SalaryRecord | undefined;
  deleteSalaryRecord: (id: string) => void;
  promoteStudent: (studentId: string, toClass: string, promotedBy: string) => void;
  bulkPromoteClass: (fromClass: string, toClass: string, promotedBy: string) => number;
  // ── Inactivation Requests ──
  submitInactivationRequest: (data: {
    studentId: string; studentName: string; studentClass: string;
    teacherId: string; teacherName: string; reason: string;
    documentBase64?: string; documentName?: string; documentMimeType?: string;
  }) => Promise<InactivationRequest>;
  approveInactivationRequest: (id: string, adminNote?: string) => Promise<void>;
  rejectInactivationRequest: (id: string, adminNote?: string) => Promise<void>;
  deleteInactivationRequestDocument: (id: string) => Promise<void>;
  deleteInactivationRequest: (id: string) => Promise<void>;
  refreshInactivationRequests: () => Promise<void>;
  loadInactivationRequestDocument: (id: string) => Promise<InactivationRequest>;
  setStudentStatus: (id: string, status: 'active' | 'inactive' | 'graduated') => Promise<void>;
  setClassAbsentLimit: (className: string, maxDays: number) => Promise<void>;
  updateDocumentBranding: (branding: DocumentBranding) => Promise<void>;
  addAlumni: (a: Omit<Alumni, 'id'>) => void;
  updateAlumni: (id: string, a: Partial<Alumni>) => void;
  deleteAlumni: (id: string) => void;
  bulkAddAlumni: (records: Omit<Alumni, 'id' | 'batch'>[], batch: string) => Promise<void>;
  refreshTeacherAttendance: (teacherId?: string) => Promise<void>;
  resetTeacherAttendance: (teacherId?: string) => Promise<number>;
  getTeacherFaceStatus: (teacherId: string) => Promise<{ enrolled: boolean; canReEnroll: boolean }>;
  enrollTeacherFace: (teacherId: string, faceSamplesBase64: string[], replaceExisting?: boolean) => Promise<void>;
  getFacelessAttendancePermission: () => Promise<boolean>;
  setTeacherFacelessAttendancePermission: (teacherId: string, enabled: boolean) => Promise<void>;
  setTeacherStudyMaterialPermission: (teacherId: string, enabled: boolean) => Promise<void>;
  setTeacherAssignmentPermission: (teacherId: string, enabled: boolean) => Promise<void>;
  setTeacherClassRoutinePermission: (teacherId: string, enabled: boolean) => Promise<void>;
  checkInTeacher: (data: {
    teacherId: string; teacherName: string; latitude: number; longitude: number;
    accuracy?: number;
    faceVerified: boolean; faceVerificationMethod?: string; faceImageBase64?: string;
    faceSamplesBase64?: string[]; date?: string; skipFaceVerification?: boolean;
  }) => Promise<TeacherAttendanceRecord>;
  checkOutTeacher: (id: string, data: {
    teacherId: string; latitude: number; longitude: number;
    accuracy?: number;
    faceImageBase64?: string; faceSamplesBase64?: string[];
    skipFaceVerification?: boolean;
  }) => Promise<TeacherAttendanceRecord>;
  applyTeacherLeave: (data: Omit<TeacherLeaveApplication, 'id' | 'status' | 'createdAt'>) => Promise<TeacherLeaveApplication>;
  updateTeacherLeave: (id: string, data: Pick<TeacherLeaveApplication, 'teacherId' | 'startDate' | 'endDate' | 'reason'>) => Promise<TeacherLeaveApplication>;
  deleteTeacherLeave: (id: string, teacherId: string) => Promise<void>;
  reviewTeacherLeave: (id: string, status: 'approved' | 'rejected', adminNote?: string) => Promise<void>;
  addTeacherHoliday: (data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => Promise<TeacherHoliday>;
  updateTeacherHoliday: (id: string, data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => Promise<void>;
  deleteTeacherHoliday: (id: string) => Promise<void>;
  updateStudentSundayHoliday: (enabled: boolean) => Promise<void>;
  addStudentHoliday: (data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => Promise<TeacherHoliday>;
  updateStudentHoliday: (id: string, data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => Promise<void>;
  deleteStudentHoliday: (id: string) => Promise<void>;
  updateTeacherAttendanceSettings: (settings: TeacherAttendanceSettings) => Promise<void>;
  calculateTeacherPayroll: (month: string, year: number) => Promise<{
    month: string;
    year: number;
    workingDays: number;
    scheduledWorkingDays: number;
    daysInMonth: number;
    result: TeacherPayrollResult[];
  }>;
}

// ─── Seed data ───────────────────────────────────────────────────────────────
const today = new Date();
const todayStr = today.toISOString().split('T')[0];
const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const SEED_CLASSES = ['Class 1','Class 2','Class 3','Class 4','Class 5','Class 6','Class 7','Class 8','Class 9','Class 10'];
const SEED_SUBJECTS = ['Mathematics','Science','English','Hindi','Social Science','Sanskrit','Computer','Drawing','Physical Education','General Knowledge'];
const SEED_TEACHERS: Teacher[] = [
  { id: 't1', name: 'Rajesh Kumar', subject: 'Mathematics', mobileNumber: '9876543210', salary: 25000, username: 'teacher1', password: 'teacher123', joinDate: '2023-04-01', permissions: { addStudent: true, feeCollection: false, manageClasses: false, manageExams: false, manageResults: false, promoteStudents: false, sendFeeReminder: false, allowMarkEdit: false, reEnrollFace: false, facelessAttendance: false, uploadStudyMaterial: false, giveAssignment: false, manageClassRoutine: false } },
  { id: 't2', name: 'Priya Sharma', subject: 'Science', mobileNumber: '9876543211', salary: 22000, username: 'teacher2', password: 'teacher123', joinDate: '2023-06-01', permissions: { addStudent: false, feeCollection: true, manageClasses: false, manageExams: true, manageResults: true, promoteStudents: false, sendFeeReminder: false, allowMarkEdit: false, reEnrollFace: false, facelessAttendance: false, uploadStudyMaterial: false, giveAssignment: false, manageClassRoutine: false } },
];
const SEED_STUDENTS: Student[] = [
  { id: 's1', name: 'Arjun Singh', fatherName: 'Vikram Singh', motherName: 'Sunita Singh', mobileNumber: '9812345670', class: 'Class 5', rollNumber: '01', dateOfBirth: todayStr },
  { id: 's2', name: 'Priya Patel', fatherName: 'Ramesh Patel', motherName: 'Geeta Patel', mobileNumber: '9812345671', class: 'Class 5', rollNumber: '02', dateOfBirth: '2014-03-22' },
  { id: 's3', name: 'Rahul Verma', fatherName: 'Suresh Verma', motherName: 'Kavita Verma', mobileNumber: '9812345672', class: 'Class 6', rollNumber: '01', dateOfBirth: '2013-07-15' },
  { id: 's4', name: 'Ananya Gupta', fatherName: 'Deepak Gupta', motherName: 'Ritu Gupta', mobileNumber: '9812345673', class: 'Class 6', rollNumber: '02', dateOfBirth: '2013-11-30' },
];
const SEED_FEE_TYPES: FeeType[] = [
  { id: 'ft1', name: 'Monthly Fee', amount: 3500, description: 'Regular monthly tuition fee' },
  { id: 'ft2', name: 'Annual Fee', amount: 10000, description: 'Annual school fee' },
  { id: 'ft3', name: 'Exam Fee', amount: 500, description: 'Examination fee' },
  { id: 'ft4', name: 'Sports Fee', amount: 200, description: 'Sports and activities fee' },
  { id: 'ft5', name: 'Library Fee', amount: 150, description: 'Library membership fee' },
];
const SEED_EXAMS: Exam[] = [
  { id: 'e1', name: 'Mid Term Exam 2026', class: 'Class 5', subjects: ['Mathematics','Science','English','Hindi'], date: '2026-07-10', maxMarks: 100 },
  { id: 'e2', name: 'Unit Test 1', class: 'Class 6', subjects: ['Mathematics','Science'], date: '2026-07-12', maxMarks: 50 },
];
const SEED_FEE_RECORDS: FeeRecord[] = [
  { id: 'f1', studentId: 's1', studentName: 'Arjun Singh', class: 'Class 5', amount: 3500, date: todayStr, description: 'Monthly Fee - July 2026', feeTypeId: 'ft1', feeTypeName: 'Monthly Fee', collectedBy: 'Admin', receiptNumber: 'RCP00000001' },
  { id: 'f2', studentId: 's2', studentName: 'Priya Patel', class: 'Class 5', amount: 3500, date: todayStr, description: 'Monthly Fee - July 2026', feeTypeId: 'ft1', feeTypeName: 'Monthly Fee', collectedBy: 'Admin', receiptNumber: 'RCP00000002' },
];
const SEED_EXPENSES: Expense[] = [
  { id: 'ex1', description: 'Stationery Purchase', amount: 2500, date: todayStr, category: 'Supplies' },
  { id: 'ex2', description: 'Electricity Bill', amount: 5000, date: todayStr, category: 'Utilities' },
];
const SEED_RESULTS: ExamResult[] = [
  { id: 'r1', examId: 'e1', studentId: 's1', studentName: 'Arjun Singh', class: 'Class 5', rollNumber: '01', marks: { Mathematics: 85, Science: 78, English: 90, Hindi: 82 } },
  { id: 'r2', examId: 'e1', studentId: 's2', studentName: 'Priya Patel', class: 'Class 5', rollNumber: '02', marks: { Mathematics: 92, Science: 88, English: 95, Hindi: 89 } },
];
const SEED_SALARIES: SalaryRecord[] = [
  { id: 'sal1', teacherId: 't1', teacherName: 'Rajesh Kumar', month: monthNames[today.getMonth()], year: today.getFullYear(), amount: 25000, status: 'paid', paidDate: todayStr, receiptNumber: 'SAL00000001' },
  { id: 'sal2', teacherId: 't2', teacherName: 'Priya Sharma', month: monthNames[today.getMonth()], year: today.getFullYear(), amount: 22000, status: 'pending' },
];

const DEFAULT_STATE: AppState = {
  students: [], teachers: [], classes: [], sections: [], subjects: [], feeTypes: [],
  attendanceRecords: [], exams: [], examResults: [], feeRecords: [], expenses: [],
  salaryRecords: [], promotionRecords: [], markSubmissions: [], markAuditLog: [],
  inactivationRequests: [], classAbsentLimits: {}, alumni: [],
  teacherAttendanceRecords: [], teacherLeaves: [], teacherHolidays: [],
  studentAttendanceHolidaySettings: { sundayHoliday: true, holidays: [] },
  teacherAttendanceSettings: {
    schoolLatitude: null, schoolLongitude: null, radiusMeters: 500,
    checkInStart: '08:00', checkInEnd: '09:30', checkOutStart: '15:00', checkOutEnd: '18:00',
    requireFaceVerification: true, allowLateCheckIn: false, sundayHoliday: true, workingDaysPerMonth: 26, lateGraceMinutes: 0,
    lateDeductionAmount: 0, deductionType: 'daily_rate',
  },
  documentBranding: {
    logoDataUrl: null,
    signatureDataUrl: null,
    principalSignatureDataUrl: null,
    teacherSignatureDataUrl: null,
    examInChargeSignatureDataUrl: null,
  },
};

// ─── API helpers ──────────────────────────────────────────────────────────────
let receiptCounter = 1;
const genId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const genReceiptNumber = (prefix = 'RCP') => `${prefix}${String(receiptCounter++).padStart(8, '0')}`;

async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}/api${path}`, init);
  if (!res.ok) {
    let detail = '';
    try {
      const errorBody = await res.json() as { error?: string };
      detail = errorBody.error ? ` — ${errorBody.error}` : '';
    } catch {
      // Keep the status-only error when the server response is not JSON.
    }
    throw new Error(`GET /api${path} failed: ${res.status}${detail}`);
  }
  return res.json();
}

// Full /api/bootstrap payloads can be several megabytes (students + photos +
// attendance + finance) and take 6-20s on mobile networks. Offline detection is
// handled first by the tiny /api/db-connections/active reachability probe, so
// once the server is confirmed reachable we give /api/bootstrap a generous
// timeout instead of aborting valid downloads at 6.5s.
const BOOTSTRAP_TIMEOUT_MS = 45_000;
const BOOTSTRAP_CACHED_TIMEOUT_MS = 45_000;
const BOOTSTRAP_RETRY_DELAYS_MS = [500, 1_500, 3_000];
const API_MUTATION_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = API_MUTATION_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

const BOOTSTRAP_ATTENDANCE_WINDOW_DAYS = 120;
const FULL_SYNC_MAX_AGE_MS = 4 * 60 * 60_000;
const COLD_START_INCREMENTAL_MAX_AGE_MS = 45 * 60_000;

function getAttendanceWindowFromDate(days = BOOTSTRAP_ATTENDANCE_WINDOW_DAYS): string {
  const d = new Date(Date.now() - days * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function mergeById<T extends { id: string }>(prev: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return prev;
  if (prev.length === 0) return incoming;
  const byId = new Map<string, T>();
  for (const item of prev) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values());
}

async function loadBootstrapWithRetry<T>(fastFail = false, path = '/bootstrap'): Promise<T> {
  let lastError: unknown;
  const maxAttempts = fastFail ? 2 : BOOTSTRAP_RETRY_DELAYS_MS.length + 1;
  const timeoutMs = fastFail ? BOOTSTRAP_CACHED_TIMEOUT_MS : BOOTSTRAP_TIMEOUT_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      return await apiGet<T>(path, { signal: controller.signal });
    } catch (error) {
      lastError = error;
      // When the device is completely offline (airplane mode / data off), Android
      // fails DNS/socket immediately (< 1.5s). Do not sleep and retry for 60s —
      // fail fast so the offline banner and local mode activate immediately.
      const elapsed = Date.now() - startedAt;
      if (elapsed < 1_500 && isOfflineNetworkError(error)) {
        break;
      }
      if (attempt < maxAttempts - 1) {
        await new Promise(resolve => setTimeout(resolve, BOOTSTRAP_RETRY_DELAYS_MS[attempt]));
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Could not load school data');
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetchWithTimeout(`${getApiBase()}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const errorBody = await res.json() as { error?: string };
      detail = errorBody.error ? ` — ${errorBody.error}` : '';
    } catch {
      // Keep the status-only error when the server response is not JSON.
    }
    throw new Error(`POST /api${path} failed: ${res.status}${detail}`);
  }
  return res.json();
}

async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const res = await fetchWithTimeout(`${getApiBase()}/api${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = "";
    try {
      const errorBody = await res.json() as { error?: string };
      detail = errorBody.error ? ` — ${errorBody.error}` : "";
    } catch {
      // Keep the status-only error when the server response is not JSON.
    }
    throw new Error(`PUT /api${path} failed: ${res.status}${detail}`);
  }
  return res.json();
}

async function authenticatedApiJson<T>(
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>,
  path: string,
  method: 'GET' | 'POST' | 'PUT',
  body?: unknown,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_MUTATION_TIMEOUT_MS);
  try {
    const res = await authenticatedFetch(path, {
      method,
      signal: controller.signal,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const errorBody = await res.json() as { error?: string };
        detail = errorBody.error ? ` — ${errorBody.error}` : '';
      } catch {
        // Keep the status-only error when the server response is not JSON.
      }
      throw new Error(`${method} /api${path} failed: ${res.status}${detail}`);
    }
    return res.json() as Promise<T>;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function apiDelete<T = void>(path: string, allowNotFound = true): Promise<T> {
  const res = await fetchWithTimeout(`${getApiBase()}/api${path}`, { method: 'DELETE' });
  if (!res.ok && !(allowNotFound && res.status === 404)) {
    let detail = '';
    try {
      const errorBody = await res.json() as { error?: string };
      detail = errorBody.error ? ` — ${errorBody.error}` : '';
    } catch {
      // Keep the status-only error when the server response is not JSON.
    }
    throw new Error(`DELETE /api${path} failed: ${res.status}${detail}`);
  }
  if (res.status === 404 || res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ─── Row → App type mappers (db uses snake_case columns) ─────────────────────
function mapStudent(r: any): Student {
  return {
    id: r.id, name: r.name, fatherName: r.fatherName ?? r.father_name ?? '',
    motherName: r.motherName ?? r.mother_name ?? '', mobileNumber: r.mobileNumber ?? r.mobile_number ?? '',
    class: r.class, section: r.section ?? undefined, admissionNo: r.admissionNo ?? r.admission_no ?? undefined,
    rollNumber: r.rollNumber ?? r.roll_number ?? '', dateOfBirth: r.dateOfBirth ?? r.date_of_birth ?? '',
    address: r.address ?? undefined, photo: r.photo ?? undefined,
    gender: r.gender ?? undefined, caste: r.caste ?? undefined,
    annualFee: r.annualFee ?? r.annual_fee ?? undefined,
    discountType: (r.discountType ?? r.discount_type) as any ?? undefined,
    discountValue: r.discountValue ?? r.discount_value ?? undefined,
    status: (r.status ?? 'active') as 'active' | 'inactive' | 'graduated',
  };
}

function mapTeacher(r: any): Teacher {
  return {
    id: r.id, name: r.name, subject: r.subject,
    mobileNumber: r.mobileNumber ?? r.mobile_number ?? '', salary: r.salary ?? 0,
    username: r.username, password: r.password, joinDate: r.joinDate ?? r.join_date ?? '',
    photo: r.photo ?? undefined,
    permissions: {
      addStudent: false,
      feeCollection: false,
      manageClasses: false,
      manageExams: false,
      manageResults: false,
      promoteStudents: false,
      sendFeeReminder: false,
      allowMarkEdit: false,
      reEnrollFace: false,
      facelessAttendance: false,
      uploadStudyMaterial: false,
      giveAssignment: false,
      manageClassRoutine: false,
      ...(r.permissions ?? {}),
    },
  };
}

function mapFeeType(r: any): FeeType {
  return { id: r.id, name: r.name, amount: r.amount, description: r.description ?? '', category: r.category ?? undefined };
}

function mapAttendance(r: any): AttendanceRecord {
  return {
    id: r.id, studentId: r.studentId ?? r.student_id, studentName: r.studentName ?? r.student_name ?? '',
    class: r.class, date: r.date,
    // Older records used "leave"; display them with the new Holiday label.
    // Inactive is a report-only attendance status for days a student was inactive.
    status: r.status === 'leave' ? 'holiday' : r.status,
    takenBy: r.takenBy ?? r.taken_by ?? '',
  };
}

function mapExam(r: any): Exam {
  const cs = r.classSubjects ?? r.class_subjects;
  return {
    id: r.id, name: r.name, class: r.class,
    subjects: Array.isArray(r.subjects) ? r.subjects : [],
    subjectSchedule: r.subjectSchedule ?? r.subject_schedule ?? undefined,
    classSubjects: Array.isArray(cs)
      ? cs.map((assignment: any) => ({
          ...assignment,
          subjectSchedule: assignment.subjectSchedule ?? assignment.subjectSchedules,
        }))
      : undefined,
    date: r.date, maxMarks: r.maxMarks ?? r.max_marks ?? 100,
  };
}

function mapExamResult(r: any): ExamResult {
  return {
    id: r.id, examId: r.examId ?? r.exam_id, studentId: r.studentId ?? r.student_id,
    studentName: r.studentName ?? r.student_name ?? '', class: r.class,
    rollNumber: r.rollNumber ?? r.roll_number ?? '',
    marks: typeof r.marks === 'object' ? r.marks : {},
  };
}

function mapFeeRecord(r: any): FeeRecord {
  return {
    id: r.id, studentId: r.studentId ?? r.student_id, studentName: r.studentName ?? r.student_name ?? '',
    class: r.class, amount: r.amount, date: r.date, description: r.description ?? '',
    feeTypeId: r.feeTypeId ?? r.fee_type_id ?? undefined, feeTypeName: r.feeTypeName ?? r.fee_type_name ?? undefined,
    collectedBy: r.collectedBy ?? r.collected_by ?? '', receiptNumber: r.receiptNumber ?? r.receipt_number ?? undefined,
    paymentMethod: r.paymentMethod ?? r.payment_method ?? undefined,
    feeCategory: (r.feeCategory ?? r.fee_category) as any ?? undefined,
    discountApplied: r.discountApplied ?? r.discount_applied ?? undefined,
  };
}

function mapExpense(r: any): Expense {
  return { id: r.id, description: r.description, amount: r.amount, date: r.date, category: r.category };
}

function mapSalary(r: any): SalaryRecord {
  return {
    id: r.id, teacherId: r.teacherId ?? r.teacher_id, teacherName: r.teacherName ?? r.teacher_name ?? '',
    month: r.month, year: r.year, amount: r.amount, status: r.status,
    paidDate: r.paidDate ?? r.paid_date ?? undefined, receiptNumber: r.receiptNumber ?? r.receipt_number ?? undefined,
  };
}

function mapPromotion(r: any): PromotionRecord {
  return {
    id: r.id, studentId: r.studentId ?? r.student_id, studentName: r.studentName ?? r.student_name ?? '',
    fromClass: r.fromClass ?? r.from_class ?? '', toClass: r.toClass ?? r.to_class ?? '',
    promotedBy: r.promotedBy ?? r.promoted_by ?? '', promotedAt: r.promotedAt ?? r.promoted_at ?? '',
  };
}

function mapInactivationRequest(r: any): InactivationRequest {
  return {
    id: r.id,
    studentId: r.studentId ?? r.student_id,
    studentName: r.studentName ?? r.student_name ?? '',
    studentClass: r.studentClass ?? r.student_class ?? '',
    teacherId: r.teacherId ?? r.teacher_id,
    teacherName: r.teacherName ?? r.teacher_name ?? '',
    reason: r.reason ?? '',
    documentBase64: r.documentBase64 ?? r.document_base64 ?? undefined,
    hasDocument: r.hasDocument ?? Boolean(r.documentBase64 ?? r.document_base64),
    documentName: r.documentName ?? r.document_name ?? undefined,
    documentMimeType: r.documentMimeType ?? r.document_mime_type ?? undefined,
    status: r.status ?? 'pending',
    adminNote: r.adminNote ?? r.admin_note ?? undefined,
    createdAt: r.createdAt ?? r.created_at ?? '',
    reviewedAt: r.reviewedAt ?? r.reviewed_at ?? undefined,
  };
}

function mapTeacherAttendance(r: any): TeacherAttendanceRecord {
  return {
    id: r.id,
    teacherId: r.teacherId ?? r.teacher_id,
    teacherName: r.teacherName ?? r.teacher_name ?? '',
    date: r.date,
    status: r.status ?? 'present',
    checkInAt: r.checkInAt ?? r.check_in_at ?? undefined,
    checkOutAt: r.checkOutAt ?? r.check_out_at ?? undefined,
    checkOutMethod: r.checkOutMethod ?? r.check_out_method ?? undefined,
    autoCheckoutEnabled: r.autoCheckoutEnabled === true || r.auto_checkout_enabled === true,
    checkInLatitude: r.checkInLatitude ?? r.check_in_latitude ?? undefined,
    checkInLongitude: r.checkInLongitude ?? r.check_in_longitude ?? undefined,
    checkOutLatitude: r.checkOutLatitude ?? r.check_out_latitude ?? undefined,
    checkOutLongitude: r.checkOutLongitude ?? r.check_out_longitude ?? undefined,
    distanceFromSchool: r.distanceFromSchool ?? r.distance_from_school ?? undefined,
    faceVerified: r.faceVerified === true || r.faceVerified === 'true',
    faceVerificationMethod: r.faceVerificationMethod ?? r.face_verification_method ?? undefined,
    note: r.note ?? undefined,
  };
}

function mapTeacherLeave(r: any): TeacherLeaveApplication {
  return {
    id: r.id,
    teacherId: r.teacherId ?? r.teacher_id,
    teacherName: r.teacherName ?? r.teacher_name ?? '',
    startDate: r.startDate ?? r.start_date,
    endDate: r.endDate ?? r.end_date,
    reason: r.reason ?? '',
    status: r.status ?? 'pending',
    adminNote: r.adminNote ?? r.admin_note ?? undefined,
    reviewedAt: r.reviewedAt ?? r.reviewed_at ?? undefined,
    createdAt: r.createdAt ?? r.created_at ?? '',
  };
}

function mapTeacherHoliday(r: any): TeacherHoliday {
  return { id: r.id, date: r.date, name: r.name, createdAt: r.createdAt ?? r.created_at ?? undefined };
}

// ─── Seed helpers ─────────────────────────────────────────────────────────────
async function seedAllData() {
  try {
    await Promise.allSettled(SEED_CLASSES.map(name => apiPost('/classes', { name })));
    await Promise.allSettled(SEED_SUBJECTS.map(name => apiPost('/subjects', { name })));
    await Promise.allSettled(SEED_TEACHERS.map(t => apiPost('/teachers', t)));
    await Promise.allSettled(SEED_STUDENTS.map(s => apiPost('/students', s)));
    await Promise.allSettled(SEED_FEE_TYPES.map(f => apiPost('/fee-types', f)));
    await Promise.allSettled(SEED_EXAMS.map(e => apiPost('/exams', e)));
    await Promise.allSettled(SEED_FEE_RECORDS.map(f => apiPost('/fee-records', f)));
    await Promise.allSettled(SEED_EXPENSES.map(e => apiPost('/expenses', e)));
    await Promise.allSettled(SEED_SALARIES.map(s => apiPost('/salary-records', s)));
    await apiPost('/exam-results/bulk', SEED_RESULTS);
  } catch {
    // Seed errors are non-fatal
  }
}

// ─── Context ──────────────────────────────────────────────────────────────────
const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(DEFAULT_STATE);
  const stateRef = React.useRef<AppState>(state);
  stateRef.current = state;
  const [isOffline, setIsOffline] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const loadedRef = React.useRef(false);
  const cacheHydratedRef = React.useRef(false);
  const hasCachedDataRef = React.useRef(false);
  const hasLoadedRealDataRef = React.useRef(false);
  const lastServerTimeRef = React.useRef<string | null>(null);
  const lastFullSyncAtRef = React.useRef<number>(0);
  const isOfflineRef = React.useRef(false);
  const pendingSyncCountRef = React.useRef(0);
  const loadInFlightRef = React.useRef<Promise<boolean> | null>(null);
  const syncInFlightRef = React.useRef<Promise<boolean> | null>(null);
  const flushInFlightRef = React.useRef<Promise<{ online: boolean; syncedCount: number; remainingCount: number }> | null>(null);
  const { user, authenticatedFetch } = useAuth();
  const { isSetupComplete } = useDbSetup();

  const updateOfflineStatus = React.useCallback((offline: boolean) => {
    isOfflineRef.current = offline;
    setIsOffline(offline);
  }, []);

  const flushPendingMutations = React.useCallback(async () => {
    if (flushInFlightRef.current) return flushInFlightRef.current;

    const run = (async () => {
      const authToken = await AsyncStorage.getItem(AUTH_TOKEN_KEY).catch(() => null);
      const result = await flushOfflineQueue({
        apiBase: getApiBase(),
        authToken,
      });
      pendingSyncCountRef.current = result.remainingCount;
      setPendingSyncCount(result.remainingCount);
      if (!result.online) {
        updateOfflineStatus(true);
      }
      return result;
    })().finally(() => {
      flushInFlightRef.current = null;
    });

    flushInFlightRef.current = run;
    return run;
  }, [updateOfflineStatus]);

  const queueOfflineWrite = React.useCallback(async (
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    options?: { allowNotFound?: boolean; requiresAuth?: boolean },
  ) => {
    hasLoadedRealDataRef.current = true;
    const nextQueue = await enqueueOfflineMutation({
      method,
      path,
      ...(body !== undefined ? { body } : {}),
      allowNotFound: options?.allowNotFound,
      requiresAuth: options?.requiresAuth,
    });
    pendingSyncCountRef.current = nextQueue.length;
    setPendingSyncCount(nextQueue.length);
  }, []);

  const queuedPost = React.useCallback(async <T = any>(
    path: string,
    body: unknown,
    options?: { requiresAuth?: boolean },
  ): Promise<{ queued: boolean; data?: T }> => {
    // Save locally right away when already offline or when earlier writes are queued
    // so working offline is instant and preserves strict FIFO ordering.
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('POST', path, body, options);
      return { queued: true };
    }
    try {
      const data = await apiPost<T>(path, body);
      updateOfflineStatus(false);
      return { queued: false, data };
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        await queueOfflineWrite('POST', path, body, options);
        return { queued: true };
      }
      throw error;
    }
  }, [queueOfflineWrite, updateOfflineStatus]);

  const queuedPut = React.useCallback(async <T = any>(
    path: string,
    body: unknown,
    options?: { requiresAuth?: boolean },
  ): Promise<{ queued: boolean; data?: T }> => {
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('PUT', path, body, options);
      return { queued: true };
    }
    try {
      const data = await apiPut<T>(path, body);
      updateOfflineStatus(false);
      return { queued: false, data };
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        await queueOfflineWrite('PUT', path, body, options);
        return { queued: true };
      }
      throw error;
    }
  }, [queueOfflineWrite, updateOfflineStatus]);

  const queuedDelete = React.useCallback(async <T = void>(
    path: string,
    allowNotFound = true,
    options?: { requiresAuth?: boolean },
  ): Promise<{ queued: boolean; data?: T }> => {
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('DELETE', path, undefined, { allowNotFound, ...options });
      return { queued: true };
    }
    try {
      const data = await apiDelete<T>(path, allowNotFound);
      updateOfflineStatus(false);
      return { queued: false, data };
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        await queueOfflineWrite('DELETE', path, undefined, { allowNotFound, ...options });
        return { queued: true };
      }
      throw error;
    }
  }, [queueOfflineWrite, updateOfflineStatus]);

  const loadAllData = React.useCallback(async (): Promise<boolean> => {
    try {
      // Always replay pending local writes BEFORE reading canonical server data
      // so unsynced offline changes are never overwritten by stale server snapshots.
      const flushResult = await flushPendingMutations();
      if (!flushResult.online || flushResult.remainingCount > 0) {
        updateOfflineStatus(true);
        return false;
      }

      // Fast-fail reachability probe (<100ms when airplane mode / data is off)
      // before starting the large /api/bootstrap download.
      if (flushResult.syncedCount === 0) {
        const reachable = await checkServerReachable(getApiBase());
        if (!reachable) {
          updateOfflineStatus(true);
          return false;
        }
      }

      const applyBootstrap = (data: any, isIncremental: boolean) => {
        const prev = stateRef.current;
        const {
          classes = [], sections = [], students = [], teachers = [], subjects = [],
          feeTypes = [], attendance = [], exams = [], results = [], fees = [],
          expenses = [], salaries = [], promotions = [], markSubmissions = [],
          markAuditLog = [], inactivationRequests = [], classAbsentLimits = {},
          documentBranding, documentBrandingUnchanged = false, alumni = [],
          teacherAttendance = [], teacherLeaves = [], teacherHolidays = [],
          teacherAttendanceSettings = DEFAULT_STATE.teacherAttendanceSettings,
          studentAttendanceHolidaySettings = DEFAULT_STATE.studentAttendanceHolidaySettings,
        } = data;

        const mappedStudents = students.map(mapStudent);
        const mappedTeachers = teachers.map(mapTeacher);
        const mappedFeeTypes = feeTypes.map(mapFeeType);
        const mappedAttendance = attendance.map(mapAttendance);
        const mappedExams = exams.map(mapExam);
        const mappedResults = results.map(mapExamResult);
        const mappedFees = fees.map(mapFeeRecord);
        const mappedExpenses = expenses.map(mapExpense);
        const mappedSalaries = salaries.map(mapSalary);
        const mappedPromotions = promotions.map(mapPromotion);
        const mappedInactivation = inactivationRequests.map(mapInactivationRequest);
        const mappedTeacherAttendance = teacherAttendance.map(mapTeacherAttendance);
        const mappedTeacherLeaves = teacherLeaves.map(mapTeacherLeave);

        const nextState: AppState = {
          classes: classes.sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })),
          sections,
          students: isIncremental ? mergeById(prev.students, mappedStudents) : mappedStudents,
          teachers: isIncremental ? mergeById(prev.teachers, mappedTeachers) : mappedTeachers,
          subjects,
          feeTypes: isIncremental ? mergeById(prev.feeTypes, mappedFeeTypes) : mappedFeeTypes,
          attendanceRecords: isIncremental ? mergeById(prev.attendanceRecords, mappedAttendance) : mappedAttendance,
          exams: isIncremental ? mergeById(prev.exams, mappedExams) : mappedExams,
          examResults: isIncremental ? mergeById(prev.examResults, mappedResults) : mappedResults,
          feeRecords: isIncremental ? mergeById(prev.feeRecords, mappedFees) : mappedFees,
          expenses: isIncremental ? mergeById(prev.expenses, mappedExpenses) : mappedExpenses,
          salaryRecords: isIncremental ? mergeById(prev.salaryRecords, mappedSalaries) : mappedSalaries,
          promotionRecords: isIncremental ? mergeById(prev.promotionRecords, mappedPromotions) : mappedPromotions,
          markSubmissions: isIncremental ? mergeById(prev.markSubmissions, markSubmissions) : markSubmissions,
          markAuditLog: isIncremental ? mergeById(prev.markAuditLog, markAuditLog) : markAuditLog,
          inactivationRequests: isIncremental ? mergeById(prev.inactivationRequests, mappedInactivation) : mappedInactivation,
          classAbsentLimits,
          documentBranding: documentBrandingUnchanged
            ? prev.documentBranding
            : (documentBranding ?? DEFAULT_STATE.documentBranding),
          alumni: isIncremental ? mergeById(prev.alumni, alumni) : alumni,
          teacherAttendanceRecords: isIncremental ? mergeById(prev.teacherAttendanceRecords, mappedTeacherAttendance) : mappedTeacherAttendance,
          teacherLeaves: isIncremental ? mergeById(prev.teacherLeaves, mappedTeacherLeaves) : mappedTeacherLeaves,
          teacherHolidays: teacherHolidays.map(mapTeacherHoliday),
          studentAttendanceHolidaySettings: {
            sundayHoliday: studentAttendanceHolidaySettings.sundayHoliday !== false,
            holidays: (studentAttendanceHolidaySettings.holidays ?? []).map(mapTeacherHoliday),
          },
          teacherAttendanceSettings,
        };
        const syncedAt = typeof data.serverTime === 'string' && data.serverTime
          ? data.serverTime
          : new Date().toISOString();
        lastServerTimeRef.current = syncedAt;
        if (!isIncremental) {
          lastFullSyncAtRef.current = Date.now();
        }
        stateRef.current = nextState;
        setState(nextState);
        updateOfflineStatus(false);
        setLastSyncedAt(syncedAt);
        hasCachedDataRef.current = true;
        hasLoadedRealDataRef.current = true;
        cacheHydratedRef.current = true;
        void saveCachedAppState(nextState, syncedAt, { allowEmpty: true });
      };

      const attendanceFromDate = getAttendanceWindowFromDate();
      const canUseIncremental =
        hasCachedDataRef.current &&
        hasLoadedRealDataRef.current &&
        Boolean(lastServerTimeRef.current) &&
        Date.now() - lastFullSyncAtRef.current < FULL_SYNC_MAX_AGE_MS;

      let bootstrapPath = `/bootstrap?attendanceFromDate=${encodeURIComponent(attendanceFromDate)}`;
      if (canUseIncremental && lastServerTimeRef.current) {
        const sinceMs = Date.parse(lastServerTimeRef.current);
        const safeSince = Number.isFinite(sinceMs)
          ? new Date(Math.max(0, sinceMs - 5_000)).toISOString()
          : lastServerTimeRef.current;
        bootstrapPath += `&since=${encodeURIComponent(safeSince)}`;
      }

      const initialData = await loadBootstrapWithRetry<any>(hasCachedDataRef.current, bootstrapPath);
      const isIncrementalResponse = canUseIncremental && initialData?.incremental === true;
      const isEmpty = !isIncrementalResponse
        && initialData.classes.length === 0
        && initialData.students.length === 0
        && initialData.teachers.length === 0;
      if (isEmpty) {
        await seedAllData();
        const fullPath = `/bootstrap?attendanceFromDate=${encodeURIComponent(attendanceFromDate)}`;
        applyBootstrap(await loadBootstrapWithRetry<any>(false, fullPath), false);
      } else {
        applyBootstrap(initialData, isIncrementalResponse);
      }
      return true;
    } catch (err) {
      // Any bootstrap failure (network drop, DNS failure, timeout, 5xx) means
      // the server is unreachable -> switch into Offline Mode immediately.
      const msg = err instanceof Error ? err.message : String(err);
      if (!/failed:\s*4\d\d\b/i.test(msg)) {
        updateOfflineStatus(true);
      }
      console.error('[AppContext] Failed to load from API:', err);
      return false;
    }
  }, [flushPendingMutations, updateOfflineStatus]);

  const refreshAllData = React.useCallback(async (): Promise<boolean> => {
    // AppState can emit "active" more than once while the app is starting.
    // Share the same request instead of overwriting state with competing
    // bootstrap responses.
    if (loadInFlightRef.current) return loadInFlightRef.current;

    const request = loadAllData().finally(() => {
      loadInFlightRef.current = null;
    });
    loadInFlightRef.current = request;
    return request;
  }, [loadAllData]);

  const syncPendingChanges = React.useCallback(async (): Promise<boolean> => {
    if (!user || isSetupComplete !== true) return false;
    if (syncInFlightRef.current) return syncInFlightRef.current;
    setIsSyncing(true);
    const run = (async () => {
      try {
        const ok = await refreshAllData();
        if (ok) loadedRef.current = true;
        return ok;
      } finally {
        syncInFlightRef.current = null;
        setIsSyncing(false);
      }
    })();
    syncInFlightRef.current = run;
    return run;
  }, [isSetupComplete, refreshAllData, user]);

  const reportConnectivity = React.useCallback((online: boolean) => {
    if (!online) {
      if (!isOfflineRef.current) updateOfflineStatus(true);
      return;
    }
    if (isOfflineRef.current || pendingSyncCountRef.current > 0 || !loadedRef.current) {
      void syncPendingChanges();
    }
  }, [syncPendingChanges, updateOfflineStatus]);

  React.useEffect(() => {
    // Do not load school data until a valid session and a configured database
    // are available. Clear the old user's in-memory data on logout so a later
    // login always starts from a fresh server snapshot.
    if (!user || user.role === 'student' || isSetupComplete !== true) {
      loadedRef.current = false;
      cacheHydratedRef.current = false;
      hasCachedDataRef.current = false;
      hasLoadedRealDataRef.current = false;
      lastServerTimeRef.current = null;
      lastFullSyncAtRef.current = 0;
      if (!user) {
        setState(DEFAULT_STATE);
        updateOfflineStatus(false);
        setPendingSyncCount(0);
        pendingSyncCountRef.current = 0;
        setLastSyncedAt(null);
      }
      return;
    }

    let disposed = false;
    let lastForegroundRefreshAt = 0;
    const FOREGROUND_REFRESH_COOLDOWN_MS = 3 * 60_000;

    const refreshIfNeeded = () => {
      const now = Date.now();
      if (
        loadedRef.current &&
        !isOfflineRef.current &&
        pendingSyncCountRef.current === 0 &&
        now - lastForegroundRefreshAt < FOREGROUND_REFRESH_COOLDOWN_MS
      ) {
        return;
      }
      lastForegroundRefreshAt = now;
      void refreshAllData().then(success => {
        if (!success && !disposed) loadedRef.current = false;
      });
    };

    const hydrateAndRefresh = async () => {
      try {
        const [cached, queue] = await Promise.all([
          loadCachedAppState<AppState>(DEFAULT_STATE),
          loadOfflineQueue(),
        ]);
        if (disposed) return;

        pendingSyncCountRef.current = queue.length;
        setPendingSyncCount(queue.length);

        if (cached) {
          hasCachedDataRef.current = true;
          if (!hasLoadedRealDataRef.current) {
            hasLoadedRealDataRef.current = true;
            stateRef.current = cached.state;
            setState(cached.state);
            setLastSyncedAt(cached.meta.lastSyncedAt);
            const cachedMs = cached.meta.lastSyncedAt ? Date.parse(cached.meta.lastSyncedAt) : NaN;
            if (
              Number.isFinite(cachedMs) &&
              Date.now() - cachedMs >= 0 &&
              Date.now() - cachedMs < COLD_START_INCREMENTAL_MAX_AGE_MS
            ) {
              lastServerTimeRef.current = cached.meta.lastSyncedAt;
              lastFullSyncAtRef.current = cachedMs;
            }
          }
        }
        cacheHydratedRef.current = true;
      } catch (err) {
        console.warn('[AppContext] Failed to hydrate offline cache:', err);
        cacheHydratedRef.current = true;
      }

      if (disposed) return;

      if (!loadedRef.current) {
        lastForegroundRefreshAt = Date.now();
        const success = await refreshAllData();
        if (!disposed) {
          loadedRef.current = success;
        }
      }
    };

    void hydrateAndRefresh();

    const subscription = NativeAppState.addEventListener('change', nextState => {
      if (nextState === 'active') refreshIfNeeded();
    });

    return () => {
      disposed = true;
      subscription.remove();
    };
  }, [isSetupComplete, refreshAllData, updateOfflineStatus, user]);

  // Persist local state snapshot to device storage whenever real data changes
  // so offline viewing and offline edits survive app kills and restarts.
  // Never overwrite a valid cache with empty initial DEFAULT_STATE.
  useEffect(() => {
    if (!user || user.role === 'student' || isSetupComplete !== true || !cacheHydratedRef.current) return;
    if (!hasLoadedRealDataRef.current && !hasMeaningfulAppState(state)) return;
    hasLoadedRealDataRef.current = true;
    const timer = setTimeout(() => {
      void saveCachedAppState(state);
    }, 200);
    return () => clearTimeout(timer);
  }, [isSetupComplete, state, user]);

  // Monitor connectivity continuously:
  // - Offline or pending changes: poll every 6s and auto-sync to Supabase on reconnect.
  // - Online: lightweight check every 20s so turning off internet while in-app switches
  //   into Offline Mode automatically.
  useEffect(() => {
    if (!user || isSetupComplete !== true) return;

    let cancelled = false;
    let checking = false;

    const checkConnectivity = async () => {
      if (cancelled || checking) return;
      if (
        !isOfflineRef.current &&
        pendingSyncCountRef.current === 0 &&
        NativeAppState.currentState &&
        NativeAppState.currentState !== 'active'
      ) {
        return;
      }
      checking = true;
      try {
        const reachable = await checkServerReachable(getApiBase());
        if (cancelled) return;
        if (reachable) {
          if (isOfflineRef.current || pendingSyncCountRef.current > 0 || !loadedRef.current) {
            await syncPendingChanges();
          }
        } else {
          updateOfflineStatus(true);
        }
      } finally {
        checking = false;
      }
    };

    const intervalMs = isOffline || pendingSyncCount > 0 ? 8_000 : 120_000;
    const pollInterval = setInterval(() => {
      void checkConnectivity();
    }, intervalMs);

    const handleWebOnline = () => {
      void checkConnectivity();
    };
    const handleWebOffline = () => {
      updateOfflineStatus(true);
    };

    const hasWindowEvents =
      Platform.OS === 'web'
      && typeof window !== 'undefined'
      && typeof window.addEventListener === 'function';

    if (hasWindowEvents) {
      window.addEventListener('online', handleWebOnline);
      window.addEventListener('offline', handleWebOffline);
    }

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
      if (hasWindowEvents) {
        window.removeEventListener('online', handleWebOnline);
        window.removeEventListener('offline', handleWebOffline);
      }
    };
  }, [isOffline, isSetupComplete, pendingSyncCount, syncPendingChanges, updateOfflineStatus, user]);

  // ── Students ──
  const addStudent = useCallback(async (s: Omit<Student, 'id'>): Promise<Student> => {
    const ns: Student = { ...s, id: genId() };
    setState(prev => ({ ...prev, students: [...prev.students, ns] }));
    try {
      const result = await queuedPost<any>('/students', ns);
      if (result.queued) return ns;
      const saved = mapStudent(result.data);
      setState(prev => ({
        ...prev,
        students: prev.students.map(x => x.id === ns.id ? saved : x),
      }));
      return saved;
    } catch (error) {
      // Do not leave a fake optimistic student on the dashboard when the API
      // or database explicitly rejected the write (e.g., validation error).
      setState(prev => ({ ...prev, students: prev.students.filter(x => x.id !== ns.id) }));
      throw error;
    }
  }, [queuedPost]);

  const updateStudent = useCallback(async (id: string, s: Partial<Student>) => {
    setState(prev => ({ ...prev, students: prev.students.map(x => x.id === id ? { ...x, ...s } : x) }));
    const result = await queuedPut<any>(`/students/${id}`, s);
    if (!result.queued && result.data) {
      const saved = mapStudent(result.data);
      setState(prev => ({
        ...prev,
        students: prev.students.map(x => x.id === id ? saved : x),
      }));
    }
  }, [queuedPut]);

  const deleteStudent = useCallback((id: string) => {
    setState(prev => ({ ...prev, students: prev.students.filter(x => x.id !== id) }));
    void queuedDelete(`/students/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Teachers ──
  const addTeacher = useCallback(async (t: Omit<Teacher, 'id'>): Promise<Teacher> => {
    const nt: Teacher = { ...t, id: genId() };
    setState(prev => ({ ...prev, teachers: [...prev.teachers, nt] }));
    const postPayload: Teacher = {
      ...nt,
      permissions: {
        ...nt.permissions,
        facelessAttendance: false,
        uploadStudyMaterial: false,
        giveAssignment: false,
        manageClassRoutine: false,
      },
    };
    try {
      const result = await queuedPost<any>('/teachers', postPayload);
      if (result.queued) return nt;
      const saved = mapTeacher(result.data);
      setState(prev => ({ ...prev, teachers: prev.teachers.map(x => x.id === nt.id ? saved : x) }));
      return saved;
    } catch (error) {
      setState(prev => ({ ...prev, teachers: prev.teachers.filter(x => x.id !== nt.id) }));
      throw error;
    }
  }, [queuedPost]);

  const updateTeacher = useCallback(async (id: string, t: Partial<Teacher>): Promise<Teacher> => {
    const changes: Record<string, unknown> = { ...t };
    if (t.permissions) {
      const permissions = { ...t.permissions };
      delete (permissions as Partial<Teacher['permissions']>).facelessAttendance;
      delete (permissions as Partial<Teacher['permissions']>).uploadStudyMaterial;
      delete (permissions as Partial<Teacher['permissions']>).giveAssignment;
      delete (permissions as Partial<Teacher['permissions']>).manageClassRoutine;
      changes.permissions = permissions;
    }
    const result = await queuedPut<any>(`/teachers/${id}`, changes);
    if (result.queued) {
      let optimistic: Teacher | undefined;
      setState(prev => {
        const nextTeachers = prev.teachers.map(x => {
          if (x.id !== id) return x;
          optimistic = {
            ...x,
            ...t,
            permissions: t.permissions ? { ...x.permissions, ...t.permissions } : x.permissions,
          };
          return optimistic;
        });
        return { ...prev, teachers: nextTeachers };
      });
      return optimistic ?? ({ id, ...t } as Teacher);
    }
    const updated = mapTeacher(result.data);
    setState(prev => ({ ...prev, teachers: prev.teachers.map(x => x.id === id ? updated : x) }));
    return updated;
  }, [queuedPut]);

  const setTeacherFacelessAttendancePermission = useCallback(async (teacherId: string, enabled: boolean) => {
    await authenticatedApiJson<{ teacherId: string; enabled: boolean }>(
      authenticatedFetch,
      `/teachers/${encodeURIComponent(teacherId)}/faceless-attendance-permission`,
      'PUT',
      { enabled },
    );
    setState(prev => ({
      ...prev,
      teachers: prev.teachers.map(teacher => teacher.id === teacherId
        ? { ...teacher, permissions: { ...teacher.permissions, facelessAttendance: enabled } }
        : teacher),
    }));
  }, [authenticatedFetch]);

  const setTeacherStudyMaterialPermission = useCallback(async (teacherId: string, enabled: boolean) => {
    await authenticatedApiJson<{ teacherId: string; enabled: boolean }>(
      authenticatedFetch,
      `/teachers/${encodeURIComponent(teacherId)}/study-material-permission`,
      'PUT',
      { enabled },
    );
    setState(prev => ({
      ...prev,
      teachers: prev.teachers.map(teacher => teacher.id === teacherId
        ? { ...teacher, permissions: { ...teacher.permissions, uploadStudyMaterial: enabled } }
        : teacher),
    }));
  }, [authenticatedFetch]);

  const setTeacherAssignmentPermission = useCallback(async (teacherId: string, enabled: boolean) => {
    await authenticatedApiJson<{ teacherId: string; enabled: boolean }>(
      authenticatedFetch,
      `/teachers/${encodeURIComponent(teacherId)}/assignment-permission`,
      'PUT',
      { enabled },
    );
    setState(prev => ({
      ...prev,
      teachers: prev.teachers.map(teacher => teacher.id === teacherId
        ? { ...teacher, permissions: { ...teacher.permissions, giveAssignment: enabled } }
        : teacher),
    }));
  }, [authenticatedFetch]);

  const setTeacherClassRoutinePermission = useCallback(async (teacherId: string, enabled: boolean) => {
    await authenticatedApiJson<{ teacherId: string; enabled: boolean }>(
      authenticatedFetch,
      `/teachers/${encodeURIComponent(teacherId)}/class-routine-permission`,
      'PUT',
      { enabled },
    );
    setState(prev => ({
      ...prev,
      teachers: prev.teachers.map(teacher => teacher.id === teacherId
        ? { ...teacher, permissions: { ...teacher.permissions, manageClassRoutine: enabled } }
        : teacher),
    }));
  }, [authenticatedFetch]);

  const refreshTeachers = useCallback(async (): Promise<void> => {
    try {
      const rows = await apiGet<any[]>(`/teachers?refresh=${Date.now()}`);
      setState(prev => ({ ...prev, teachers: rows.map(mapTeacher) }));
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        return;
      }
      throw error;
    }
  }, []);

  const deleteTeacher = useCallback((id: string) => {
    setState(prev => ({ ...prev, teachers: prev.teachers.filter(x => x.id !== id) }));
    void queuedDelete(`/teachers/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Classes (API-backed with offline queue fallback) ──
  const addClass = async (name: string): Promise<void> => {
    if (state.classes.includes(name)) throw new Error('Class already exists');
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('POST', '/classes', { name });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/classes`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
        });
        if (res.status === 409) throw new Error('Class already exists');
        if (!res.ok) throw new Error(`POST /api/classes failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('POST', '/classes', { name });
      }
    }
    setState(prev => {
      if (prev.classes.includes(name)) return prev;
      return { ...prev, classes: [...prev.classes, name].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })) };
    });
  };

  const updateClass = async (oldName: string, newName: string): Promise<void> => {
    const trimmed = newName.trim();
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('PUT', `/classes/${encodeURIComponent(oldName)}`, { newName: trimmed });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/classes/${encodeURIComponent(oldName)}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newName: trimmed }),
        });
        if (res.status === 404) throw new Error('Class not found');
        if (res.status === 409) throw new Error('Class already exists');
        if (!res.ok) throw new Error(`PUT /api/classes failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('PUT', `/classes/${encodeURIComponent(oldName)}`, { newName: trimmed });
      }
    }
    setState(prev => ({ ...prev, classes: prev.classes.map(c => c === oldName ? trimmed : c).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })) }));
  };

  const deleteClass = async (name: string): Promise<void> => {
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('DELETE', `/classes/${encodeURIComponent(name)}`, undefined, { allowNotFound: true });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/classes/${encodeURIComponent(name)}`, { method: 'DELETE' });
        if (res.status === 404) throw new Error('Class not found');
        if (!res.ok) throw new Error(`DELETE /api/classes failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('DELETE', `/classes/${encodeURIComponent(name)}`, undefined, { allowNotFound: true });
      }
    }
    setState(prev => ({ ...prev, classes: prev.classes.filter(c => c !== name) }));
  };

  // ── Sections ──
  const addSection = async (name: string): Promise<void> => {
    const trimmed = name.trim();
    if (state.sections.includes(trimmed)) throw new Error('Section already exists');
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('POST', '/sections', { name: trimmed });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/sections`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: trimmed }),
        });
        if (res.status === 409) throw new Error('Section already exists');
        if (!res.ok) throw new Error(`POST /api/sections failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('POST', '/sections', { name: trimmed });
      }
    }
    setState(prev => {
      if (prev.sections.includes(trimmed)) return prev;
      return { ...prev, sections: [...prev.sections, trimmed].sort() };
    });
  };

  const updateSection = async (oldName: string, newName: string): Promise<void> => {
    const trimmed = newName.trim();
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('PUT', `/sections/${encodeURIComponent(oldName)}`, { newName: trimmed });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/sections/${encodeURIComponent(oldName)}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newName: trimmed }),
        });
        if (res.status === 404) throw new Error('Section not found');
        if (res.status === 409) throw new Error('Section already exists');
        if (!res.ok) throw new Error(`PUT /api/sections failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('PUT', `/sections/${encodeURIComponent(oldName)}`, { newName: trimmed });
      }
    }
    setState(prev => ({
      ...prev,
      sections: Array.from(new Set(prev.sections.map(s => s === oldName ? trimmed : s))).sort(),
      students: prev.students.map(student => student.section === oldName ? { ...student, section: trimmed } : student),
    }));
  };

  const deleteSection = async (name: string): Promise<void> => {
    if (isOfflineRef.current || pendingSyncCountRef.current > 0) {
      await queueOfflineWrite('DELETE', `/sections/${encodeURIComponent(name)}`, undefined, { allowNotFound: true });
    } else {
      try {
        const res = await fetchWithTimeout(`${getApiBase()}/api/sections/${encodeURIComponent(name)}`, { method: 'DELETE' });
        if (res.status === 404) throw new Error('Section not found');
        if (!res.ok) throw new Error(`DELETE /api/sections failed: ${res.status}`);
        updateOfflineStatus(false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) throw error;
        updateOfflineStatus(true);
        await queueOfflineWrite('DELETE', `/sections/${encodeURIComponent(name)}`, undefined, { allowNotFound: true });
      }
    }
    setState(prev => ({
      ...prev,
      sections: prev.sections.filter(s => s !== name),
      students: prev.students.map(student => student.section === name ? { ...student, section: undefined } : student),
    }));
  };

  // ── Subjects ──
  const addSubject = useCallback((name: string) => {
    setState(prev => {
      if (prev.subjects.includes(name)) return prev;
      return { ...prev, subjects: [...prev.subjects, name] };
    });
    void queuedPost('/subjects', { name }).catch(console.error);
  }, [queuedPost]);

  const deleteSubject = useCallback((name: string) => {
    setState(prev => ({ ...prev, subjects: prev.subjects.filter(s => s !== name) }));
    void queuedDelete(`/subjects/${encodeURIComponent(name)}`).catch(console.error);
  }, [queuedDelete]);

  // ── Fee Types ──
  const addFeeType = useCallback((f: Omit<FeeType, 'id'>) => {
    const nf: FeeType = { ...f, id: genId() };
    setState(prev => ({ ...prev, feeTypes: [...prev.feeTypes, nf] }));
    void queuedPost('/fee-types', nf).then(res => {
      if (!res.queued && res.data) {
        setState(prev => ({ ...prev, feeTypes: prev.feeTypes.map(x => x.id === nf.id ? mapFeeType(res.data as any) : x) }));
      }
    }).catch(console.error);
  }, [queuedPost]);

  const updateFeeType = useCallback((id: string, f: Partial<FeeType>) => {
    setState(prev => ({ ...prev, feeTypes: prev.feeTypes.map(x => x.id === id ? { ...x, ...f } : x) }));
    void queuedPut(`/fee-types/${id}`, f).catch(console.error);
  }, [queuedPut]);

  const deleteFeeType = useCallback((id: string) => {
    setState(prev => ({ ...prev, feeTypes: prev.feeTypes.filter(x => x.id !== id) }));
    void queuedDelete(`/fee-types/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Attendance ──
  const addAttendance = useCallback((records: Omit<AttendanceRecord, 'id'>[]) => {
    const nr = records.map(r => ({ ...r, id: genId() }));
    setState(prev => {
      const filtered = prev.attendanceRecords.filter(r => !(r.date === records[0]?.date && r.class === records[0]?.class));
      return { ...prev, attendanceRecords: [...filtered, ...nr] };
    });
    void queuedPost<any>('/attendance', nr).then(res => {
      if (res.queued || !res.data) return;
      const resp = res.data;
      // Update records with server IDs
      if (resp?.records && Array.isArray(resp.records)) {
        setState(prev => {
          const filtered = prev.attendanceRecords.filter(r => !(r.date === records[0]?.date && r.class === records[0]?.class));
          return { ...prev, attendanceRecords: [...filtered, ...resp.records.map(mapAttendance)] };
        });
      }
      // Auto-mark newly inactivated students in local state
      if (resp?.inactivated && Array.isArray(resp.inactivated) && resp.inactivated.length > 0) {
        setState(prev => ({
          ...prev,
          students: prev.students.map(s =>
            resp.inactivated.includes(s.id) ? { ...s, status: 'inactive' as const } : s
          ),
        }));
      }
    }).catch(console.error);
  }, [queuedPost]);

  // ── Exams ──
  const addExam = useCallback((e: Omit<Exam, 'id'>) => {
    const ne: Exam = { ...e, id: genId() };
    setState(prev => ({ ...prev, exams: [...prev.exams, ne] }));
    void queuedPost('/exams', ne).then(res => {
      if (!res.queued && res.data) {
        setState(prev => ({ ...prev, exams: prev.exams.map(x => x.id === ne.id ? mapExam(res.data as any) : x) }));
      }
    }).catch(console.error);
  }, [queuedPost]);

  const updateExam = useCallback((id: string, e: Partial<Exam>) => {
    setState(prev => ({ ...prev, exams: prev.exams.map(x => x.id === id ? { ...x, ...e } : x) }));
    void queuedPut(`/exams/${id}`, e).catch(console.error);
  }, [queuedPut]);

  const deleteExam = useCallback((id: string) => {
    setState(prev => ({ ...prev, exams: prev.exams.filter(x => x.id !== id) }));
    void queuedDelete(`/exams/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Mark Submissions ──
  const submitSubjectMarks = useCallback(async (params: {
    examId: string; class: string; subject: string;
    teacherId: string; teacherName: string;
    marks: Array<{ studentId: string; studentName: string; rollNumber: string; mark: number | null }>;
  }) => {
    const result = await queuedPost<MarkSubmission>('/mark-submissions/submit', params);
    const submission: MarkSubmission = result.queued || !result.data
      ? {
          id: genId(),
          examId: params.examId,
          class: params.class,
          subject: params.subject,
          status: 'submitted',
          teacherId: params.teacherId,
          teacherName: params.teacherName,
          submittedAt: new Date().toISOString(),
        }
      : result.data;
    setState(prev => {
      const { examId, class: cls, subject, marks } = params;
      const updated = prev.examResults.map(r => {
        if (r.examId !== examId || r.class !== cls) return r;
        const found = marks.find(m => m.studentId === r.studentId);
        if (!found) return r;
        const nextMarks = { ...r.marks };
        if (found.mark === null) delete nextMarks[subject];
        else nextMarks[subject] = found.mark;
        return { ...r, marks: nextMarks };
      });
      const existingStudentIds = new Set(prev.examResults.filter(r => r.examId === examId && r.class === cls).map(r => r.studentId));
      const newRows: ExamResult[] = marks.flatMap(m =>
        !existingStudentIds.has(m.studentId) && m.mark !== null
          ? [{
              id: genId(), examId, studentId: m.studentId, studentName: m.studentName,
              class: cls, rollNumber: m.rollNumber, marks: { [subject]: m.mark },
            }]
          : [],
      );
      const subExists = prev.markSubmissions.some(s => s.examId === examId && s.class === cls && s.subject === subject);
      const newMarkSubs = subExists
        ? prev.markSubmissions.map(s => s.examId === examId && s.class === cls && s.subject === subject ? submission : s)
        : [...prev.markSubmissions, submission];
      return { ...prev, examResults: [...updated, ...newRows], markSubmissions: newMarkSubs };
    });
  }, [queuedPost]);

  const lockSubject = useCallback(async (examId: string, cls: string, subject: string, adminId: string, adminName: string) => {
    const result = await queuedPost<MarkSubmission>('/mark-submissions/lock', { examId, class: cls, subject, adminId, adminName });
    const submission: MarkSubmission = result.queued || !result.data
      ? {
          id: genId(),
          examId,
          class: cls,
          subject,
          status: 'locked',
          lockedBy: adminName,
          lockedAt: new Date().toISOString(),
        }
      : result.data;
    setState(prev => {
      const subExists = prev.markSubmissions.some(s => s.examId === examId && s.class === cls && s.subject === subject);
      const newMarkSubs = subExists
        ? prev.markSubmissions.map(s => s.examId === examId && s.class === cls && s.subject === subject ? submission : s)
        : [...prev.markSubmissions, submission];
      return { ...prev, markSubmissions: newMarkSubs };
    });
  }, [queuedPost]);

  const unlockSubject = useCallback(async (examId: string, cls: string, subject: string, adminId: string, adminName: string) => {
    const result = await queuedPost<MarkSubmission>('/mark-submissions/unlock', { examId, class: cls, subject, adminId, adminName });
    const submission: MarkSubmission = result.queued || !result.data
      ? {
          id: genId(),
          examId,
          class: cls,
          subject,
          status: 'submitted',
        }
      : result.data;
    setState(prev => {
      const subExists = prev.markSubmissions.some(s => s.examId === examId && s.class === cls && s.subject === subject);
      const newMarkSubs = subExists
        ? prev.markSubmissions.map(s => s.examId === examId && s.class === cls && s.subject === subject ? submission : s)
        : [...prev.markSubmissions, submission];
      return { ...prev, markSubmissions: newMarkSubs };
    });
  }, [queuedPost]);

  const resetExamMarks = useCallback(async (params: {
    examId: string;
    class: string;
    subjects: string[];
    adminId: string;
    adminName: string;
  }) => {
    if (params.subjects.length === 0) return;
    for (const subject of params.subjects) {
      await queuedPost('/mark-submissions/reset', {
        examId: params.examId,
        class: params.class,
        subject,
        adminId: params.adminId,
        adminName: params.adminName,
      });
    }
    const resetSubjects = new Set(params.subjects);
    setState(prev => {
      const examResults = prev.examResults.map(result => {
        if (result.examId !== params.examId || result.class !== params.class) return result;
        const marks = { ...result.marks };
        resetSubjects.forEach(subject => { delete marks[subject]; });
        return { ...result, marks };
      });
      const markSubmissions = prev.markSubmissions.map(submission => {
        if (
          submission.examId !== params.examId ||
          submission.class !== params.class ||
          !resetSubjects.has(submission.subject)
        ) return submission;

        return {
          ...submission,
          status: 'draft',
          teacherId: undefined,
          teacherName: undefined,
          submittedAt: undefined,
          lockedBy: undefined,
          lockedAt: undefined,
        };
      });
      return {
        ...prev,
        examResults,
        markSubmissions,
      };
    });
  }, [queuedPost]);

  const refreshExamMarks = useCallback(async () => {
    try {
      const [resultsRes, submissionsRes] = await Promise.all([
        fetchWithTimeout(`${getApiBase()}/api/exam-results`),
        fetchWithTimeout(`${getApiBase()}/api/mark-submissions`),
      ]);
      if (!resultsRes.ok || !submissionsRes.ok) {
        throw new Error('Could not refresh exam marks');
      }
      const [results, submissions] = await Promise.all([
        resultsRes.json() as Promise<any[]>,
        submissionsRes.json() as Promise<MarkSubmission[]>,
      ]);
      setState(prev => ({
        ...prev,
        examResults: results.map(mapExamResult),
        markSubmissions: submissions,
      }));
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        return;
      }
      throw error;
    }
  }, []);

  // ── Exam Results ──
  const saveExamResults = useCallback((results: Omit<ExamResult, 'id'>[]) => {
    const nr = results.map(r => ({ ...r, id: genId() }));
    setState(prev => {
      const examId = nr[0]?.examId;
      const classFilter = nr[0]?.class;
      const filtered = examId
        ? prev.examResults.filter(r => !(r.examId === examId && r.class === classFilter))
        : prev.examResults;
      return { ...prev, examResults: [...filtered, ...nr] };
    });
    void queuedPost('/exam-results/bulk', nr).catch(console.error);
  }, [queuedPost]);

  // ── Fee Records ──
  const addFeeRecord = useCallback((r: Omit<FeeRecord, 'id'>): FeeRecord => {
    const nr: FeeRecord = { ...r, id: genId(), receiptNumber: r.receiptNumber ?? genReceiptNumber() };
    setState(prev => ({ ...prev, feeRecords: [...prev.feeRecords, nr] }));
    void queuedPost('/fee-records', nr).then(res => {
      if (!res.queued && res.data) {
        setState(prev => ({ ...prev, feeRecords: prev.feeRecords.map(x => x.id === nr.id ? mapFeeRecord(res.data as any) : x) }));
      }
    }).catch(console.error);
    return nr;
  }, [queuedPost]);

  const updateFeeRecord = useCallback((id: string, changes: Partial<FeeRecord>) => {
    setState(prev => ({
      ...prev,
      feeRecords: prev.feeRecords.map(record =>
        record.id === id ? { ...record, ...changes } : record,
      ),
    }));
    void queuedPut(`/fee-records/${id}`, changes).catch(console.error);
  }, [queuedPut]);

  const deleteFeeRecord = useCallback((id: string) => {
    setState(prev => ({ ...prev, feeRecords: prev.feeRecords.filter(x => x.id !== id) }));
    void queuedDelete(`/fee-records/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Expenses ──
  const addExpense = useCallback((e: Omit<Expense, 'id'>) => {
    const ne: Expense = { ...e, id: genId() };
    setState(prev => ({ ...prev, expenses: [...prev.expenses, ne] }));
    void queuedPost('/expenses', ne).then(res => {
      if (!res.queued && res.data) {
        setState(prev => ({ ...prev, expenses: prev.expenses.map(x => x.id === ne.id ? mapExpense(res.data as any) : x) }));
      }
    }).catch(console.error);
  }, [queuedPost]);

  const updateExpense = useCallback((id: string, changes: Partial<Expense>) => {
    setState(prev => ({
      ...prev,
      expenses: prev.expenses.map(expense => expense.id === id ? { ...expense, ...changes } : expense),
    }));
    void queuedPut(`/expenses/${id}`, changes).catch(console.error);
  }, [queuedPut]);

  const deleteExpense = useCallback((id: string) => {
    setState(prev => ({ ...prev, expenses: prev.expenses.filter(x => x.id !== id) }));
    void queuedDelete(`/expenses/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Salary Records ──
  const updateSalaryStatus = useCallback((teacherId: string, month: string, year: number, status: 'paid' | 'pending'): SalaryRecord => {
    let updated: SalaryRecord | undefined;
    setState(prev => {
      const existing = prev.salaryRecords.find(r => r.teacherId === teacherId && r.month === month && r.year === year);
      if (existing) {
        updated = { ...existing, status, paidDate: status === 'paid' ? todayStr : undefined };
        const records = prev.salaryRecords.map(r => r.id === existing.id ? updated! : r);
        void queuedPut(`/salary-records/${existing.id}`, updated).catch(console.error);
        return { ...prev, salaryRecords: records };
      } else {
        const teacher = prev.teachers.find(t => t.id === teacherId);
        updated = { id: genId(), teacherId, teacherName: teacher?.name ?? '', month, year, amount: teacher?.salary ?? 0, status, paidDate: status === 'paid' ? todayStr : undefined, receiptNumber: genReceiptNumber('SAL') };
        void queuedPost('/salary-records', updated).catch(console.error);
        return { ...prev, salaryRecords: [...prev.salaryRecords, updated!] };
      }
    });
    return updated!;
  }, [queuedPost, queuedPut]);

  const addSalaryRecord = useCallback((r: Omit<SalaryRecord, 'id'>): SalaryRecord => {
    const nr: SalaryRecord = { ...r, id: genId(), receiptNumber: r.receiptNumber ?? genReceiptNumber('SAL') };
    setState(prev => ({ ...prev, salaryRecords: [...prev.salaryRecords, nr] }));
    void queuedPost('/salary-records', nr).catch(console.error);
    return nr;
  }, [queuedPost]);

  const updateSalaryRecord = useCallback((id: string, changes: Partial<SalaryRecord>): SalaryRecord | undefined => {
    let updated: SalaryRecord | undefined;
    setState(prev => {
      const existing = prev.salaryRecords.find(record => record.id === id);
      if (!existing) return prev;
      updated = { ...existing, ...changes };
      void queuedPut(`/salary-records/${id}`, changes).catch(console.error);
      return {
        ...prev,
        salaryRecords: prev.salaryRecords.map(record => record.id === id ? updated! : record),
      };
    });
    return updated;
  }, [queuedPut]);

  const deleteSalaryRecord = useCallback((id: string) => {
    setState(prev => ({ ...prev, salaryRecords: prev.salaryRecords.filter(x => x.id !== id) }));
    void queuedDelete(`/salary-records/${id}`).catch(console.error);
  }, [queuedDelete]);

  // ── Teacher attendance, leave, holidays and month-end payroll ──
  const refreshTeacherAttendance = useCallback(async (teacherId?: string) => {
    try {
      const query = teacherId ? `?teacherId=${encodeURIComponent(teacherId)}` : '';
      const [records, leaves, holidays, settings] = await Promise.all([
        apiGet<any[]>(`/teacher-attendance${query}`),
        apiGet<any[]>(teacherId ? `/teacher-leaves?teacherId=${encodeURIComponent(teacherId)}` : '/teacher-leaves'),
        apiGet<any[]>('/teacher-holidays'),
        apiGet<TeacherAttendanceSettings>('/settings/teacher-attendance'),
      ]);
      setState(prev => ({
        ...prev,
        teacherAttendanceRecords: records.map(mapTeacherAttendance),
        teacherLeaves: leaves.map(mapTeacherLeave),
        teacherHolidays: holidays.map(mapTeacherHoliday),
        teacherAttendanceSettings: settings,
      }));
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        return;
      }
      throw error;
    }
  }, []);

  const resetTeacherAttendance = useCallback(async (teacherId?: string) => {
    const result = await apiPost<{ deletedCount?: number }>('/teacher-attendance/reset', {
      adminId: 'admin',
      ...(teacherId ? { teacherId } : {}),
    });
    const deletedCount = Number(result.deletedCount ?? 0);
    await refreshTeacherAttendance();
    return deletedCount;
  }, [refreshTeacherAttendance]);

  const getTeacherFaceStatus = useCallback(async (teacherId: string) => {
    return apiGet<{ enrolled: boolean; canReEnroll: boolean }>(
      `/teacher-attendance/face-status?teacherId=${encodeURIComponent(teacherId)}`,
    );
  }, []);

  const enrollTeacherFace = useCallback(async (
    teacherId: string,
    faceSamplesBase64: string[],
    replaceExisting = false,
  ) => {
    const result = await apiPost<{ enrolled?: boolean }>('/teacher-attendance/face-enroll', {
      teacherId,
      faceImageBase64: faceSamplesBase64[0],
      faceSamplesBase64,
      ...(replaceExisting ? { replaceExisting: true } : {}),
    });
    if (result.enrolled !== true) {
      throw new Error('Face enrollment was not saved. Please capture your face again.');
    }
  }, []);

  const getFacelessAttendancePermission = useCallback(async () => {
    const result = await authenticatedApiJson<{ enabled?: boolean }>(
      authenticatedFetch,
      '/teacher-attendance/faceless-permission',
      'GET',
    );
    return result.enabled === true;
  }, [authenticatedFetch]);

  const checkInTeacher = useCallback(async (data: {
    teacherId: string; teacherName: string; latitude: number; longitude: number;
    accuracy?: number;
    faceVerified: boolean; faceVerificationMethod?: string; faceImageBase64?: string;
    faceSamplesBase64?: string[]; date?: string; skipFaceVerification?: boolean;
  }) => {
    const row = await authenticatedApiJson<any>(
      authenticatedFetch,
      '/teacher-attendance/check-in',
      'POST',
      data,
    );
    const record = mapTeacherAttendance(row);
    setState(prev => ({ ...prev, teacherAttendanceRecords: [record, ...prev.teacherAttendanceRecords.filter(item => item.id !== record.id)] }));
    if (user?.role === 'teacher' && data.teacherId === user.id && Platform.OS !== 'web') {
      const trackingEnabled = await offerTeacherAutoCheckout(record.id, record.date, authenticatedFetch);
      if (trackingEnabled) {
        record.autoCheckoutEnabled = true;
        setState(prev => ({
          ...prev,
          teacherAttendanceRecords: prev.teacherAttendanceRecords.map(item =>
            item.id === record.id ? { ...item, autoCheckoutEnabled: true } : item,
          ),
        }));
      }
    }
    return record;
  }, [authenticatedFetch, user?.id, user?.role]);

  const checkOutTeacher = useCallback(async (id: string, data: {
    teacherId: string; latitude: number; longitude: number;
    accuracy?: number;
    faceImageBase64?: string; faceSamplesBase64?: string[];
    skipFaceVerification?: boolean;
  }) => {
    const row = await authenticatedApiJson<any>(
      authenticatedFetch,
      `/teacher-attendance/${encodeURIComponent(id)}/check-out`,
      'POST',
      data,
    );
    const record = mapTeacherAttendance(row);
    await stopTeacherAutoCheckout(id);
    setState(prev => ({ ...prev, teacherAttendanceRecords: prev.teacherAttendanceRecords.map(item => item.id === id ? record : item) }));
    return record;
  }, [authenticatedFetch]);

  const applyTeacherLeave = useCallback(async (data: Omit<TeacherLeaveApplication, 'id' | 'status' | 'createdAt'>) => {
    const clientId = genId();
    const payload = { ...data, id: clientId };
    const result = await queuedPost<any>('/teacher-leaves', payload);
    const leave: TeacherLeaveApplication = result.queued || !result.data
      ? {
          ...data,
          id: clientId,
          status: 'pending',
          createdAt: new Date().toISOString(),
        }
      : mapTeacherLeave(result.data);
    setState(prev => ({ ...prev, teacherLeaves: [leave, ...prev.teacherLeaves] }));
    return leave;
  }, [queuedPost]);

  const updateTeacherLeave = useCallback(async (id: string, data: Pick<TeacherLeaveApplication, 'teacherId' | 'startDate' | 'endDate' | 'reason'>) => {
    const result = await queuedPut<any>(`/teacher-leaves/${id}`, data);
    if (result.queued || !result.data) {
      let updatedLeave: TeacherLeaveApplication | undefined;
      setState(prev => ({
        ...prev,
        teacherLeaves: prev.teacherLeaves.map(item => {
          if (item.id !== id) return item;
          updatedLeave = { ...item, ...data };
          return updatedLeave;
        }),
      }));
      return updatedLeave ?? ({ id, ...data, teacherName: '', status: 'pending', createdAt: new Date().toISOString() } as TeacherLeaveApplication);
    }
    const leave = mapTeacherLeave(result.data);
    setState(prev => ({ ...prev, teacherLeaves: prev.teacherLeaves.map(item => item.id === id ? leave : item) }));
    return leave;
  }, [queuedPut]);

  const deleteTeacherLeave = useCallback(async (id: string, teacherId: string) => {
    await queuedDelete(`/teacher-leaves/${id}?teacherId=${encodeURIComponent(teacherId)}`);
    setState(prev => ({ ...prev, teacherLeaves: prev.teacherLeaves.filter(item => item.id !== id) }));
  }, [queuedDelete]);

  const reviewTeacherLeave = useCallback(async (id: string, status: 'approved' | 'rejected', adminNote?: string) => {
    const action = status === 'approved' ? 'approve' : 'reject';
    const result = await queuedPut<any>(`/teacher-leaves/${id}/${action}`, { adminId: 'admin', adminNote });
    if (result.queued || !result.data) {
      setState(prev => ({
        ...prev,
        teacherLeaves: prev.teacherLeaves.map(item =>
          item.id === id ? { ...item, status, adminNote, reviewedAt: new Date().toISOString() } : item,
        ),
      }));
      return;
    }
    const leave = mapTeacherLeave(result.data);
    setState(prev => ({ ...prev, teacherLeaves: prev.teacherLeaves.map(item => item.id === id ? leave : item) }));
  }, [queuedPut]);

  const addTeacherHoliday = useCallback(async (data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => {
    const clientId = genId();
    const result = await queuedPost<any>('/teacher-holidays', { ...data, id: clientId, adminId: 'admin' });
    const holiday: TeacherHoliday = result.queued || !result.data
      ? { ...data, id: clientId, createdAt: new Date().toISOString() }
      : mapTeacherHoliday(result.data);
    setState(prev => ({ ...prev, teacherHolidays: [...prev.teacherHolidays, holiday].sort((a, b) => a.date.localeCompare(b.date)) }));
    return holiday;
  }, [queuedPost]);

  const updateTeacherHoliday = useCallback(async (id: string, data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => {
    const result = await queuedPut<any>(`/teacher-holidays/${id}`, { ...data, adminId: 'admin' });
    const holiday: TeacherHoliday = result.queued || !result.data
      ? { ...data, id, createdAt: new Date().toISOString() }
      : mapTeacherHoliday(result.data);
    setState(prev => ({ ...prev, teacherHolidays: prev.teacherHolidays.map(item => item.id === id ? holiday : item).sort((a, b) => a.date.localeCompare(b.date)) }));
  }, [queuedPut]);

  const deleteTeacherHoliday = useCallback(async (id: string) => {
    await queuedDelete(`/teacher-holidays/${id}?adminId=admin`);
    setState(prev => ({ ...prev, teacherHolidays: prev.teacherHolidays.filter(item => item.id !== id) }));
  }, [queuedDelete]);

  const updateStudentSundayHoliday = useCallback(async (enabled: boolean) => {
    const result = await queuedPut<any>('/student-attendance/settings', {
      sundayHoliday: enabled,
      adminId: 'admin',
    });
    if (result.queued || !result.data) {
      setState(prev => ({
        ...prev,
        studentAttendanceHolidaySettings: {
          ...prev.studentAttendanceHolidaySettings,
          sundayHoliday: enabled,
        },
      }));
      return;
    }
    const saved = result.data;
    setState(prev => ({
      ...prev,
      studentAttendanceHolidaySettings: {
        sundayHoliday: saved.sundayHoliday !== false,
        holidays: (saved.holidays ?? []).map(mapTeacherHoliday),
      },
    }));
  }, [queuedPut]);

  const addStudentHoliday = useCallback(async (data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => {
    const clientId = genId();
    const result = await queuedPost<any>('/student-attendance/holidays', { ...data, id: clientId, adminId: 'admin' });
    const holiday: TeacherHoliday = result.queued || !result.data
      ? { ...data, id: clientId, createdAt: new Date().toISOString() }
      : mapTeacherHoliday(result.data);
    setState(prev => ({
      ...prev,
      studentAttendanceHolidaySettings: {
        ...prev.studentAttendanceHolidaySettings,
        holidays: [...prev.studentAttendanceHolidaySettings.holidays, holiday].sort((a, b) => a.date.localeCompare(b.date)),
      },
    }));
    return holiday;
  }, [queuedPost]);

  const updateStudentHoliday = useCallback(async (id: string, data: Omit<TeacherHoliday, 'id' | 'createdAt'>) => {
    const result = await queuedPut<any>(`/student-attendance/holidays/${id}`, { ...data, adminId: 'admin' });
    const holiday: TeacherHoliday = result.queued || !result.data
      ? { ...data, id, createdAt: new Date().toISOString() }
      : mapTeacherHoliday(result.data);
    setState(prev => ({
      ...prev,
      studentAttendanceHolidaySettings: {
        ...prev.studentAttendanceHolidaySettings,
        holidays: prev.studentAttendanceHolidaySettings.holidays
          .map(item => item.id === id ? holiday : item)
          .sort((a, b) => a.date.localeCompare(b.date)),
      },
    }));
  }, [queuedPut]);

  const deleteStudentHoliday = useCallback(async (id: string) => {
    await queuedDelete(`/student-attendance/holidays/${id}?adminId=admin`, false);
    setState(prev => ({
      ...prev,
      studentAttendanceHolidaySettings: {
        ...prev.studentAttendanceHolidaySettings,
        holidays: prev.studentAttendanceHolidaySettings.holidays.filter(item => item.id !== id),
      },
    }));
  }, [queuedDelete]);

  const updateTeacherAttendanceSettings = useCallback(async (settings: TeacherAttendanceSettings) => {
    const result = await queuedPut<TeacherAttendanceSettings>('/settings/teacher-attendance', { ...settings, adminId: 'admin' });
    if (result.queued || !result.data) {
      setState(prev => ({ ...prev, teacherAttendanceSettings: settings }));
      return;
    }
    const saved = result.data;
    try {
      const records = await apiGet<any[]>('/teacher-attendance');
      setState(prev => ({
        ...prev,
        teacherAttendanceSettings: saved,
        teacherAttendanceRecords: records.map(mapTeacherAttendance),
      }));
    } catch {
      setState(prev => ({ ...prev, teacherAttendanceSettings: saved }));
    }
  }, [queuedPut]);

  const calculateTeacherPayroll = useCallback(async (month: string, year: number) => {
    const report = await apiPost<any>('/teacher-attendance/payroll/calculate', { month, year, adminId: 'admin' });
    const result = (report.result ?? []).map((item: any) => ({
      ...item,
      salaryRecord: item.salaryRecord ? mapSalary(item.salaryRecord) : undefined,
    })) as TeacherPayrollResult[];
    if (result.some(item => item.salaryRecord)) {
      setState(prev => ({
        ...prev,
        salaryRecords: [
          ...prev.salaryRecords.filter(existing => !result.some(item => item.salaryRecord?.teacherId === existing.teacherId && item.salaryRecord?.month === existing.month && item.salaryRecord?.year === existing.year)),
          ...result.flatMap(item => item.salaryRecord ? [item.salaryRecord] : []),
        ],
      }));
    }
    return {
      month: report.month,
      year: report.year,
      workingDays: report.workingDays,
      scheduledWorkingDays: report.scheduledWorkingDays ?? report.workingDays,
      daysInMonth: report.daysInMonth,
      result,
    };
  }, []);

  // ── Promotions ──
  const promoteStudent = useCallback((studentId: string, toClass: string, promotedBy: string) => {
    const promotionId = genId();
    setState(prev => {
      const student = prev.students.find(s => s.id === studentId);
      if (!student) return prev;
      const record: PromotionRecord = { id: promotionId, studentId, studentName: student.name, fromClass: student.class, toClass, promotedBy, promotedAt: todayStr };
      void queuedPost('/promotions/student', { studentId, studentName: student.name, fromClass: student.class, toClass, promotedBy, promotedAt: todayStr, promotionId }).catch(console.error);
      return {
        ...prev,
        students: prev.students.map(s => s.id === studentId ? { ...s, class: toClass } : s),
        promotionRecords: [...prev.promotionRecords, record],
      };
    });
  }, [queuedPost]);

  const bulkPromoteClass = useCallback((fromClass: string, toClass: string, promotedBy: string): number => {
    let count = 0;
    setState(prev => {
      const toPromote = prev.students.filter(s => s.class === fromClass && isActiveStudent(s));
      count = toPromote.length;
      if (count === 0) return prev;
      const records: PromotionRecord[] = toPromote.map(s => ({ id: genId(), studentId: s.id, studentName: s.name, fromClass, toClass, promotedBy, promotedAt: todayStr }));
      void queuedPost('/promotions/bulk', { fromClass, toClass, promotedBy, promotedAt: todayStr, records }).catch(console.error);
      return {
        ...prev,
        students: prev.students.map(s => s.class === fromClass && isActiveStudent(s) ? { ...s, class: toClass } : s),
        promotionRecords: [...prev.promotionRecords, ...records],
      };
    });
    return count;
  }, [queuedPost]);

  // ── Manual student status toggle ──
  const setStudentStatus = useCallback(async (id: string, status: 'active' | 'inactive' | 'graduated'): Promise<void> => {
    let previousStatus: 'active' | 'inactive' | 'graduated' | undefined;
    setState(prev => ({
      ...prev,
      students: prev.students.map(s => {
        if (s.id === id) {
          previousStatus = s.status ?? 'active';
          return { ...s, status };
        }
        return s;
      }),
    }));
    try {
      await queuedPut(`/students/${id}/status`, { status });
    } catch (error) {
      // Rollback optimistic update on explicit server rejection
      setState(prev => ({
        ...prev,
        students: prev.students.map(s => s.id === id ? { ...s, status: previousStatus ?? (status === 'active' ? 'inactive' : 'active') } : s),
      }));
      throw error;
    }
  }, [queuedPut]);

  // ── Inactivation Requests ──
  const submitInactivationRequest = useCallback(async (data: {
    studentId: string; studentName: string; studentClass: string;
    teacherId: string; teacherName: string; reason: string;
    documentBase64?: string; documentName?: string; documentMimeType?: string;
  }): Promise<InactivationRequest> => {
    const result = await queuedPost<any>('/inactivation-requests', data);
    const req: InactivationRequest = result.queued || !result.data
      ? {
          id: genId(),
          studentId: data.studentId,
          studentName: data.studentName,
          studentClass: data.studentClass,
          teacherId: data.teacherId,
          teacherName: data.teacherName,
          reason: data.reason,
          hasDocument: Boolean(data.documentBase64),
          documentBase64: data.documentBase64,
          documentName: data.documentName,
          documentMimeType: data.documentMimeType,
          status: 'pending',
          createdAt: new Date().toISOString(),
        }
      : mapInactivationRequest(result.data);
    setState(prev => ({ ...prev, inactivationRequests: [req, ...prev.inactivationRequests] }));
    return req;
  }, [queuedPost]);

  const approveInactivationRequest = useCallback(async (id: string, adminNote?: string): Promise<void> => {
    const result = await queuedPut<any>(`/inactivation-requests/${id}/approve`, { adminNote });
    if (result.queued || !result.data) {
      setState(prev => {
        const existing = prev.inactivationRequests.find(r => r.id === id);
        return {
          ...prev,
          inactivationRequests: prev.inactivationRequests.map(r =>
            r.id === id ? { ...r, status: 'approved', adminNote, reviewedAt: new Date().toISOString() } : r,
          ),
          students: existing
            ? prev.students.map(s => s.id === existing.studentId ? { ...s, status: 'active' as const } : s)
            : prev.students,
        };
      });
      return;
    }
    const req = mapInactivationRequest(result.data);
    setState(prev => ({
      ...prev,
      inactivationRequests: prev.inactivationRequests.map(r => r.id === id ? req : r),
      // Reactivate student in local state
      students: prev.students.map(s => s.id === req.studentId ? { ...s, status: 'active' as const } : s),
    }));
  }, [queuedPut]);

  const rejectInactivationRequest = useCallback(async (id: string, adminNote?: string): Promise<void> => {
    const result = await queuedPut<any>(`/inactivation-requests/${id}/reject`, { adminNote });
    if (result.queued || !result.data) {
      setState(prev => ({
        ...prev,
        inactivationRequests: prev.inactivationRequests.map(r =>
          r.id === id ? { ...r, status: 'rejected', adminNote, reviewedAt: new Date().toISOString() } : r,
        ),
      }));
      return;
    }
    const req = mapInactivationRequest(result.data);
    setState(prev => ({
      ...prev,
      inactivationRequests: prev.inactivationRequests.map(r => r.id === id ? req : r),
    }));
  }, [queuedPut]);

  const deleteInactivationRequestDocument = useCallback(async (id: string): Promise<void> => {
    await queuedDelete<any>(`/inactivation-requests/${id}/document`);
    setState(prev => ({
      ...prev,
      inactivationRequests: prev.inactivationRequests.map(r => r.id === id
        ? { ...r, documentBase64: undefined, hasDocument: false, documentName: undefined, documentMimeType: undefined }
        : r),
    }));
  }, [queuedDelete]);

  const deleteInactivationRequest = useCallback(async (id: string): Promise<void> => {
    const res = await queuedDelete<{ deleted?: boolean; id?: string }>(`/inactivation-requests/${id}`);
    if (res.queued) {
      setState(prev => ({ ...prev, inactivationRequests: prev.inactivationRequests.filter(r => r.id !== id) }));
      return;
    }
    const result = res.data;
    if (!result?.deleted || result.id !== id) {
      throw new Error('The request was not confirmed as deleted from the database.');
    }

    // Reload the canonical database list before updating the UI so a stale
    // in-memory or cached request cannot reappear after closing the modal.
    const rows = await apiGet<any[]>(`/inactivation-requests?refresh=${Date.now()}`, { cache: 'no-store' });
    if (rows.some(row => row.id === id)) {
      throw new Error('The request still exists in the database. It was not deleted.');
    }
    setState(prev => ({ ...prev, inactivationRequests: rows.map(mapInactivationRequest) }));
  }, [queuedDelete]);

  const refreshInactivationRequests = useCallback(async (): Promise<void> => {
    try {
      const rows = await apiGet<any[]>(`/inactivation-requests?refresh=${Date.now()}`, { cache: 'no-store' });
      setState(prev => ({ ...prev, inactivationRequests: rows.map(mapInactivationRequest) }));
    } catch (error) {
      if (isOfflineNetworkError(error)) {
        updateOfflineStatus(true);
        return;
      }
      throw error;
    }
  }, []);

  const loadInactivationRequestDocument = useCallback(async (id: string): Promise<InactivationRequest> => {
    const row = await apiGet<any>(`/inactivation-requests/${encodeURIComponent(id)}?includeDocument=true`);
    const request = mapInactivationRequest(row);
    setState(prev => ({
      ...prev,
      inactivationRequests: prev.inactivationRequests.map(item => item.id === id ? request : item),
    }));
    return request;
  }, []);

  const setClassAbsentLimit = useCallback(async (className: string, maxDays: number): Promise<void> => {
    const result = await queuedPut<Record<string, number>>('/settings/class-absent-limits', {
      className, maxDays, adminId: 'admin',
    });
    if (result.queued || !result.data) {
      setState(prev => ({ ...prev, classAbsentLimits: { ...prev.classAbsentLimits, [className]: maxDays } }));
      return;
    }
    setState(prev => ({ ...prev, classAbsentLimits: result.data! }));
  }, [queuedPut]);

  const updateDocumentBranding = useCallback(async (branding: DocumentBranding): Promise<void> => {
    const result = await queuedPut<DocumentBranding>('/settings/document-branding', {
      ...branding,
      adminId: 'admin',
    });
    setState(prev => ({ ...prev, documentBranding: result.queued || !result.data ? branding : result.data }));
  }, [queuedPut]);

  // ── Alumni ──
  const addAlumni = useCallback((a: Omit<Alumni, 'id'>) => {
    const na: Alumni = { ...a, id: genId() };
    setState(prev => ({ ...prev, alumni: [...prev.alumni, na] }));
    void queuedPost('/alumni', na).then(res => {
      if (!res.queued && res.data) {
        setState(prev => ({ ...prev, alumni: prev.alumni.map(x => x.id === na.id ? res.data as Alumni : x) }));
      }
    }).catch(console.error);
  }, [queuedPost]);

  const updateAlumni = useCallback((id: string, a: Partial<Alumni>) => {
    setState(prev => ({ ...prev, alumni: prev.alumni.map(x => x.id === id ? { ...x, ...a } : x) }));
    void queuedPut(`/alumni/${id}`, a).catch(console.error);
  }, [queuedPut]);

  const deleteAlumni = useCallback((id: string) => {
    setState(prev => ({ ...prev, alumni: prev.alumni.filter(x => x.id !== id) }));
    void queuedDelete(`/alumni/${id}`).catch(console.error);
  }, [queuedDelete]);

  const bulkAddAlumni = useCallback(async (records: Omit<Alumni, 'id' | 'batch'>[], batch: string): Promise<void> => {
    const withIds: Alumni[] = records.map(r => ({ ...r, id: genId(), batch }));
    // Optimistic update — show immediately in UI
    setState(prev => ({ ...prev, alumni: [...prev.alumni, ...withIds] }));
    try {
      // Strip photos before sending — base64 images can exceed the 10 MB API limit
      // for a whole-class import.  Photos can be added individually after import.
      const payload = withIds.map(r => ({ ...r, photo: undefined }));
      await apiPost<any[]>('/alumni/bulk', { records: payload });
      // Reload the canonical list so duplicate updates and server-generated IDs
      // are reflected immediately after an import.
      const [refreshed, refreshedStudents] = await Promise.all([
        apiGet<Alumni[]>('/alumni'),
        apiGet<any[]>('/students?includeGraduated=true'),
      ]);
      setState(prev => ({
        ...prev,
        alumni: refreshed,
        students: refreshedStudents.map(mapStudent),
      }));
    } catch (e) {
      // Roll back the optimistic update so the UI stays in sync with the DB
      setState(prev => ({
        ...prev,
        alumni: prev.alumni.filter(x => !withIds.some(w => w.id === x.id)),
      }));
      throw e; // re-throw so handleBulkImport can show "Import Failed"
    }
  }, []);

  return (
    <AppContext.Provider value={{
      ...state,
      isOffline,
      isSyncing,
      pendingSyncCount,
      lastSyncedAt,
      syncPendingChanges,
      refreshAllData,
      reportConnectivity,
      addStudent, updateStudent, deleteStudent,
       addTeacher, updateTeacher, refreshTeachers, deleteTeacher,
       setTeacherFacelessAttendancePermission, setTeacherStudyMaterialPermission, setTeacherAssignmentPermission, setTeacherClassRoutinePermission,
      addClass, updateClass, deleteClass,
      addSection, updateSection, deleteSection,
      addSubject, deleteSubject,
      addFeeType, updateFeeType, deleteFeeType,
      addAttendance,
      addExam, updateExam, deleteExam, saveExamResults, resetExamMarks, refreshExamMarks,
      submitSubjectMarks, lockSubject, unlockSubject,
      addFeeRecord, deleteFeeRecord,
      updateFeeRecord,
      addExpense, updateExpense, deleteExpense,
      updateSalaryStatus, addSalaryRecord, updateSalaryRecord, deleteSalaryRecord,
      promoteStudent, bulkPromoteClass,
      submitInactivationRequest, approveInactivationRequest, rejectInactivationRequest,
      deleteInactivationRequestDocument, deleteInactivationRequest,
      refreshInactivationRequests, loadInactivationRequestDocument, setStudentStatus, setClassAbsentLimit, updateDocumentBranding,
      addAlumni, updateAlumni, deleteAlumni, bulkAddAlumni,
       refreshTeacherAttendance, resetTeacherAttendance, getTeacherFaceStatus, enrollTeacherFace,
       getFacelessAttendancePermission, checkInTeacher, checkOutTeacher, applyTeacherLeave,
      updateTeacherLeave, deleteTeacherLeave,
      reviewTeacherLeave, addTeacherHoliday, updateTeacherHoliday, deleteTeacherHoliday,
      updateStudentSundayHoliday, addStudentHoliday, updateStudentHoliday, deleteStudentHoliday,
      updateTeacherAttendanceSettings, calculateTeacherPayroll,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
