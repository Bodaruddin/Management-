import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ActivityIndicator, View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput,
  ScrollView, Platform, Modal, Alert, Switch
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useApp, type AttendanceRecord } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import EmptyState from '@/components/EmptyState';
import AttendanceDetailModal from '@/components/AttendanceDetailModal';

type ReportMode = 'daily' | 'monthly' | 'yearly' | 'custom';

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDateDaysAgoString(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return getLocalDateString(d);
}

function isValidMonthString(value: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1900 && year <= 2100 && month >= 1 && month <= 12;
}

function isValidYearString(value: string) {
  if (!/^\d{4}$/.test(value)) return false;
  const year = Number(value);
  return year >= 1900 && year <= 2100;
}

function getLastDayOfMonth(year: number, month: number) {
  return String(new Date(year, month, 0).getDate()).padStart(2, '0');
}

function mapServerAttendanceRecord(r: any): AttendanceRecord {
  return {
    id: String(r.id),
    studentId: String(r.studentId ?? r.student_id ?? ''),
    studentName: String(r.studentName ?? r.student_name ?? ''),
    class: String(r.class ?? ''),
    date: String(r.date ?? ''),
    status: r.status === 'leave' ? 'holiday' : r.status,
    takenBy: String(r.takenBy ?? r.taken_by ?? ''),
  };
}

function isValidDateString(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const [, yearValue, monthValue, dayValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);
  const date = new Date(year, month - 1, day);

  return year >= 1000
    && date.getFullYear() === year
    && date.getMonth() === month - 1
    && date.getDate() === day;
}

export default function AttendanceScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, authenticatedFetch } = useAuth();
  const {
    attendanceRecords, students, classes, studentAttendanceHolidaySettings,
    updateStudentSundayHoliday, addStudentHoliday, updateStudentHoliday, deleteStudentHoliday,
  } = useApp();

  const [mode, setMode] = useState<ReportMode>('daily');
  const [filterDate, setFilterDate] = useState(getLocalDateString);
  const [filterClass, setFilterClass] = useState('All');
  const [filterStatus, setFilterStatus] = useState<'all' | 'present' | 'absent' | 'holiday' | 'inactive'>('all');
  const [filterMonth, setFilterMonth] = useState(() => getLocalDateString().slice(0, 7)); // YYYY-MM
  const [filterYear, setFilterYear] = useState(() => getLocalDateString().slice(0, 4)); // YYYY
  const [customFromDate, setCustomFromDate] = useState(() => getDateDaysAgoString(30)); // YYYY-MM-DD
  const [customToDate, setCustomToDate] = useState(getLocalDateString); // YYYY-MM-DD
  const [searchStudent, setSearchStudent] = useState('');

  const [rangeRecords, setRangeRecords] = useState<AttendanceRecord[] | null>(null);
  const [loadingRange, setLoadingRange] = useState(false);
  const rangeCacheRef = useRef<Map<string, AttendanceRecord[]>>(new Map());

  const [showClassPicker, setShowClassPicker] = useState(false);
  const [showStatusPicker, setShowStatusPicker] = useState(false);

  const [detailStudent, setDetailStudent] = useState<{ id: string; name: string; cls: string } | null>(null);
  const [holidayDate, setHolidayDate] = useState(getLocalDateString);
  const [holidayName, setHolidayName] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [deletingHolidayId, setDeletingHolidayId] = useState<string | null>(null);
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);
  const [showHolidayPanel, setShowHolidayPanel] = useState(false);
  const [holidayNotice, setHolidayNotice] = useState<{ title: string; message: string } | null>(null);

  const activeRange = useMemo((): { fromDate: string; toDate: string } | null => {
    if (mode === 'daily') {
      const d = filterDate.trim();
      return isValidDateString(d) ? { fromDate: d, toDate: d } : null;
    }
    if (mode === 'monthly') {
      const m = filterMonth.trim();
      if (!isValidMonthString(m)) return null;
      const [yStr, mStr] = m.split('-');
      return {
        fromDate: `${m}-01`,
        toDate: `${m}-${getLastDayOfMonth(Number(yStr), Number(mStr))}`,
      };
    }
    if (mode === 'yearly') {
      const y = filterYear.trim();
      return isValidYearString(y) ? { fromDate: `${y}-01-01`, toDate: `${y}-12-31` } : null;
    }
    const from = customFromDate.trim();
    const to = customToDate.trim();
    if (!isValidDateString(from) || !isValidDateString(to) || from > to) return null;
    return { fromDate: from, toDate: to };
  }, [mode, filterDate, filterMonth, filterYear, customFromDate, customToDate]);

  const customRangeError = useMemo(() => {
    if (mode !== 'custom') return null;
    const from = customFromDate.trim();
    const to = customToDate.trim();
    if (!isValidDateString(from) || !isValidDateString(to)) {
      return 'Enter valid dates in YYYY-MM-DD format.';
    }
    if (from > to) {
      return 'From date must be on or before To date.';
    }
    return null;
  }, [mode, customFromDate, customToDate]);

  // Fetch historical records on demand when the selected range extends outside
  // the default 90-day bootstrap window (especially Yearly and Custom ranges).
  useEffect(() => {
    if (!activeRange) {
      setRangeRecords(null);
      setLoadingRange(false);
      return;
    }
    const recentCutoff = getDateDaysAgoString(85);
    const needsServerRange =
      mode === 'yearly' ||
      mode === 'custom' ||
      activeRange.fromDate < recentCutoff;

    if (!needsServerRange) {
      setRangeRecords(null);
      setLoadingRange(false);
      return;
    }

    const cacheKey = `${activeRange.fromDate}|${activeRange.toDate}|${filterClass}`;
    const cached = rangeCacheRef.current.get(cacheKey);
    if (cached) {
      setRangeRecords(cached);
      setLoadingRange(false);
      return;
    }

    let cancelled = false;
    setLoadingRange(true);

    const params = new URLSearchParams({
      fromDate: activeRange.fromDate,
      toDate: activeRange.toDate,
    });
    if (filterClass !== 'All') {
      params.set('class', filterClass);
    }

    void authenticatedFetch(`/attendance?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return [];
        return rows.map(mapServerAttendanceRecord);
      })
      .then((mapped) => {
        if (cancelled) return;
        rangeCacheRef.current.set(cacheKey, mapped);
        setRangeRecords(mapped);
      })
      .catch(() => {
        if (!cancelled) {
          // Offline or error: fall back cleanly to locally cached attendanceRecords
          setRangeRecords(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRange(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRange, filterClass, mode, authenticatedFetch]);

  const sourceRecords = rangeRecords ?? attendanceRecords;

  const records = useMemo(() => {
    let list = sourceRecords;

    if (mode === 'daily') {
      const d = filterDate.trim();
      list = list.filter(r => r.date === d);
      if (filterClass !== 'All') list = list.filter(r => r.class === filterClass);
      if (filterStatus !== 'all') list = list.filter(r => r.status === filterStatus);
    } else if (mode === 'monthly') {
      const m = filterMonth.trim();
      list = list.filter(r => r.date.startsWith(m));
      if (filterClass !== 'All') list = list.filter(r => r.class === filterClass);
    } else if (mode === 'yearly') {
      const y = filterYear.trim();
      list = isValidYearString(y) ? list.filter(r => r.date.startsWith(`${y}-`)) : [];
      if (filterClass !== 'All') list = list.filter(r => r.class === filterClass);
    } else if (mode === 'custom') {
      if (!activeRange) return [];
      list = list.filter(r => r.date >= activeRange.fromDate && r.date <= activeRange.toDate);
      if (filterClass !== 'All') list = list.filter(r => r.class === filterClass);
      if (searchStudent.trim()) {
        const q = searchStudent.trim().toLowerCase();
        list = list.filter(r => r.studentName.toLowerCase().includes(q));
      }
    }

    return list;
  }, [sourceRecords, mode, filterDate, filterMonth, filterYear, filterClass, filterStatus, activeRange, searchStudent]);

  const total = records.length;
  const presentCount = records.filter(r => r.status === 'present').length;
  const absentCount = records.filter(r => r.status === 'absent').length;
  const holidayCount = records.filter(r => r.status === 'holiday').length;
  const inactiveCount = records.filter(r => r.status === 'inactive').length;
  const attendanceDays = presentCount + absentCount + inactiveCount;

  const presentPct = attendanceDays > 0 ? Math.round((presentCount / attendanceDays) * 100) : 0;
  const absentPct = attendanceDays > 0 ? Math.round((absentCount / attendanceDays) * 100) : 0;
  const holidayPct = total > 0 ? Math.round((holidayCount / total) * 100) : 0;

  const s = styles(colors);
  const botPad = Platform.OS === 'web' ? 84 : insets.bottom + 80;
  const isAdmin = user?.role === 'admin';

  const resetHolidayForm = () => {
    setEditingHolidayId(null);
    setHolidayDate(getLocalDateString());
    setHolidayName('');
  };

  const showHolidayNotice = (title: string, message: string) => {
    setHolidayNotice({ title, message });
  };

  const saveHoliday = async () => {
    const date = holidayDate.trim();
    const name = holidayName.trim();
    if (!isValidDateString(date) || !name) {
      showHolidayNotice('Holiday details needed', 'Enter a valid date as YYYY-MM-DD and a holiday name.');
      return;
    }

    const dateAlreadyUsed = studentAttendanceHolidaySettings.holidays.some(
      holiday => holiday.date.slice(0, 10) === date && holiday.id !== editingHolidayId,
    );
    if (dateAlreadyUsed) {
      showHolidayNotice(
        'Holiday already exists',
        'A holiday is already saved for this date. Please choose another date.',
      );
      return;
    }

    setSavingHoliday(true);
    try {
      if (editingHolidayId) {
        await updateStudentHoliday(editingHolidayId, { date, name });
      } else {
        await addStudentHoliday({ date, name });
      }
      resetHolidayForm();
    } catch (error: any) {
      const message = typeof error?.message === 'string' ? error.message : '';
      if (/holiday already exists|duplicate key|unique constraint|23505|\b409\b/i.test(message)) {
        showHolidayNotice(
          'Holiday already exists',
          'A holiday is already saved for this date. Please choose another date.',
        );
      } else {
        showHolidayNotice(
          editingHolidayId ? 'Could not update holiday' : 'Could not add holiday',
          message || 'Please try again.',
        );
      }
    } finally {
      setSavingHoliday(false);
    }
  };

  const beginEditHoliday = (holiday: (typeof studentAttendanceHolidaySettings.holidays)[number]) => {
    setEditingHolidayId(holiday.id);
    setHolidayDate(holiday.date);
    setHolidayName(holiday.name);
  };

  const removeHoliday = async (id: string) => {
    setDeletingHolidayId(id);
    try {
      await deleteStudentHoliday(id);
      if (editingHolidayId === id) resetHolidayForm();
    } catch (error: any) {
      Alert.alert('Could not delete holiday', error?.message ?? 'Please try again.');
    } finally {
      setDeletingHolidayId(null);
    }
  };

  const renderClassFilter = () => (
    <View style={s.filterWrap}>
      <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>Class</Text>
      <TouchableOpacity
        style={[s.pickerBtn, { backgroundColor: colors.muted }]}
        onPress={() => setShowClassPicker(true)}
      >
        <Text style={{ color: colors.text, fontWeight: '500' }}>{filterClass}</Text>
      </TouchableOpacity>
    </View>
  );

  const renderDailyReport = () => (
    <FlatList
      data={records}
      keyExtractor={i => i.id}
      contentContainerStyle={{ padding: 16, paddingBottom: botPad, flexGrow: 1 }}
      ListEmptyComponent={<EmptyState icon="calendar" title="No Records" subtitle="No attendance taken for this date." />}
      renderItem={({ item: r }) => (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setDetailStudent({ id: r.studentId, name: r.studentName, cls: r.class })}
           style={[c.card, { backgroundColor: colors.card, borderLeftColor: r.status === 'present' ? colors.success : r.status === 'absent' ? colors.destructive : r.status === 'inactive' ? colors.mutedForeground : colors.warning, borderLeftWidth: 4 }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[c.name, { color: colors.text }]}>{r.studentName}</Text>
            <Text style={[c.sub, { color: colors.mutedForeground }]}>{r.class} • Taken by {r.takenBy}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
             <View style={[c.badge, { backgroundColor: r.status === 'present' ? colors.success + '20' : r.status === 'absent' ? colors.destructive + '20' : r.status === 'inactive' ? colors.muted + '90' : colors.warning + '20' }]}>
               <Text style={{ fontSize: 12, fontWeight: '700', textTransform: 'capitalize', color: r.status === 'present' ? colors.success : r.status === 'absent' ? colors.destructive : r.status === 'inactive' ? colors.mutedForeground : colors.warning }}>
                {r.status === 'holiday' ? 'Holiday' : r.status}
              </Text>
            </View>
            <Feather name="chevron-right" size={14} color={colors.mutedForeground} />
          </View>
        </TouchableOpacity>
      )}
    />
  );

  const renderStudentWiseReport = () => {
    // Group records by student
    const studentStats: Record<string, { id: string; name: string; cls: string; present: number; absent: number; holiday: number; inactive: number; total: number }> = {};
    records.forEach(r => {
      if (!studentStats[r.studentId]) {
        studentStats[r.studentId] = { id: r.studentId, name: r.studentName, cls: r.class, present: 0, absent: 0, holiday: 0, inactive: 0, total: 0 };
      }
      studentStats[r.studentId][r.status]++;
      studentStats[r.studentId].total++;
    });

    const data = Object.values(studentStats).sort((a, b) => a.name.localeCompare(b.name));

    return (
      <FlatList
        data={data}
        keyExtractor={i => i.id}
        contentContainerStyle={{ padding: 16, paddingBottom: botPad, flexGrow: 1 }}
        ListEmptyComponent={<EmptyState icon="users" title="No Students" subtitle="Adjust filters or search" />}
        renderItem={({ item: stat }) => {
          const attendanceDays = stat.present + stat.absent + stat.inactive;
          const pct = attendanceDays > 0 ? Math.round((stat.present / attendanceDays) * 100) : 0;
          return (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setDetailStudent({ id: stat.id, name: stat.name, cls: stat.cls })}
              style={[c.card, { backgroundColor: colors.card }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[c.name, { color: colors.text }]}>{stat.name}</Text>
                <Text style={[c.sub, { color: colors.mutedForeground }]}>{stat.cls} • {attendanceDays} Attendance Days</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4, flexDirection: 'row', alignSelf: 'center' }}>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ fontSize: 18, fontWeight: '700', color: pct >= 75 ? colors.success : pct >= 50 ? colors.warning : colors.destructive }}>
                    {pct}%
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>P: {stat.present} | A: {stat.absent} | I: {stat.inactive}</Text>
                </View>
                <Feather name="chevron-right" size={14} color={colors.mutedForeground} style={{ marginLeft: 6 }} />
              </View>
            </TouchableOpacity>
          );
        }}
      />
    );
  };

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      {!showHolidayPanel && (
        <>
          {/* Modes Segmented Control */}
          <View style={[s.segmentContainer, { backgroundColor: colors.card }]}>
            {(['daily', 'monthly', 'yearly', 'custom'] as ReportMode[]).map(m => (
              <TouchableOpacity key={m} style={[s.segmentBtn, mode === m && { backgroundColor: colors.primary }]} onPress={() => setMode(m)} activeOpacity={0.8}>
                <Text style={[s.segmentText, { color: mode === m ? '#fff' : colors.text, textTransform: 'capitalize' }]}>{m}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {isAdmin && (
            <TouchableOpacity
              style={[s.manageHolidaysBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => {
                if (!editingHolidayId) setHolidayDate(getLocalDateString());
                setShowHolidayPanel(true);
              }}
              activeOpacity={0.8}
            >
              <View style={s.manageHolidaysLabel}>
                <Feather name="calendar" size={16} color={colors.primary} />
                <Text style={[s.manageHolidaysText, { color: colors.text }]}>Manage holidays</Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </>
      )}

      {isAdmin && showHolidayPanel && (
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: botPad }}
          bottomOffset={20}
          keyboardDismissMode="interactive"
        >
        <View style={[s.holidayPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={s.holidayHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[s.holidayTitle, { color: colors.text }]}>Student attendance holidays</Text>
              <Text style={[s.holidayCopy, { color: colors.mutedForeground }]}>
                Holiday rows are generated automatically and are excluded from attendance percentages.
              </Text>
            </View>
            <View style={s.holidayHeaderActions}>
              <Switch
                value={studentAttendanceHolidaySettings.sundayHoliday}
                onValueChange={value => updateStudentSundayHoliday(value).catch(error =>
                  Alert.alert('Could not update Sunday rule', error?.message ?? 'Please try again.'),
                )}
                trackColor={{ false: colors.muted, true: colors.primary + '80' }}
                thumbColor={studentAttendanceHolidaySettings.sundayHoliday ? colors.primary : colors.mutedForeground}
              />
              <TouchableOpacity
                onPress={() => setShowHolidayPanel(false)}
                activeOpacity={0.7}
                accessibilityLabel="Close holiday management"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>
          <View style={s.sundayRow}>
            <Feather name="sun" size={16} color={colors.warning} />
            <Text style={[s.sundayText, { color: colors.text }]}>Every Sunday is a holiday</Text>
          </View>
          <View style={s.holidayForm}>
            <TextInput
              style={[s.holidayInput, { backgroundColor: colors.muted, color: colors.text }]}
              value={holidayDate}
              onChangeText={setHolidayDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="numbers-and-punctuation"
              accessibilityLabel="Holiday date in YYYY-MM-DD format"
              testID="holiday-date-input"
            />
            <TextInput
              style={[s.holidayInput, { backgroundColor: colors.muted, color: colors.text }]}
              value={holidayName}
              onChangeText={setHolidayName}
              placeholder="Holiday name"
              placeholderTextColor={colors.mutedForeground}
              returnKeyType="done"
              accessibilityLabel="Holiday name"
              testID="holiday-name-input"
            />
            <View style={s.holidayFormActions}>
              <TouchableOpacity
                style={[s.addHolidayBtn, { backgroundColor: colors.primary, opacity: savingHoliday ? 0.65 : 1 }]}
                onPress={saveHoliday}
                disabled={savingHoliday || deletingHolidayId !== null}
                activeOpacity={0.8}
                accessibilityLabel={editingHolidayId ? 'Save holiday changes' : 'Add holiday'}
                testID={editingHolidayId ? 'save-holiday-button' : 'add-holiday-button'}
              >
                {savingHoliday
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Feather name={editingHolidayId ? 'check' : 'plus'} size={20} color="#fff" />}
              </TouchableOpacity>
              {editingHolidayId && (
                <TouchableOpacity
                  style={s.holidayIconButton}
                  onPress={resetHolidayForm}
                  disabled={savingHoliday}
                  activeOpacity={0.7}
                  accessibilityLabel="Cancel holiday edit"
                  testID="cancel-holiday-edit-button"
                >
                  <Feather name="x" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              )}
            </View>
          </View>
          {studentAttendanceHolidaySettings.holidays.map(holiday => (
            <View key={holiday.id} style={[s.holidayRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.holidayDate, { color: colors.text }]}>{holiday.date}</Text>
                <Text style={[s.holidayName, { color: colors.mutedForeground }]}>{holiday.name}</Text>
              </View>
              <View style={s.holidayRowActions}>
                <TouchableOpacity
                  style={s.holidayIconButton}
                  onPress={() => beginEditHoliday(holiday)}
                  disabled={savingHoliday || deletingHolidayId !== null}
                  activeOpacity={0.7}
                  accessibilityLabel={`Edit ${holiday.name}`}
                  testID={`edit-holiday-${holiday.id}`}
                >
                  <Feather name="edit-2" size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.holidayIconButton, { opacity: deletingHolidayId === holiday.id ? 0.65 : 1 }]}
                  onPress={() => removeHoliday(holiday.id)}
                  disabled={savingHoliday || deletingHolidayId !== null}
                  activeOpacity={0.7}
                  accessibilityLabel={`Delete ${holiday.name}`}
                  testID={`delete-holiday-${holiday.id}`}
                >
                  {deletingHolidayId === holiday.id
                    ? <ActivityIndicator size="small" color={colors.destructive} />
                    : <Feather name="trash-2" size={16} color={colors.destructive} />}
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
        </KeyboardAwareScrollViewCompat>
      )}

      {!showHolidayPanel && (
        <>
          {/* Filters */}
          <View style={[s.filters, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
            {mode === 'daily' && (
              <View style={s.filterRow}>
                <View style={s.filterWrap}>
                  <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>Date</Text>
                  <TextInput style={[s.filterInput, { backgroundColor: colors.muted, color: colors.text }]} value={filterDate} onChangeText={setFilterDate} placeholder="YYYY-MM-DD" />
                </View>
                {renderClassFilter()}
              </View>
            )}
            {mode === 'monthly' && (
              <View style={s.filterRow}>
                <View style={s.filterWrap}>
                  <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>Month</Text>
                  <TextInput style={[s.filterInput, { backgroundColor: colors.muted, color: colors.text }]} value={filterMonth} onChangeText={setFilterMonth} placeholder="YYYY-MM" />
                </View>
                {renderClassFilter()}
              </View>
            )}
            {mode === 'yearly' && (
              <View style={s.filterRow}>
                <View style={s.filterWrap}>
                  <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>Year</Text>
                  <View style={s.yearInputRow}>
                    <TouchableOpacity
                      style={[s.yearStepBtn, { backgroundColor: colors.muted }]}
                      onPress={() => {
                        const y = isValidYearString(filterYear.trim()) ? Number(filterYear.trim()) : new Date().getFullYear();
                        setFilterYear(String(Math.max(1900, y - 1)));
                      }}
                      activeOpacity={0.75}
                      accessibilityLabel="Previous year"
                    >
                      <Feather name="chevron-left" size={16} color={colors.text} />
                    </TouchableOpacity>
                    <TextInput
                      style={[s.filterInput, s.yearInput, { backgroundColor: colors.muted, color: colors.text }]}
                      value={filterYear}
                      onChangeText={(text) => setFilterYear(text.replace(/[^0-9]/g, '').slice(0, 4))}
                      placeholder="YYYY"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="number-pad"
                      maxLength={4}
                    />
                    <TouchableOpacity
                      style={[s.yearStepBtn, { backgroundColor: colors.muted }]}
                      onPress={() => {
                        const y = isValidYearString(filterYear.trim()) ? Number(filterYear.trim()) : new Date().getFullYear();
                        setFilterYear(String(Math.min(2100, y + 1)));
                      }}
                      activeOpacity={0.75}
                      accessibilityLabel="Next year"
                    >
                      <Feather name="chevron-right" size={16} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                </View>
                {renderClassFilter()}
              </View>
            )}
            {mode === 'custom' && (
              <View style={{ gap: 10 }}>
                <View style={s.filterRow}>
                  <View style={s.filterWrap}>
                    <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>From Date</Text>
                    <TextInput
                      style={[s.filterInput, { backgroundColor: colors.muted, color: colors.text }]}
                      value={customFromDate}
                      onChangeText={setCustomFromDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                  <View style={s.filterWrap}>
                    <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>To Date</Text>
                    <TextInput
                      style={[s.filterInput, { backgroundColor: colors.muted, color: colors.text }]}
                      value={customToDate}
                      onChangeText={setCustomToDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                </View>
                <View style={s.filterRow}>
                  {renderClassFilter()}
                  <View style={s.filterWrap}>
                    <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>Student (Optional)</Text>
                    <TextInput
                      style={[s.filterInput, { backgroundColor: colors.muted, color: colors.text }]}
                      value={searchStudent}
                      onChangeText={setSearchStudent}
                      placeholder="Search name..."
                      placeholderTextColor={colors.mutedForeground}
                    />
                  </View>
                </View>
                {customRangeError && (
                  <Text style={[s.rangeErrorText, { color: colors.destructive }]}>{customRangeError}</Text>
                )}
              </View>
            )}
          </View>

          {loadingRange && (
            <View style={s.rangeLoadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[s.rangeLoadingText, { color: colors.mutedForeground }]}>
                Loading attendance records for selected period…
              </Text>
            </View>
          )}

          {/* Summary Cards */}
          <View style={s.summaryCards}>
            {[
              { label: 'Total Records', val: total, color: colors.primary },
              { label: 'Present', val: `${presentPct}%`, count: presentCount, color: colors.success },
              { label: 'Absent', val: `${absentPct}%`, count: absentCount, color: colors.destructive },
              { label: 'Holiday', val: `${holidayPct}%`, count: holidayCount, color: colors.warning },
              { label: 'Inactive', val: `${attendanceDays > 0 ? Math.round((inactiveCount / attendanceDays) * 100) : 0}%`, count: inactiveCount, color: colors.mutedForeground },
            ].map(st => (
              <View key={st.label} style={[s.sumCard, { backgroundColor: st.color + '15' }]}>
                <Text style={[s.sumVal, { color: st.color }]}>{st.val}</Text>
                <Text style={[s.sumLabel, { color: st.color }]}>{st.label}</Text>
                {st.count !== undefined && <Text style={[s.sumCount, { color: st.color }]}>({st.count})</Text>}
              </View>
            ))}
          </View>

          {mode === 'daily' ? renderDailyReport() : renderStudentWiseReport()}
        </>
      )}

      {/* Student Attendance Detail */}
      {detailStudent && (
        <AttendanceDetailModal
          visible={!!detailStudent}
          studentId={detailStudent.id}
          studentName={detailStudent.name}
          studentClass={detailStudent.cls}
          allRecords={sourceRecords}
          onClose={() => setDetailStudent(null)}
          colors={colors}
        />
      )}

      <Modal
        visible={holidayNotice !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setHolidayNotice(null)}
      >
        <View style={s.holidayNoticeOverlay}>
          <View style={[s.holidayNoticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={s.holidayNoticeHeader}>
              <View style={[s.holidayNoticeIcon, { backgroundColor: colors.warning + '18' }]}>
                <Feather name="calendar" size={21} color={colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.holidayNoticeEyebrow, { color: colors.mutedForeground }]}>HOLIDAY NOTICE</Text>
                <Text testID="holiday-notice-title" style={[s.holidayNoticeTitle, { color: colors.text }]}>
                  {holidayNotice?.title}
                </Text>
              </View>
            </View>
            <Text style={[s.holidayNoticeMessage, { color: colors.mutedForeground }]}>
              {holidayNotice?.message}
            </Text>
            <View style={s.holidayNoticeActions}>
              <TouchableOpacity
                onPress={() => setHolidayNotice(null)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Choose another holiday date"
                testID="holiday-notice-dismiss"
                style={[s.holidayNoticeButton, { backgroundColor: colors.primary }]}
              >
                <Text style={s.holidayNoticeButtonText}>Choose another date</Text>
                <Feather name="arrow-right" size={17} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Class Picker */}
      <Modal visible={showClassPicker} animationType="slide" transparent>
        <View style={m.overlay}>
          <View style={[m.sheet, { backgroundColor: colors.card, maxHeight: 400 }]}>
            <View style={[m.header, { borderBottomColor: colors.border }]}>
              <Text style={[m.title, { color: colors.text }]}>Select Class</Text>
              <TouchableOpacity onPress={() => setShowClassPicker(false)}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            <ScrollView>
              {['All', ...classes].map(cls => (
                <TouchableOpacity key={cls} style={[m.option, { borderBottomColor: colors.border }]} onPress={() => { setFilterClass(cls); setShowClassPicker(false); }}>
                  <Text style={[m.optionText, { color: filterClass === cls ? colors.primary : colors.text }]}>{cls}</Text>
                  {filterClass === cls && <Feather name="check" size={18} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const c = StyleSheet.create({
  card: { padding: 16, borderRadius: 14, marginBottom: 12, flexDirection: 'row', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 },
  name: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  sub: { fontSize: 12 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
});

const m = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  option: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  optionText: { fontSize: 15 },
});

const styles = (c: ReturnType<typeof useColors>) => StyleSheet.create({
  root: { flex: 1 },
  segmentContainer: { flexDirection: 'row', margin: 16, borderRadius: 12, padding: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 },
  segmentBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segmentText: { fontSize: 13, fontWeight: '600' },
  manageHolidaysBtn: { marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  manageHolidaysLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  manageHolidaysText: { fontSize: 14, fontWeight: '700' },
  filters: { padding: 16, borderBottomWidth: 1, paddingTop: 0 },
  filterRow: { flexDirection: 'row', gap: 12 },
  filterWrap: { flex: 1 },
  filterLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  filterInput: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, fontSize: 14 },
  yearInputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  yearStepBtn: { width: 36, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  yearInput: { flex: 1, textAlign: 'center', fontWeight: '600' },
  rangeErrorText: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  rangeLoadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 10, paddingHorizontal: 16 },
  rangeLoadingText: { fontSize: 12.5, fontWeight: '500' },
  pickerBtn: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, justifyContent: 'center' },
  summaryCards: { flexDirection: 'row', padding: 16, gap: 10, flexWrap: 'wrap' },
  sumCard: { flex: 1, minWidth: '22%', borderRadius: 12, padding: 12, alignItems: 'center' },
  sumVal: { fontSize: 18, fontWeight: '700' },
  sumLabel: { fontSize: 11, fontWeight: '600', marginTop: 4 },
  sumCount: { fontSize: 10, marginTop: 2, opacity: 0.8 },
  holidayPanel: { marginHorizontal: 16, marginTop: 16, marginBottom: 4, padding: 14, borderRadius: 14, borderWidth: 1 },
  holidayHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  holidayHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  holidayTitle: { fontSize: 15, fontWeight: '700' },
  holidayCopy: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  sundayRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  sundayText: { fontSize: 13, fontWeight: '600' },
  holidayForm: { flexDirection: 'row', gap: 8, marginTop: 12 },
  holidayInput: { flex: 1, minWidth: 0, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9, fontSize: 12 },
  addHolidayBtn: { width: 44, height: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  holidayFormActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  holidayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, marginTop: 10, borderTopWidth: 1 },
  holidayRowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  holidayIconButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  holidayDate: { fontSize: 12, fontWeight: '700' },
  holidayName: { fontSize: 12, marginTop: 2 },
  holidayNoticeOverlay: { flex: 1, backgroundColor: 'rgba(7,20,48,0.58)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  holidayNoticeCard: { width: '100%', maxWidth: 390, borderRadius: 24, borderWidth: 1, padding: 24, elevation: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 24 },
  holidayNoticeHeader: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  holidayNoticeIcon: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  holidayNoticeEyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  holidayNoticeTitle: { fontSize: 19, fontWeight: '700', marginTop: 4 },
  holidayNoticeMessage: { fontSize: 14, lineHeight: 21, marginTop: 16 },
  holidayNoticeActions: { marginTop: 22 },
  holidayNoticeButton: { minHeight: 50, borderRadius: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  holidayNoticeButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});