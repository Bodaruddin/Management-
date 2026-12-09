import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { TeacherAttendanceRecord } from '@/context/AppContext';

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDayPlural(count: number): string {
  return `${count} ${count === 1 ? 'Day' : 'Days'}`;
}

export default function TeacherAttendanceHistoryView({
  records,
  holidays,
  today,
  bottomPad,
  formatTime,
}: {
  records: TeacherAttendanceRecord[];
  holidays: Array<{ id: string; date: string; name: string }>;
  today: string;
  bottomPad: number;
  formatTime: (iso?: string) => string;
}) {
  const initialDate = useMemo(() => {
    const parts = today.split('-').map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      return { year: parts[0], month: parts[1] - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [today]);

  const [calYear, setCalYear] = useState(initialDate.year);
  const [calMonth, setCalMonth] = useState(initialDate.month);
  const [selectedIso, setSelectedIso] = useState<string | null>(null);

  const monthPrefix = `${calYear}-${pad2(calMonth + 1)}`;

  const { entriesByDate, sortedMonthEntries, summary } = useMemo(() => {
    const map = new Map<string, MergedDayEntry>();

    for (const record of records) {
      if (!record.date || !record.date.startsWith(monthPrefix)) continue;
      const iso = record.date.slice(0, 10);
      map.set(iso, {
        id: record.id,
        date: iso,
        status: record.status,
        checkInAt: record.checkInAt,
        checkOutAt: record.checkOutAt,
        holidayName: record.status === 'holiday'
          ? (record.note?.replace(/^System — /, '') || 'Holiday')
          : undefined,
        note: record.note,
      });
    }

    for (const holiday of holidays) {
      if (!holiday.date || !holiday.date.startsWith(monthPrefix)) continue;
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

    const list = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
    const present = list.filter(e => e.status === 'present').length;
    const late = list.filter(e => e.status === 'late').length;
    const absent = list.filter(e => e.status === 'absent').length;
    const holiday = list.filter(e => e.status === 'holiday').length;
    const leave = list.filter(e => e.status === 'leave').length;
    const attendedDays = present + late;
    const totalDays = attendedDays + absent + leave;
    const pct = totalDays > 0 ? (attendedDays / totalDays) * 100 : 0;

    return {
      entriesByDate: map,
      sortedMonthEntries: list,
      summary: {
        present,
        late,
        attendedDays,
        absent,
        holiday,
        leave,
        totalDays,
        pct,
      },
    };
  }, [records, holidays, monthPrefix]);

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
        entry: entriesByDate.get(isoDate) ?? null,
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
  }, [calYear, calMonth, entriesByDate]);

  const shiftMonth = (delta: number) => {
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
    setSelectedIso(null);
  };

  const selectedEntry = selectedIso ? entriesByDate.get(selectedIso) ?? null : null;

  // Circular overview ring geometry
  const ringSize = 86;
  const strokeWidth = 10;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, summary.pct));
  const strokeDashoffset = circumference - (circumference * clampedPct) / 100;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[s.scrollContent, { paddingBottom: bottomPad + 12 }]}
    >
      {/* 4 Pastel Summary Cards */}
      <View style={s.statRow}>
        <LinearGradient
          colors={['#D7FCE4', '#ECFDF3']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.statCard, { borderColor: '#A7F3C9' }]}
        >
          <View style={s.statTopRow}>
            <View style={[s.statBadgeCircle, { backgroundColor: '#16A34A' }]}>
              <Feather name="check" size={14} color="#FFFFFF" />
            </View>
            <Text style={[s.statCount, { color: '#14532D' }]}>{summary.attendedDays}</Text>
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
              <Feather name="x" size={14} color="#FFFFFF" />
            </View>
            <Text style={[s.statCount, { color: '#991B1B' }]}>{summary.absent}</Text>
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
            <MaterialCommunityIcons name="calendar-star" size={24} color="#5B21F5" />
            <Text style={[s.statCount, { color: '#312E81' }]}>{summary.holiday}</Text>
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
            <MaterialCommunityIcons name="calendar-month" size={23} color="#1D4ED8" />
            <Text style={[s.statCount, { color: '#1E3A8A' }]}>{summary.totalDays}</Text>
          </View>
          <Text style={[s.statLabel, { color: '#1D4ED8' }]} numberOfLines={1}>
            Total Days
          </Text>
        </LinearGradient>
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

      {/* Month Overview Card */}
      <View style={s.overviewCard}>
        <View style={s.overviewHeader}>
          <View style={s.overviewTitleRow}>
            <MaterialCommunityIcons name="poll" size={20} color="#5B3DF5" />
            <Text style={s.overviewTitle}>Month Overview</Text>
          </View>
          <Text style={s.overviewAttLabel}>
            Attendance:{' '}
            <Text style={s.overviewAttPct}>{summary.pct.toFixed(1)}%</Text>
          </Text>
        </View>

        <View style={s.overviewBody}>
          {/* Circular Ring */}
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
              {clampedPct > 0 && (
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
              <Text style={s.ringPctText}>{Math.round(summary.pct)}%</Text>
            </View>
          </View>

          {/* Breakdown Rows */}
          <View style={s.breakdownCol}>
            <View style={s.breakdownRow}>
              <View style={[s.glowDot, { backgroundColor: '#16A34A' }]} />
              <Text style={s.breakdownLabel}>Present</Text>
              <Text style={s.breakdownValue}>{formatDayPlural(summary.attendedDays)}</Text>
            </View>

            {summary.late > 0 && (
              <View style={s.breakdownRow}>
                <View style={[s.glowDot, { backgroundColor: '#F59E0B' }]} />
                <Text style={s.breakdownLabel}>Late</Text>
                <Text style={s.breakdownValue}>{formatDayPlural(summary.late)}</Text>
              </View>
            )}

            <View style={s.breakdownRow}>
              <View style={[s.glowDot, { backgroundColor: '#EF4444' }]} />
              <Text style={s.breakdownLabel}>Absent</Text>
              <Text style={s.breakdownValue}>{formatDayPlural(summary.absent)}</Text>
            </View>

            <View style={s.breakdownRow}>
              <View style={[s.glowDot, { backgroundColor: '#F59E0B' }]} />
              <Text style={s.breakdownLabel}>Holiday</Text>
              <Text style={s.breakdownValue}>{formatDayPlural(summary.holiday)}</Text>
            </View>
          </View>

          <View style={s.overviewDivider} />

          {/* Total Days Pill Card */}
          <View style={s.totalDaysBox}>
            <View style={s.totalDaysTop}>
              <MaterialCommunityIcons name="calendar-check" size={16} color="#5B3DF5" />
              <Text style={s.totalDaysLabel}>Total Days</Text>
            </View>
            <Text style={s.totalDaysNum}>{summary.totalDays}</Text>
          </View>
        </View>
      </View>

      {/* Monthly Check-In / Check-Out Logs */}
      {sortedMonthEntries.length > 0 && (
        <View style={s.logsSection}>
          <Text style={s.logsHeading}>
            Daily Logs · {SHORT_MONTH_NAMES[calMonth]} {calYear}
          </Text>
          {sortedMonthEntries.map(item => {
            const color =
              item.status === 'present'
                ? '#16A34A'
                : item.status === 'late'
                  ? '#D97706'
                  : item.status === 'absent'
                    ? '#DC2626'
                    : item.status === 'holiday'
                      ? '#4F46E5'
                      : '#7C3AED';
            const title =
              item.status === 'holiday'
                ? item.holidayName || 'Holiday'
                : item.status === 'late'
                  ? 'Late'
                  : item.status === 'absent'
                    ? 'Absent'
                    : item.status === 'leave'
                      ? 'Leave'
                      : 'Present';
            const subtitle =
              item.status === 'holiday'
                ? 'School holiday'
                : `In ${formatTime(item.checkInAt)} · Out ${formatTime(item.checkOutAt)}`;

            return (
              <View key={item.id} style={s.logCard}>
                <View style={[s.logDateBadge, { backgroundColor: color + '18' }]}>
                  <Text style={[s.logDateDay, { color }]}>{item.date.slice(8, 10)}</Text>
                  <Text style={s.logDateMonth}>{SHORT_MONTH_NAMES[calMonth]}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.logTitle}>{title}</Text>
                  <Text style={s.logMeta}>{subtitle}</Text>
                </View>
                <Text style={[s.logStatus, { color }]}>{item.status.toUpperCase()}</Text>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
  },

  // 4 Pastel Stat Cards
  statRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  statCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  statTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 6,
  },
  statBadgeCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statCount: {
    fontSize: 20,
    fontWeight: '800',
    includeFontPadding: false,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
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

  // Month Overview Card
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
  },
  overviewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  overviewTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#141B4D',
  },
  overviewAttLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E2A78',
  },
  overviewAttPct: {
    fontSize: 14,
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

  // Daily Logs below overview
  logsSection: {
    marginTop: 18,
  },
  logsHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E255E',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  logCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#EAEBFB',
    padding: 12,
    marginBottom: 8,
    shadowColor: '#1E1B5E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  logDateBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logDateDay: {
    fontSize: 16,
    fontWeight: '800',
    includeFontPadding: false,
  },
  logDateMonth: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    marginTop: 1,
  },
  logTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#141B4D',
  },
  logMeta: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  logStatus: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
