import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import {
  Teacher,
  TeacherAttendanceRecord,
  TeacherHoliday,
} from '@/context/AppContext';

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type DayEntryStatus = 'present' | 'late' | 'absent' | 'leave' | 'holiday';

interface MergedDayEntry {
  id: string;
  date: string;
  status: DayEntryStatus;
  checkInAt?: string;
  checkOutAt?: string;
  holidayName?: string;
  note?: string;
}

interface CalendarCell {
  key: string;
  day: number | null;
  isoDate: string | null;
  entry: MergedDayEntry | null;
}

interface AttendanceSummary {
  present: number;
  late: number;
  attendedDays: number;
  absent: number;
  holiday: number;
  leave: number;
  totalDays: number;
  pct: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDayPlural(count: number): string {
  return `${count} ${count === 1 ? 'Day' : 'Days'}`;
}

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = Date.now();
  // Guard against future timestamps saved by unoffset UTC bug (e.g. 14:00 UTC = 19:30 IST)
  if (date.getTime() > now + 60_000) {
    const adjusted = new Date(date.getTime() - 5.5 * 3600 * 1000);
    if (adjusted.getTime() <= now) {
      return adjusted.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildMergedEntries(
  records: TeacherAttendanceRecord[],
  holidays: TeacherHoliday[],
  monthPrefix?: string
): Map<string, MergedDayEntry> {
  const map = new Map<string, MergedDayEntry>();

  for (const record of records) {
    if (!record.date) continue;
    if (monthPrefix && !record.date.startsWith(monthPrefix)) continue;
    const iso = record.date.slice(0, 10);
    map.set(iso, {
      id: record.id,
      date: iso,
      status: record.status,
      checkInAt: record.checkInAt,
      checkOutAt: record.checkOutAt,
      holidayName:
        record.status === 'holiday'
          ? record.note?.replace(/^System — /, '') || 'Holiday'
          : undefined,
      note: record.note,
    });
  }

  for (const holiday of holidays) {
    if (!holiday.date) continue;
    if (monthPrefix && !holiday.date.startsWith(monthPrefix)) continue;
    const iso = holiday.date.slice(0, 10);
    const existing = map.get(iso);
    if (!existing) {
      map.set(iso, {
        id: `holiday-${holiday.id}`,
        date: iso,
        status: 'holiday',
        holidayName: holiday.name,
      });
    } else if (existing.status === 'holiday' && !existing.holidayName) {
      map.set(iso, { ...existing, holidayName: holiday.name });
    }
  }

  return map;
}

function summarizeEntries(entries: Iterable<MergedDayEntry>): AttendanceSummary {
  let present = 0;
  let late = 0;
  let absent = 0;
  let holiday = 0;
  let leave = 0;

  for (const entry of entries) {
    if (entry.status === 'present') present += 1;
    else if (entry.status === 'late') late += 1;
    else if (entry.status === 'absent') absent += 1;
    else if (entry.status === 'holiday') holiday += 1;
    else if (entry.status === 'leave') leave += 1;
  }

  const attendedDays = present + late;
  const totalDays = attendedDays + absent + leave;
  const pct = totalDays > 0 ? (attendedDays / totalDays) * 100 : 0;

  return {
    present,
    late,
    attendedDays,
    absent,
    holiday,
    leave,
    totalDays,
    pct,
  };
}

function getTeacherInitials(name?: string): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'T';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export default function AdminTeacherAttendanceModal({
  teacher,
  records,
  holidays,
  onClose,
}: {
  teacher: Teacher | null;
  records: TeacherAttendanceRecord[];
  holidays: TeacherHoliday[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const topPad = Platform.OS === 'web' ? 24 : Math.max(insets.top, 14);
  const bottomPad = Platform.OS === 'web' ? 32 : Math.max(insets.bottom, 18) + 16;

  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedIso, setSelectedIso] = useState<string | null>(null);

  useEffect(() => {
    if (teacher?.id) {
      const current = new Date();
      setCalYear(current.getFullYear());
      setCalMonth(current.getMonth());
      setSelectedIso(null);
    }
  }, [teacher?.id]);

  const teacherRecords = useMemo(() => {
    if (!teacher) return [];
    return records.filter(r => r.teacherId === teacher.id);
  }, [records, teacher]);

  // All-time total attendance details across every recorded date + merged holidays
  const allTimeSummary = useMemo(() => {
    const allEntries = buildMergedEntries(teacherRecords, holidays);
    return summarizeEntries(allEntries.values());
  }, [teacherRecords, holidays]);

  // Selected calendar month entries + summary
  const monthPrefix = `${calYear}-${pad2(calMonth + 1)}`;

  const { monthEntriesByDate, monthSummary } = useMemo(() => {
    const map = buildMergedEntries(teacherRecords, holidays, monthPrefix);
    return {
      monthEntriesByDate: map,
      monthSummary: summarizeEntries(map.values()),
    };
  }, [teacherRecords, holidays, monthPrefix]);

  const calendarWeeks = useMemo(() => {
    const firstWeekday = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: CalendarCell[] = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ key: `lead-${i}`, day: null, isoDate: null, entry: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const isoDate = `${calYear}-${pad2(calMonth + 1)}-${pad2(day)}`;
      cells.push({
        key: isoDate,
        day,
        isoDate,
        entry: monthEntriesByDate.get(isoDate) ?? null,
      });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i += 1) {
      cells.push({ key: `trail-${i}`, day: null, isoDate: null, entry: null });
    }

    const weeks: CalendarCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [calYear, calMonth, monthEntriesByDate]);

  const shiftMonth = (delta: number) => {
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
    setSelectedIso(null);
  };

  const selectedEntry = selectedIso ? monthEntriesByDate.get(selectedIso) ?? null : null;

  // Month Overview circular ring geometry
  const ringSize = 86;
  const strokeWidth = 10;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedMonthPct = Math.max(0, Math.min(100, monthSummary.pct));
  const strokeDashoffset = circumference - (circumference * clampedMonthPct) / 100;

  const clampedAllTimePct = Math.max(0, Math.min(100, allTimeSummary.pct));
  const subtitle = teacher?.subject
    ? `${teacher.subject} · Attendance Report`
    : 'Teacher Attendance Report';

  return (
    <Modal
      visible={!!teacher}
      animationType="slide"
      statusBarTranslucent={false}
      onRequestClose={onClose}
    >
      <View style={s.root}>
        {/* Blue-Violet Gradient Header matching Teacher Panel */}
        <LinearGradient
          colors={['#4F22E8', '#1C22B8', '#0D52FF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.heroHeader, { paddingTop: topPad + 4 }]}
        >
          <TouchableOpacity
            onPress={onClose}
            style={s.heroBackBtn}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityLabel="Close teacher attendance report"
          >
            <Feather name="arrow-left" size={21} color="#FFFFFF" />
          </TouchableOpacity>

          <View style={s.heroHeaderCenter}>
            <View style={s.heroTitleRow}>
              <MaterialCommunityIcons name="shield-check" size={23} color="#4ADE80" />
              <Text style={s.heroHeaderTitle} numberOfLines={1}>
                {teacher?.name ?? 'Teacher'}
              </Text>
            </View>
            <Text style={s.heroHeaderSub} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>

          <View style={s.heroAvatarBadge} accessibilityElementsHidden>
            <Text style={s.heroAvatarText}>{getTeacherInitials(teacher?.name)}</Text>
          </View>
        </LinearGradient>

        {/* Rounded Sheet Body */}
        <View style={s.bodySheet}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.scrollContent, { paddingBottom: bottomPad }]}
          >
            {/* All-Time Total Attendance Details Card */}
            <View style={s.totalDetailsCard}>
              <View style={s.totalDetailsHeader}>
                <View style={s.totalDetailsTitleRow}>
                  <MaterialCommunityIcons name="chart-box-outline" size={20} color="#5B3DF5" />
                  <Text style={s.totalDetailsTitle}>Total Attendance</Text>
                  <View style={s.allTimeBadge}>
                    <Text style={s.allTimeBadgeText}>ALL TIME</Text>
                  </View>
                </View>
                <Text style={s.overallAttLabel}>
                  <Text style={s.overallAttPct}>{allTimeSummary.pct.toFixed(1)}%</Text>
                </Text>
              </View>

              {/* 4 Pastel Summary Cards (All-Time Totals) */}
              <View style={s.statRow}>
                <LinearGradient
                  colors={['#D7FCE4', '#ECFDF3']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.statCard, { borderColor: '#A7F3C9' }]}
                >
                  <View style={s.statTopRow}>
                    <View style={[s.statBadgeCircle, { backgroundColor: '#16A34A' }]}>
                      <Feather name="check" size={13} color="#FFFFFF" />
                    </View>
                    <Text style={[s.statCount, { color: '#14532D' }]}>
                      {allTimeSummary.attendedDays}
                    </Text>
                  </View>
                  <Text style={[s.statLabel, { color: '#15803D' }]} numberOfLines={1}>
                    Present
                  </Text>
                </LinearGradient>

                <LinearGradient
                  colors={['#FFE0E4', '#FFF1F3']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.statCard, { borderColor: '#FECDD3' }]}
                >
                  <View style={s.statTopRow}>
                    <View style={[s.statBadgeCircle, { backgroundColor: '#EF4444' }]}>
                      <Feather name="x" size={13} color="#FFFFFF" />
                    </View>
                    <Text style={[s.statCount, { color: '#991B1B' }]}>
                      {allTimeSummary.absent}
                    </Text>
                  </View>
                  <Text style={[s.statLabel, { color: '#B91C1C' }]} numberOfLines={1}>
                    Absent
                  </Text>
                </LinearGradient>

                <LinearGradient
                  colors={['#EBE5FF', '#F5F2FF']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.statCard, { borderColor: '#D8CEFE' }]}
                >
                  <View style={s.statTopRow}>
                    <MaterialCommunityIcons name="calendar-star" size={22} color="#5B21F5" />
                    <Text style={[s.statCount, { color: '#312E81' }]}>
                      {allTimeSummary.holiday}
                    </Text>
                  </View>
                  <Text style={[s.statLabel, { color: '#4338CA' }]} numberOfLines={1}>
                    Holiday
                  </Text>
                </LinearGradient>

                <LinearGradient
                  colors={['#D9EAFE', '#EFF6FF']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[s.statCard, { borderColor: '#BFDBFE' }]}
                >
                  <View style={s.statTopRow}>
                    <MaterialCommunityIcons name="calendar-month" size={21} color="#1D4ED8" />
                    <Text style={[s.statCount, { color: '#1E3A8A' }]}>
                      {allTimeSummary.totalDays}
                    </Text>
                  </View>
                  <Text style={[s.statLabel, { color: '#1D4ED8' }]} numberOfLines={1}>
                    Total Days
                  </Text>
                </LinearGradient>
              </View>

              {/* Overall Attendance Progress Bar + Late / Leave pills when present */}
              <View style={s.overallProgressWrap}>
                <View style={s.overallProgressTrack}>
                  <LinearGradient
                    colors={['#5B21F5', '#2563EB']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[
                      s.overallProgressFill,
                      { width: `${Math.max(clampedAllTimePct, clampedAllTimePct > 0 ? 4 : 0)}%` },
                    ]}
                  />
                </View>
                {(allTimeSummary.late > 0 || allTimeSummary.leave > 0) && (
                  <View style={s.extraPillsRow}>
                    {allTimeSummary.late > 0 && (
                      <View style={[s.extraPill, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}>
                        <Feather name="clock" size={11} color="#C2410C" />
                        <Text style={[s.extraPillText, { color: '#C2410C' }]}>
                          Late: {formatDayPlural(allTimeSummary.late)}
                        </Text>
                      </View>
                    )}
                    {allTimeSummary.leave > 0 && (
                      <View style={[s.extraPill, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}>
                        <Feather name="send" size={11} color="#5B21B6" />
                        <Text style={[s.extraPillText, { color: '#5B21B6' }]}>
                          Approved Leave: {formatDayPlural(allTimeSummary.leave)}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            </View>

            {/* Interactive Monthly Calendar Card */}
            <View style={s.calendarCard}>
              <View style={s.calHeader}>
                <TouchableOpacity
                  onPress={() => shiftMonth(-1)}
                  activeOpacity={0.75}
                  style={s.calNavBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                >
                  <Feather name="chevron-left" size={20} color="#141B4D" />
                </TouchableOpacity>

                <View style={s.calTitleRow}>
                  <MaterialCommunityIcons name="calendar-month" size={24} color="#5B3DF5" />
                  <Text style={s.calMonthTitle}>
                    {FULL_MONTH_NAMES[calMonth]} {calYear}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => shiftMonth(1)}
                  activeOpacity={0.75}
                  style={s.calNavBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                >
                  <Feather name="chevron-right" size={20} color="#141B4D" />
                </TouchableOpacity>
              </View>

              {/* Weekday Strip */}
              <View style={s.weekdayStrip}>
                {WEEKDAYS.map(day => (
                  <Text key={day} style={s.weekdayText}>
                    {day}
                  </Text>
                ))}
              </View>

              {/* Calendar Grid */}
              <View style={s.calGrid}>
                {calendarWeeks.map((week, wIdx) => (
                  <View key={`week-${wIdx}`} style={s.calWeekRow}>
                    {week.map(cell => {
                      if (cell.day === null) {
                        return (
                          <View key={cell.key} style={s.emptyTile}>
                            <Text style={s.emptyDash}>—</Text>
                          </View>
                        );
                      }

                      const status = cell.entry?.status ?? null;
                      const isSelected = cell.isoDate === selectedIso;

                      let tileBg = '#F9FAFF';
                      let tileBorder = '#E6E9F8';
                      let numColor = '#141B4D';

                      if (status === 'present') {
                        tileBg = '#A8F5C8';
                        tileBorder = '#6EE7A8';
                        numColor = '#065F46';
                      } else if (status === 'late') {
                        tileBg = '#FED7AA';
                        tileBorder = '#FDBA74';
                        numColor = '#9A3412';
                      } else if (status === 'absent') {
                        tileBg = '#FFD4DB';
                        tileBorder = '#FDA4AF';
                        numColor = '#9F1239';
                      } else if (status === 'holiday') {
                        tileBg = '#FDE68A';
                        tileBorder = '#FCD34D';
                        numColor = '#78350F';
                      } else if (status === 'leave') {
                        tileBg = '#E0D9FE';
                        tileBorder = '#C4B5FD';
                        numColor = '#4C1D95';
                      }

                      return (
                        <TouchableOpacity
                          key={cell.key}
                          activeOpacity={0.78}
                          onPress={() =>
                            setSelectedIso(prev => (prev === cell.isoDate ? null : cell.isoDate))
                          }
                          style={[
                            s.dayTile,
                            { backgroundColor: tileBg, borderColor: tileBorder },
                            isSelected && s.dayTileSelected,
                          ]}
                        >
                          {status === 'present' ? (
                            <View style={s.tileInlineRow}>
                              <View style={[s.miniStatusDot, { backgroundColor: '#16A34A' }]}>
                                <Feather name="check" size={9} color="#FFFFFF" />
                              </View>
                              <Text style={[s.dayNumCompact, { color: numColor }]}>{cell.day}</Text>
                            </View>
                          ) : status === 'late' ? (
                            <View style={s.tileInlineRow}>
                              <View style={[s.miniStatusDot, { backgroundColor: '#D97706' }]}>
                                <Feather name="clock" size={8} color="#FFFFFF" />
                              </View>
                              <Text style={[s.dayNumCompact, { color: numColor }]}>{cell.day}</Text>
                            </View>
                          ) : status === 'absent' ? (
                            <View style={s.tileInlineRow}>
                              <View style={[s.miniStatusDot, { backgroundColor: '#EF4444' }]}>
                                <Feather name="x" size={9} color="#FFFFFF" />
                              </View>
                              <Text style={[s.dayNumCompact, { color: numColor }]}>{cell.day}</Text>
                            </View>
                          ) : status === 'holiday' ? (
                            <View style={s.tileInlineRow}>
                              <MaterialCommunityIcons name="palm-tree" size={14} color="#C26D00" />
                              <Text style={[s.dayNumCompact, { color: numColor }]}>{cell.day}</Text>
                            </View>
                          ) : status === 'leave' ? (
                            <View style={s.tileInlineRow}>
                              <View style={[s.miniStatusDot, { backgroundColor: '#6D28D9' }]}>
                                <Feather name="send" size={7} color="#FFFFFF" />
                              </View>
                              <Text style={[s.dayNumCompact, { color: numColor }]}>{cell.day}</Text>
                            </View>
                          ) : (
                            <Text style={[s.dayNum, { color: numColor }]}>{cell.day}</Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>

              {/* Tap-to-inspect Selected Day Detail */}
              {selectedIso && (
                <View style={s.selectedDayBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.selectedDayDate}>
                      {parseInt(selectedIso.slice(8, 10), 10)} {SHORT_MONTH_NAMES[calMonth]} {calYear}
                    </Text>
                    <Text style={s.selectedDayMeta}>
                      {!selectedEntry
                        ? 'No attendance record on this date'
                        : selectedEntry.status === 'holiday'
                          ? selectedEntry.holidayName || 'School holiday'
                          : selectedEntry.status === 'absent'
                            ? selectedEntry.note || 'No check-in was recorded'
                            : selectedEntry.status === 'leave'
                              ? selectedEntry.note || 'Approved leave'
                              : `In ${formatTime(selectedEntry.checkInAt)} · Out ${formatTime(selectedEntry.checkOutAt)}`}
                    </Text>
                  </View>
                  {selectedEntry && (
                    <View
                      style={[
                        s.selectedStatusPill,
                        {
                          backgroundColor:
                            selectedEntry.status === 'present'
                              ? '#DCFCE7'
                              : selectedEntry.status === 'late'
                                ? '#FFEDD5'
                                : selectedEntry.status === 'absent'
                                  ? '#FFE4E6'
                                  : selectedEntry.status === 'holiday'
                                    ? '#FEF3C7'
                                    : '#EDE9FE',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          s.selectedStatusText,
                          {
                            color:
                              selectedEntry.status === 'present'
                                ? '#15803D'
                                : selectedEntry.status === 'late'
                                  ? '#C2410C'
                                  : selectedEntry.status === 'absent'
                                    ? '#DC2626'
                                    : selectedEntry.status === 'holiday'
                                      ? '#B45309'
                                      : '#5B21B6',
                          },
                        ]}
                      >
                        {selectedEntry.status.toUpperCase()}
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Below Calendar: This Month Attendance (Month Overview Card) */}
            <View style={s.overviewCard}>
              <View style={s.overviewHeader}>
                <View style={s.overviewTitleRow}>
                  <MaterialCommunityIcons name="poll" size={20} color="#5B3DF5" />
                  <Text style={s.overviewTitle}>
                    Month Overview
                  </Text>
                  <Text style={s.overviewMonthTag}>
                    {SHORT_MONTH_NAMES[calMonth]} {calYear}
                  </Text>
                </View>
                <Text style={s.overviewAttLabel}>
                  Attendance:{' '}
                  <Text style={s.overviewAttPct}>{monthSummary.pct.toFixed(1)}%</Text>
                </Text>
              </View>

              <View style={s.overviewBody}>
                {/* Circular Progress Ring */}
                <View style={s.ringWrap}>
                  <Svg width={ringSize} height={ringSize}>
                    <Circle
                      cx={ringSize / 2}
                      cy={ringSize / 2}
                      r={radius}
                      stroke="#E4E6FA"
                      strokeWidth={strokeWidth}
                      fill="transparent"
                    />
                    {clampedMonthPct > 0 && (
                      <Circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={radius}
                        stroke="#5B21F5"
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        fill="transparent"
                        strokeDasharray={`${circumference} ${circumference}`}
                        strokeDashoffset={strokeDashoffset}
                        transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                      />
                    )}
                  </Svg>
                  <View style={s.ringCenter} pointerEvents="none">
                    <Text style={s.ringPctText}>{Math.round(monthSummary.pct)}%</Text>
                  </View>
                </View>

                {/* This Month Breakdown Rows */}
                <View style={s.breakdownCol}>
                  <View style={s.breakdownRow}>
                    <View style={[s.glowDot, { backgroundColor: '#16A34A' }]} />
                    <Text style={s.breakdownLabel}>Present</Text>
                    <Text style={s.breakdownValue}>
                      {formatDayPlural(monthSummary.attendedDays)}
                    </Text>
                  </View>

                  {monthSummary.late > 0 && (
                    <View style={s.breakdownRow}>
                      <View style={[s.glowDot, { backgroundColor: '#F59E0B' }]} />
                      <Text style={s.breakdownLabel}>Late</Text>
                      <Text style={s.breakdownValue}>{formatDayPlural(monthSummary.late)}</Text>
                    </View>
                  )}

                  <View style={s.breakdownRow}>
                    <View style={[s.glowDot, { backgroundColor: '#EF4444' }]} />
                    <Text style={s.breakdownLabel}>Absent</Text>
                    <Text style={s.breakdownValue}>{formatDayPlural(monthSummary.absent)}</Text>
                  </View>

                  {monthSummary.leave > 0 && (
                    <View style={s.breakdownRow}>
                      <View style={[s.glowDot, { backgroundColor: '#7C3AED' }]} />
                      <Text style={s.breakdownLabel}>Leave</Text>
                      <Text style={s.breakdownValue}>{formatDayPlural(monthSummary.leave)}</Text>
                    </View>
                  )}

                  <View style={s.breakdownRow}>
                    <View style={[s.glowDot, { backgroundColor: '#F59E0B' }]} />
                    <Text style={s.breakdownLabel}>Holiday</Text>
                    <Text style={s.breakdownValue}>{formatDayPlural(monthSummary.holiday)}</Text>
                  </View>
                </View>

                <View style={s.overviewDivider} />

                {/* Total Days Pill Card (This Month) */}
                <View style={s.totalDaysBox}>
                  <View style={s.totalDaysTop}>
                    <MaterialCommunityIcons name="calendar-check" size={16} color="#5B3DF5" />
                    <Text style={s.totalDaysLabel}>Total Days</Text>
                  </View>
                  <Text style={s.totalDaysNum}>{monthSummary.totalDays}</Text>
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F3F5FF',
  },

  // Blue-violet Gradient Header
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 30,
    gap: 10,
  },
  heroBackBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroHeaderCenter: {
    flex: 1,
    alignItems: 'center',
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  heroHeaderTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  heroHeaderSub: {
    fontSize: 12.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.86)',
    marginTop: 3,
  },
  heroAvatarBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },

  // Overlapping Rounded Body Sheet
  bodySheet: {
    flex: 1,
    marginTop: -18,
    backgroundColor: '#F3F5FF',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: 'hidden',
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
  },

  // All-Time Total Attendance Details Card
  totalDetailsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6E9FA',
    paddingHorizontal: 12,
    paddingTop: 13,
    paddingBottom: 13,
    marginBottom: 14,
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
  },
  totalDetailsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
    paddingHorizontal: 2,
  },
  totalDetailsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  totalDetailsTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#141B4D',
  },
  allTimeBadge: {
    backgroundColor: '#EEF0FF',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#DDE2FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  allTimeBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#4F46E5',
    letterSpacing: 0.4,
  },
  overallAttLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E2A78',
  },
  overallAttPct: {
    fontSize: 15,
    fontWeight: '800',
    color: '#4F46E5',
  },

  // 4 Pastel Stat Cards
  statRow: {
    flexDirection: 'row',
    gap: 7,
  },
  statCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  statTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginBottom: 5,
  },
  statBadgeCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statCount: {
    fontSize: 18,
    fontWeight: '800',
    includeFontPadding: false,
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  overallProgressWrap: {
    marginTop: 11,
    paddingHorizontal: 2,
  },
  overallProgressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#EAEFFD',
    overflow: 'hidden',
  },
  overallProgressFill: {
    height: '100%',
    borderRadius: 999,
  },
  extraPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 9,
  },
  extraPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  extraPillText: {
    fontSize: 11,
    fontWeight: '700',
  },

  // Calendar Card
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6E9FA',
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 14,
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calNavBtn: {
    width: 38,
    height: 32,
    borderRadius: 12,
    backgroundColor: '#EEF0FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  calMonthTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#141B4D',
    letterSpacing: -0.2,
  },
  weekdayStrip: {
    flexDirection: 'row',
    backgroundColor: '#E9ECFC',
    borderRadius: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  weekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E255E',
  },
  calGrid: {
    gap: 6,
  },
  calWeekRow: {
    flexDirection: 'row',
    gap: 5,
  },
  emptyTile: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#F4F6FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyDash: {
    fontSize: 14,
    fontWeight: '600',
    color: '#94A3B8',
  },
  dayTile: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  dayTileSelected: {
    borderWidth: 2,
    borderColor: '#4F46E5',
  },
  tileInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
  },
  miniStatusDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNum: {
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
  },
  dayNumCompact: {
    fontSize: 12.5,
    fontWeight: '800',
    includeFontPadding: false,
  },
  selectedDayBox: {
    marginTop: 12,
    backgroundColor: '#F4F6FF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E0E5FA',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectedDayDate: {
    fontSize: 13,
    fontWeight: '800',
    color: '#141B4D',
  },
  selectedDayMeta: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#475569',
    marginTop: 2,
  },
  selectedStatusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  selectedStatusText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },

  // Month Overview Card (This Month Attendance)
  overviewCard: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6E9FA',
    paddingHorizontal: 15,
    paddingTop: 14,
    paddingBottom: 16,
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
  },
  overviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF0FA',
    gap: 8,
  },
  overviewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  overviewTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#141B4D',
  },
  overviewMonthTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  overviewAttLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E2A78',
  },
  overviewAttPct: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#4F46E5',
  },
  overviewBody: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 14,
  },
  ringWrap: {
    width: 86,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringPctText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#141B4D',
    includeFontPadding: false,
  },
  breakdownCol: {
    flex: 1,
    paddingLeft: 12,
    paddingRight: 10,
    gap: 8,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  glowDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    marginRight: 7,
  },
  breakdownLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#334155',
  },
  breakdownValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#141B4D',
  },
  overviewDivider: {
    width: 1,
    height: 66,
    backgroundColor: '#E5E8F6',
    marginRight: 10,
  },
  totalDaysBox: {
    backgroundColor: '#EEF0FF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDE2FF',
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 86,
  },
  totalDaysTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  totalDaysLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E2A78',
  },
  totalDaysNum: {
    fontSize: 22,
    fontWeight: '800',
    color: '#141B4D',
    marginTop: 4,
    includeFontPadding: false,
  },
});
