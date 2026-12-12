import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  Platform,
  FlatList,
  ActivityIndicator,
  Image,
} from "react-native";
import PDFSavedModal from "@/components/PDFSavedModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import {
  useApp,
  Student,
  Exam,
  getExamScheduleForClass,
  getExamSubjectsForClass,
} from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import { SCHOOL_INFO } from "@/constants/schoolInfo";
import {
  downloadHtmlAsPdf,
  downloadMultipleHtmlsAsPdf,
  printHtml as sharedPrintHtml,
  printMultipleHtmlsAsPdf,
} from "@/utils/pdfExport";
import {
  documentLogoHtml,
  principalSignatureHtml,
} from "@/utils/documentBranding";
import type { DocumentBranding } from "@/context/AppContext";
const ACADEMIC_SESSION_KEY = '@school_admitcard_academic_session';

const EMPTY_BRANDING: DocumentBranding = {
  logoDataUrl: null,
  signatureDataUrl: null,
  principalSignatureDataUrl: null,
  teacherSignatureDataUrl: null,
  examInChargeSignatureDataUrl: null,
};

function admitSignatureHtml(
  label: string,
  branding: DocumentBranding,
  color: string,
  kind: "principal" | "student",
): string {
  const signature =
    kind === "principal" ? principalSignatureHtml(branding, 112, 34) : "";
  return `<div style="text-align:center;flex:1;min-width:0">
    <div style="height:48px;margin:0 10px 2px;display:flex;align-items:flex-end;justify-content:center;border-bottom:1.5px solid ${color};overflow:hidden">
      ${signature}
    </div>
    <div style="font-size:10px;color:${color};font-weight:700;margin-top:5px;line-height:1.2">${label}</div>
  </div>`;
}

const ADMIT_SIGNATURES: Array<{
  label: string;
  kind: "principal" | "student";
}> = [
  { label: "Principal / Head", kind: "principal" },
  { label: "Student's Signature", kind: "student" },
];

// ─── Types ─────────────────────────────────────────────────────────────────────
type Mode = "individual" | "class";
type Template = "premium";

// ─── Helpers ───────────────────────────────────────────────────────────────────
function parseStudentDate(value: string): Date | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const isoParts = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  const localParts = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const date = isoParts
    ? new Date(Number(isoParts[1]), Number(isoParts[2]) - 1, Number(isoParts[3]))
    : localParts
      ? new Date(Number(localParts[3]), Number(localParts[2]) - 1, Number(localParts[1]))
      : new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  if (isoParts && (
    date.getFullYear() !== Number(isoParts[1]) ||
    date.getMonth() !== Number(isoParts[2]) - 1 ||
    date.getDate() !== Number(isoParts[3])
  )) return null;
  if (localParts && (
    date.getFullYear() !== Number(localParts[3]) ||
    date.getMonth() !== Number(localParts[2]) - 1 ||
    date.getDate() !== Number(localParts[1])
  )) return null;
  return date;
}

function calcAge(dob: string): number {
  const b = parseStudentDate(dob);
  if (!b) return 0;
  const t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--;
  return Math.max(0, a);
}

function fmtDate(d: string): string {
  const date = parseStudentDate(d);
  if (!date) return "—";
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function getAcademicYear(): string {
  const y = new Date().getFullYear();
  return new Date().getMonth() >= 3 ? `${y}–${y + 1}` : `${y - 1}–${y}`;
}

function getAdmitNo(studentId: string, examId: string): string {
  const hash = Math.abs(
    (studentId + examId)
      .split("")
      .reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0),
  );
  return `AC${hash.toString().padStart(8, "0").slice(0, 8)}`;
}

const AVATAR_COLORS = [
  "#2563EB",
  "#7C3AED",
  "#059669",
  "#DC2626",
  "#D97706",
  "#0891B2",
  "#BE185D",
];
function studentColor(name: string): string {
  return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
}

function buildSchedule(exam: Exam, className?: string) {
  const subjects = className
    ? getExamSubjectsForClass(exam, className)
    : exam.subjects;
  const configuredSchedule = className
    ? getExamScheduleForClass(exam, className)
    : exam.subjectSchedule;

  return subjects
    .map((subject, originalIndex) => {
      const configured = configuredSchedule?.find(
        (schedule) => schedule.subject === subject,
      );
      const legacyTime = configured?.time?.split(/\s+[–—-]\s+/) ?? [];
      return {
        subject,
        date: configured?.date || exam.date || "—",
        startTime: configured?.startTime || legacyTime[0] || "—",
        endTime: configured?.endTime || legacyTime[1] || "—",
        maxMarks: configured?.maxMarks ?? exam.maxMarks,
        originalIndex,
      };
    })
    .sort((a, b) => {
      const aTime = parseStudentDate(a.date)?.getTime() ?? Number.POSITIVE_INFINITY;
      const bTime = parseStudentDate(b.date)?.getTime() ?? Number.POSITIVE_INFINITY;
      return aTime - bTime || a.originalIndex - b.originalIndex;
    })
    .map(({ originalIndex: _originalIndex, ...subject }, index) => ({
      ...subject,
      serialNo: index + 1,
    }));
}

const INSTRUCTIONS = [
  "Bring this Admit Card to the examination hall. Entry is not permitted without it.",
  "Report at least 15 minutes before the scheduled examination time.",
  "Mobile phones, smartwatches, and electronic devices are strictly prohibited.",
  "Books, notes, or any written material are not allowed inside the hall.",
  "Use only blue or black ballpoint pen for answering.",
  "Write your Roll Number on the answer sheet before you begin.",
  "Candidates found using unfair means will be immediately disqualified.",
  "No candidate shall leave the examination hall before the first hour.",
];

// ─── HTML Template Builders ─────────────────────────────────────────────────────
function scheduleRows(
  schedule: ReturnType<typeof buildSchedule>,
  evenBg: string,
): string {
  return schedule
    .map(
      (s, i) => `
    <tr style="background:${i % 2 === 0 ? evenBg : "#fff"}">
      <td style="width:42px;padding:7px 8px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#64748B;text-align:center;font-weight:700">${s.serialNo}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#1E293B;font-weight:600">${s.subject}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${fmtDate(s.date)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${s.startTime}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${s.endTime}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151;text-align:center">${s.maxMarks}</td>
    </tr>`,
    )
    .join("");
}

function premiumCandidateDetails(student: Student): string {
  return [
    ["Father’s Name", student.fatherName || "—"],
    ["Mother’s Name", student.motherName || "—"],
    ["Date of Birth", fmtDate(student.dateOfBirth)],
    ["Roll Number", student.rollNumber || "—"],
    ["Age", `${calcAge(student.dateOfBirth)} Years`],
  ]
    .map(
      ([label, value]) => `
    <div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #EEF2F7;font-size:11px">
      <span style="color:#728198;width:92px">${label}</span>
      <strong style="color:#1D3557">${value}</strong>
    </div>`,
    )
    .join("");
}

function buildPremiumHtml(
  student: Student,
  exam: Exam,
  branding: DocumentBranding = EMPTY_BRANDING,
  academicYear?: string,
): string {
  const schedule = buildSchedule(exam, student.class);
  const acYear = academicYear ?? getAcademicYear();
  const admitNo = getAdmitNo(student.id, exam.id);
  const qrData = encodeURIComponent(
    `${student.name}|Class:${student.class}|Roll:${student.rollNumber}|${exam.name}|${admitNo}`,
  );
  const logo = branding.logoDataUrl
    ? documentLogoHtml(branding, 62, 62)
    : `<span style="color:#102C55;font-size:18px;font-weight:800;font-family:Arial">DAK</span>`;

  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>
  @page{size:A4;margin:0}
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;background:#DFE7F1;color:#10213F}
  .pg{width:calc(210mm - 16mm);height:calc(297mm - 16mm);background:#fff;margin:8mm auto;position:relative;overflow:hidden;padding:0;box-sizing:border-box;page-break-inside:avoid;break-inside:avoid}
  .inner{position:absolute;inset:0;border:1px solid #D8C28B;pointer-events:none;z-index:10}
  .section{margin:0 40px 20px;border:1px solid #CBD7E5;border-radius:4px;overflow:hidden}
  @media print{body{background:#fff;margin:0;padding:0}.pg{border:0;overflow:hidden;page-break-after:avoid;break-after:avoid}.section{break-inside:avoid;page-break-inside:avoid}tr{break-inside:avoid;page-break-inside:avoid}}
</style></head><body><div class="pg"><div class="inner"></div>
  <header style="background:#102C55;color:#fff;padding:28px 40px 24px;position:relative">
    <div style="position:absolute;right:36px;top:26px;width:90px;height:90px;border:1px solid rgba(221,195,119,.4);border-radius:50%"></div>
    <div style="position:absolute;right:50px;top:40px;width:62px;height:62px;border:1px solid rgba(221,195,119,.25);border-radius:50%"></div>
    <div style="display:flex;align-items:center;gap:18px;position:relative">
      <div style="width:68px;height:68px;border:1px solid #D9BD70;border-radius:12px;background:#F8F1DF;display:flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden">${logo}</div>
      <div style="flex:1">
        <div style="font-size:10px;letter-spacing:2px;color:#D9BD70;font-weight:700;margin-bottom:6px">EXAMINATION DOCUMENT</div>
        <div style="font-size:18px;font-weight:800;letter-spacing:.25px">${SCHOOL_INFO.name}</div>
        <div style="font-size:10.5px;color:#C8D4E4;margin-top:6px">${SCHOOL_INFO.address}</div>
      </div>
    </div>
    <div style="margin-top:24px;display:flex;justify-content:space-between;align-items:end;position:relative">
      <div><div style="font-size:14px;font-weight:800;color:#C8D4E4;letter-spacing:1.2px">${exam.name} · ${acYear}</div><div style="font-size:29px;font-weight:800;margin-top:7px">ADMIT CARD</div></div>
    </div>
  </header>
  <div style="height:6px;background:#D9BD70"></div>
  <section style="margin:18px 40px 14px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
    ${[
      ["CANDIDATE", student.name],
      ["CLASS / SECTION", student.class],
      ["ADMIT NUMBER", admitNo],
    ]
      .map(
        ([label, value]) => `
      <div style="padding:12px 14px;border:1px solid #D8E1ED;background:#F6F9FC;border-radius:3px">
        <div style="font-size:9px;color:#728198;letter-spacing:1.2px;font-weight:700">${label}</div>
        <div style="margin-top:6px;font-size:14px;color:#102C55;font-weight:800">${value}</div>
      </div>`,
      )
      .join("")}
  </section>
  <section class="section" style="margin-bottom:14px">
    <div style="padding:11px 15px;background:#EDF3F9;border-bottom:1px solid #CBD7E5;display:flex;justify-content:space-between;align-items:center">
      <div style="color:#102C55;font-size:12px;font-weight:800;letter-spacing:1px">CANDIDATE DETAILS</div>
      <div style="font-size:9px;color:#728198;letter-spacing:1.1px">IDENTITY VERIFIED BY SCHOOL</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;padding:14px 16px;column-gap:32px">${premiumCandidateDetails(student)}</div>
  </section>
  <section class="section">
    <div style="padding:11px 15px;background:#102C55;color:#fff;display:flex;justify-content:space-between;align-items:center">
      <div style="font-size:12px;font-weight:800;letter-spacing:1px">EXAMINATION SCHEDULE</div>
      <div style="color:#D9BD70;font-size:9px;letter-spacing:1.1px">REPORT 15 MINUTES EARLY</div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:10.5px">
      <thead><tr style="background:#F5F8FB">${["S.No", "Subject", "Date", "Start", "End", "Marks"].map((h, i) => `<th style="text-align:${i === 0 ? "center" : "left"};${i === 0 ? "width:42px;" : ""}padding:8px 10px;color:#5E6F87;font-size:9px;letter-spacing:.7px;text-transform:uppercase">${h}</th>`).join("")}</tr></thead>
      <tbody>${scheduleRows(schedule, "#F9FBFD")}</tbody>
    </table>
  </section>
  <section style="margin:0 40px 12px;padding:10px 16px;border-left:4px solid #D9BD70;background:#F8F5ED;break-inside:avoid;page-break-inside:avoid">
    <div style="color:#102C55;font-size:11px;font-weight:800;letter-spacing:.8px;margin-bottom:8px">CANDIDATE INSTRUCTIONS</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;column-gap:24px">
      ${INSTRUCTIONS.slice(0, 4)
        .map(
          (ins, i) =>
            `<div style="display:flex;gap:7px;color:#50627A;font-size:10.5px;line-height:1.55;margin-bottom:4px"><span style="color:#B18B35;font-weight:800">${String(i + 1).padStart(2, "0")}</span>${ins}</div>`,
        )
        .join("")}
    </div>
  </section>
  <footer class="admit-footer" style="position:absolute;left:40px;right:40px;bottom:28px;padding:0;display:flex;align-items:flex-end;gap:20px;z-index:2">
    <div style="width:92px;height:92px;padding:5px;border:1px solid #BFCDDD;border-radius:3px;display:flex;align-items:center;justify-content:center;flex-direction:column;flex:0 0 auto;color:#102C55;font-size:8px;font-weight:800;letter-spacing:.4px;line-height:1;background:#F6F9FC;box-sizing:border-box">
      <img src="https://api.qrserver.com/v1/create-qr-code/?size=82x82&color=102c55&bgcolor=f6f9fc&data=${qrData}" width="80" height="80" style="display:block;width:80px;height:80px;object-fit:contain;flex:0 0 auto" alt="QR" onerror="this.style.display='none'" />
      <span style="font-size:8px;margin-top:2px">QR VERIFY</span>
    </div>
    <div style="flex:1;display:flex;align-items:flex-end;gap:28px;padding-bottom:2px">${ADMIT_SIGNATURES.map((s) => admitSignatureHtml(s.label, branding, "#102C55", s.kind)).join("")}</div>
  </footer>
  <div style="position:absolute;left:40px;right:40px;bottom:8px;padding:7px 0 0;border-top:1px solid #D9BD70;display:flex;justify-content:space-between;color:#8290A3;font-size:8px;z-index:2">
    <span>Issued by the Examination Office · ${admitNo}</span><span>School seal &amp; signature required</span>
  </div>
</div></body></html>`;
}

function buildHtml(
  student: Student,
  exam: Exam,
  _template: Template,
  branding: DocumentBranding = EMPTY_BRANDING,
  academicYear?: string,
): string {
  return buildPremiumHtml(student, exam, branding, academicYear);
}

// ─── Template Preview Card ─────────────────────────────────────────────────────
const TEMPLATES: {
  id: Template;
  label: string;
  sub: string;
  grad: [string, string];
  accent: string;
}[] = [
  {
    id: "premium",
    label: "Premium CBSE",
    sub: "Formal, refined & photo-free",
    grad: ["#102C55", "#183D6D"],
    accent: "#D9BD70",
  },
];

// ─── Main Component ────────────────────────────────────────────────────────────
export default function AdmitCardScreen() {
  const insets = useSafeAreaInsets();
  const { students, exams, classes, documentBranding } = useApp();
  const { user, authenticatedFetch } = useAuth();
  const isAdmin = user?.role === "admin";

  const [mode, setMode] = useState<Mode>("individual");
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [selectedClass, setSelectedClass] = useState("");
  const [portalAdmitSettings, setPortalAdmitSettings] = useState<any[]>([]);
  const [publishingPortal, setPublishingPortal] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [template, setTemplate] = useState<Template>("premium");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState("Generating PDF…");
  const actionInFlight = useRef(false);
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set());
  const [showExamPicker, setShowExamPicker] = useState(false);
  const [showClassPicker, setShowClassPicker] = useState(false);
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [pdfSaved, setPdfSaved] = useState<{
    filename: string;
    fileUri: string;
  } | null>(null);
  const [downloadReady, setDownloadReady] = useState<{
    url: string;
    filename: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (downloadReady?.url) URL.revokeObjectURL(downloadReady.url);
    };
  }, [downloadReady]);

  // ── Academic Session state ─────────────────────────────────────────────────
  const [academicSession, setAcademicSession] = useState(getAcademicYear);
  const [showSessionPicker, setShowSessionPicker] = useState(false);
  const [showCustomSessionInput, setShowCustomSessionInput] = useState(false);
  const [customSessionText, setCustomSessionText] = useState('');

  useEffect(() => {
    AsyncStorage.getItem(ACADEMIC_SESSION_KEY).then(savedSession => {
      if (savedSession?.trim()) setAcademicSession(savedSession);
    });
  }, []);

  const loadPortalAdmitSettings = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await authenticatedFetch("/admin/student-portal/overview");
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.admitCardSettings)) {
        setPortalAdmitSettings(data.admitCardSettings);
      }
    } catch {
      // Best-effort status sync
    }
  }, [authenticatedFetch, isAdmin]);

  useFocusEffect(
    useCallback(() => {
      void loadPortalAdmitSettings();
    }, [loadPortalAdmitSettings]),
  );

  const selectedExamPortalSetting = useMemo(() => {
    if (!selectedExam) return null;
    const examId = String(selectedExam.id).trim();
    const targetCls = String(selectedClass || "ALL").trim().toLowerCase().replace(/^class\s+/i, "");
    const exact = portalAdmitSettings.find(
      (s: any) =>
        String(s?.examId ?? "").trim() === examId &&
        String(s?.className ?? "").trim().toLowerCase().replace(/^class\s+/i, "") === targetCls,
    );
    if (exact) return exact;
    return (
      portalAdmitSettings.find(
        (s: any) =>
          String(s?.examId ?? "").trim() === examId &&
          String(s?.className ?? "").trim().toLowerCase() === "all",
      ) ?? null
    );
  }, [portalAdmitSettings, selectedExam, selectedClass]);

  const isSelectedExamPublishedToPortal = Boolean(selectedExamPortalSetting?.published);

  const togglePublishSelectedExamToPortal = useCallback(async () => {
    if (!selectedExam || !isAdmin) return;
    const nextPublished = !isSelectedExamPublishedToPortal;
    const scopeClass = selectedClass ? selectedClass : "ALL";
    setPublishingPortal(true);
    try {
      const res = await authenticatedFetch("/admin/student-portal/admit-cards", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId: String(selectedExam.id),
          className: scopeClass,
          generated: true,
          published: nextPublished,
          allowStudentDownload: selectedExamPortalSetting?.allowStudentDownload !== false,
          requireFeeClearance: selectedExamPortalSetting?.requireFeeClearance ?? true,
          requiredFeeScope: selectedExamPortalSetting?.requiredFeeScope || "annual",
          requiredFeeTypeIds: Array.isArray(selectedExamPortalSetting?.requiredFeeTypeIds)
            ? selectedExamPortalSetting.requiredFeeTypeIds
            : [],
          previousDuesRequired: Number(selectedExamPortalSetting?.previousDuesRequired) || 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Could not update publish status (HTTP ${res.status})`);
      }
      await loadPortalAdmitSettings();
      Alert.alert(
        nextPublished ? "Published to Students" : "Hidden from Students",
        nextPublished
          ? `Admit card for "${selectedExam.name}" (${scopeClass === "ALL" ? "All Classes" : scopeClass}) is now published in the Student Panel. Students with cleared fees can download it immediately.`
          : `Admit card for "${selectedExam.name}" (${scopeClass === "ALL" ? "All Classes" : scopeClass}) has been hidden from the Student Panel.`,
      );
    } catch (err: any) {
      Alert.alert("Update Failed", err?.message || "Could not update Student Portal admit card status.");
    } finally {
      setPublishingPortal(false);
    }
  }, [
    authenticatedFetch,
    isAdmin,
    isSelectedExamPublishedToPortal,
    loadPortalAdmitSettings,
    selectedClass,
    selectedExam,
    selectedExamPortalSetting,
  ]);

  const academicSessionOptions = useMemo(() => {
    const currentStartYear = Number(getAcademicYear().slice(0, 4));
    return Array.from({ length: 11 }, (_, index) => {
      const startYear = currentStartYear - 5 + index;
      return `${startYear}–${startYear + 1}`;
    });
  }, []);

  const selectAcademicSession = useCallback((session: string) => {
    setAcademicSession(session);
    setShowSessionPicker(false);
    void AsyncStorage.setItem(ACADEMIC_SESSION_KEY, session);
  }, []);

  const acYear = academicSession;
  const botPad = insets.bottom + 80;

  // ── Derived data ─────────────────────────────────────────────────────────────
  const classOptions = useMemo(() => {
    const all = students.filter((s) => s.status !== "graduated").map((s) => s.class).filter(Boolean);
    return Array.from(new Set(all)).sort();
  }, [students]);

  const filteredStudents = useMemo(() => {
    let list = students.filter((s) => s.status !== "graduated");
    if (selectedClass) list = list.filter((s) => s.class === selectedClass);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          s.class.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) =>
      a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }),
    );
  }, [students, selectedClass, search]);

  const bulkList = useMemo(() => {
    if (!selectedClass) return [];
    return students
      .filter((s) => s.class === selectedClass && s.status !== "graduated")
      .sort((a, b) =>
        a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }),
      );
  }, [students, selectedClass]);

  // ── Toggle bulk selection ─────────────────────────────────────────────────────
  const toggleBulk = useCallback((id: string) => {
    setBulkSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setBulkSelected((prev) =>
      prev.size === bulkList.length
        ? new Set()
        : new Set(bulkList.map((s) => s.id)),
    );
  }, [bulkList]);

  // ── Print helpers ─────────────────────────────────────────────────────────────
  const printStudent = useCallback(
    async (student: Student) => {
      if (!selectedExam) {
        Alert.alert("Select Exam", "Please select an exam first.");
        return;
      }
      if (actionInFlight.current) return;
      actionInFlight.current = true;
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setLoadingText("Opening print dialog…");
      setLoading(true);
      try {
        const html = buildHtml(
          student,
          selectedExam,
          template,
          documentBranding,
          academicSession,
        );
        await sharedPrintHtml(html, `Admit Card – ${student.name}`, 0);
      } catch (e: any) {
        if (!e?.message?.toLowerCase?.().includes("cancel"))
          Alert.alert("Error", e?.message ?? "Print failed");
      } finally {
        actionInFlight.current = false;
        setLoading(false);
      }
    },
    [selectedExam, template, documentBranding, academicSession],
  );

  const downloadStudent = useCallback(
    async (student: Student) => {
      if (!selectedExam) {
        Alert.alert("Select Exam", "Please select an exam first.");
        return;
      }
      if (actionInFlight.current) return;
      actionInFlight.current = true;
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setLoadingText("Generating admit card PDF…");
      setLoading(true);
      try {
        const html = buildHtml(
          student,
          selectedExam,
          template,
          documentBranding,
          academicSession,
        );
        const url = await downloadHtmlAsPdf(
          html,
          `Admit Card – ${student.name}`,
          ".pg",
          'img[alt="QR"]',
          Platform.OS === "web" ? false : true,
          Platform.OS !== "web"
            ? (fn, uri) => setPdfSaved({ filename: fn, fileUri: uri })
            : undefined,
        );
        if (url && Platform.OS === "web") {
          setDownloadReady({ url, filename: `Admit Card – ${student.name}.pdf` });
        }
      } catch (e: any) {
        if (!e?.message?.toLowerCase?.().includes("cancel"))
          Alert.alert("PDF Error", e?.message ?? "Download failed");
      } finally {
        actionInFlight.current = false;
        setLoading(false);
      }
    },
    [selectedExam, template, documentBranding, academicSession],
  );

  const bulkPrint = useCallback(async () => {
    if (!selectedExam) {
      Alert.alert("Select Exam", "Please select an exam first.");
      return;
    }
    const list = bulkList.filter(
      (s) => bulkSelected.size === 0 || bulkSelected.has(s.id),
    );
    if (list.length === 0) {
      Alert.alert("No Students", "No students found for this class.");
      return;
    }
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setLoadingText(`Preparing ${list.length} admit card${list.length === 1 ? "" : "s"} to print…`);
    setLoading(true);
    try {
      await printMultipleHtmlsAsPdf(
        {
          count: list.length,
          getPage: (index) =>
            buildHtml(
              list[index],
              selectedExam,
              template,
              documentBranding,
              academicSession,
            ),
        },
        `Admit Cards – Class ${selectedClass}`,
        0,
        (done, total) => setLoadingText(`Preparing print (${done}/${total})…`),
      );
    } catch (e: any) {
      if (!e?.message?.toLowerCase?.().includes("cancel"))
        Alert.alert("Error", e?.message ?? "Print failed");
    } finally {
      actionInFlight.current = false;
      setLoading(false);
    }
  }, [
    selectedExam,
    template,
    bulkList,
    bulkSelected,
    selectedClass,
    documentBranding,
    academicSession,
  ]);

  const bulkDownload = useCallback(async () => {
    if (!selectedExam) {
      Alert.alert("Select Exam", "Please select an exam first.");
      return;
    }
    const list = bulkList.filter(
      (s) => bulkSelected.size === 0 || bulkSelected.has(s.id),
    );
    if (list.length === 0) {
      Alert.alert("No Students", "No students found for this class.");
      return;
    }
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setLoadingText(`Generating ${list.length} admit card${list.length === 1 ? "" : "s"}…`);
    setLoading(true);
    try {
      const url = await downloadMultipleHtmlsAsPdf(
        {
          count: list.length,
          getPage: (index) =>
            buildHtml(
              list[index],
              selectedExam,
              template,
              documentBranding,
              academicSession,
            ),
        },
        `Admit Cards – Class ${selectedClass}`,
        ".pg",
        Platform.OS === "web" ? false : true,
        Platform.OS !== "web"
          ? (fn, uri) => setPdfSaved({ filename: fn, fileUri: uri })
          : undefined,
        0,
        (done, total) => setLoadingText(`Generating admit cards (${done}/${total})…`),
      );
      if (url && Platform.OS === "web") {
        setDownloadReady({
          url,
          filename: `Admit Cards – Class ${selectedClass}.pdf`,
        });
      }
    } catch (e: any) {
      if (!e?.message?.toLowerCase?.().includes("cancel"))
        Alert.alert("PDF Error", e?.message ?? "Download failed");
    } finally {
      actionInFlight.current = false;
      setLoading(false);
    }
  }, [
    selectedExam,
    template,
    bulkList,
    bulkSelected,
    selectedClass,
    documentBranding,
    academicSession,
  ]);

  const openPreview = useCallback(
    (student: Student) => {
      if (!selectedExam) {
        Alert.alert("Select Exam", "Please select an exam first.");
        return;
      }
      setPreviewStudent(student);
      setPreviewVisible(true);
    },
    [selectedExam],
  );

  // ── Render helpers ────────────────────────────────────────────────────────────
  const currentTemplate = TEMPLATES.find((t) => t.id === template)!;

  const renderStudentRow = useCallback(
    ({ item }: { item: Student }) => {
      const isSelected = bulkSelected.has(item.id);
      const clr = studentColor(item.name);
      return (
        <TouchableOpacity
          style={[st.studentRow, isSelected && st.studentRowSelected]}
          activeOpacity={0.82}
          onPress={() =>
            mode === "class" ? toggleBulk(item.id) : openPreview(item)
          }
          onLongPress={() => mode === "individual" && openPreview(item)}
        >
          {mode === "class" && (
            <View
              style={[
                st.checkbox,
                isSelected && {
                  backgroundColor: "#2563EB",
                  borderColor: "#2563EB",
                },
              ]}
            >
              {isSelected && <Feather name="check" size={13} color="#fff" />}
            </View>
          )}
          <View style={[st.rowAvatar, { backgroundColor: clr }]}>
            <Text style={st.rowAvatarTxt}>{getInitials(item.name)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.rowName}>{item.name}</Text>
            <Text style={st.rowMeta}>
              Class {item.class} • Roll {item.rollNumber}
            </Text>
          </View>
          {mode === "individual" && (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TouchableOpacity
                style={st.rowBtn}
                onPress={() => openPreview(item)}
                activeOpacity={0.8}
              >
                <Feather name="eye" size={14} color="#2563EB" />
              </TouchableOpacity>
              <TouchableOpacity
                style={st.rowBtn}
                onPress={() => printStudent(item)}
                activeOpacity={0.8}
              >
                <Feather name="printer" size={14} color="#10B981" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.rowBtn, { backgroundColor: "#FEF3C7" }]}
                onPress={() => downloadStudent(item)}
                activeOpacity={0.8}
              >
                <Feather name="download" size={14} color="#D97706" />
              </TouchableOpacity>
            </View>
          )}
        </TouchableOpacity>
      );
    },
    [
      mode,
      bulkSelected,
      toggleBulk,
      openPreview,
      printStudent,
      downloadStudent,
    ],
  );

  // ── Preview Modal ─────────────────────────────────────────────────────────────
  const renderPreviewModal = () => {
    if (!previewStudent || !selectedExam) return null;
    const schedule = buildSchedule(selectedExam, previewStudent.class);
    const admitNo = getAdmitNo(previewStudent.id, selectedExam.id);
    const tmpl = currentTemplate;
    return (
      <Modal
        visible={previewVisible}
        animationType="slide"
        onRequestClose={() => setPreviewVisible(false)}
      >
        <View style={{ flex: 1, backgroundColor: "#0f172a" }}>
          {/* Preview header */}
          <View
            style={[
              pm.header,
              { paddingTop: insets.top + 12, backgroundColor: "#102C55" },
            ]}
          >
            <TouchableOpacity
              onPress={() => setPreviewVisible(false)}
              style={pm.backBtn}
            >
              <Feather name="x" size={22} color="#fff" />
            </TouchableOpacity>
            <Text style={pm.headerTitle}>Admit Card Preview</Text>
            <Text style={pm.headerSub}>{tmpl.label}</Text>
          </View>

          {/* Scrollable card */}
          <ScrollView
            style={{ flex: 1, backgroundColor: "#0f172a" }}
            contentContainerStyle={{
              padding: 16,
              paddingBottom: insets.bottom + 16,
            }}
          >
            {/* Card */}
            <View style={pm.card}>
              {/* Card header */}
              <View style={[pm.cardHeader, { backgroundColor: "#102C55" }]}>
                <View
                  style={[
                    pm.schoolLogo,
                    { borderColor: tmpl.accent, overflow: "hidden" },
                  ]}
                >
                  {documentBranding.logoDataUrl ? (
                    <Image
                      source={{ uri: documentBranding.logoDataUrl }}
                      style={pm.schoolLogoImage}
                      resizeMode="contain"
                    />
                  ) : (
                    <Text style={[pm.schoolLogoTxt, { color: "#102C55" }]}>
                      DAK
                    </Text>
                  )}
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={[pm.schoolEyebrow, { color: "#D9BD70" }]}>
                    EXAMINATION DOCUMENT
                  </Text>
                  <Text style={pm.schoolName}>{SCHOOL_INFO.name}</Text>
                  <Text style={pm.schoolAddr}>{SCHOOL_INFO.address}</Text>
                </View>
                <View style={[pm.admitBadge, { borderColor: "#D9BD70" }]}>
                  <Text style={[pm.admitBadgeTxt, { color: "#D9BD70" }]}>
                    ADMIT CARD
                  </Text>
                </View>
              </View>

              {/* Accent bar */}
              <View style={[pm.accentBar, { backgroundColor: "#D9BD70" }]} />

              {/* Exam info chips */}
              <View style={pm.examBar}>
                {[
                  ["Examination", selectedExam.name],
                  ["Class", selectedExam.class],
                  ["Year", acYear],
                  ["Admit No.", admitNo],
                ].map(([l, v]) => (
                  <View key={l} style={pm.examChip}>
                    <Text style={pm.examChipLabel}>{l}</Text>
                    <Text style={pm.examChipValue}>{v}</Text>
                  </View>
                ))}
              </View>

              {/* Candidate details — deliberately photo-free */}
              <View style={pm.candidateDetails}>
                <View style={pm.candidateDetailsHeader}>
                  <Text style={pm.candidateDetailsTitle}>
                    CANDIDATE DETAILS
                  </Text>
                  <Text style={pm.candidateDetailsMeta}>
                    IDENTITY VERIFIED BY SCHOOL
                  </Text>
                </View>
                <View style={pm.detailsGrid}>
                  {[
                    ["Father’s Name", previewStudent.fatherName || "—"],
                    ["Mother’s Name", previewStudent.motherName || "—"],
                    ["Date of Birth", fmtDate(previewStudent.dateOfBirth)],
                    ["Roll Number", previewStudent.rollNumber || "—"],
                    ["Age", `${calcAge(previewStudent.dateOfBirth)} Years`],
                  ].map(([l, v]) => (
                    <View key={l} style={pm.detailCell}>
                      <Text style={pm.detailLabel}>{l}</Text>
                      <Text style={pm.detailValue}>{v}</Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Schedule */}
              <View style={pm.section}>
                <View
                  style={[pm.sectionHeader, { backgroundColor: "#102C55" }]}
                >
                  <Text style={pm.sectionHeaderTxt}>
                    📅 EXAMINATION SCHEDULE
                  </Text>
                  <Text style={pm.scheduleNote}>REPORT 15 MINUTES EARLY</Text>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    backgroundColor: "#F8FAFF",
                    padding: 8,
                  }}
                >
                  {["Subject", "Date", "Start", "End", "Marks"].map((h, i) => (
                    <Text
                      key={h}
                      style={[pm.schedHead, i === 0 && { flex: 2 }]}
                    >
                      {h}
                    </Text>
                  ))}
                </View>
                {schedule.map((row, i) => (
                  <View
                    key={row.subject}
                    style={[
                      pm.schedRow,
                      i % 2 === 1 && { backgroundColor: "#F8FAFF" },
                    ]}
                  >
                    <Text
                      style={[pm.schedCell, { flex: 2, fontWeight: "700" }]}
                    >
                      {row.subject}
                    </Text>
                    <Text style={pm.schedCell}>{fmtDate(row.date)}</Text>
                    <Text style={pm.schedCell}>{row.startTime}</Text>
                    <Text style={pm.schedCell}>{row.endTime}</Text>
                    <Text style={pm.schedCell}>{row.maxMarks}</Text>
                  </View>
                ))}
              </View>

              {/* Instructions preview */}
              <View style={pm.instrSection}>
                <Text style={pm.instrTitle}>CANDIDATE INSTRUCTIONS</Text>
                <View style={pm.instrGrid}>
                  {INSTRUCTIONS.slice(0, 4).map((ins, i) => (
                    <Text key={i} style={pm.instrItem}>
                      <Text style={pm.instrNumber}>
                        {String(i + 1).padStart(2, "0")}{" "}
                      </Text>
                      {ins}
                    </Text>
                  ))}
                </View>
              </View>

              {/* Signatures */}
              <View style={pm.sigRow}>
                {[
                  { label: "Principal", kind: "principal" as const },
                  { label: "Student", kind: "student" as const },
                ].map((s) => (
                  <View key={s.kind} style={pm.sigBox}>
                    <View style={[pm.sigLine, { borderTopColor: "#102C55" }]}>
                      {s.kind === "principal" &&
                        (documentBranding.principalSignatureDataUrl ||
                          documentBranding.signatureDataUrl) && (
                          <Image
                            source={{
                              uri:
                                documentBranding.principalSignatureDataUrl ||
                                documentBranding.signatureDataUrl!,
                            }}
                            style={pm.signatureImage}
                            resizeMode="contain"
                          />
                        )}
                    </View>
                    <Text style={[pm.sigTxt, { color: "#102C55" }]}>
                      {s.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Action buttons */}
            <View style={pm.actions}>
              <TouchableOpacity
                style={pm.printBtn}
                onPress={() => {
                  setPreviewVisible(false);
                  setTimeout(() => printStudent(previewStudent), 280);
                }}
                activeOpacity={0.85}
              >
                <LinearGradient colors={tmpl.grad} style={pm.btnGrad}>
                  <Feather name="printer" size={18} color="#fff" />
                  <Text style={pm.btnTxt}>Print</Text>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity
                style={pm.dlBtn}
                onPress={() => {
                  setPreviewVisible(false);
                  setTimeout(() => downloadStudent(previewStudent), 280);
                }}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={["#D97706", "#F59E0B"]}
                  style={pm.btnGrad}
                >
                  <Feather name="download" size={18} color="#fff" />
                  <Text style={pm.btnTxt}>Download PDF</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>
    );
  };

  // ── Main screen ───────────────────────────────────────────────────────────────
  return (
    <View style={st.container}>
      <PDFSavedModal
        visible={!!pdfSaved}
        filename={pdfSaved?.filename ?? ""}
        fileUri={pdfSaved?.fileUri}
        onDismiss={() => setPdfSaved(null)}
      />
      {/* ── Page Header */}
      <LinearGradient
        colors={["#1e3a8a", "#2563EB"]}
        style={[st.pageHeader, { paddingTop: insets.top + 12 }]}
      >
        <View style={st.phInner}>
          <View>
            <Text style={st.phTitle}>Admit Cards</Text>
            <Text style={st.phSub}>
              {students.filter((s) => s.status !== "graduated").length} students • {exams.length} exams • {acYear}
            </Text>
          </View>
          <View style={st.phBadge}>
            <Feather name="file-text" size={20} color="#fff" />
          </View>
        </View>

        {/* Mode tabs */}
        <View style={st.modeTabs}>
          {(
            [
              ["individual", "person", "Individual"],
              ["class", "users", "Class / Bulk"],
            ] as const
          ).map(([m, icon, label]) => (
            <TouchableOpacity
              key={m}
              style={[st.modeTab, mode === m && st.modeTabActive]}
              onPress={() => {
                setMode(m);
                setBulkSelected(new Set());
              }}
              activeOpacity={0.8}
            >
              <Feather
                name={icon as any}
                size={15}
                color={mode === m ? "#1e3a8a" : "rgba(255,255,255,0.8)"}
              />
              <Text style={[st.modeTabTxt, mode === m && { color: "#1e3a8a" }]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </LinearGradient>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: botPad }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={st.body}>
          {/* ── Filters ────────────────────────────────────────────────────────── */}
          <View style={st.section}>
            <Text style={st.sectionTitle}>Filters</Text>
            <View style={st.filterRow}>
              {/* Exam selector */}
              <TouchableOpacity
                style={[st.picker, { flex: 3 }]}
                onPress={() => setShowExamPicker(true)}
                activeOpacity={0.85}
              >
                <Feather
                  name="book-open"
                  size={15}
                  color={selectedExam ? "#2563EB" : "#94A3B8"}
                />
                <Text
                  style={[st.pickerTxt, selectedExam && { color: "#0F172A" }]}
                  numberOfLines={1}
                >
                  {selectedExam ? selectedExam.name : "Select Exam…"}
                </Text>
                <Feather name="chevron-down" size={14} color="#94A3B8" />
              </TouchableOpacity>

              {/* Class selector */}
              <TouchableOpacity
                style={[st.picker, { flex: 2 }]}
                onPress={() => setShowClassPicker(true)}
                activeOpacity={0.85}
              >
                <Feather
                  name="layers"
                  size={15}
                  color={selectedClass ? "#2563EB" : "#94A3B8"}
                />
                <Text
                  style={[st.pickerTxt, selectedClass && { color: "#0F172A" }]}
                >
                  {selectedClass || "Class…"}
                </Text>
                <Feather name="chevron-down" size={14} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* Academic Session selector */}
            <View style={st.sessionCard}>
              <Text style={st.sessionCardLabel}>Academic Session</Text>
              <TouchableOpacity
                style={st.sessionCardPicker}
                onPress={() => setShowSessionPicker(true)}
                activeOpacity={0.7}
              >
                <Feather name="calendar" size={16} color="#059669" />
                <Text style={st.sessionCardTxt}>{academicSession}</Text>
                <Feather name="chevron-down" size={16} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* Selected exam info */}
            {selectedExam && (
              <View style={st.examInfo}>
                <View style={{ flex: 1 }}>
                  <Text style={st.examInfoName}>{selectedExam.name}</Text>
                  <Text style={st.examInfoMeta}>
                    Class {selectedExam.class} • {fmtDate(selectedExam.date)} •{" "}
                    {selectedExam.subjects.length} subjects
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedExam(null)}
                  style={st.clearBtn}
                >
                  <Feather name="x" size={14} color="#64748B" />
                </TouchableOpacity>
              </View>
            )}

            {/* 1-Tap Direct Publish to Student Portal for Selected Exam */}
            {isAdmin && selectedExam && (
              <TouchableOpacity
                style={[
                  st.portalPublishBtn,
                  isSelectedExamPublishedToPortal && st.portalPublishBtnActive,
                ]}
                onPress={() => void togglePublishSelectedExamToPortal()}
                disabled={publishingPortal}
                activeOpacity={0.85}
              >
                {publishingPortal ? (
                  <ActivityIndicator size="small" color={isSelectedExamPublishedToPortal ? "#065F46" : "#FFFFFF"} />
                ) : (
                  <Feather
                    name={isSelectedExamPublishedToPortal ? "check-circle" : "upload-cloud"}
                    size={16}
                    color={isSelectedExamPublishedToPortal ? "#065F46" : "#FFFFFF"}
                  />
                )}
                <Text
                  style={[
                    st.portalPublishTxt,
                    isSelectedExamPublishedToPortal && { color: "#065F46" },
                  ]}
                  numberOfLines={1}
                >
                  {isSelectedExamPublishedToPortal
                    ? `Published to Student Portal (${selectedClass || "All Classes"})`
                    : `Publish to Student Portal (${selectedClass || "All Classes"})`}
                </Text>
              </TouchableOpacity>
            )}

            {/* Quick link to Student Portal Per-Exam Publishing & Fee Clearance */}
            <TouchableOpacity
              style={st.portalRulesBtn}
              onPress={() =>
                router.push({
                  pathname: "/admin-student-portal" as any,
                  params: {
                    tab: "admit",
                    ...(selectedExam?.id ? { examId: String(selectedExam.id) } : {}),
                  },
                })
              }
              activeOpacity={0.82}
            >
              <Feather name="shield" size={15} color="#4338CA" />
              <Text style={st.portalRulesTxt} numberOfLines={1}>
                {selectedExam
                  ? `Student Portal Publish & Fee Rules (${selectedExam.name})`
                  : "Student Portal Admit Card Publish & Fee Rules"}
              </Text>
              <Feather name="chevron-right" size={15} color="#4338CA" />
            </TouchableOpacity>
          </View>

          {/* ── Template Picker ──────────────────────────────────────────────── */}
          <View style={st.section}>
            <Text style={st.sectionTitle}>Design Template</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -16 }}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
            >
              {TEMPLATES.map((tmpl) => (
                <TouchableOpacity
                  key={tmpl.id}
                  style={[
                    st.tmplCard,
                    template === tmpl.id && st.tmplCardActive,
                  ]}
                  onPress={() => setTemplate(tmpl.id)}
                  activeOpacity={0.85}
                >
                  <LinearGradient colors={tmpl.grad} style={st.tmplThumb}>
                    {/* Mini admit card preview */}
                    <View style={st.tmplMiniHeader} />
                    <View
                      style={[st.tmplAccent, { backgroundColor: tmpl.accent }]}
                    />
                    <View style={st.tmplMiniLines}>
                      <View style={st.tmplLine} />
                      <View style={[st.tmplLine, { width: "70%" }]} />
                      <View
                        style={[st.tmplLine, { width: "85%", marginTop: 6 }]}
                      />
                      <View style={[st.tmplLine, { width: "60%" }]} />
                    </View>
                    <View style={st.tmplMiniTable}>
                      {[0, 1, 2].map((i) => (
                        <View
                          key={i}
                          style={[
                            st.tmplTableRow,
                            i === 0 && {
                              backgroundColor: "rgba(255,255,255,0.3)",
                            },
                          ]}
                        />
                      ))}
                    </View>
                  </LinearGradient>
                  <View style={st.tmplInfo}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text style={st.tmplLabel}>{tmpl.label}</Text>
                      {template === tmpl.id && (
                        <Feather
                          name="check-circle"
                          size={14}
                          color="#2563EB"
                        />
                      )}
                    </View>
                    <Text style={st.tmplSub}>{tmpl.sub}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* ── Individual Mode ──────────────────────────────────────────────── */}
          {mode === "individual" && (
            <View style={st.section}>
              <View style={st.sectionRow}>
                <Text style={st.sectionTitle}>
                  Students{" "}
                  {filteredStudents.length > 0
                    ? `(${filteredStudents.length})`
                    : ""}
                </Text>
              </View>
              {/* Search */}
              <View style={st.searchBar}>
                <Feather name="search" size={16} color="#94A3B8" />
                <TextInput
                  style={st.searchInput}
                  placeholder="Search by name, roll no., class…"
                  placeholderTextColor="#94A3B8"
                  value={search}
                  onChangeText={setSearch}
                />
                {search.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setSearch("")}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Feather name="x" size={15} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>

              {filteredStudents.length === 0 ? (
                <View style={st.empty}>
                  <Feather name="users" size={36} color="#CBD5E1" />
                  <Text style={st.emptyTxt}>
                    {students.filter((s) => s.status !== "graduated").length === 0
                      ? "No students added yet."
                      : "No students match your filters."}
                  </Text>
                </View>
              ) : (
                filteredStudents.map((item) => (
                  <React.Fragment key={item.id}>
                    {renderStudentRow({ item })}
                  </React.Fragment>
                ))
              )}
            </View>
          )}

          {/* ── Class Bulk Mode ──────────────────────────────────────────────── */}
          {mode === "class" && (
            <View style={st.section}>
              {!selectedClass ? (
                <View style={st.empty}>
                  <Feather name="layers" size={36} color="#CBD5E1" />
                  <Text style={st.emptyTxt}>
                    Select a class above to generate bulk admit cards.
                  </Text>
                </View>
              ) : (
                <>
                  {/* Bulk action bar */}
                  <View style={st.bulkBar}>
                    <TouchableOpacity
                      style={st.selectAllBtn}
                      onPress={toggleAll}
                      activeOpacity={0.8}
                    >
                      <View
                        style={[
                          st.checkbox,
                          bulkSelected.size === bulkList.length &&
                            bulkList.length > 0 && {
                              backgroundColor: "#2563EB",
                              borderColor: "#2563EB",
                            },
                        ]}
                      >
                        {bulkSelected.size === bulkList.length &&
                          bulkList.length > 0 && (
                            <Feather name="check" size={13} color="#fff" />
                          )}
                      </View>
                      <Text style={st.selectAllTxt}>
                        {bulkSelected.size === 0
                          ? "Select All"
                          : `${bulkSelected.size} / ${bulkList.length} selected`}
                      </Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    <TouchableOpacity
                      style={st.bulkPrintBtn}
                      onPress={bulkPrint}
                      activeOpacity={0.85}
                    >
                      <Feather name="printer" size={15} color="#fff" />
                      <Text style={st.bulkBtnTxt}>Print All</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={st.bulkDlBtn}
                      onPress={bulkDownload}
                      activeOpacity={0.85}
                    >
                      <Feather name="download" size={15} color="#fff" />
                      <Text style={st.bulkBtnTxt}>PDF</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Student list */}
                  {bulkList.length === 0 ? (
                    <View style={st.empty}>
                      <Text style={st.emptyTxt}>
                        No students in class {selectedClass}.
                      </Text>
                    </View>
                  ) : (
                    bulkList.map((item) => (
                      <React.Fragment key={item.id}>
                        {renderStudentRow({ item })}
                      </React.Fragment>
                    ))
                  )}
                </>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* ── Loading Overlay ─────────────────────────────────────────────────── */}
      {loading && (
        <View style={st.loadingOverlay}>
          <View style={st.loadingBox}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={st.loadingTxt}>{loadingText}</Text>
          </View>
        </View>
      )}

      {downloadReady && Platform.OS === "web" && (
        <View style={st.downloadReadyCard}>
          <View style={st.downloadReadyIcon}>
            <Feather name="check" size={18} color="#15803D" />
          </View>
          <View style={st.downloadReadyCopy}>
            <Text style={st.downloadReadyTitle}>PDF is ready</Text>
            <Text style={st.downloadReadySub} numberOfLines={1}>
              Click Download PDF to save it to your device.
            </Text>
          </View>
          <TouchableOpacity
            style={st.downloadReadyBtn}
            onPress={() => {
              const current = downloadReady;
              if (!current) return;
              const anchor = document.createElement("a");
              anchor.href = current.url;
              anchor.download = current.filename;
              anchor.rel = "noopener";
              anchor.click();
            }}
            activeOpacity={0.8}
          >
            <Feather name="download" size={14} color="#fff" />
            <Text style={st.downloadReadyBtnTxt}>Download PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={st.downloadReadyClose}
            onPress={() => {
              if (downloadReady.url) URL.revokeObjectURL(downloadReady.url);
              setDownloadReady(null);
            }}
            activeOpacity={0.7}
          >
            <Feather name="x" size={16} color="#64748B" />
          </TouchableOpacity>
        </View>
      )}

      {/* ── Exam Picker Modal ────────────────────────────────────────────────── */}
      <Modal
        visible={showExamPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowExamPicker(false)}
      >
        <View style={mo.overlay}>
          <View style={mo.sheet}>
            <View style={mo.sheetHeader}>
              <Text style={mo.sheetTitle}>Select Exam</Text>
              <TouchableOpacity onPress={() => setShowExamPicker(false)}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={mo.sheetScroll}>
              {exams.length === 0 ? (
                <Text style={mo.emptyTxt}>
                  No exams created yet. Go to the Exams tab to create one.
                </Text>
              ) : (
                exams.map((exam) => (
                  <TouchableOpacity
                    key={exam.id}
                    style={[
                      mo.item,
                      selectedExam?.id === exam.id && mo.itemActive,
                    ]}
                    onPress={() => {
                      setSelectedExam(exam);
                      setShowExamPicker(false);
                      if (!selectedClass && exam.class)
                        setSelectedClass(exam.class);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={mo.itemIcon}>
                      <Feather
                        name="book-open"
                        size={18}
                        color={
                          selectedExam?.id === exam.id ? "#fff" : "#2563EB"
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          mo.itemName,
                          selectedExam?.id === exam.id && { color: "#fff" },
                        ]}
                      >
                        {exam.name}
                      </Text>
                      <Text
                        style={[
                          mo.itemMeta,
                          selectedExam?.id === exam.id && {
                            color: "rgba(255,255,255,0.75)",
                          },
                        ]}
                      >
                        Class {exam.class} • {fmtDate(exam.date)} •{" "}
                        {exam.subjects.length} subjects
                      </Text>
                    </View>
                    {selectedExam?.id === exam.id && (
                      <Feather name="check" size={18} color="#fff" />
                    )}
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Class Picker Modal ───────────────────────────────────────────────── */}
      <Modal
        visible={showClassPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowClassPicker(false)}
      >
        <View style={mo.overlay}>
          <View style={mo.sheet}>
            <View style={mo.sheetHeader}>
              <Text style={mo.sheetTitle}>Select Class</Text>
              <TouchableOpacity onPress={() => setShowClassPicker(false)}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={mo.sheetScroll}>
              <TouchableOpacity
                style={[mo.item, !selectedClass && mo.itemActive]}
                onPress={() => {
                  setSelectedClass("");
                  setShowClassPicker(false);
                }}
                activeOpacity={0.8}
              >
                <Text
                  style={[mo.itemName, !selectedClass && { color: "#fff" }]}
                >
                  All Classes
                </Text>
                {!selectedClass && (
                  <Feather name="check" size={18} color="#fff" />
                )}
              </TouchableOpacity>
              {classOptions.map((cls) => (
                <TouchableOpacity
                  key={cls}
                  style={[mo.item, selectedClass === cls && mo.itemActive]}
                  onPress={() => {
                    setSelectedClass(cls);
                    setShowClassPicker(false);
                    setBulkSelected(new Set());
                  }}
                  activeOpacity={0.8}
                >
                  <View style={mo.itemIcon}>
                    <Feather
                      name="layers"
                      size={18}
                      color={selectedClass === cls ? "#fff" : "#2563EB"}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        mo.itemName,
                        selectedClass === cls && { color: "#fff" },
                      ]}
                    >
                      Class {cls}
                    </Text>
                    <Text
                      style={[
                        mo.itemMeta,
                        selectedClass === cls && {
                          color: "rgba(255,255,255,0.75)",
                        },
                      ]}
                    >
                      {students.filter((s) => s.class === cls && s.status !== "graduated").length} students
                    </Text>
                  </View>
                  {selectedClass === cls && (
                    <Feather name="check" size={18} color="#fff" />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Academic Session Picker Modal ──────────────────────────────────── */}
      <Modal visible={showSessionPicker} animationType="slide" transparent>
        <View style={so.modalBg}>
          <View style={so.pickerModal}>
            <View style={so.pickerModalHeader}>
              <Text style={so.pickerModalTitle}>Select Academic Session</Text>
              <TouchableOpacity onPress={() => setShowSessionPicker(false)} activeOpacity={0.7}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {/* ── Add Custom Session ── */}
              {showCustomSessionInput ? (
                <View style={so.customSessionRow}>
                  <TextInput
                    style={so.customSessionInput}
                    value={customSessionText}
                    onChangeText={setCustomSessionText}
                    placeholder="e.g. 2035–2036"
                    placeholderTextColor="#94A3B8"
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={() => {
                      const trimmed = customSessionText.trim();
                      if (trimmed) { selectAcademicSession(trimmed); }
                      setShowCustomSessionInput(false);
                      setCustomSessionText('');
                    }}
                  />
                  <TouchableOpacity
                    style={so.customSessionConfirm}
                    activeOpacity={0.7}
                    onPress={() => {
                      const trimmed = customSessionText.trim();
                      if (trimmed) { selectAcademicSession(trimmed); }
                      setShowCustomSessionInput(false);
                      setCustomSessionText('');
                    }}
                  >
                    <Feather name="check" size={18} color="#fff" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={so.customSessionCancel}
                    activeOpacity={0.7}
                    onPress={() => { setShowCustomSessionInput(false); setCustomSessionText(''); }}
                  >
                    <Feather name="x" size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={so.addCustomSessionBtn}
                  activeOpacity={0.7}
                  onPress={() => setShowCustomSessionInput(true)}
                >
                  <Feather name="plus-circle" size={16} color="#059669" />
                  <Text style={so.addCustomSessionTxt}>Add Custom Session</Text>
                </TouchableOpacity>
              )}
              {academicSessionOptions.map(session => (
                <TouchableOpacity
                  key={session}
                  style={[so.pickerItem, academicSession === session && so.pickerItemActive]}
                  onPress={() => selectAcademicSession(session)}
                  activeOpacity={0.7}
                >
                  <Text style={[so.pickerItemTxt, academicSession === session && { color: '#059669' }]}>
                    {session}
                  </Text>
                  {academicSession === session && <Feather name="check-circle" size={18} color="#059669" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {renderPreviewModal()}
    </View>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────
const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFF" },

  // Header
  pageHeader: { paddingHorizontal: 20, paddingBottom: 16 },
  phInner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  phTitle: {
    fontSize: 26,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: -0.5,
  },
  phSub: { fontSize: 13, color: "rgba(255,255,255,0.75)", marginTop: 2 },
  phBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  modeTabs: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modeTabActive: { backgroundColor: "#fff" },
  modeTabTxt: {
    fontSize: 13,
    fontWeight: "700",
    color: "rgba(255,255,255,0.85)",
  },

  // Body
  body: { padding: 16, gap: 20 },
  section: { gap: 12 },
  sectionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.2,
  },

  // Filters
  filterRow: { flexDirection: "row", gap: 10 },
  picker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fff",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  pickerTxt: { flex: 1, fontSize: 14, color: "#94A3B8", fontWeight: "500" },
  examInfo: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    gap: 10,
  },
  examInfoName: { fontSize: 13, fontWeight: "700", color: "#1e3a8a" },
  examInfoMeta: { fontSize: 11, color: "#64748B", marginTop: 2 },
  portalPublishBtn: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#059669",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  portalPublishBtnActive: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  portalPublishTxt: { fontSize: 13, fontWeight: "800", color: "#FFFFFF" },
  portalRulesBtn: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  portalRulesTxt: { flex: 1, fontSize: 12.5, fontWeight: "700", color: "#3730A3" },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },

  // Template cards
  tmplCard: {
    width: 160,
    backgroundColor: "#fff",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  tmplCardActive: {
    borderColor: "#2563EB",
    shadowColor: "#2563EB",
    shadowOpacity: 0.18,
  },
  tmplThumb: { height: 110, padding: 10, overflow: "hidden" },
  tmplMiniHeader: {
    height: 18,
    backgroundColor: "rgba(255,255,255,0.25)",
    borderRadius: 4,
    marginBottom: 5,
  },
  tmplAccent: { height: 2.5, borderRadius: 2, marginBottom: 8 },
  tmplMiniLines: { gap: 4 },
  tmplLine: {
    height: 5,
    backgroundColor: "rgba(255,255,255,0.2)",
    borderRadius: 3,
    width: "100%",
  },
  tmplMiniTable: { marginTop: 8, gap: 3 },
  tmplTableRow: {
    height: 7,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderRadius: 2,
  },
  tmplInfo: { padding: 10, gap: 3 },
  tmplLabel: { fontSize: 13, fontWeight: "800", color: "#0F172A" },
  tmplSub: { fontSize: 11, color: "#64748B" },

  // Search
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  searchInput: { flex: 1, fontSize: 14, color: "#0F172A" },

  // Student rows
  studentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  studentRowSelected: { borderColor: "#BFDBFE", backgroundColor: "#EFF6FF" },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  rowAvatar: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  rowAvatarTxt: { fontSize: 14, fontWeight: "900", color: "#fff" },
  rowName: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  rowMeta: { fontSize: 12, color: "#64748B", marginTop: 2 },
  rowBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },

  // Bulk bar
  bulkBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  selectAllBtn: { flexDirection: "row", alignItems: "center", gap: 8 },
  selectAllTxt: { fontSize: 13, fontWeight: "600", color: "#0F172A" },
  bulkPrintBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#2563EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bulkDlBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#D97706",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bulkBtnTxt: { fontSize: 13, fontWeight: "700", color: "#fff" },

  // Empty
  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
    gap: 12,
  },
  emptyTxt: {
    fontSize: 14,
    color: "#94A3B8",
    textAlign: "center",
    maxWidth: 260,
  },

  // Loading overlay
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 99,
  },
  loadingBox: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
    gap: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
  },
  loadingTxt: { fontSize: 15, fontWeight: "600", color: "#0F172A" },
  downloadReadyCard: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 92,
    zIndex: 120,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 10,
  },
  downloadReadyIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
  },
  downloadReadyCopy: { flex: 1, minWidth: 0 },
  downloadReadyTitle: { fontSize: 13, fontWeight: "800", color: "#166534" },
  downloadReadySub: { fontSize: 10, color: "#64748B", marginTop: 2 },
  downloadReadyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#1E3A8A",
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  downloadReadyBtnTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
  downloadReadyClose: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },

  // Academic Session card (marksheet-style)
  sessionCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    gap: 10,
    marginTop: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  sessionCardLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sessionCardPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  sessionCardTxt: { flex: 1, fontSize: 14, fontWeight: '600', color: '#1E293B' },
});

// Preview modal styles
const pm = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingBottom: 16 },
  backBtn: { marginBottom: 10 },
  headerTitle: { fontSize: 22, fontWeight: "900", color: "#fff" },
  headerSub: { fontSize: 13, color: "rgba(255,255,255,0.75)", marginTop: 2 },

  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  cardHeader: { padding: 18, flexDirection: "row", alignItems: "center" },
  schoolLogo: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    flexShrink: 0,
  },
  schoolLogoImage: { width: 46, height: 46 },
  schoolLogoTxt: { fontSize: 16, fontWeight: "900" },
  schoolEyebrow: {
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: 3,
  },
  schoolName: {
    fontSize: 13,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: 0.3,
  },
  schoolAddr: { fontSize: 10, color: "rgba(255,255,255,0.75)", marginTop: 2 },
  admitBadge: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  admitBadgeTxt: { fontSize: 10, fontWeight: "900", letterSpacing: 1.5 },
  accentBar: { height: 3 },

  examBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 12,
    gap: 8,
    backgroundColor: "#F8FAFF",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  examChip: {
    backgroundColor: "#EFF6FF",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  examChipLabel: {
    fontSize: 9,
    color: "#64748B",
    fontWeight: "600",
    marginBottom: 2,
  },
  examChipValue: { fontSize: 12, color: "#1e3a8a", fontWeight: "800" },

  candidateDetails: {
    margin: 14,
    borderWidth: 1,
    borderColor: "#CBD7E5",
    borderRadius: 4,
    overflow: "hidden",
  },
  candidateDetailsHeader: {
    padding: 10,
    backgroundColor: "#EDF3F9",
    borderBottomWidth: 1,
    borderBottomColor: "#CBD7E5",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  candidateDetailsTitle: {
    color: "#102C55",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  candidateDetailsMeta: { color: "#728198", fontSize: 8, letterSpacing: 0.7 },
  detailsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 10,
    columnGap: 14,
  },
  detailCell: {
    width: "47%",
    flexDirection: "row",
    gap: 7,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: "#EEF2F7",
  },
  detailLabel: { color: "#728198", fontSize: 10, width: 75 },
  detailValue: { color: "#1D3557", fontSize: 10, fontWeight: "700", flex: 1 },

  section: { borderTopWidth: 1, borderTopColor: "#e2e8f0" },
  sectionHeader: {
    padding: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionHeaderTxt: {
    fontSize: 12,
    fontWeight: "800",
    color: "#fff",
    letterSpacing: 0.5,
  },
  scheduleNote: {
    fontSize: 8,
    fontWeight: "700",
    color: "#D9BD70",
    letterSpacing: 0.6,
  },
  schedHead: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    color: "#374151",
    paddingHorizontal: 8,
  },
  schedRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  schedCell: {
    flex: 1,
    fontSize: 11,
    color: "#374151",
    padding: 8,
    paddingHorizontal: 8,
  },

  instrSection: {
    marginHorizontal: 14,
    padding: 12,
    backgroundColor: "#F8F5ED",
    borderLeftWidth: 4,
    borderLeftColor: "#D9BD70",
  },
  instrTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#102C55",
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  instrGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 12 },
  instrItem: {
    width: "47%",
    fontSize: 10,
    color: "#50627A",
    marginBottom: 4,
    lineHeight: 15,
  },
  instrNumber: { color: "#B18B35", fontWeight: "800" },

  sigRow: {
    flexDirection: "row",
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  sigBox: { flex: 1, alignItems: "center" },
  sigLine: {
    width: "80%",
    height: 34,
    borderTopWidth: 1.5,
    marginBottom: 6,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  signatureImage: { width: 100, height: 30, marginBottom: 1 },
  sigTxt: { fontSize: 10, fontWeight: "700" },

  actions: { flexDirection: "row", gap: 12, marginTop: 16 },
  printBtn: { flex: 1, borderRadius: 16, overflow: "hidden" },
  dlBtn: { flex: 1, borderRadius: 16, overflow: "hidden" },
  btnGrad: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  btnTxt: { fontSize: 15, fontWeight: "800", color: "#fff" },
});

// Session modal styles (marksheet-style)
const so = StyleSheet.create({
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  pickerModal: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '70%' },
  pickerModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 18, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  pickerModalTitle: { fontSize: 17, fontWeight: '800', color: '#1E293B' },
  pickerItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#F8FAFC' },
  pickerItemActive: { backgroundColor: '#EFF6FF' },
  pickerItemTxt: { fontSize: 14, fontWeight: '700', color: '#1E293B', flex: 1 },
  addCustomSessionBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', backgroundColor: '#F0FDF4' },
  addCustomSessionTxt: { fontSize: 14, fontWeight: '700', color: '#059669' },
  customSessionRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', backgroundColor: '#F0FDF4', gap: 8 },
  customSessionInput: { flex: 1, borderWidth: 1.5, borderColor: '#059669', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, fontWeight: '600', color: '#1E293B', backgroundColor: '#fff' },
  customSessionConfirm: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center' },
  customSessionCancel: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
});

// Picker modal styles
const mo = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "80%",
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: "#0F172A" },
  sheetScroll: { padding: 16 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  itemActive: { backgroundColor: "#2563EB", borderColor: "#2563EB" },
  itemIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  itemName: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  itemMeta: { fontSize: 12, color: "#64748B", marginTop: 2 },
  emptyTxt: {
    textAlign: "center",
    color: "#94A3B8",
    fontSize: 14,
    padding: 20,
    lineHeight: 22,
  },
});
