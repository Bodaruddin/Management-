import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentExamScheduleScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [exams, setExams] = useState<any[]>([]);

  const load = useCallback(async (isRefresh = false) => {
    const sid = user?.id;
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/exam-schedule', sid);
      if (cached?.data && Array.isArray(cached.data.exams)) { setExams(cached.data.exams); setLoading(false); }
      else setLoading(true);
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/exam-schedule', undefined, { studentId: sid });
    if (res.ok && res.data) {
      setExams(Array.isArray(res.data.exams) ? res.data.exams : []);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => { void load(); }, [load]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Exam Schedule" subtitle="Examination dates & subject timetable" colors={['#0369A1', '#0284C7', '#06B6D4']} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={exams.length > 0} />
        {loading ? (
          <ActivityIndicator size="large" color="#0284C7" style={{ marginTop: 40 }} />
        ) : exams.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="calendar" size={36} color="#0284C7" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Examinations Scheduled</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Upcoming exam timetables for your class will appear here.
            </Text>
          </View>
        ) : (
          exams.map((exam) => {
            const rows = Array.isArray(exam.schedule) && exam.schedule.length > 0
              ? exam.schedule
              : (exam.subjects || []).map((s: any) => ({
                  subject: typeof s === 'string' ? s : s.name,
                  date: exam.date || 'TBA',
                  time: '09:00 AM',
                }));
            return (
              <View key={exam.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.cardTop}>
                  <View style={styles.iconBox}>
                    <Feather name="calendar" size={18} color="#0284C7" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.examTitle, { color: colors.text }]}>{exam.name}</Text>
                    <Text style={[styles.examDate, { color: colors.mutedForeground }]}>Start Date: {exam.date || 'TBA'}</Text>
                  </View>
                </View>

                {rows.map((r: any, idx: number) => (
                  <View key={`${exam.id}_${idx}`} style={[styles.schedRow, { borderTopColor: colors.border }]}>
                    <Text style={[styles.subName, { color: colors.text }]}>{r.subject || r.name}</Text>
                    <View style={styles.metaCol}>
                      <Text style={styles.metaChip}>{r.date || 'TBA'}</Text>
                      {r.time ? <Text style={[styles.timeText, { color: colors.mutedForeground }]}>{r.time}</Text> : null}
                    </View>
                  </View>
                ))}
              </View>
            );
          })
        )}
      </ScrollView>
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6 },
  card: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  iconBox: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#E0F2FE', alignItems: 'center', justifyContent: 'center' },
  examTitle: { fontSize: 16, fontWeight: '900' },
  examDate: { fontSize: 12.5, marginTop: 2 },
  schedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 9, borderTopWidth: StyleSheet.hairlineWidth },
  subName: { fontSize: 14, fontWeight: '700', flex: 1 },
  metaCol: { alignItems: 'flex-end' },
  metaChip: { fontSize: 12.5, fontWeight: '800', color: '#0369A1' },
  timeText: { fontSize: 11.5, marginTop: 1 },
});
