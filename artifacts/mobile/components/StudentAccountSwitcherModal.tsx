import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth, type SavedStudentAccount } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { formatClassLabel } from '@/utils/studentApi';
import { StudentAvatar } from '@/components/StudentAvatar';

interface AddStudentAccountModalProps {
  visible: boolean;
  onClose: () => void;
  onAdded?: (studentName: string) => void;
}

export function AddStudentAccountModal({
  visible,
  onClose,
  onAdded,
}: AddStudentAccountModalProps) {
  const colors = useColors();
  const { addStudentAccount } = useAuth();
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setStudentId('');
      setPassword('');
      setShowPassword(false);
      setError(null);
      setSubmitting(false);
    }
  }, [visible]);

  const handleSubmit = async () => {
    const trimmedId = studentId.trim();
    if (!trimmedId || !password) {
      setError('Please enter both Student ID and password.');
      return;
    }
    setError(null);
    setSubmitting(true);
    const res = await addStudentAccount(trimmedId, password);
    setSubmitting(false);
    if (!res.success) {
      setError(res.error || 'Invalid Student ID or password.');
      return;
    }
    const addedName = res.user?.name || 'Student';
    setStudentId('');
    setPassword('');
    onClose();
    onAdded?.(addedName);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Feather name="user-plus" size={20} color="#4F46E5" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>Add Student Account</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Sign in with another student’s ID to switch anytime
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.muted }]}
              accessibilityLabel="Close add account modal"
            >
              <Feather name="x" size={17} color={colors.text} />
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={15} color="#DC2626" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Student ID / Admission No.</Text>
            <View style={[styles.inputWrap, { borderColor: colors.border, backgroundColor: colors.muted }]}>
              <Feather name="hash" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                value={studentId}
                onChangeText={(val) => {
                  setStudentId(val);
                  if (error) setError(null);
                }}
                placeholder="e.g. ADM20260002"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!submitting}
              />
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Password</Text>
            <View style={[styles.inputWrap, { borderColor: colors.border, backgroundColor: colors.muted }]}>
              <Feather name="lock" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                value={password}
                onChangeText={(val) => {
                  setPassword(val);
                  if (error) setError(null);
                }}
                placeholder="Enter student password"
                placeholderTextColor={colors.mutedForeground}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!submitting}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={8}
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              >
                <Feather name={showPassword ? 'eye-off' : 'eye'} size={17} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.cancelBtn, { backgroundColor: colors.muted }]}
              onPress={onClose}
              disabled={submitting}
            >
              <Text style={[styles.cancelText, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, submitting && { opacity: 0.7 }]}
              onPress={() => void handleSubmit()}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Feather name="log-in" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryText}>Add & Switch</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface StudentAccountSwitcherModalProps {
  visible: boolean;
  onClose: () => void;
  onSwitched?: (studentName: string) => void;
  onLoggedOutAll?: () => void;
}

export function StudentAccountSwitcherModal({
  visible,
  onClose,
  onSwitched,
  onLoggedOutAll,
}: StudentAccountSwitcherModalProps) {
  const colors = useColors();
  const { user, savedStudentAccounts, switchStudentAccount, removeStudentAccount } = useAuth();
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const accounts: SavedStudentAccount[] = savedStudentAccounts.length > 0
    ? savedStudentAccounts
    : user && user.role === 'student'
      ? [{ user, sessionToken: '', addedAt: '', lastUsedAt: '' }]
      : [];

  const handleSwitch = async (acc: SavedStudentAccount) => {
    if (acc.user.id === user?.id) {
      onClose();
      return;
    }
    setSwitchingId(acc.user.id);
    const res = await switchStudentAccount(acc.user.id);
    setSwitchingId(null);
    if (!res.success) {
      Alert.alert('Switch Failed', res.error || 'Could not switch student account.');
      return;
    }
    onClose();
    onSwitched?.(acc.user.name);
  };

  const handleRemove = (acc: SavedStudentAccount) => {
    const isCurrent = acc.user.id === user?.id;
    Alert.alert(
      'Remove Account',
      isCurrent && accounts.length === 1
        ? `Sign out and remove ${acc.user.name} from this device?`
        : `Remove ${acc.user.name} (${acc.user.studentLoginId || acc.user.username}) from saved accounts?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const res = await removeStudentAccount(acc.user.id);
            if (res.loggedOutAll) {
              onClose();
              onLoggedOutAll?.();
            } else if (res.switchedTo) {
              onClose();
              onSwitched?.(res.switchedTo.name);
            }
          },
        },
      ],
    );
  };

  return (
    <>
      <Modal visible={visible && !addOpen} transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.header}>
              <View style={styles.headerIcon}>
                <Feather name="users" size={20} color="#4F46E5" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>Switch Student Account</Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'} saved on this device
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: colors.muted }]}
                accessibilityLabel="Close account switcher"
              >
                <Feather name="x" size={17} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
              {accounts.map((acc) => {
                const isActive = acc.user.id === user?.id;
                const isBusy = switchingId === acc.user.id;
                const classText = formatClassLabel(acc.user.studentClass, acc.user.studentSection);
                return (
                  <TouchableOpacity
                    key={acc.user.id}
                    style={[
                      styles.accountRow,
                      {
                        borderColor: isActive ? '#4F46E5' : colors.border,
                        backgroundColor: isActive ? '#EEF2FF' : colors.background,
                      },
                    ]}
                    onPress={() => void handleSwitch(acc)}
                    disabled={isBusy}
                    activeOpacity={0.82}
                  >
                    <StudentAvatar
                      avatarId={acc.user.avatarId}
                      photo={acc.user.photo}
                      name={acc.user.name}
                      size={46}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={styles.nameRow}>
                        <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
                          {acc.user.name}
                        </Text>
                        {isActive && (
                          <View style={styles.activePill}>
                            <Text style={styles.activePillText}>Active</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.accountSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                        {classText}{acc.user.rollNumber ? ` • Roll ${acc.user.rollNumber}` : ''}
                      </Text>
                      <Text style={[styles.accountId, { color: colors.mutedForeground }]} numberOfLines={1}>
                        ID: {acc.user.studentLoginId || acc.user.username}
                      </Text>
                    </View>

                    {isBusy ? (
                      <ActivityIndicator size="small" color="#4F46E5" />
                    ) : !isActive ? (
                      <View style={styles.rowActions}>
                        <View style={styles.switchChip}>
                          <Text style={styles.switchChipText}>Switch</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.removeBtn}
                          onPress={() => handleRemove(acc)}
                          hitSlop={8}
                          accessibilityLabel={`Remove ${acc.user.name}`}
                        >
                          <Feather name="trash-2" size={15} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <Feather name="check-circle" size={20} color="#4F46E5" />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              style={styles.addBtn}
              onPress={() => setAddOpen(true)}
              activeOpacity={0.85}
            >
              <Feather name="user-plus" size={16} color="#FFFFFF" />
              <Text style={styles.addBtnText}>Add Another Student Account</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <AddStudentAccountModal
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(studentName) => {
          onClose();
          onSwitched?.(studentName);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    width: '100%',
    maxWidth: 450,
    maxHeight: '84%',
    alignSelf: 'center',
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '900' },
  subtitle: { fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: { flex: 1, color: '#B91C1C', fontSize: 12.5, fontWeight: '700' },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '800' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    paddingVertical: 9,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 14,
    justifyContent: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: '800' },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4F46E5',
    borderRadius: 14,
    paddingVertical: 13,
  },
  primaryText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  listScroll: { maxHeight: 310 },
  listContent: { gap: 10, paddingVertical: 2 },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 11,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  accountName: { fontSize: 14.5, fontWeight: '900', flexShrink: 1 },
  activePill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  activePillText: { color: '#15803D', fontSize: 10.5, fontWeight: '800' },
  accountSub: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  accountId: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchChip: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  switchChipText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  removeBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4F46E5',
    borderRadius: 14,
    paddingVertical: 13.5,
    marginTop: 2,
  },
  addBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
});
