import React, { useCallback, useEffect, useState } from 'react';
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
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentBottomNav from '@/components/StudentBottomNav';
import { formatRupees, studentApiFetch } from '@/utils/studentApi';

interface FeatureTile {
  key: string;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  topColors: [string, string];
  bottomBg: string;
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

export default function StudentDashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, authenticatedFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboard, setDashboard] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/dashboard');
    if (res.ok && res.data) {
      setDashboard(res.data);
    } else {
      setErrorMsg(res.message || 'Unable to load dashboard right now.');
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch]);

  useEffect(() => {
    if (user?.role === 'student') {
      void loadDashboard();
    }
  }, [user?.role, loadDashboard]);

  const student = dashboard?.student ?? {
    name: user?.name ?? 'Student',
    class: user?.studentClass ?? '',
    section: user?.studentSection ?? '',
    rollNumber: user?.rollNumber ?? '',
    photo: user?.photo ?? null,
    studentLoginId: user?.studentLoginId ?? user?.username ?? '',
  };
  const perms = dashboard?.permissions ?? {};
  const summary = dashboard?.summary ?? {};
  const upcomingExams: any[] = Array.isArray(dashboard?.upcomingExams) ? dashboard.upcomingExams : [];
  const academicSession = dashboard?.academicSession ?? '2026-27';

  const initials = String(student.name || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase() || '')
    .join('') || 'S';

  const attendancePct = typeof summary.attendancePercentage === 'number' ? summary.attendancePercentage : null;
  const totalClasses = typeof summary.totalClasses === 'number' ? summary.totalClasses : null;
  const performancePct = typeof summary.overallPerformance === 'number' ? summary.overallPerformance : null;
  const upcomingCount = Number(summary.upcomingExamsCount ?? upcomingExams.length ?? 0);
  const unreadNotices = Number(summary.noticesCount ?? 0);

  const features: FeatureTile[] = [
    {
      key: 'attendance',
      label: 'My\nAttendance',
      icon: 'book-open',
      topColors: ['#3B82F6', '#1D4ED8'],
      bottomBg: '#E0F2FE',
      route: '/student/attendance',
      locked: perms.allowViewAttendance === false,
    },
    {
      key: 'results',
      label: 'My\nResults',
      icon: 'check-square',
      topColors: ['#A855F7', '#7C3AED'],
      bottomBg: '#F3E8FF',
      route: '/student/results',
      locked: perms.allowViewResults === false,
    },
    {
      key: 'admit',
      label: 'Admit\nCard',
      icon: 'file-text',
      topColors: ['#10B981', '#059669'],
      bottomBg: '#DCFCE7',
      route: '/student/admit-card',
      locked: perms.allowViewAdmitCard === false,
    },
    {
      key: 'fees',
      label: 'Fee\nDetails',
      icon: 'credit-card',
      topColors: ['#F43F5E', '#E11D48'],
      bottomBg: '#FFE4E6',
      route: '/student/fees',
      locked: perms.allowViewFees === false,
    },
    {
      key: 'materials',
      label: 'Study\nMaterials',
      icon: 'folder',
      topColors: ['#F59E0B', '#D97706'],
      bottomBg: '#FEF3C7',
      route: '/student/study-materials',
    },
    {
      key: 'homework',
      label: 'Homework\n& Tasks',
      icon: 'edit-3',
      topColors: ['#6366F1', '#4338CA'],
      bottomBg: '#E0E7FF',
      route: '/student/homework',
    },
    {
      key: 'schedule',
      label: 'Exam\nSchedule',
      icon: 'calendar',
      topColors: ['#06B6D4', '#0284C7'],
      bottomBg: '#CFFAFE',
      route: '/student/exam-schedule',
    },
    {
      key: 'notices',
      label: 'Notices &\nAlerts',
      icon: 'bell',
      topColors: ['#14B8A6', '#0D9488'],
      bottomBg: '#CCFBF1',
      route: '/student/notices',
    },
  ];

  const quickActions: Array<{
    label: string;
    icon: keyof typeof Feather.glyphMap;
    bg: string;
    circleBg: string;
    route: string;
  }> = [
    { label: 'Class\nRoutine', icon: 'clock', bg: '#DCFCE7', circleBg: '#10B981', route: '/student/routine' },
    { label: 'Holiday\nList', icon: 'sun', bg: '#FEF3C7', circleBg: '#F59E0B', route: '/student/holidays' },
    { label: 'Class\nLeaderboard', icon: 'award', bg: '#EDE9FE', circleBg: '#7C3AED', route: '/student/leaderboard' },
    { label: 'My\nProfile', icon: 'user', bg: '#DBEAFE', circleBg: '#2563EB', route: '/student/profile' },
  ];

  const openRoute = (route: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    router.push(route as any);
  };

  return (
    <View style={[styles.root, { backgroundColor: '#F3F6FD' }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadDashboard(true)} tintColor="#FFFFFF" />}
      >
        {/* ─── PREMIUM ROYAL BLUE / PURPLE HERO HEADER ─── */}
        <LinearGradient
          colors={['#0B1E59', '#1E3A8A', '#3B42C4', '#6D28D9']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: insets.top + 12 }]}
        >
          <View style={styles.heroInner}>
            {/* Top School Bar */}
            <View style={styles.schoolBar}>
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
              <View style={styles.logoDivider} />
              <View style={{ flex: 1 }}>
                <Text style={styles.schoolName} numberOfLines={2}>
                  DR. APJ ABDUL KALAM{'\n'}JATIYA VIDYALAYA
                </Text>
                <Text style={styles.schoolAddr} numberOfLines={1}>
                  Bundura Ati, P.O- Laopani, Nagaon (Assam)
                </Text>
              </View>

              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => openRoute('/student/notices')}
                accessibilityLabel="Notifications"
              >
                <Feather name="bell" size={18} color="#FFFFFF" />
                {unreadNotices > 0 && (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>{unreadNotices > 9 ? '9+' : unreadNotices}</Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => openRoute('/student/profile')}
                accessibilityLabel="Profile and Settings"
              >
                <Feather name="settings" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Student Greeting & Session Row */}
            <View style={styles.studentRow}>
              <TouchableOpacity
                style={styles.avatarRing}
                onPress={() => openRoute('/student/profile')}
                activeOpacity={0.85}
              >
                {student.photo ? (
                  <Image source={{ uri: student.photo }} style={styles.avatarImg} />
                ) : (
                  <LinearGradient colors={['#60A5FA', '#4F46E5']} style={styles.avatarFallback}>
                    <Text style={styles.avatarInitials}>{initials}</Text>
                  </LinearGradient>
                )}
              </TouchableOpacity>

              <View style={{ flex: 1 }}>
                <Text style={styles.helloLabel}>Hello,</Text>
                <Text style={styles.studentName} numberOfLines={1}>
                  {student.name} 👋
                </Text>
                <View style={styles.metaPills}>
                  <View style={styles.glassPill}>
                    <Feather name="award" size={11} color="#E0E7FF" />
                    <Text style={styles.glassPillText}>
                      Class {student.class || '—'}{student.section ? ` (${student.section})` : ''}
                    </Text>
                  </View>
                  <View style={styles.glassPill}>
                    <Feather name="hash" size={11} color="#E0E7FF" />
                    <Text style={styles.glassPillText}>Roll No: {student.rollNumber || '—'}</Text>
                  </View>
                </View>
              </View>

              <View style={styles.sessionPill}>
                <Text style={styles.sessionTop}>Academic Session</Text>
                <Text style={styles.sessionYear}>{academicSession}</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        {/* ─── MAIN CONTENT CONTAINER ─── */}
        <View style={styles.container}>
          {/* ─── FLOATING SUMMARY CARD ─── */}
          <View style={styles.summaryCard}>
            {loading && !dashboard ? (
              <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                <ActivityIndicator color="#4F46E5" />
              </View>
            ) : (
              <>
                <View style={styles.summaryCols}>
                  {/* Attendance % */}
                  <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/attendance')} activeOpacity={0.8}>
                    <View style={[styles.metricCircle, { backgroundColor: '#10B981' }]}>
                      <Feather name="calendar" size={18} color="#FFFFFF" />
                    </View>
                    <Text style={styles.metricValue}>
                      {attendancePct !== null ? `${attendancePct}%` : '—'}
                    </Text>
                    <Text style={styles.metricLabel}>Attendance</Text>
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${Math.min(100, Math.max(8, attendancePct ?? 0))}%`, backgroundColor: '#10B981' },
                        ]}
                      />
                    </View>
                  </TouchableOpacity>

                  <View style={styles.colDivider} />

                  {/* Total Classes */}
                  <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/attendance')} activeOpacity={0.8}>
                    <View style={[styles.metricCircle, { backgroundColor: '#7C3AED' }]}>
                      <Feather name="users" size={18} color="#FFFFFF" />
                    </View>
                    <Text style={styles.metricValue}>
                      {totalClasses !== null ? String(totalClasses) : '—'}
                    </Text>
                    <Text style={styles.metricLabel}>Total Classes</Text>
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: totalClasses && totalClasses > 0 ? '72%' : '12%', backgroundColor: '#7C3AED' },
                        ]}
                      />
                    </View>
                  </TouchableOpacity>

                  <View style={styles.colDivider} />

                  {/* Overall Performance */}
                  <TouchableOpacity style={styles.summaryCol} onPress={() => openRoute('/student/results')} activeOpacity={0.8}>
                    <View style={[styles.metricCircle, { backgroundColor: '#F59E0B' }]}>
                      <Feather name="star" size={18} color="#FFFFFF" />
                    </View>
                    <Text style={styles.metricValue}>
                      {performancePct !== null ? `${performancePct}%` : '—'}
                    </Text>
                    <Text style={styles.metricLabel}>Performance</Text>
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${Math.min(100, Math.max(8, performancePct ?? 0))}%`, backgroundColor: '#F59E0B' },
                        ]}
                      />
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Upcoming Exams + Fee Status Strip */}
                <View style={styles.summaryStrip}>
                  <TouchableOpacity
                    style={[styles.stripChip, { backgroundColor: '#EEF2FF' }]}
                    onPress={() => openRoute('/student/exam-schedule')}
                  >
                    <Feather name="clock" size={13} color="#4338CA" />
                    <Text style={[styles.stripText, { color: '#3730A3' }]}>
                      {upcomingCount} Upcoming Exam{upcomingCount === 1 ? '' : 's'}
                    </Text>
                  </TouchableOpacity>

                  {perms.allowViewFees !== false && summary.feeStatus && (
                    <TouchableOpacity
                      style={[
                        styles.stripChip,
                        { backgroundColor: (summary.feeStatus === 'fully_paid' || summary.feeStatus === 'PAID') ? '#DCFCE7' : '#FEF3C7' },
                      ]}
                      onPress={() => openRoute('/student/fees')}
                    >
                      <Feather
                        name={(summary.feeStatus === 'fully_paid' || summary.feeStatus === 'PAID') ? 'check-circle' : 'alert-circle'}
                        size={13}
                        color={(summary.feeStatus === 'fully_paid' || summary.feeStatus === 'PAID') ? '#047857' : '#B45309'}
                      />
                      <Text
                        style={[
                          styles.stripText,
                          { color: (summary.feeStatus === 'fully_paid' || summary.feeStatus === 'PAID') ? '#065F46' : '#92400E' },
                        ]}
                      >
                        {(summary.feeStatus === 'fully_paid' || summary.feeStatus === 'PAID')
                          ? 'Fees Paid'
                          : `Pending ${formatRupees(summary.pendingFees)}`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}
          </View>

          {errorMsg && (
            <View style={styles.errorBox}>
              <Feather name="wifi-off" size={16} color="#B91C1C" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          {/* ─── MY FEATURES (GLOSSY 4-COLUMN GRID) ─── */}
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
              <TouchableOpacity
                key={item.key}
                style={[styles.featureTile, { backgroundColor: item.bottomBg }]}
                onPress={() => openRoute(item.route)}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={item.topColors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.featureTop}
                >
                  <Feather name={item.icon} size={23} color="#FFFFFF" />
                  {item.locked && (
                    <View style={styles.lockDot}>
                      <Feather name="lock" size={9} color="#FFFFFF" />
                    </View>
                  )}
                </LinearGradient>
                <View style={styles.featureBottom}>
                  <Text style={styles.featureLabel} numberOfLines={2}>
                    {item.label}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          {/* ─── UPCOMING EVENTS / EXAMINATIONS ─── */}
          <View style={styles.upcomingCard}>
            <View style={[styles.sectionHeader, { marginTop: 0, marginBottom: 12 }]}>
              <View style={styles.sectionTitleRow}>
                <View style={styles.upcomingIconBadge}>
                  <Feather name="calendar" size={15} color="#FFFFFF" />
                </View>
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
                <Text style={styles.emptyEventText}>No upcoming examinations scheduled yet.</Text>
              </View>
            ) : (
              upcomingExams.slice(0, 2).map((exam: any) => {
                const { month, day } = parseMonthDay(exam.date);
                return (
                  <TouchableOpacity
                    key={exam.id}
                    style={styles.eventItem}
                    onPress={() => openRoute('/student/exam-schedule')}
                    activeOpacity={0.82}
                  >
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
                    <View style={styles.eventChevron}>
                      <Feather name="chevron-right" size={16} color="#FFFFFF" />
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {/* ─── QUICK ACTIONS (4 PASTEL CARDS) ─── */}
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <View style={styles.accentBar} />
              <Text style={styles.sectionTitle}>Quick Actions</Text>
            </View>
          </View>

          <View style={styles.quickGrid}>
            {quickActions.map((qa) => (
              <TouchableOpacity
                key={qa.label}
                style={[styles.quickCard, { backgroundColor: qa.bg }]}
                onPress={() => openRoute(qa.route)}
                activeOpacity={0.82}
              >
                <View style={[styles.quickCircle, { backgroundColor: qa.circleBg }]}>
                  <Feather name={qa.icon} size={17} color="#FFFFFF" />
                </View>
                <Text style={styles.quickLabel} numberOfLines={2}>
                  {qa.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ─── MOTIVATIONAL BANNER ─── */}
          <LinearGradient
            colors={['#0F2B8C', '#1D4ED8', '#2563EB']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.quoteBanner}
          >
            <View style={styles.trophyWrap}>
              <Feather name="award" size={26} color="#FDE047" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.quoteLine1}>“Dream Big, Learn Well,</Text>
              <Text style={styles.quoteLine2}>Achieve More!”</Text>
            </View>
            <Feather name="send" size={26} color="rgba(255,255,255,0.75)" />
          </LinearGradient>
        </View>
      </ScrollView>

      <StudentBottomNav active="home" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 46,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  heroInner: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
  },
  schoolBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 3,
  },
  schoolLogo: { width: 38, height: 38 },
  logoDivider: { width: 1.5, height: 34, backgroundColor: 'rgba(255,255,255,0.35)' },
  schoolName: { fontSize: 13, fontWeight: '900', color: '#FFFFFF', lineHeight: 16, letterSpacing: 0.2 },
  schoolAddr: { fontSize: 10.5, color: 'rgba(255,255,255,0.82)', marginTop: 2 },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  notifBadgeText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 18,
  },
  avatarRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.85)',
    overflow: 'hidden',
    backgroundColor: '#3B82F6',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 22, fontWeight: '900', color: '#FFFFFF' },
  helloLabel: { fontSize: 13, color: 'rgba(255,255,255,0.86)', fontWeight: '500' },
  studentName: { fontSize: 21, fontWeight: '900', color: '#FFFFFF', marginTop: 1 },
  metaPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.28)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  glassPillText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  sessionPill: {
    backgroundColor: 'rgba(15,23,42,0.34)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: 'center',
  },
  sessionTop: { fontSize: 9.5, color: '#E0E7FF', fontWeight: '600' },
  sessionYear: { fontSize: 13.5, fontWeight: '900', color: '#FFFFFF', marginTop: 1 },
  container: {
    paddingHorizontal: 16,
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingVertical: 16,
    paddingHorizontal: 10,
    marginTop: -28,
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 8,
  },
  summaryCols: { flexDirection: 'row', alignItems: 'center' },
  summaryCol: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  colDivider: { width: 1, height: 64, backgroundColor: '#E2E8F0' },
  metricCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  metricValue: { fontSize: 20, fontWeight: '900', color: '#0F172A' },
  metricLabel: { fontSize: 11.5, fontWeight: '600', color: '#475569', marginTop: 2, textAlign: 'center' },
  progressTrack: {
    width: '82%',
    height: 5,
    borderRadius: 99,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
    marginTop: 7,
  },
  progressFill: { height: '100%', borderRadius: 99 },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
  },
  stripChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  stripText: { fontSize: 12, fontWeight: '700' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEE2E2',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  errorText: { flex: 1, fontSize: 12.5, color: '#991B1B', fontWeight: '600' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 12,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accentBar: { width: 4, height: 18, borderRadius: 4, backgroundColor: '#4F46E5' },
  sectionTitle: { fontSize: 17, fontWeight: '900', color: '#0F172A' },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewAllText: { fontSize: 12, fontWeight: '800', color: '#4F46E5' },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  featureTile: {
    width: '23.4%',
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.09,
    shadowRadius: 8,
    elevation: 4,
  },
  featureTop: {
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  lockDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureBottom: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  featureLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    lineHeight: 14,
  },
  upcomingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    marginTop: 18,
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  upcomingIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#6D28D9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F5F3FF',
    borderRadius: 16,
    padding: 10,
    marginTop: 8,
  },
  dateBox: {
    width: 54,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateMonth: { fontSize: 10.5, fontWeight: '800', color: '#E0E7FF' },
  dateDay: { fontSize: 20, fontWeight: '900', color: '#FFFFFF', lineHeight: 22 },
  eventTitle: { fontSize: 15, fontWeight: '800', color: '#1E1B4B' },
  eventMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  eventMeta: { fontSize: 11.5, color: '#475569', fontWeight: '600' },
  eventChevron: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#4F46E5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyEventBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 12,
  },
  emptyEventText: { fontSize: 13, color: '#475569', fontWeight: '600' },
  quickGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickCard: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  quickCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  quickLabel: { fontSize: 11, fontWeight: '800', color: '#0F172A', textAlign: 'center', lineHeight: 14 },
  quoteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 20,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginTop: 18,
  },
  trophyWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quoteLine1: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF', fontStyle: 'italic' },
  quoteLine2: { fontSize: 16, fontWeight: '900', color: '#FDE047', fontStyle: 'italic', marginTop: 2 },
});
