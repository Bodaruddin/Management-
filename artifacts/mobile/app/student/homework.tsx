import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentHomeworkScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [homework, setHomework] = useState<any[]>([]);
  const [activeHw, setActiveHw] = useState<any | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    const sid = user?.id;
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/homework', sid);
      if (cached?.data && Array.isArray(cached.data.homework)) { setHomework(cached.data.homework); setLoading(false); }
      else setLoading(true);
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/homework', undefined, { studentId: sid });
    if (res.ok && res.data) {
      setHomework(Array.isArray(res.data.homework) ? res.data.homework : []);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const openSubmit = (hw: any) => {
    setActiveHw(hw);
    setAnswerText(hw.mySubmission?.answerText || '');
    setAttachmentUrl(hw.mySubmission?.attachmentUrl || '');
  };

  const handleSubmit = async () => {
    if (!activeHw) return;
    if (!answerText.trim() && !attachmentUrl.trim()) {
      Alert.alert('Validation', 'Please type your answer or provide a submission link.');
      return;
    }
    setSubmitting(true);
    const res = await studentApiFetch(
      authenticatedFetch,
      `/student/homework/${encodeURIComponent(activeHw.id)}/submit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answerText: answerText.trim(), attachmentUrl: attachmentUrl.trim() }),
      },
    );
    setSubmitting(false);
    if (res.ok) {
      setActiveHw(null);
      await load(true);
      Alert.alert('Submitted', 'Your homework submission has been saved.');
    } else {
      Alert.alert('Unavailable', res.message || 'Could not submit homework.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Homework & Assignments" subtitle="Tasks, deadlines & online submission" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={homework.length > 0} />
        {loading ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : homework.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="edit-3" size={36} color="#4F46E5" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Homework Assigned</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Assignments posted for your class will appear here with due dates.
            </Text>
          </View>
        ) : (
          homework.map((hw) => {
            const submitted = Boolean(hw.mySubmission);
            const taskType = hw.taskType === 'task' ? 'Task' : hw.taskType === 'assignment' ? 'Assignment' : 'Homework';
            const typeColors =
              hw.taskType === 'task'
                ? { bg: '#FEF3C7', fg: '#B45309' }
                : hw.taskType === 'assignment'
                ? { bg: '#EDE9FE', fg: '#6D28D9' }
                : { bg: '#E0F2FE', fg: '#0369A1' };
            const safeAttachment =
              typeof hw.attachmentUrl === 'string' && /^https?:\/\//i.test(hw.attachmentUrl.trim())
                ? hw.attachmentUrl.trim()
                : '';
            return (
              <View key={hw.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.typeRow}>
                      <View style={[styles.typeBadge, { backgroundColor: typeColors.bg }]}>
                        <Text style={[styles.typeBadgeText, { color: typeColors.fg }]}>{taskType}</Text>
                      </View>
                      {hw.createdBy ? (
                        <Text style={[styles.byText, { color: colors.mutedForeground }]} numberOfLines={1}>
                          By {hw.createdBy}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.title, { color: colors.text }]}>{hw.title}</Text>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {hw.subject} • Due: {hw.dueDate || '—'}
                    </Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: submitted ? '#DCFCE7' : '#FEF3C7' }]}>
                    <Text style={[styles.badgeText, { color: submitted ? '#166534' : '#92400E' }]}>
                      {submitted ? 'Submitted' : 'Pending'}
                    </Text>
                  </View>
                </View>

                {hw.instructions ? <Text style={[styles.desc, { color: colors.mutedForeground }]}>{hw.instructions}</Text> : null}

                {safeAttachment ? (
                  <TouchableOpacity
                    style={styles.linkBtn}
                    onPress={async () => {
                      const canOpen = await Linking.canOpenURL(safeAttachment);
                      if (canOpen) await Linking.openURL(safeAttachment);
                      else Alert.alert('Cannot Open Link', safeAttachment);
                    }}
                  >
                    <Feather name="external-link" size={14} color="#4338CA" />
                    <Text style={styles.linkBtnText}>Open Reference Attachment</Text>
                  </TouchableOpacity>
                ) : null}

                {submitted && (
                  <View style={styles.subBox}>
                    <Text style={styles.subLbl}>Your Submission ({new Date(hw.mySubmission.submittedAt).toLocaleDateString()}):</Text>
                    <Text style={styles.subBody} numberOfLines={3}>{hw.mySubmission.answerText || hw.mySubmission.attachmentUrl}</Text>
                  </View>
                )}

                {hw.canSubmit && (
                  <TouchableOpacity style={styles.submitBtn} onPress={() => openSubmit(hw)}>
                    <Feather name={submitted ? 'edit-2' : 'upload'} size={15} color="#FFFFFF" />
                    <Text style={styles.submitBtnText}>{submitted ? 'Update Submission' : 'Submit Homework'}</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={Boolean(activeHw)} transparent animationType="fade" onRequestClose={() => setActiveHw(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Submit Homework</Text>
            {activeHw && <Text style={[styles.meta, { color: colors.mutedForeground, marginBottom: 8 }]}>{activeHw.title} ({activeHw.subject})</Text>}
            <TextInput
              style={[styles.input, { minHeight: 100, textAlignVertical: 'top', color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={answerText}
              onChangeText={setAnswerText}
              placeholder="Write your homework answer or notes…"
              placeholderTextColor={colors.mutedForeground}
              multiline
            />
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={attachmentUrl}
              onChangeText={setAttachmentUrl}
              placeholder="Optional document/image link (https://...)"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setActiveHw(null)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.submitBtn, { flex: 1 }]} onPress={handleSubmit} disabled={submitting}>
                {submitting ? <ActivityIndicator color="#FFF" /> : <Text style={styles.submitBtnText}>Submit</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  card: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontSize: 15.5, fontWeight: '800' },
  meta: { fontSize: 12.5, marginTop: 2 },
  desc: { fontSize: 13, lineHeight: 19 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeText: { fontSize: 11.5, fontWeight: '800' },
  subBox: { backgroundColor: '#EEF2FF', borderRadius: 12, padding: 10 },
  subLbl: { fontSize: 11.5, fontWeight: '800', color: '#3730A3' },
  subBody: { fontSize: 12.5, color: '#1E1B4B', marginTop: 3 },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#4F46E5', borderRadius: 12, paddingVertical: 12 },
  submitBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 20, padding: 20, gap: 10, maxWidth: 460, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cancelBtn: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, backgroundColor: '#E2E8F0', justifyContent: 'center' },
  cancelText: { fontWeight: '700', color: '#334155' },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  typeBadgeText: { fontSize: 10.5, fontWeight: '800' },
  byText: { fontSize: 11.5, fontWeight: '600', flexShrink: 1 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#EEF2FF', borderRadius: 10, paddingVertical: 9, borderWidth: 1, borderColor: '#C7D2FE' },
  linkBtnText: { color: '#4338CA', fontSize: 12.5, fontWeight: '800' },
});
