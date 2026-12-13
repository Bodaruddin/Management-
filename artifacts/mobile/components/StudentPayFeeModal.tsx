import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TurboModuleRegistry,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Rect } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';
import { getApiBase } from '@/constants/api';
import { formatRupees } from '@/utils/studentApi';
import type { PaymentFeedbackPayload } from './PaymentVerificationModal';

function parseQueryParamsSafe(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const qIdx = url.indexOf('?');
  if (qIdx < 0) return out;
  const hashIdx = url.indexOf('#', qIdx);
  const query = hashIdx >= 0 ? url.slice(qIdx + 1, hashIdx) : url.slice(qIdx + 1);
  for (const part of query.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    const rawVal = eqIdx >= 0 ? part.slice(eqIdx + 1) : '';
    try {
      const k = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      const v = decodeURIComponent(rawVal.replace(/\+/g, ' '));
      if (k) out[k] = v;
    } catch {
      // ignore malformed parameter
    }
  }
  return out;
}

async function copyTextToClipboard(value: string): Promise<boolean> {
  const clean = value.trim();
  if (!clean) return false;

  if (Platform.OS === 'web') {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
        return true;
      }
      if (typeof document !== 'undefined') {
        const el = document.createElement('textarea');
        el.value = clean;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(el);
        return Boolean(ok);
      }
    } catch {
      return false;
    }
    return false;
  }

  // Native (Android / iOS): try built-in React Native Clipboard TurboModule / NativeModule
  try {
    const turboClip: any =
      typeof TurboModuleRegistry?.get === 'function'
        ? TurboModuleRegistry.get('Clipboard')
        : null;
    if (typeof turboClip?.setString === 'function') {
      turboClip.setString(clean);
      return true;
    }
  } catch {
    // try next fallback
  }

  try {
    const nm: any = NativeModules;
    if (typeof nm?.Clipboard?.setString === 'function') {
      nm.Clipboard.setString(clean);
      return true;
    }
    if (typeof nm?.RNCClipboard?.setString === 'function') {
      nm.RNCClipboard.setString(clean);
      return true;
    }
    if (typeof nm?.ExpoClipboard?.setStringAsync === 'function') {
      await nm.ExpoClipboard.setStringAsync(clean);
      return true;
    }
  } catch {
    // fall through
  }

  return false;
}

export interface PayableFeeItem {
  key: string;
  feeCategory: 'annual' | 'additional';
  feeTypeId: string | null;
  name: string;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
}

export interface StudentPaymentConfig {
  razorpayEnabled: boolean;
  razorpayMode: 'test' | 'live';
  manualEnabled: boolean;
  manualUpiId: string;
  manualPayeeName: string;
  manualInstructions: string;
  manualQrImageDataUrl: string | null;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  payableItems: PayableFeeItem[];
  paymentConfig: StudentPaymentConfig | null;
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onPaymentUpdated: () => Promise<void> | void;
  onPaymentFeedback?: (payload: PaymentFeedbackPayload) => void;
}

type PaymentMethod = 'razorpay' | 'manual';

function buildUpiUri(upiId: string, payeeName: string, amount: number, note: string): string {
  const parts: string[] = [
    `pa=${encodeURIComponent(upiId.trim())}`,
    `pn=${encodeURIComponent(payeeName.trim() || 'DR. APJ ABDUL KALAM JATIYA VIDYALAYA')}`,
    'cu=INR',
  ];
  if (amount > 0) parts.push(`am=${encodeURIComponent(String(amount))}`);
  if (note) parts.push(`tn=${encodeURIComponent(note.slice(0, 60))}`);
  return `upi://pay?${parts.join('&')}`;
}

function GeneratedUpiQr({ uri, size = 196 }: { uri: string; size?: number }) {
  const [svgPath, setSvgPath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!uri) {
      setSvgPath(null);
      return;
    }
    (async () => {
      try {
        const mod: any = await import('qrcode');
        const createFn = mod?.create ?? mod?.default?.create;
        if (typeof createFn !== 'function') return;
        const qr = createFn(uri, { errorCorrectionLevel: 'M' });
        const matrix = qr?.modules;
        if (!matrix || cancelled) return;
        const count = matrix.size;
        const cell = size / (count + 4);
        const paths: string[] = [];
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (matrix.get(r, c)) {
              const x = (c + 2) * cell;
              const y = (r + 2) * cell;
              paths.push(`M${x.toFixed(2)},${y.toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`);
            }
          }
        }
        if (!cancelled) setSvgPath(paths.join(''));
      } catch {
        if (!cancelled) setSvgPath(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uri, size]);

  if (!svgPath) return null;

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Rect x={0} y={0} width={size} height={size} fill="#FFFFFF" rx={12} />
      <Path d={svgPath} fill="#0F172A" />
    </Svg>
  );
}

export default function StudentPayFeeModal({
  visible,
  onClose,
  payableItems: rawPayableItems,
  paymentConfig,
  authenticatedFetch,
  onPaymentUpdated,
  onPaymentFeedback,
}: Props) {
  const colors = useColors();
  const payableItems = useMemo(
    () => (Array.isArray(rawPayableItems) ? rawPayableItems : []),
    [rawPayableItems],
  );
  const razorpayAvailable = Boolean(paymentConfig?.razorpayEnabled);
  const manualAvailable = Boolean(paymentConfig?.manualEnabled);

  const [selectedKey, setSelectedKey] = useState<string>('annual');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('razorpay');
  const [transactionId, setTransactionId] = useState('');
  const [payerNote, setPayerNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const defaultItem =
      payableItems.find((i) => i.pendingAmount > 0) || payableItems[0] || null;
    if (defaultItem) {
      setSelectedKey(defaultItem.key);
      const suggested = defaultItem.pendingAmount > 0 ? defaultItem.pendingAmount : defaultItem.totalAmount;
      setAmountText(suggested > 0 ? String(Math.round(suggested)) : '');
    } else {
      setSelectedKey('annual');
      setAmountText('');
    }
    if (razorpayAvailable) setMethod('razorpay');
    else if (manualAvailable) setMethod('manual');
    setTransactionId('');
    setPayerNote('');
    setCopiedUpi(false);
  }, [visible, payableItems, razorpayAvailable, manualAvailable]);

  const handleCopyUpiId = async () => {
    const upi = paymentConfig?.manualUpiId?.trim() ?? '';
    if (!upi) return;
    const copied = await copyTextToClipboard(upi);
    if (copied) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      setCopiedUpi(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedUpi(false), 2500);
      return;
    }
    try {
      await Share.share({ message: upi, title: 'School UPI ID' });
    } catch {
      Alert.alert('UPI ID', upi);
    }
  };

  const selectedItem = useMemo(
    () => payableItems.find((i) => i.key === selectedKey) || payableItems[0] || null,
    [payableItems, selectedKey],
  );

  const numericAmount = useMemo(() => Math.round(Number(amountText) || 0), [amountText]);

  const upiFallbackUri = useMemo(() => {
    if (!paymentConfig?.manualUpiId?.trim()) return '';
    return buildUpiUri(
      paymentConfig.manualUpiId,
      paymentConfig.manualPayeeName,
      numericAmount,
      selectedItem ? `School Fee: ${selectedItem.name}` : 'School Fee',
    );
  }, [paymentConfig, numericAmount, selectedItem]);

  const handleSelectItem = (item: PayableFeeItem) => {
    setSelectedKey(item.key);
    const suggested = item.pendingAmount > 0 ? item.pendingAmount : item.totalAmount;
    setAmountText(suggested > 0 ? String(Math.round(suggested)) : '');
  };

  const validateAmount = (): boolean => {
    if (!selectedItem) {
      Alert.alert('Fee Item Required', 'Please choose a fee item to pay.');
      return false;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      Alert.alert('Invalid Amount', 'Please enter a valid payment amount (minimum ₹1).');
      return false;
    }
    if (
      selectedItem.feeCategory === 'annual' &&
      selectedItem.totalAmount > 0 &&
      numericAmount > selectedItem.pendingAmount
    ) {
      Alert.alert(
        'Amount Exceeds Balance',
        `Your remaining balance for ${selectedItem.name} is ${formatRupees(selectedItem.pendingAmount)}.`,
      );
      return false;
    }
    return true;
  };

  const handlePayWithRazorpay = async () => {
    if (!validateAmount() || !selectedItem) return;
    setSubmitting(true);
    try {
      const appReturnUrl =
        Platform.OS === 'web'
          ? undefined
          : Linking.createURL('student/fees');

      const res = await authenticatedFetch('/student/payments/razorpay/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feeCategory: selectedItem.feeCategory,
          feeTypeId: selectedItem.feeTypeId,
          amount: numericAmount,
          ...(appReturnUrl ? { returnUrl: appReturnUrl } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.checkoutPath) {
        throw new Error(data?.error || 'Could not start Razorpay checkout.');
      }

      const apiBase = getApiBase();
      const checkoutUrl =
        Platform.OS === 'web'
          ? `${typeof window !== 'undefined' ? window.location.origin : ''}${data.checkoutPath}`
          : `${apiBase}${data.checkoutPath}`;

      let paymentResultStatus: string | null = null;
      let receiptNumber: string | null = null;

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
        }
        Alert.alert(
          'Razorpay Checkout Opened',
          'Complete your fee payment in the Razorpay window. Your receipt and fee status will update automatically once verified.',
        );
      } else {
        const authResult = await WebBrowser.openAuthSessionAsync(
          checkoutUrl,
          appReturnUrl || 'schoolmanagement://student/fees',
        );
        if (authResult.type === 'success' && typeof authResult.url === 'string') {
          const parsed = parseQueryParamsSafe(authResult.url);
          paymentResultStatus = parsed.payment || null;
          receiptNumber = parsed.receipt || null;
        }
      }

      await onPaymentUpdated();
      onClose();

      if (paymentResultStatus === 'success') {
        if (Platform.OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        if (onPaymentFeedback) {
          onPaymentFeedback({
            title: 'Payment Successful',
            prefixText: 'Your fee payment of ',
            amountLabel: formatRupees(numericAmount),
            suffixText: receiptNumber
              ? ` has been verified.\nReceipt No: ${receiptNumber}`
              : ' has been verified and recorded.',
            buttonLabel: 'OK',
          });
        } else {
          Alert.alert(
            'Payment Successful',
            receiptNumber
              ? `Your fee payment of ${formatRupees(numericAmount)} has been verified.\nReceipt No: ${receiptNumber}`
              : `Your fee payment of ${formatRupees(numericAmount)} has been verified and recorded.`,
          );
        }
      }
    } catch (err: any) {
      Alert.alert('Payment Error', err?.message || 'Could not launch Razorpay checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitManual = async () => {
    if (!validateAmount() || !selectedItem) return;
    const cleanTxn = transactionId.trim().replace(/\s+/g, '');
    if (cleanTxn.length < 4) {
      Alert.alert(
        'Transaction Number Required',
        'Please complete the QR/UPI payment first and enter the valid Transaction / UTR Number.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await authenticatedFetch('/student/payments/manual/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feeCategory: selectedItem.feeCategory,
          feeTypeId: selectedItem.feeTypeId,
          amount: numericAmount,
          transactionId: cleanTxn,
          payerNote: payerNote.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Could not submit manual payment.');
      }
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await onPaymentUpdated();
      onClose();
      if (onPaymentFeedback) {
        onPaymentFeedback({
          title: 'Submitted for Verification',
          prefixText: 'Your payment of ',
          amountLabel: formatRupees(numericAmount),
          suffixText: `\n(UTR: ${cleanTxn}) has been sent to school administration for verification.`,
          buttonLabel: 'OK',
        });
      } else {
        Alert.alert(
          'Submitted for Verification',
          `Your payment of ${formatRupees(numericAmount)} (UTR: ${cleanTxn}) has been sent to school administration for verification.`,
        );
      }
    } catch (err: any) {
      Alert.alert('Submission Failed', err?.message || 'Could not submit payment details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>Pay School Fee</Text>
              <Text style={[styles.sub, { color: colors.mutedForeground }]}>
                Choose fee item and complete payment securely
              </Text>
            </View>
            <TouchableOpacity style={[styles.closeBtn, { backgroundColor: colors.muted }]} onPress={onClose}>
              <Feather name="x" size={18} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled">
            {!razorpayAvailable && !manualAvailable ? (
              <View style={styles.unavailableBox}>
                <Feather name="alert-circle" size={28} color="#B45309" />
                <Text style={styles.unavailableText}>
                  Online and Manual QR fee payments are currently disabled by school administration.
                </Text>
              </View>
            ) : (
              <>
                <Text style={[styles.label, { color: colors.mutedForeground }]}>Select Fee Item</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {payableItems.map((item) => {
                    const active = selectedItem?.key === item.key;
                    return (
                      <TouchableOpacity
                        key={item.key}
                        style={[
                          styles.feeChip,
                          {
                            borderColor: active ? '#E11D48' : colors.border,
                            backgroundColor: active ? '#FFF1F2' : colors.muted,
                          },
                        ]}
                        onPress={() => handleSelectItem(item)}
                      >
                        <Text style={[styles.feeChipTitle, { color: active ? '#9F1239' : colors.text }]}>
                          {item.name}
                        </Text>
                        <Text style={[styles.feeChipSub, { color: active ? '#BE123C' : colors.mutedForeground }]}>
                          {item.pendingAmount > 0
                            ? `Due: ${formatRupees(item.pendingAmount)}`
                            : item.totalAmount > 0
                              ? `Total: ${formatRupees(item.totalAmount)}`
                              : 'Custom Amount'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>Amount (₹)</Text>
                <TextInput
                  style={[
                    styles.input,
                    styles.amountInput,
                    { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted },
                  ]}
                  value={amountText}
                  onChangeText={(txt) => setAmountText(txt.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  placeholder="Enter amount in ₹"
                  placeholderTextColor={colors.mutedForeground}
                />

                <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 14 }]}>
                  Select Payment Method
                </Text>
                <View style={styles.methodRow}>
                  {razorpayAvailable && (
                    <TouchableOpacity
                      style={[
                        styles.methodCard,
                        {
                          borderColor: method === 'razorpay' ? '#2563EB' : colors.border,
                          backgroundColor: method === 'razorpay' ? '#EFF6FF' : colors.background,
                        },
                      ]}
                      onPress={() => setMethod('razorpay')}
                    >
                      <Feather name="zap" size={18} color={method === 'razorpay' ? '#1D4ED8' : colors.mutedForeground} />
                      <Text style={[styles.methodTitle, { color: method === 'razorpay' ? '#1E3A8A' : colors.text }]}>
                        Razorpay Online
                      </Text>
                      <Text style={styles.methodSub}>UPI / Card / NetBanking</Text>
                    </TouchableOpacity>
                  )}
                  {manualAvailable && (
                    <TouchableOpacity
                      style={[
                        styles.methodCard,
                        {
                          borderColor: method === 'manual' ? '#16A34A' : colors.border,
                          backgroundColor: method === 'manual' ? '#F0FDF4' : colors.background,
                        },
                      ]}
                      onPress={() => setMethod('manual')}
                    >
                      <Feather name="grid" size={18} color={method === 'manual' ? '#15803D' : colors.mutedForeground} />
                      <Text style={[styles.methodTitle, { color: method === 'manual' ? '#14532D' : colors.text }]}>
                        Manual QR / UPI
                      </Text>
                      <Text style={styles.methodSub}>Scan QR & enter UTR</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {method === 'razorpay' && razorpayAvailable ? (
                  <View style={styles.methodPanel}>
                    <View style={styles.infoNote}>
                      <Feather name="shield" size={16} color="#1D4ED8" />
                      <Text style={styles.infoNoteText}>
                        You will be redirected to secure Razorpay Checkout. Upon successful payment, your official fee receipt is generated automatically.
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.primaryPayBtn, { backgroundColor: '#1D4ED8' }, submitting && { opacity: 0.7 }]}
                      onPress={() => void handlePayWithRazorpay()}
                      disabled={submitting}
                    >
                      {submitting ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <>
                          <Feather name="lock" size={16} color="#FFFFFF" />
                          <Text style={styles.primaryPayBtnText}>
                            Pay {numericAmount > 0 ? formatRupees(numericAmount) : ''} via Razorpay
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : null}

                {method === 'manual' && manualAvailable && paymentConfig ? (
                  <View style={styles.methodPanel}>
                    <View style={[styles.qrCard, { borderColor: colors.border, backgroundColor: '#FFFFFF' }]}>
                      <Text style={styles.payeeTitle}>{paymentConfig.manualPayeeName}</Text>
                      {paymentConfig.manualQrImageDataUrl ? (
                        <Image
                          source={{ uri: paymentConfig.manualQrImageDataUrl }}
                          style={styles.qrImage}
                          resizeMode="contain"
                        />
                      ) : upiFallbackUri ? (
                        <GeneratedUpiQr uri={upiFallbackUri} size={196} />
                      ) : null}
                      {paymentConfig.manualUpiId?.trim() ? (
                        <View style={styles.upiBox}>
                          <View style={styles.upiInfoCol}>
                            <Text style={styles.upiLabel}>UPI ID</Text>
                            <Text style={styles.upiText} selectable>
                              {paymentConfig.manualUpiId.trim()}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={[styles.copyUpiBtn, copiedUpi && styles.copyUpiBtnDone]}
                            onPress={() => void handleCopyUpiId()}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Copy UPI ID"
                          >
                            <Feather
                              name={copiedUpi ? 'check' : 'copy'}
                              size={14}
                              color={copiedUpi ? '#FFFFFF' : '#15803D'}
                            />
                            <Text style={[styles.copyUpiBtnText, copiedUpi && styles.copyUpiBtnTextDone]}>
                              {copiedUpi ? 'Copied' : 'Copy'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                      {paymentConfig.manualInstructions ? (
                        <Text style={styles.qrInstructions}>{paymentConfig.manualInstructions}</Text>
                      ) : null}
                    </View>

                    <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 12 }]}>
                      Transaction / UTR Number *
                    </Text>
                    <TextInput
                      style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                      value={transactionId}
                      onChangeText={setTransactionId}
                      placeholder="Enter 12-digit UTR or UPI Transaction ID"
                      placeholderTextColor={colors.mutedForeground}
                      autoCapitalize="characters"
                      autoCorrect={false}
                    />

                    <Text style={[styles.label, { color: colors.mutedForeground, marginTop: 10 }]}>
                      Optional Note (Payer Name / App Used)
                    </Text>
                    <TextInput
                      style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
                      value={payerNote}
                      onChangeText={setPayerNote}
                      placeholder="e.g. Paid via PhonePe by Father"
                      placeholderTextColor={colors.mutedForeground}
                    />

                    <TouchableOpacity
                      style={[styles.primaryPayBtn, { backgroundColor: '#15803D' }, submitting && { opacity: 0.7 }]}
                      onPress={() => void handleSubmitManual()}
                      disabled={submitting}
                    >
                      {submitting ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <>
                          <Feather name="send" size={16} color="#FFFFFF" />
                          <Text style={styles.primaryPayBtnText}>Submit Payment for Admin Verification</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingTop: 18,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 12,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '900' },
  sub: { fontSize: 12.5, marginTop: 2 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  scrollBody: { paddingHorizontal: 18, paddingBottom: 28 },
  unavailableBox: {
    alignItems: 'center',
    gap: 10,
    padding: 24,
    backgroundColor: '#FEF3C7',
    borderRadius: 16,
  },
  unavailableText: { fontSize: 13.5, fontWeight: '700', color: '#92400E', textAlign: 'center', lineHeight: 20 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  chipRow: { gap: 8, paddingVertical: 2 },
  feeChip: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9, minWidth: 128 },
  feeChipTitle: { fontSize: 13.5, fontWeight: '800' },
  feeChipSub: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14.5 },
  amountInput: { fontSize: 18, fontWeight: '800' },
  methodRow: { flexDirection: 'row', gap: 10 },
  methodCard: { flex: 1, borderWidth: 1.5, borderRadius: 14, padding: 12, gap: 4 },
  methodTitle: { fontSize: 13.5, fontWeight: '800', marginTop: 4 },
  methodSub: { fontSize: 11.5, color: '#64748B' },
  methodPanel: { marginTop: 14, gap: 6 },
  infoNote: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    alignItems: 'flex-start',
  },
  infoNoteText: { flex: 1, fontSize: 12.5, color: '#1E3A8A', lineHeight: 18 },
  qrCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    gap: 10,
  },
  payeeTitle: { fontSize: 13.5, fontWeight: '900', color: '#0F172A', textAlign: 'center' },
  qrImage: { width: 210, height: 210, borderRadius: 12 },
  upiBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  upiInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  upiLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#15803D',
    letterSpacing: 0.6,
  },
  upiText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14532D',
    lineHeight: 19,
    includeFontPadding: false,
  },
  copyUpiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderColor: '#86EFAC',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    flexShrink: 0,
  },
  copyUpiBtnDone: {
    backgroundColor: '#15803D',
    borderColor: '#15803D',
  },
  copyUpiBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#15803D',
  },
  copyUpiBtnTextDone: {
    color: '#FFFFFF',
  },
  qrInstructions: { fontSize: 12, color: '#475569', textAlign: 'center', lineHeight: 17 },
  primaryPayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 10,
  },
  primaryPayBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
});
