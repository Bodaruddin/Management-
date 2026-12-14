import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import {
  downloadAndOpenStudyMaterialPdf,
  formatFileSize,
  pickStudyMaterialPdf,
  type PickedPdfFile,
} from '@/utils/studyMaterialPdf';

type TabKey = 'permissions' | 'accounts' | 'results' | 'admit' | 'content';
type ContentSubTab = 'materials' | 'homework' | 'notices' | 'routine' | 'holidays' | 'audit';
type RequiredFeeScope = 'annual' | 'all_applicable' | 'selected_fee_types' | 'annual_and_selected';

interface PermissionsState {
  allowViewResults: boolean;
  allowDownloadMarksheet: boolean;
  allowViewAdmitCard: boolean;
  allowDownloadAdmitCard: boolean;
  allowViewAttendance: boolean;
  allowViewFees: boolean;
  allowHomeworkSubmission: boolean;
}

interface CredentialRow {
  studentId: string;
  studentLoginId: string;
  isActive: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

interface ExamPublishConfig {
  examId: string;
  published: boolean;
  allowDownload: boolean;
  publishedAt?: string | null;
  updatedBy?: string;
}

interface AdmitCardSetting {
  examId: string;
  className: string;
  generated: boolean;
  published: boolean;
  allowStudentDownload: boolean;
  requireFeeClearance: boolean;
  requiredFeeScope: RequiredFeeScope;
  requiredFeeTypeIds: string[];
  previousDuesRequired: number;
  updatedAt?: string;
  updatedBy?: string;
}

interface AdmitCardException {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  examId: string;
  examName: string;
  reason: string;
  grantedByAdminName: string;
  grantedAt: string;
  active: boolean;
}

interface OverviewData {
  permissions: PermissionsState;
  credentials: CredentialRow[];
  examPublishing: Record<string, ExamPublishConfig>;
  admitCardSettings: AdmitCardSetting[];
  admitCardExceptions: AdmitCardException[];
  auditLog: Array<{ id: string; action: string; actorName: string; target: string; details: string; timestamp: string }>;
  materials: any[];
  homework: any[];
  notices: any[];
  routine: any[];
  holidays: any[];
  exams: any[];
  feeTypes: any[];
  classes: any[];
  teachers: Array<{ id: string; name: string; subject: string; username: string; uploadStudyMaterial: boolean; giveAssignment: boolean; manageClassRoutine?: boolean }>;
}

const DEFAULT_PERMS: PermissionsState = {
  allowViewResults: true,
  allowDownloadMarksheet: true,
  allowViewAdmitCard: true,
  allowDownloadAdmitCard: true,
  allowViewAttendance: true,
  allowViewFees: true,
  allowHomeworkSubmission: true,
};

const PERMISSION_ITEMS: Array<{
  key: keyof PermissionsState;
  title: string;
  desc: string;
  icon: keyof typeof Feather.glyphMap;
  tint: string;
}> = [
  {
    key: 'allowViewResults',
    title: 'View Results & Leaderboard',
    desc: 'Allow students to view published exam results and class rankings.',
    icon: 'award',
    tint: '#7C3AED',
  },
  {
    key: 'allowDownloadMarksheet',
    title: 'Download Marksheet PDF',
    desc: 'Allow students to download official PDF marksheets for published exams.',
    icon: 'download',
    tint: '#2563EB',
  },
  {
    key: 'allowViewAdmitCard',
    title: 'View Admit Cards',
    desc: 'Allow students to open the Admit Card section and check eligibility.',
    icon: 'file-text',
    tint: '#059669',
  },
  {
    key: 'allowDownloadAdmitCard',
    title: 'Download Admit Card PDF',
    desc: 'Allow students to download Admit Cards after fee clearance verification.',
    icon: 'check-circle',
    tint: '#0D9488',
  },
  {
    key: 'allowViewAttendance',
    title: 'View Attendance',
    desc: 'Allow students to inspect attendance summary and monthly records.',
    icon: 'calendar',
    tint: '#0284C7',
  },
  {
    key: 'allowViewFees',
    title: 'View Fee Details & Receipts',
    desc: 'Allow students to see total fees, paid history, pending dues, and receipts.',
    icon: 'credit-card',
    tint: '#D97706',
  },
  {
    key: 'allowHomeworkSubmission',
    title: 'Homework Submissions',
    desc: 'Allow students to submit homework answers online from the Student Panel.',
    icon: 'edit-3',
    tint: '#DB2777',
  },
];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ROMAN_CLASS_MAP: Record<string, string> = {
  i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6',
  vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12',
};

function normalizeClassKeyClient(cls: unknown): string {
  const raw = String(cls ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'all' || raw === 'all classes') return 'all';
  let cleaned = raw
    .replace(/^(?:class|std|standard|grade)\s*[-:.]?\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s*(?:-|–|—)\s*(?:sec(?:tion)?\s*)?[a-z]$/i, '')
    .replace(/\s+sec(?:tion)?\s+[a-z]$/i, '')
    .replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (ROMAN_CLASS_MAP[cleaned]) {
    cleaned = ROMAN_CLASS_MAP[cleaned];
  }
  return cleaned;
}

function getExamClassLabel(exam: any): string {
  if (Array.isArray(exam?.classSubjects) && exam.classSubjects.length > 0) {
    const names = exam.classSubjects.map((cs: any) => String(cs?.class ?? '').trim()).filter(Boolean);
    if (names.length > 0) return names.join(', ');
  }
  const c = String(exam?.class ?? '').trim();
  return c || 'All Classes';
}

function formatScopeLabel(scope?: RequiredFeeScope, feeTypeCount = 0): string {
  if (scope === 'selected_fee_types') return feeTypeCount > 0 ? `Selected Exam Fee (${feeTypeCount})` : 'Selected Exam Fee';
  if (scope === 'annual_and_selected') return feeTypeCount > 0 ? `Annual + Exam Fee (${feeTypeCount})` : 'Annual + Exam Fee';
  if (scope === 'all_applicable') return 'All School Fees';
  return 'Annual Fee';
}

type AdminPortalSnapshot = {
  adminId: string;
  overview: OverviewData;
};

let cachedAdminPortalSnapshot: AdminPortalSnapshot | null = null;

const EMPTY_OVERVIEW: OverviewData = {
  permissions: DEFAULT_PERMS,
  credentials: [],
  examPublishing: {},
  admitCardSettings: [],
  admitCardExceptions: [],
  auditLog: [],
  materials: [],
  homework: [],
  notices: [],
  routine: [],
  holidays: [],
  exams: [],
  feeTypes: [],
  classes: [],
  teachers: [],
};

export default function AdminStudentPortalScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string; examId?: string }>();
  const { user, authenticatedFetch } = useAuth();
  const { students, exams: appExams, classes: appClasses, feeTypes: appFeeTypes } = useApp();
  const adminId = user?.role === 'admin' ? String(user.id ?? '') : '';
  const warmSnapshot =
    adminId && cachedAdminPortalSnapshot?.adminId === adminId ? cachedAdminPortalSnapshot : null;

  const initialTab: TabKey =
    params.tab === 'admit' ||
    params.tab === 'accounts' ||
    params.tab === 'results' ||
    params.tab === 'content'
      ? (params.tab as TabKey)
      : 'permissions';
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [contentTab, setContentTab] = useState<ContentSubTab>('notices');
  const [loading, setLoading] = useState(!warmSnapshot);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [overview, setOverview] = useState<OverviewData>(warmSnapshot?.overview ?? EMPTY_OVERVIEW);

  // Accounts tab state
  const [studentSearch, setStudentSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [credModalStudent, setCredModalStudent] = useState<any | null>(null);
  const [credLoginId, setCredLoginId] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credActive, setCredActive] = useState(true);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkClass, setBulkClass] = useState('ALL');
  const [bulkPassword, setBulkPassword] = useState('student123');

  // Admit card tab state
  const [selectedExamId, setSelectedExamId] = useState(typeof params.examId === 'string' ? params.examId : '');
  const [admitExamPickerOpen, setAdmitExamPickerOpen] = useState(false);
  const [selectedAdmitClass, setSelectedAdmitClass] = useState('ALL');
  const [admitGenerated, setAdmitGenerated] = useState(true);
  const [admitPublished, setAdmitPublished] = useState(false);
  const [admitAllowDl, setAdmitAllowDl] = useState(true);
  const [admitReqFee, setAdmitReqFee] = useState(true);
  const [admitFeeScope, setAdmitFeeScope] = useState<RequiredFeeScope>('annual');
  const [admitFeeTypeIds, setAdmitFeeTypeIds] = useState<string[]>([]);
  const [admitPrevDues, setAdmitPrevDues] = useState('0');

  // Exception modal
  const [exModalOpen, setExModalOpen] = useState(false);
  const [exStudentSearch, setExStudentSearch] = useState('');
  const [exStudentId, setExStudentId] = useState('');
  const [exExamId, setExExamId] = useState('');
  const [exReason, setExReason] = useState('');

  // Content forms
  const [cTitle, setCTitle] = useState('');
  const [cSubject, setCSubject] = useState('');
  const [cClass, setCClass] = useState('ALL');
  const [cDesc, setCDesc] = useState('');
  const [cUrl, setCUrl] = useState('');
  const [cDate, setCDate] = useState('');
  const [cCategory, setCCategory] = useState<'general' | 'exam' | 'fee' | 'holiday' | 'event'>('general');
  const [cDay, setCDay] = useState('Monday');
  const [cPeriod, setCPeriod] = useState('1');
  const [cStart, setCStart] = useState('09:00 AM');
  const [cEnd, setCEnd] = useState('09:45 AM');
  const [cTeacher, setCTeacher] = useState('');
  const [cPickedPdf, setCPickedPdf] = useState<PickedPdfFile | null>(null);
  const [cPickingPdf, setCPickingPdf] = useState(false);
  const [downloadingMaterialId, setDownloadingMaterialId] = useState<string | null>(null);

  const exams = useMemo(() => {
    const byId = new Map<string, any>();
    for (const ex of appExams) {
      if (ex?.id !== undefined) byId.set(String(ex.id), ex);
    }
    for (const ex of overview.exams) {
      if (ex?.id !== undefined) byId.set(String(ex.id), ex);
    }
    return Array.from(byId.values()).sort((a, b) => String(b?.date ?? '').localeCompare(String(a?.date ?? '')));
  }, [appExams, overview.exams]);

  const feeTypes = useMemo(() => {
    const byId = new Map<string, any>();
    for (const ft of appFeeTypes) {
      if (ft?.id !== undefined) byId.set(String(ft.id), ft);
    }
    for (const ft of overview.feeTypes) {
      if (ft?.id !== undefined) byId.set(String(ft.id), ft);
    }
    return Array.from(byId.values());
  }, [appFeeTypes, overview.feeTypes]);

  const classNames = useMemo(() => {
    const set = new Set<string>();
    appClasses.forEach((c: any) => { if (c?.name) set.add(String(c.name)); });
    overview.classes.forEach((c: any) => { if (c?.name) set.add(String(c.name)); });
    students.forEach((s: any) => { if (s?.class) set.add(String(s.class)); });
    exams.forEach((ex: any) => {
      if (Array.isArray(ex?.classSubjects)) {
        ex.classSubjects.forEach((cs: any) => { if (cs?.class) set.add(String(cs.class)); });
      }
      if (ex?.class && normalizeClassKeyClient(ex.class) !== 'all') set.add(String(ex.class));
    });
    return Array.from(set);
  }, [appClasses, overview.classes, students, exams]);

  const loadOverview = useCallback(async (isRefresh = false, silent = false) => {
    if (isRefresh) setRefreshing(true);
    else if (!silent) setLoading(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/overview');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load Student Portal settings');
      const nextOverview: OverviewData = {
        permissions: { ...DEFAULT_PERMS, ...(data.permissions || {}) },
        credentials: Array.isArray(data.credentials) ? data.credentials : [],
        examPublishing: data.examPublishing || {},
        admitCardSettings: Array.isArray(data.admitCardSettings) ? data.admitCardSettings : [],
        admitCardExceptions: Array.isArray(data.admitCardExceptions) ? data.admitCardExceptions : [],
        auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
        materials: Array.isArray(data.materials) ? data.materials : [],
        homework: Array.isArray(data.homework) ? data.homework : [],
        notices: Array.isArray(data.notices) ? data.notices : [],
        routine: Array.isArray(data.routine) ? data.routine : [],
        holidays: Array.isArray(data.holidays) ? data.holidays : [],
        exams: Array.isArray(data.exams) ? data.exams : [],
        feeTypes: Array.isArray(data.feeTypes) ? data.feeTypes : [],
        classes: Array.isArray(data.classes) ? data.classes : [],
        teachers: Array.isArray(data.teachers) ? data.teachers : [],
      };
      setOverview(nextOverview);
      if (adminId) {
        cachedAdminPortalSnapshot = { adminId, overview: nextOverview };
      }
    } catch (err: any) {
      if (!silent) {
        Alert.alert('Load Error', err?.message || 'Unable to load Student Portal controls.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [adminId, authenticatedFetch]);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadOverview(false, Boolean(warmSnapshot));
    } else {
      cachedAdminPortalSnapshot = null;
      setLoading(false);
    }
  }, [loadOverview, user?.role]);

  useEffect(() => {
    if (params.tab === 'payments') {
      router.replace('/admin-payment-gateway' as any);
      return;
    }
    if (
      params.tab === 'admit' ||
      params.tab === 'accounts' ||
      params.tab === 'results' ||
      params.tab === 'content' ||
      params.tab === 'permissions'
    ) {
      setTab(params.tab as TabKey);
    }
    if (typeof params.examId === 'string' && params.examId.trim()) {
      setSelectedExamId(params.examId.trim());
    }
  }, [params.tab, params.examId]);

  useEffect(() => {
    if (exams.length === 0) return;
    const hasSelected = selectedExamId && exams.some((e: any) => String(e.id) === selectedExamId);
    if (!hasSelected) {
      setSelectedExamId(String(exams[0].id));
    }
    if (!exExamId || !exams.some((e: any) => String(e.id) === exExamId)) {
      setExExamId(String(exams[0].id));
    }
  }, [exams, selectedExamId, exExamId]);

  // Sync admit card editor whenever selected exam/class changes
  useEffect(() => {
    if (!selectedExamId) return;
    const targetCls = normalizeClassKeyClient(selectedAdmitClass);
    const match = overview.admitCardSettings.find(
      (s) => String(s.examId) === selectedExamId && normalizeClassKeyClient(s.className) === targetCls,
    );
    if (match) {
      setAdmitGenerated(match.generated);
      setAdmitPublished(match.published);
      setAdmitAllowDl(match.allowStudentDownload);
      setAdmitReqFee(match.requireFeeClearance);
      setAdmitFeeScope(match.requiredFeeScope || 'annual');
      setAdmitFeeTypeIds(match.requiredFeeTypeIds || []);
      setAdmitPrevDues(String(match.previousDuesRequired || 0));
    } else {
      setAdmitGenerated(true);
      setAdmitPublished(false);
      setAdmitAllowDl(true);
      setAdmitReqFee(true);
      setAdmitFeeScope('annual');
      setAdmitFeeTypeIds([]);
      setAdmitPrevDues('0');
    }
  }, [selectedExamId, selectedAdmitClass, overview.admitCardSettings]);

  const credMap = useMemo(() => {
    const map = new Map<string, CredentialRow>();
    overview.credentials.forEach((c) => map.set(String(c.studentId), c));
    return map;
  }, [overview.credentials]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((st: any) => {
      if (classFilter !== 'ALL' && String(st.class) !== classFilter) return false;
      if (!q) return true;
      const cred = credMap.get(String(st.id));
      return (
        String(st.name || '').toLowerCase().includes(q) ||
        String(st.rollNumber || '').toLowerCase().includes(q) ||
        String(st.admissionNo || '').toLowerCase().includes(q) ||
        String(cred?.studentLoginId || '').toLowerCase().includes(q)
      );
    });
  }, [students, studentSearch, classFilter, credMap]);

  const toggleTeacherMaterialPermission = async (teacherId: string, enabled: boolean) => {
    const prev = overview.teachers;
    setOverview((o) => ({
      ...o,
      teachers: o.teachers.map((t) => (t.id === teacherId ? { ...t, uploadStudyMaterial: enabled } : t)),
    }));
    try {
      const res = await authenticatedFetch(`/teachers/${encodeURIComponent(teacherId)}/study-material-permission`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || 'Could not update teacher permission');
      }
    } catch (err: any) {
      setOverview((o) => ({ ...o, teachers: prev }));
      Alert.alert('Update Failed', err?.message || 'Could not update teacher study material permission.');
    }
  };

  const toggleTeacherAssignmentPermission = async (teacherId: string, enabled: boolean) => {
    const prev = overview.teachers;
    setOverview((o) => ({
      ...o,
      teachers: o.teachers.map((t) => (t.id === teacherId ? { ...t, giveAssignment: enabled } : t)),
    }));
    try {
      const res = await authenticatedFetch(`/teachers/${encodeURIComponent(teacherId)}/assignment-permission`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || 'Could not update teacher permission');
      }
    } catch (err: any) {
      setOverview((o) => ({ ...o, teachers: prev }));
      Alert.alert('Update Failed', err?.message || 'Could not update teacher assignment permission.');
    }
  };

  const toggleTeacherClassRoutinePermission = async (teacherId: string, enabled: boolean) => {
    const prev = overview.teachers;
    setOverview((o) => ({
      ...o,
      teachers: o.teachers.map((t) => (t.id === teacherId ? { ...t, manageClassRoutine: enabled } : t)),
    }));
    try {
      const res = await authenticatedFetch(`/teachers/${encodeURIComponent(teacherId)}/class-routine-permission`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || 'Could not update teacher permission');
      }
    } catch (err: any) {
      setOverview((o) => ({ ...o, teachers: prev }));
      Alert.alert('Update Failed', err?.message || 'Could not update teacher class routine permission.');
    }
  };

  const handlePickAdminMaterialPdf = async () => {
    if (cPickingPdf) return;
    setCPickingPdf(true);
    try {
      const file = await pickStudyMaterialPdf();
      if (file) setCPickedPdf(file);
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Could not select PDF file.');
    } finally {
      setCPickingPdf(false);
    }
  };

  const handleOpenAdminMaterialPdf = async (item: any) => {
    setDownloadingMaterialId(String(item.id));
    try {
      await downloadAndOpenStudyMaterialPdf(
        authenticatedFetch,
        `/staff/student-portal/materials/${encodeURIComponent(String(item.id))}/pdf`,
        item.fileName || `${item.title || 'study-material'}.pdf`,
      );
    } catch (err: any) {
      Alert.alert('Open PDF Failed', err?.message || 'Could not open PDF.');
    } finally {
      setDownloadingMaterialId(null);
    }
  };

  const togglePermission = async (key: keyof PermissionsState, nextVal: boolean) => {
    const prev = overview.permissions;
    const updated = { ...prev, [key]: nextVal };
    setOverview((o) => ({ ...o, permissions: updated }));
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const res = await authenticatedFetch('/admin/student-portal/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not update permission');
      setOverview((o) => ({ ...o, permissions: { ...DEFAULT_PERMS, ...(data.permissions || updated) } }));
    } catch (err: any) {
      setOverview((o) => ({ ...o, permissions: prev }));
      Alert.alert('Update Failed', err?.message || 'Permission change failed.');
    }
  };

  const enableAdmitCardGlobalAccess = async () => {
    const prev = overview.permissions;
    const updated: PermissionsState = {
      ...prev,
      allowViewAdmitCard: true,
      allowDownloadAdmitCard: true,
    };
    setOverview((o) => ({ ...o, permissions: updated }));
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const res = await authenticatedFetch('/admin/student-portal/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not enable admit card permissions');
      setOverview((o) => ({ ...o, permissions: { ...DEFAULT_PERMS, ...(data?.permissions || updated) } }));
      Alert.alert('Enabled', 'Students can now view and download published admit cards once fees are cleared.');
    } catch (err: any) {
      setOverview((o) => ({ ...o, permissions: prev }));
      Alert.alert('Update Failed', err?.message || 'Could not enable admit card permissions.');
    }
  };

  const openCredentialEditor = (st: any) => {
    const existing = credMap.get(String(st.id));
    const cleanClass = String(st.class || 'CLS').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const cleanRoll = String(st.rollNumber || '0').replace(/[^a-zA-Z0-9]/g, '');
    setCredModalStudent(st);
    setCredLoginId(existing?.studentLoginId || st.admissionNo || `STU-${cleanClass}-${cleanRoll}`);
    setCredPassword('');
    setCredActive(existing ? existing.isActive : true);
  };

  const saveStudentCredential = async () => {
    if (!credModalStudent) return;
    if (!credLoginId.trim()) {
      Alert.alert('Validation', 'Student Login ID is required.');
      return;
    }
    const existing = credMap.get(String(credModalStudent.id));
    if (!existing && credPassword.trim().length < 4) {
      Alert.alert('Validation', 'Password must be at least 4 characters for a new student account.');
      return;
    }
    setSaving(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: String(credModalStudent.id),
          studentLoginId: credLoginId.trim(),
          password: credPassword.trim() || undefined,
          isActive: credActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save student credentials');
      setCredModalStudent(null);
      await loadOverview(true);
      Alert.alert('Saved', `Student login "${credLoginId.trim()}" updated successfully.`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save credentials');
    } finally {
      setSaving(false);
    }
  };

  const deleteStudentCredential = (studentId: string, name: string) => {
    Alert.alert(
      'Remove Student Login',
      `Remove login access for ${name}? Their student record and marks remain completely intact.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await authenticatedFetch(`/admin/student-portal/credentials/${encodeURIComponent(studentId)}`, {
                method: 'DELETE',
              });
              if (!res.ok) throw new Error('Delete failed');
              await loadOverview(true);
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Could not remove student login');
            }
          },
        },
      ],
    );
  };

  const handleBulkGenerate = async () => {
    if (bulkPassword.trim().length < 4) {
      Alert.alert('Validation', 'Default password must be at least 4 characters.');
      return;
    }
    setSaving(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/credentials/bulk-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ className: bulkClass, defaultPassword: bulkPassword.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Bulk generation failed');
      setBulkModalOpen(false);
      await loadOverview(true);
      Alert.alert(
        'Accounts Generated',
        data.createdCount > 0
          ? `Created ${data.createdCount} student login account(s). Students can sign in with their Student ID and the initial password.`
          : 'All students in the selected scope already have login accounts.',
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Bulk generation failed');
    } finally {
      setSaving(false);
    }
  };

  const updateExamPublish = async (examId: string, published: boolean, allowDownload: boolean) => {
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const res = await authenticatedFetch(`/admin/student-portal/exam-publishing/${encodeURIComponent(examId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published, allowDownload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not update exam publishing');
      setOverview((o) => ({
        ...o,
        examPublishing: { ...o.examPublishing, [examId]: data.config },
      }));
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update exam publishing');
    }
  };

  const saveAdmitPolicy = async () => {
    if (!selectedExamId) {
      Alert.alert('Select Exam', 'Please select an examination first.');
      return;
    }
    if (
      admitReqFee &&
      (admitFeeScope === 'selected_fee_types' || admitFeeScope === 'annual_and_selected') &&
      admitFeeTypeIds.length === 0
    ) {
      Alert.alert(
        'Select Fee Type',
        'Please select at least one required fee type for this exam (for example, Exam Fee), or choose another payment rule.',
      );
      return;
    }
    setSaving(true);
    try {
      const effectiveGenerated = admitPublished ? true : admitGenerated;
      const res = await authenticatedFetch('/admin/student-portal/admit-cards', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: selectedExamId,
          className: selectedAdmitClass,
          generated: effectiveGenerated,
          published: admitPublished,
          allowStudentDownload: admitAllowDl,
          requireFeeClearance: admitReqFee,
          requiredFeeScope: admitFeeScope,
          requiredFeeTypeIds: admitFeeTypeIds,
          previousDuesRequired: Number(admitPrevDues) || 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not save admit card policy');
      await loadOverview(true);
      if (admitPublished && (!overview.permissions.allowViewAdmitCard || !overview.permissions.allowDownloadAdmitCard)) {
        Alert.alert(
          'Policy Saved — Global Permission Is OFF',
          'This exam admit card is now published, but your global Student Admit Card View/Download permission is still OFF. Tap "Enable Admit Card Access & Download" in the banner above so students can download it.',
        );
      } else {
        Alert.alert(
          'Saved',
          admitPublished
            ? 'Admit card published! Eligible students whose fees are cleared can now download their admit card PDF.'
            : 'Admit card policy saved as draft (not yet visible to students).',
        );
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save admit card policy');
    } finally {
      setSaving(false);
    }
  };

  const quickToggleAdmitPublish = async (pol: AdmitCardSetting) => {
    const nextPublished = !pol.published;
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSaving(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/admit-cards', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: String(pol.examId),
          className: pol.className || 'ALL',
          generated: nextPublished ? true : pol.generated,
          published: nextPublished,
          allowStudentDownload: pol.allowStudentDownload !== false,
          requireFeeClearance: pol.requireFeeClearance,
          requiredFeeScope: pol.requiredFeeScope || 'annual',
          requiredFeeTypeIds: pol.requiredFeeTypeIds || [],
          previousDuesRequired: Number(pol.previousDuesRequired) || 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update admit card publish status');
      await loadOverview(true);
      if (nextPublished && (!overview.permissions.allowViewAdmitCard || !overview.permissions.allowDownloadAdmitCard)) {
        Alert.alert(
          'Published — Enable Global Permission',
          'This exam admit card is now published, but your global Admit Card View/Download permission is OFF. Tap "Enable Admit Card Access & Download" above so students can download it.',
        );
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update admit card publish status.');
    } finally {
      setSaving(false);
    }
  };

  const grantAdmitException = async () => {
    if (!exStudentId || !exExamId || !exReason.trim()) {
      Alert.alert('Required Fields', 'Please select a student, examination, and enter an approval reason.');
      return;
    }
    setSaving(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/admit-cards/exceptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: exStudentId, examId: exExamId, reason: exReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not grant exception');
      setExModalOpen(false);
      setExReason('');
      setExStudentId('');
      await loadOverview(true);
      Alert.alert('Exception Granted', 'Special admit card approval has been recorded in the audit log.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not grant exception');
    } finally {
      setSaving(false);
    }
  };

  const revokeAdmitException = async (id: string) => {
    try {
      const res = await authenticatedFetch(`/admin/student-portal/admit-cards/exceptions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Could not revoke exception');
      await loadOverview(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not revoke exception');
    }
  };

  const handleAddContent = async () => {
    setSaving(true);
    try {
      let path = '';
      let payload: Record<string, unknown> = {};
      if (contentTab === 'materials') {
        if (!cTitle.trim() || !cSubject.trim()) throw new Error('Title and Subject are required.');
        path = '/staff/student-portal/materials';
        payload = {
          title: cTitle.trim(),
          subject: cSubject.trim(),
          className: cClass,
          description: cDesc.trim(),
          fileUrl: cUrl.trim(),
          fileName: cPickedPdf ? cPickedPdf.fileName : cTitle.trim(),
          ...(cPickedPdf ? { pdfBase64: cPickedPdf.base64 } : {}),
        };
      } else if (contentTab === 'homework') {
        if (!cTitle.trim() || !cSubject.trim() || !cDate.trim()) throw new Error('Title, Subject, and Due Date (YYYY-MM-DD) are required.');
        path = '/staff/student-portal/homework';
        payload = { title: cTitle.trim(), subject: cSubject.trim(), className: cClass, instructions: cDesc.trim(), dueDate: cDate.trim(), attachmentUrl: cUrl.trim(), allowSubmission: true };
      } else if (contentTab === 'notices') {
        if (!cTitle.trim() || !cDesc.trim()) throw new Error('Notice title and message are required.');
        path = '/staff/student-portal/notices';
        payload = { title: cTitle.trim(), body: cDesc.trim(), category: cCategory, targetClass: cClass };
      } else if (contentTab === 'routine') {
        if (cClass === 'ALL' || !cSubject.trim()) throw new Error('Select a specific class and enter Subject.');
        path = '/staff/student-portal/routine';
        payload = { className: cClass, dayOfWeek: cDay, period: Number(cPeriod) || 1, startTime: cStart.trim(), endTime: cEnd.trim(), subject: cSubject.trim(), teacherName: cTeacher.trim() };
      } else if (contentTab === 'holidays') {
        if (!cTitle.trim() || !cDate.trim()) throw new Error('Holiday title and Date (YYYY-MM-DD) are required.');
        path = '/staff/student-portal/holidays';
        payload = { title: cTitle.trim(), date: cDate.trim(), description: cDesc.trim() };
      }
      const res = await authenticatedFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save item');
      setCTitle('');
      setCSubject('');
      setCDesc('');
      setCUrl('');
      setCPickedPdf(null);
      setCDate('');
      setCTeacher('');
      await loadOverview(true);
    } catch (err: any) {
      Alert.alert('Validation', err?.message || 'Could not add item');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContent = async (kind: 'materials' | 'homework' | 'notices' | 'routine' | 'holidays', id: string) => {
    try {
      const res = await authenticatedFetch(`/staff/student-portal/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      await loadOverview(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Delete failed');
    }
  };

  if (user?.role !== 'admin') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Feather name="shield-off" size={44} color={colors.destructive} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Administrator Access Required</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.back()}>
          <Text style={styles.primaryBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={['#1E1B4B', '#312E81', '#4338CA']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} accessibilityLabel="Go back">
            <Feather name="arrow-left" size={20} color="#FFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Student Portal Control</Text>
            <Text style={styles.headerSub}>Permissions, Logins, Result Publishing & Admit Cards</Text>
          </View>
          <TouchableOpacity style={styles.backBtn} onPress={() => void loadOverview(true)} accessibilityLabel="Refresh">
            <Feather name="refresh-cw" size={18} color="#FFF" />
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {([
            { key: 'permissions', label: 'Permissions', icon: 'shield' },
            { key: 'accounts', label: `Accounts (${overview.credentials.length})`, icon: 'users' },
            { key: 'results', label: 'Results', icon: 'award' },
            { key: 'admit', label: 'Admit Cards', icon: 'file-text' },
            { key: 'content', label: 'Content & Log', icon: 'layers' },
          ] as Array<{ key: TabKey; label: string; icon: keyof typeof Feather.glyphMap }>).map((t) => {
            const active = tab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setTab(t.key)}
                activeOpacity={0.8}
              >
                <Feather name={t.icon} size={14} color={active ? '#312E81' : '#E0E7FF'} />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </LinearGradient>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#4338CA" />
          <Text style={[styles.muted, { color: colors.mutedForeground, marginTop: 10 }]}>Loading Student Portal controls…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadOverview(true)} />}
        >
          {/* ─── TAB 1: STUDENT ACCESS PERMISSIONS ─── */}
          {tab === 'permissions' && (
            <View style={styles.section}>
              <View style={[styles.infoBanner, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]}>
                <Feather name="lock" size={18} color="#4338CA" />
                <Text style={styles.infoBannerText}>
                  Every switch below is enforced live on the server. When OFF, students immediately see: “Access is currently unavailable. Please contact your school administration.”
                </Text>
              </View>

              {PERMISSION_ITEMS.map((item) => {
                const enabled = overview.permissions[item.key];
                return (
                  <View key={item.key} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.permRow}>
                      <View style={[styles.permIconBox, { backgroundColor: `${item.tint}18` }]}>
                        <Feather name={item.icon} size={18} color={item.tint} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>{item.title}</Text>
                        <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>{item.desc}</Text>
                      </View>
                      <Switch
                        value={enabled}
                        onValueChange={(v) => void togglePermission(item.key, v)}
                        trackColor={{ false: '#CBD5E1', true: '#4F46E5' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>
                );
              })}

              {/* Teacher Study Material PDF Upload Permissions */}
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 10 }]}>
                Teacher Study Material PDF Permissions
              </Text>
              <View style={[styles.infoBanner, { backgroundColor: '#F0FDFA', borderColor: '#99F6E4' }]}>
                <Feather name="upload-cloud" size={18} color="#0F766E" />
                <Text style={[styles.infoBannerText, { color: '#115E59' }]}>
                  Enable a teacher below to let them upload PDF study materials from the Teacher Panel directly to students.
                </Text>
              </View>
              {overview.teachers.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>No teachers added yet.</Text>
                </View>
              ) : (
                overview.teachers.map((t) => (
                  <View key={t.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.permRow}>
                      <View style={[styles.permIconBox, { backgroundColor: '#0D948818' }]}>
                        <Feather name="file-text" size={18} color="#0D9488" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>{t.name}</Text>
                        <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                          {t.subject || 'Teacher'} • {t.uploadStudyMaterial ? 'Can upload PDF materials' : 'Upload disabled'}
                        </Text>
                      </View>
                      <Switch
                        value={t.uploadStudyMaterial}
                        onValueChange={(v) => void toggleTeacherMaterialPermission(t.id, v)}
                        trackColor={{ false: '#CBD5E1', true: '#0D9488' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>
                ))
              )}

              {/* Teacher Assignment & Task Permissions */}
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 10 }]}>
                Teacher Assignment &amp; Task Permissions
              </Text>
              <View style={[styles.infoBanner, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]}>
                <Feather name="clipboard" size={18} color="#4338CA" />
                <Text style={[styles.infoBannerText, { color: '#312E81' }]}>
                  Enable a teacher below to let them give assignments, tasks, and homework from the Teacher Panel directly to students.
                </Text>
              </View>
              {overview.teachers.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>No teachers added yet.</Text>
                </View>
              ) : (
                overview.teachers.map((t) => (
                  <View key={`assign-${t.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.permRow}>
                      <View style={[styles.permIconBox, { backgroundColor: '#4F46E518' }]}>
                        <Feather name="clipboard" size={18} color="#4F46E5" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>{t.name}</Text>
                        <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                          {t.subject || 'Teacher'} • {t.giveAssignment ? 'Can give assignments & tasks' : 'Assignments disabled'}
                        </Text>
                      </View>
                      <Switch
                        value={Boolean(t.giveAssignment)}
                        onValueChange={(v) => void toggleTeacherAssignmentPermission(t.id, v)}
                        trackColor={{ false: '#CBD5E1', true: '#4F46E5' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>
                ))
              )}

              {/* Teacher Class Routine Permissions */}
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 10 }]}>
                Teacher Class Routine Permissions
              </Text>
              <View style={[styles.infoBanner, { backgroundColor: '#ECFEFF', borderColor: '#A5F3FC' }]}>
                <Feather name="clock" size={18} color="#0E7490" />
                <Text style={[styles.infoBannerText, { color: '#155E75' }]}>
                  Enable a teacher below to let them add class routine periods from the Teacher Panel directly for students.
                </Text>
              </View>
              {overview.teachers.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>No teachers added yet.</Text>
                </View>
              ) : (
                overview.teachers.map((t) => (
                  <View key={`routine-${t.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.permRow}>
                      <View style={[styles.permIconBox, { backgroundColor: '#0891B218' }]}>
                        <Feather name="clock" size={18} color="#0891B2" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>{t.name}</Text>
                        <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                          {t.subject || 'Teacher'} • {t.manageClassRoutine ? 'Can add class routine' : 'Class routine disabled'}
                        </Text>
                      </View>
                      <Switch
                        value={Boolean(t.manageClassRoutine)}
                        onValueChange={(v) => void toggleTeacherClassRoutinePermission(t.id, v)}
                        trackColor={{ false: '#CBD5E1', true: '#0891B2' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {/* ─── TAB 2: STUDENT LOGIN CREDENTIALS ─── */}
          {tab === 'accounts' && (
            <View style={styles.section}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Student Logins ({overview.credentials.length}/{students.length})
                </Text>
                <TouchableOpacity style={styles.smallPrimaryBtn} onPress={() => setBulkModalOpen(true)}>
                  <Feather name="zap" size={14} color="#FFF" />
                  <Text style={styles.smallPrimaryBtnText}>Bulk Generate</Text>
                </TouchableOpacity>
              </View>

              <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="search" size={16} color={colors.mutedForeground} />
                <TextInput
                  style={[styles.searchInput, { color: colors.text }]}
                  value={studentSearch}
                  onChangeText={setStudentSearch}
                  placeholder="Search name, roll no, or Student ID…"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {['ALL', ...classNames].map((cls) => (
                  <TouchableOpacity
                    key={cls}
                    style={[styles.chip, classFilter === cls && styles.chipActive]}
                    onPress={() => setClassFilter(cls)}
                  >
                    <Text style={[styles.chipText, classFilter === cls && styles.chipTextActive]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {filteredStudents.map((st: any) => {
                const cred = credMap.get(String(st.id));
                return (
                  <View key={st.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>{st.name}</Text>
                        <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                          Class {st.class}{st.section ? ` (${st.section})` : ''} • Roll {st.rollNumber || '-'}
                        </Text>
                        {cred ? (
                          <View style={styles.badgeRow}>
                            <View style={[styles.badge, { backgroundColor: cred.isActive ? '#DCFCE7' : '#FEE2E2' }]}>
                              <Text style={[styles.badgeText, { color: cred.isActive ? '#166534' : '#991B1B' }]}>
                                ID: {cred.studentLoginId} • {cred.isActive ? 'Active' : 'Disabled'}
                              </Text>
                            </View>
                          </View>
                        ) : (
                          <Text style={[styles.cardSub, { color: '#D97706', marginTop: 4 }]}>No login created yet</Text>
                        )}
                      </View>
                      <View style={styles.actionCol}>
                        <TouchableOpacity style={styles.outlineBtn} onPress={() => openCredentialEditor(st)}>
                          <Feather name={cred ? 'key' : 'user-plus'} size={14} color="#4338CA" />
                          <Text style={styles.outlineBtnText}>{cred ? 'Manage' : 'Create'}</Text>
                        </TouchableOpacity>
                        {cred && (
                          <TouchableOpacity
                            style={styles.dangerIconBtn}
                            onPress={() => deleteStudentCredential(String(st.id), String(st.name))}
                          >
                            <Feather name="trash-2" size={14} color="#DC2626" />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* ─── TAB 3: PER-EXAM RESULT PUBLISHING ─── */}
          {tab === 'results' && (
            <View style={styles.section}>
              <View style={[styles.infoBanner, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}>
                <Feather name="eye" size={18} color="#6D28D9" />
                <Text style={[styles.infoBannerText, { color: '#4C1D95' }]}>
                  Unpublished exams are strictly blocked on the server and never visible to students. Publish each examination independently when ready.
                </Text>
              </View>

              {exams.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>No examinations created yet. Add examinations in the Exams tab first.</Text>
                </View>
              ) : (
                exams.map((ex: any) => {
                  const cfg = overview.examPublishing[String(ex.id)];
                  const published = cfg?.published === true;
                  const allowDownload = cfg?.allowDownload !== false;
                  return (
                    <View key={ex.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.cardTitle, { color: colors.text }]}>{ex.name}</Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                            {ex.class || 'All Classes'} • Date: {ex.date || 'TBD'}
                          </Text>
                        </View>
                        <View style={[styles.badge, { backgroundColor: published ? '#DCFCE7' : '#F1F5F9' }]}>
                          <Text style={[styles.badgeText, { color: published ? '#166534' : '#475569' }]}>
                            {published ? 'Published' : 'Hidden'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.switchLine}>
                        <Text style={[styles.switchLabel, { color: colors.text }]}>Publish Results to Students</Text>
                        <Switch
                          value={published}
                          onValueChange={(v) => void updateExamPublish(String(ex.id), v, allowDownload)}
                          trackColor={{ false: '#CBD5E1', true: '#10B981' }}
                          thumbColor="#FFF"
                        />
                      </View>

                      <View style={styles.switchLine}>
                        <Text style={[styles.switchLabel, { color: colors.text }]}>Allow Marksheet PDF Download</Text>
                        <Switch
                          value={allowDownload}
                          disabled={!published}
                          onValueChange={(v) => void updateExamPublish(String(ex.id), published, v)}
                          trackColor={{ false: '#CBD5E1', true: '#4F46E5' }}
                          thumbColor="#FFF"
                        />
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          )}

          {/* ─── TAB 4: ADMIT CARDS & FEE CLEARANCE EXCEPTIONS ─── */}
          {tab === 'admit' && (() => {
            const selectedExamObj = exams.find((e: any) => String(e.id) === selectedExamId) ?? null;
            const examAssignedClasses: string[] = [];
            if (selectedExamObj) {
              if (Array.isArray(selectedExamObj.classSubjects) && selectedExamObj.classSubjects.length > 0) {
                selectedExamObj.classSubjects.forEach((cs: any) => {
                  const c = String(cs?.class ?? '').trim();
                  if (c && !examAssignedClasses.includes(c)) examAssignedClasses.push(c);
                });
              } else if (selectedExamObj.class && normalizeClassKeyClient(selectedExamObj.class) !== 'all') {
                examAssignedClasses.push(String(selectedExamObj.class));
              }
            }
            const targetClassOptions = Array.from(new Set(['ALL', ...examAssignedClasses, ...classNames]));
            const selectedExamSettings = overview.admitCardSettings.filter((s) => String(s.examId) === selectedExamId);

            return (
            <View style={styles.section}>
              {(!overview.permissions.allowViewAdmitCard || !overview.permissions.allowDownloadAdmitCard) && (
                <View style={[styles.card, { backgroundColor: '#FFFBEB', borderColor: '#F59E0B', gap: 10 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                    <Feather name="alert-triangle" size={18} color="#B45309" style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: '#92400E' }]}>
                        Global Student Admit Card Permission Is OFF
                      </Text>
                      <Text style={[styles.cardSub, { color: '#78350F', marginTop: 2 }]}>
                        {!overview.permissions.allowViewAdmitCard
                          ? 'Students cannot view admit cards until "Allow Students to View Admit Cards" is turned ON.'
                          : 'Students can view admit cards, but the Download button is hidden until "Allow Students to Download Admit Cards" is turned ON.'}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#D97706' }]}
                    onPress={() => void enableAdmitCardGlobalAccess()}
                  >
                    <Feather name="check-circle" size={15} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Enable Admit Card Access & Download</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 4 }]}>Admit Card Publishing & Per-Exam Fee Rules</Text>
                <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 12 }]}>
                  Select each examination independently to publish admit cards and choose which fee payment must be cleared before students can download.
                </Text>

                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Select Examination</Text>
                {exams.length === 0 ? (
                  <View style={[styles.emptyExamBox, { borderColor: colors.border, backgroundColor: colors.muted }]}>
                    <Feather name="calendar" size={18} color="#64748B" />
                    <Text style={[styles.cardSub, { color: colors.mutedForeground, flex: 1 }]}>
                      No examinations found yet. Create an exam in the Exams tab first, then pull to refresh.
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.examPickerBtn, { borderColor: selectedExamObj ? '#4338CA' : colors.border, backgroundColor: colors.muted }]}
                    onPress={() => setAdmitExamPickerOpen(true)}
                    activeOpacity={0.82}
                  >
                    <View style={styles.examPickerIcon}>
                      <Feather name="book-open" size={17} color="#4338CA" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.examPickerTitle, { color: colors.text }]} numberOfLines={1}>
                        {selectedExamObj ? selectedExamObj.name : 'Tap to select an examination…'}
                      </Text>
                      <Text style={[styles.examPickerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                        {selectedExamObj
                          ? `${getExamClassLabel(selectedExamObj)} • ${selectedExamObj.date || 'Date TBA'}${selectedExamSettings.some((s) => s.published) ? ' • Published' : ' • Not Published'}`
                          : `${exams.length} exam(s) available`}
                      </Text>
                    </View>
                    <View style={styles.changePill}>
                      <Text style={styles.changePillText}>Select</Text>
                      <Feather name="chevron-down" size={14} color="#4338CA" />
                    </View>
                  </TouchableOpacity>
                )}

                <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 12 }]}>Target Class</Text>
                <View style={styles.wrapChips}>
                  {targetClassOptions.map((cls) => {
                    const active = normalizeClassKeyClient(selectedAdmitClass) === normalizeClassKeyClient(cls);
                    return (
                      <TouchableOpacity
                        key={cls}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setSelectedAdmitClass(cls)}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {cls === 'ALL' ? 'All Classes' : cls}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Admit Card Generated</Text>
                  <Switch
                    value={admitPublished ? true : admitGenerated}
                    onValueChange={(v) => {
                      setAdmitGenerated(v);
                      if (!v) setAdmitPublished(false);
                    }}
                    trackColor={{ false: '#CBD5E1', true: '#4F46E5' }}
                  />
                </View>
                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Publish Admit Card to Students</Text>
                  <Switch
                    value={admitPublished}
                    onValueChange={(v) => {
                      setAdmitPublished(v);
                      if (v) setAdmitGenerated(true);
                    }}
                    trackColor={{ false: '#CBD5E1', true: '#10B981' }}
                  />
                </View>
                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Allow Student PDF Download</Text>
                  <Switch value={admitAllowDl} onValueChange={setAdmitAllowDl} trackColor={{ false: '#CBD5E1', true: '#2563EB' }} />
                </View>
                <View style={styles.switchLine}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.switchLabel, { color: colors.text }]}>Require Payment Clearance for This Exam</Text>
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      Verified live on the server for each exam before download; blocks unpaid or partial dues.
                    </Text>
                  </View>
                  <Switch value={admitReqFee} onValueChange={setAdmitReqFee} trackColor={{ false: '#CBD5E1', true: '#D97706' }} />
                </View>

                {admitReqFee && (
                  <>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Required Payment Scope for This Exam</Text>
                    <View style={styles.scopeGrid}>
                      {([
                        { id: 'selected_fee_types', label: 'Selected Exam Fee(s)', sub: 'Only picked fee(s) for this exam' },
                        { id: 'annual', label: 'Annual Fee', sub: 'Full annual tuition cleared' },
                        { id: 'annual_and_selected', label: 'Annual + Exam Fee', sub: 'Both annual & selected fee(s)' },
                        { id: 'all_applicable', label: 'All School Fees', sub: 'Annual + all additional fees' },
                      ] as Array<{ id: RequiredFeeScope; label: string; sub: string }>).map((sc) => {
                        const active = admitFeeScope === sc.id;
                        return (
                          <TouchableOpacity
                            key={sc.id}
                            style={[styles.scopeGridBtn, active && styles.scopeBtnActive]}
                            onPress={() => setAdmitFeeScope(sc.id)}
                            activeOpacity={0.82}
                          >
                            <Text style={[styles.scopeBtnText, active && styles.scopeBtnTextActive]}>
                              {sc.label}
                            </Text>
                            <Text style={[styles.scopeBtnSub, active && { color: '#E0E7FF' }]} numberOfLines={2}>
                              {sc.sub}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {(admitFeeScope === 'selected_fee_types' || admitFeeScope === 'annual_and_selected') && (
                      <View style={{ marginTop: 10 }}>
                        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                          Select Required Fee Type(s) for {selectedExamObj?.name || 'This Exam'}
                        </Text>
                        {feeTypes.length === 0 ? (
                          <View style={styles.warnBox}>
                            <Feather name="alert-circle" size={15} color="#B45309" />
                            <Text style={styles.warnText}>
                              No fee types found yet. Create exam fees (e.g. Half Yearly Exam Fee) in Finance → Types first.
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.feeTypeList}>
                            {feeTypes.map((ft: any) => {
                              const on = admitFeeTypeIds.includes(String(ft.id));
                              return (
                                <TouchableOpacity
                                  key={ft.id}
                                  style={[
                                    styles.feeTypeRow,
                                    { borderColor: on ? '#4338CA' : colors.border, backgroundColor: on ? '#EEF2FF' : colors.background },
                                  ]}
                                  onPress={() =>
                                    setAdmitFeeTypeIds((prev) =>
                                      on ? prev.filter((x) => x !== String(ft.id)) : [...prev, String(ft.id)],
                                    )
                                  }
                                  activeOpacity={0.8}
                                >
                                  <View style={[styles.checkbox, on && styles.checkboxOn]}>
                                    {on && <Feather name="check" size={12} color="#FFFFFF" />}
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={[styles.feeTypeName, { color: on ? '#312E81' : colors.text }]}>{ft.name}</Text>
                                    <Text style={[styles.feeTypeMeta, { color: colors.mutedForeground }]}>
                                      {ft.category === 'annual' ? 'Annual Tuition' : 'Additional / Exam Fee'}
                                    </Text>
                                  </View>
                                  <Text style={[styles.feeTypeAmt, { color: on ? '#4338CA' : colors.text }]}>₹{ft.amount}</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}
                      </View>
                    )}

                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Additional Previous Dues Required (₹)</Text>
                    <TextInput
                      style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                      value={admitPrevDues}
                      onChangeText={setAdmitPrevDues}
                      keyboardType="numeric"
                      placeholder="0"
                      placeholderTextColor={colors.mutedForeground}
                    />
                  </>
                )}

                {!admitPublished && (
                  <View style={[styles.warnBox, { marginTop: 12 }]}>
                    <Feather name="eye-off" size={15} color="#B45309" />
                    <Text style={styles.warnText}>
                      "Publish Admit Card to Students" is OFF. Students will not see this exam until you switch it ON and save.
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    { marginTop: 14, backgroundColor: admitPublished ? '#059669' : '#4338CA' },
                  ]}
                  onPress={saveAdmitPolicy}
                  disabled={saving || !selectedExamId}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {admitPublished ? 'Save & Publish Admit Card to Students' : 'Save as Draft (Hidden from Students)'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Saved Per-Exam Admit Card Policies Summary */}
              {overview.admitCardSettings.length > 0 && (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, gap: 8 }]}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Configured Exam Admit Card Policies</Text>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 4 }]}>
                    Tap any exam rule to edit, or use Publish / Hide to make it immediately visible to students.
                  </Text>
                  {overview.admitCardSettings.map((pol) => {
                    const exObj = exams.find((e: any) => String(e.id) === String(pol.examId));
                    const isSelected = String(pol.examId) === selectedExamId && normalizeClassKeyClient(pol.className) === normalizeClassKeyClient(selectedAdmitClass);
                    return (
                      <TouchableOpacity
                        key={`${pol.examId}_${pol.className}`}
                        style={[
                          styles.policyRow,
                          { borderColor: isSelected ? '#4338CA' : colors.border, backgroundColor: isSelected ? '#EEF2FF' : colors.background },
                        ]}
                        onPress={() => {
                          setSelectedExamId(String(pol.examId));
                          setSelectedAdmitClass(pol.className || 'ALL');
                        }}
                        activeOpacity={0.82}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>
                            {exObj?.name || `Exam #${pol.examId}`}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                            {pol.className === 'ALL' ? 'All Classes' : pol.className} •{' '}
                            {pol.requireFeeClearance
                              ? formatScopeLabel(pol.requiredFeeScope, pol.requiredFeeTypeIds?.length || 0)
                              : 'No Fee Lock'}
                          </Text>
                        </View>
                        <View style={styles.policyBadges}>
                          <TouchableOpacity
                            style={[
                              styles.badge,
                              { backgroundColor: pol.published ? '#DCFCE7' : '#059669' },
                            ]}
                            onPress={() => void quickToggleAdmitPublish(pol)}
                            disabled={saving}
                            activeOpacity={0.8}
                          >
                            <Text style={[styles.badgeText, { color: pol.published ? '#166534' : '#FFFFFF' }]}>
                              {pol.published ? 'Published ✓' : 'Publish Now'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Individual Student Fee Exceptions */}
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Individual Fee Exceptions</Text>
                <TouchableOpacity style={styles.smallPrimaryBtn} onPress={() => setExModalOpen(true)}>
                  <Feather name="plus" size={14} color="#FFF" />
                  <Text style={styles.smallPrimaryBtnText}>Grant Exception</Text>
                </TouchableOpacity>
              </View>

              {overview.admitCardExceptions.filter((e) => e.active).length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                    No active individual exceptions. Students with pending fees remain blocked unless granted special admin approval.
                  </Text>
                </View>
              ) : (
                overview.admitCardExceptions
                  .filter((e) => e.active)
                  .map((ex) => (
                    <View key={ex.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.cardTitle, { color: colors.text }]}>
                            {ex.studentName} • {ex.examName}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                            Class {ex.className} • Roll {ex.rollNumber}
                          </Text>
                          <Text style={[styles.cardSub, { color: '#047857', marginTop: 4 }]}>
                            Reason: {ex.reason}
                          </Text>
                          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                            Approved by {ex.grantedByAdminName} • {new Date(ex.grantedAt).toLocaleDateString()}
                          </Text>
                        </View>
                        <TouchableOpacity style={styles.dangerIconBtn} onPress={() => void revokeAdmitException(ex.id)}>
                          <Feather name="x-circle" size={16} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
              )}
            </View>
            );
          })()}

          {/* ─── TAB 5: ACADEMIC CONTENT & AUDIT LOG ─── */}
          {tab === 'content' && (
            <View style={styles.section}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {([
                  { id: 'notices', label: 'Notices' },
                  { id: 'materials', label: 'Study Materials' },
                  { id: 'homework', label: 'Homework' },
                  { id: 'routine', label: 'Class Routine' },
                  { id: 'holidays', label: 'Holidays' },
                  { id: 'audit', label: 'Audit Log' },
                ] as Array<{ id: ContentSubTab; label: string }>).map((st) => (
                  <TouchableOpacity
                    key={st.id}
                    style={[styles.chip, contentTab === st.id && styles.chipActive]}
                    onPress={() => setContentTab(st.id)}
                  >
                    <Text style={[styles.chipText, contentTab === st.id && styles.chipTextActive]}>{st.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {contentTab === 'audit' ? (
                overview.auditLog.length === 0 ? (
                  <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>No administrative audit entries yet.</Text>
                  </View>
                ) : (
                  overview.auditLog.map((entry) => (
                    <View key={entry.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.text }]}>{entry.action}</Text>
                      <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                        Target: {entry.target} • By {entry.actorName}
                      </Text>
                      <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                        {entry.details} • {new Date(entry.timestamp).toLocaleString()}
                      </Text>
                    </View>
                  ))
                )
              ) : (
                <>
                  {/* Quick Creation Form */}
                  <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 10 }]}>
                      Add {contentTab.charAt(0).toUpperCase() + contentTab.slice(1)}
                    </Text>

                    {contentTab !== 'holidays' && (
                      <>
                        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Target Class</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                          {(contentTab === 'routine' ? classNames : ['ALL', ...classNames]).map((cls) => (
                            <TouchableOpacity
                              key={cls}
                              style={[styles.chip, cClass === cls && styles.chipActive]}
                              onPress={() => setCClass(cls)}
                            >
                              <Text style={[styles.chipText, cClass === cls && styles.chipTextActive]}>
                                {cls === 'ALL' ? 'All Classes' : cls}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </>
                    )}

                    {contentTab !== 'routine' && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                        value={cTitle}
                        onChangeText={setCTitle}
                        placeholder={contentTab === 'holidays' ? 'Holiday Name (e.g. Republic Day)' : 'Title'}
                        placeholderTextColor={colors.mutedForeground}
                      />
                    )}

                    {(contentTab === 'materials' || contentTab === 'homework' || contentTab === 'routine') && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                        value={cSubject}
                        onChangeText={setCSubject}
                        placeholder="Subject (e.g. Mathematics, Science)"
                        placeholderTextColor={colors.mutedForeground}
                      />
                    )}

                    {contentTab === 'routine' && (
                      <>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
                          {DAYS.map((d) => (
                            <TouchableOpacity key={d} style={[styles.chip, cDay === d && styles.chipActive]} onPress={() => setCDay(d)}>
                              <Text style={[styles.chipText, cDay === d && styles.chipTextActive]}>{d.slice(0, 3)}</Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                        <View style={styles.twoCol}>
                          <TextInput
                            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                            value={cPeriod}
                            onChangeText={setCPeriod}
                            keyboardType="numeric"
                            placeholder="Period #"
                            placeholderTextColor={colors.mutedForeground}
                          />
                          <TextInput
                            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                            value={cStart}
                            onChangeText={setCStart}
                            placeholder="09:00 AM"
                            placeholderTextColor={colors.mutedForeground}
                          />
                          <TextInput
                            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                            value={cEnd}
                            onChangeText={setCEnd}
                            placeholder="09:45 AM"
                            placeholderTextColor={colors.mutedForeground}
                          />
                        </View>
                        <TextInput
                          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                          value={cTeacher}
                          onChangeText={setCTeacher}
                          placeholder="Teacher Name"
                          placeholderTextColor={colors.mutedForeground}
                        />
                      </>
                    )}

                    {(contentTab === 'homework' || contentTab === 'holidays') && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                        value={cDate}
                        onChangeText={setCDate}
                        placeholder={contentTab === 'homework' ? 'Due Date (YYYY-MM-DD)' : 'Holiday Date (YYYY-MM-DD)'}
                        placeholderTextColor={colors.mutedForeground}
                      />
                    )}

                    {contentTab === 'materials' && (
                      <View style={{ marginTop: 8 }}>
                        {cPickedPdf ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' }}>
                            <Feather name="file-text" size={18} color="#DC2626" />
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: '#991B1B' }} numberOfLines={1}>{cPickedPdf.fileName}</Text>
                              <Text style={{ fontSize: 11.5, color: '#B91C1C' }}>PDF Attached • {formatFileSize(cPickedPdf.sizeBytes)}</Text>
                            </View>
                            <TouchableOpacity onPress={() => setCPickedPdf(null)} style={{ padding: 6 }}>
                              <Feather name="x" size={16} color="#B91C1C" />
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#0D9488', backgroundColor: '#F0FDFA' }}
                            onPress={() => void handlePickAdminMaterialPdf()}
                            disabled={cPickingPdf}
                          >
                            {cPickingPdf ? <ActivityIndicator size="small" color="#0D9488" /> : <Feather name="upload" size={15} color="#0F766E" />}
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F766E' }}>
                              {cPickingPdf ? 'Opening PDF Picker…' : 'Attach PDF File (Max 5 MB)'}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}

                    {(contentTab === 'materials' || contentTab === 'homework') && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                        value={cUrl}
                        onChangeText={setCUrl}
                        placeholder="Optional Resource / PDF Link (https://...)"
                        placeholderTextColor={colors.mutedForeground}
                        autoCapitalize="none"
                      />
                    )}

                    {contentTab === 'notices' && (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
                        {(['general', 'exam', 'fee', 'holiday', 'event'] as const).map((cat) => (
                          <TouchableOpacity key={cat} style={[styles.chip, cCategory === cat && styles.chipActive]} onPress={() => setCCategory(cat)}>
                            <Text style={[styles.chipText, cCategory === cat && styles.chipTextActive]}>{cat.toUpperCase()}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    )}

                    {contentTab !== 'routine' && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8, minHeight: 72, textAlignVertical: 'top' }]}
                        value={cDesc}
                        onChangeText={setCDesc}
                        placeholder="Details / Instructions / Message"
                        placeholderTextColor={colors.mutedForeground}
                        multiline
                      />
                    )}

                    <TouchableOpacity style={[styles.primaryBtn, { marginTop: 12 }]} onPress={handleAddContent} disabled={saving}>
                      {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Publish to Student Panel</Text>}
                    </TouchableOpacity>
                  </View>

                  {/* Existing Content List */}
                  {(overview[contentTab] as any[]).map((item: any) => (
                    <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.cardTitle, { color: colors.text }]}>
                            {item.title || `${item.dayOfWeek} P${item.period}: ${item.subject}`}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                            {[
                              item.targetStudentName
                                ? `${item.targetStudentName} (${item.targetClass})`
                                : item.className || item.targetClass,
                              item.subject,
                              item.dueDate || item.date,
                              item.startTime && `${item.startTime}-${item.endTime}`,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </Text>
                          {Boolean(item.body || item.description || item.instructions) && (
                            <Text style={[styles.metaText, { color: colors.mutedForeground }]} numberOfLines={2}>
                              {item.body || item.description || item.instructions}
                            </Text>
                          )}
                          {contentTab === 'materials' && Boolean(item.hasPdf) && (
                            <TouchableOpacity
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, alignSelf: 'flex-start', backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}
                              onPress={() => void handleOpenAdminMaterialPdf(item)}
                              disabled={downloadingMaterialId === String(item.id)}
                            >
                              {downloadingMaterialId === String(item.id) ? (
                                <ActivityIndicator size="small" color="#0F766E" />
                              ) : (
                                <Feather name="file-text" size={13} color="#0F766E" />
                              )}
                              <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F766E' }}>
                                Open PDF{item.fileSize ? ` (${formatFileSize(item.fileSize)})` : ''}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        <TouchableOpacity
                          style={styles.dangerIconBtn}
                          onPress={() => void handleDeleteContent(contentTab, String(item.id))}
                        >
                          <Feather name="trash-2" size={15} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* ─── MODAL: CREATE / UPDATE STUDENT CREDENTIAL ─── */}
      <Modal visible={Boolean(credModalStudent)} transparent animationType="fade" onRequestClose={() => setCredModalStudent(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Student Login Account</Text>
            {credModalStudent && (
              <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 12 }]}>
                {credModalStudent.name} • Class {credModalStudent.class} • Roll {credModalStudent.rollNumber}
              </Text>
            )}

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Student Login ID</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={credLoginId}
              onChangeText={setCredLoginId}
              autoCapitalize="characters"
              placeholder="e.g. STU-10-12"
              placeholderTextColor={colors.mutedForeground}
            />

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>
              {credModalStudent && credMap.has(String(credModalStudent.id))
                ? 'New Password (leave blank to keep current)'
                : 'Initial Password (min 4 chars)'}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={credPassword}
              onChangeText={setCredPassword}
              placeholder="Enter password"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
            />

            <View style={styles.switchLine}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>Account Active</Text>
              <Switch value={credActive} onValueChange={setCredActive} trackColor={{ false: '#CBD5E1', true: '#10B981' }} />
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setCredModalStudent(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={saveStudentCredential} disabled={saving}>
                {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Save Account</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ─── MODAL: BULK GENERATE CREDENTIALS ─── */}
      <Modal visible={bulkModalOpen} transparent animationType="fade" onRequestClose={() => setBulkModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Bulk Generate Student Logins</Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 10 }]}>
              Automatically creates Student IDs for students without login accounts yet.
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Class Scope</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {['ALL', ...classNames].map((cls) => (
                <TouchableOpacity key={cls} style={[styles.chip, bulkClass === cls && styles.chipActive]} onPress={() => setBulkClass(cls)}>
                  <Text style={[styles.chipText, bulkClass === cls && styles.chipTextActive]}>{cls === 'ALL' ? 'All Classes' : cls}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Initial Password</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={bulkPassword}
              onChangeText={setBulkPassword}
              placeholder="student123"
              placeholderTextColor={colors.mutedForeground}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setBulkModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={handleBulkGenerate} disabled={saving}>
                {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Generate</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ─── MODAL: SELECT EXAMINATION FOR ADMIT CARD POLICY ─── */}
      <Modal
        visible={admitExamPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAdmitExamPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '82%' }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Select Examination</Text>
                <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                  Choose an exam to configure admit card publishing & payment rules
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setAdmitExamPickerOpen(false)}
                style={[styles.iconBtn, { backgroundColor: colors.muted }]}
              >
                <Feather name="x" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginTop: 12 }} contentContainerStyle={{ gap: 8 }}>
              {exams.map((ex: any) => {
                const isSelected = selectedExamId === String(ex.id);
                const exPol = overview.admitCardSettings.find((s) => String(s.examId) === String(ex.id));
                return (
                  <TouchableOpacity
                    key={ex.id}
                    style={[
                      styles.examModalRow,
                      {
                        borderColor: isSelected ? '#4338CA' : colors.border,
                        backgroundColor: isSelected ? '#EEF2FF' : colors.background,
                      },
                    ]}
                    onPress={() => {
                      setSelectedExamId(String(ex.id));
                      setAdmitExamPickerOpen(false);
                    }}
                    activeOpacity={0.82}
                  >
                    <View style={[styles.examPickerIcon, isSelected && { backgroundColor: '#4338CA' }]}>
                      <Feather name="book-open" size={16} color={isSelected ? '#FFFFFF' : '#4338CA'} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>
                        {ex.name}
                      </Text>
                      <Text style={[styles.cardSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                        {getExamClassLabel(ex)} • {ex.date || 'Date TBA'}
                      </Text>
                      <View style={styles.badgeRow}>
                        <View style={[styles.badge, { backgroundColor: exPol?.published ? '#DCFCE7' : '#F1F5F9' }]}>
                          <Text style={[styles.badgeText, { color: exPol?.published ? '#166534' : '#475569' }]}>
                            {exPol
                              ? `${exPol.published ? 'Published' : 'Draft'} • ${
                                  exPol.requireFeeClearance
                                    ? formatScopeLabel(exPol.requiredFeeScope, exPol.requiredFeeTypeIds?.length || 0)
                                    : 'No Fee Lock'
                                }`
                              : 'Not Configured Yet'}
                          </Text>
                        </View>
                      </View>
                    </View>
                    {isSelected && <Feather name="check-circle" size={19} color="#4338CA" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ─── MODAL: GRANT ADMIT CARD EXCEPTION ─── */}
      <Modal visible={exModalOpen} transparent animationType="fade" onRequestClose={() => setExModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '85%' }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Grant Individual Admit Card Exception</Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 10 }]}>
              Overrides pending fee restriction for one student & exam. Logged with your Admin identity and timestamp.
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Examination</Text>
            <ScrollView style={{ maxHeight: 100 }} contentContainerStyle={styles.wrapChips}>
              {exams.map((ex: any) => (
                <TouchableOpacity key={ex.id} style={[styles.chip, exExamId === String(ex.id) && styles.chipActive]} onPress={() => setExExamId(String(ex.id))}>
                  <Text style={[styles.chipText, exExamId === String(ex.id) && styles.chipTextActive]}>
                    {ex.name} ({getExamClassLabel(ex)})
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Select Student</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={exStudentSearch}
              onChangeText={setExStudentSearch}
              placeholder="Filter student by name or roll…"
              placeholderTextColor={colors.mutedForeground}
            />
            <ScrollView style={{ maxHeight: 140, marginTop: 6 }}>
              {students
                .filter((st: any) =>
                  !exStudentSearch.trim() ||
                  String(st.name || '').toLowerCase().includes(exStudentSearch.trim().toLowerCase()) ||
                  String(st.rollNumber || '').includes(exStudentSearch.trim()),
                )
                .slice(0, 25)
                .map((st: any) => {
                  const selected = exStudentId === String(st.id);
                  return (
                    <TouchableOpacity
                      key={st.id}
                      style={[styles.selectRow, selected && { backgroundColor: '#EEF2FF', borderColor: '#4F46E5' }]}
                      onPress={() => setExStudentId(String(st.id))}
                    >
                      <Text style={{ color: colors.text, fontWeight: selected ? '700' : '500', fontSize: 13 }}>
                        {st.name} (Class {st.class}, Roll {st.rollNumber})
                      </Text>
                      {selected && <Feather name="check" size={16} color="#4F46E5" />}
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Approval Reason (Required)</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={exReason}
              onChangeText={setExReason}
              placeholder="e.g. Fee installment approved by Principal"
              placeholderTextColor={colors.mutedForeground}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setExModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={grantAdmitException} disabled={saving}>
                {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Approve Exception</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { paddingHorizontal: 16, paddingBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 12, color: '#E0E7FF', marginTop: 2 },
  tabRow: { flexDirection: 'row', gap: 8, paddingTop: 14, paddingBottom: 2 },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  tabPillActive: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#E0E7FF' },
  tabTextActive: { color: '#312E81' },
  content: { padding: 16, width: '100%', maxWidth: 820, alignSelf: 'center' },
  section: { gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  infoBanner: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'flex-start',
  },
  infoBannerText: { flex: 1, fontSize: 12.5, color: '#312E81', lineHeight: 18 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  permRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  permIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 14.5, fontWeight: '700' },
  cardSub: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  metaText: { fontSize: 11.5, marginTop: 4 },
  muted: { fontSize: 13 },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginVertical: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  switchLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148,163,184,0.28)',
    marginTop: 6,
  },
  switchLabel: { fontSize: 13.5, fontWeight: '600' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14 },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 4 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
  },
  chipActive: { backgroundColor: '#4338CA' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  badgeRow: { flexDirection: 'row', marginTop: 6 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  actionCol: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#4338CA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  outlineBtnText: { color: '#4338CA', fontSize: 12.5, fontWeight: '700' },
  dangerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#4338CA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  smallPrimaryBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  twoCol: { flexDirection: 'row', gap: 8, marginTop: 8 },
  scopeRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  scopeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  scopeBtnActive: { backgroundColor: '#4338CA', borderColor: '#4338CA' },
  scopeBtnText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  scopeBtnTextActive: { color: '#FFFFFF' },
  primaryBtn: {
    backgroundColor: '#4338CA',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  cancelBtn: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
  },
  cancelBtnText: { color: '#334155', fontSize: 14, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 20,
    padding: 20,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', marginBottom: 4 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  emptyExamBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  examPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 11,
  },
  examPickerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  examPickerTitle: { fontSize: 14.5, fontWeight: '800' },
  examPickerSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  changePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  changePillText: { color: '#4338CA', fontSize: 11.5, fontWeight: '800' },
  scopeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  scopeGridBtn: {
    width: '48.5%',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: '#CBD5E1',
    gap: 2,
  },
  scopeBtnSub: { fontSize: 10.5, fontWeight: '600', color: '#64748B' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  warnText: { flex: 1, fontSize: 12, fontWeight: '700', color: '#92400E', lineHeight: 17 },
  feeTypeList: { gap: 7, marginTop: 4 },
  feeTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.2,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxOn: {
    backgroundColor: '#4338CA',
    borderColor: '#4338CA',
  },
  feeTypeName: { fontSize: 13.5, fontWeight: '800' },
  feeTypeMeta: { fontSize: 11, fontWeight: '600' },
  feeTypeAmt: { fontSize: 13.5, fontWeight: '900' },
  policyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.2,
    borderRadius: 13,
    padding: 11,
  },
  policyBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  examModalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.2,
    borderRadius: 14,
    padding: 11,
  },
});
