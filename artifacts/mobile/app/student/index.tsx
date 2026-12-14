import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { StudentAvatar } from '@/components/StudentAvatar';
import { StudentAccountSwitcherModal } from '@/components/StudentAccountSwitcherModal';
import {
  formatClassLabel,
  getStudentCacheAgeMs,
  peekStudentCache,
  readStudentCache,
  sanitizeStudentErrorMessage,
  studentApiFetch,
} from '@/utils/studentApi';
import {
  loadLocalStudentDeletedNoticeIds,
  loadLocalStudentSeenNoticeIds,
  peekLocalStudentDeletedNoticeIds,
  peekLocalStudentSeenNoticeIds,
  subscribeStudentSeenNotices,
} from '@/utils/studentNoticeReadState';

interface FeatureTile {
  key: string;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  gradient: [string, string];
  tint: string;
  route: string;
  locked?: boolean;
}

function parseMonthDay(dateStr: string): { month: string; day: string } {
  if (!dateStr) return { month: 'TBA', day: '--' };
  const parsed = new Date(dateStr);
  if (!Number.isNaN(parsed.getTime())) {
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return { month: months[parsed.getMonth()], day: String(parsed.getDate()).padStart(2, '0') };
  }
  const parts = dateStr.split(/[-/]/);
  if (parts.length >= 3) {
    return { month: parts[1].slice(0, 3).toUpperCase(), day: parts[2].slice(0, 2) };
  }
  return { month: 'EXAM', day: '•' };
}

function performanceLabel(pct: number | null): string {
  if (pct === null) return '—';
  if (pct >= 85) return 'Excellent';
  if (pct >= 70) return 'Very Good';
  if (pct >= 55) return 'Good';
  if (pct >= 35) return 'Average';
  return `${pct}%`;
}

export default function StudentDashboardScreen() {
  const insets = useSafeAreaInsets();
  const { user, authenticatedFetch, savedStudentAccounts, syncActiveStudentMeta } = useAuth();

  const initialCachedDash = peekStudentCache('/student/dashboard', user?.id);
  const [loading, setLoading] = useState(!initialCachedDash?.data);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboard, setDashboard] = useState<any>(initialCachedDash?.data ?? null);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [seenNoticeIds, setSeenNoticeIds] = useState<Set<string>>(() => peekLocalStudentSeenNoticeIds(user?.id));
  const [deletedNoticeIds, setDeletedNoticeIds] = useState<Set<string>>(() => peekLocalStudentDeletedNoticeIds(user?.id));
  const activeIdRef = useRef<string | undefined>(user?.id);
  activeIdRef.current = user?.id;
  const loadedStudentIdRef = useRef<string | undefined>(initialCachedDash?.data ? user?.id : undefined);
  const dashboardRef = useRef<any>(initialCachedDash?.data ?? null);
  dashboardRef.current = dashboard;
  const syncActiveStudentMetaRef = useRef(syncActiveStudentMeta);
  syncActiveStudentMetaRef.current = syncActiveStudentMeta;
  const syncedOfflineSeenRef = useRef<string>('');
  const syncedOfflineDeletedRef = useRef<string>('');

  const loadDashboard = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    const requestStudentId = user?.id;
    if (!requestStudentId) return;
    let hasCachedData = Boolean(dashboardRef.current && loadedStudentIdRef.current === requestStudentId);
    let cachedAtFound: string | null = null;

    if (mode === 'refresh') {
      setRefreshing(true);
    } else if (mode === 'initial') {
      const mem = peekStudentCache('/student/dashboard', requestStudentId);
      if (mem?.data) {
        hasCachedData = true;
        cachedAtFound = mem.cachedAt || null;
        loadedStudentIdRef.current = requestStudentId;
        setDashboard(mem.data);
        setLoading(false);
      } else {
        const cached = await readStudentCache('/student/dashboard', requestStudentId);
        if (activeIdRef.current !== requestStudentId) return;
        if (cached?.data) {
          hasCachedData = true;
          cachedAtFound = cached.cachedAt || null;
          loadedStudentIdRef.current = requestStudentId;
          setDashboard(cached.data);
          setLoading(false);
        } else if (!hasCachedData) {
          setDashboard(null);
          setLoading(true);
        }
      }
    } else {
      const mem = peekStudentCache('/student/dashboard', requestStudentId);
      if (mem?.cachedAt) cachedAtFound = mem.cachedAt;
    }
    setErrorMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/dashboard', undefined, { studentId: requestStudentId });
    if (activeIdRef.current !== requestStudentId) return;

    if (res.ok && res.data) {
      loadedStudentIdRef.current = requestStudentId;
      setDashboard(res.data);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt ?? cachedAtFound });
      setErrorMsg(null);
      if (!res.fromCache && res.data?.student) {
        const s = res.data.student;
        void syncActiveStudentMetaRef.current({
          name: s.name || undefined,
          studentClass: s.class ?? undefined,
          studentSection: s.section ?? undefined,
          rollNumber: s.rollNumber ?? undefined,
          photo: s.photo ?? null,
          avatarId: s.avatarId ?? null,
        });
      }
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: cachedAtFound });
      setErrorMsg(null);
    } else {
      setOfflineMeta({ offline: false, cachedAt: null });
      if (!hasCachedData && mode === 'initial') {
        setErrorMsg(sanitizeStudentErrorMessage(res.message, 'Unable to load dashboard right now.'));
      }
    }
    setLoading(false);
    setRefreshing(false);
    initialDashDoneRef.current = true;
  }, [authenticatedFetch, user?.id]);

  const initialDashDoneRef = useRef(false);

  useEffect(() => {
    const sid = user?.id;
    setSeenNoticeIds(peekLocalStudentSeenNoticeIds(sid));
    setDeletedNoticeIds(peekLocalStudentDeletedNoticeIds(sid));
    let cancelled = false;
    if (sid) {
      void Promise.all([
        loadLocalStudentSeenNoticeIds(sid),
        loadLocalStudentDeletedNoticeIds(sid),
      ]).then(([loadedSeen, loadedDeleted]) => {
        if (!cancelled && activeIdRef.current === sid) {
          setSeenNoticeIds(loadedSeen);
          setDeletedNoticeIds(loadedDeleted);
        }
      });
    }
    const unsubscribe = subscribeStudentSeenNotices((updatedStudentId) => {
      if (updatedStudentId === activeIdRef.current) {
        setSeenNoticeIds(peekLocalStudentSeenNoticeIds(updatedStudentId));
        setDeletedNoticeIds(peekLocalStudentDeletedNoticeIds(updatedStudentId));
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [user?.id]);

  useEffect(() => {
    if (user?.role === 'student') {
      initialDashDoneRef.current = false;
      const isDifferentStudent = loadedStudentIdRef.current && loadedStudentIdRef.current !== user?.id;
      const mem = peekStudentCache('/student/dashboard', user?.id);
      if (mem?.data) {
        loadedStudentIdRef.current = user?.id;
        setDashboard(mem.data);
        setLoading(false);
      } else if (isDifferentStudent) {
        loadedStudentIdRef.current = undefined;
        setDashboard(null);
      }
      void loadDashboard('initial');
    }
  }, [user?.role, user?.id, loadDashboard]);

  useFocusEffect(
    useCallback(() => {
      if (user?.role === 'student') {
        const sid = user?.id;
        setSeenNoticeIds(peekLocalStudentSeenNoticeIds(sid));
        setDeletedNoticeIds(peekLocalStudentDeletedNoticeIds(sid));
        const mem = peekStudentCache('/student/dashboard', sid);
        if (mem?.data) {
          setDashboard(mem.data);
        }
        if (sid) {
          void Promise.all([
            loadLocalStudentSeenNoticeIds(sid),
            loadLocalStudentDeletedNoticeIds(sid),
          ]).then(([loadedSeen, loadedDeleted]) => {
            if (activeIdRef.current === sid) {
              setSeenNoticeIds(loadedSeen);
              setDeletedNoticeIds(loadedDeleted);
            }
          });
        }
        if (initialDashDoneRef.current && getStudentCacheAgeMs('/student/dashboard', sid) > 12_000) {
          void loadDashboard('silent');
        }
      }
    }, [user?.role, user?.id, loadDashboard]),
  );

  // If the student viewed or deleted notices while offline, silently sync those IDs to the server
  useEffect(() => {
    const sid = user?.id;
    if (!sid || offlineMeta.offline) return;
    const serverUnread: string[] = Array.isArray(dashboard?.summary?.unreadNoticeIds)
      ? dashboard.summary.unreadNoticeIds.map((id: any) => String(id))
      : [];
    const locallySeenButServerUnread = serverUnread.filter((id) => seenNoticeIds.has(id));
    if (locallySeenButServerUnread.length > 0) {
      const syncKey = `${sid}:${locallySeenButServerUnread.join(',')}`;
      if (syncedOfflineSeenRef.current !== syncKey) {
        syncedOfflineSeenRef.current = syncKey;
        void studentApiFetch(
          authenticatedFetch,
          '/student/notices/mark-seen',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ noticeIds: locallySeenButServerUnread }),
          },
          { studentId: sid, allowCache: false },
        );
      }
    }

    const serverActive: string[] = Array.isArray(dashboard?.summary?.activeNoticeIds)
      ? dashboard.summary.activeNoticeIds.map((id: any) => String(id))
      : [];
    const locallyDeletedButServerActive = serverActive.filter((id) => deletedNoticeIds.has(id));
    if (locallyDeletedButServerActive.length > 0) {
      const delKey = `${sid}:${locallyDeletedButServerActive.join(',')}`;
      if (syncedOfflineDeletedRef.current !== delKey) {
        syncedOfflineDeletedRef.current = delKey;
        void studentApiFetch(
          authenticatedFetch,
          '/student/notices/delete-all',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ noticeIds: locallyDeletedButServerActive }),
          },
          { studentId: sid, allowCache: false },
        );
      }
    }
  }, [
    user?.id,
    offlineMeta.offline,
    dashboard?.summary?.unreadNoticeIds,
    dashboard?.summary?.activeNoticeIds,
    seenNoticeIds,
    deletedNoticeIds,
    authenticatedFetch,
  ]);

  const student = dashboard?.student ?? {
    name: user?.name ?? 'Student',
    class: user?.studentClass ?? '',
    section: user?.studentSection ?? '',
    rollNumber: user?.rollNumber ?? '',
    photo: user?.photo ?? null,
    avatarId: user?.avatarId ?? null,
    studentLoginId: user?.studentLoginId ?? user?.username ?? '',
  };
  const activeAvatarId = user?.avatarId !== undefined ? user.avatarId : (student.avatarId ?? null);
  const perms = dashboard?.permissions ?? {};
  const summary = dashboard?.summary ?? {};
  const upcomingExams: any[] = Array.isArray(dashboard?.upcomingExams) ? dashboard.upcomingExams : [];
  const academicSession = String(dashboard?.academicSession ?? '2026-27').replace('-', '–');
  const classLabel = formatClassLabel(student.class, student.section);

  const attendancePct = typeof summary.attendancePercentage === 'number' ? summary.attendancePercentage : null;
  const totalClasses = typeof summary.totalClasses === 'number' ? summary.totalClasses : null;
  const performancePct = typeof summary.overallPerformance === 'number' ? summary.overallPerformance : null;
  const unreadNotices = (() => {
    const serverUnreadIds: string[] | null = Array.isArray(summary.unreadNoticeIds)
      ? summary.unreadNoticeIds.map((id: any) => String(id))
      : Array.isArray(summary.activeNoticeIds)
        ? summary.activeNoticeIds.map((id: any) => String(id))
        : null;
    if (serverUnreadIds !== null) {
      return serverUnreadIds.filter((id) => !seenNoticeIds.has(id) && !deletedNoticeIds.has(id)).length;
    }
    return Math.max(0, Number(summary.unreadNoticesCount ?? summary.noticesCount ?? 0));
  })();

  const features: FeatureTile[] = [
    { key: 'attendance', label: 'My\nAttendance', icon: 'users', gradient: ['#38BDF8', '#1D4ED8'], tint: '#2563EB', route: '/student/attendance', locked: perms.allowViewAttendance === false },
    { key: 'results', label: 'My\nResults', icon: 'bar-chart-2', gradient: ['#C084FC', '#7C3AED'], tint: '#7C3AED', route: '/student/results', locked: perms.allowViewResults === false },
    { key: 'admit', label: 'Admit\nCard', icon: 'credit-card', gradient: ['#34D399', '#059669'], tint: '#059669', route: '/student/admit-card', locked: perms.allowViewAdmitCard === false },
    { key: 'fees', label: 'Fee\nDetails', icon: 'award', gradient: ['#FBBF24', '#EA580C'], tint: '#EA580C', route: '/student/fees', locked: perms.allowViewFees === false },
    { key: 'notices', label: 'Notices &\nAlerts', icon: 'volume-2', gradient: ['#22D3EE', '#0284C7'], tint: '#0891B2', route: '/student/notices' },
    { key: 'schedule', label: 'Exam\nSchedule', icon: 'calendar', gradient: ['#FB7185', '#E11D48'], tint: '#E11D48', route: '/student/exam-schedule' },
    { key: 'materials', label: 'Study\nMaterials', icon: 'book-open', gradient: ['#2DD4BF', '#0D9488'], tint: '#0D9488', route: '/student/study-materials' },
    { key: 'routine', label: 'Class\nRoutine', icon: 'clock', gradient: ['#818CF8', '#4F46E5'], tint: '#4F46E5', route: '/student/routine' },
    { key: 'homework', label: 'Homework &\nAssignments', icon: 'clipboard', gradient: ['#FCD34D', '#D97706'], tint: '#D97706', route: '/student/homework' },
    { key: 'holidays', label: 'Holiday\nList', icon: 'sun', gradient: ['#A78BFA', '#7C3AED'], tint: '#7C3AED', route: '/student/holidays' },
    { key: 'leaderboard', label: 'Leaderboard', icon: 'star', gradient: ['#4ADE80', '#16A34A'], tint: '#16A34A', route: '/student/leaderboard', locked: perms.allowViewResults === false },
    { key: 'profile', label: 'My Profile', icon: 'user', gradient: ['#60A5FA', '#1D4ED8'], tint: '#1D4ED8', route: '/student/profile' },
  ];

  const openRoute = (route: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    router.push(route as any);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void loadDashboard('refresh')} tintColor="#FFFFFF" />
        }
      >
        <LinearGradient
          colors={['#091B5A', '#1E3A8A', '#3730A3', '#6D28D9']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: insets.top + 10 }]}
        >
          <View style={styles.glowOne} />
          <View style={styles.glowTwo} />

          <View style={styles.heroInner}>
            <View style={styles.schoolBar}>
              <View style={styles.crestCol}>
                <View style={styles.logoWrap}>
                  <Image
                    source={
                      dashboard?.schoolLogoDataUrl
                        ? { uri: dashboard.schoolLogoDataUrl }
                        : require('../../assets/images/icon.png')
                    }
                    style={styles.schoolLogo}
                    resizeMode="contain"
                  />
                </View>
                <Text style={styles.estdText}>Estd. 2016</Text>
              </View>

              <View style={styles.logoDivider} />

              <View style={{ flex: 1 }}>
                <Text style={styles.schoolName} numberOfLines={2}>
                  DR. APJ ABDUL KALAM{'\n'}JATIYA VIDYALAYA
                </Text>
                <View style={styles.addrRow}>
                  <Feather name="map-pin" size={10} color="#E0E7FF" />
                  <Text style={styles.schoolAddr} numberOfLines={1}>
                    Bundura Ati, P.O- Laopani, Nagaon (Assam)
                  </Text>
                </View>
              </View>

              <TouchableOpacity style={styles.topIconBtn} onPress={() => openRoute('/student/notices')} accessibilityLabel="Notifications">
                <Feather name="bell" size={19} color="#FFFFFF" />
                {unreadNotices > 0 && (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>{unreadNotices > 9 ? '9+' : unreadNotices}</Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity style={styles.topIconBtn} onPress={() => openRoute('/student/profile')} accessibilityLabel="Settings">
                <Feather name="settings" size={19} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.studentRow}>
              <TouchableOpacity style={styles.avatarOuter} onPress={() => openRoute('/student/profile')} activeOpacity={0.85}>
                <View style={styles.avatarRing}>
                  <StudentAvatar
                    avatarId={activeAvatarId}
                    photo={student.photo}
                    name={student.name}
                    size={68}
                  />
                </View>
                <View style={[styles.statusDot, { backgroundColor: offlineMeta.offline ? '#F59E0B' : '#22C55E' }]} />
              </TouchableOpacity>

              <View style={{ flex: 1 }}>
                <View style={styles.nameAndSession}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => setSwitcherOpen(true)}
                    activeOpacity={0.82}
                    accessibilityLabel="Switch or add student account"
                  >
                    <Text style={styles.helloLabel}>Hello,</Text>
                    <View style={styles.studentNameRow}>
                      <Text style={styles.studentName} numberOfLines={1}>{student.name} 👋</Text>
                      <View style={styles.switchChevronPill}>
                        <Feather name="chevron-down" size={13} color="#FFFFFF" />
                        {savedStudentAccounts.length > 1 && (
                          <Text style={styles.switchCountText}>{savedStudentAccounts.length}</Text>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                  <View style={styles.sessionPill}>
                    <Feather name="calendar" size={14} color="#FFFFFF" />
                    <View>
                      <Text style={styles.sessionTop}>Academic Session</Text>
                      <Text style={styles.sessionYear}>{academicSession}</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.metaPills}>
                  <View style={styles.glassPill}>
                    <Feather name="award" size={12} color="#E0E7FF" />
                    <Text style={styles.glassPillText}>{classLabel}</Text>
                  </View>
                  <View style={styles.pillSep} />
                  <View style={styles.glassPill}>
                    <Feather name="hash" size={12} color="#E0E7FF" />
                    <Text style={styles.glassPillText}>Roll No: {student.rollNumber || '—'}</Text>
                  </View>
                </View>
              </View>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.container}>
          <View style={styles.summaryCard}>
            {loading && !dashboard ? (
              <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                <ActivityIndicator color="#4F46E5" />
              </View>
            ) : (
              <View style={styles.summaryCols}>
                <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/attendance')} activeOpacity={0.8}>
                  <LinearGradient colors={['#22C55E', '#059669']} style={styles.metricCircle}>
                    <Feather name="calendar" size={19} color="#FFFFFF" />
                  </LinearGradient>
                  <Text style={styles.metricValue}>{attendancePct !== null ? `${attendancePct}%` : '—'}</Text>
                  <Text style={styles.metricLabel}>Attendance</Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(8, attendancePct ?? 0))}%`, backgroundColor: '#10B981' }]} />
                  </View>
                </TouchableOpacity>

                <View style={styles.colDivider} />

                <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/attendance')} activeOpacity={0.8}>
                  <LinearGradient colors={['#8B5CF6', '#6D28D9']} style={styles.metricCircle}>
                    <Feather name="users" size={19} color="#FFFFFF" />
                  </LinearGradient>
                  <Text style={styles.metricValue}>{totalClasses !== null ? String(totalClasses) : '—'}</Text>
                  <Text style={styles.metricLabel}>Total Classes</Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: totalClasses && totalClasses > 0 ? '76%' : '12%', backgroundColor: '#7C3AED' }]} />
                  </View>
                </TouchableOpacity>

                <View style={styles.colDivider} />

                <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/results')} activeOpacity={0.8}>
                  <LinearGradient colors={['#FBBF24', '#EA580C']} style={styles.metricCircle}>
                    <Feather name="star" size={19} color="#FFFFFF" />
                  </LinearGradient>
                  <Text style={[styles.metricValue, { fontSize: performancePct !== null && performancePct >= 35 ? 17 : 20 }]} numberOfLines={1}>
                    {performanceLabel(performancePct)}
                  </Text>
                  <Text style={styles.metricLabel}>
                    {performancePct !== null ? `Performance (${performancePct}%)` : 'Performance'}
                  </Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(8, performancePct ?? 0))}%`, backgroundColor: '#F59E0B' }]} />
                  </View>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <View style={{ marginTop: 12 }}>
            <StudentOfflineBanner
              visible={offlineMeta.offline}
              cachedAt={offlineMeta.cachedAt}
              hasData={Boolean(dashboard)}
            />
          </View>

          {errorMsg && !dashboard && !offlineMeta.offline && (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={16} color="#B91C1C" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <View style={styles.accentBar} />
              <Text style={styles.sectionTitle}>My Features</Text>
            </View>
            <TouchableOpacity style={styles.viewAllBtn} onPress={() => openRoute('/student/academics')}>
              <Text style={styles.viewAllText}>View All</Text>
              <Feather name="arrow-right" size={13} color="#4F46E5" />
            </TouchableOpacity>
          </View>

          <View style={styles.featureGrid}>
            {features.map((item) => (
              <TouchableOpacity key={item.key} style={styles.featureOuter} onPress={() => openRoute(item.route)} activeOpacity={0.84}>
                <LinearGradient colors={item.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.featureCard}>
                  <View style={styles.glossSheen} />
                  {item.locked && (
                    <View style={styles.lockDot}>
                      <Feather name="lock" size={9} color="#FFFFFF" />
                    </View>
                  )}
                  <View style={styles.featureIconArea}>
                    <Feather name={item.icon} size={26} color="#FFFFFF" />
                  </View>
                  <View style={styles.featureBottomPlate}>
                    <Text style={styles.featureLabel} numberOfLines={2}>{item.label}</Text>
                    <View style={[styles.chevronCircle, { backgroundColor: item.tint }]}>
                      <Feather name="chevron-right" size={11} color="#FFFFFF" />
                    </View>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            ))}
          </View>

          <LinearGradient colors={['#EEF4FF', '#FFFFFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.upcomingCard}>
            <View style={[styles.sectionHeader, { marginTop: 0, marginBottom: 12 }]}>
              <View style={styles.sectionTitleRow}>
                <LinearGradient colors={['#7C3AED', '#4F46E5']} style={styles.upcomingIconBadge}>
                  <Feather name="calendar" size={15} color="#FFFFFF" />
                </LinearGradient>
                <Text style={styles.sectionTitle}>Upcoming Examinations</Text>
              </View>
              <TouchableOpacity onPress={() => openRoute('/student/exam-schedule')} style={styles.linkRow}>
                <Text style={styles.viewAllText}>View All</Text>
                <Feather name="arrow-right" size={13} color="#4F46E5" />
              </TouchableOpacity>
            </View>

            {upcomingExams.length === 0 ? (
              <View style={styles.emptyEventBox}>
                <Feather name="check-circle" size={18} color="#10B981" />
                <Text style={styles.emptyEventText}>No upcoming examinations scheduled right now.</Text>
              </View>
            ) : (
              upcomingExams.slice(0, 2).map((exam: any) => {
                const { month, day } = parseMonthDay(exam.date);
                return (
                  <TouchableOpacity key={exam.id} style={styles.eventItem} onPress={() => openRoute('/student/exam-schedule')} activeOpacity={0.82}>
                    <LinearGradient colors={['#6366F1', '#7C3AED']} style={styles.dateBox}>
                      <Text style={styles.dateMonth}>{month}</Text>
                      <Text style={styles.dateDay}>{day}</Text>
                    </LinearGradient>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.eventTitle} numberOfLines={1}>{exam.name}</Text>
                      <View style={styles.eventMetaRow}>
                        <Feather name="clock" size={12} color="#6366F1" />
                        <Text style={styles.eventMeta}>{exam.time || '09:00 AM'}</Text>
                        <Text style={styles.eventMeta}>|</Text>
                        <Feather name="map-pin" size={12} color="#6366F1" />
                        <Text style={styles.eventMeta}>School Campus</Text>
                      </View>
                    </View>
                    <View style={styles.examArtBadge}>
                      <Feather name="book" size={18} color="#4F46E5" />
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </LinearGradient>
        </View>
      </ScrollView>

      <StudentAccountSwitcherModal
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onLoggedOutAll={() => router.replace('/login')}
      />

      <StudentBottomNav active="home" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F2F5FC' },
  hero: { paddingHorizontal: 16, paddingBottom: 46, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden', position: 'relative' },
  glowOne: { position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(96, 165, 250, 0.16)', top: -60, right: -40 },
  glowTwo: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(167, 139, 250, 0.16)', bottom: -40, left: -30 },
  heroInner: { width: '100%', maxWidth: 780, alignSelf: 'center' },
  schoolBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  crestCol: { alignItems: 'center' },
  logoWrap: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.97)', alignItems: 'center', justifyContent: 'center', padding: 3 },
  schoolLogo: { width: 40, height: 40 },
  estdText: { fontSize: 9, fontWeight: '800', color: '#E0E7FF', marginTop: 2 },
  logoDivider: { width: 1.5, height: 38, backgroundColor: 'rgba(255,255,255,0.35)' },
  schoolName: { fontSize: 13.5, fontWeight: '900', color: '#FFFFFF', lineHeight: 16.5, letterSpacing: 0.2 },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  schoolAddr: { fontSize: 10.5, color: 'rgba(255,255,255,0.86)', flex: 1 },
  topIconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center', position: 'relative' },
  notifBadge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1.5, borderColor: '#FFFFFF' },
  notifBadgeText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  studentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  avatarOuter: { position: 'relative' },
  avatarRing: { width: 74, height: 74, borderRadius: 37, borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)', overflow: 'hidden', backgroundColor: '#3B82F6' },
  statusDot: { position: 'absolute', right: 2, bottom: 2, width: 15, height: 15, borderRadius: 8, borderWidth: 2, borderColor: '#FFFFFF' },
  avatarImg: { width: '100%', height: '100%' },
  avatarFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 24, fontWeight: '900', color: '#FFFFFF' },
  nameAndSession: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  helloLabel: { fontSize: 13, color: 'rgba(255,255,255,0.88)', fontWeight: '500' },
  studentNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  studentName: { fontSize: 20, fontWeight: '900', color: '#FFFFFF', flexShrink: 1 },
  switchChevronPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.34)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  switchCountText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' },
  sessionPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(99, 102, 241, 0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6 },
  sessionTop: { fontSize: 9, color: '#E0E7FF', fontWeight: '700' },
  sessionYear: { fontSize: 12.5, fontWeight: '900', color: '#FFFFFF' },
  metaPills: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  glassPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(15,23,42,0.32)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillSep: { width: 1.5, height: 14, backgroundColor: 'rgba(255,255,255,0.35)' },
  glassPillText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  container: { paddingHorizontal: 16, width: '100%', maxWidth: 780, alignSelf: 'center' },
  summaryCard: { backgroundColor: '#FFFFFF', borderRadius: 26, paddingVertical: 18, paddingHorizontal: 10, marginTop: -28, shadowColor: '#1E3A8A', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.13, shadowRadius: 20, elevation: 9 },
  summaryCols: { flexDirection: 'row', alignItems: 'center' },
  summaryCol: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  colDivider: { width: 1, height: 70, backgroundColor: '#E2E8F0' },
  metricCircle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  metricValue: { fontSize: 21, fontWeight: '900', color: '#0F172A' },
  metricLabel: { fontSize: 11.5, fontWeight: '600', color: '#475569', marginTop: 2, textAlign: 'center' },
  progressTrack: { width: '82%', height: 6, borderRadius: 99, backgroundColor: '#E2E8F0', overflow: 'hidden', marginTop: 8 },
  progressFill: { height: '100%', borderRadius: 99 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEE2E2', borderRadius: 12, padding: 12, marginTop: 8 },
  errorText: { flex: 1, fontSize: 12.5, color: '#991B1B', fontWeight: '600' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 12 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accentBar: { width: 4.5, height: 20, borderRadius: 4, backgroundColor: '#4F46E5' },
  sectionTitle: { fontSize: 17.5, fontWeight: '900', color: '#0F172A' },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: '#DBEAFE', shadowColor: '#1E3A8A', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 2 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewAllText: { fontSize: 12.5, fontWeight: '800', color: '#4F46E5' },
  featureGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  featureOuter: { width: '31.5%', borderRadius: 20, shadowColor: '#1E293B', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.13, shadowRadius: 10, elevation: 5 },
  featureCard: { borderRadius: 20, padding: 4, overflow: 'hidden', position: 'relative' },
  glossSheen: { position: 'absolute', top: -18, left: -12, right: -12, height: 44, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.22)' },
  lockDot: { position: 'absolute', top: 7, right: 7, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  featureIconArea: { height: 48, alignItems: 'center', justifyContent: 'center' },
  featureBottomPlate: { backgroundColor: 'rgba(255,255,255,0.84)', borderRadius: 15, paddingVertical: 7, paddingLeft: 6, paddingRight: 22, minHeight: 42, justifyContent: 'center', alignItems: 'center', position: 'relative' },
  featureLabel: { fontSize: 11.5, fontWeight: '800', color: '#0F172A', textAlign: 'center', lineHeight: 14.5 },
  chevronCircle: { position: 'absolute', right: 6, width: 17, height: 17, borderRadius: 8.5, alignItems: 'center', justifyContent: 'center' },
  upcomingCard: { borderRadius: 24, padding: 16, marginTop: 18, borderWidth: 1, borderColor: '#E0E7FF', shadowColor: '#1E3A8A', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.08, shadowRadius: 14, elevation: 4 },
  upcomingIconBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  eventItem: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 16, padding: 10, marginTop: 8, borderWidth: 1, borderColor: '#E0E7FF' },
  dateBox: { width: 56, height: 56, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dateMonth: { fontSize: 10.5, fontWeight: '800', color: '#E0E7FF' },
  dateDay: { fontSize: 22, fontWeight: '900', color: '#FFFFFF', lineHeight: 24 },
  eventTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  eventMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  eventMeta: { fontSize: 11.5, color: '#475569', fontWeight: '600' },
  examArtBadge: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#EEF2FF', alignItems: 'center', justifyContent: 'center' },
  emptyEventBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF', padding: 12, borderRadius: 12 },
  emptyEventText: { fontSize: 13, color: '#475569', fontWeight: '600' },
});
