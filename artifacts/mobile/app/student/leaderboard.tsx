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

export default function StudentLeaderboardScreen() {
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
      const cached = await readStudentCache('/student/leaderboard', sid);
      if (cached?.data) { setData(cached.data); setLoading(false); }
      else setLoading(true);
    }
    setBlockedMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/leaderboard', undefined, { studentId: sid });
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

  const list: any[] = Array.isArray(data?.leaderboard) ? data.leaderboard : [];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader
        title="Class Leaderboard"
        subtitle={data?.className ? `${/^class\s+/i.test(String(data.className || '')) ? data.className : `Class ${data.className}`} • Published Exam Rankings` : 'Class rankings'}
        colors={['#581C87', '#7C3AED', '#9333EA']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={Boolean(data)} />
        {loading ? (
          <ActivityIndicator size="large" color="#7C3AED" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Leaderboard Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : list.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="award" size={36} color="#7C3AED" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Rankings Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Class rankings will populate automatically once examination results are published.
            </Text>
          </View>
        ) : (
          list.map((row) => {
            const medalBg =
              row.rank === 1 ? '#FEF08A' : row.rank === 2 ? '#E2E8F0' : row.rank === 3 ? '#FED7AA' : '#EEF2FF';
            const medalFg =
              row.rank === 1 ? '#854D0E' : row.rank === 2 ? '#334155' : row.rank === 3 ? '#9A3412' : '#4338CA';
            return (
              <View
                key={row.studentId}
                style={[
                  styles.card,
                  {
                    backgroundColor: row.isMe ? '#EEF2FF' : colors.card,
                    borderColor: row.isMe ? '#4F46E5' : colors.border,
                  },
                ]}
              >
                <View style={[styles.rankCircle, { backgroundColor: medalBg }]}>
                  <Text style={[styles.rankText, { color: medalFg }]}>#{row.rank}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: colors.text }]}>
                    {row.name} {row.isMe ? '(You)' : ''}
                  </Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    Roll No: {row.rollNumber || '—'} • Grade {row.grade}
                  </Text>
                </View>
                <Text style={styles.pct}>{row.percentage}%</Text>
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
  body: { padding: 16, gap: 10, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1.5, padding: 14 },
  rankCircle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 14, fontWeight: '900' },
  name: { fontSize: 15, fontWeight: '800' },
  meta: { fontSize: 12, marginTop: 2 },
  pct: { fontSize: 17, fontWeight: '900', color: '#4F46E5' },
});
