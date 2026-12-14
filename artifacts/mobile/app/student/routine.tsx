import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { getStudentCacheAgeMs, peekStudentCache, readStudentCache, studentApiFetch } from '@/utils/studentApi';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export default function StudentRoutineScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const studentId = user?.id ? String(user.id) : undefined;
  const activeIdRef = useRef<string | undefined>(studentId);
  activeIdRef.current = studentId;
  const initialCached = peekStudentCache('/student/routine', studentId);
  const initialLoadDoneRef = useRef(false);

  const [loading, setLoading] = useState(!Array.isArray(initialCached?.data?.routine));
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [routine, setRoutine] = useState<any[]>(
    Array.isArray(initialCached?.data?.routine) ? initialCached.data.routine : [],
  );
  const [className, setClassName] = useState<string>(
    String(initialCached?.data?.className ?? user?.studentClass ?? ''),
  );
  const [day, setDay] = useState<string>(() => {
    const idx = new Date().getDay();
    return idx >= 1 && idx <= 6 ? DAYS[idx - 1] : 'Monday';
  });

  const load = useCallback(
    async (isRefresh = false, silent = false) => {
      const reqId = studentId;
      if (!reqId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (isRefresh && !silent) {
        setRefreshing(true);
      } else if (!isRefresh) {
        const mem = peekStudentCache('/student/routine', reqId);
        if (mem?.data && Array.isArray(mem.data.routine)) {
          setRoutine(mem.data.routine);
          if (mem.data.className) setClassName(String(mem.data.className));
          setLoading(false);
        } else {
          const cached = await readStudentCache('/student/routine', reqId);
          if (activeIdRef.current !== reqId) return;
          if (cached?.data && Array.isArray(cached.data.routine)) {
            setRoutine(cached.data.routine);
            if (cached.data.className) setClassName(String(cached.data.className));
            setLoading(false);
          } else {
            setRoutine([]);
            setLoading(true);
          }
        }
      }
      try {
        const res = await studentApiFetch(authenticatedFetch, '/student/routine', undefined, {
          studentId: reqId,
        });
        if (activeIdRef.current !== reqId) return;
        if (res.ok && res.data) {
          setRoutine(Array.isArray(res.data.routine) ? res.data.routine : []);
          if (res.data.className) setClassName(String(res.data.className));
          setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
        } else if (res.error === 'NETWORK_ERROR') {
          setOfflineMeta({ offline: true, cachedAt: null });
        }
      } finally {
        if (activeIdRef.current === reqId) {
          setLoading(false);
          setRefreshing(false);
          initialLoadDoneRef.current = true;
        }
      }
    },
    [authenticatedFetch, studentId],
  );

  useEffect(() => {
    initialLoadDoneRef.current = false;
    void load(false);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      if (initialLoadDoneRef.current && getStudentCacheAgeMs('/student/routine', studentId) > 2_000) {
        void load(true, true);
      }
    }, [load, studentId]),
  );

  const dayCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of DAYS) map[d] = 0;
    for (const r of routine) {
      const match = DAYS.find((d) => d.toLowerCase() === String(r.dayOfWeek).toLowerCase());
      if (match) map[match] += 1;
    }
    return map;
  }, [routine]);

  const dayEntries = useMemo(
    () =>
      routine
        .filter((r) => String(r.dayOfWeek).toLowerCase() === day.toLowerCase())
        .sort((a, b) => Number(a.period) - Number(b.period)),
    [routine, day],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader
        title="Class Routine"
        subtitle={className ? `${className} • Weekly timetable & period schedule` : 'Weekly timetable & period schedule'}
        colors={['#0C4A6E', '#0891B2', '#2563EB']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={routine.length > 0} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {DAYS.map((d) => {
            const count = dayCounts[d] ?? 0;
            const active = day === d;
            return (
              <TouchableOpacity
                key={d}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setDay(d)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {d.slice(0, 3)}{count > 0 ? ` (${count})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading ? (
          <ActivityIndicator size="large" color="#0891B2" style={{ marginTop: 40 }} />
        ) : dayEntries.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="clock" size={36} color="#0891B2" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Periods for {day}</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              When your class routine is published by your school or teacher, period timings and subjects will appear here.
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
                  {item.teacherName || 'Subject Teacher'}
                  {item.roomNo ? ` • Room ${item.roomNo}` : ''}
                </Text>
              </View>
              <View style={styles.timePill}>
                <Text style={styles.time}>
                  {item.startTime}{item.endTime ? ` – ${item.endTime}` : ''}
                </Text>
              </View>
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
  chip: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 999, backgroundColor: '#E2E8F0' },
  chipActive: { backgroundColor: '#0891B2' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14 },
  periodBadge: { width: 44, height: 44, borderRadius: 13, backgroundColor: '#ECFEFF', alignItems: 'center', justifyContent: 'center' },
  periodNum: { fontSize: 14.5, fontWeight: '900', color: '#0E7490' },
  subject: { fontSize: 15, fontWeight: '800' },
  teacher: { fontSize: 12.5, marginTop: 2 },
  timePill: { backgroundColor: '#EFF6FF', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 },
  time: { fontSize: 11.5, fontWeight: '800', color: '#1D4ED8' },
});
