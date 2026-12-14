import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { patchStudentNoticesSeenInCache, readStudentCache, studentApiFetch } from '@/utils/studentApi';
import {
  loadLocalStudentSeenNoticeIds,
  markLocalStudentNoticesSeen,
  peekLocalStudentSeenNoticeIds,
} from '@/utils/studentNoticeReadState';

const CAT_COLORS: Record<string, { bg: string; fg: string; icon: keyof typeof Feather.glyphMap }> = {
  fee: { bg: '#FEF3C7', fg: '#B45309', icon: 'credit-card' },
  result: { bg: '#EDE9FE', fg: '#6D28D9', icon: 'award' },
  admit_card: { bg: '#DCFCE7', fg: '#047857', icon: 'file-text' },
  exam: { bg: '#E0F2FE', fg: '#0369A1', icon: 'calendar' },
  holiday: { bg: '#FFE4E6', fg: '#BE123C', icon: 'sun' },
  general: { bg: '#EEF2FF', fg: '#4338CA', icon: 'bell' },
};

export default function StudentNoticesScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [notices, setNotices] = useState<any[]>([]);
  const seenBeforeVisitRef = useRef<Set<string>>(peekLocalStudentSeenNoticeIds(user?.id));
  const seenCapturedForRef = useRef<string | undefined>(undefined);

  const persistSeenState = useCallback(
    async (list: any[], markAllClear = false) => {
      const studentId = user?.id;
      if (!studentId) return;
      const ids = list.map((item) => String(item?.id ?? '').trim()).filter(Boolean);
      if (ids.length > 0) {
        await markLocalStudentNoticesSeen(studentId, ids);
      }
      await patchStudentNoticesSeenInCache(studentId, ids, markAllClear);
    },
    [user?.id],
  );

  const load = useCallback(async (isRefresh = false) => {
    const studentId = user?.id;
    if (seenCapturedForRef.current !== studentId) {
      seenBeforeVisitRef.current = await loadLocalStudentSeenNoticeIds(studentId);
      seenCapturedForRef.current = studentId;
    } else if (isRefresh) {
      seenBeforeVisitRef.current = await loadLocalStudentSeenNoticeIds(studentId);
    }

    if (isRefresh) {
      setRefreshing(true);
    } else {
      const cached = await readStudentCache('/student/notices', studentId);
      if (cached?.data && Array.isArray(cached.data.notices)) {
        setNotices(cached.data.notices);
        setLoading(false);
        void persistSeenState(cached.data.notices, false);
      } else {
        setLoading(true);
      }
    }

    const res = await studentApiFetch(authenticatedFetch, '/student/notices', undefined, {
      studentId,
    });
    if (res.ok && res.data) {
      const list = Array.isArray(res.data.notices) ? res.data.notices : [];
      setNotices(list);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
      // Mark all loaded notices as seen locally & clear dashboard badge cache immediately.
      // When online (!res.fromCache), GET /student/notices also persists seen state on the server.
      void persistSeenState(list, !res.fromCache);
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id, persistSeenState]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Notices & Alerts" subtitle="School announcements & live account alerts" colors={['#0F766E', '#0D9488', '#14B8A6']} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={notices.length > 0} />
        {loading ? (
          <ActivityIndicator size="large" color="#0D9488" style={{ marginTop: 40 }} />
        ) : notices.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="bell" size={36} color="#0D9488" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Notices Right Now</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Important school notices, exam alerts, and announcements will appear here.
            </Text>
          </View>
        ) : (
          notices.map((n) => {
            const cat = CAT_COLORS[n.category] || CAT_COLORS.general;
            const isFreshUnread = n.isRead === false && !seenBeforeVisitRef.current.has(String(n.id));
            return (
              <View
                key={n.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: isFreshUnread ? '#0D9488' : colors.border,
                  },
                ]}
              >
                <View style={styles.row}>
                  <View style={[styles.iconBox, { backgroundColor: cat.bg }]}>
                    <Feather name={cat.icon} size={18} color={cat.fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.title, { color: colors.text, flex: 1 }]}>{n.title}</Text>
                      {isFreshUnread && (
                        <View style={styles.newPill}>
                          <Text style={styles.newPillText}>NEW</Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {n.createdBy || 'Administration'} • {n.createdAt ? new Date(n.createdAt).toLocaleDateString() : ''}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.bodyText, { color: colors.text }]}>{n.body}</Text>
              </View>
            );
          })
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
  card: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  newPill: { backgroundColor: '#CCFBF1', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  newPillText: { fontSize: 10, fontWeight: '800', color: '#0F766E', letterSpacing: 0.4 },
  meta: { fontSize: 11.5, marginTop: 2 },
  bodyText: { fontSize: 13.5, lineHeight: 20 },
});
