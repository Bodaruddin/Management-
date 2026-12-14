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
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import StudentAccessGate from '@/components/StudentAccessGate';
import PDFSavedModal from '@/components/PDFSavedModal';
import {
  formatRupees,
  getStudentCacheAgeMs,
  peekStudentCache,
  readStudentCache,
  sanitizeStudentErrorMessage,
  studentApiFetch,
} from '@/utils/studentApi';
import { buildStudentAdmitCardHtml } from '@/utils/studentDocumentPdf';
import { downloadHtmlAsPdf } from '@/utils/pdfExport';

export default function StudentAdmitCardScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const activeIdRef = useRef<string | undefined>(user?.id);
  activeIdRef.current = user?.id;
  const initialCached = peekStudentCache('/student/admit-cards', user?.id);
  const initialLoadDoneRef = useRef(false);
  const [loading, setLoading] = useState(!Array.isArray(initialCached?.data?.admitCards));
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [admitCards, setAdmitCards] = useState<any[]>(
    Array.isArray(initialCached?.data?.admitCards) ? initialCached.data.admitCards : [],
  );
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [savedPdf, setSavedPdf] = useState<{ visible: boolean; filename: string; fileUri?: string | null }>({
    visible: false,
    filename: '',
  });

  const load = useCallback(async (isRefresh = false, silent = false) => {
    const requestStudentId = user?.id;
    if (!requestStudentId) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (isRefresh && !silent) {
      setRefreshing(true);
    } else if (!isRefresh) {
      const mem = peekStudentCache('/student/admit-cards', requestStudentId);
      if (mem?.data && Array.isArray(mem.data.admitCards)) {
        setAdmitCards(mem.data.admitCards);
        setLoading(false);
      } else {
        const cached = await readStudentCache('/student/admit-cards', requestStudentId);
        if (activeIdRef.current !== requestStudentId) return;
        if (cached?.data && Array.isArray(cached.data.admitCards)) {
          setAdmitCards(cached.data.admitCards);
          setLoading(false);
        } else {
          setAdmitCards([]);
          setLoading(true);
        }
      }
    }
    setBlockedMsg(null);
    try {
      const res = await studentApiFetch(authenticatedFetch, '/student/admit-cards', undefined, {
        studentId: requestStudentId,
      });
      if (activeIdRef.current !== requestStudentId) return;
      if (res.ok && res.data) {
        setAdmitCards(Array.isArray(res.data.admitCards) ? res.data.admitCards : []);
        setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
      } else if (res.isAccessDisabled) {
        setBlockedMsg(res.message || null);
        setOfflineMeta({ offline: false });
      } else if (res.error === 'NETWORK_ERROR') {
        setOfflineMeta({ offline: true, cachedAt: null });
      } else if (!silent) {
        Alert.alert('Error', sanitizeStudentErrorMessage(res.message, 'Could not check admit card status.'));
      }
    } catch (err: any) {
      if (activeIdRef.current === requestStudentId) {
        setOfflineMeta({ offline: true, cachedAt: null });
        if (!silent) {
          Alert.alert('Error', sanitizeStudentErrorMessage(err, 'Could not check admit card status.'));
        }
      }
    } finally {
      if (activeIdRef.current === requestStudentId) {
        setLoading(false);
        setRefreshing(false);
        initialLoadDoneRef.current = true;
      }
    }
  }, [authenticatedFetch, user?.id]);

  useEffect(() => {
    initialLoadDoneRef.current = false;
    const mem = peekStudentCache('/student/admit-cards', user?.id);
    if (mem?.data && Array.isArray(mem.data.admitCards)) {
      setAdmitCards(mem.data.admitCards);
      setLoading(false);
    } else {
      setAdmitCards([]);
    }
    void load(false);
  }, [user?.id, load]);

  useFocusEffect(
    useCallback(() => {
      if (initialLoadDoneRef.current && getStudentCacheAgeMs('/student/admit-cards', user?.id) > 2_000) {
        void load(true, true);
      }
    }, [load, user?.id]),
  );

  const handleDownload = async (examId: string, examName: string) => {
    setDownloadingId(examId);
    try {
      // Server ALWAYS re-checks all 3 conditions live before issuing the document
      const res = await studentApiFetch(authenticatedFetch, `/student/admit-cards/${encodeURIComponent(examId)}/download`);
      if (!res.ok || !res.data) {
        Alert.alert(
          res.isFeePending ? 'Fee Clearance Required' : 'Download Unavailable',
          res.message || 'Your admit card is currently unavailable.',
        );
        // Refresh list so live fee summary reflects latest server state
        void load(true);
        return;
      }
      const html = buildStudentAdmitCardHtml(res.data);
      const safeExam = examName.replace(/[^a-zA-Z0-9]+/g, '_');
      const safeName = String(res.data.student?.name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_');
      const filename = `AdmitCard_${safeName}_${safeExam}`;
      await downloadHtmlAsPdf(html, filename, '.pg', 'img[alt="QR"]', true, (savedName, uri) => {
        setSavedPdf({ visible: true, filename: savedName, fileUri: uri });
      });
    } catch (err: any) {
      Alert.alert('PDF Error', sanitizeStudentErrorMessage(err, 'Could not generate Admit Card PDF.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader
        title="Admit Card"
        subtitle="Live eligibility & fee clearance verification"
        colors={['#065F46', '#059669', '#0D9488']}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={admitCards.length > 0} />
        {loading ? (
          <ActivityIndicator size="large" color="#059669" style={{ marginTop: 40 }} />
        ) : blockedMsg ? (
          <StudentAccessGate title="Admit Card Unavailable" message={blockedMsg} onRetry={() => void load(true)} />
        ) : admitCards.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="file-text" size={38} color="#059669" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Published Admit Cards Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Admit cards will appear here once generated and published by the school administration for your class.
            </Text>
            <TouchableOpacity style={styles.refreshEmptyBtn} onPress={() => void load(true)} activeOpacity={0.85}>
              <Feather name="refresh-cw" size={14} color="#059669" />
              <Text style={styles.refreshEmptyBtnText}>Check Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          admitCards.map((card) => {
            const cond = card.conditions || {};
            const fee = card.feeSummary || {};
            const requiredItems: Array<{ label: string; required: number; paid: number; pending: number; cleared: boolean }> =
              Array.isArray(fee.requiredItems) ? fee.requiredItems : [];
            const history: any[] = Array.isArray(fee.confirmedPayments) ? fee.confirmedPayments : (Array.isArray(fee.paymentHistory) ? fee.paymentHistory : []);
            const isFeeBlocked = !cond.feeCleared && card.requireFeeClearance;

            return (
              <View key={card.examId} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.examName, { color: colors.text }]}>{card.examName}</Text>
                    <Text style={[styles.examMeta, { color: colors.mutedForeground }]}>
                      {/^class\s+/i.test(String(card.className || '')) ? card.className : `Class ${card.className}`} • Exam Date: {card.examDate || 'TBA'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      { backgroundColor: card.canDownload ? '#DCFCE7' : isFeeBlocked ? '#FEF3C7' : '#F1F5F9' },
                    ]}
                  >
                    <Feather
                      name={card.canDownload ? 'check-circle' : isFeeBlocked ? 'alert-triangle' : 'lock'}
                      size={13}
                      color={card.canDownload ? '#166534' : isFeeBlocked ? '#92400E' : '#475569'}
                    />
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: card.canDownload ? '#166534' : isFeeBlocked ? '#92400E' : '#475569' },
                      ]}
                    >
                      {card.canDownload ? 'Ready' : isFeeBlocked ? 'Fee Pending' : 'Locked'}
                    </Text>
                  </View>
                </View>

                {/* Live 3-Condition Verification Badges */}
                <View style={styles.checkList}>
                  <View style={styles.checkRow}>
                    <Feather
                      name={cond.adminPermission ? 'check-circle' : 'x-circle'}
                      size={15}
                      color={cond.adminPermission ? '#059669' : '#DC2626'}
                    />
                    <Text style={[styles.checkText, { color: colors.text }]}>
                      Admin Permission: {cond.adminPermission ? 'Enabled' : 'Disabled'}
                    </Text>
                  </View>
                  <View style={styles.checkRow}>
                    <Feather
                      name={cond.published ? 'check-circle' : 'x-circle'}
                      size={15}
                      color={cond.published ? '#059669' : '#DC2626'}
                    />
                    <Text style={[styles.checkText, { color: colors.text }]}>
                      Exam Admit Card: {cond.published ? 'Generated & Published' : 'Not Published'}
                    </Text>
                  </View>
                  <View style={styles.checkRow}>
                    <Feather
                      name={cond.feeCleared ? 'check-circle' : 'alert-circle'}
                      size={15}
                      color={cond.feeCleared ? '#059669' : '#D97706'}
                    />
                    <Text style={[styles.checkText, { color: colors.text }]}>
                      Exam Payment Clearance:{' '}
                      {!card.requireFeeClearance
                        ? 'Not Required'
                        : cond.exceptionGranted && !fee.isCleared
                          ? `Special Admin Approval (${cond.exceptionApprovedBy || 'Admin'})`
                          : fee.isCleared
                            ? 'Payment Cleared'
                            : `Pending ${formatRupees(fee.pendingAmount)}`}
                    </Text>
                  </View>
                  {card.requireFeeClearance && requiredItems.length > 0 && (
                    <View style={styles.reqItemsWrap}>
                      {requiredItems.map((item) => (
                        <View key={item.label} style={styles.reqItemRow}>
                          <Text style={styles.reqItemLabel} numberOfLines={1}>
                            • {item.label}
                          </Text>
                          <Text style={[styles.reqItemVal, { color: item.cleared ? '#047857' : '#B45309' }]}>
                            {item.cleared
                              ? `${formatRupees(item.paid)} / ${formatRupees(item.required)} Paid`
                              : `Paid ${formatRupees(item.paid)} • Due ${formatRupees(item.pending)}`}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* Status Banner */}
                {card.canDownload ? (
                  <>
                    <View style={styles.readyBanner}>
                      <Feather name="award" size={18} color="#047857" />
                      <Text style={styles.readyBannerText}>{card.statusMessage}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.downloadBtn}
                      onPress={() => void handleDownload(card.examId, card.examName)}
                      disabled={downloadingId === card.examId}
                      activeOpacity={0.85}
                    >
                      {downloadingId === card.examId ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <>
                          <Feather name="download" size={17} color="#FFFFFF" />
                          <Text style={styles.downloadBtnText}>Download Admit Card PDF</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </>
                ) : isFeeBlocked ? (
                  <View style={styles.pendingBox}>
                    <View style={styles.pendingHead}>
                      <Feather name="alert-triangle" size={18} color="#B45309" />
                      <Text style={styles.pendingTitle}>{card.statusMessage}</Text>
                    </View>

                    {/* Live Server Fee Breakdown */}
                    <View style={styles.feeGrid}>
                      <View style={styles.feeCell}>
                        <Text style={styles.feeLbl}>Total Applicable</Text>
                        <Text style={styles.feeVal}>{formatRupees(fee.totalApplicableFees)}</Text>
                      </View>
                      <View style={styles.feeCell}>
                        <Text style={styles.feeLbl}>Fees Paid</Text>
                        <Text style={[styles.feeVal, { color: '#047857' }]}>{formatRupees(fee.totalPaid)}</Text>
                      </View>
                      <View style={styles.feeCell}>
                        <Text style={styles.feeLbl}>Pending Dues</Text>
                        <Text style={[styles.feeVal, { color: '#DC2626' }]}>{formatRupees(fee.pendingAmount)}</Text>
                      </View>
                    </View>

                    {Number((fee.discountAmount ?? fee.approvedDiscount) || 0) > 0 && (
                      <Text style={styles.discountNote}>
                        Approved Discount Applied: {formatRupees((fee.discountAmount ?? fee.approvedDiscount))}
                      </Text>
                    )}

                    {/* Recent Fee Payment History */}
                    {history.length > 0 && (
                      <View style={styles.histWrap}>
                        <Text style={styles.histHeading}>Fee Payment History ({history.length})</Text>
                        {history.slice(0, 5).map((pay: any) => (
                          <View key={pay.id} style={styles.histRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.histMain}>
                                {pay.feeTypeName || pay.month || 'Fee Payment'} • {pay.date || '—'}
                              </Text>
                              <Text style={styles.histSub}>
                                Receipt: {pay.receiptNumber || pay.receiptNo || pay.id} • {pay.paymentMethod || pay.mode || 'Cash'}
                              </Text>
                            </View>
                            <Text style={styles.histAmt}>{formatRupees(pay.amount)}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <Text style={styles.guidanceText}>
                      Please clear your outstanding fees and contact the school administration.
                    </Text>

                    <TouchableOpacity
                      style={styles.payFeeCtaBtn}
                      onPress={() => router.push('/student/fees' as any)}
                      activeOpacity={0.85}
                    >
                      <Feather name="credit-card" size={15} color="#FFFFFF" />
                      <Text style={styles.payFeeCtaText}>Pay Pending Fee Now</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.lockedBanner}>
                    <Feather name="lock" size={16} color="#475569" />
                    <Text style={styles.lockedText}>{card.statusMessage}</Text>
                  </View>
                )}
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
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 20 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  examName: { fontSize: 17, fontWeight: '900' },
  examMeta: { fontSize: 12.5, marginTop: 2 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  checkList: { gap: 6, backgroundColor: '#F8FAFC', borderRadius: 14, padding: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkText: { fontSize: 12.5, fontWeight: '700', flex: 1 },
  reqItemsWrap: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#CBD5E1',
    gap: 4,
  },
  reqItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reqItemLabel: { fontSize: 11.5, fontWeight: '700', color: '#475569', flex: 1 },
  reqItemVal: { fontSize: 11.5, fontWeight: '800' },
  readyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  readyBannerText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#065F46', lineHeight: 19 },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#059669',
    borderRadius: 14,
    paddingVertical: 14,
  },
  downloadBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  pendingBox: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  pendingHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  pendingTitle: { flex: 1, fontSize: 13.5, fontWeight: '800', color: '#92400E', lineHeight: 19 },
  feeGrid: { flexDirection: 'row', gap: 8 },
  feeCell: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, padding: 10, alignItems: 'center' },
  feeLbl: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  feeVal: { fontSize: 15, fontWeight: '900', color: '#0F172A', marginTop: 3 },
  discountNote: { fontSize: 12, fontWeight: '700', color: '#047857' },
  histWrap: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 10, gap: 8 },
  histHeading: { fontSize: 12, fontWeight: '800', color: '#334155' },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
    paddingTop: 7,
  },
  histMain: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  histSub: { fontSize: 11, color: '#64748B', marginTop: 1 },
  histAmt: { fontSize: 13, fontWeight: '900', color: '#047857' },
  guidanceText: { fontSize: 12.5, fontWeight: '700', color: '#78350F', lineHeight: 18 },
  payFeeCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#E11D48',
    borderRadius: 12,
    paddingVertical: 11,
  },
  payFeeCtaText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  refreshEmptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  refreshEmptyBtnText: { fontSize: 13, fontWeight: '800', color: '#059669' },
  lockedBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F1F5F9', borderRadius: 12, padding: 12 },
  lockedText: { flex: 1, fontSize: 12.5, color: '#475569', fontWeight: '600' },
});
