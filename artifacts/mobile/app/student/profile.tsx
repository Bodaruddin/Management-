import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useAuth, type SavedStudentAccount } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import {
  StudentAvatar,
  StudentAvatarPickerModal,
  type StudentAvatarId,
} from '@/components/StudentAvatar';
import { AddStudentAccountModal } from '@/components/StudentAccountSwitcherModal';
import { formatClassLabel, getStudentCacheAgeMs, readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentProfileScreen() {
  const colors = useColors();
  const {
    user,
    authenticatedFetch,
    changeStudentPassword,
    savedStudentAccounts,
    switchStudentAccount,
    removeStudentAccount,
    updateStudentAvatar,
    syncActiveStudentMeta,
    logoutAllStudentAccounts,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile] = useState<any>(null);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });

  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);

  const [passModal, setPassModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const activeIdRef = useRef<string | undefined>(user?.id);
  activeIdRef.current = user?.id;
  const loadedStudentIdRef = useRef<string | undefined>(undefined);
  const syncActiveStudentMetaRef = useRef(syncActiveStudentMeta);
  syncActiveStudentMetaRef.current = syncActiveStudentMeta;

  const initialLoadDoneRef = useRef(false);

  const load = useCallback(async (isRefresh = false, silent = false) => {
    const requestStudentId = user?.id;
    if (!requestStudentId) return;
    let cachedAtFound: string | null = null;

    if (isRefresh && !silent) {
      setRefreshing(true);
    } else if (!isRefresh) {
      const cached = await readStudentCache('/student/profile', requestStudentId);
      if (activeIdRef.current !== requestStudentId) return;
      const cachedProfile = cached?.data?.student ?? cached?.data?.profile ?? null;
      if (cachedProfile) {
        cachedAtFound = cached?.cachedAt || null;
        loadedStudentIdRef.current = requestStudentId;
        setProfile(cachedProfile);
        setLoading(false);
      } else if (loadedStudentIdRef.current !== requestStudentId) {
        setProfile(null);
        setLoading(true);
      }
    }

    const res = await studentApiFetch(authenticatedFetch, '/student/profile', undefined, {
      studentId: requestStudentId,
    });
    if (activeIdRef.current !== requestStudentId) return;

    if (res.ok) {
      const fetched = res.data?.student ?? res.data?.profile ?? null;
      if (fetched) {
        loadedStudentIdRef.current = requestStudentId;
        setProfile(fetched);
        if (!res.fromCache) {
          void syncActiveStudentMetaRef.current({
            name: fetched.name || undefined,
            studentClass: fetched.class ?? undefined,
            studentSection: fetched.section ?? undefined,
            rollNumber: fetched.rollNumber ?? undefined,
            photo: fetched.photo ?? null,
            avatarId: fetched.avatarId ?? null,
          });
        }
      }
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt ?? cachedAtFound });
    } else {
      setOfflineMeta({ offline: true, cachedAt: cachedAtFound });
    }
    setLoading(false);
    setRefreshing(false);
    initialLoadDoneRef.current = true;
  }, [authenticatedFetch, user?.id]);

  useEffect(() => {
    initialLoadDoneRef.current = false;
    if (loadedStudentIdRef.current && loadedStudentIdRef.current !== user?.id) {
      loadedStudentIdRef.current = undefined;
      setProfile(null);
    }
    void load(false);
  }, [user?.id, load]);

  useFocusEffect(
    useCallback(() => {
      if (initialLoadDoneRef.current && getStudentCacheAgeMs('/student/profile', user?.id) > 2_000) {
        void load(true, true);
      }
    }, [load, user?.id]),
  );

  const handleSelectAvatar = async (avatarId: StudentAvatarId | null) => {
    setSavingAvatar(true);
    const res = await updateStudentAvatar(avatarId);
    setSavingAvatar(false);
    if (!res.success) {
      Alert.alert('Unable to Update Avatar', res.error || 'Please try again.');
      return;
    }
    setProfile((prev: any) => (prev ? { ...prev, avatarId } : prev));
    setAvatarModalOpen(false);
    if (!res.synced) {
      Alert.alert('Saved Offline', 'Your avatar was updated on this device and will stay visible offline.');
    }
  };

  const handleSwitchAccount = async (account: SavedStudentAccount) => {
    if (account.user.id === user?.id) return;
    setSwitchingAccountId(account.user.id);
    const res = await switchStudentAccount(account.user.id);
    setSwitchingAccountId(null);
    if (!res.success) {
      Alert.alert('Switch Failed', res.error || 'Could not switch to that student account.');
      return;
    }
    router.replace('/student' as any);
  };

  const handleRemoveAccount = (account: SavedStudentAccount) => {
    const isCurrent = account.user.id === user?.id;
    Alert.alert(
      'Remove Account',
      isCurrent && savedStudentAccounts.length <= 1
        ? `Sign out and remove ${account.user.name} from this device?`
        : `Remove ${account.user.name} (${account.user.studentLoginId || account.user.username}) from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const res = await removeStudentAccount(account.user.id);
            if (res.loggedOutAll) {
              router.replace('/login');
            } else if (res.switchedTo) {
              router.replace('/student' as any);
            }
          },
        },
      ],
    );
  };

  const handlePasswordSubmit = async () => {
    if (!currentPassword || !newPassword) {
      Alert.alert('Error', 'Please enter current and new passwords.');
      return;
    }
    if (newPassword.length < 4) {
      Alert.alert('Error', 'New password must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New password and confirmation do not match.');
      return;
    }
    setSavingPass(true);
    const res = await changeStudentPassword(currentPassword, newPassword);
    setSavingPass(false);
    if (res.success) {
      Alert.alert('Password Updated', 'Your student login password has been updated.');
      setPassModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } else {
      Alert.alert('Failed', res.error || 'Could not update password.');
    }
  };

  const handleLogout = () => {
    if (savedStudentAccounts.length > 1 && user?.id) {
      Alert.alert(
        'Log Out',
        `You have ${savedStudentAccounts.length} student accounts saved on this device.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Log Out This Account',
            onPress: async () => {
              const res = await removeStudentAccount(user.id);
              if (res.loggedOutAll) {
                router.replace('/login');
              } else {
                router.replace('/student' as any);
              }
            },
          },
          {
            text: 'Log Out All Accounts',
            style: 'destructive',
            onPress: async () => {
              await logoutAllStudentAccounts();
              router.replace('/login');
            },
          },
        ],
      );
      return;
    }

    Alert.alert('Log Out', 'Are you sure you want to log out of Student Panel?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await logoutAllStudentAccounts();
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
    avatarId: user?.avatarId ?? null,
  };

  const activeAvatarId = user?.avatarId !== undefined ? user.avatarId : (p.avatarId ?? null);
  const classLabel = formatClassLabel(p.class, p.section);

  const accountsList: SavedStudentAccount[] = savedStudentAccounts.length > 0
    ? savedStudentAccounts
    : user && user.role === 'student'
      ? [{ user, sessionToken: '', addedAt: '', lastUsedAt: '' }]
      : [];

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
      <StudentScreenHeader title="My Profile" subtitle="Avatar, linked accounts & student info" showBack={false} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={Boolean(profile || user)} />

        {loading && !profile ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Profile Hero + Avatar Selector */}
            <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <TouchableOpacity
                style={styles.avatarTouchable}
                onPress={() => setAvatarModalOpen(true)}
                activeOpacity={0.85}
                accessibilityLabel="Change student avatar"
              >
                <View style={styles.avatarRing}>
                  <StudentAvatar
                    avatarId={activeAvatarId}
                    photo={p.photo}
                    name={p.name}
                    size={88}
                  />
                </View>
                <View style={styles.avatarEditBadge}>
                  <Feather name="edit-2" size={13} color="#FFFFFF" />
                </View>
              </TouchableOpacity>

              <Text style={[styles.name, { color: colors.text }]}>{p.name}</Text>
              <Text style={[styles.sub, { color: colors.mutedForeground }]}>
                {classLabel} • Roll No. {p.rollNumber || '—'} • ID: {p.studentLoginId}
              </Text>

              <TouchableOpacity
                style={styles.avatarPillBtn}
                onPress={() => setAvatarModalOpen(true)}
                activeOpacity={0.82}
              >
                <Feather name="smile" size={14} color="#4F46E5" />
                <Text style={styles.avatarPillText}>Choose Avatar</Text>
              </TouchableOpacity>
            </View>

            {/* Linked Student Accounts & Switcher */}
            <View style={[styles.accountsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.accountsHeader}>
                <View style={styles.accountsTitleRow}>
                  <View style={styles.accountsIconBox}>
                    <Feather name="users" size={16} color="#4F46E5" />
                  </View>
                  <View>
                    <Text style={[styles.accountsTitle, { color: colors.text }]}>Student Accounts</Text>
                    <Text style={[styles.accountsSub, { color: colors.mutedForeground }]}>
                      Add siblings or switch between accounts
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.addChipBtn}
                  onPress={() => setAddAccountOpen(true)}
                  activeOpacity={0.85}
                >
                  <Feather name="user-plus" size={13} color="#FFFFFF" />
                  <Text style={styles.addChipText}>Add</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.accountsList}>
                {accountsList.map((acc) => {
                  const isActive = acc.user.id === user?.id;
                  const isBusy = switchingAccountId === acc.user.id;
                  const accClass = formatClassLabel(acc.user.studentClass, acc.user.studentSection);
                  return (
                    <TouchableOpacity
                      key={acc.user.id}
                      style={[
                        styles.accountItem,
                        {
                          borderColor: isActive ? '#4F46E5' : colors.border,
                          backgroundColor: isActive ? '#EEF2FF' : colors.background,
                        },
                      ]}
                      onPress={() => void handleSwitchAccount(acc)}
                      disabled={isActive || isBusy}
                      activeOpacity={0.82}
                    >
                      <StudentAvatar
                        avatarId={acc.user.avatarId}
                        photo={acc.user.photo}
                        name={acc.user.name}
                        size={42}
                      />
                      <View style={{ flex: 1 }}>
                        <View style={styles.accountNameRow}>
                          <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
                            {acc.user.name}
                          </Text>
                          {isActive && (
                            <View style={styles.activeBadge}>
                              <Text style={styles.activeBadgeText}>Active</Text>
                            </View>
                          )}
                        </View>
                        <Text style={[styles.accountMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {accClass}{acc.user.rollNumber ? ` • Roll ${acc.user.rollNumber}` : ''} • {acc.user.studentLoginId || acc.user.username}
                        </Text>
                      </View>

                      {isBusy ? (
                        <ActivityIndicator size="small" color="#4F46E5" />
                      ) : isActive ? (
                        <Feather name="check-circle" size={18} color="#4F46E5" />
                      ) : (
                        <View style={styles.accountActions}>
                          <View style={styles.switchPill}>
                            <Text style={styles.switchPillText}>Switch</Text>
                          </View>
                          <TouchableOpacity
                            style={styles.removeMiniBtn}
                            onPress={() => handleRemoveAccount(acc)}
                            hitSlop={8}
                            accessibilityLabel={`Remove ${acc.user.name}`}
                          >
                            <Feather name="trash-2" size={14} color="#DC2626" />
                          </TouchableOpacity>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.addFullBtn, { borderColor: '#C7D2FE', backgroundColor: '#F5F7FF' }]}
                onPress={() => setAddAccountOpen(true)}
                activeOpacity={0.82}
              >
                <Feather name="plus-circle" size={16} color="#4F46E5" />
                <Text style={styles.addFullBtnText}>Add Another Student Account</Text>
              </TouchableOpacity>
            </View>

            {/* Student Details Card */}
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
              <Text style={styles.logoutBtnText}>
                {savedStudentAccounts.length > 1 ? 'Log Out Options' : 'Log Out'}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      <StudentAvatarPickerModal
        visible={avatarModalOpen}
        currentAvatarId={activeAvatarId}
        photo={p.photo}
        studentName={p.name}
        saving={savingAvatar}
        onClose={() => setAvatarModalOpen(false)}
        onSelect={handleSelectAvatar}
      />

      <AddStudentAccountModal
        visible={addAccountOpen}
        onClose={() => setAddAccountOpen(false)}
        onAdded={() => {
          router.replace('/student' as any);
        }}
      />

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
  avatarTouchable: { position: 'relative', marginBottom: 10 },
  avatarRing: {
    width: 94,
    height: 94,
    borderRadius: 47,
    borderWidth: 3,
    borderColor: '#4F46E5',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  avatarEditBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#4F46E5',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 20, fontWeight: '900' },
  sub: { fontSize: 13, marginTop: 4, fontWeight: '600', textAlign: 'center' },
  avatarPillBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  avatarPillText: { color: '#4338CA', fontSize: 12.5, fontWeight: '800' },

  accountsCard: { borderRadius: 20, borderWidth: 1, padding: 14, gap: 12 },
  accountsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  accountsTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  accountsIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountsTitle: { fontSize: 15, fontWeight: '900' },
  accountsSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  addChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#4F46E5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  accountsList: { gap: 8 },
  accountItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1.5,
    borderRadius: 15,
    padding: 10,
  },
  accountNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  accountName: { fontSize: 14, fontWeight: '800', flexShrink: 1 },
  activeBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  activeBadgeText: { color: '#15803D', fontSize: 10.5, fontWeight: '800' },
  accountMeta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  accountActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchPill: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  switchPillText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  removeMiniBtn: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 13,
    paddingVertical: 11,
  },
  addFullBtnText: { color: '#4338CA', fontSize: 13.5, fontWeight: '800' },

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
