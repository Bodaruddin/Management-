import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentHolidaysScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [holidays, setHolidays] = useState<any[]>([]);

  const load = useCallback(async (isRefresh = false) => {
    const sid = user?.id;
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/holidays', sid);
      if (cached?.data && Array.isArray(cached.data.holidays)) { setHolidays(cached.data.holidays); setLoading(false); }
      else setLoading(true);
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/holidays', undefined, { studentId: sid });
    if (res.ok && res.data) {
      setHolidays(Array.isArray(res.data.holidays) ? res.data.holidays : []);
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
      <StudentScreenHeader title="Holiday List" subtitle="Official school holidays & calendar" colors={['#B45309', '#D97706', '#F59E0B']} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={holidays.length > 0} />
        {loading ? (
          <ActivityIndicator size="large" color="#D97706" style={{ marginTop: 40 }} />
        ) : holidays.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="sun" size={36} color="#D97706" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Holidays Listed Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              School holidays published by administration will appear here.
            </Text>
          </View>
        ) : (
          holidays.map((h) => (
            <View key={h.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.iconBox}>
                <Feather name="sun" size={18} color="#B45309" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>{h.title}</Text>
                {h.description ? <Text style={[styles.desc, { color: colors.mutedForeground }]}>{h.description}</Text> : null}
              </View>
              <View style={styles.datePill}>
                <Text style={styles.dateText}>{h.date}</Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
      <StudentBottomNav active="more" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14 },
  iconBox: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, fontWeight: '800' },
  desc: { fontSize: 12, marginTop: 2 },
  datePill: { backgroundColor: '#FEF3C7', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  dateText: { fontSize: 12, fontWeight: '800', color: '#92400E' },
});
