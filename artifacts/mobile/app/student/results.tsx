import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentAccessGate from '@/components/StudentAccessGate';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import PDFSavedModal from '@/components/PDFSavedModal';
import { computeSubjectGrade, readStudentCache, studentApiFetch } from '@/utils/studentApi';
import { buildStudentMarksheetHtml } from '@/utils/studentDocumentPdf';
import { downloadHtmlAsPdf } from '@/utils/pdfExport';

export default function StudentResultsScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [results, setResults] = useState<any[]>([]);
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
        setLoading(false);
      } else {
        setLoading(true);
      }
    }
    setBlockedMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/results', undefined, { studentId: user?.id });
    if (res.ok && res.data) {
      setResults(Array.isArray(res.data.results) ? res.data.results : []);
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
      const html = buildStudentMarksheetHtml(res.data);
      const safeExam = examName.replace(/[^a-zA-Z0-9]+/g, '_');
      const safeName = String(res.data.student?.name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_');
      const filename = `Marksheet_${safeName}_${safeExam}`;
      await downloadHtmlAsPdf(html, filename, '.page', 'img[alt="QR"]', true, (savedName, uri) => {
        setSavedPdf({ visible: true, filename: savedName, fileUri: uri });
      });
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Could not generate marksheet PDF.');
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
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} />

        {loading && results.length === 0 ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Results Currently Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : results.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="award" size={36} color="#7C3AED" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Published Results Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Your examination results will appear here once published by the school administration.
            </Text>
          </View>
        ) : (
          results.map((item) => (
            <View key={item.examId} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.examName, { color: colors.text }]}>{item.examName}</Text>
                  <Text style={[styles.examMeta, { color: colors.mutedForeground }]}>
                    Date: {item.examDate || '—'} • Grade {item.grade}
                  </Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: item.status === 'PASS' ? '#DCFCE7' : '#FEE2E2' }]}>
                  <Text style={[styles.statusText, { color: item.status === 'PASS' ? '#166534' : '#991B1B' }]}>{item.status}</Text>
                </View>
              </View>

              <View style={styles.summaryStrip}>
                <View style={styles.summaryPill}>
                  <Text style={styles.pillLbl}>Total</Text>
                  <Text style={styles.pillVal}>{item.totalObtainedMarks}/{item.totalFullMarks}</Text>
                </View>
                <View style={styles.summaryPill}>
                  <Text style={styles.pillLbl}>Percentage</Text>
                  <Text style={styles.pillVal}>{item.percentage}%</Text>
                </View>
                <View style={styles.summaryPill}>
                  <Text style={styles.pillLbl}>Grade</Text>
                  <Text style={styles.pillVal}>{item.grade}</Text>
                </View>
              </View>

              <View style={[styles.table, { borderColor: colors.border }]}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.th, { flex: 2.2 }]}>Subject</Text>
                  <Text style={[styles.th, { flex: 1, textAlign: 'center' }]}>Marks</Text>
                  <Text style={[styles.th, { flex: 0.7, textAlign: 'center' }]}>Grade</Text>
                </View>
                {(item.subjects || []).map((sub: any, idx: number) => {
                  const subName = sub.name || sub.subject || `Subject ${idx + 1}`;
                  const subGrade = sub.grade || computeSubjectGrade(Number(sub.obtainedMarks || 0), Number(sub.fullMarks || 100), sub.passed);
                  return (
                    <View key={`${item.examId}_${subName}_${idx}`} style={[styles.tableRow, { borderTopColor: colors.border }]}>
                      <Text style={[styles.td, { flex: 2.2, color: colors.text, fontWeight: '600' }]}>{subName}</Text>
                      <Text style={[styles.td, { flex: 1, textAlign: 'center', color: '#1E3A8A', fontWeight: '800' }]}>
                        {sub.obtainedMarks}/{sub.fullMarks}
                      </Text>
                      <Text style={[styles.td, { flex: 0.7, textAlign: 'center', color: sub.passed ? '#047857' : '#DC2626', fontWeight: '800' }]}>
                        {subGrade}
                      </Text>
                    </View>
                  );
                })}
              </View>

              {item.remarks ? <Text style={[styles.remarks, { color: colors.mutedForeground }]}>Remarks: {item.remarks}</Text> : null}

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
                      <Text style={styles.downloadBtnText}>Download Official Marksheet PDF</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <View style={styles.disabledDlBox}>
                  <Feather name="lock" size={14} color="#64748B" />
                  <Text style={styles.disabledDlText}>Marksheet PDF download is currently disabled by administration.</Text>
                </View>
              )}
            </View>
          ))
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
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 20 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  examName: { fontSize: 17, fontWeight: '900' },
  examMeta: { fontSize: 12.5, marginTop: 2 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  statusText: { fontSize: 12, fontWeight: '800' },
  summaryStrip: { flexDirection: 'row', gap: 8 },
  summaryPill: { flex: 1, backgroundColor: '#EEF2FF', borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  pillLbl: { fontSize: 11, fontWeight: '700', color: '#4338CA' },
  pillVal: { fontSize: 16, fontWeight: '900', color: '#1E1B4B', marginTop: 2 },
  table: { borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  tableHeader: { flexDirection: 'row', backgroundColor: '#1E3A8A', paddingHorizontal: 10, paddingVertical: 8 },
  th: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  tableRow: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
  td: { fontSize: 13 },
  remarks: { fontSize: 12.5, fontStyle: 'italic' },
  downloadBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#4F46E5', borderRadius: 14, paddingVertical: 13 },
  downloadBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  disabledDlBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F1F5F9', borderRadius: 12, padding: 11 },
  disabledDlText: { flex: 1, fontSize: 12, color: '#475569', fontWeight: '600' },
});
