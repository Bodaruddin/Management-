import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import {
  patchStudentNoticesDeletedInCache,
  patchStudentNoticesSeenInCache,
  readStudentCache,
  studentApiFetch,
} from '@/utils/studentApi';
import {
  loadLocalStudentDeletedNoticeIds,
  loadLocalStudentSeenNoticeIds,
  markLocalStudentNoticesDeleted,
  markLocalStudentNoticesSeen,
  peekLocalStudentDeletedNoticeIds,
  peekLocalStudentSeenNoticeIds,
} from '@/utils/studentNoticeReadState';

const CAT_COLORS: Record<string, { bg: string; fg: string; icon: keyof typeof Feather.glyphMap; label: string }> = {
  fee: { bg: '#FEF3C7', fg: '#B45309', icon: 'credit-card', label: 'Fee' },
  result: { bg: '#EDE9FE', fg: '#6D28D9', icon: 'award', label: 'Result' },
  admit_card: { bg: '#DCFCE7', fg: '#047857', icon: 'file-text', label: 'Admit Card' },
  exam: { bg: '#E0F2FE', fg: '#0369A1', icon: 'calendar', label: 'Exam' },
  homework: { bg: '#FFEDD5', fg: '#C2410C', icon: 'clipboard', label: 'Homework' },
  material: { bg: '#CCFBF1', fg: '#0F766E', icon: 'book-open', label: 'Study Material' },
  holiday: { bg: '#FFE4E6', fg: '#BE123C', icon: 'sun', label: 'Holiday' },
  general: { bg: '#EEF2FF', fg: '#4338CA', icon: 'bell', label: 'General' },
};

export default function StudentNoticesScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [notices, setNotices] = useState<any[]>([]);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<{ mode: 'single'; notice: any } | { mode: 'all' } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const seenBeforeVisitRef = useRef<Set<string>>(peekLocalStudentSeenNoticeIds(user?.id));
  const deletedIdsRef = useRef<Set<string>>(peekLocalStudentDeletedNoticeIds(user?.id));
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

  const filterOutDeleted = useCallback((list: any[], deletedSet: Set<string>) => {
    if (deletedSet.size === 0) return list;
    return list.filter((item) => !deletedSet.has(String(item?.id ?? '').trim()));
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    const studentId = user?.id;
    const loadedDeleted = await loadLocalStudentDeletedNoticeIds(studentId);
    deletedIdsRef.current = loadedDeleted;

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
        const visibleCached = filterOutDeleted(cached.data.notices, loadedDeleted);
        setNotices(visibleCached);
        setLoading(false);
        void persistSeenState(visibleCached, false);
      } else {
        setLoading(true);
      }
    }

    const res = await studentApiFetch(authenticatedFetch, '/student/notices', undefined, {
      studentId,
    });
    if (res.ok && res.data) {
      const rawList = Array.isArray(res.data.notices) ? res.data.notices : [];
      const visibleList = filterOutDeleted(rawList, deletedIdsRef.current);
      setNotices(visibleList);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
      // Mark all loaded notices as seen locally & clear dashboard badge cache immediately.
      // When online (!res.fromCache), GET /student/notices also persists seen state on the server.
      void persistSeenState(visibleList, !res.fromCache);
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id, persistSeenState, filterOutDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  const showToast = useCallback((msg: string) => {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const handleConfirmDelete = async () => {
    const target = confirmTarget;
    if (!target || !user?.id) {
      setConfirmTarget(null);
      return;
    }
    setConfirmTarget(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);

    if (target.mode === 'single') {
      const noticeId = String(target.notice?.id ?? '').trim();
      if (!noticeId) return;

      setDeletingIds((prev) => new Set(prev).add(noticeId));
      deletedIdsRef.current.add(noticeId);
      setNotices((prev) => prev.filter((item) => String(item?.id ?? '') !== noticeId));

      await markLocalStudentNoticesDeleted(user.id, [noticeId]);
      await patchStudentNoticesDeletedInCache(user.id, [noticeId]);

      const res = await studentApiFetch(
        authenticatedFetch,
        `/student/notices/${encodeURIComponent(noticeId)}`,
        { method: 'DELETE' },
        { studentId: user.id, allowCache: false },
      );

      setDeletingIds((prev) => {
        const next = new Set(prev);
        next.delete(noticeId);
        return next;
      });

      if (res.ok) {
        showToast('Notification deleted.');
      } else if (res.error === 'NETWORK_ERROR') {
        showToast('Deleted locally. Will sync when you are back online.');
      } else {
        showToast('Notification removed from your inbox.');
      }
      return;
    }

    // Clear all currently visible notifications
    const allIds = notices.map((n) => String(n?.id ?? '').trim()).filter(Boolean);
    if (allIds.length === 0) return;

    setClearingAll(true);
    for (const id of allIds) {
      deletedIdsRef.current.add(id);
    }
    setNotices([]);

    await markLocalStudentNoticesDeleted(user.id, allIds);
    await patchStudentNoticesDeletedInCache(user.id, allIds);

    const res = await studentApiFetch(
      authenticatedFetch,
      '/student/notices/delete-all',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ noticeIds: allIds }),
      },
      { studentId: user.id, allowCache: false },
    );
    setClearingAll(false);

    if (res.ok) {
      showToast('All notifications cleared.');
    } else if (res.error === 'NETWORK_ERROR') {
      showToast('Cleared locally. Will sync when you are back online.');
    } else {
      showToast('Notifications cleared.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader
        title="Notices & Alerts"
        subtitle="School announcements & live account alerts"
        colors={['#0F766E', '#0D9488', '#14B8A6']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={notices.length > 0} />

        {feedback && (
          <View style={styles.toastBanner}>
            <Feather name="check-circle" size={15} color="#0F766E" />
            <Text style={styles.toastText}>{feedback}</Text>
          </View>
        )}

        {!loading && notices.length > 0 && (
          <View style={styles.toolbarRow}>
            <Text style={[styles.countText, { color: colors.mutedForeground }]}>
              {notices.length} {notices.length === 1 ? 'notification' : 'notifications'}
            </Text>
            <TouchableOpacity
              style={[styles.clearAllBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
              onPress={() => setConfirmTarget({ mode: 'all' })}
              disabled={clearingAll}
              activeOpacity={0.75}
            >
              {clearingAll ? (
                <ActivityIndicator size="small" color="#DC2626" />
              ) : (
                <>
                  <Feather name="trash-2" size={13} color="#DC2626" />
                  <Text style={styles.clearAllText}>Clear All</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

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
            const isDeleting = deletingIds.has(String(n.id));
            const targetBadge = n.targetStudentId
              ? 'Personal'
              : n.targetClass && String(n.targetClass).toUpperCase() !== 'ALL'
                ? String(n.targetClass)
                : null;

            return (
              <View
                key={n.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: isFreshUnread ? '#0D9488' : colors.border,
                    opacity: isDeleting ? 0.5 : 1,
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
                    <View style={styles.metaRow}>
                      <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
                        {n.createdBy || 'Administration'} • {n.createdAt ? new Date(n.createdAt).toLocaleDateString() : ''}
                      </Text>
                      {targetBadge && (
                        <View style={[styles.targetChip, { backgroundColor: cat.bg }]}>
                          <Text style={[styles.targetChipText, { color: cat.fg }]}>{targetBadge}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => setConfirmTarget({ mode: 'single', notice: n })}
                    disabled={isDeleting}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Delete notification"
                  >
                    <Feather name="trash-2" size={16} color="#DC2626" />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.bodyText, { color: colors.text }]}>{n.body}</Text>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={Boolean(confirmTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmTarget(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setConfirmTarget(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalIconCircle}>
              <Feather name="trash-2" size={22} color="#DC2626" />
            </View>
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {confirmTarget?.mode === 'all' ? 'Clear All Notifications?' : 'Delete Notification?'}
            </Text>
            <Text style={[styles.modalSub, { color: colors.mutedForeground }]}>
              {confirmTarget?.mode === 'all'
                ? 'This will remove all current notifications from your inbox. Other students will not be affected.'
                : `Remove "${confirmTarget?.notice?.title || 'this notification'}" from your inbox?`}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalCancelBtn, { borderColor: colors.border }]}
                onPress={() => setConfirmTarget(null)}
              >
                <Text style={[styles.modalCancelText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalDeleteBtn}
                onPress={() => void handleConfirmDelete()}
              >
                <Text style={styles.modalDeleteText}>
                  {confirmTarget?.mode === 'all' ? 'Clear All' : 'Delete'}
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <StudentBottomNav active="more" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#CCFBF1',
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  toastText: { fontSize: 13, fontWeight: '600', color: '#0F766E', flex: 1 },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  countText: { fontSize: 12.5, fontWeight: '600' },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  clearAllText: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6 },
  card: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  newPill: { backgroundColor: '#CCFBF1', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  newPillText: { fontSize: 10, fontWeight: '800', color: '#0F766E', letterSpacing: 0.4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap' },
  meta: { fontSize: 11.5 },
  targetChip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  targetChipText: { fontSize: 10, fontWeight: '700' },
  deleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyText: { fontSize: 13.5, lineHeight: 20 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
  modalIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  modalSub: { fontSize: 13.5, textAlign: 'center', lineHeight: 20, marginTop: 6 },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 20,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalCancelText: { fontSize: 14, fontWeight: '700' },
  modalDeleteBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
  },
  modalDeleteText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
