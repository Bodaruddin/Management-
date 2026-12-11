import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  BackHandler,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import { useColors } from '@/hooks/useColors';
import { SCHOOL_INFO } from '@/constants/schoolInfo';
import {
  Exam,
  Student,
  DocumentBranding,
  SubjectSchedule,
  getExamSubjectsForClass,
  isGraduatedStudent,
  compareStudentRollNumbers,
} from '@/context/AppContext';
import {
  buildSeatLabelPagesHtml,
  buildExamAttendanceSheetPagesHtml,
  formatShortAddress,
  getDefaultSeatSession,
  SeatLabelEntry,
} from '@/utils/examSheetGenerators';
import {
  downloadHtmlAsPdf,
  downloadMultipleHtmlsAsPdf,
  printHtml,
  printMultipleHtmlsAsPdf,
} from '@/utils/pdfExport';
import PDFSavedModal from '@/components/PDFSavedModal';

export type ExamSheetMode = 'seatLabels' | 'attendanceSheet';

interface Props {
  mode: ExamSheetMode;
  exams: Exam[];
  students: Student[];
  classes: string[];
  documentBranding: DocumentBranding;
  onBack: () => void;
}

const BLANK_LABEL_COUNTS = [15, 30, 45, 60];
const ATTENDANCE_ROWS_PER_PAGE = 22;

function sanitizeFilename(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 64) || 'Document';
}

function formatDisplayDate(isoOrRaw?: string): string {
  const val = (isoOrRaw || '').trim();
  if (!val) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return val;
}

function formatScheduleTime(sched?: SubjectSchedule): string {
  if (!sched) return '';
  if (sched.time && sched.time.trim()) return sched.time.trim();
  const s = (sched.startTime || '').trim();
  const e = (sched.endTime || '').trim();
  if (s && e) return `${s} – ${e}`;
  return s || e || '';
}

function getExamScheduleForClass(exam: Exam | null, className: string): SubjectSchedule[] {
  if (!exam) return [];
  if (exam.classSubjects && exam.classSubjects.length > 0) {
    const match = exam.classSubjects.find(cs => cs.class === className);
    if (match) {
      return match.subjectSchedule ?? match.subjectSchedules ?? exam.subjectSchedule ?? [];
    }
  }
  return exam.subjectSchedule ?? [];
}

function getExamClasses(exam: Exam): string[] {
  if (exam.classSubjects && exam.classSubjects.length > 0) {
    return exam.classSubjects.map(cs => cs.class).filter(Boolean);
  }
  return exam.class ? [exam.class] : [];
}

export default function ExamSheetGeneratorView({
  mode,
  exams,
  students,
  classes,
  documentBranding,
  onBack,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webTopPad = Platform.OS === 'web' ? 12 : 8;
  const tabBarClearance = Platform.OS === 'web' ? 60 : 56 + (Platform.OS === 'ios' ? insets.bottom : Math.max(insets.bottom, 4));

  const sortedExams = useMemo(
    () => [...exams].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [exams],
  );

  const uniqueExamNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const ex of sortedExams) {
      const name = (ex.name || '').trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    }
    return list;
  }, [sortedExams]);

  // Include both active and inactive enrolled students (exclude only graduated/alumni)
  const activeStudents = useMemo(
    () => students.filter(st => !isGraduatedStudent(st)),
    [students],
  );

  const availableClasses = useMemo(() => {
    const set = new Set<string>(classes.filter(Boolean));
    for (const st of activeStudents) {
      if (st.class) set.add(st.class);
    }
    return Array.from(set);
  }, [classes, activeStudents]);

  // ── Hardware Back Handling on Android ──────────────────────────────────────
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  // ── Seat Labels State ──────────────────────────────────────────────────────
  const [seatFillMode, setSeatFillMode] = useState<'blank' | 'students'>('blank');
  const [seatExamTitle, setSeatExamTitle] = useState<string>(
    uniqueExamNames[0] || '2nd TERM EXAM',
  );
  const [seatClassLabel, setSeatClassLabel] = useState<string>('V/VI/VII/VIII');
  const [seatSelectedClass, setSeatSelectedClass] = useState<string>(
    availableClasses[0] || 'ALL',
  );
  const [seatSession, setSeatSession] = useState<string>(() => getDefaultSeatSession());
  const [seatTagline, setSeatTagline] = useState<string>('Knowledge Builds a Better Tomorrow');
  const [blankLabelCount, setBlankLabelCount] = useState<number>(15);

  // ── Attendance Sheet State ─────────────────────────────────────────────────
  const firstExam = sortedExams[0] ?? null;
  const firstExamClass = firstExam ? (getExamClasses(firstExam)[0] || availableClasses[0] || '') : (availableClasses[0] || '');
  const [attExamId, setAttExamId] = useState<string | null>(firstExam?.id ?? null);
  const [attExamination, setAttExamination] = useState<string>(
    firstExam?.name || 'Half Yearly Exam',
  );
  const [attSelectedClass, setAttSelectedClass] = useState<string>(firstExamClass || 'BLANK');
  const [attClassInput, setAttClassInput] = useState<string>(firstExamClass || '');
  const [attSubject, setAttSubject] = useState<string>(() => {
    if (firstExam && firstExamClass) {
      const subs = getExamSubjectsForClass(firstExam, firstExamClass);
      return subs[0] || '';
    }
    return '';
  });
  const [attDate, setAttDate] = useState<string>(() => {
    if (firstExam && firstExamClass) {
      const subs = getExamSubjectsForClass(firstExam, firstExamClass);
      const scheds = getExamScheduleForClass(firstExam, firstExamClass);
      const match = subs[0] ? scheds.find(sc => sc.subject === subs[0]) : undefined;
      return formatDisplayDate(match?.date || firstExam.date);
    }
    return formatDisplayDate(new Date().toISOString().split('T')[0]);
  });
  const [attTime, setAttTime] = useState<string>(() => {
    if (firstExam && firstExamClass) {
      const subs = getExamSubjectsForClass(firstExam, firstExamClass);
      const scheds = getExamScheduleForClass(firstExam, firstExamClass);
      const match = subs[0] ? scheds.find(sc => sc.subject === subs[0]) : undefined;
      return formatScheduleTime(match) || '10:00 AM – 11:00 AM';
    }
    return '10:00 AM – 11:00 AM';
  });
  const [attRoomNo, setAttRoomNo] = useState<string>('01');

  // ── Export / Print State ───────────────────────────────────────────────────
  const inFlightRef = useRef(false);
  const [busyAction, setBusyAction] = useState<'download' | 'print' | null>(null);
  const [progressText, setProgressText] = useState<string>('');
  const [savedModal, setSavedModal] = useState<{ visible: boolean; filename: string; fileUri?: string | null }>({
    visible: false,
    filename: '',
    fileUri: null,
  });

  // ── Derived Seat Label Entries ─────────────────────────────────────────────
  const seatEntries = useMemo<SeatLabelEntry[]>(() => {
    const cleanSession = seatSession.trim() || getDefaultSeatSession();
    if (seatFillMode === 'blank') {
      const cleanClass = seatClassLabel.trim();
      return Array.from({ length: blankLabelCount }, () => ({
        classLabel: cleanClass,
        rollNo: '',
        session: cleanSession,
      }));
    }
    const filtered = seatSelectedClass === 'ALL'
      ? activeStudents
      : activeStudents.filter(st => st.class === seatSelectedClass);
    const sorted = [...filtered].sort((a, b) => {
      if (a.class !== b.class) return a.class.localeCompare(b.class, undefined, { numeric: true });
      return compareStudentRollNumbers(a, b);
    });
    return sorted.map(st => ({
      classLabel: st.class || '',
      rollNo: st.rollNumber || '',
      session: cleanSession,
    }));
  }, [seatFillMode, seatClassLabel, blankLabelCount, seatSession, seatSelectedClass, activeStudents]);

  const seatPageCount = Math.max(1, Math.ceil(Math.max(seatEntries.length, 1) / 15));

  // ── Derived Attendance Sheet Data ──────────────────────────────────────────
  const selectedAttExam = useMemo(
    () => sortedExams.find(ex => ex.id === attExamId) ?? null,
    [sortedExams, attExamId],
  );

  const attExamSubjects = useMemo(() => {
    if (!selectedAttExam) return [];
    const targetClass = attSelectedClass !== 'BLANK' ? attSelectedClass : attClassInput.trim();
    if (targetClass) {
      const subs = getExamSubjectsForClass(selectedAttExam, targetClass);
      if (subs.length > 0) return subs;
    }
    return selectedAttExam.subjects || [];
  }, [selectedAttExam, attSelectedClass, attClassInput]);

  const attStudents = useMemo(() => {
    if (attSelectedClass === 'BLANK') return [];
    return activeStudents
      .filter(st => st.class === attSelectedClass)
      .sort(compareStudentRollNumbers);
  }, [activeStudents, attSelectedClass]);

  const attPageCount = Math.max(1, Math.ceil(Math.max(attStudents.length, 1) / ATTENDANCE_ROWS_PER_PAGE));

  const handleSelectAttExam = (exam: Exam) => {
    setAttExamId(exam.id);
    setAttExamination(exam.name);
    const examClasses = getExamClasses(exam);
    const nextClass =
      attSelectedClass !== 'BLANK' && examClasses.includes(attSelectedClass)
        ? attSelectedClass
        : examClasses[0] || attSelectedClass;
    if (nextClass && nextClass !== 'BLANK') {
      setAttSelectedClass(nextClass);
      setAttClassInput(nextClass);
    }
    const subs = nextClass && nextClass !== 'BLANK'
      ? getExamSubjectsForClass(exam, nextClass)
      : (exam.subjects || []);
    const nextSub = subs[0] || '';
    if (nextSub) setAttSubject(nextSub);
    const scheds = nextClass && nextClass !== 'BLANK'
      ? getExamScheduleForClass(exam, nextClass)
      : (exam.subjectSchedule || []);
    const match = nextSub ? scheds.find(sc => sc.subject === nextSub) : undefined;
    setAttDate(formatDisplayDate(match?.date || exam.date));
    const schedTime = formatScheduleTime(match);
    if (schedTime) setAttTime(schedTime);
  };

  const handleSelectAttClass = (cls: string) => {
    setAttSelectedClass(cls);
    if (cls === 'BLANK') {
      setAttClassInput('');
      return;
    }
    setAttClassInput(cls);
    if (selectedAttExam) {
      const subs = getExamSubjectsForClass(selectedAttExam, cls);
      if (subs.length > 0 && !subs.includes(attSubject)) {
        const nextSub = subs[0];
        setAttSubject(nextSub);
        const scheds = getExamScheduleForClass(selectedAttExam, cls);
        const match = scheds.find(sc => sc.subject === nextSub);
        if (match?.date) setAttDate(formatDisplayDate(match.date));
        const schedTime = formatScheduleTime(match);
        if (schedTime) setAttTime(schedTime);
      }
    }
  };

  const handleSelectAttSubject = (subjectName: string) => {
    setAttSubject(subjectName);
    if (selectedAttExam) {
      const cls = attSelectedClass !== 'BLANK' ? attSelectedClass : attClassInput.trim();
      const scheds = getExamScheduleForClass(selectedAttExam, cls);
      const match = scheds.find(sc => sc.subject === subjectName);
      if (match?.date) setAttDate(formatDisplayDate(match.date));
      const schedTime = formatScheduleTime(match);
      if (schedTime) setAttTime(schedTime);
    }
  };

  const compactLogoCacheRef = useRef<{ source: string; compact: string } | null>(null);

  // Downscale large multi-MB base64 school logos once before passing HTML to Android WebView
  // so Seat Labels and Attendance Sheets stay tiny (~30 KB) and never hit OutOfMemoryError.
  const preparePdfBranding = async (): Promise<DocumentBranding> => {
    const rawLogo = documentBranding.logoDataUrl;
    if (Platform.OS === 'web' || !rawLogo || rawLogo.length <= 45000) {
      return documentBranding;
    }
    if (compactLogoCacheRef.current?.source === rawLogo) {
      return { ...documentBranding, logoDataUrl: compactLogoCacheRef.current.compact };
    }
    const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(rawLogo.trim());
    if (!match || !FileSystem.cacheDirectory) {
      return documentBranding;
    }
    const ext = match[1].toLowerCase() === 'png' ? 'png' : 'jpg';
    const tmpIn = `${FileSystem.cacheDirectory}exam_sheet_logo_in_${Date.now()}.${ext}`;
    let tmpOut: string | null = null;
    try {
      await FileSystem.writeAsStringAsync(tmpIn, match[2], {
        encoding: FileSystem.EncodingType.Base64,
      });
      const resized = await ImageManipulator.manipulateAsync(
        tmpIn,
        [{ resize: { width: 160 } }],
        {
          compress: 0.85,
          format: ImageManipulator.SaveFormat.PNG,
        },
      );
      tmpOut = resized.uri;
      const compactB64 = await FileSystem.readAsStringAsync(resized.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (compactB64 && compactB64.length > 0) {
        const compactUrl = `data:image/png;base64,${compactB64}`;
        compactLogoCacheRef.current = { source: rawLogo, compact: compactUrl };
        return { ...documentBranding, logoDataUrl: compactUrl };
      }
    } catch {
      // Fallback to original branding (CSS deduplication still prevents 15x duplication)
    } finally {
      FileSystem.deleteAsync(tmpIn, { idempotent: true }).catch(() => {});
      if (tmpOut && tmpOut !== tmpIn) {
        FileSystem.deleteAsync(tmpOut, { idempotent: true }).catch(() => {});
      }
    }
    return documentBranding;
  };

  const buildPagesAndFilename = (branding: DocumentBranding): { pages: string[]; filename: string } | null => {
    if (mode === 'seatLabels') {
      if (seatFillMode === 'students' && seatEntries.length === 0) {
        Alert.alert('No Students Found', 'Select a class with students or switch to Blank Roll No. mode.');
        return null;
      }
      const pages = buildSeatLabelPagesHtml({
        examTitle: seatExamTitle.trim() || 'EXAM',
        entries: seatEntries,
        tagline: seatTagline.trim() || 'Knowledge Builds a Better Tomorrow',
        branding,
      });
      const classSlug = seatFillMode === 'blank'
        ? (seatClassLabel.trim() || 'Sheet')
        : (seatSelectedClass === 'ALL' ? 'All_Classes' : seatSelectedClass);
      const filename = `Seat_Labels_${sanitizeFilename(seatExamTitle || 'Exam')}_${sanitizeFilename(classSlug)}`;
      return { pages, filename };
    }

    const pages = buildExamAttendanceSheetPagesHtml({
      examination: attExamination.trim(),
      className: attClassInput.trim(),
      subject: attSubject.trim(),
      date: attDate.trim(),
      time: attTime.trim(),
      roomNo: attRoomNo.trim(),
      students: attStudents.map(st => ({ rollNumber: st.rollNumber, name: st.name })),
      branding,
      rowsPerPage: ATTENDANCE_ROWS_PER_PAGE,
    });
    const classPart = attClassInput.trim() || 'Blank';
    const subjectPart = attSubject.trim() || 'Sheet';
    const filename = `Attendance_Sheet_${sanitizeFilename(attExamination || 'Exam')}_${sanitizeFilename(classPart)}_${sanitizeFilename(subjectPart)}`;
    return { pages, filename };
  };

  const handleDownloadPdf = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction('download');
    setProgressText('Preparing A4 PDF…');
    try {
      const pdfBranding = await preparePdfBranding();
      const built = buildPagesAndFilename(pdfBranding);
      if (!built) return;
      setProgressText(built.pages.length > 1 ? `Preparing ${built.pages.length} A4 pages…` : 'Generating A4 PDF…');

      const onSaved = Platform.OS !== 'web'
        ? (savedName: string, savedUri: string) => {
            setSavedModal({ visible: true, filename: savedName, fileUri: savedUri });
          }
        : undefined;

      if (built.pages.length === 1) {
        await downloadHtmlAsPdf(
          built.pages[0],
          built.filename,
          '.page',
          'img[alt="QR Code"],img[alt="QR"]',
          true,
          onSaved,
          0,
        );
      } else {
        await downloadMultipleHtmlsAsPdf(
          built.pages,
          built.filename,
          '.page',
          true,
          onSaved,
          0,
          (done, total) => setProgressText(`Rendering page ${done} of ${total}…`),
        );
      }
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate PDF.';
      Alert.alert('PDF Download Failed', msg);
    } finally {
      inFlightRef.current = false;
      setBusyAction(null);
      setProgressText('');
    }
  };

  const handlePrint = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction('print');
    setProgressText('Preparing print preview…');
    try {
      const pdfBranding = await preparePdfBranding();
      const built = buildPagesAndFilename(pdfBranding);
      if (!built) return;
      setProgressText(built.pages.length > 1 ? `Preparing ${built.pages.length} pages to print…` : 'Opening print dialog…');

      if (built.pages.length === 1) {
        await printHtml(built.pages[0], built.filename, 0);
      } else {
        await printMultipleHtmlsAsPdf(
          built.pages,
          built.filename,
          0,
          (done, total) => setProgressText(`Preparing page ${done} of ${total}…`),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open print preview.';
      Alert.alert('Print Failed', msg);
    } finally {
      inFlightRef.current = false;
      setBusyAction(null);
      setProgressText('');
    }
  };

  const shortAddrUpper = useMemo(() => formatShortAddress(SCHOOL_INFO.address).toUpperCase(), []);
  const shortAddrTitle = useMemo(() => formatShortAddress(SCHOOL_INFO.address), []);
  const previewSeatEntry = seatEntries[0] ?? {
    classLabel: seatClassLabel.trim() || 'V/VI/VII/VIII',
    rollNo: '',
    session: seatSession.trim() || getDefaultSeatSession(),
  };

  const isSeatMode = mode === 'seatLabels';
  const headerTitle = isSeatMode ? 'Seat Labels' : 'Exam Attendance Sheet';
  const headerSubtitle = isSeatMode
    ? `${seatEntries.length} label${seatEntries.length !== 1 ? 's' : ''} • ${seatPageCount} A4 page${seatPageCount !== 1 ? 's' : ''} (3×5 grid)`
    : `${attStudents.length > 0 ? `${attStudents.length} students (Active & Inactive)` : `Blank ${ATTENDANCE_ROWS_PER_PAGE}-row sheet`} • ${attPageCount} A4 page${attPageCount !== 1 ? 's' : ''}`;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
            paddingTop: webTopPad,
          },
        ]}
      >
        <TouchableOpacity
          onPress={onBack}
          style={[styles.backBtn, { backgroundColor: colors.secondary }]}
          accessibilityLabel="Back to Exams"
          activeOpacity={0.75}
        >
          <Feather name="arrow-left" size={18} color={colors.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.topTitle, { color: colors.text }]} numberOfLines={1}>
            {headerTitle}
          </Text>
          <Text style={[styles.topSub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {headerSubtitle}
          </Text>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: tabBarClearance + 88 }}
        keyboardShouldPersistTaps="handled"
      >
        {isSeatMode ? (
          <>
            {/* Mode Switcher */}
            <View style={[styles.segmentWrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <TouchableOpacity
                style={[
                  styles.segmentBtn,
                  seatFillMode === 'blank' && { backgroundColor: colors.primary },
                ]}
                onPress={() => setSeatFillMode('blank')}
                activeOpacity={0.85}
              >
                <Feather
                  name="grid"
                  size={15}
                  color={seatFillMode === 'blank' ? '#fff' : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: seatFillMode === 'blank' ? '#fff' : colors.text },
                  ]}
                >
                  Blank Roll No.
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.segmentBtn,
                  seatFillMode === 'students' && { backgroundColor: colors.primary },
                ]}
                onPress={() => setSeatFillMode('students')}
                activeOpacity={0.85}
              >
                <Feather
                  name="users"
                  size={15}
                  color={seatFillMode === 'students' ? '#fff' : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: seatFillMode === 'students' ? '#fff' : colors.text },
                  ]}
                >
                  Fill Students
                </Text>
              </TouchableOpacity>
            </View>

            {/* Quick Exam Chips */}
            {uniqueExamNames.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  QUICK FILL EXAM NAME
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {uniqueExamNames.map(name => {
                    const active = seatExamTitle.trim().toLowerCase() === name.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={name}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.primary : colors.card,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => setSeatExamTitle(name)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? '#fff' : colors.text },
                          ]}
                        >
                          {name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Class Selector for Fill Students OR Quick Class Presets for Blank */}
            {seatFillMode === 'students' ? (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  SELECT CLASS ({seatEntries.length} STUDENTS)
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  <TouchableOpacity
                    style={[
                      styles.chip,
                      {
                        backgroundColor: seatSelectedClass === 'ALL' ? colors.primary : colors.card,
                        borderColor: seatSelectedClass === 'ALL' ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setSeatSelectedClass('ALL')}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: seatSelectedClass === 'ALL' ? '#fff' : colors.text },
                      ]}
                    >
                      All Classes ({activeStudents.length})
                    </Text>
                  </TouchableOpacity>
                  {availableClasses.map(cls => {
                    const count = activeStudents.filter(st => st.class === cls).length;
                    const active = seatSelectedClass === cls;
                    return (
                      <TouchableOpacity
                        key={cls}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.primary : colors.card,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => setSeatSelectedClass(cls)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                          {cls} ({count})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ) : (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  LABELS PER DOWNLOAD (15 PER A4 PAGE)
                </Text>
                <View style={styles.countRow}>
                  {BLANK_LABEL_COUNTS.map(cnt => {
                    const active = blankLabelCount === cnt;
                    const pages = cnt / 15;
                    return (
                      <TouchableOpacity
                        key={cnt}
                        style={[
                          styles.countPill,
                          {
                            backgroundColor: active ? colors.primary : colors.card,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => setBlankLabelCount(cnt)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.countPillMain, { color: active ? '#fff' : colors.text }]}>
                          {cnt}
                        </Text>
                        <Text
                          style={[
                            styles.countPillSub,
                            { color: active ? 'rgba(255,255,255,0.85)' : colors.mutedForeground },
                          ]}
                        >
                          {pages} {pages === 1 ? 'page' : 'pages'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Label Form Details */}
            <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.formCardTitle, { color: colors.text }]}>Label Details</Text>

              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Exam Title</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={seatExamTitle}
                onChangeText={setSeatExamTitle}
                placeholder="e.g. 2nd TERM EXAM"
                placeholderTextColor={colors.mutedForeground}
              />

              <View style={styles.twoColRow}>
                {seatFillMode === 'blank' && (
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Class Text</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                      value={seatClassLabel}
                      onChangeText={setSeatClassLabel}
                      placeholder="V/VI/VII/VIII"
                      placeholderTextColor={colors.mutedForeground}
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Session</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={seatSession}
                    onChangeText={setSeatSession}
                    placeholder="2026 - 27"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Footer Tagline</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={seatTagline}
                onChangeText={setSeatTagline}
                placeholder="Knowledge Builds a Better Tomorrow"
                placeholderTextColor={colors.mutedForeground}
              />
            </View>

            {/* Live Seat Label Preview Card */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                LIVE SEAT LABEL PREVIEW (1 OF {seatEntries.length})
              </Text>
              <View style={styles.seatPreviewCard}>
                <View style={styles.seatPreviewHeader}>
                  {documentBranding.logoDataUrl ? (
                    <Image
                      source={{ uri: documentBranding.logoDataUrl }}
                      style={styles.seatPreviewLogo}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={styles.seatPreviewLogoFallback}>
                      <Feather name="book-open" size={18} color="#0B3A82" />
                    </View>
                  )}
                  <View style={{ flex: 1, alignItems: 'center' }}>
                    <Text style={styles.seatPreviewSchool} numberOfLines={2}>
                      {SCHOOL_INFO.name.toUpperCase()}
                    </Text>
                    <Text style={styles.seatPreviewAddr} numberOfLines={1}>
                      {shortAddrUpper}
                    </Text>
                  </View>
                </View>

                <View style={styles.seatPreviewBanner}>
                  <Text style={styles.seatPreviewSpark}>✦</Text>
                  <Text style={styles.seatPreviewExam} numberOfLines={1}>
                    {seatExamTitle.trim() || '2nd TERM EXAM'}
                  </Text>
                  <Text style={styles.seatPreviewSpark}>✦</Text>
                </View>

                <View style={styles.seatPreviewTable}>
                  <View style={styles.seatPreviewTableHead}>
                    <View style={[styles.seatPreviewCell, styles.seatPreviewCellBorder]}>
                      <Text style={styles.seatPreviewTh}>CLASS</Text>
                    </View>
                    <View style={[styles.seatPreviewCell, styles.seatPreviewCellBorder]}>
                      <Text style={styles.seatPreviewTh}>ROLL NO</Text>
                    </View>
                    <View style={styles.seatPreviewCell}>
                      <Text style={styles.seatPreviewTh}>SESSION</Text>
                    </View>
                  </View>
                  <View style={styles.seatPreviewTableBody}>
                    <View style={[styles.seatPreviewValCell, styles.seatPreviewCellBorder]}>
                      <Text style={styles.seatPreviewVal} numberOfLines={1}>
                        {previewSeatEntry.classLabel || '—'}
                      </Text>
                    </View>
                    <View style={[styles.seatPreviewValCell, styles.seatPreviewCellBorder]}>
                      <Text style={styles.seatPreviewVal} numberOfLines={1}>
                        {previewSeatEntry.rollNo || ''}
                      </Text>
                    </View>
                    <View style={styles.seatPreviewValCell}>
                      <Text style={styles.seatPreviewVal} numberOfLines={1}>
                        {previewSeatEntry.session}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.seatPreviewFooter}>
                  <View style={styles.seatPreviewLine} />
                  <Text style={styles.seatPreviewTagline} numberOfLines={1}>
                    {seatTagline.trim() || 'Knowledge Builds a Better Tomorrow'}
                  </Text>
                  <View style={styles.seatPreviewLine} />
                </View>
              </View>
            </View>
          </>
        ) : (
          <>
            {/* Select Exam */}
            {sortedExams.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  SELECT EXAM
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {sortedExams.map(exam => {
                    const active = attExamId === exam.id;
                    const clsLabel = getExamClasses(exam).join(', ');
                    return (
                      <TouchableOpacity
                        key={exam.id}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.primary : colors.card,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => handleSelectAttExam(exam)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                          {exam.name}{clsLabel ? ` · ${clsLabel}` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Select Class */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                SELECT CLASS ({attStudents.length > 0 ? `${attStudents.length} STUDENTS` : 'BLANK SHEET'})
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                <TouchableOpacity
                  style={[
                    styles.chip,
                    {
                      backgroundColor: attSelectedClass === 'BLANK' ? colors.primary : colors.card,
                      borderColor: attSelectedClass === 'BLANK' ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => handleSelectAttClass('BLANK')}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: attSelectedClass === 'BLANK' ? '#fff' : colors.text }]}>
                    Blank Sheet
                  </Text>
                </TouchableOpacity>
                {availableClasses.map(cls => {
                  const count = activeStudents.filter(st => st.class === cls).length;
                  const active = attSelectedClass === cls;
                  return (
                    <TouchableOpacity
                      key={cls}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.primary : colors.card,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => handleSelectAttClass(cls)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                        {cls} ({count})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Quick Subject Chips */}
            {attExamSubjects.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  SELECT SUBJECT
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {attExamSubjects.map(sub => {
                    const active = attSubject.trim().toLowerCase() === sub.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={sub}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.primary : colors.card,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => handleSelectAttSubject(sub)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                          {sub}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Attendance Sheet Details Form */}
            <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.formCardTitle, { color: colors.text }]}>Attendance Sheet Details</Text>

              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Examination</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={attExamination}
                onChangeText={setAttExamination}
                placeholder="e.g. Half Yearly Exam"
                placeholderTextColor={colors.mutedForeground}
              />

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Class</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={attClassInput}
                    onChangeText={setAttClassInput}
                    placeholder="e.g. VIII"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Subject</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={attSubject}
                    onChangeText={setAttSubject}
                    placeholder="e.g. English"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Date</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={attDate}
                    onChangeText={setAttDate}
                    placeholder="DD-MM-YYYY"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Room No.</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                    value={attRoomNo}
                    onChangeText={setAttRoomNo}
                    placeholder="e.g. 02"
                    placeholderTextColor={colors.mutedForeground}
                  />
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Time</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={attTime}
                onChangeText={setAttTime}
                placeholder="e.g. 10:00 AM – 11:00 AM"
                placeholderTextColor={colors.mutedForeground}
              />
            </View>

            {/* Live Attendance Sheet Preview */}
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                LIVE ATTENDANCE SHEET PREVIEW
              </Text>
              <View style={styles.attPreviewCard}>
                {/* Header */}
                <View style={styles.attPreviewHeader}>
                  {documentBranding.logoDataUrl ? (
                    <Image
                      source={{ uri: documentBranding.logoDataUrl }}
                      style={styles.attPreviewLogo}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={styles.attPreviewLogoFallback}>
                      <Feather name="award" size={16} color="#0D2A5C" />
                    </View>
                  )}
                  <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 4 }}>
                    <Text style={styles.attPreviewSchool} numberOfLines={2}>
                      {SCHOOL_INFO.name.toUpperCase()}
                    </Text>
                    <Text style={styles.attPreviewAddr} numberOfLines={1}>
                      {shortAddrTitle}
                    </Text>
                    <View style={styles.attGoldBar} />
                    <Text style={styles.attMotto} numberOfLines={1}>
                      Knowledge | Discipline | A Brighter Future
                    </Text>
                  </View>
                  <View style={styles.attBadgeBox}>
                    <Text style={styles.attBadgeText}>{'EXAM\nATTENDANCE\nSHEET'}</Text>
                  </View>
                </View>

                {/* Info Box */}
                <View style={styles.attInfoBox}>
                  <View style={styles.attInfoRow}>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Exam: </Text>
                      {attExamination || '—'}
                    </Text>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Date: </Text>
                      {attDate || '—'}
                    </Text>
                  </View>
                  <View style={styles.attInfoRow}>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Class: </Text>
                      {attClassInput || '—'}
                    </Text>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Time: </Text>
                      {attTime || '—'}
                    </Text>
                  </View>
                  <View style={styles.attInfoRow}>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Subject: </Text>
                      {attSubject || '—'}
                    </Text>
                    <Text style={styles.attInfoItem} numberOfLines={1}>
                      <Text style={styles.attInfoKey}>Room: </Text>
                      {attRoomNo || '—'}
                    </Text>
                  </View>
                </View>

                {/* Mini Table Preview */}
                <View style={styles.attTable}>
                  <View style={styles.attTableHead}>
                    <Text style={[styles.attTh, { width: 28 }]}>Sl.</Text>
                    <Text style={[styles.attTh, { width: 34 }]}>Roll</Text>
                    <Text style={[styles.attTh, { flex: 1, textAlign: 'left', paddingLeft: 6 }]}>Student Name</Text>
                    <Text style={[styles.attTh, { width: 24 }]}>P</Text>
                    <Text style={[styles.attTh, { width: 24 }]}>A</Text>
                    <Text style={[styles.attTh, { width: 58 }]}>Sign</Text>
                  </View>
                  {Array.from({ length: 5 }, (_, idx) => {
                    const st = attStudents[idx];
                    return (
                      <View key={idx} style={styles.attTableRow}>
                        <Text style={[styles.attTd, { width: 28 }]}>{idx + 1}</Text>
                        <Text style={[styles.attTd, { width: 34 }]}>{st?.rollNumber || ''}</Text>
                        <Text
                          style={[styles.attTd, { flex: 1, textAlign: 'left', paddingLeft: 6 }]}
                          numberOfLines={1}
                        >
                          {st?.name || ''}
                        </Text>
                        <Text style={[styles.attTd, { width: 24 }]} />
                        <Text style={[styles.attTd, { width: 24 }]} />
                        <Text style={[styles.attTd, { width: 58 }]} />
                      </View>
                    );
                  })}
                </View>

                <Text style={styles.attPreviewFootnote}>
                  {attStudents.length > 0
                    ? `Includes all ${attStudents.length} active & inactive student${attStudents.length !== 1 ? 's' : ''} with roomy rows and no extra blank rows (${attPageCount} A4 page${attPageCount !== 1 ? 's' : ''}).`
                    : `Generates a clean ${ATTENDANCE_ROWS_PER_PAGE}-row blank A4 exam attendance sheet with totals & invigilator signature box.`}
                </Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* Sticky Action Bar */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            bottom: tabBarClearance,
          },
        ]}
      >
        {busyAction ? (
          <View style={styles.busyBar}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.busyText, { color: colors.text }]}>{progressText || 'Please wait…'}</Text>
          </View>
        ) : (
          <View style={styles.footerBtnRow}>
            <TouchableOpacity
              testID="exam-sheet-print-btn"
              style={[styles.printBtn, { borderColor: colors.primary, backgroundColor: colors.primary + '12' }]}
              onPress={handlePrint}
              activeOpacity={0.82}
            >
              <Feather name="printer" size={17} color={colors.primary} />
              <Text style={[styles.printBtnText, { color: colors.primary }]}>Print</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="exam-sheet-download-btn"
              style={[styles.downloadBtn, { backgroundColor: colors.primary }]}
              onPress={handleDownloadPdf}
              activeOpacity={0.85}
            >
              <Feather name="download" size={17} color="#fff" />
              <Text style={styles.downloadBtnText}>Download PDF</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <PDFSavedModal
        visible={savedModal.visible}
        filename={savedModal.filename}
        fileUri={savedModal.fileUri}
        onDismiss={() => setSavedModal({ visible: false, filename: '', fileUri: null })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { fontSize: 17, fontWeight: '800' },
  topSub: { fontSize: 12, marginTop: 1 },

  segmentWrap: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    marginBottom: 16,
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  segmentText: { fontSize: 13, fontWeight: '700' },

  sectionBlock: { marginBottom: 16 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  chipRow: { gap: 8, paddingRight: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipText: { fontSize: 12.5, fontWeight: '700' },

  countRow: { flexDirection: 'row', gap: 8 },
  countPill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  countPillMain: { fontSize: 15, fontWeight: '800' },
  countPillSub: { fontSize: 10.5, fontWeight: '600', marginTop: 1 },

  formCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  formCardTitle: { fontSize: 14.5, fontWeight: '800', marginBottom: 10 },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', marginBottom: 5, marginTop: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 8,
    fontSize: 13.5,
    fontWeight: '600',
  },
  twoColRow: { flexDirection: 'row', gap: 10 },

  // Seat Label Live Preview
  seatPreviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#0B3A82',
    padding: 12,
    shadowColor: '#0B3A82',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  seatPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  seatPreviewLogo: { width: 42, height: 42, borderRadius: 21 },
  seatPreviewLogoFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderColor: '#0B3A82',
    backgroundColor: '#EEF5FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatPreviewSchool: {
    color: '#0B2D6B',
    fontSize: 12.5,
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 15,
  },
  seatPreviewAddr: {
    color: '#1E3A70',
    fontSize: 8.5,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 2,
  },
  seatPreviewBanner: {
    backgroundColor: '#0B357A',
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  seatPreviewSpark: { color: '#7DD3FC', fontSize: 13, fontWeight: '800' },
  seatPreviewExam: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.4,
    flex: 1,
    textAlign: 'center',
  },
  seatPreviewTable: {
    borderWidth: 1.5,
    borderColor: '#2E62AD',
    borderRadius: 6,
    overflow: 'hidden',
  },
  seatPreviewTableHead: {
    flexDirection: 'row',
    backgroundColor: '#BEE3FF',
    borderBottomWidth: 1.5,
    borderBottomColor: '#2E62AD',
  },
  seatPreviewTableBody: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    minHeight: 34,
  },
  seatPreviewCell: { flex: 1, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
  seatPreviewValCell: { flex: 1, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  seatPreviewCellBorder: { borderRightWidth: 1.5, borderRightColor: '#2E62AD' },
  seatPreviewTh: { color: '#0B2D6B', fontSize: 10, fontWeight: '900' },
  seatPreviewVal: { color: '#0F172A', fontSize: 12, fontWeight: '800' },
  seatPreviewFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  seatPreviewLine: { flex: 1, height: 1, backgroundColor: '#5C8ED6' },
  seatPreviewTagline: {
    color: '#0B357A',
    fontSize: 10,
    fontWeight: '700',
    fontStyle: 'italic',
  },

  // Attendance Sheet Live Preview
  attPreviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    padding: 12,
    overflow: 'hidden',
  },
  attPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  attPreviewLogo: { width: 38, height: 38 },
  attPreviewLogoFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: '#0D2A5C',
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attPreviewSchool: {
    color: '#0D2A5C',
    fontSize: 10.5,
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 13,
  },
  attPreviewAddr: { color: '#1E293B', fontSize: 8.5, fontWeight: '700', marginTop: 1 },
  attGoldBar: { width: '75%', height: 2, backgroundColor: '#EAB308', marginVertical: 3, borderRadius: 1 },
  attMotto: { color: '#0D2A5C', fontSize: 7.5, fontStyle: 'italic', fontWeight: '700' },
  attBadgeBox: {
    backgroundColor: '#0B3578',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#EAB308',
    paddingHorizontal: 7,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attBadgeText: {
    color: '#FFFFFF',
    fontSize: 7.5,
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 9.5,
  },
  attInfoBox: {
    backgroundColor: '#E7F3FF',
    borderColor: '#4A89DC',
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    gap: 3,
    marginBottom: 8,
  },
  attInfoRow: { flexDirection: 'row', gap: 8 },
  attInfoItem: { flex: 1, fontSize: 10, color: '#0F172A', fontWeight: '600' },
  attInfoKey: { color: '#0D2A5C', fontWeight: '800' },

  attTable: {
    borderWidth: 1,
    borderColor: '#3B6CB7',
    borderRadius: 4,
    overflow: 'hidden',
  },
  attTableHead: {
    flexDirection: 'row',
    backgroundColor: '#D6ECFF',
    borderBottomWidth: 1,
    borderBottomColor: '#3B6CB7',
    paddingVertical: 5,
  },
  attTh: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#0D2A5C',
    textAlign: 'center',
  },
  attTableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: '#CBD5E1',
    paddingVertical: 4,
    backgroundColor: '#FFFFFF',
  },
  attTd: {
    fontSize: 9.5,
    color: '#0F172A',
    fontWeight: '600',
    textAlign: 'center',
  },
  attPreviewFootnote: {
    fontSize: 10.5,
    color: '#475569',
    marginTop: 8,
    textAlign: 'center',
    fontWeight: '500',
  },

  // Sticky Footer
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  footerBtnRow: { flexDirection: 'row', gap: 10 },
  printBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 13,
  },
  printBtnText: { fontSize: 14.5, fontWeight: '800' },
  downloadBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
  },
  downloadBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  busyText: { fontSize: 13.5, fontWeight: '700' },
});
