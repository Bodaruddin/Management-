import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import AdminPaymentManagerTab, {
  type AdminManualPaymentItem,
  type AdminPaymentConfig,
} from '@/components/AdminPaymentManagerTab';

type AdminPaymentSnapshot = {
  adminId: string;
  paymentConfig: AdminPaymentConfig | null;
  manualPayments: AdminManualPaymentItem[];
};

let cachedAdminPaymentSnapshot: AdminPaymentSnapshot | null = null;

export default function AdminPaymentGatewayScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, authenticatedFetch } = useAuth();
  const { refreshAllData } = useApp();
  const adminId = user?.role === 'admin' ? String(user.id ?? '') : '';
  const warmSnapshot =
    adminId && cachedAdminPaymentSnapshot?.adminId === adminId ? cachedAdminPaymentSnapshot : null;

  const [loading, setLoading] = useState(!warmSnapshot);
  const [refreshing, setRefreshing] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<AdminPaymentConfig | null>(
    warmSnapshot?.paymentConfig ?? null,
  );
  const [manualPayments, setManualPayments] = useState<AdminManualPaymentItem[]>(
    warmSnapshot?.manualPayments ?? [],
  );
  const paymentConfigRef = useRef<AdminPaymentConfig | null>(paymentConfig);
  paymentConfigRef.current = paymentConfig;
  const hasWarmSnapshotRef = useRef(Boolean(warmSnapshot));

  const parseJsonSafe = useCallback(async (res: Response) => {
    const text = await res.text();
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return {};
    }
  }, []);

  const loadManualPaymentsOnly = useCallback(async () => {
    try {
      const manualRes = await authenticatedFetch('/admin/student-portal/manual-payments');
      if (!manualRes.ok) return;
      const manualData = await parseJsonSafe(manualRes);
      const nextManual = Array.isArray(manualData?.manualPayments) ? manualData.manualPayments : [];
      setManualPayments(nextManual);
      if (adminId) {
        cachedAdminPaymentSnapshot = {
          adminId,
          paymentConfig: cachedAdminPaymentSnapshot?.paymentConfig ?? paymentConfigRef.current,
          manualPayments: nextManual,
        };
      }
    } catch {
      // Silent poll error
    }
  }, [adminId, authenticatedFetch, parseJsonSafe]);

  const loadPaymentData = useCallback(
    async (isRefresh = false, silent = false) => {
      if (isRefresh) setRefreshing(true);
      else if (!silent) setLoading(true);
      try {
        const [settingsRes, manualRes] = await Promise.all([
          authenticatedFetch('/admin/student-portal/payment-settings', {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
          }),
          authenticatedFetch('/admin/student-portal/manual-payments', {
            cache: 'no-store',
          }),
        ]);

        const [settingsData, manualData] = await Promise.all([
          parseJsonSafe(settingsRes),
          parseJsonSafe(manualRes),
        ]);

        if (!settingsRes.ok) {
          throw new Error(
            settingsData?.error || `Could not load payment gateway settings (HTTP ${settingsRes.status}).`,
          );
        }
        if (!manualRes.ok) {
          throw new Error(
            manualData?.error || `Could not load manual payment submissions (HTTP ${manualRes.status}).`,
          );
        }

        const nextConfig = settingsData?.paymentConfig ?? null;
        const nextManual = Array.isArray(manualData?.manualPayments) ? manualData.manualPayments : [];
        paymentConfigRef.current = nextConfig;
        setPaymentConfig(nextConfig);
        setManualPayments(nextManual);
        if (adminId) {
          cachedAdminPaymentSnapshot = {
            adminId,
            paymentConfig: nextConfig,
            manualPayments: nextManual,
          };
        }
      } catch (err: any) {
        if (!silent) {
          Alert.alert('Load Error', err?.message || 'Unable to load Payment Gateway settings.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminId, authenticatedFetch, parseJsonSafe],
  );

  useEffect(() => {
    if (user?.role !== 'admin') {
      cachedAdminPaymentSnapshot = null;
      setLoading(false);
    }
  }, [user?.role]);

  useFocusEffect(
    useCallback(() => {
      if (user?.role !== 'admin') return;
      void loadPaymentData(false, hasWarmSnapshotRef.current || Boolean(paymentConfigRef.current));
      const pollId = setInterval(() => {
        void loadManualPaymentsOnly();
      }, 60_000);
      return () => clearInterval(pollId);
    }, [loadManualPaymentsOnly, loadPaymentData, user?.role]),
  );

  const handleConfigSaved = useCallback(
    (nextConfig: AdminPaymentConfig) => {
      paymentConfigRef.current = nextConfig;
      setPaymentConfig(nextConfig);
      if (adminId) {
        cachedAdminPaymentSnapshot = {
          adminId,
          paymentConfig: nextConfig,
          manualPayments: cachedAdminPaymentSnapshot?.manualPayments ?? manualPayments,
        };
      }
    },
    [adminId, manualPayments],
  );

  const handleUpdated = useCallback(async () => {
    await loadPaymentData(true, true);
    if (typeof refreshAllData === 'function') {
      void refreshAllData().catch(() => undefined);
    }
  }, [loadPaymentData, refreshAllData]);

  const pendingCount = useMemo(
    () =>
      manualPayments.filter(
        (m) => String(m.status ?? 'pending').trim().toLowerCase() === 'pending',
      ).length,
    [manualPayments],
  );

  if (user?.role !== 'admin') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Feather name="shield-off" size={44} color={colors.destructive} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Administrator Access Required</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.back()}>
          <Text style={styles.primaryBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={['#0F2460', '#1E3A8A', '#0F766E']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Payment Gateway</Text>
            <Text style={styles.headerSub}>Razorpay, Manual QR &amp; Fee Verification</Text>
          </View>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => void loadPaymentData(true)}
            accessibilityRole="button"
            accessibilityLabel="Refresh payment gateway settings"
          >
            <Feather name="refresh-cw" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        <View style={styles.statusRow}>
          <View style={styles.statusChip}>
            <Feather
              name="zap"
              size={12}
              color={paymentConfig?.razorpayEnabled ? '#6EE7B7' : '#CBD5E1'}
            />
            <Text style={styles.statusChipText}>
              Razorpay:{' '}
              {paymentConfig?.razorpayEnabled
                ? paymentConfig.razorpayMode === 'live'
                  ? 'LIVE'
                  : 'TEST'
                : 'Off'}
            </Text>
          </View>

          <View style={styles.statusChip}>
            <Feather
              name="smartphone"
              size={12}
              color={paymentConfig?.manualEnabled ? '#6EE7B7' : '#CBD5E1'}
            />
            <Text style={styles.statusChipText}>
              Manual QR: {paymentConfig?.manualEnabled ? 'Active' : 'Off'}
            </Text>
          </View>

          <View
            style={[
              styles.statusChip,
              pendingCount > 0 && styles.statusChipPending,
            ]}
          >
            <Feather
              name="clock"
              size={12}
              color={pendingCount > 0 ? '#FDE68A' : '#CBD5E1'}
            />
            <Text style={styles.statusChipText}>
              {pendingCount} Pending
            </Text>
          </View>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#1E3A8A" />
          <Text style={[styles.muted, { color: colors.mutedForeground, marginTop: 10 }]}>
            Loading Payment Gateway settings…
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void loadPaymentData(true)} />
          }
          keyboardShouldPersistTaps="handled"
        >
          <AdminPaymentManagerTab
            paymentConfig={paymentConfig}
            manualPayments={manualPayments}
            authenticatedFetch={authenticatedFetch}
            onUpdated={handleUpdated}
            onConfigSaved={handleConfigSaved}
          />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { paddingHorizontal: 16, paddingBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 12, color: '#DBEAFE', marginTop: 2 },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  statusChipPending: {
    backgroundColor: 'rgba(217,119,6,0.28)',
    borderColor: 'rgba(253,230,138,0.45)',
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  content: {
    padding: 16,
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
  },
  muted: { fontSize: 13 },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginVertical: 12 },
  primaryBtn: {
    backgroundColor: '#1E3A8A',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
