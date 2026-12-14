import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import StudentAccessGate from '@/components/StudentAccessGate';
import PDFSavedModal from '@/components/PDFSavedModal';
import StudentPayFeeModal, {
  type PayableFeeItem,
  type StudentPaymentConfig,
} from '@/components/StudentPayFeeModal';
import PaymentVerificationModal, {
  type PaymentFeedbackPayload,
} from '@/components/PaymentVerificationModal';
import {
  formatRupees,
  getStudentCacheAgeMs,
  peekStudentCache,
  readStudentCache,
  sanitizeStudentErrorMessage,
  studentApiFetch,
} from '@/utils/studentApi';
import { buildStudentFeeReceiptHtml } from '@/utils/studentDocumentPdf';
import { downloadHtmlAsPdf } from '@/utils/pdfExport';

interface ManualPaymentRow {
  id: string;
  feeTypeName: string;
  amount: number;
  transactionId: string;
  payerNote?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  adminRemarks?: string;
  receiptNumber?: string;
}

function formatSubmissionDate(iso?: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString();
  } catch {
    return String(iso);
  }
}

export default function StudentFeesScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const studentId = user?.id ? String(user.id) : undefined;
  const activeIdRef = useRef<string | undefined>(studentId);
  activeIdRef.current = studentId;
  const initialCached = peekStudentCache('/student/fees', studentId);
  const hasDataRef = useRef(Boolean(initialCached?.data));
  const initialLoadDoneRef = useRef(false);

  const [loading, setLoading] = useState(!initialCached?.data);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [data, setData] = useState<any>(initialCached?.data ?? null);
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<PaymentFeedbackPayload | null>(null);
  const [savedPdf, setSavedPdf] = useState<{ visible: boolean; filename: string; fileUri?: string | null }>({
    visible: false,
    filename: '',
  });
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const showPaymentFeedback = useCallback((payload: PaymentFeedbackPayload) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setPaymentFeedback(payload);
    }, 80);
  }, []);

  const load = useCallback(
    async (isRefresh = false, silent = false) => {
      const reqId = studentId;
      if (!reqId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (isRefresh && !silent) {
        setRefreshing(true);
      } else if (!isRefresh) {
        const mem = peekStudentCache('/student/fees', reqId);
        if (mem?.data) {
          setData(mem.data);
          hasDataRef.current = true;
          setLoading(false);
        } else {
          const cached = await readStudentCache('/student/fees', reqId);
          if (activeIdRef.current !== reqId) return;
          if (cached?.data) {
            setData(cached.data);
            hasDataRef.current = true;
            setLoading(false);
          } else {
            setData(null);
            hasDataRef.current = false;
            setLoading(true);
          }
        }
      }
      setBlockedMsg(null);
      try {
        const res = await studentApiFetch(authenticatedFetch, '/student/fees', undefined, {
          studentId: reqId,
        });
        if (activeIdRef.current !== reqId) return;
        if (res.ok && res.data) {
          setData(res.data);
          hasDataRef.current = true;
          setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
        } else if (res.isAccessDisabled) {
          setBlockedMsg(res.message || null);
          setOfflineMeta({ offline: false });
        } else if (res.error === 'NETWORK_ERROR') {
          setOfflineMeta({ offline: true, cachedAt: null });
        } else if (!hasDataRef.current) {
          Alert.alert('Error', sanitizeStudentErrorMessage(res.message, 'Could not load fee details.'));
        }
      } catch (err: any) {
        if (activeIdRef.current === reqId) {
          setOfflineMeta({ offline: true, cachedAt: null });
          if (!hasDataRef.current) {
            Alert.alert('Error', sanitizeStudentErrorMessage(err, 'Could not load fee details.'));
          }
        }
      } finally {
        if (activeIdRef.current === reqId) {
          setLoading(false);
          setRefreshing(false);
          initialLoadDoneRef.current = true;
        }
      }
    },
    [authenticatedFetch, studentId],
  );

  useEffect(() => {
    initialLoadDoneRef.current = false;
    void load(false);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      if (initialLoadDoneRef.current && getStudentCacheAgeMs('/student/fees', studentId) > 2_000) {
        void load(true, true);
      }
    }, [load, studentId]),
  );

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
      Alert.alert('PDF Error', sanitizeStudentErrorMessage(err, 'Could not download receipt PDF.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const summary = data?.summary ?? {};
  const paymentConfig: StudentPaymentConfig | null = data?.paymentConfig ?? null;
  const payableItems: PayableFeeItem[] = Array.isArray(data?.payableItems) ? data.payableItems : [];
  // Approved manual payments appear only in Payment History (never as an "Approved" card here).
  const manualPayments: ManualPaymentRow[] = (
    Array.isArray(data?.manualPayments) ? data.manualPayments : []
  ).filter((m: any) => String(m?.status ?? 'pending').trim().toLowerCase() !== 'approved');
  const canPayOnlineOrManual = Boolean(paymentConfig?.razorpayEnabled || paymentConfig?.manualEnabled);

  const history: any[] = Array.isArray(summary.confirmedPayments)
    ? summary.confirmedPayments
    : Array.isArray(summary.paymentHistory)
      ? summary.paymentHistory
      : [];
  const rawStatus = String(summary.feeStatus || 'pending').toLowerCase();
  const feeStatus =
    rawStatus === 'fully_paid' || rawStatus === 'paid'
      ? 'PAID'
      : rawStatus === 'partially_paid' || rawStatus === 'partial'
        ? 'PARTIAL'
        : 'PENDING';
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
        subtitle="Real-time fee account, online payment & official receipts"
        colors={['#9F1239', '#E11D48', '#F43F5E']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={Boolean(data)} />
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
                  Approved Discount / Concession: {formatRupees(summary.discountAmount ?? summary.approvedDiscount)}
                </Text>
              )}

              {canPayOnlineOrManual && (
                <TouchableOpacity
                  style={styles.payNowBtn}
                  onPress={() => setPayModalOpen(true)}
                  activeOpacity={0.85}
                >
                  <Feather name="credit-card" size={17} color="#FFFFFF" />
                  <Text style={styles.payNowBtnText}>
                    Pay Fee Now{' '}
                    {paymentConfig?.razorpayEnabled && paymentConfig?.manualEnabled
                      ? '(Razorpay / Manual QR)'
                      : paymentConfig?.razorpayEnabled
                        ? '(Razorpay Online)'
                        : '(Manual QR / UPI)'}
                  </Text>
                  <Feather name="arrow-right" size={16} color="#FFFFFF" />
                </TouchableOpacity>
              )}
            </View>

            {manualPayments.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Manual QR / UPI Submissions ({manualPayments.length})
                </Text>
                {manualPayments.map((mp) => {
                  const mpColors =
                    mp.status === 'approved'
                      ? { bg: '#DCFCE7', fg: '#166534', label: 'Approved' }
                      : mp.status === 'rejected'
                        ? { bg: '#FEE2E2', fg: '#991B1B', label: 'Rejected' }
                        : { bg: '#FEF3C7', fg: '#92400E', label: 'Pending Verification' };
                  return (
                    <View
                      key={mp.id}
                      style={[styles.manualCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[styles.payTitle, { color: colors.text, flex: 1 }]}>{mp.feeTypeName}</Text>
                        <View style={[styles.statusBadge, { backgroundColor: mpColors.bg }]}>
                          <Text style={[styles.statusText, { color: mpColors.fg }]}>{mpColors.label}</Text>
                        </View>
                      </View>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.paySub, { color: colors.mutedForeground }]}>
                          UTR / Txn No: {mp.transactionId}
                        </Text>
                        <Text style={styles.payAmt}>{formatRupees(mp.amount)}</Text>
                      </View>
                      <Text style={[styles.payMeta, { color: colors.mutedForeground }]}>
                        Submitted: {formatSubmissionDate(mp.submittedAt)}
                      </Text>
                      {mp.receiptNumber ? (
                        <Text style={styles.manualReceipt}>Official Receipt: {mp.receiptNumber}</Text>
                      ) : null}
                      {mp.adminRemarks ? (
                        <Text style={[styles.manualRemarks, { color: mp.status === 'rejected' ? '#B91C1C' : '#047857' }]}>
                          Admin Note: {mp.adminRemarks}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </>
            )}

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment History ({history.length})</Text>

            {history.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="credit-card" size={32} color="#E11D48" />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  No completed fee payments recorded yet.
                </Text>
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

      {payModalOpen ? (
        <StudentPayFeeModal
          visible={payModalOpen}
          onClose={() => setPayModalOpen(false)}
          payableItems={payableItems}
          paymentConfig={paymentConfig}
          authenticatedFetch={authenticatedFetch}
          onPaymentUpdated={() => load(true)}
          onPaymentFeedback={showPaymentFeedback}
        />
      ) : null}

      <PaymentVerificationModal
        visible={Boolean(paymentFeedback)}
        payload={paymentFeedback}
        onDismiss={() => setPaymentFeedback(null)}
      />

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
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusText: { fontSize: 11.5, fontWeight: '800' },
  grid: { flexDirection: 'row', gap: 10 },
  box: { flex: 1, borderRadius: 14, padding: 12, alignItems: 'center' },
  boxLbl: { fontSize: 11.5, fontWeight: '700' },
  boxVal: { fontSize: 16, fontWeight: '900', marginTop: 4 },
  discountText: { fontSize: 12.5, fontWeight: '700', color: '#047857' },
  payNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#E11D48',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  payNowBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', flexShrink: 1 },
  manualCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 5 },
  manualReceipt: { fontSize: 12, fontWeight: '800', color: '#15803D', marginTop: 2 },
  manualRemarks: { fontSize: 12, fontWeight: '600', marginTop: 2 },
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
