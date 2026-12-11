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
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';

type TabKey = 'permissions' | 'accounts' | 'results' | 'admit' | 'content';
type ContentSubTab = 'materials' | 'homework' | 'notices' | 'routine' | 'holidays' | 'audit';
type RequiredFeeScope = 'annual' | 'all_applicable' | 'selected_fee_types';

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

export default function AdminStudentPortalScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, authenticatedFetch } = useAuth();
  const { students, exams, classes, feeTypes } = useApp();

  const [tab, setTab] = useState<TabKey>('permissions');
  const [contentTab, setContentTab] = useState<ContentSubTab>('notices');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [overview, setOverview] = useState<OverviewData>({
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
  });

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
  const [selectedExamId, setSelectedExamId] = useState('');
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

  const classNames = useMemo(() => {
    const set = new Set<string>();
    classes.forEach((c: any) => { if (c?.name) set.add(String(c.name)); });
    students.forEach((s: any) => { if (s?.class) set.add(String(s.class)); });
    return Array.from(set);
  }, [classes, students]);

  const loadOverview = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/overview');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load Student Portal settings');
      setOverview({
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
      });
    } catch (err: any) {
      Alert.alert('Load Error', err?.message || 'Unable to load Student Portal controls.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authenticatedFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!selectedExamId && exams.length > 0) {
      setSelectedExamId(String(exams[0].id));
      setExExamId(String(exams[0].id));
    }
  }, [exams, selectedExamId]);

  // Sync admit card editor whenever selected exam/class changes
  useEffect(() => {
    if (!selectedExamId) return;
    const match = overview.admitCardSettings.find(
      (s) => s.examId === selectedExamId && s.className.toLowerCase() === selectedAdmitClass.toLowerCase(),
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
    setSaving(true);
    try {
      const res = await authenticatedFetch('/admin/student-portal/admit-cards', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: selectedExamId,
          className: selectedAdmitClass,
          generated: admitGenerated,
          published: admitPublished,
          allowStudentDownload: admitAllowDl,
          requireFeeClearance: admitReqFee,
          requiredFeeScope: admitFeeScope,
          requiredFeeTypeIds: admitFeeTypeIds,
          previousDuesRequired: Number(admitPrevDues) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save admit card policy');
      await loadOverview(true);
      Alert.alert('Saved', 'Admit card publishing & fee clearance policy updated.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save admit card policy');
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
        payload = { title: cTitle.trim(), subject: cSubject.trim(), className: cClass, description: cDesc.trim(), fileUrl: cUrl.trim(), fileName: cTitle.trim() };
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
          {tab === 'admit' && (
            <View style={styles.section}>
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 10 }]}>Admit Card Publishing & Fee Rules</Text>

                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Select Examination</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {exams.map((ex: any) => (
                    <TouchableOpacity
                      key={ex.id}
                      style={[styles.chip, selectedExamId === String(ex.id) && styles.chipActive]}
                      onPress={() => setSelectedExamId(String(ex.id))}
                    >
                      <Text style={[styles.chipText, selectedExamId === String(ex.id) && styles.chipTextActive]}>
                        {ex.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Target Class</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {['ALL', ...classNames].map((cls) => (
                    <TouchableOpacity
                      key={cls}
                      style={[styles.chip, selectedAdmitClass === cls && styles.chipActive]}
                      onPress={() => setSelectedAdmitClass(cls)}
                    >
                      <Text style={[styles.chipText, selectedAdmitClass === cls && styles.chipTextActive]}>
                        {cls === 'ALL' ? 'All Classes' : cls}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Admit Card Generated</Text>
                  <Switch value={admitGenerated} onValueChange={setAdmitGenerated} trackColor={{ false: '#CBD5E1', true: '#4F46E5' }} />
                </View>
                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Publish Admit Card to Students</Text>
                  <Switch value={admitPublished} onValueChange={setAdmitPublished} trackColor={{ false: '#CBD5E1', true: '#10B981' }} />
                </View>
                <View style={styles.switchLine}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Allow Student PDF Download</Text>
                  <Switch value={admitAllowDl} onValueChange={setAdmitAllowDl} trackColor={{ false: '#CBD5E1', true: '#2563EB' }} />
                </View>
                <View style={styles.switchLine}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.switchLabel, { color: colors.text }]}>Require Full Fee Clearance</Text>
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      Live server check before every download; blocks partial payments.
                    </Text>
                  </View>
                  <Switch value={admitReqFee} onValueChange={setAdmitReqFee} trackColor={{ false: '#CBD5E1', true: '#D97706' }} />
                </View>

                {admitReqFee && (
                  <>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Required Fee Scope</Text>
                    <View style={styles.scopeRow}>
                      {([
                        { id: 'annual', label: 'Annual Fee' },
                        { id: 'all_applicable', label: 'All Applicable' },
                        { id: 'selected_fee_types', label: 'Selected Types' },
                      ] as Array<{ id: RequiredFeeScope; label: string }>).map((sc) => (
                        <TouchableOpacity
                          key={sc.id}
                          style={[styles.scopeBtn, admitFeeScope === sc.id && styles.scopeBtnActive]}
                          onPress={() => setAdmitFeeScope(sc.id)}
                        >
                          <Text style={[styles.scopeBtnText, admitFeeScope === sc.id && styles.scopeBtnTextActive]}>
                            {sc.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {admitFeeScope === 'selected_fee_types' && feeTypes.length > 0 && (
                      <View style={styles.wrapChips}>
                        {feeTypes.map((ft: any) => {
                          const on = admitFeeTypeIds.includes(String(ft.id));
                          return (
                            <TouchableOpacity
                              key={ft.id}
                              style={[styles.chip, on && styles.chipActive]}
                              onPress={() =>
                                setAdmitFeeTypeIds((prev) =>
                                  on ? prev.filter((x) => x !== String(ft.id)) : [...prev, String(ft.id)],
                                )
                              }
                            >
                              <Text style={[styles.chipText, on && styles.chipTextActive]}>
                                {ft.name} (₹{ft.amount})
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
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

                <TouchableOpacity style={[styles.primaryBtn, { marginTop: 14 }]} onPress={saveAdmitPolicy} disabled={saving}>
                  {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Save Admit Card Policy</Text>}
                </TouchableOpacity>
              </View>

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
          )}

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

                    {(contentTab === 'materials' || contentTab === 'homework') && (
                      <TextInput
                        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted, marginTop: 8 }]}
                        value={cUrl}
                        onChangeText={setCUrl}
                        placeholder="Resource / PDF Link (https://...)"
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
                            {[item.className || item.targetClass, item.subject, item.dueDate || item.date, item.startTime && `${item.startTime}-${item.endTime}`]
                              .filter(Boolean)
                              .join(' • ')}
                          </Text>
                          {Boolean(item.body || item.description || item.instructions) && (
                            <Text style={[styles.metaText, { color: colors.mutedForeground }]} numberOfLines={2}>
                              {item.body || item.description || item.instructions}
                            </Text>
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

      {/* ─── MODAL: GRANT ADMIT CARD EXCEPTION ─── */}
      <Modal visible={exModalOpen} transparent animationType="fade" onRequestClose={() => setExModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '85%' }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Grant Individual Admit Card Exception</Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground, marginBottom: 10 }]}>
              Overrides pending fee restriction for one student & exam. Logged with your Admin identity and timestamp.
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Examination</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {exams.map((ex: any) => (
                <TouchableOpacity key={ex.id} style={[styles.chip, exExamId === String(ex.id) && styles.chipActive]} onPress={() => setExExamId(String(ex.id))}>
                  <Text style={[styles.chipText, exExamId === String(ex.id) && styles.chipTextActive]}>{ex.name}</Text>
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
});
