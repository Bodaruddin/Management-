import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { AttendanceRecord } from '@/context/AppContext';

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type DayStatus = 'present' | 'absent' | 'holiday' | 'inactive' | 'none';

interface CalendarCell {
  key: string;
  day: number | null;
  isoDate: string | null;
  status: DayStatus;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatStatusLabel(status: DayStatus): string {
  switch (status) {
    case 'present': return 'Present';
    case 'absent': return 'Absent';
    case 'holiday': return 'Holiday';
    case 'inactive': return 'Inactive';
    default: return 'No Class';
  }
}

export default function AttendanceDetailModal({
  visible,
  studentId,
  studentName,
  studentClass,
  allRecords,
  onClose,
}: {
  visible: boolean;
  studentId: string;
  studentName: string;
  studentClass: string;
  allRecords: AttendanceRecord[];
  onClose: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  const records = useMemo(
    () => allRecords
      .filter(r => r.studentId === studentId)
      .sort((a, b) => a.date.localeCompare(b.date)),
    [allRecords, studentId],
  );

  const {
    presentDays,
    absentDays,
    holidayDays,
    inactiveDays,
    attendanceDays,
    attendancePct,
    dateStatusMap,
    monthMap,
    availableYears,
    latestYear,
    latestMonthIndex,
  } = useMemo(() => {
    let present = 0;
    let absent = 0;
    let holiday = 0;
    let inactive = 0;
    const statusByDate: Record<string, Exclude<DayStatus, 'none'>> = {};
    const byMonth: Record<string, {
      present: string[];
      absent: string[];
      holiday: string[];
      inactive: string[];
    }> = {};
    const yearSet = new Set<number>();

    for (const record of records) {
      if (record.status === 'present') present += 1;
      else if (record.status === 'absent') absent += 1;
      else if (record.status === 'holiday') holiday += 1;
      else if (record.status === 'inactive') inactive += 1;

      if (record.date && record.date.length >= 10) {
        const iso = record.date.slice(0, 10);
        const ym = iso.slice(0, 7);
        const y = parseInt(iso.slice(0, 4), 10);
        if (!Number.isNaN(y)) yearSet.add(y);
        statusByDate[iso] = record.status;
        if (!byMonth[ym]) {
          byMonth[ym] = { present: [], absent: [], holiday: [], inactive: [] };
        }
        byMonth[ym][record.status].push(iso);
      }
    }

    const totalAttDays = present + absent + inactive;
    const pct = totalAttDays > 0 ? Math.round((present / totalAttDays) * 100) : 0;

    const now = new Date();
    const sortedMonthKeys = Object.keys(byMonth).sort().reverse();
    let initYear = now.getFullYear();
    let initMonth = now.getMonth();
    if (sortedMonthKeys.length > 0) {
      const [yStr, mStr] = sortedMonthKeys[0].split('-');
      const parsedY = parseInt(yStr, 10);
      const parsedM = parseInt(mStr, 10) - 1;
      if (!Number.isNaN(parsedY) && !Number.isNaN(parsedM) && parsedM >= 0 && parsedM <= 11) {
        initYear = parsedY;
        initMonth = parsedM;
      }
    }
    yearSet.add(initYear);
    const years = Array.from(yearSet).sort((a, b) => b - a);

    return {
      presentDays: present,
      absentDays: absent,
      holidayDays: holiday,
      inactiveDays: inactive,
      attendanceDays: totalAttDays,
      attendancePct: pct,
      dateStatusMap: statusByDate,
      monthMap: byMonth,
      availableYears: years,
      latestYear: initYear,
      latestMonthIndex: initMonth,
    };
  }, [records]);

  const [calYear, setCalYear] = useState(latestYear);
  const [calMonth, setCalMonth] = useState(latestMonthIndex);
  const [overviewYear, setOverviewYear] = useState(latestYear);
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [selectedDayInfo, setSelectedDayInfo] = useState<{ label: string; status: DayStatus } | null>(null);

  useEffect(() => {
    if (visible) {
      setCalYear(latestYear);
      setCalMonth(latestMonthIndex);
      setOverviewYear(latestYear);
      setShowYearPicker(false);
      setSelectedDayInfo(null);
    }
  }, [visible, studentId, latestYear, latestMonthIndex]);

  const calendarWeeks = useMemo(() => {
    const firstWeekday = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: CalendarCell[] = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ key: `lead-${i}`, day: null, isoDate: null, status: 'none' });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const isoDate = `${calYear}-${pad2(calMonth + 1)}-${pad2(day)}`;
      const status: DayStatus = dateStatusMap[isoDate] ?? 'none';
      cells.push({ key: isoDate, day, isoDate, status });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i += 1) {
      cells.push({ key: `trail-${i}`, day: null, isoDate: null, status: 'none' });
    }

    const weeks: CalendarCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [calYear, calMonth, dateStatusMap]);

  const yearMonths = useMemo(() => {
    const prefix = `${overviewYear}-`;
    return Object.keys(monthMap)
      .filter(k => k.startsWith(prefix))
      .sort()
      .reverse();
  }, [monthMap, overviewYear]);

  const activeCalendarKey = `${calYear}-${pad2(calMonth + 1)}`;
  const activeMonthEntry = monthMap[activeCalendarKey];
  const monthPresentCount = activeMonthEntry?.present.length ?? 0;
  const monthAbsentCount = activeMonthEntry?.absent.length ?? 0;
  const monthHolidayCount = activeMonthEntry?.holiday.length ?? 0;

  const shiftMonth = (delta: number) => {
    const next = new Date(calYear, calMonth + delta, 1);
    const nextY = next.getFullYear();
    const nextM = next.getMonth();
    setCalYear(nextY);
    setCalMonth(nextM);
    setSelectedDayInfo(null);
    if (availableYears.includes(nextY)) {
      setOverviewYear(nextY);
    }
  };

  const jumpToMonth = (yearMonth: string) => {
    const [yStr, mStr] = yearMonth.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10) - 1;
    if (!Number.isNaN(y) && !Number.isNaN(m)) {
      setCalYear(y);
      setCalMonth(m);
      setSelectedDayInfo(null);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const ringSize = 76;
  const strokeWidth = 7;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, attendancePct));
  const strokeDashoffset = circumference - (circumference * clampedPct) / 100;
  const ringColor = clampedPct >= 75 ? '#32E671' : clampedPct >= 50 ? '#FBBF24' : '#F87171';

  const topPad = Math.max(insets.top, 14);
  const bottomPad = Math.max(insets.bottom, 24) + 12;

  const getCellVisuals = (status: DayStatus) => {
    switch (status) {
      case 'present':
        return { bg: '#B4F7D0', border: '#6EE7A8', fg: '#065F46' };
      case 'absent':
        return { bg: '#FFD6DD', border: '#FDA4AF', fg: '#9F1239' };
      case 'holiday':
        return { bg: '#FDE68A', border: '#FCD34D', fg: '#78350F' };
      case 'inactive':
        return { bg: '#E2E8F0', border: '#CBD5E1', fg: '#475569' };
      default:
        return { bg: '#F4F6FB', border: '#E8ECF5', fg: '#64748B' };
    }
  };

  const formatMonthShort = (yearMonth: string) => {
    const [year, month] = yearMonth.split('-');
    const idx = parseInt(month, 10) - 1;
    return `${SHORT_MONTH_NAMES[idx] ?? month} ${year}`;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent={false}
      onRequestClose={onClose}
    >
      <View style={[styles.screen, { paddingTop: topPad }]}>
        {/* Top Navigation Header */}
        <View style={styles.topBar}>
          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.7}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Close attendance report"
          >
            <Feather name="arrow-left" size={22} color="#0F1E46" />
          </TouchableOpacity>
          <Text style={styles.topTitle}>Attendance</Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
        >
          {/* Royal Blue Gradient Hero Card */}
          <LinearGradient
            colors={['#0A227A', '#1342B8', '#1C53E0']}
            start={{ x: 0, y: 0.15 }}
            end={{ x: 1, y: 0.85 }}
            style={styles.heroCard}
          >
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>{getInitials(studentName)}</Text>
            </View>

            <View style={styles.heroDivider} />

            <View style={styles.heroInfo}>
              <Text style={styles.heroName} numberOfLines={2}>
                {studentName}
              </Text>
              <Text style={styles.heroClass} numberOfLines={1}>
                {studentClass}
              </Text>
            </View>

            <View style={styles.ringWrap}>
              <Svg width={ringSize} height={ringSize}>
                <Circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth={strokeWidth}
                  fill="rgba(8, 22, 78, 0.45)"
                />
                <Circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  stroke={ringColor}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  fill="transparent"
                  strokeDasharray={`${circumference} ${circumference}`}
                  strokeDashoffset={strokeDashoffset}
                  transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                />
              </Svg>
              <View style={styles.ringCenter} pointerEvents="none">
                <Text style={styles.ringPct}>{attendancePct}%</Text>
                <Text style={styles.ringLabel}>Attendance</Text>
              </View>
            </View>
          </LinearGradient>

          {/* 4-Column Stat Cards */}
          <View style={styles.statsGrid}>
            <View style={[styles.statCard, { backgroundColor: '#ECF3FF', borderColor: '#DCE8FF' }]}>
              <View style={styles.statIconWrap}>
                <Feather name="calendar" size={21} color="#2563EB" />
              </View>
              <Text style={[styles.statValue, { color: '#0F2557' }]}>{attendanceDays}</Text>
              <Text style={[styles.statLabel, { color: '#3B4E73' }]} numberOfLines={2}>
                Attendance Days
              </Text>
            </View>

            <View style={[styles.statCard, { backgroundColor: '#E9FAF0', borderColor: '#D3F4E1' }]}>
              <View style={[styles.statCircleBadge, { backgroundColor: '#16A34A' }]}>
                <Feather name="check" size={14} color="#FFFFFF" />
              </View>
              <Text style={[styles.statValue, { color: '#15803D' }]}>{presentDays}</Text>
              <Text style={[styles.statLabel, { color: '#2F5E45' }]} numberOfLines={1}>
                Present
              </Text>
            </View>

            <View style={[styles.statCard, { backgroundColor: '#FFF0F2', borderColor: '#FFE0E5' }]}>
              <View style={[styles.statCircleBadge, { backgroundColor: '#EF4444' }]}>
                <Feather name="x" size={14} color="#FFFFFF" />
              </View>
              <Text style={[styles.statValue, { color: '#DC2626' }]}>{absentDays}</Text>
              <Text style={[styles.statLabel, { color: '#7A353B' }]} numberOfLines={1}>
                Absent
              </Text>
            </View>

            <View style={[styles.statCard, { backgroundColor: '#FFF8E6', borderColor: '#FCECC4' }]}>
              <View style={styles.statIconWrap}>
                <Feather name="calendar" size={21} color="#F59E0B" />
              </View>
              <Text style={[styles.statValue, { color: '#D97706' }]}>{holidayDays}</Text>
              <Text style={[styles.statLabel, { color: '#785725' }]} numberOfLines={1}>
                Holiday
              </Text>
            </View>
          </View>

          {/* Inactive Strip */}
          <View style={styles.inactiveBar}>
            <View style={styles.inactiveLeft}>
              <Feather name="info" size={16} color="#1E3A6D" />
              <Text style={styles.inactiveLabel}>Inactive</Text>
            </View>
            <Text style={styles.inactiveValue}>{inactiveDays}</Text>
          </View>

          {/* Interactive Monthly Calendar Card */}
          <View style={styles.calendarCard}>
            <View style={styles.calHeader}>
              <TouchableOpacity
                onPress={() => shiftMonth(-1)}
                activeOpacity={0.7}
                style={styles.calNavBtn}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
              >
                <Feather name="chevron-left" size={20} color="#0F1E46" />
              </TouchableOpacity>

              <Text style={styles.calMonthTitle}>
                {FULL_MONTH_NAMES[calMonth]} {calYear}
              </Text>

              <TouchableOpacity
                onPress={() => shiftMonth(1)}
                activeOpacity={0.7}
                style={styles.calNavBtn}
                accessibilityRole="button"
                accessibilityLabel="Next month"
              >
                <Feather name="chevron-right" size={20} color="#0F1E46" />
              </TouchableOpacity>
            </View>

            {/* Weekday Labels */}
            <View style={styles.weekdayRow}>
              {WEEKDAYS.map(day => (
                <Text key={day} style={styles.weekdayLabel}>
                  {day}
                </Text>
              ))}
            </View>

            {/* Calendar Day Grid */}
            <View style={styles.calGrid}>
              {calendarWeeks.map((week, wIdx) => (
                <View key={`week-${wIdx}`} style={styles.calWeekRow}>
                  {week.map(cell => {
                    if (cell.day === null) {
                      return <View key={cell.key} style={styles.calEmptyTile} />;
                    }
                    const { bg, border, fg } = getCellVisuals(cell.status);
                    const label = `${cell.day} ${SHORT_MONTH_NAMES[calMonth]} ${calYear}`;
                    const isSelected = selectedDayInfo?.label === label;
                    return (
                      <TouchableOpacity
                        key={cell.key}
                        activeOpacity={0.78}
                        onPress={() =>
                          setSelectedDayInfo(prev =>
                            prev?.label === label ? null : { label, status: cell.status },
                          )
                        }
                        style={[
                          styles.calDayTile,
                          { backgroundColor: bg, borderColor: border },
                          isSelected && styles.calDayTileSelected,
                        ]}
                      >
                        {cell.status === 'present' ? (
                          <View style={styles.calTileMarkRow}>
                            <View style={[styles.calMiniBadge, { backgroundColor: '#16A34A' }]}>
                              <Feather name="check" size={9} color="#FFFFFF" />
                            </View>
                            <Text style={[styles.calDayNumCompact, { color: fg }]}>{cell.day}</Text>
                          </View>
                        ) : cell.status === 'absent' ? (
                          <View style={styles.calTileMarkRow}>
                            <View style={[styles.calMiniBadge, { backgroundColor: '#EF4444' }]}>
                              <Feather name="x" size={9} color="#FFFFFF" />
                            </View>
                            <Text style={[styles.calDayNumCompact, { color: fg }]}>{cell.day}</Text>
                          </View>
                        ) : cell.status === 'holiday' ? (
                          <View style={styles.calTileMarkRow}>
                            <MaterialCommunityIcons name="palm-tree" size={14} color="#C26D00" />
                            <Text style={[styles.calDayNumCompact, { color: fg }]}>{cell.day}</Text>
                          </View>
                        ) : cell.status === 'inactive' ? (
                          <View style={styles.calTileMarkRow}>
                            <View style={[styles.calMiniBadge, { backgroundColor: '#64748B' }]}>
                              <Feather name="minus" size={9} color="#FFFFFF" />
                            </View>
                            <Text style={[styles.calDayNumCompact, { color: fg }]}>{cell.day}</Text>
                          </View>
                        ) : (
                          <Text style={[styles.calDayNum, { color: fg }]}>{cell.day}</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>

            {selectedDayInfo && (
              <View style={styles.dayDetailPill}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: getCellVisuals(selectedDayInfo.status).fg },
                  ]}
                />
                <Text style={styles.dayDetailText}>
                  {selectedDayInfo.label} · {formatStatusLabel(selectedDayInfo.status)}
                </Text>
              </View>
            )}

            {/* Selected-Month Legend */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: '#B4F7D0', borderWidth: 1, borderColor: '#6EE7A8' }]} />
                <Text style={styles.legendText}>Present ({monthPresentCount})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: '#FFD6DD', borderWidth: 1, borderColor: '#FDA4AF' }]} />
                <Text style={styles.legendText}>Absent ({monthAbsentCount})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: '#FDE68A', borderWidth: 1, borderColor: '#FCD34D' }]} />
                <Text style={styles.legendText}>Holiday ({monthHolidayCount})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: '#F4F6FB', borderWidth: 1, borderColor: '#E2E8F0' }]} />
                <Text style={styles.legendText}>No Class</Text>
              </View>
            </View>
          </View>

          {/* Month Overview Header */}
          <View style={styles.overviewHeader}>
            <View style={styles.overviewTitleRow}>
              <Feather name="calendar" size={20} color="#2563EB" />
              <Text style={styles.overviewTitle}>Month Overview</Text>
            </View>

            <TouchableOpacity
              style={styles.yearDropdown}
              activeOpacity={0.8}
              onPress={() => setShowYearPicker(prev => !prev)}
              accessibilityRole="button"
              accessibilityLabel={`Select year, currently ${overviewYear}`}
            >
              <Text style={styles.yearDropdownText}>{overviewYear}</Text>
              <Feather
                name={showYearPicker ? 'chevron-up' : 'chevron-down'}
                size={15}
                color="#0F1E46"
              />
            </TouchableOpacity>
          </View>

          {showYearPicker && (
            <View style={styles.yearChipsRow}>
              {availableYears.map(yr => {
                const active = yr === overviewYear;
                return (
                  <TouchableOpacity
                    key={yr}
                    activeOpacity={0.8}
                    onPress={() => {
                      setOverviewYear(yr);
                      setShowYearPicker(false);
                      const firstMonthForYear = Object.keys(monthMap)
                        .filter(k => k.startsWith(`${yr}-`))
                        .sort()
                        .reverse()[0];
                      if (firstMonthForYear) {
                        const mIdx = parseInt(firstMonthForYear.split('-')[1], 10) - 1;
                        setCalYear(yr);
                        if (!Number.isNaN(mIdx)) setCalMonth(mIdx);
                      } else {
                        setCalYear(yr);
                      }
                    }}
                    style={[
                      styles.yearChip,
                      active && styles.yearChipActive,
                    ]}
                  >
                    <Text style={[styles.yearChipText, active && styles.yearChipTextActive]}>
                      {yr}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Month Overview List */}
          {yearMonths.length === 0 ? (
            <View style={styles.emptyCard}>
              <Feather name="calendar" size={32} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No attendance records for {overviewYear}</Text>
            </View>
          ) : (
            yearMonths.map(monthKey => {
              const { present, absent, holiday, inactive } = monthMap[monthKey];
              const mAttDays = present.length + absent.length + inactive.length;
              const mPct = mAttDays > 0 ? Math.round((present.length / mAttDays) * 100) : 0;
              const barColor = mPct >= 75 ? '#16C163' : mPct >= 50 ? '#F59E0B' : '#EF4444';
              const isSelectedMonth = monthKey === activeCalendarKey;

              return (
                <TouchableOpacity
                  key={monthKey}
                  activeOpacity={0.82}
                  onPress={() => jumpToMonth(monthKey)}
                  style={[
                    styles.monthRowCard,
                    isSelectedMonth && styles.monthRowCardActive,
                  ]}
                >
                  <View style={styles.monthLeft}>
                    <Text style={styles.monthLabel}>{formatMonthShort(monthKey)}</Text>
                    <View style={styles.monthCountsRow}>
                      <Text style={styles.monthCountText}>
                        P: <Text style={{ color: '#16A34A', fontWeight: '800' }}>{present.length}</Text>
                      </Text>
                      <Text style={styles.monthCountText}>
                        A: <Text style={{ color: '#DC2626', fontWeight: '800' }}>{absent.length}</Text>
                      </Text>
                      <Text style={styles.monthCountText}>
                        H: <Text style={{ color: '#D97706', fontWeight: '800' }}>{holiday.length}</Text>
                      </Text>
                      {inactive.length > 0 && (
                        <Text style={styles.monthCountText}>
                          I: <Text style={{ color: '#64748B', fontWeight: '800' }}>{inactive.length}</Text>
                        </Text>
                      )}
                    </View>
                  </View>

                  <View style={styles.monthBarSection}>
                    <Text style={styles.monthPctText}>{mPct}%</Text>
                    <View style={styles.progressTrack}>
                      {mPct > 0 && (
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${Math.min(100, mPct)}%`, backgroundColor: barColor },
                          ]}
                        />
                      )}
                    </View>
                  </View>

                  <Feather name="chevron-right" size={18} color="#1E2F50" style={{ marginLeft: 8 }} />
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F3F6FC',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: '#F3F6FC',
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0F1E46',
    letterSpacing: -0.2,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 4,
  },

  // Hero Gradient Card
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    paddingVertical: 16,
    paddingHorizontal: 16,
    shadowColor: '#0A227A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 6,
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#5B6FE8',
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 21,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  heroDivider: {
    width: 1,
    height: 42,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    marginHorizontal: 13,
  },
  heroInfo: {
    flex: 1,
    paddingRight: 8,
  },
  heroName: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  heroClass: {
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(226, 236, 255, 0.9)',
    marginTop: 3,
  },
  ringWrap: {
    width: 76,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringPct: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  ringLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: 'rgba(226, 236, 255, 0.88)',
    marginTop: 1,
    includeFontPadding: false,
  },

  // 4-Column Stat Grid
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  statCard: {
    flex: 1,
    borderRadius: 17,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F1E46',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  statIconWrap: {
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  statCircleBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  statValue: {
    fontSize: 21,
    fontWeight: '800',
    includeFontPadding: false,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
    lineHeight: 13,
  },

  // Inactive Bar
  inactiveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    backgroundColor: '#EDF2FB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    shadowColor: '#0F1E46',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  inactiveLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inactiveLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#1E2F50',
  },
  inactiveValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F1E46',
  },

  // Calendar Card
  calendarCard: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 15,
    shadowColor: '#0F1E46',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthTitle: {
    fontSize: 17.5,
    fontWeight: '800',
    color: '#0F1E46',
    letterSpacing: -0.2,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  calGrid: {
    gap: 6,
  },
  calWeekRow: {
    flexDirection: 'row',
    gap: 6,
  },
  calEmptyTile: {
    flex: 1,
    aspectRatio: 1.06,
    borderRadius: 10,
    backgroundColor: '#F3F6FA',
  },
  calDayTile: {
    flex: 1,
    aspectRatio: 1.06,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  calDayTileSelected: {
    borderWidth: 2,
    borderColor: '#1D4ED8',
  },
  calTileMarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
  },
  calMiniBadge: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayNum: {
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
  },
  calDayNumCompact: {
    fontSize: 12.5,
    fontWeight: '800',
    includeFontPadding: false,
  },
  dayDetailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#F1F5FA',
    alignSelf: 'center',
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dayDetailText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E2F50',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 14,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 3.5,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },

  // Month Overview
  overviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 12,
  },
  overviewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  overviewTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F1E46',
  },
  yearDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE5F2',
    paddingHorizontal: 13,
    paddingVertical: 7,
    shadowColor: '#0F1E46',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  yearDropdownText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F1E46',
  },
  yearChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  yearChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDE5F2',
  },
  yearChipActive: {
    backgroundColor: '#1D4ED8',
    borderColor: '#1D4ED8',
  },
  yearChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  yearChipTextActive: {
    color: '#FFFFFF',
  },

  monthRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 13,
    paddingHorizontal: 15,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: 'transparent',
    shadowColor: '#0F1E46',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  monthRowCardActive: {
    borderColor: '#BFDBFE',
    backgroundColor: '#FAFCFF',
  },
  monthLeft: {
    minWidth: 112,
  },
  monthLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F1E46',
  },
  monthCountsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  monthCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  monthBarSection: {
    flex: 1,
    marginLeft: 10,
  },
  monthPctText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1E2F50',
    textAlign: 'right',
    marginBottom: 6,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: '#E8EEF6',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 30,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#64748B',
  },
});
