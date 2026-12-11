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
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import StudentAccessGate from '@/components/StudentAccessGate';
import PDFSavedModal from '@/components/PDFSavedModal';
import { formatRupees, readStudentCache, studentApiFetch } from '@/utils/studentApi';
import { buildStudentFeeReceiptHtml } from '@/utils/studentDocumentPdf';
import { downloadHtmlAsPdf } from '@/utils/pdfExport';

export default function StudentFeesScreen() {
  const colors = useColors();
  const { authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [data, setData] = useState<any>(null);
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [savedPdf, setSavedPdf] = useState<{ visible: boolean; filename: string; fileUri?: string | null }>({
    visible: false,
    filename: '',
  });

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/fees');
      if (cached?.data) { setData(cached.data); setLoading(false); }
      else setLoading(true);
    }
    setBlockedMsg(null);
    const res = await studentApiFetch(authenticatedFetch, '/student/fees');
    if (res.ok && res.data) {
      setData(res.data);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.isAccessDisabled) {
      setBlockedMsg(res.message || null);
    } else {
      Alert.alert('Error', res.message || 'Could not load fee details.');
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch]);

  useEffect(() => { void load(); }, [load]);

  const handleReceipt = async (payment: any) => {
    if (!data) return;
    setDownloadingId(String(payment.id));
    try {
      const html = buildStudentFeeReceiptHtml({
        student: data.student,
        payment,
        summary: data.summary,
        branding: data.branding,
      });
      const filename = `FeeReceipt_${String(payment.receiptNumber || payment.receiptNo || payment.id).replace(/[^a-zA-Z0-9]+/g, '_')}`;
      await downloadHtmlAsPdf(html, filename, '.page', 'img[alt="QR"]', true, (savedName, uri) => {
        setSavedPdf({ visible: true, filename: savedName, fileUri: uri });
      });
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Could not download receipt PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const summary = data?.summary ?? {};
  const history: any[] = Array.isArray(summary.confirmedPayments) ? summary.confirmedPayments : (Array.isArray(summary.paymentHistory) ? summary.paymentHistory : []);
  const rawStatus = String(summary.feeStatus || 'pending').toLowerCase();
  const feeStatus = rawStatus === 'fully_paid' || rawStatus === 'paid' ? 'PAID' : rawStatus === 'partially_paid' || rawStatus === 'partial' ? 'PARTIAL' : 'PENDING';
  const statusColors =
    feeStatus === 'PAID'
      ? { bg: '#DCFCE7', fg: '#166534' }
      : feeStatus === 'PARTIAL'
        ? { bg: '#FEF3C7', fg: '#92400E' }
        : { bg: '#FEE2E2', fg: '#991B1B' };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader
        title="Fee Details"
        subtitle="Real-time fee account & official receipts"
        colors={['#9F1239', '#E11D48', '#F43F5E']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} />
        {loading ? (
          <ActivityIndicator size="large" color="#E11D48" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Fee Details Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : (
          <>
            <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Fee Account Summary</Text>
                <View style={[styles.statusBadge, { backgroundColor: statusColors.bg }]}>
                  <Text style={[styles.statusText, { color: statusColors.fg }]}>{feeStatus}</Text>
                </View>
              </View>

              <View style={styles.grid}>
                <View style={[styles.box, { backgroundColor: '#EFF6FF' }]}>
                  <Text style={[styles.boxLbl, { color: '#1E40AF' }]}>Total Fees</Text>
                  <Text style={[styles.boxVal, { color: '#1E3A8A' }]}>{formatRupees(summary.totalApplicableFees)}</Text>
                </View>
                <View style={[styles.box, { backgroundColor: '#DCFCE7' }]}>
                  <Text style={[styles.boxLbl, { color: '#166534' }]}>Paid Fees</Text>
                  <Text style={[styles.boxVal, { color: '#047857' }]}>{formatRupees(summary.totalPaid)}</Text>
                </View>
                <View style={[styles.box, { backgroundColor: '#FEE2E2' }]}>
                  <Text style={[styles.boxLbl, { color: '#991B1B' }]}>Pending</Text>
                  <Text style={[styles.boxVal, { color: '#DC2626' }]}>{formatRupees(summary.pendingAmount)}</Text>
                </View>
              </View>

              {Number((summary.discountAmount ?? summary.approvedDiscount) || 0) > 0 && (
                <Text style={styles.discountText}>
                  Approved Discount / Concession: {formatRupees((summary.discountAmount ?? summary.approvedDiscount))}
                </Text>
              )}
            </View>

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment History ({history.length})</Text>

            {history.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="credit-card" size={32} color="#E11D48" />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No completed fee payments recorded yet.</Text>
              </View>
            ) : (
              history.map((pay) => (
                <View key={pay.id} style={[styles.payCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.payTitle, { color: colors.text }]}>
                      {pay.feeTypeName || pay.month || 'School Fee Payment'}
                    </Text>
                    <Text style={[styles.paySub, { color: colors.mutedForeground }]}>
                      Date: {pay.date || '—'} • Mode: {pay.paymentMethod || pay.mode || 'Cash'}
                    </Text>
                    <Text style={[styles.payMeta, { color: colors.mutedForeground }]}>
                      Receipt No: {pay.receiptNumber || pay.receiptNo || pay.id}
                    </Text>
                  </View>
                  <View style={styles.payRight}>
                    <Text style={styles.payAmt}>{formatRupees(pay.amount)}</Text>
                    <TouchableOpacity
                      style={styles.receiptBtn}
                      onPress={() => void handleReceipt(pay)}
                      disabled={downloadingId === String(pay.id)}
                    >
                      {downloadingId === String(pay.id) ? (
                        <ActivityIndicator size="small" color="#4F46E5" />
                      ) : (
                        <>
                          <Feather name="download" size={13} color="#4F46E5" />
                          <Text style={styles.receiptBtnText}>Receipt</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>

      <PDFSavedModal
        visible={savedPdf.visible}
        filename={savedPdf.filename}
        fileUri={savedPdf.fileUri}
        onDismiss={() => setSavedPdf({ visible: false, filename: '' })}
      />
      <StudentBottomNav active="more" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  summaryCard: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  statusText: { fontSize: 12, fontWeight: '800' },
  grid: { flexDirection: 'row', gap: 10 },
  box: { flex: 1, borderRadius: 14, padding: 12, alignItems: 'center' },
  boxLbl: { fontSize: 11.5, fontWeight: '700' },
  boxVal: { fontSize: 16, fontWeight: '900', marginTop: 4 },
  discountText: { fontSize: 12.5, fontWeight: '700', color: '#047857' },
  emptyCard: { borderRadius: 18, borderWidth: 1, padding: 26, alignItems: 'center', gap: 10 },
  emptyText: { fontSize: 13.5, textAlign: 'center' },
  payCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14 },
  payTitle: { fontSize: 14.5, fontWeight: '800' },
  paySub: { fontSize: 12, marginTop: 2 },
  payMeta: { fontSize: 11.5, marginTop: 2 },
  payRight: { alignItems: 'flex-end', gap: 6 },
  payAmt: { fontSize: 16, fontWeight: '900', color: '#047857' },
  receiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  receiptBtnText: { fontSize: 12, fontWeight: '700', color: '#4F46E5' },
});
