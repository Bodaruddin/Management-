import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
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

type TaskType = 'assignment' | 'task' | 'homework';

interface AssignmentItem {
  id: string;
  title: string;
  subject: string;
  className: string;
  instructions: string;
  dueDate: string;
  attachmentUrl?: string;
  allowSubmission: boolean;
  taskType?: TaskType;
  createdBy: string;
  createdById?: string;
  createdByRole?: 'admin' | 'teacher';
  createdAt: string;
  submissionCount?: number;
}

interface SubmissionItem {
  id: string;
  homeworkId: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  answerText: string;
  attachmentUrl?: string;
  submittedAt: string;
  status: 'submitted' | 'reviewed';
  remarks?: string;
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatIsoDate(d);
}

function formatDateLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const TASK_TYPE_OPTIONS: Array<{
  key: TaskType;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  bg: string;
  fg: string;
}> = [
  { key: 'assignment', label: 'Assignment', icon: 'clipboard', bg: '#EDE9FE', fg: '#6D28D9' },
  { key: 'task', label: 'Task', icon: 'check-circle', bg: '#FEF3C7', fg: '#B45309' },
  { key: 'homework', label: 'Homework', icon: 'edit-3', bg: '#E0F2FE', fg: '#0369A1' },
];

export default function TeacherAssignmentsScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const { classes: appClasses, subjects: appSubjects, teachers, refreshTeachers } = useApp();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [canAssign, setCanAssign] = useState<boolean>(
    user?.role === 'admin' || user?.permissions?.giveAssignment === true,
  );
  const [serverClasses, setServerClasses] = useState<string[]>([]);
  const [serverSubjects, setServerSubjects] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);

  // Creation form state
  const [taskType, setTaskType] = useState<TaskType>('assignment');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [className, setClassName] = useState('ALL');
  const [dueDate, setDueDate] = useState(addDaysIso(3));
  const [instructions, setInstructions] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [allowSubmission, setAllowSubmission] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // List filters
  const [listScope, setListScope] = useState<'mine' | 'all'>('mine');
  const [classFilter, setClassFilter] = useState('ALL');

  // Submissions viewer modal
  const [submissionsTarget, setSubmissionsTarget] = useState<AssignmentItem | null>(null);
  const [submissionsList, setSubmissionsList] = useState<SubmissionItem[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);

  const currentTeacher = useMemo(
    () => teachers.find((t) => String(t.id) === String(user?.id)),
    [teachers, user?.id],
  );

  const classOptions = useMemo(() => {
    const merged = Array.from(
      new Set([...serverClasses, ...appClasses].map((c) => String(c).trim()).filter(Boolean)),
    );
    return ['ALL', ...merged];
  }, [serverClasses, appClasses]);

  const subjectOptions = useMemo(() => {
    const merged = Array.from(
      new Set([...serverSubjects, ...appSubjects].map((s) => String(s).trim()).filter(Boolean)),
    );
    return merged.slice(0, 14);
  }, [serverSubjects, appSubjects]);

  const loadAssignments = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await authenticatedFetch('/staff/student-portal/homework', { method: 'GET' });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data) {
        setCanAssign(Boolean(data.canAssign));
        setAssignments(Array.isArray(data.homework) ? data.homework : []);
        if (Array.isArray(data.classes)) setServerClasses(data.classes.map(String));
        if (Array.isArray(data.subjects)) setServerSubjects(data.subjects.map(String));
        if (data.teacherSubject) {
          setSubject((prev) => (prev ? prev : String(data.teacherSubject)));
        }
      } else if (res.status === 403) {
        setCanAssign(false);
        setAssignments([]);
      }
    } catch {
      if (user?.role !== 'admin') {
        setCanAssign(
          currentTeacher?.permissions?.giveAssignment === true ||
            user?.permissions?.giveAssignment === true,
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [
    authenticatedFetch,
    currentTeacher?.permissions?.giveAssignment,
    user?.permissions?.giveAssignment,
    user?.role,
  ]);

  useFocusEffect(
    useCallback(() => {
      void refreshTeachers().catch(() => undefined);
      void loadAssignments(false);
    }, [loadAssignments, refreshTeachers]),
  );

  useEffect(() => {
    if (!subject && currentTeacher?.subject) {
      setSubject(currentTeacher.subject);
    }
  }, [currentTeacher?.subject, subject]);

  const handlePublish = async () => {
    if (!canAssign) {
      Alert.alert('Permission Required', 'Admin permission is required to give assignments and tasks.');
      return;
    }
    if (!title.trim()) {
      Alert.alert('Missing Title', 'Please enter a title for the assignment or task.');
      return;
    }
    if (!subject.trim()) {
      Alert.alert('Missing Subject', 'Please enter or select a subject.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim())) {
      Alert.alert('Invalid Due Date', 'Please enter the due date in YYYY-MM-DD format (e.g. 2026-08-25).');
      return;
    }
    if (attachmentUrl.trim() && !/^https?:\/\//i.test(attachmentUrl.trim())) {
      Alert.alert('Invalid Link', 'Attachment link must start with https:// or http://');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authenticatedFetch('/staff/student-portal/homework', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          subject: subject.trim(),
          className,
          instructions: instructions.trim(),
          dueDate: dueDate.trim(),
          attachmentUrl: attachmentUrl.trim(),
          allowSubmission,
          taskType,
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 403) {
          setCanAssign(false);
        }
        throw new Error(data?.message || data?.error || `Could not publish (${res.status})`);
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setTitle('');
      setInstructions('');
      setAttachmentUrl('');
      setDueDate(addDaysIso(3));
      await loadAssignments(true);
      const kindLabel = taskType === 'task' ? 'Task' : taskType === 'homework' ? 'Homework' : 'Assignment';
      Alert.alert(
        `${kindLabel} Published`,
        `Your ${kindLabel.toLowerCase()} is now live for ${className === 'ALL' ? 'All Classes' : className}.`,
      );
    } catch (err: any) {
      Alert.alert('Publish Failed', err?.message || 'Could not publish assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenLink = async (url: string) => {
    if (!/^https?:\/\//i.test(url)) {
      Alert.alert('Invalid Link', 'Only http:// and https:// links can be opened.');
      return;
    }
    const supported = await Linking.canOpenURL(url);
    if (supported) await Linking.openURL(url);
    else Alert.alert('Cannot Open Link', url);
  };

  const openSubmissions = async (item: AssignmentItem) => {
    setSubmissionsTarget(item);
    setSubmissionsList([]);
    setLoadingSubmissions(true);
    try {
      const res = await authenticatedFetch(
        `/staff/student-portal/homework/${encodeURIComponent(item.id)}/submissions`,
        { method: 'GET' },
      );
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || data?.error || 'Could not load student submissions.');
      }
      setSubmissionsList(Array.isArray(data?.submissions) ? data.submissions : []);
    } catch (err: any) {
      Alert.alert('Load Failed', err?.message || 'Could not load submissions.');
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const confirmDelete = (item: AssignmentItem) => {
    Alert.alert(
      'Delete Assignment?',
      `Remove "${item.title}" from the student portal? Students will no longer see it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item.id);
            try {
              const res = await authenticatedFetch(
                `/staff/student-portal/homework/${encodeURIComponent(item.id)}`,
                { method: 'DELETE' },
              );
              const data: any = await res.json().catch(() => null);
              if (!res.ok) {
                throw new Error(data?.message || data?.error || 'Could not delete assignment.');
              }
              await loadAssignments(true);
            } catch (err: any) {
              Alert.alert('Delete Failed', err?.message || 'Could not delete assignment.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  };

  const filteredAssignments = useMemo(() => {
    return assignments.filter((item) => {
      if (listScope === 'mine' && user?.role === 'teacher') {
        const isMine =
          (item.createdById && String(item.createdById) === String(user.id)) ||
          (!item.createdById && item.createdBy === user.name);
        if (!isMine) return false;
      }
      if (classFilter !== 'ALL' && item.className !== classFilter) {
        return false;
      }
      return true;
    });
  }, [assignments, classFilter, listScope, user?.id, user?.name, user?.role]);

  const myAssignmentCount = useMemo(() => {
    if (user?.role === 'admin') return assignments.length;
    return assignments.filter(
      (item) =>
        (item.createdById && String(item.createdById) === String(user?.id)) ||
        (!item.createdById && item.createdBy === user?.name),
    ).length;
  }, [assignments, user?.id, user?.name, user?.role]);

  const topPad = Platform.OS === 'web' ? 20 : insets.top + 8;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <LinearGradient
        colors={['#312E81', '#4338CA', '#6366F1']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: topPad }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Assignments &amp; Tasks</Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {user?.name || 'Teacher'} • Give tasks &amp; review submissions
            </Text>
          </View>
          <View style={styles.countPill}>
            <Feather name="clipboard" size={13} color="#FFFFFF" />
            <Text style={styles.countPillText}>{myAssignmentCount}</Text>
          </View>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#4F46E5" />
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
            Checking permission &amp; loading assignments…
          </Text>
        </View>
      ) : !canAssign ? (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadAssignments(true)} />}
        >
          <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.lockedIconCircle}>
              <Feather name="lock" size={32} color="#DC2626" />
            </View>
            <Text style={[styles.lockedTitle, { color: colors.text }]}>Admin Permission Required</Text>
            <Text style={[styles.lockedDesc, { color: colors.mutedForeground }]}>
              You currently do not have permission to give assignments or tasks. Ask the School Administrator to enable{' '}
              <Text style={{ fontWeight: '700', color: colors.text }}>Give Assignments &amp; Tasks</Text> for your account.
            </Text>
            <TouchableOpacity style={styles.refreshPermBtn} onPress={() => void loadAssignments(true)}>
              <Feather name="refresh-cw" size={15} color="#FFFFFF" />
              <Text style={styles.refreshPermBtnText}>Check Permission Again</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadAssignments(true)} />}
        >
          {/* Create Form Card */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderIcon}>
                <Feather name="edit-3" size={18} color="#4338CA" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Give New Assignment / Task</Text>
                <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>
                  Students in the selected class will see it immediately
                </Text>
              </View>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Type</Text>
            <View style={styles.typeRow}>
              {TASK_TYPE_OPTIONS.map((opt) => {
                const active = taskType === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.typePill,
                      {
                        backgroundColor: active ? '#4F46E5' : colors.muted,
                        borderColor: active ? '#4F46E5' : colors.border,
                      },
                    ]}
                    onPress={() => setTaskType(opt.key)}
                    activeOpacity={0.8}
                  >
                    <Feather name={opt.icon} size={13} color={active ? '#FFFFFF' : colors.mutedForeground} />
                    <Text style={[styles.typePillText, { color: active ? '#FFFFFF' : colors.text }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Title *</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Chapter 5 Worksheet – Fractions"
              placeholderTextColor={colors.mutedForeground}
              maxLength={180}
            />

            <Text style={[styles.label, { color: colors.text }]}>Subject *</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={subject}
              onChangeText={setSubject}
              placeholder="e.g. Mathematics, Science, English"
              placeholderTextColor={colors.mutedForeground}
              maxLength={100}
            />
            {subjectOptions.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
                style={{ marginTop: 6 }}
              >
                {subjectOptions.map((sub) => {
                  const active = subject.trim().toLowerCase() === sub.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={sub}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSubject(sub)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{sub}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <Text style={[styles.label, { color: colors.text }]}>Target Class *</Text>
            <View style={styles.wrapChips}>
              {classOptions.map((cls) => {
                const active = className === cls;
                return (
                  <TouchableOpacity
                    key={cls}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setClassName(cls)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Due Date (YYYY-MM-DD) *</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={dueDate}
              onChangeText={setDueDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
              maxLength={10}
            />
            <View style={[styles.chipRow, { marginTop: 6 }]}>
              {[
                { label: 'Tomorrow', days: 1 },
                { label: '+3 Days', days: 3 },
                { label: '+7 Days', days: 7 },
              ].map((preset) => {
                const val = addDaysIso(preset.days);
                const active = dueDate === val;
                return (
                  <TouchableOpacity
                    key={preset.label}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setDueDate(val)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{preset.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Instructions &amp; Task Details</Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: colors.text,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  minHeight: 88,
                  textAlignVertical: 'top',
                },
              ]}
              value={instructions}
              onChangeText={setInstructions}
              placeholder="Write questions, steps, or task instructions for students…"
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={4000}
            />

            <Text style={[styles.label, { color: colors.text }]}>Optional Reference Link</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={attachmentUrl}
              onChangeText={setAttachmentUrl}
              placeholder="Optional worksheet / document URL (https://...)"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              keyboardType="url"
            />

            <View style={[styles.switchRow, { borderColor: colors.border, backgroundColor: colors.muted }]}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.switchTitle, { color: colors.text }]}>Allow Online Student Submission</Text>
                <Text style={[styles.switchSub, { color: colors.mutedForeground }]}>
                  Students can submit answers or links directly in the app
                </Text>
              </View>
              <Switch
                value={allowSubmission}
                onValueChange={setAllowSubmission}
                trackColor={{ false: '#CBD5E1', true: '#4F46E5' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <TouchableOpacity
              style={[styles.publishBtn, submitting && { opacity: 0.7 }]}
              onPress={() => void handlePublish()}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Feather name="send" size={16} color="#FFFFFF" />
                  <Text style={styles.publishBtnText}>
                    Publish {taskType === 'task' ? 'Task' : taskType === 'homework' ? 'Homework' : 'Assignment'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* List Header & Filters */}
          <View style={styles.listHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Published Assignments ({filteredAssignments.length})
            </Text>
            {user?.role === 'teacher' && (
              <View style={styles.scopeToggle}>
                <TouchableOpacity
                  style={[styles.scopeBtn, listScope === 'mine' && styles.scopeBtnActive]}
                  onPress={() => setListScope('mine')}
                >
                  <Text style={[styles.scopeBtnText, listScope === 'mine' && styles.scopeBtnTextActive]}>
                    My Tasks
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.scopeBtn, listScope === 'all' && styles.scopeBtnActive]}
                  onPress={() => setListScope('all')}
                >
                  <Text style={[styles.scopeBtnText, listScope === 'all' && styles.scopeBtnTextActive]}>
                    All
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {classOptions.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {classOptions.map((cls) => {
                const active = classFilter === cls;
                return (
                  <TouchableOpacity
                    key={`filter-${cls}`}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setClassFilter(cls)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {filteredAssignments.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="clipboard" size={32} color="#4F46E5" />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No Assignments Yet</Text>
              <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
                Create your first assignment or task above and students in that class will see it immediately.
              </Text>
            </View>
          ) : (
            filteredAssignments.map((item) => {
              const canDelete =
                user?.role === 'admin' ||
                (item.createdById && String(item.createdById) === String(user?.id));
              const typeMeta =
                TASK_TYPE_OPTIONS.find((o) => o.key === item.taskType) ?? TASK_TYPE_OPTIONS[0];
              const subCount = Number(item.submissionCount) || 0;
              return (
                <View
                  key={item.id}
                  style={[styles.itemCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={styles.itemTopRow}>
                    <View style={[styles.itemIconBox, { backgroundColor: typeMeta.bg }]}>
                      <Feather name={typeMeta.icon} size={19} color={typeMeta.fg} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.badgeRow}>
                        <View style={[styles.typeBadge, { backgroundColor: typeMeta.bg }]}>
                          <Text style={[styles.typeBadgeText, { color: typeMeta.fg }]}>{typeMeta.label}</Text>
                        </View>
                        <View style={styles.dueBadge}>
                          <Feather name="calendar" size={11} color="#B45309" />
                          <Text style={styles.dueBadgeText}>Due {item.dueDate || '—'}</Text>
                        </View>
                      </View>
                      <Text style={[styles.itemTitle, { color: colors.text }]}>{item.title}</Text>
                      <Text style={[styles.itemMeta, { color: colors.mutedForeground }]}>
                        {item.subject} • {item.className === 'ALL' ? 'All Classes' : item.className}
                      </Text>
                      <Text style={[styles.itemMetaSmall, { color: colors.mutedForeground }]}>
                        By {item.createdBy || 'Staff'}
                        {item.createdAt ? ` • ${formatDateLabel(item.createdAt)}` : ''}
                      </Text>
                    </View>
                    {canDelete && (
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => confirmDelete(item)}
                        disabled={deletingId === item.id}
                        accessibilityLabel="Delete assignment"
                      >
                        {deletingId === item.id ? (
                          <ActivityIndicator size="small" color="#DC2626" />
                        ) : (
                          <Feather name="trash-2" size={16} color="#DC2626" />
                        )}
                      </TouchableOpacity>
                    )}
                  </View>

                  {item.instructions ? (
                    <Text style={[styles.itemDesc, { color: colors.mutedForeground }]}>{item.instructions}</Text>
                  ) : null}

                  <View style={styles.itemActionRow}>
                    <TouchableOpacity
                      style={styles.submissionsBtn}
                      onPress={() => void openSubmissions(item)}
                    >
                      <Feather name="users" size={14} color="#FFFFFF" />
                      <Text style={styles.submissionsBtnText}>
                        Submissions ({subCount})
                      </Text>
                    </TouchableOpacity>
                    {item.attachmentUrl && /^https?:\/\//i.test(item.attachmentUrl) ? (
                      <TouchableOpacity
                        style={styles.openLinkBtn}
                        onPress={() => void handleOpenLink(item.attachmentUrl!)}
                      >
                        <Feather name="external-link" size={14} color="#4338CA" />
                        <Text style={styles.openLinkBtnText}>Open Link</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Submissions Modal */}
      <Modal
        visible={Boolean(submissionsTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setSubmissionsTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: colors.text }]} numberOfLines={1}>
                  {submissionsTarget?.title || 'Submissions'}
                </Text>
                <Text style={[styles.modalSub, { color: colors.mutedForeground }]}>
                  {submissionsTarget?.subject} • {submissionsList.length} submission
                  {submissionsList.length === 1 ? '' : 's'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setSubmissionsTarget(null)}
                accessibilityLabel="Close submissions"
              >
                <Feather name="x" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>

            {loadingSubmissions ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator size="large" color="#4F46E5" />
                <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
                  Loading student submissions…
                </Text>
              </View>
            ) : submissionsList.length === 0 ? (
              <View style={styles.modalEmpty}>
                <Feather name="inbox" size={32} color="#6366F1" />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>No Submissions Yet</Text>
                <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
                  When students submit this task from the Student Panel, their answers will appear here.
                </Text>
              </View>
            ) : (
              <ScrollView contentContainerStyle={styles.modalList}>
                {submissionsList.map((sub) => (
                  <View
                    key={sub.id}
                    style={[styles.subCard, { backgroundColor: colors.muted, borderColor: colors.border }]}
                  >
                    <View style={styles.subTopRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.subName, { color: colors.text }]}>{sub.studentName}</Text>
                        <Text style={[styles.subMeta, { color: colors.mutedForeground }]}>
                          {sub.className} • Roll {sub.rollNumber || '-'} • {formatDateLabel(sub.submittedAt)}
                        </Text>
                      </View>
                      <View style={styles.submittedBadge}>
                        <Text style={styles.submittedBadgeText}>Submitted</Text>
                      </View>
                    </View>
                    {sub.answerText ? (
                      <Text style={[styles.subAnswer, { color: colors.text }]}>{sub.answerText}</Text>
                    ) : null}
                    {sub.attachmentUrl && /^https?:\/\//i.test(sub.attachmentUrl) ? (
                      <TouchableOpacity
                        style={[styles.openLinkBtn, { marginTop: 8 }]}
                        onPress={() => void handleOpenLink(sub.attachmentUrl!)}
                      >
                        <Feather name="external-link" size={13} color="#4338CA" />
                        <Text style={styles.openLinkBtnText}>Open Student Link</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 18,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.88)', marginTop: 2 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  countPillText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  loadingText: { fontSize: 13.5, fontWeight: '600' },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center' },
  lockedCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 26,
    alignItems: 'center',
    marginTop: 20,
    gap: 10,
  },
  lockedIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  lockedTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  lockedDesc: { fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  refreshPermBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#4F46E5',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
  },
  refreshPermBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  cardHeaderIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#E0E7FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSubtitle: { fontSize: 12, marginTop: 2 },
  label: { fontSize: 12.5, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
  },
  typeRow: { flexDirection: 'row', gap: 8 },
  typePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
  },
  typePillText: { fontSize: 12.5, fontWeight: '700' },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
  },
  chipActive: { backgroundColor: '#4F46E5' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  switchRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  switchTitle: { fontSize: 13.5, fontWeight: '700' },
  switchSub: { fontSize: 11.5, marginTop: 2 },
  publishBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4F46E5',
    borderRadius: 14,
    paddingVertical: 14,
  },
  publishBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  sectionTitle: { fontSize: 15.5, fontWeight: '800' },
  scopeToggle: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 10,
    padding: 3,
  },
  scopeBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  scopeBtnActive: { backgroundColor: '#4F46E5' },
  scopeBtnText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  scopeBtnTextActive: { color: '#FFFFFF' },
  emptyCard: { borderRadius: 18, borderWidth: 1, padding: 26, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  itemCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  itemTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  itemIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  typeBadgeText: { fontSize: 10.5, fontWeight: '800' },
  dueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  dueBadgeText: { fontSize: 10.5, fontWeight: '800', color: '#B45309' },
  itemTitle: { fontSize: 15, fontWeight: '800' },
  itemMeta: { fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  itemMetaSmall: { fontSize: 11.5, marginTop: 2 },
  itemDesc: { fontSize: 13, lineHeight: 19 },
  itemActionRow: { flexDirection: 'row', gap: 10 },
  submissionsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#4F46E5',
    borderRadius: 12,
    paddingVertical: 11,
  },
  submissionsBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  openLinkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#E0E7FF',
    borderRadius: 12,
    paddingVertical: 11,
  },
  openLinkBtnText: { color: '#4338CA', fontSize: 13, fontWeight: '800' },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    minHeight: '42%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 16.5, fontWeight: '800' },
  modalSub: { fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalLoading: { padding: 36, alignItems: 'center', gap: 10 },
  modalEmpty: { padding: 36, alignItems: 'center', gap: 8 },
  modalList: { padding: 16, gap: 10 },
  subCard: { borderRadius: 14, borderWidth: 1, padding: 13 },
  subTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  subName: { fontSize: 14.5, fontWeight: '800' },
  subMeta: { fontSize: 12, marginTop: 2 },
  submittedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  submittedBadgeText: { color: '#166534', fontSize: 11, fontWeight: '800' },
  subAnswer: { fontSize: 13, lineHeight: 19, marginTop: 8 },
});
