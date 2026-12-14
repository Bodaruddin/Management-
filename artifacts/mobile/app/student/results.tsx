import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { SCHOOL_INFO } from '@/constants/schoolInfo';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentAccessGate from '@/components/StudentAccessGate';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import PDFSavedModal from '@/components/PDFSavedModal';
import { formatClassLabel, readStudentCache, sanitizeStudentErrorMessage, studentApiFetch } from '@/utils/studentApi';
import { buildStudentMarksheetHtml } from '@/utils/studentDocumentPdf';
import {
  fmtMarksheetDate,
  formatMarksheetAcademicYear,
  getMarksheetGrade,
  getMarksheetRemark,
} from '@/utils/marksheetHtml';
import { downloadHtmlAsPdf } from '@/utils/pdfExport';

export default function StudentResultsScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  const [studentMeta, setStudentMeta] = useState<any | null>(null);
  const [academicSession, setAcademicSession] = useState<string>(() => formatMarksheetAcademicYear());
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [savedPdf, setSavedPdf] = useState<{ visible: boolean; filename: string; fileUri?: string | null }>({
    visible: false,
    filename: '',
  });

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/results', user?.id);
      if (cached?.data && Array.isArray(cached.data.results)) {
        setResults(cached.data.results);
        if (cached.data.student) setStudentMeta(cached.data.student);
        if (cached.data.academicSession) {
          setAcademicSession(formatMarksheetAcademicYear(cached.data.academicSession));
        }
        setLoading(false);
      } else {
        setLoading(true);
      }
    }
    setBlockedMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/results', undefined, { studentId: user?.id });
    if (res.ok && res.data) {
      setResults(Array.isArray(res.data.results) ? res.data.results : []);
      if (res.data.student) setStudentMeta(res.data.student);
      if (res.data.academicSession) {
        setAcademicSession(formatMarksheetAcademicYear(res.data.academicSession));
      }
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.isAccessDisabled) {
      setBlockedMsg(res.message || null);
      setOfflineMeta({ offline: false });
    } else {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const handleDownloadMarksheet = async (examId: string, examName: string) => {
    setDownloadingId(examId);
    try {
      const res = await studentApiFetch(
        authenticatedFetch,
        `/student/results/${encodeURIComponent(examId)}/marksheet`,
        undefined,
        { studentId: user?.id },
      );
      if (!res.ok || !res.data) {
        Alert.alert('Download Unavailable', res.message || 'Marksheet download is currently disabled.');
        return;
      }
      const html = buildStudentMarksheetHtml({
        ...res.data,
        watermarkText: 'DUPLICATE',
      });
      const safeExam = examName.replace(/[^a-zA-Z0-9]+/g, '_');
      const safeName = String(res.data.student?.name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_');
      const filename = `Marksheet_${safeName}_${safeExam}_Duplicate`;
      const onSaved = Platform.OS !== 'web'
        ? (savedName: string, uri: string) => setSavedPdf({ visible: true, filename: savedName, fileUri: uri })
        : undefined;
      await downloadHtmlAsPdf(html, filename, '.page', 'img[alt="QR Code"]', true, onSaved, 8);
    } catch (err: any) {
      Alert.alert('PDF Error', sanitizeStudentErrorMessage(err, 'Could not generate marksheet PDF.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="My Results" subtitle="Published examination results & marksheets" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={results.length > 0} />

        {loading && results.length === 0 ? (
          <ActivityIndicator size="large" color="#0c1f4a" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Results Currently Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : results.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="award" size={36} color="#0c1f4a" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Published Results Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Your examination results will appear here once published by the school administration.
            </Text>
          </View>
        ) : (
          results.map((item) => {
            const subjectList = Array.isArray(item.subjects) ? item.subjects : [];
            const totalObt = subjectList.length > 0
              ? subjectList.reduce((s: number, sub: any) => s + (Number(sub.obtainedMarks) || 0), 0)
              : Number(item.totalObtainedMarks ?? 0);
            const totalMax = subjectList.length > 0
              ? subjectList.reduce((s: number, sub: any) => s + (Number(sub.fullMarks ?? sub.maxMarks ?? 100) || 100), 0)
              : Number(item.totalFullMarks ?? 0);
            const exactPct = totalMax > 0 ? (totalObt / totalMax) * 100 : Number(item.percentage ?? 0);
            const pctLabel = exactPct.toFixed(2);
            const gradeInfo = getMarksheetGrade(exactPct);
            const passed = String(item.status || '').toUpperCase() === 'PASS';
            const remarkText = (item.remarks && String(item.remarks).trim()) || getMarksheetRemark(exactPct);
            const displayName = String(studentMeta?.name || user?.name || 'Student').toUpperCase();
            const displayClass = formatClassLabel(studentMeta?.class || item.className, studentMeta?.section);

            return (
              <View key={item.examId} style={styles.sheetOuter}>
                <View style={styles.sheetInner}>
                  {/* Official Navy & Gold Header matching Admin Panel Marksheet */}
                  <LinearGradient colors={['#0c1f4a', '#16326e']} style={styles.sheetHeader}>
                    <View style={styles.sheetHeaderTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.schoolName} numberOfLines={2}>
                          {SCHOOL_INFO.name}
                        </Text>
                        <Text style={styles.schoolTagline}>DISCIPLINE • KNOWLEDGE • VALUES</Text>
                      </View>
                      <View style={styles.sessionPill}>
                        <Text style={styles.sessionLbl}>SESSION</Text>
                        <Text style={styles.sessionVal}>{academicSession}</Text>
                      </View>
                    </View>
                    <View style={styles.examRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.examHeading}>{String(item.examName || 'Examination').toUpperCase()}</Text>
                        <Text style={styles.studentLine} numberOfLines={1}>
                          {displayName} • {displayClass}
                          {studentMeta?.rollNumber ? ` • Roll ${studentMeta.rollNumber}` : ''}
                        </Text>
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: passed ? '#DCFCE7' : '#FEE2E2' }]}>
                        <Text style={[styles.statusText, { color: passed ? '#15803D' : '#B91C1C' }]}>
                          {passed ? '✓ PASS' : '✗ FAIL'}
                        </Text>
                      </View>
                    </View>
                  </LinearGradient>

                  {/* Student Info Strip */}
                  {studentMeta ? (
                    <View style={styles.infoBox}>
                      <View style={styles.infoGrid}>
                        <Text style={styles.infoItem} numberOfLines={1}>
                          <Text style={styles.infoLbl}>Father: </Text>
                          {String(studentMeta.fatherName || '—').toUpperCase()}
                        </Text>
                        <Text style={styles.infoItem} numberOfLines={1}>
                          <Text style={styles.infoLbl}>Adm. No: </Text>
                          {studentMeta.admissionNo || '—'}
                        </Text>
                        <Text style={styles.infoItem} numberOfLines={1}>
                          <Text style={styles.infoLbl}>D.O.B: </Text>
                          {fmtMarksheetDate(studentMeta.dateOfBirth)}
                        </Text>
                        <Text style={styles.infoItem} numberOfLines={1}>
                          <Text style={styles.infoLbl}>Exam Type: </Text>
                          Regular
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {/* Summary Cards Strip matching Admin Panel Marksheet */}
                  <View style={styles.summaryStrip}>
                    <View style={[styles.summaryCard, { borderTopColor: '#1e40af' }]}>
                      <Text style={styles.summaryLbl}>MAX MARKS</Text>
                      <Text style={[styles.summaryVal, { color: '#1e40af' }]}>{totalMax}</Text>
                    </View>
                    <View style={[styles.summaryCard, { borderTopColor: '#059669' }]}>
                      <Text style={styles.summaryLbl}>OBTAINED</Text>
                      <Text style={[styles.summaryVal, { color: '#059669' }]}>{totalObt}</Text>
                    </View>
                    <View style={[styles.summaryCard, { borderTopColor: '#2563eb' }]}>
                      <Text style={styles.summaryLbl}>PERCENTAGE</Text>
                      <Text style={[styles.summaryVal, { color: '#2563eb', fontSize: 14 }]}>{pctLabel}%</Text>
                    </View>
                    <View style={[styles.summaryCard, { borderTopColor: '#d97706' }]}>
                      <Text style={styles.summaryLbl}>GRADE</Text>
                      <Text style={[styles.summaryVal, { color: '#d97706' }]}>{gradeInfo.grade}</Text>
                    </View>
                  </View>

                  {/* Academic Performance Table matching Admin Panel columns */}
                  <View style={styles.tableWrap}>
                    <View style={styles.perfBanner}>
                      <Text style={styles.perfBannerText}>ACADEMIC PERFORMANCE</Text>
                    </View>
                    <View style={styles.tableHeader}>
                      <Text style={[styles.th, { flex: 2.3 }]}>SUBJECTS</Text>
                      <Text style={[styles.th, { flex: 0.75, textAlign: 'center' }]}>MAX</Text>
                      <Text style={[styles.th, { flex: 0.85, textAlign: 'center' }]}>OBT.</Text>
                      <Text style={[styles.th, { flex: 0.9, textAlign: 'center' }]}>%</Text>
                      <Text style={[styles.th, { flex: 0.7, textAlign: 'center' }]}>GRD</Text>
                    </View>
                    {subjectList.map((sub: any, idx: number) => {
                      const subName = String(sub.name || sub.subject || `Subject ${idx + 1}`);
                      const fullMarks = Number(sub.fullMarks ?? sub.maxMarks ?? 100) || 100;
                      const obtainedMarks = Number(sub.obtainedMarks ?? 0) || 0;
                      const subPctVal = fullMarks > 0 ? (obtainedMarks / fullMarks) * 100 : 0;
                      const subPassed = obtainedMarks >= Math.ceil(fullMarks * 0.3);
                      const sg = getMarksheetGrade(subPctVal);
                      return (
                        <View
                          key={`${item.examId}_${subName}_${idx}`}
                          style={[
                            styles.tableRow,
                            idx % 2 === 1 && styles.tableRowAlt,
                          ]}
                        >
                          <Text style={[styles.td, styles.tdSubj, { flex: 2.3 }]} numberOfLines={1}>
                            {subName.toUpperCase()}
                          </Text>
                          <Text style={[styles.td, { flex: 0.75, textAlign: 'center', color: '#475569' }]}>
                            {fullMarks}
                          </Text>
                          <Text style={[styles.td, { flex: 0.85, textAlign: 'center', color: '#0c1f4a', fontWeight: '800' }]}>
                            {obtainedMarks}
                          </Text>
                          <Text style={[styles.td, { flex: 0.9, textAlign: 'center', color: '#334155', fontSize: 11.5 }]}>
                            {subPctVal.toFixed(1)}
                          </Text>
                          <Text
                            style={[
                              styles.td,
                              {
                                flex: 0.7,
                                textAlign: 'center',
                                color: subPassed ? '#0c1f4a' : '#B91C1C',
                                fontWeight: '800',
                              },
                            ]}
                          >
                            {sg.grade}
                          </Text>
                        </View>
                      );
                    })}
                    <View style={styles.totalRow}>
                      <Text style={[styles.totalCell, { flex: 2.3 }]}>TOTAL (ALL SUBJECTS)</Text>
                      <Text style={[styles.totalCell, { flex: 0.75, textAlign: 'center' }]}>{totalMax}</Text>
                      <Text style={[styles.totalCell, { flex: 0.85, textAlign: 'center' }]}>{totalObt}</Text>
                      <Text style={[styles.totalCell, { flex: 0.9, textAlign: 'center', fontSize: 11.5 }]}>{pctLabel}</Text>
                      <Text style={[styles.totalCell, { flex: 0.7, textAlign: 'center' }]}>{gradeInfo.grade}</Text>
                    </View>
                  </View>

                  {/* Remarks Bar matching Admin Panel Marksheet */}
                  <View style={styles.remarksBar}>
                    <View style={styles.remarksTag}>
                      <Text style={styles.remarksTagTxt}>REMARKS</Text>
                    </View>
                    <Text style={styles.remarksTxt}>{remarkText}</Text>
                  </View>

                  {/* Download Button */}
                  {item.canDownloadMarksheet ? (
                    <TouchableOpacity
                      style={styles.downloadBtn}
                      onPress={() => void handleDownloadMarksheet(item.examId, item.examName)}
                      disabled={downloadingId === item.examId}
                      activeOpacity={0.85}
                    >
                      {downloadingId === item.examId ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <>
                          <Feather name="download" size={16} color="#FFFFFF" />
                          <Text style={styles.downloadBtnText}>Download Marksheet PDF</Text>
                          <View style={styles.dupPill}>
                            <Text style={styles.dupPillText}>DUPLICATE COPY</Text>
                          </View>
                        </>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.disabledDlBox}>
                      <Feather name="lock" size={14} color="#64748B" />
                      <Text style={styles.disabledDlText}>
                        Marksheet PDF download is currently disabled by administration.
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <PDFSavedModal
        visible={savedPdf.visible}
        filename={savedPdf.filename}
        fileUri={savedPdf.fileUri}
        onDismiss={() => setSavedPdf({ visible: false, filename: '' })}
      />
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 14, gap: 16, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 28 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 20 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  sheetOuter: {
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#0c1f4a',
    backgroundColor: '#fdfefb',
    padding: 4,
    shadowColor: '#0c1f4a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 5,
  },
  sheetInner: {
    borderRadius: 11,
    borderWidth: 1.2,
    borderColor: '#c8a040',
    padding: 12,
    gap: 11,
    backgroundColor: '#fdfefb',
  },
  sheetHeader: {
    borderRadius: 10,
    padding: 12,
    gap: 10,
    borderBottomWidth: 2.5,
    borderBottomColor: '#c8a040',
  },
  sheetHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  schoolName: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  schoolTagline: {
    color: '#e8c96a',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 2,
  },
  sessionPill: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: '#c8a040',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignItems: 'center',
  },
  sessionLbl: { color: '#e8c96a', fontSize: 8, fontWeight: '700', letterSpacing: 1 },
  sessionVal: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  examRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(200,160,64,0.35)',
  },
  examHeading: { color: '#FFFFFF', fontSize: 15, fontWeight: '900', letterSpacing: 0.4 },
  studentLine: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  statusBadge: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  statusText: { fontSize: 11.5, fontWeight: '900' },
  infoBox: {
    borderWidth: 1,
    borderColor: '#c8a040',
    borderRadius: 9,
    backgroundColor: '#fdfcf5',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4, columnGap: 10 },
  infoItem: { width: '47%', fontSize: 11.5, color: '#1a1a2e', fontWeight: '700' },
  infoLbl: { color: '#0c1f4a', fontWeight: '600' },
  summaryStrip: { flexDirection: 'row', gap: 7 },
  summaryCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dbe3f0',
    borderTopWidth: 3,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  summaryLbl: { fontSize: 8.5, fontWeight: '800', color: '#475569', letterSpacing: 0.3 },
  summaryVal: { fontSize: 16, fontWeight: '900', marginTop: 3 },
  tableWrap: {
    borderRadius: 9,
    borderWidth: 1.2,
    borderColor: '#0c1f4a',
    overflow: 'hidden',
  },
  perfBanner: {
    backgroundColor: '#0c1f4a',
    paddingVertical: 6,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200,160,64,0.45)',
  },
  perfBannerText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#122d60',
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  th: { fontSize: 10.5, fontWeight: '800', color: '#e8c96a' },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#dde4f0',
  },
  tableRowAlt: { backgroundColor: '#f5f7fc' },
  td: { fontSize: 12 },
  tdSubj: { color: '#0c1f4a', fontWeight: '700', fontSize: 11.5 },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e8edf8',
    borderTopWidth: 1.5,
    borderTopColor: '#0c1f4a',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  totalCell: { fontSize: 11.5, fontWeight: '900', color: '#0c1f4a' },
  remarksBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 8,
    borderWidth: 1.2,
    borderColor: '#d0d8ea',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  remarksTag: {
    backgroundColor: '#0c1f4a',
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  remarksTagTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  remarksTxt: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 11.5,
    color: '#1e293b',
    fontWeight: '500',
    lineHeight: 16,
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0c1f4a',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#c8a040',
  },
  downloadBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  dupPill: {
    backgroundColor: 'rgba(239,68,68,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.65)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  dupPillText: { color: '#FECACA', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5 },
  disabledDlBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 11,
  },
  disabledDlText: { flex: 1, fontSize: 12, color: '#475569', fontWeight: '600' },
});
