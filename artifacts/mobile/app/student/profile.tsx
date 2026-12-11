import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { formatClassLabel, readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentProfileScreen() {
  const colors = useColors();
  const { user, authenticatedFetch, changeStudentPassword, logout } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile] = useState<any>(null);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [passModal, setPassModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/profile', user?.id);
      const cachedProfile = cached?.data?.student ?? cached?.data?.profile;
      if (cachedProfile) {
        setProfile(cachedProfile);
        setLoading(false);
      } else {
        setLoading(true);
      }
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/profile', undefined, { studentId: user?.id });
    const fetched = res.data?.student ?? res.data?.profile ?? null;
    if (res.ok && fetched) {
      setProfile(fetched);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (!res.ok) {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const handlePasswordSubmit = async () => {
    if (!currentPassword || newPassword.length < 4) {
      Alert.alert('Validation', 'Enter your current password and a new password (min 4 characters).');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setSavingPass(true);
    const res = await changeStudentPassword(currentPassword, newPassword);
    setSavingPass(false);
    if (res.success) {
      setPassModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Success', 'Your password has been updated.');
    } else {
      Alert.alert('Failed', res.error || 'Could not change password.');
    }
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to log out of the Student Panel?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/login');
        },
      },
    ]);
  };

  const p = profile ?? {
    name: user?.name ?? 'Student',
    studentLoginId: user?.studentLoginId ?? user?.username ?? '',
    class: user?.studentClass ?? '',
    section: user?.studentSection ?? '',
    rollNumber: user?.rollNumber ?? '',
    photo: user?.photo ?? null,
  };

  const classLabel = formatClassLabel(p.class, p.section);

  const fields: Array<{ label: string; value: string; icon: keyof typeof Feather.glyphMap }> = [
    { label: 'Student Login ID', value: p.studentLoginId || '—', icon: 'key' },
    { label: 'Class & Section', value: classLabel, icon: 'book' },
    { label: 'Roll Number', value: p.rollNumber || '—', icon: 'hash' },
    { label: 'Admission Number', value: p.admissionNo || '—', icon: 'file-text' },
    { label: 'Father’s Name', value: p.fatherName || '—', icon: 'user' },
    { label: 'Mother’s Name', value: p.motherName || '—', icon: 'user' },
    { label: 'Date of Birth', value: p.dateOfBirth || '—', icon: 'calendar' },
    { label: 'Gender', value: p.gender || '—', icon: 'info' },
    { label: 'Phone', value: p.mobileNumber || p.phone || p.parentPhone || '—', icon: 'phone' },
    { label: 'Address', value: p.address || '—', icon: 'map-pin' },
    { label: 'Academic Session', value: p.academicSession || '2026-27', icon: 'award' },
  ];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="My Profile" subtitle="Student identity, security & account" showBack={false} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} />

        {loading && !profile ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : (
          <>
            <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.avatarWrap}>
                {p.photo ? (
                  <Image source={{ uri: p.photo }} style={styles.avatarImg} />
                ) : (
                  <LinearGradient colors={['#4F46E5', '#7C3AED']} style={styles.avatarFallback}>
                    <Feather name="user" size={34} color="#FFFFFF" />
                  </LinearGradient>
                )}
              </View>
              <Text style={[styles.name, { color: colors.text }]}>{p.name}</Text>
              <Text style={[styles.sub, { color: colors.mutedForeground }]}>
                {classLabel} • Roll No. {p.rollNumber || '—'} • ID: {p.studentLoginId}
              </Text>
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {fields.map((f, idx) => (
                <View key={f.label} style={[styles.infoRow, idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
                  <View style={styles.iconCircle}>
                    <Feather name={f.icon} size={15} color="#4F46E5" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.lbl, { color: colors.mutedForeground }]}>{f.label}</Text>
                    <Text style={[styles.val, { color: colors.text }]}>{f.value}</Text>
                  </View>
                </View>
              ))}
            </View>

            <TouchableOpacity style={styles.primaryBtn} onPress={() => setPassModal(true)} activeOpacity={0.85}>
              <Feather name="lock" size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Change Password</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.85}>
              <Feather name="log-out" size={16} color="#DC2626" />
              <Text style={styles.logoutBtnText}>Log Out</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      <Modal visible={passModal} transparent animationType="fade" onRequestClose={() => setPassModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Change Password</Text>
            <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]} value={currentPassword} onChangeText={setCurrentPassword} placeholder="Current Password" placeholderTextColor={colors.mutedForeground} secureTextEntry />
            <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]} value={newPassword} onChangeText={setNewPassword} placeholder="New Password (min 4 characters)" placeholderTextColor={colors.mutedForeground} secureTextEntry />
            <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Confirm New Password" placeholderTextColor={colors.mutedForeground} secureTextEntry />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setPassModal(false)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]} onPress={handlePasswordSubmit} disabled={savingPass}>
                {savingPass ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Update</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <StudentBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  heroCard: { borderRadius: 20, borderWidth: 1, padding: 20, alignItems: 'center' },
  avatarWrap: { width: 84, height: 84, borderRadius: 42, overflow: 'hidden', marginBottom: 10 },
  avatarImg: { width: '100%', height: '100%' },
  avatarFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '900' },
  sub: { fontSize: 13, marginTop: 4, fontWeight: '600', textAlign: 'center' },
  infoCard: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  iconCircle: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#EEF2FF', alignItems: 'center', justifyContent: 'center' },
  lbl: { fontSize: 11.5, fontWeight: '700' },
  val: { fontSize: 14, fontWeight: '700', marginTop: 1 },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#4F46E5', borderRadius: 14, paddingVertical: 14 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FEE2E2', borderRadius: 14, paddingVertical: 14 },
  logoutBtnText: { color: '#DC2626', fontSize: 15, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 20, padding: 20, gap: 10, maxWidth: 440, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  cancelBtn: { paddingHorizontal: 18, paddingVertical: 14, borderRadius: 12, backgroundColor: '#E2E8F0', justifyContent: 'center' },
  cancelText: { fontWeight: '700', color: '#334155' },
});
