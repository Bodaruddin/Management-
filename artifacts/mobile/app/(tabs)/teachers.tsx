import React, { useState, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput,
  Modal, ScrollView, Alert, Switch, Platform, Image, ActivityIndicator
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/context/AuthContext';
import { useApp, Teacher, SalaryRecord, compareSalaryRecordsNewestFirst } from '@/context/AppContext';
import EmptyState from '@/components/EmptyState';
import SalarySuccessModal from '@/components/SalarySuccessModal';
import PremiumAlert from '@/components/PremiumAlert';
import ReceiptPrintModal from '@/components/ReceiptPrintModal';
import { compressAvatarPhoto } from '@/utils/imageCompression';

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function displayDateFromDate(date: Date): string {
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function formatDateInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function parseDisplayDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) return null;
  return `${yearText}-${monthText}-${dayText}`;
}

function formatStoredDateForInput(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

const BLANK = {
  name: '', subject: '', mobileNumber: '', salary: '', username: '', password: '', joinDate: '',
  permissions: { addStudent: false, feeCollection: false, manageClasses: false, manageExams: false, manageResults: false, promoteStudents: false, sendFeeReminder: false, allowMarkEdit: false, reEnrollFace: false, facelessAttendance: false, uploadStudyMaterial: false, giveAssignment: false, manageClassRoutine: false }, photo: undefined as string | undefined
};

export default function TeachersScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, forceLogoutTeacher } = useAuth();
  const { teachers, addTeacher, updateTeacher, setTeacherFacelessAttendancePermission, setTeacherStudyMaterialPermission, setTeacherAssignmentPermission, setTeacherClassRoutinePermission, deleteTeacher, salaryRecords, addSalaryRecord, deleteSalaryRecord, documentBranding } = useApp();

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Teacher | null>(null);
  const [detailTeacher, setDetailTeacher] = useState<Teacher | null>(null);
  const [form, setForm] = useState({ ...BLANK });

  // Salary management
  const [showSalaryModal, setShowSalaryModal] = useState(false);
  const [salaryTeacher, setSalaryTeacher] = useState<Teacher | null>(null);
  const [salaryMonth, setSalaryMonth] = useState(MONTH_NAMES[new Date().getMonth()]);
  const [salaryYear, setSalaryYear] = useState(String(new Date().getFullYear()));
  const [salaryAmount, setSalaryAmount] = useState('');
  const [salaryPaidDate, setSalaryPaidDate] = useState(displayDateFromDate(new Date()));
  const [salaryStatus] = useState<'paid'>('paid');
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Teacher | null>(null);
  const [logoutTarget, setLogoutTarget] = useState<Teacher | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutAlert, setLogoutAlert] = useState<{ variant: 'success' | 'warning'; title: string; message: string } | null>(null);
  const [confirmDeleteSalaryId, setConfirmDeleteSalaryId] = useState<string | null>(null);
  const [salarySuccess, setSalarySuccess] = useState<{ name: string; month: string; year: string; amount: number; paidDate: string; rec: any; teacher: Teacher } | null>(null);
  const [printSalaryTarget, setPrintSalaryTarget] = useState<{ record: SalaryRecord; teacher?: Teacher } | null>(null);
  const [showTeacherSuccess, setShowTeacherSuccess] = useState(false);

  const now = new Date();
  const curMonth = MONTH_NAMES[now.getMonth()];
  const curYear = now.getFullYear();

  const getSalaryRecord = (teacherId: string, month: string, year: number) =>
    salaryRecords.find(s => s.teacherId === teacherId && s.month === month && s.year === year);

  const getCurrentSalary = (teacherId: string) => getSalaryRecord(teacherId, curMonth, curYear);

  const openAdd = () => { setEditing(null); setForm({ ...BLANK, joinDate: displayDateFromDate(new Date()) }); setShowModal(true); };
  const openEdit = (t: Teacher) => {
    setEditing(t);
    setForm({ name: t.name, subject: t.subject, mobileNumber: t.mobileNumber, salary: t.salary > 0 ? String(t.salary) : '', username: t.username, password: t.password, joinDate: formatStoredDateForInput(t.joinDate), permissions: { ...t.permissions }, photo: t.photo });
    setShowModal(true);
  };

  const handleSave = async () => {
    const monthlySalary = form.salary.trim() === '' ? 0 : Number(form.salary);
    if (!form.name.trim() || !form.subject.trim() || !form.username.trim() || !form.password.trim()) {
      Alert.alert('Validation', 'Please fill all required fields');
      return;
    }
    if (form.salary.trim() !== '' && (!Number.isInteger(monthlySalary) || monthlySalary <= 0)) {
      Alert.alert('Validation', 'Enter a valid monthly salary greater than ₹0, or leave it blank');
      return;
    }
    const joinDate = parseDisplayDate(form.joinDate);
    if (!joinDate) {
      Alert.alert('Validation', 'Enter a valid joining date in DD/MM/YYYY format');
      return;
    }
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const data = { name: form.name.trim(), subject: form.subject.trim(), mobileNumber: form.mobileNumber.trim(), salary: monthlySalary, username: form.username.trim(), password: form.password, joinDate, permissions: form.permissions, photo: form.photo };
    try {
      if (editing) {
        const saved = await updateTeacher(editing.id, data);
        if (Boolean(editing.permissions.uploadStudyMaterial) !== Boolean(form.permissions.uploadStudyMaterial)) {
          await setTeacherStudyMaterialPermission(saved.id, Boolean(form.permissions.uploadStudyMaterial));
        }
        if (Boolean(editing.permissions.giveAssignment) !== Boolean(form.permissions.giveAssignment)) {
          await setTeacherAssignmentPermission(saved.id, Boolean(form.permissions.giveAssignment));
        }
        if (Boolean(editing.permissions.manageClassRoutine) !== Boolean(form.permissions.manageClassRoutine)) {
          await setTeacherClassRoutinePermission(saved.id, Boolean(form.permissions.manageClassRoutine));
        }
      } else {
        const created = await addTeacher(data);
        if (form.permissions.uploadStudyMaterial) {
          await setTeacherStudyMaterialPermission(created.id, true);
        }
        if (form.permissions.giveAssignment) {
          await setTeacherAssignmentPermission(created.id, true);
        }
        if (form.permissions.manageClassRoutine) {
          await setTeacherClassRoutinePermission(created.id, true);
        }
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setShowTeacherSuccess(true);
      }
      setShowModal(false);
    } catch (error: any) {
      Alert.alert('Save failed', error?.message ?? 'Could not save the teacher to the database.');
    }
  };

  const handleDelete = (t: Teacher) => {
    setConfirmDelete(t);
  };

  const confirmDoDelete = async () => {
    if (!confirmDelete) return;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    deleteTeacher(confirmDelete.id);
    setDetailTeacher(null);
    setConfirmDelete(null);
  };

  const confirmForceLogout = async () => {
    if (!logoutTarget) return;
    setLogoutBusy(true);
    try {
      const result = await forceLogoutTeacher(logoutTarget.id);
      if (!result.success) {
        setLogoutAlert({
          variant: 'warning',
          title: 'Could not sign out teacher',
          message: result.error ?? 'Please try again.',
        });
        return;
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setLogoutAlert({
        variant: 'success',
        title: result.revokedSessions
          ? 'Teacher signed out'
          : 'No active session found',
        message: result.revokedSessions
          ? `${logoutTarget.name} will be signed out on their active devices. They will need to sign in again.`
          : `${logoutTarget.name} does not have an active teacher session right now.`,
      });
    } finally {
      setLogoutBusy(false);
      setLogoutTarget(null);
    }
  };

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0]) {
      const photo = await compressAvatarPhoto(result.assets[0]);
      if (photo) {
        setForm(prev => ({ ...prev, photo }));
      }
    }
  };

  const openSalaryModal = (t: Teacher) => {
    setSalaryTeacher(t);
    setSalaryMonth(curMonth);
    setSalaryYear(String(curYear));
    setSalaryAmount('');
    setSalaryPaidDate(displayDateFromDate(new Date()));
    setShowSalaryModal(true);
  };

  const handlePaySalary = async () => {
    if (!salaryAmount || Number(salaryAmount) <= 0) { Alert.alert('Validation', 'Enter a valid salary amount'); return; }
    if (!salaryTeacher) return;
    const paidDate = parseDisplayDate(salaryPaidDate);
    if (!paidDate) {
      Alert.alert('Validation', 'Enter a valid payment date in DD/MM/YYYY format, for example 12/09/2026.');
      return;
    }
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const rec = addSalaryRecord({
      teacherId: salaryTeacher.id,
      teacherName: salaryTeacher.name,
      month: salaryMonth,
      year: Number(salaryYear) || curYear,
      amount: Number(salaryAmount),
      status: 'paid',
      paidDate,
    });
    setShowSalaryModal(false);
    setSalarySuccess({ name: salaryTeacher.name, month: salaryMonth, year: salaryYear, amount: Number(salaryAmount), paidDate, rec, teacher: salaryTeacher });
  };


  const s = styles(colors);
  const botPad = Platform.OS === 'web' ? 84 : insets.bottom + 80;

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <View style={[s.topBar, { backgroundColor: colors.card, borderBottomColor: colors.border, paddingTop: Platform.OS === 'web' ? 12 : 8 }]}>
        <Text style={[s.countText, { color: colors.mutedForeground }]}>{teachers.length} teacher{teachers.length !== 1 ? 's' : ''}</Text>
        <TouchableOpacity style={[s.addBtn, { backgroundColor: colors.primary }]} onPress={openAdd} activeOpacity={0.8}>
          <Feather name="plus" size={18} color="#fff" />
          <Text style={s.addBtnText}>Add Teacher</Text>
        </TouchableOpacity>
      </View>
      <FlatList
        data={teachers}
        keyExtractor={i => i.id}
        contentContainerStyle={{ padding: 16, paddingBottom: botPad, flexGrow: 1 }}
        ListEmptyComponent={<EmptyState icon="user-check" title="No Teachers" subtitle="Add your first teacher" onAction={openAdd} actionLabel="Add Teacher" />}
        renderItem={({ item: t }) => {
          const sal = getCurrentSalary(t.id);
          return (
            <TouchableOpacity style={[card.container, { backgroundColor: colors.card }]} onPress={() => setDetailTeacher(t)} activeOpacity={0.85}>
              <View style={card.row}>
                <View style={[card.avatar, { backgroundColor: colors.secondary }]}>
                  {t.photo ? (
                    <Image source={{ uri: t.photo }} style={card.avatarImage} />
                  ) : (
                    <Text style={[card.avatarText, { color: colors.primary }]}>{t.name.charAt(0)}</Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[card.name, { color: colors.text }]}>{t.name}</Text>
                  <Text style={[card.sub, { color: colors.mutedForeground }]}>{t.subject}</Text>
                  <Text style={[card.sub, { color: colors.mutedForeground }]}>@{t.username}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={[card.salary, { color: colors.text }]}>₹{t.salary.toLocaleString('en-IN')}/mo</Text>
                  <View style={[card.badge, { backgroundColor: sal?.status === 'paid' ? colors.success + '20' : colors.muted }]}>
                    <Text style={[card.badgeText, { color: sal?.status === 'paid' ? colors.success : colors.mutedForeground }]}>
                      {sal?.status === 'paid' ? 'Paid' : 'Not paid'}
                    </Text>
                  </View>
                </View>
              </View>
              <View style={[card.perms, { borderTopColor: colors.border }]}>
                {t.permissions.addStudent && <View style={[card.permBadge, { backgroundColor: colors.info + '15' }]}><Text style={[card.permText, { color: colors.info }]}>Add Students</Text></View>}
                {t.permissions.feeCollection && <View style={[card.permBadge, { backgroundColor: colors.success + '15' }]}><Text style={[card.permText, { color: colors.success }]}>Collect Fees</Text></View>}
                {t.permissions.manageClasses && <View style={[card.permBadge, { backgroundColor: colors.accent + '15' }]}><Text style={[card.permText, { color: colors.accent }]}>Classes</Text></View>}
                {t.permissions.manageExams && <View style={[card.permBadge, { backgroundColor: colors.primary + '15' }]}><Text style={[card.permText, { color: colors.primary }]}>Exams</Text></View>}
                {t.permissions.manageResults && <View style={[card.permBadge, { backgroundColor: '#8B5CF6' + '15' }]}><Text style={[card.permText, { color: '#8B5CF6' }]}>Results</Text></View>}
                {t.permissions.promoteStudents && <View style={[card.permBadge, { backgroundColor: '#059669' + '15' }]}><Text style={[card.permText, { color: '#059669' }]}>Promote</Text></View>}
                {t.permissions.sendFeeReminder && <View style={[card.permBadge, { backgroundColor: '#F59E0B' + '15' }]}><Text style={[card.permText, { color: '#F59E0B' }]}>Fee Reminder</Text></View>}
                {t.permissions.uploadStudyMaterial && <View style={[card.permBadge, { backgroundColor: '#0D9488' + '15' }]}><Text style={[card.permText, { color: '#0D9488' }]}>Study Materials</Text></View>}
                {t.permissions.giveAssignment && <View style={[card.permBadge, { backgroundColor: '#4F46E5' + '15' }]}><Text style={[card.permText, { color: '#4F46E5' }]}>Assignments</Text></View>}
                {t.permissions.manageClassRoutine && <View style={[card.permBadge, { backgroundColor: '#0891B2' + '15' }]}><Text style={[card.permText, { color: '#0891B2' }]}>Class Routine</Text></View>}
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* ════ Teacher Detail Modal ════ */}
      <Modal visible={!!detailTeacher && !printSalaryTarget} animationType="slide" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, m.detailSheet, { backgroundColor: colors.card }]}>
            {detailTeacher && (() => {
              const sal = getCurrentSalary(detailTeacher.id);
              const salHistory = salaryRecords
                .filter(s => s.teacherId === detailTeacher.id)
                .sort(compareSalaryRecordsNewestFirst);
              const totalPaid = salHistory
                .filter(s => s.status === 'paid')
                .reduce((total, record) => total + record.amount, 0);
              return (
                <>
                  <View style={[m.header, { borderBottomColor: colors.border }]}>
                    <Text style={[m.title, { color: colors.text }]}>Teacher Details</Text>
                    <TouchableOpacity onPress={() => setDetailTeacher(null)}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
                  </View>
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{ padding: 20, paddingBottom: 140 }}
                    showsVerticalScrollIndicator={false}
                  >
                    {/* Info Card */}
                    <View style={[detail.infoCard, { backgroundColor: colors.secondary }]}>
                      <View style={[detail.bigAvatar, { backgroundColor: colors.primary }]}>
                        {detailTeacher.photo ? (
                          <Image source={{ uri: detailTeacher.photo }} style={detail.bigAvatarImage} />
                        ) : (
                          <Text style={detail.bigAvatarText}>{detailTeacher.name.charAt(0)}</Text>
                        )}
                      </View>
                      <Text style={[detail.bigName, { color: colors.text }]}>{detailTeacher.name}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 14 }}>{detailTeacher.subject}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 13, marginTop: 2 }}>{detailTeacher.mobileNumber}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}>@{detailTeacher.username} • Joined {detailTeacher.joinDate}</Text>
                    </View>

                    {/* Total Paid Salary */}
                    <View style={[detail.salaryCard, { borderColor: sal?.status === 'paid' ? colors.success : colors.border, backgroundColor: sal?.status === 'paid' ? colors.success + '10' : colors.muted }]}>
                      <View>
                        <Text style={{ fontSize: 13, color: colors.mutedForeground }}>Total Salary Paid</Text>
                        <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>₹{totalPaid.toLocaleString('en-IN')}</Text>
                        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                          {sal?.status === 'paid' ? `${curMonth} ${curYear} paid` : `Monthly salary: ₹${detailTeacher.salary.toLocaleString('en-IN')}`}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[detail.salaryBtn, { backgroundColor: colors.primary }]}
                        onPress={() => { setDetailTeacher(null); openSalaryModal(detailTeacher); }}
                        activeOpacity={0.8}
                      >
                        <Feather name="plus" size={15} color="#fff" />
                        <Text style={{ color: '#fff', fontWeight: '600', fontSize: 12 }}>Add Salary</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Permissions */}
                    <Text style={[m.sectionLabel, { color: colors.text }]}>Permissions</Text>
                    {([
                      { key: 'addStudent' as const, label: 'Add Students', desc: 'Can add new students to the system' },
                      { key: 'feeCollection' as const, label: 'Fee Collection', desc: 'Can collect fees from students' },
                      { key: 'sendFeeReminder' as const, label: 'Fee Reminder', desc: 'Can send WhatsApp & SMS fee reminders to parents' },
                      { key: 'manageClasses' as const, label: 'Manage Classes', desc: 'Can add, edit and delete classes' },
                      { key: 'manageExams' as const, label: 'Create Exams', desc: 'Can create and delete exams' },
                      { key: 'manageResults' as const, label: 'Manage Results', desc: 'Can view and enter student marks' },
                      { key: 'allowMarkEdit' as const, label: 'Allow Mark Edit', desc: 'Can edit marks after submitting them' },
                      { key: 'promoteStudents' as const, label: 'Promote Students', desc: 'Can promote students to next class' },
                      { key: 'reEnrollFace' as const, label: 'Re-enroll Face Permission', desc: 'Allow one face profile replacement; revokes automatically after success' },
                      { key: 'facelessAttendance' as const, label: 'Face-free Attendance', desc: 'Allow check-in and check-out without face matching; configured attendance hours and school location still apply' },
                      { key: 'uploadStudyMaterial' as const, label: 'Upload Study Materials', desc: 'Can upload PDF notes and study materials for students' },
                      { key: 'giveAssignment' as const, label: 'Give Assignments & Tasks', desc: 'Can create assignments, tasks, and homework for students' },
                      { key: 'manageClassRoutine' as const, label: 'Add & Manage Class Routine', desc: 'Can add class timetable periods visible to students' },
                    ]).map(perm => (
                      <View key={perm.key} style={[detail.permRow, { borderBottomColor: colors.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{perm.label}</Text>
                          <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{perm.desc}</Text>
                        </View>
                        <Switch
                          value={detailTeacher.permissions[perm.key]}
                          onValueChange={async (val) => {
                            await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            const updated = { ...detailTeacher, permissions: { ...detailTeacher.permissions, [perm.key]: val } };
                            try {
                              if (perm.key === 'facelessAttendance') {
                                await setTeacherFacelessAttendancePermission(detailTeacher.id, val);
                                setDetailTeacher(current => current
                                  ? { ...current, permissions: { ...current.permissions, facelessAttendance: val } }
                                  : current);
                                return;
                              }
                              if (perm.key === 'uploadStudyMaterial') {
                                await setTeacherStudyMaterialPermission(detailTeacher.id, val);
                                setDetailTeacher(current => current
                                  ? { ...current, permissions: { ...current.permissions, uploadStudyMaterial: val } }
                                  : current);
                                return;
                              }
                              if (perm.key === 'giveAssignment') {
                                await setTeacherAssignmentPermission(detailTeacher.id, val);
                                setDetailTeacher(current => current
                                  ? { ...current, permissions: { ...current.permissions, giveAssignment: val } }
                                  : current);
                                return;
                              }
                              if (perm.key === 'manageClassRoutine') {
                                await setTeacherClassRoutinePermission(detailTeacher.id, val);
                                setDetailTeacher(current => current
                                  ? { ...current, permissions: { ...current.permissions, manageClassRoutine: val } }
                                  : current);
                                return;
                              }
                              const saved = await updateTeacher(detailTeacher.id, { permissions: updated.permissions });
                              setDetailTeacher(saved);
                            } catch (error: any) {
                              Alert.alert('Save failed', error?.message ?? 'Could not update teacher permissions.');
                            }
                          }}
                          trackColor={{ true: colors.primary, false: colors.border }}
                          thumbColor="#fff"
                        />
                      </View>
                    ))}

                    {/* Salary History */}
                    <Text style={[m.sectionLabel, { color: colors.text, marginTop: 20 }]}>Salary History</Text>
                    {salHistory.length === 0 && (
                      <Text style={{ color: colors.mutedForeground, fontSize: 13, paddingVertical: 10 }}>No salary records yet</Text>
                    )}
                    {salHistory.map(r => (
                      <View key={r.id} style={[detail.histRow, { borderBottomColor: colors.border }]}>
                        {confirmDeleteSalaryId === r.id ? (
                          /* ── inline confirm ── */
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Text style={{ fontSize: 13, color: colors.mutedForeground, flex: 1 }}>Delete {r.month} {r.year}?</Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <TouchableOpacity
                                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.muted, borderWidth: 1, borderColor: colors.border }}
                                onPress={() => setConfirmDeleteSalaryId(null)}
                              >
                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>Cancel</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.destructive }}
                                onPress={() => { deleteSalaryRecord(r.id); setConfirmDeleteSalaryId(null); }}
                              >
                                <Text style={{ fontSize: 13, fontWeight: '600', color: '#fff' }}>Delete</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        ) : (
                          /* ── normal row ── */
                          <>
                            <View style={[detail.histIcon, { backgroundColor: r.status === 'paid' ? colors.success + '20' : colors.warning + '20' }]}>
                              <Feather name={r.status === 'paid' ? 'check' : 'clock'} size={15} color={r.status === 'paid' ? colors.success : colors.warning} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{r.month} {r.year}</Text>
                              {r.paidDate && <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Paid: {r.paidDate}</Text>}
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>₹{r.amount.toLocaleString('en-IN')}</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                                {r.status === 'paid' && (
                                  <TouchableOpacity
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    accessibilityLabel="Print salary receipt options"
                                    onPress={() => setPrintSalaryTarget({ record: r, teacher: detailTeacher })}
                                  >
                                    <Feather name="printer" size={14} color={colors.primary} />
                                  </TouchableOpacity>
                                )}
                                <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: r.status === 'paid' ? colors.success + '20' : colors.warning + '20' }}>
                                  <Text style={{ fontSize: 11, fontWeight: '700', color: r.status === 'paid' ? colors.success : colors.warning }}>{r.status === 'paid' ? 'PAID' : 'PENDING'}</Text>
                                </View>
                                <TouchableOpacity
                                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                  onPress={() => setConfirmDeleteSalaryId(r.id)}
                                >
                                  <Feather name="trash-2" size={14} color={colors.destructive} />
                                </TouchableOpacity>
                              </View>
                            </View>
                          </>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                  <View style={[m.detailFooter, { borderTopColor: colors.border }]}>
                    {user?.role === 'admin' && (
                      <TouchableOpacity
                        testID="teacher-force-logout-button"
                        accessibilityRole="button"
                        accessibilityLabel={`Sign out ${detailTeacher.name} on all devices`}
                        style={[
                          detail.accessAction,
                          { backgroundColor: colors.secondary, borderColor: `${colors.primary}35` },
                          logoutBusy && { opacity: 0.6 },
                        ]}
                        onPress={() => setLogoutTarget(detailTeacher)}
                        activeOpacity={0.82}
                        disabled={logoutBusy}
                      >
                        <View style={[detail.accessIcon, { backgroundColor: `${colors.primary}16` }]}>
                          <Feather name="log-out" size={18} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[detail.accessTitle, { color: colors.text }]}>Sign out teacher</Text>
                          <Text style={[detail.accessDescription, { color: colors.mutedForeground }]}>End their active session across devices</Text>
                        </View>
                        <Feather name="chevron-right" size={18} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                    <View style={m.footerActions}>
                      <TouchableOpacity style={[m.footBtn, { borderColor: colors.destructive }]} onPress={() => handleDelete(detailTeacher)} activeOpacity={0.8}>
                        <Feather name="trash-2" size={16} color={colors.destructive} />
                        <Text style={{ color: colors.destructive, fontWeight: '600' }}>Delete</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[m.footBtn, { flex: 2, backgroundColor: colors.primary }]} onPress={() => { setDetailTeacher(null); openEdit(detailTeacher); }} activeOpacity={0.8}>
                        <Feather name="edit-2" size={16} color="#fff" />
                        <Text style={{ color: '#fff', fontWeight: '600' }}>Edit Teacher</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* Confirm remote teacher sign-out */}
      <Modal
        visible={!!logoutTarget}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => { if (!logoutBusy) setLogoutTarget(null); }}
      >
        <View style={m.logoutOverlay}>
          <View style={[m.logoutCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[m.logoutIcon, { backgroundColor: `${colors.destructive}14` }]}>
              <Feather name="log-out" size={22} color={colors.destructive} />
            </View>
            <Text style={[m.logoutTitle, { color: colors.text }]}>Sign out this teacher?</Text>
            <Text style={[m.logoutMessage, { color: colors.mutedForeground }]}>
              {logoutTarget?.name} will be signed out on their active devices and will need to sign in again.
            </Text>
            <View style={m.logoutActions}>
              <TouchableOpacity
                style={[m.logoutCancel, { backgroundColor: colors.muted }]}
                onPress={() => setLogoutTarget(null)}
                disabled={logoutBusy}
                activeOpacity={0.8}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="teacher-force-logout-confirm"
                accessibilityRole="button"
                style={[m.logoutConfirm, { backgroundColor: colors.destructive }, logoutBusy && { opacity: 0.75 }]}
                onPress={confirmForceLogout}
                disabled={logoutBusy}
                activeOpacity={0.85}
              >
                {logoutBusy
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Feather name="log-out" size={16} color="#fff" />}
                <Text style={{ color: '#fff', fontWeight: '700' }}>{logoutBusy ? 'Signing out…' : 'Sign out'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ════ Add/Edit Teacher Modal ════ */}
      <Modal visible={showModal} animationType="slide" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, { backgroundColor: colors.card }]}>
            <View style={[m.header, { borderBottomColor: colors.border }]}>
              <Text style={[m.title, { color: colors.text }]}>{editing ? 'Edit Teacher' : 'Add Teacher'}</Text>
              <TouchableOpacity onPress={() => setShowModal(false)}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 20 }} keyboardShouldPersistTaps="handled">
              <View style={{ alignItems: 'center', marginBottom: 24 }}>
                <TouchableOpacity style={[m.photoUpload, { backgroundColor: colors.secondary }]} onPress={handlePickImage}>
                  {form.photo ? (
                    <Image source={{ uri: form.photo }} style={m.photoImage} />
                  ) : (
                    <>
                      <Feather name="camera" size={24} color={colors.primary} />
                      <Text style={[m.photoUploadText, { color: colors.primary }]}>Upload Photo</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              {([
                { key: 'name', label: 'Full Name *', placeholder: 'Teacher full name' },
                { key: 'subject', label: 'Subject *', placeholder: 'e.g. Mathematics' },
                { key: 'mobileNumber', label: 'Mobile Number', placeholder: '10-digit number', keyboard: 'phone-pad' as const },
                { key: 'joinDate', label: 'Joining Date *', placeholder: 'DD/MM/YYYY', keyboard: 'number-pad' as const },
                { key: 'salary', label: 'Monthly Salary (₹)', placeholder: 'Optional — e.g. 25000', keyboard: 'number-pad' as const },
                { key: 'username', label: 'Username *', placeholder: 'Login username' },
                { key: 'password', label: 'Password *', placeholder: 'Login password' },
              ] as { key: keyof typeof BLANK & string; label: string; placeholder: string; keyboard?: any }[]).map(f => (
                <View key={f.key} style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 8 }}>{f.label}</Text>
                  <TextInput
                    style={[inp.input, { backgroundColor: colors.muted, color: colors.text, borderColor: colors.border }]}
                    value={(form as any)[f.key]}
                    onChangeText={v => setForm(p => ({ ...p, [f.key]: f.key === 'salary' ? v.replace(/\D/g, '') : f.key === 'joinDate' ? formatDateInput(v) : v }))}
                    placeholder={f.placeholder}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType={f.keyboard}
                    autoCapitalize="none"
                    secureTextEntry={f.key === 'password'}
                  />
                </View>
              ))}
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 12 }}>Permissions</Text>
              {([
                { key: 'addStudent' as const, label: 'Can Add Students', desc: 'Allow adding new students' },
                { key: 'feeCollection' as const, label: 'Can Collect Fees', desc: 'Allow fee collection' },
                { key: 'sendFeeReminder' as const, label: 'Can Send Fee Reminders', desc: 'Allow sending WhatsApp & SMS fee reminders to parents' },
                { key: 'manageClasses' as const, label: 'Can Manage Classes', desc: 'Allow adding, editing & deleting classes' },
                { key: 'manageExams' as const, label: 'Can Create Exams', desc: 'Allow creating & deleting exams' },
                { key: 'manageResults' as const, label: 'Can Manage Results', desc: 'Allow viewing & entering student marks' },
                { key: 'allowMarkEdit' as const, label: 'Allow Mark Edit', desc: 'Allow editing submitted marks' },
                { key: 'promoteStudents' as const, label: 'Can Promote Students', desc: 'Allow promoting students to next class' },
                { key: 'reEnrollFace' as const, label: 'Re-enroll Face Permission', desc: 'Allow one face profile replacement; revokes automatically after success' },
                { key: 'uploadStudyMaterial' as const, label: 'Can Upload Study Materials', desc: 'Allow uploading PDF study materials for students' },
                { key: 'giveAssignment' as const, label: 'Can Give Assignments & Tasks', desc: 'Allow giving assignments, tasks, and homework to students' },
                { key: 'manageClassRoutine' as const, label: 'Can Add Class Routine', desc: 'Allow adding class timetable periods visible to students' },
              ]).map(p => (
                <View key={p.key} style={{ marginBottom: 16, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.muted }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1, marginRight: 12 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{p.label}</Text>
                      <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 2 }}>{p.desc}</Text>
                    </View>
                    <Switch value={form.permissions[p.key]} onValueChange={val => setForm(prev => ({ ...prev, permissions: { ...prev.permissions, [p.key]: val } }))} trackColor={{ true: colors.primary, false: colors.border }} thumbColor="#fff" />
                  </View>
                </View>
              ))}
            </ScrollView>
            <View style={[m.footer, { borderTopColor: colors.border }]}>
              <TouchableOpacity style={[m.footBtn, { borderColor: colors.border }]} onPress={() => setShowModal(false)} activeOpacity={0.8}>
                <Text style={{ color: colors.text, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[m.footBtn, { flex: 2, backgroundColor: colors.primary }]} onPress={handleSave} activeOpacity={0.8}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Save Teacher</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ════ Pay Salary Modal ════ */}
      <Modal visible={showSalaryModal} animationType="slide" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, { backgroundColor: colors.card }]}>
            <View style={[m.header, { borderBottomColor: colors.border }]}>
              <View>
                <Text style={[m.title, { color: colors.text }]}>Add Salary Payment</Text>
                {salaryTeacher && <Text style={{ fontSize: 13, color: colors.mutedForeground }}>{salaryTeacher.name}</Text>}
              </View>
              <TouchableOpacity onPress={() => setShowSalaryModal(false)}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 20 }} keyboardShouldPersistTaps="handled">
              {/* Month picker */}
              <View style={{ marginBottom: 16 }}>
                <Text style={[sal_.label, { color: colors.text }]}>Month *</Text>
                <TouchableOpacity style={[sal_.input, { backgroundColor: colors.muted, borderColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]} onPress={() => setShowMonthPicker(true)}>
                  <Text style={{ color: colors.text }}>{salaryMonth}</Text>
                  <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
              <View style={{ marginBottom: 16 }}>
                <Text style={[sal_.label, { color: colors.text }]}>Year *</Text>
                <TextInput style={[sal_.input, { backgroundColor: colors.muted, color: colors.text, borderColor: colors.border }]} value={salaryYear} onChangeText={setSalaryYear} placeholder="e.g. 2026" placeholderTextColor={colors.mutedForeground} keyboardType="number-pad" />
              </View>
              <View style={{ marginBottom: 16 }}>
                <Text style={[sal_.label, { color: colors.text }]}>Payment Date *</Text>
                <TextInput
                  style={[sal_.input, { backgroundColor: colors.muted, color: colors.text, borderColor: colors.border }]}
                  value={salaryPaidDate}
                  onChangeText={value => setSalaryPaidDate(formatDateInput(value))}
                  placeholder="DD/MM/YYYY"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  maxLength={10}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 5 }}>Example: 12/09/2026</Text>
              </View>
              <View style={{ marginBottom: 16 }}>
                <Text style={[sal_.label, { color: colors.text }]}>Salary Amount (₹) *</Text>
                <TextInput style={[sal_.input, { backgroundColor: colors.muted, color: colors.text, borderColor: colors.border }]} value={salaryAmount} onChangeText={setSalaryAmount} placeholder="Enter amount" placeholderTextColor={colors.mutedForeground} keyboardType="number-pad" />
              </View>
            </ScrollView>
            <View style={[m.footer, { borderTopColor: colors.border }]}>
              <TouchableOpacity style={[m.footBtn, { borderColor: colors.border }]} onPress={() => setShowSalaryModal(false)}>
                <Text style={{ color: colors.text, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[m.footBtn, { flex: 2, backgroundColor: colors.success }]} onPress={handlePaySalary}>
                <Feather name="credit-card" size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '700' }}>Save Salary</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Confirm Delete Modal */}
      <Modal visible={!!confirmDelete} animationType="fade" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, { backgroundColor: colors.card, borderRadius: 20, margin: 24 }]}>
            <View style={[m.header, { borderBottomColor: colors.border }]}>
              <Text style={[m.title, { color: colors.text }]}>Delete Teacher</Text>
            </View>
            <View style={{ padding: 20 }}>
              <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>
                Are you sure you want to remove <Text style={{ fontWeight: '700' }}>{confirmDelete?.name}</Text>? This action cannot be undone.
              </Text>
            </View>
            <View style={[m.footer, { borderTopColor: colors.border }]}>
              <TouchableOpacity style={[m.footBtn, { borderColor: colors.border }]} onPress={() => setConfirmDelete(null)} activeOpacity={0.8}>
                <Text style={{ color: colors.text, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[m.footBtn, { flex: 2, backgroundColor: colors.destructive }]} onPress={confirmDoDelete} activeOpacity={0.8}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ════ Salary Success Modal ════ */}
      <SalarySuccessModal
        visible={!!salarySuccess}
        teacherName={salarySuccess?.name ?? ''}
        month={salarySuccess?.month ?? ''}
        year={salarySuccess?.year ?? ''}
        amount={salarySuccess?.amount ?? 0}
        paidDate={salarySuccess?.paidDate ?? ''}
        onDismiss={() => setSalarySuccess(null)}
        onPrint={() => {
          if (salarySuccess) {
            const target = salarySuccess;
            setSalarySuccess(null);
            setPrintSalaryTarget({ record: target.rec, teacher: target.teacher });
          }
        }}
      />
      <PremiumAlert
        visible={showTeacherSuccess}
        variant="success"
        title="Teacher added successfully"
        message="The new teacher account is ready in your school records."
        onDismiss={() => setShowTeacherSuccess(false)}
      />
      <PremiumAlert
        visible={!!logoutAlert}
        variant={logoutAlert?.variant ?? 'success'}
        title={logoutAlert?.title ?? ''}
        message={logoutAlert?.message ?? ''}
        onDismiss={() => setLogoutAlert(null)}
      />

      {/* Month Picker */}
      <Modal visible={showMonthPicker} animationType="slide" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, { backgroundColor: colors.card, maxHeight: 440 }]}>
            <View style={[m.header, { borderBottomColor: colors.border }]}>
              <Text style={[m.title, { color: colors.text }]}>Select Month</Text>
              <TouchableOpacity onPress={() => setShowMonthPicker(false)}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            <ScrollView>
              {MONTH_NAMES.map(mo => (
                <TouchableOpacity key={mo} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { setSalaryMonth(mo); setShowMonthPicker(false); }}>
                  <Text style={{ fontSize: 15, color: salaryMonth === mo ? colors.primary : colors.text }}>{mo}</Text>
                  {salaryMonth === mo && <Feather name="check" size={18} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ReceiptPrintModal
        visible={!!printSalaryTarget}
        salaryRecord={printSalaryTarget?.record ?? null}
        teacher={printSalaryTarget?.teacher}
        branding={documentBranding}
        onClose={() => setPrintSalaryTarget(null)}
      />
    </View>
  );
}

const card = StyleSheet.create({
  container: { borderRadius: 14, marginBottom: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8, elevation: 2 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarText: { fontSize: 20, fontWeight: '700' },
  avatarImage: { width: '100%', height: '100%' },
  name: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  salary: { fontSize: 13, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  perms: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingBottom: 12, borderTopWidth: 1, paddingTop: 12 },
  permBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 20 },
  permText: { fontSize: 11, fontWeight: '600' },
});
const detail = StyleSheet.create({
  infoCard: { borderRadius: 14, padding: 20, alignItems: 'center', marginBottom: 16 },
  bigAvatar: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 12, overflow: 'hidden' },
  bigAvatarText: { color: '#fff', fontSize: 28, fontWeight: '700' },
  bigAvatarImage: { width: '100%', height: '100%' },
  bigName: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  salaryCard: { borderWidth: 1.5, borderRadius: 14, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12 },
  salaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  permRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
  histRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, gap: 10 },
  histIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  accessAction: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  accessIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  accessTitle: { fontSize: 14, fontWeight: '700' },
  accessDescription: { fontSize: 11, lineHeight: 15, marginTop: 2 },
});
const inp = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
});
const sal_ = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  statusBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderRadius: 12, paddingVertical: 12 },
});
const m = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '95%' },
  detailSheet: { height: '92%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  sectionLabel: { fontSize: 15, fontWeight: '700', marginBottom: 12 },
  footer: { flexDirection: 'row', gap: 12, padding: 20, borderTopWidth: 1 },
  detailFooter: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, gap: 10, borderTopWidth: 1 },
  footerActions: { flexDirection: 'row', gap: 12 },
  footBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingVertical: 14 },
  logoutOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(5,16,42,0.62)' },
  logoutCard: { width: '100%', maxWidth: 400, alignItems: 'center', borderWidth: 1, borderRadius: 24, padding: 24, shadowColor: '#061536', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.24, shadowRadius: 24, elevation: 12 },
  logoutIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  logoutTitle: { fontSize: 19, fontWeight: '800', textAlign: 'center', marginTop: 16 },
  logoutMessage: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8 },
  logoutActions: { alignSelf: 'stretch', flexDirection: 'row', gap: 10, marginTop: 22 },
  logoutCancel: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  logoutConfirm: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14 },
  photoUpload: { width: 100, height: 100, borderRadius: 50, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photoUploadText: { fontSize: 12, fontWeight: '600', marginTop: 8 },
  photoImage: { width: '100%', height: '100%' },
});
const styles = (c: ReturnType<typeof useColors>) => StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1 },
  countText: { fontSize: 14 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  addBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
});