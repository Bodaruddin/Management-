import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const DEFAULT_PERIOD_SLOTS: Record<number, { start: string; end: string }> = {
  1: { start: '09:00 AM', end: '09:45 AM' },
  2: { start: '09:45 AM', end: '10:30 AM' },
  3: { start: '10:30 AM', end: '11:15 AM' },
  4: { start: '11:30 AM', end: '12:15 PM' },
  5: { start: '12:15 PM', end: '01:00 PM' },
  6: { start: '01:30 PM', end: '02:15 PM' },
  7: { start: '02:15 PM', end: '03:00 PM' },
  8: { start: '03:00 PM', end: '03:45 PM' },
};

interface RoutineItem {
  id: string;
  className: string;
  dayOfWeek: string;
  period: number;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
  roomNo?: string;
  createdBy?: string;
  createdById?: string;
  createdByRole?: 'admin' | 'teacher';
  createdAt?: string;
}

interface StaffTeacherItem {
  id: string;
  name: string;
  subject: string;
  username?: string;
  manageClassRoutine?: boolean;
}

interface CachedRoutineSnapshot {
  userKey: string;
  canManage: boolean;
  routine: RoutineItem[];
  classes: string[];
  subjects: string[];
  teachers: StaffTeacherItem[];
}

let cachedSnapshot: CachedRoutineSnapshot | null = null;

function normalizeClassKey(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export default function ClassRoutineManagerScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const {
    classes: appClasses,
    subjects: appSubjects,
    teachers: appTeachers,
    refreshTeachers,
    setTeacherClassRoutinePermission,
  } = useApp();

  const isAdmin = user?.role === 'admin';
  const isTeacher = user?.role === 'teacher';
  const userKey = user ? `${user.role}:${String(user.id ?? '')}` : '';
  const warm = userKey && cachedSnapshot?.userKey === userKey ? cachedSnapshot : null;

  const currentTeacher = useMemo(
    () => appTeachers.find((t) => String(t.id) === String(user?.id)),
    [appTeachers, user?.id],
  );

  const [loading, setLoading] = useState(!warm);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'timetable' | 'permissions'>('timetable');
  const [canManage, setCanManage] = useState<boolean>(
    warm
      ? warm.canManage
      : isAdmin || currentTeacher?.permissions?.manageClassRoutine === true || user?.permissions?.manageClassRoutine === true,
  );
  const [routine, setRoutine] = useState<RoutineItem[]>(warm?.routine ?? []);
  const [serverClasses, setServerClasses] = useState<string[]>(warm?.classes ?? []);
  const [serverSubjects, setServerSubjects] = useState<string[]>(warm?.subjects ?? []);
  const [serverTeachers, setServerTeachers] = useState<StaffTeacherItem[]>(warm?.teachers ?? []);

  // Form state
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const idx = new Date().getDay();
    return idx >= 1 && idx <= 6 ? DAYS[idx - 1] : 'Monday';
  });
  const [period, setPeriod] = useState<number>(1);
  const [startTime, setStartTime] = useState(DEFAULT_PERIOD_SLOTS[1].start);
  const [endTime, setEndTime] = useState(DEFAULT_PERIOD_SLOTS[1].end);
  const [subject, setSubject] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Timetable viewer filters
  const [viewClass, setViewClass] = useState<string>('ALL');
  const [viewDay, setViewDay] = useState<string>(() => {
    const idx = new Date().getDay();
    return idx >= 1 && idx <= 6 ? DAYS[idx - 1] : 'Monday';
  });

  const classOptions = useMemo(
    () =>
      Array.from(
        new Set([...serverClasses, ...appClasses].map((c) => String(c).trim()).filter(Boolean)),
      ),
    [serverClasses, appClasses],
  );

  const subjectOptions = useMemo(
    () =>
      Array.from(
        new Set([...serverSubjects, ...appSubjects].map((s) => String(s).trim()).filter(Boolean)),
      ).slice(0, 14),
    [serverSubjects, appSubjects],
  );

  const teacherOptions = useMemo(() => {
    if (serverTeachers.length > 0) return serverTeachers;
    return appTeachers.map((t) => ({
      id: String(t.id),
      name: t.name,
      subject: t.subject,
      username: t.username,
      manageClassRoutine: t.permissions?.manageClassRoutine === true,
    }));
  }, [serverTeachers, appTeachers]);

  useEffect(() => {
    if (!selectedClass && classOptions.length > 0) {
      setSelectedClass(classOptions[0]);
    }
  }, [classOptions, selectedClass]);

  useEffect(() => {
    if (isTeacher) {
      if (!teacherName && (currentTeacher?.name || user?.name)) {
        setTeacherName(currentTeacher?.name || user?.name || '');
      }
      if (!subject && currentTeacher?.subject) {
        setSubject(currentTeacher.subject);
      }
    }
  }, [isTeacher, currentTeacher?.name, currentTeacher?.subject, user?.name, teacherName, subject]);

  const loadRoutine = useCallback(
    async (isRefresh = false, silent = false) => {
      if (!isAdmin && !isTeacher) {
        cachedSnapshot = null;
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else if (!silent) setLoading(true);
      try {
        const res = await authenticatedFetch('/staff/student-portal/routine', { method: 'GET' });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data) {
          const nextCanManage = Boolean(data.canManage);
          const nextRoutine: RoutineItem[] = Array.isArray(data.routine) ? data.routine : [];
          const nextClasses: string[] = Array.isArray(data.classes) ? data.classes.map(String) : [];
          const nextSubjects: string[] = Array.isArray(data.subjects) ? data.subjects.map(String) : [];
          const nextTeachers: StaffTeacherItem[] = Array.isArray(data.teachers) ? data.teachers : [];

          setCanManage(nextCanManage);
          setRoutine(nextRoutine);
          setServerClasses(nextClasses);
          setServerSubjects(nextSubjects);
          setServerTeachers(nextTeachers);

          if (data.teacherName && !teacherName) setTeacherName(String(data.teacherName));
          if (data.teacherSubject && !subject) setSubject(String(data.teacherSubject));

          if (userKey) {
            cachedSnapshot = {
              userKey,
              canManage: nextCanManage,
              routine: nextRoutine,
              classes: nextClasses,
              subjects: nextSubjects,
              teachers: nextTeachers,
            };
          }
        } else if (res.status === 403) {
          setCanManage(false);
          setRoutine([]);
        } else if (!silent) {
          Alert.alert('Load Error', data?.error || 'Could not load class routine.');
        }
      } catch (err: any) {
        if (!silent) {
          Alert.alert('Load Error', err?.message || 'Unable to connect to the server.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [authenticatedFetch, isAdmin, isTeacher, subject, teacherName, userKey],
  );

  useFocusEffect(
    useCallback(() => {
      if (isAdmin || isTeacher) {
        void refreshTeachers().catch(() => undefined);
        void loadRoutine(false, Boolean(warm));
      } else {
        cachedSnapshot = null;
        setLoading(false);
      }
    }, [isAdmin, isTeacher, loadRoutine, refreshTeachers]),
  );

  const handleSelectPeriod = (p: number) => {
    setPeriod(p);
    const slot = DEFAULT_PERIOD_SLOTS[p];
    if (slot) {
      setStartTime(slot.start);
      setEndTime(slot.end);
    }
  };

  const handleAddEntry = async () => {
    if (!canManage) {
      Alert.alert('Permission Required', 'Admin permission is required to add class routine periods.');
      return;
    }
    const cleanClass = selectedClass.trim();
    const cleanSubject = subject.trim();
    const cleanStart = startTime.trim();
    const cleanEnd = endTime.trim();
    if (!cleanClass) {
      Alert.alert('Select Class', 'Please choose a class for this routine period.');
      return;
    }
    if (!cleanSubject) {
      Alert.alert('Subject Required', 'Please enter or select a subject name.');
      return;
    }
    if (!cleanStart) {
      Alert.alert('Start Time Required', 'Please enter the period start time (e.g. 09:00 AM).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authenticatedFetch('/staff/student-portal/routine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          className: cleanClass,
          dayOfWeek: selectedDay,
          period,
          startTime: cleanStart,
          endTime: cleanEnd,
          subject: cleanSubject,
          teacherName: teacherName.trim(),
          roomNo: roomNo.trim(),
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || data?.error || 'Could not add routine period.');
      }

      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }

      const created: RoutineItem | null = data?.entry ?? null;
      if (created) {
        setRoutine((prev) => {
          const next = [...prev, created];
          if (cachedSnapshot && cachedSnapshot.userKey === userKey) {
            cachedSnapshot = { ...cachedSnapshot, routine: next };
          }
          return next;
        });
      } else {
        void loadRoutine(false, true);
      }

      // Advance period for fast consecutive entry & sync viewer to what was just added
      const nextPeriod = period < 8 ? period + 1 : 1;
      handleSelectPeriod(nextPeriod);
      if (!isTeacher) setSubject('');
      setRoomNo('');
      setViewClass(cleanClass);
      setViewDay(selectedDay);
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not add routine period.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEntry = (entry: RoutineItem) => {
    Alert.alert(
      'Remove Period',
      `Delete ${entry.className} • ${entry.dayOfWeek} P${entry.period} (${entry.subject})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(entry.id);
            try {
              const res = await authenticatedFetch(`/staff/student-portal/routine/${encodeURIComponent(entry.id)}`, {
                method: 'DELETE',
              });
              const data: any = await res.json().catch(() => null);
              if (!res.ok) {
                throw new Error(data?.message || data?.error || 'Could not delete routine period.');
              }
              setRoutine((prev) => {
                const next = prev.filter((item) => item.id !== entry.id);
                if (cachedSnapshot && cachedSnapshot.userKey === userKey) {
                  cachedSnapshot = { ...cachedSnapshot, routine: next };
                }
                return next;
              });
            } catch (err: any) {
              Alert.alert('Delete Failed', err?.message || 'Could not remove routine period.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  };

  const handleToggleTeacherPermission = async (teacherId: string, enabled: boolean) => {
    const prevTeachers = serverTeachers;
    setServerTeachers((list) =>
      list.map((t) => (t.id === teacherId ? { ...t, manageClassRoutine: enabled } : t)),
    );
    try {
      await setTeacherClassRoutinePermission(teacherId, enabled);
      if (Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
      if (cachedSnapshot && cachedSnapshot.userKey === userKey) {
        cachedSnapshot = {
          ...cachedSnapshot,
          teachers: cachedSnapshot.teachers.map((t) =>
            t.id === teacherId ? { ...t, manageClassRoutine: enabled } : t,
          ),
        };
      }
    } catch (err: any) {
      setServerTeachers(prevTeachers);
      Alert.alert('Update Failed', err?.message || 'Could not update teacher class routine permission.');
    }
  };

  const permittedTeacherCount = useMemo(
    () => teacherOptions.filter((t) => Boolean(t.manageClassRoutine)).length,
    [teacherOptions],
  );

  const dayCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of DAYS) counts[d] = 0;
    const classKey = normalizeClassKey(viewClass);
    for (const item of routine) {
      if (viewClass !== 'ALL' && normalizeClassKey(item.className) !== classKey) continue;
      const dayMatch = DAYS.find((d) => d.toLowerCase() === String(item.dayOfWeek).toLowerCase());
      if (dayMatch) counts[dayMatch] += 1;
    }
    return counts;
  }, [routine, viewClass]);

  const filteredRoutine = useMemo(() => {
    const classKey = normalizeClassKey(viewClass);
    return routine
      .filter((item) => {
        if (viewClass !== 'ALL' && normalizeClassKey(item.className) !== classKey) return false;
        return String(item.dayOfWeek).toLowerCase() === viewDay.toLowerCase();
      })
      .sort((a, b) => {
        if (a.className !== b.className && viewClass === 'ALL') {
          return a.className.localeCompare(b.className);
        }
        return a.period - b.period;
      });
  }, [routine, viewClass, viewDay]);

  if (!isAdmin && !isTeacher) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Feather name="shield-off" size={44} color={colors.destructive} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Staff Access Required</Text>
        <TouchableOpacity style={styles.backFallbackBtn} onPress={() => router.back()}>
          <Text style={styles.backFallbackBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={['#0C4A6E', '#0891B2', '#2563EB']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Class Routine</Text>
            <Text style={styles.headerSub}>
              {isAdmin
                ? 'Create class timetables & control teacher routine access'
                : 'Add & view class timetable periods for students'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => void loadRoutine(true)}
            accessibilityRole="button"
            accessibilityLabel="Refresh class routine"
          >
            <Feather name="refresh-cw" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {isAdmin && (
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabPill, activeTab === 'timetable' && styles.tabPillActive]}
              onPress={() => setActiveTab('timetable')}
            >
              <Feather
                name="clock"
                size={14}
                color={activeTab === 'timetable' ? '#0C4A6E' : '#E0F2FE'}
              />
              <Text style={[styles.tabPillText, activeTab === 'timetable' && styles.tabPillTextActive]}>
                Timetable ({routine.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabPill, activeTab === 'permissions' && styles.tabPillActive]}
              onPress={() => setActiveTab('permissions')}
            >
              <Feather
                name="shield"
                size={14}
                color={activeTab === 'permissions' ? '#0C4A6E' : '#E0F2FE'}
              />
              <Text style={[styles.tabPillText, activeTab === 'permissions' && styles.tabPillTextActive]}>
                Teacher Access ({permittedTeacherCount}/{teacherOptions.length})
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </LinearGradient>

      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadRoutine(true)} />}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#0891B2" style={{ marginTop: 48 }} />
        ) : !canManage && isTeacher ? (
          <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.lockedIconBox}>
              <Feather name="lock" size={32} color="#0891B2" />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>Admin Permission Required</Text>
            <Text style={[styles.lockedDesc, { color: colors.mutedForeground }]}>
              You currently do not have permission to add or manage Class Routine. Please ask the school administrator to enable{' '}
              <Text style={{ fontWeight: '700', color: colors.text }}>Add &amp; Manage Class Routine</Text>{' '}
              for your account.
            </Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void loadRoutine(true)}>
              <Feather name="refresh-cw" size={15} color="#0891B2" />
              <Text style={styles.retryBtnText}>Check Permission Again</Text>
            </TouchableOpacity>
          </View>
        ) : isAdmin && activeTab === 'permissions' ? (
          <View style={styles.section}>
            <View style={styles.infoBanner}>
              <Feather name="shield" size={18} color="#0E7490" />
              <Text style={styles.infoBannerText}>
                Grant permission to teachers below so they can add class routine periods from their Teacher Panel. All added routines appear immediately in the Student Panel.
              </Text>
            </View>
            {teacherOptions.length === 0 ? (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
                  No teachers found. Add teachers first from the Teachers tab.
                </Text>
              </View>
            ) : (
              teacherOptions.map((t) => (
                <View
                  key={t.id}
                  style={[styles.card, styles.permCardRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={styles.permAvatar}>
                    <Feather name="clock" size={18} color="#0891B2" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.permName, { color: colors.text }]}>{t.name}</Text>
                    <Text style={[styles.permSub, { color: colors.mutedForeground }]}>
                      {t.subject || 'Teacher'} • {t.manageClassRoutine ? 'Can add class routine' : 'Access disabled'}
                    </Text>
                  </View>
                  <Switch
                    value={Boolean(t.manageClassRoutine)}
                    onValueChange={(val) => void handleToggleTeacherPermission(t.id, val)}
                    trackColor={{ false: '#CBD5E1', true: '#0891B2' }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              ))
            )}
          </View>
        ) : (
          <>
            {/* Add Routine Period Form */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderIcon}>
                  <Feather name="plus-circle" size={18} color="#0891B2" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Add Class Routine Period</Text>
                  <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
                    Students of the selected class will see this period in their Class Routine
                  </Text>
                </View>
              </View>

              <Text style={[styles.label, { color: colors.mutedForeground }]}>Select Class *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {classOptions.map((cls) => {
                  const active = selectedClass === cls;
                  return (
                    <TouchableOpacity
                      key={cls}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? '#0891B2' : colors.muted, borderColor: active ? '#0891B2' : colors.border },
                      ]}
                      onPress={() => setSelectedClass(cls)}
                    >
                      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>{cls}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Day of Week *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {DAYS.map((d) => {
                  const active = selectedDay === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? '#2563EB' : colors.muted, borderColor: active ? '#2563EB' : colors.border },
                      ]}
                      onPress={() => setSelectedDay(d)}
                    >
                      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>{d.slice(0, 3)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Period *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => {
                  const active = period === p;
                  return (
                    <TouchableOpacity
                      key={p}
                      style={[
                        styles.periodChip,
                        { backgroundColor: active ? '#4F46E5' : colors.muted, borderColor: active ? '#4F46E5' : colors.border },
                      ]}
                      onPress={() => handleSelectPeriod(p)}
                    >
                      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>P{p}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Subject *</Text>
              <TextInput
                style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                value={subject}
                onChangeText={setSubject}
                placeholder="e.g. Mathematics, Science, English"
                placeholderTextColor={colors.mutedForeground}
              />
              {subjectOptions.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
                  {subjectOptions.map((sub) => (
                    <TouchableOpacity
                      key={sub}
                      style={[
                        styles.miniChip,
                        {
                          backgroundColor: subject.toLowerCase() === sub.toLowerCase() ? '#E0F2FE' : colors.background,
                          borderColor: subject.toLowerCase() === sub.toLowerCase() ? '#0891B2' : colors.border,
                        },
                      ]}
                      onPress={() => setSubject(sub)}
                    >
                      <Text style={[styles.miniChipText, { color: subject.toLowerCase() === sub.toLowerCase() ? '#0E7490' : colors.mutedForeground }]}>
                        {sub}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Start Time *</Text>
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                    value={startTime}
                    onChangeText={setStartTime}
                    placeholder="09:00 AM"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>End Time</Text>
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                    value={endTime}
                    onChangeText={setEndTime}
                    placeholder="09:45 AM"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1.4 }}>
                  <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Teacher Name</Text>
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                    value={teacherName}
                    onChangeText={setTeacherName}
                    placeholder="Subject Teacher"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 0.9 }}>
                  <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Room No.</Text>
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                    value={roomNo}
                    onChangeText={setRoomNo}
                    placeholder="e.g. 102"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
              </View>

              {isAdmin && teacherOptions.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
                  {teacherOptions.slice(0, 12).map((t) => (
                    <TouchableOpacity
                      key={`pick-${t.id}`}
                      style={[
                        styles.miniChip,
                        {
                          backgroundColor: teacherName === t.name ? '#EEF2FF' : colors.background,
                          borderColor: teacherName === t.name ? '#4F46E5' : colors.border,
                        },
                      ]}
                      onPress={() => setTeacherName(t.name)}
                    >
                      <Text style={[styles.miniChipText, { color: teacherName === t.name ? '#4338CA' : colors.mutedForeground }]}>
                        {t.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <TouchableOpacity
                style={[styles.submitBtnWrap, submitting && { opacity: 0.7 }]}
                onPress={() => void handleAddEntry()}
                disabled={submitting}
                activeOpacity={0.86}
              >
                <LinearGradient
                  colors={['#0891B2', '#2563EB']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.submitBtn}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <>
                      <Feather name="plus" size={17} color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>Add to Class Routine</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>

            {/* Saved Routine Schedule */}
            <View style={styles.listSectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Published Schedule ({filteredRoutine.length})
              </Text>
              <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
                Visible to students in their Class Routine tab
              </Text>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {['ALL', ...classOptions].map((cls) => {
                const active = viewClass === cls;
                return (
                  <TouchableOpacity
                    key={`filter-${cls}`}
                    style={[
                      styles.chip,
                      { backgroundColor: active ? '#0F172A' : colors.card, borderColor: active ? '#0F172A' : colors.border },
                    ]}
                    onPress={() => setViewClass(cls)}
                  >
                    <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {DAYS.map((d) => {
                const active = viewDay === d;
                const count = dayCounts[d] ?? 0;
                return (
                  <TouchableOpacity
                    key={`vday-${d}`}
                    style={[
                      styles.chip,
                      { backgroundColor: active ? '#4F46E5' : colors.card, borderColor: active ? '#4F46E5' : colors.border },
                    ]}
                    onPress={() => setViewDay(d)}
                  >
                    <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>
                      {d.slice(0, 3)}{count > 0 ? ` (${count})` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {filteredRoutine.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="calendar" size={30} color="#0891B2" />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Periods for {viewDay}
                </Text>
                <Text style={[styles.mutedText, { color: colors.mutedForeground, textAlign: 'center' }]}>
                  Add periods using the form above and students will see them immediately.
                </Text>
              </View>
            ) : (
              filteredRoutine.map((item) => {
                const canDelete =
                  isAdmin || (Boolean(item.createdById) && String(item.createdById) === String(user?.id));
                return (
                  <View
                    key={item.id}
                    style={[styles.routineCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <View style={styles.periodBadge}>
                      <Text style={styles.periodBadgeText}>P{item.period}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.routineTopRow}>
                        <Text style={[styles.routineSubject, { color: colors.text }]} numberOfLines={1}>
                          {item.subject}
                        </Text>
                        <View style={styles.classTag}>
                          <Text style={styles.classTagText}>{item.className}</Text>
                        </View>
                      </View>
                      <Text style={[styles.routineMeta, { color: colors.mutedForeground }]}>
                        {item.teacherName || 'Subject Teacher'}
                        {item.roomNo ? ` • Room ${item.roomNo}` : ''}
                      </Text>
                      <View style={styles.routineBottomRow}>
                        <View style={styles.timePill}>
                          <Feather name="clock" size={11} color="#0369A1" />
                          <Text style={styles.timePillText}>
                            {item.startTime}{item.endTime ? ` – ${item.endTime}` : ''}
                          </Text>
                        </View>
                        {item.createdBy ? (
                          <Text style={[styles.addedByText, { color: colors.mutedForeground }]}>
                            By {item.createdBy}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    {canDelete && (
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => handleDeleteEntry(item)}
                        disabled={deletingId === item.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${item.subject}`}
                      >
                        {deletingId === item.id ? (
                          <ActivityIndicator size="small" color="#DC2626" />
                        ) : (
                          <Feather name="trash-2" size={16} color="#DC2626" />
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  header: { paddingHorizontal: 16, paddingBottom: 16, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900', letterSpacing: -0.3 },
  headerSub: { color: 'rgba(224,242,254,0.9)', fontSize: 12, marginTop: 2 },
  tabRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  tabPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  tabPillActive: { backgroundColor: '#FFFFFF' },
  tabPillText: { color: '#E0F2FE', fontSize: 12.5, fontWeight: '800' },
  tabPillTextActive: { color: '#0C4A6E' },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 36 },
  section: { gap: 10 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  cardHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#ECFEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  sectionSub: { fontSize: 12, marginTop: 2 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  periodChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 12, borderWidth: 1, minWidth: 44, alignItems: 'center' },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  miniChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  miniChipText: { fontSize: 11.5, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  twoCol: { flexDirection: 'row', gap: 10 },
  submitBtnWrap: { marginTop: 16, borderRadius: 14, overflow: 'hidden' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14 },
  submitBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  listSectionHeader: { marginTop: 4 },
  infoBanner: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#ECFEFF',
    borderColor: '#A5F3FC',
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    alignItems: 'flex-start',
  },
  infoBannerText: { flex: 1, fontSize: 12.5, color: '#155E75', lineHeight: 18, fontWeight: '600' },
  permCardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  permAvatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0891B218',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permName: { fontSize: 14.5, fontWeight: '800' },
  permSub: { fontSize: 12, marginTop: 2 },
  lockedCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 26,
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
  },
  lockedIconBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#ECFEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedDesc: { fontSize: 13.5, textAlign: 'center', lineHeight: 20 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#ECFEFF',
    borderColor: '#A5F3FC',
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 4,
  },
  retryBtnText: { color: '#0E7490', fontSize: 13, fontWeight: '800' },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 26, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 16.5, fontWeight: '800' },
  mutedText: { fontSize: 13, lineHeight: 19 },
  routineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
  },
  periodBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodBadgeText: { fontSize: 14.5, fontWeight: '900', color: '#4338CA' },
  routineTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  routineSubject: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
  classTag: { backgroundColor: '#ECFEFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  classTagText: { fontSize: 11, fontWeight: '800', color: '#0E7490' },
  routineMeta: { fontSize: 12.5, marginTop: 2 },
  routineBottomRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  timePillText: { fontSize: 11.5, fontWeight: '800', color: '#0369A1' },
  addedByText: { fontSize: 11, fontWeight: '600' },
  deleteBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backFallbackBtn: { backgroundColor: '#0891B2', paddingHorizontal: 20, paddingVertical: 11, borderRadius: 12 },
  backFallbackBtnText: { color: '#FFFFFF', fontWeight: '800' },
});
