import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { formatRupees } from '@/utils/studentApi';
import AdminPaymentReviewModal, { AdminPaymentReviewPayload } from './AdminPaymentReviewModal';
import PaymentVerificationModal, { PaymentFeedbackPayload } from './PaymentVerificationModal';

export interface AdminPaymentConfig {
  razorpayEnabled: boolean;
  razorpayMode: 'test' | 'live';
  razorpayKeyId: string;
  hasRazorpayKeySecret: boolean;
  razorpayKeySecretMasked: string;
  razorpayReady: boolean;
  razorpayCredentialSource: 'admin' | 'env' | 'none';
  manualEnabled: boolean;
  manualUpiId: string;
  manualPayeeName: string;
  manualInstructions: string;
  hasManualQrImage: boolean;
  manualQrImageDataUrl: string | null;
  manualQrUpdatedAt: string | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface AdminManualPaymentItem {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  feeCategory: 'annual' | 'additional';
  feeTypeId: string | null;
  feeTypeName: string;
  amount: number;
  transactionId: string;
  payerNote?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  adminRemarks?: string;
  receiptNumber?: string;
}

interface Props {
  paymentConfig: AdminPaymentConfig | null;
  manualPayments: AdminManualPaymentItem[];
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onUpdated: () => Promise<void> | void;
  onConfigSaved?: (nextConfig: AdminPaymentConfig) => void;
}

type QueueFilter = 'pending' | 'approved' | 'rejected' | 'all';

function configSignature(cfg: AdminPaymentConfig): string {
  return JSON.stringify([
    Boolean(cfg.razorpayEnabled),
    cfg.razorpayMode,
    cfg.razorpayKeyId || '',
    Boolean(cfg.hasRazorpayKeySecret),
    Boolean(cfg.manualEnabled),
    cfg.manualUpiId || '',
    cfg.manualPayeeName || '',
    cfg.manualInstructions || '',
    cfg.manualQrUpdatedAt || '',
    Boolean(cfg.hasManualQrImage),
    cfg.updatedAt || '',
  ]);
}

export default function AdminPaymentManagerTab({
  paymentConfig,
  manualPayments,
  authenticatedFetch,
  onUpdated,
  onConfigSaved,
}: Props) {
  const colors = useColors();

  // Razorpay state
  const [razorpayEnabled, setRazorpayEnabled] = useState(Boolean(paymentConfig?.razorpayEnabled));
  const [razorpayMode, setRazorpayMode] = useState<'test' | 'live'>(
    paymentConfig?.razorpayMode === 'live' ? 'live' : 'test',
  );
  const [razorpayKeyId, setRazorpayKeyId] = useState(paymentConfig?.razorpayKeyId || '');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');

  // Manual QR state
  const [manualEnabled, setManualEnabled] = useState(Boolean(paymentConfig?.manualEnabled));
  const [manualUpiId, setManualUpiId] = useState(paymentConfig?.manualUpiId || '');
  const [manualPayeeName, setManualPayeeName] = useState(
    paymentConfig?.manualPayeeName || 'DR. APJ ABDUL KALAM JATIYA VIDYALAYA',
  );
  const [manualInstructions, setManualInstructions] = useState(paymentConfig?.manualInstructions || '');
  const [qrPreview, setQrPreview] = useState<string | null>(paymentConfig?.manualQrImageDataUrl || null);
  const [pendingQrUploadBase64, setPendingQrUploadBase64] = useState<string | null>(null);
  const [removeQrFlag, setRemoveQrFlag] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingGateway, setTogglingGateway] = useState<'razorpay' | 'manual' | null>(null);
  const lastSyncedSigRef = useRef<string | null>(paymentConfig ? configSignature(paymentConfig) : null);

  // Queue state
  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [remarksById, setRemarksById] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [pendingReview, setPendingReview] = useState<{
    item: AdminManualPaymentItem;
    decision: 'approved' | 'rejected';
    remarks: string;
  } | null>(null);
  const [approvalFeedback, setApprovalFeedback] = useState<PaymentFeedbackPayload | null>(null);

  useEffect(() => {
    if (!paymentConfig) return;
    const nextSig = configSignature(paymentConfig);
    if (lastSyncedSigRef.current === nextSig) return;
    lastSyncedSigRef.current = nextSig;
    setRazorpayEnabled(Boolean(paymentConfig.razorpayEnabled));
    setRazorpayMode(paymentConfig.razorpayMode === 'live' ? 'live' : 'test');
    setRazorpayKeyId(paymentConfig.razorpayKeyId || '');
    setRazorpayKeySecret('');
    setManualEnabled(Boolean(paymentConfig.manualEnabled));
    setManualUpiId(paymentConfig.manualUpiId || '');
    setManualPayeeName(paymentConfig.manualPayeeName || 'DR. APJ ABDUL KALAM JATIYA VIDYALAYA');
    setManualInstructions(paymentConfig.manualInstructions || '');
    setQrPreview(paymentConfig.manualQrImageDataUrl || null);
    setPendingQrUploadBase64(null);
    setRemoveQrFlag(false);
  }, [paymentConfig]);

  const normalizeStatus = (status?: string): 'pending' | 'approved' | 'rejected' => {
    const s = String(status ?? 'pending').trim().toLowerCase();
    if (s === 'approved') return 'approved';
    if (s === 'rejected') return 'rejected';
    return 'pending';
  };

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const item of manualPayments) {
      const st = normalizeStatus(item.status);
      if (st === 'pending') pending++;
      else if (st === 'approved') approved++;
      else if (st === 'rejected') rejected++;
    }
    return { pending, approved, rejected, all: manualPayments.length };
  }, [manualPayments]);

  const filteredPayments = useMemo(() => {
    if (filter === 'all') return manualPayments;
    return manualPayments.filter((m) => normalizeStatus(m.status) === filter);
  }, [manualPayments, filter]);

  const handlePickQrImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      let finalBase64 = asset.base64 ?? '';
      let finalMime =
        asset.mimeType && /^image\/(png|jpeg|jpg|webp)$/i.test(asset.mimeType)
          ? asset.mimeType.replace(/jpg$/i, 'jpeg').toLowerCase()
          : 'image/jpeg';

      // Resize & compress large phone screenshots (e.g. GPay/PhonePe screenshots)
      // so the payload stays compact (~60-150 KB) and uploads reliably over mobile networks.
      if (asset.uri) {
        try {
          const actions: ImageManipulator.Action[] =
            asset.width && asset.width > 900 ? [{ resize: { width: 900 } }] : [];
          const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
            compress: 0.78,
            format: ImageManipulator.SaveFormat.JPEG,
            base64: true,
          });
          if (manipulated.base64) {
            finalBase64 = manipulated.base64;
            finalMime = 'image/jpeg';
          }
        } catch {
          // Fall back to original ImagePicker base64 if manipulator is unavailable
        }
      }

      if (!finalBase64) {
        Alert.alert('Upload Failed', 'Could not read image data. Please pick a PNG or JPEG QR code image.');
        return;
      }

      // Guard against oversized payloads (> 4.5 MB base64 ≈ 3.3 MB binary)
      if (finalBase64.length > 4_500_000) {
        Alert.alert(
          'Image Too Large',
          'Please crop or choose a smaller QR code image (under 3 MB).',
        );
        return;
      }

      const dataUrl = `data:${finalMime};base64,${finalBase64}`;
      setPendingQrUploadBase64(dataUrl);
      setQrPreview(dataUrl);
      setRemoveQrFlag(false);
    } catch (err: any) {
      Alert.alert('Image Picker Error', err?.message || 'Could not select QR code image.');
    }
  };

  const handleRemoveQr = () => {
    setPendingQrUploadBase64(null);
    setQrPreview(null);
    setRemoveQrFlag(true);
  };

  const handleToggleGateway = async (gateway: 'razorpay' | 'manual', nextValue: boolean) => {
    if (togglingGateway || savingSettings) return;

    if (gateway === 'razorpay' && nextValue && !razorpayKeyId.trim() && paymentConfig?.razorpayCredentialSource !== 'env') {
      Alert.alert(
        'Razorpay Key Required',
        'Enter your Razorpay Key ID (e.g. rzp_test_... or rzp_live_...) before enabling Razorpay.',
      );
      return;
    }
    if (gateway === 'manual' && nextValue && !qrPreview && !manualUpiId.trim()) {
      Alert.alert(
        'QR Code or UPI Required',
        'Upload a school QR code image or enter a UPI ID before enabling Manual Payment.',
      );
      return;
    }

    const prevValue = gateway === 'razorpay' ? razorpayEnabled : manualEnabled;
    if (gateway === 'razorpay') setRazorpayEnabled(nextValue);
    else setManualEnabled(nextValue);

    setTogglingGateway(gateway);
    try {
      const payload: Record<string, unknown> =
        gateway === 'razorpay'
          ? { razorpayEnabled: nextValue }
          : { manualEnabled: nextValue };

      const res = await authenticatedFetch('/admin/student-portal/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          (typeof data?.error === 'string' && data.error) ||
            `Could not update payment gateway toggle (HTTP ${res.status}).`,
        );
      }
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => undefined);
      }
      if (data?.paymentConfig) {
        lastSyncedSigRef.current = configSignature(data.paymentConfig);
        setRazorpayEnabled(Boolean(data.paymentConfig.razorpayEnabled));
        setManualEnabled(Boolean(data.paymentConfig.manualEnabled));
        onConfigSaved?.(data.paymentConfig);
      }
    } catch (err: any) {
      // Revert switch on server/network failure
      if (gateway === 'razorpay') setRazorpayEnabled(prevValue);
      else setManualEnabled(prevValue);
      Alert.alert('Update Failed', err?.message || 'Could not update payment gateway status.');
    } finally {
      setTogglingGateway(null);
    }
  };

  const handleSaveSettings = async () => {
    if (razorpayEnabled && !razorpayKeyId.trim() && paymentConfig?.razorpayCredentialSource !== 'env') {
      Alert.alert('Razorpay Key Required', 'Enter your Razorpay Key ID (e.g. rzp_test_... or rzp_live_...) before enabling Razorpay.');
      return;
    }
    if (manualEnabled && !qrPreview && !manualUpiId.trim()) {
      Alert.alert('QR Code or UPI Required', 'Upload a school QR code image or enter a UPI ID before enabling Manual Payment.');
      return;
    }

    setSavingSettings(true);
    try {
      const payload: Record<string, unknown> = {
        razorpayEnabled,
        razorpayMode,
        razorpayKeyId: razorpayKeyId.trim(),
        manualEnabled,
        manualUpiId: manualUpiId.trim(),
        manualPayeeName: manualPayeeName.trim() || 'DR. APJ ABDUL KALAM JATIYA VIDYALAYA',
        manualInstructions: manualInstructions.trim(),
      };
      if (razorpayKeySecret.trim()) {
        payload.razorpayKeySecret = razorpayKeySecret.trim();
      }
      if (removeQrFlag) {
        payload.removeManualQrImage = true;
      } else if (pendingQrUploadBase64) {
        payload.manualQrImageBase64 = pendingQrUploadBase64;
      }

      const res = await authenticatedFetch('/admin/student-portal/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const rawText = await res.text().catch(() => '');
      let data: any = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }
      if (!res.ok) {
        const serverMsg =
          (typeof data?.error === 'string' && data.error) ||
          (typeof data?.message === 'string' && data.message) ||
          (res.status === 413
            ? 'QR code image is too large for the server. Please crop the QR code and try again.'
            : res.status === 401 || res.status === 403
              ? 'Your admin session expired. Please sign in again and retry.'
              : `Could not save payment gateway settings (HTTP ${res.status}).`);
        throw new Error(serverMsg);
      }
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setRazorpayKeySecret('');
      setPendingQrUploadBase64(null);
      setRemoveQrFlag(false);
      if (data?.paymentConfig) {
        lastSyncedSigRef.current = configSignature(data.paymentConfig);
        setQrPreview(data.paymentConfig.manualQrImageDataUrl || null);
        onConfigSaved?.(data.paymentConfig);
      } else {
        await onUpdated();
      }
      Alert.alert('Saved', 'Payment gateway & QR code settings updated successfully.');
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not save payment settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleReview = (item: AdminManualPaymentItem, decision: 'approved' | 'rejected') => {
    const remarks = (remarksById[item.id] || '').trim();
    setPendingReview({ item, decision, remarks });
  };

  const executePendingReview = async () => {
    if (!pendingReview) return;
    const { item, decision, remarks } = pendingReview;
    setReviewingId(item.id);
    try {
      const res = await authenticatedFetch(
        `/admin/student-portal/manual-payments/${encodeURIComponent(item.id)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision, remarks }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Could not complete payment review.');
      }
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPendingReview(null);
      try {
        await onUpdated();
      } catch {
        // Payment review already succeeded on the server; ignore non-fatal UI refresh errors
      }
      if (decision === 'approved') {
        const receiptNo = data?.submission?.receiptNumber || 'Generated';
        setApprovalFeedback({
          title: 'Payment Approved!',
          prefixText: 'Credited ',
          amountLabel: formatRupees(item.amount),
          suffixText: ` to ${item.studentName}. Receipt: ${receiptNo}.`,
          buttonLabel: 'Done',
        });
      } else {
        Alert.alert('Payment Rejected', `Submission from ${item.studentName} marked as rejected.`);
      }
    } catch (err: any) {
      setPendingReview(null);
      Alert.alert('Review Failed', err?.message || 'Could not process decision.');
    } finally {
      setReviewingId(null);
    }
  };

  const reviewPayload: AdminPaymentReviewPayload | null = pendingReview
    ? {
        studentName: pendingReview.item.studentName,
        feeTypeName: pendingReview.item.feeTypeName,
        amount: pendingReview.item.amount,
        transactionId: pendingReview.item.transactionId,
        decision: pendingReview.decision,
        remarks: pendingReview.remarks,
      }
    : null;

  return (
    <View style={styles.container}>
      {/* ─── SECTION 1: MANUAL PAYMENT VERIFICATION QUEUE (TOP PRIORITY) ─── */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: counts.pending > 0 ? '#F59E0B' : colors.border,
            borderWidth: counts.pending > 0 ? 1.5 : 1,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: '#FEF3C7' }]}>
            <Feather name="check-square" size={18} color="#B45309" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Manual Payment Verification ({counts.pending} Pending)
            </Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
              Verify student Transaction / UTR numbers against your bank statement, then Approve or Reject
            </Text>
          </View>
          <TouchableOpacity
            style={styles.refreshMiniBtn}
            onPress={() => void onUpdated()}
            accessibilityRole="button"
            accessibilityLabel="Refresh manual payment submissions"
          >
            <Feather name="refresh-cw" size={15} color="#B45309" />
          </TouchableOpacity>
        </View>

        <View style={styles.filterRow}>
          {(
            [
              { key: 'pending', label: `Pending (${counts.pending})` },
              { key: 'approved', label: `Approved (${counts.approved})` },
              { key: 'rejected', label: `Rejected (${counts.rejected})` },
              { key: 'all', label: `All (${counts.all})` },
            ] as Array<{ key: QueueFilter; label: string }>
          ).map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {filteredPayments.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: colors.muted }]}>
            <Feather name="inbox" size={24} color={colors.mutedForeground} />
            <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
              No {filter === 'all' ? '' : filter} manual fee payments found.
            </Text>
          </View>
        ) : (
          filteredPayments.map((item) => {
            const itemStatus = normalizeStatus(item.status);
            const badgeStyle =
              itemStatus === 'approved'
                ? { bg: '#DCFCE7', fg: '#166534', text: 'APPROVED' }
                : itemStatus === 'rejected'
                  ? { bg: '#FEE2E2', fg: '#991B1B', text: 'REJECTED' }
                  : { bg: '#FEF3C7', fg: '#92400E', text: 'PENDING' };
            const busy = reviewingId === item.id;

            return (
              <View
                key={item.id}
                style={[styles.submissionCard, { borderColor: colors.border, backgroundColor: colors.background }]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.subName, { color: colors.text }]}>
                      {item.studentName} • Class {item.className} (Roll {item.rollNumber || '-'})
                    </Text>
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      {item.feeTypeName} • {new Date(item.submittedAt).toLocaleString()}
                    </Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: badgeStyle.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: badgeStyle.fg }]}>{badgeStyle.text}</Text>
                  </View>
                </View>

                <View style={styles.txnHighlight}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.txnLabel}>UTR / Transaction No.</Text>
                    <Text style={styles.txnValue} selectable>{item.transactionId}</Text>
                  </View>
                  <Text style={styles.amountValue}>{formatRupees(item.amount)}</Text>
                </View>

                {item.payerNote ? (
                  <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                    Student Note: {item.payerNote}
                  </Text>
                ) : null}

                {itemStatus === 'pending' ? (
                  <>
                    <TextInput
                      style={[
                        styles.input,
                        { color: colors.text, borderColor: colors.border, backgroundColor: colors.card, marginTop: 8 },
                      ]}
                      value={remarksById[item.id] ?? ''}
                      onChangeText={(txt) => setRemarksById((prev) => ({ ...prev, [item.id]: txt }))}
                      placeholder="Optional remarks / rejection reason..."
                      placeholderTextColor={colors.mutedForeground}
                    />
                    <View style={styles.reviewBtnRow}>
                      <TouchableOpacity
                        style={[styles.approveBtn, busy && { opacity: 0.6 }]}
                        onPress={() => handleReview(item, 'approved')}
                        disabled={busy}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Feather name="check-circle" size={15} color="#FFFFFF" />
                            <Text style={styles.reviewBtnText}>Verify & Approve</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.rejectBtn, busy && { opacity: 0.6 }]}
                        onPress={() => handleReview(item, 'rejected')}
                        disabled={busy}
                      >
                        <Feather name="x-circle" size={15} color="#DC2626" />
                        <Text style={styles.rejectBtnText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <View style={styles.reviewedMeta}>
                    {item.receiptNumber ? (
                      <Text style={styles.receiptTag}>Receipt No: {item.receiptNumber}</Text>
                    ) : null}
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      {itemStatus === 'approved' ? 'Approved' : 'Rejected'} by {item.reviewedBy || 'Admin'}
                      {item.adminRemarks ? ` — ${item.adminRemarks}` : ''}
                    </Text>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      {/* ─── SECTION 2: RAZORPAY GATEWAY CONFIGURATION ─── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: '#DBEAFE' }]}>
            <Feather name="zap" size={18} color="#1D4ED8" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Razorpay Payment Gateway</Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
              Instant online UPI, Cards & NetBanking with automatic fee receipt generation
            </Text>
          </View>
          <Switch
            value={razorpayEnabled}
            onValueChange={(val) => void handleToggleGateway('razorpay', val)}
            disabled={togglingGateway !== null || savingSettings}
            trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={styles.modeRow}>
          {(['test', 'live'] as const).map((mode) => {
            const active = razorpayMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                style={[
                  styles.modeBtn,
                  active && {
                    backgroundColor: mode === 'live' ? '#16A34A' : '#2563EB',
                    borderColor: mode === 'live' ? '#16A34A' : '#2563EB',
                  },
                ]}
                onPress={() => setRazorpayMode(mode)}
              >
                <Text style={[styles.modeText, active && { color: '#FFFFFF' }]}>
                  {mode === 'test' ? 'Test Mode' : 'Live Mode'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: colors.mutedForeground }]}>Razorpay Key ID</Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
          value={razorpayKeyId}
          onChangeText={setRazorpayKeyId}
          placeholder="rzp_test_xxxxxxxx or rzp_live_xxxxxxxx"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 10 }]}>
          Razorpay Key Secret {paymentConfig?.hasRazorpayKeySecret ? `(${paymentConfig.razorpayKeySecretMasked})` : ''}
        </Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
          value={razorpayKeySecret}
          onChangeText={setRazorpayKeySecret}
          placeholder={
            paymentConfig?.hasRazorpayKeySecret
              ? 'Leave blank to keep stored encrypted secret'
              : 'Enter Razorpay Key Secret'
          }
          placeholderTextColor={colors.mutedForeground}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Text style={[styles.helperNote, { color: colors.mutedForeground }]}>
          Key Secret is encrypted on the server and never sent to student devices.
        </Text>
      </View>

      {/* ─── SECTION 3: MANUAL QR / UPI PAYMENT CONFIGURATION ─── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: '#DCFCE7' }]}>
            <Feather name="grid" size={18} color="#15803D" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Manual QR / UPI Payment</Text>
            <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
              Students scan school QR code, pay via UPI & submit Transaction / UTR No. for verification
            </Text>
          </View>
          <Switch
            value={manualEnabled}
            onValueChange={(val) => void handleToggleGateway('manual', val)}
            disabled={togglingGateway !== null || savingSettings}
            trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.qrBox, { borderColor: colors.border, backgroundColor: colors.muted }]}>
          {qrPreview ? (
            <Image source={{ uri: qrPreview }} style={styles.qrImage} resizeMode="contain" />
          ) : (
            <View style={styles.qrPlaceholder}>
              <Feather name="image" size={32} color={colors.mutedForeground} />
              <Text style={[styles.cardSub, { color: colors.mutedForeground, textAlign: 'center' }]}>
                No custom QR image uploaded yet
              </Text>
            </View>
          )}
          <View style={styles.qrActions}>
            <TouchableOpacity style={styles.uploadBtn} onPress={() => void handlePickQrImage()}>
              <Feather name="upload" size={15} color="#FFFFFF" />
              <Text style={styles.uploadBtnText}>{qrPreview ? 'Update QR Code' : 'Upload QR Code'}</Text>
            </TouchableOpacity>
            {qrPreview && (
              <TouchableOpacity style={styles.removeBtn} onPress={handleRemoveQr}>
                <Feather name="trash-2" size={15} color="#DC2626" />
                <Text style={styles.removeBtnText}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 10 }]}>School UPI ID (Optional fallback)</Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
          value={manualUpiId}
          onChangeText={setManualUpiId}
          placeholder="e.g. schoolfees@sbi"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 10 }]}>Payee / Account Name</Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
          value={manualPayeeName}
          onChangeText={setManualPayeeName}
          placeholder="DR. APJ ABDUL KALAM JATIYA VIDYALAYA"
          placeholderTextColor={colors.mutedForeground}
        />

        <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 10 }]}>Payment Instructions for Students</Text>
        <TextInput
          style={[styles.input, styles.textArea, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
          value={manualInstructions}
          onChangeText={setManualInstructions}
          multiline
          placeholder="Instructions shown under the QR code..."
          placeholderTextColor={colors.mutedForeground}
        />

        <TouchableOpacity
          style={[styles.saveBtn, savingSettings && { opacity: 0.7 }]}
          onPress={() => void handleSaveSettings()}
          disabled={savingSettings}
        >
          {savingSettings ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Feather name="save" size={16} color="#FFFFFF" />
              <Text style={styles.saveBtnText}>Save Payment Gateway & QR Settings</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <AdminPaymentReviewModal
        visible={Boolean(pendingReview)}
        payload={reviewPayload}
        submitting={Boolean(pendingReview && reviewingId === pendingReview.item.id)}
        onCancel={() => {
          if (!reviewingId) setPendingReview(null);
        }}
        onConfirm={() => void executePendingReview()}
      />

      <PaymentVerificationModal
        visible={Boolean(approvalFeedback)}
        payload={approvalFeedback}
        onDismiss={() => setApprovalFeedback(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  refreshMiniBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  cardSub: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  modeRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  modeText: { fontSize: 12.5, fontWeight: '700', color: '#475569' },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  textArea: { minHeight: 72, textAlignVertical: 'top' },
  helperNote: { fontSize: 11.5, fontStyle: 'italic' },
  qrBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 12,
  },
  qrImage: { width: 200, height: 200, borderRadius: 12, backgroundColor: '#FFFFFF' },
  qrPlaceholder: { height: 120, alignItems: 'center', justifyContent: 'center', gap: 6 },
  qrActions: { flexDirection: 'row', gap: 10 },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  uploadBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  removeBtnText: { color: '#DC2626', fontSize: 13, fontWeight: '700' },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4338CA',
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 6,
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  filterChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: '#E2E8F0' },
  filterChipActive: { backgroundColor: '#4338CA' },
  filterChipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  filterChipTextActive: { color: '#FFFFFF' },
  emptyBox: { borderRadius: 12, padding: 20, alignItems: 'center', gap: 6 },
  submissionCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 6 },
  subName: { fontSize: 14, fontWeight: '800' },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusBadgeText: { fontSize: 10.5, fontWeight: '800' },
  txnHighlight: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
    gap: 10,
  },
  txnLabel: { fontSize: 11, fontWeight: '700', color: '#475569' },
  txnValue: { fontSize: 14.5, fontWeight: '900', color: '#0F172A', marginTop: 2 },
  amountValue: { fontSize: 17, fontWeight: '900', color: '#047857' },
  reviewBtnRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  approveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingVertical: 11,
    borderRadius: 10,
  },
  reviewBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  rejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
  },
  rejectBtnText: { color: '#DC2626', fontSize: 13, fontWeight: '800' },
  reviewedMeta: { marginTop: 4, gap: 2 },
  receiptTag: { fontSize: 12, fontWeight: '800', color: '#15803D' },
});
