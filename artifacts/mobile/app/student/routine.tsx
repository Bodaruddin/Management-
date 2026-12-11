import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function StudentRoutineScreen() {
  const colors = useColors();
  const { authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [routine, setRoutine] = useState<any[]>([]);
  const [day, setDay] = useState<string>(() => {
    const idx = new Date().getDay();
    return idx >= 1 && idx <= 6 ? DAYS[idx - 1] : 'Monday';
  });

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/routine');
      if (cached?.data && Array.isArray(cached.data.routine)) { setRoutine(cached.data.routine); setLoading(false); }
      else setLoading(true);
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/routine');
    if (res.ok && res.data) {
      setRoutine(Array.isArray(res.data.routine) ? res.data.routine : []);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch]);

  useEffect(() => { void load(); }, [load]);

  const dayEntries = useMemo(
    () => routine.filter((r) => String(r.dayOfWeek).toLowerCase() === day.toLowerCase()).sort((a, b) => a.period - b.period),
    [routine, day],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Class Routine" subtitle="Weekly timetable & period schedule" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {DAYS.map((d) => (
            <TouchableOpacity key={d} style={[styles.chip, day === d && styles.chipActive]} onPress={() => setDay(d)}>
              <Text style={[styles.chipText, day === d && styles.chipTextActive]}>{d.slice(0, 3)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : dayEntries.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="clock" size={36} color="#4F46E5" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Periods for {day}</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              When your class routine is published, period timings and teachers will show here.
            </Text>
          </View>
        ) : (
          dayEntries.map((item) => (
            <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.periodBadge}>
                <Text style={styles.periodNum}>P{item.period}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.subject, { color: colors.text }]}>{item.subject}</Text>
                <Text style={[styles.teacher, { color: colors.mutedForeground }]}>
                  {item.teacherName || 'Subject Teacher'}{item.roomNo ? ` • Room ${item.roomNo}` : ''}
                </Text>
              </View>
              <Text style={styles.time}>{item.startTime} – {item.endTime}</Text>
            </View>
          ))
        )}
      </ScrollView>
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  chipRow: { flexDirection: 'row', gap: 8, paddingBottom: 4 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: '#E2E8F0' },
  chipActive: { backgroundColor: '#4F46E5' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14 },
  periodBadge: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#EEF2FF', alignItems: 'center', justifyContent: 'center' },
  periodNum: { fontSize: 14, fontWeight: '900', color: '#4338CA' },
  subject: { fontSize: 15, fontWeight: '800' },
  teacher: { fontSize: 12.5, marginTop: 2 },
  time: { fontSize: 12, fontWeight: '800', color: '#4338CA' },
});
