import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import StudentAccessGate from '@/components/StudentAccessGate';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentAttendanceScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [data, setData] = useState<any>(null);
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    const sid = user?.id;
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/attendance', sid);
      if (cached?.data) { setData(cached.data); setLoading(false); }
      else setLoading(true);
    }
    setBlockedMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/attendance', undefined, { studentId: sid });
    if (res.ok && res.data) {
      setData(res.data);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.isAccessDisabled) {
      setBlockedMsg(res.message || null);
      setOfflineMeta({ offline: false });
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const summary = data?.summary ?? { present: 0, absent: 0, holiday: 0, leave: 0, totalClasses: 0, percentage: 0 };
  const records: any[] = Array.isArray(data?.records) ? data.records : [];

  const statusMeta = (status: string) => {
    switch (status) {
      case 'present': return { label: 'Present', bg: '#DCFCE7', fg: '#166534', icon: 'check-circle' as const };
      case 'absent': return { label: 'Absent', bg: '#FEE2E2', fg: '#991B1B', icon: 'x-circle' as const };
      case 'holiday': return { label: 'Holiday', bg: '#FEF3C7', fg: '#92400E', icon: 'sun' as const };
      default: return { label: status || 'Leave', bg: '#E0E7FF', fg: '#3730A3', icon: 'info' as const };
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="My Attendance" subtitle="Attendance summary & daily records" showBack={false} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={Boolean(data)} />
        {loading ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Attendance Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : (
          <>
            <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={styles.pctBig}>{summary.percentage}%</Text>
              <Text style={[styles.pctSub, { color: colors.mutedForeground }]}>
                Overall Attendance ({summary.present} Present of {summary.totalClasses} Working Days)
              </Text>
              <View style={styles.statGrid}>
                <View style={[styles.statBox, { backgroundColor: '#DCFCE7' }]}>
                  <Text style={[styles.statNum, { color: '#166534' }]}>{summary.present}</Text>
                  <Text style={[styles.statLbl, { color: '#166534' }]}>Present</Text>
                </View>
                <View style={[styles.statBox, { backgroundColor: '#FEE2E2' }]}>
                  <Text style={[styles.statNum, { color: '#991B1B' }]}>{summary.absent}</Text>
                  <Text style={[styles.statLbl, { color: '#991B1B' }]}>Absent</Text>
                </View>
                <View style={[styles.statBox, { backgroundColor: '#FEF3C7' }]}>
                  <Text style={[styles.statNum, { color: '#92400E' }]}>{summary.holiday}</Text>
                  <Text style={[styles.statLbl, { color: '#92400E' }]}>Holidays</Text>
                </View>
              </View>
            </View>

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Attendance History ({records.length})</Text>
            {records.length === 0 ? (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={{ color: colors.mutedForeground }}>No attendance entries recorded yet.</Text>
              </View>
            ) : (
              records.map((rec) => {
                const m = statusMeta(rec.status);
                return (
                  <View key={rec.id} style={[styles.rowCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={[styles.iconPill, { backgroundColor: m.bg }]}>
                      <Feather name={m.icon} size={16} color={m.fg} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.dateText, { color: colors.text }]}>{rec.date}</Text>
                      {rec.takenBy ? <Text style={[styles.subText, { color: colors.mutedForeground }]}>Marked by {rec.takenBy}</Text> : null}
                    </View>
                    <View style={[styles.badge, { backgroundColor: m.bg }]}>
                      <Text style={[styles.badgeText, { color: m.fg }]}>{m.label}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>
      <StudentBottomNav active="attendance" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  heroCard: { borderRadius: 20, borderWidth: 1, padding: 18, alignItems: 'center' },
  pctBig: { fontSize: 38, fontWeight: '900', color: '#10B981' },
  pctSub: { fontSize: 13, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  statGrid: { flexDirection: 'row', gap: 10, marginTop: 16, width: '100%' },
  statBox: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  statNum: { fontSize: 20, fontWeight: '900' },
  statLbl: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: 4 },
  card: { borderRadius: 16, borderWidth: 1, padding: 16 },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 13 },
  iconPill: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 14.5, fontWeight: '700' },
  subText: { fontSize: 12, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '800' },
});
