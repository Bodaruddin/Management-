import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/context/AppContext';

interface ConnectionStatusPillProps {
  variant?: 'light' | 'dark';
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return date.toLocaleString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

export function ConnectionStatusPill({ variant = 'light' }: ConnectionStatusPillProps) {
  const { isOffline, isSyncing, pendingSyncCount, lastSyncedAt, syncPendingChanges } = useApp();
  const [modalVisible, setModalVisible] = useState(false);
  const [syncResultNote, setSyncResultNote] = useState<string>('');

  const isDark = variant === 'dark';

  const statusMeta = (() => {
    if (isSyncing) {
      return {
        label: pendingSyncCount > 0 ? `Sync · ${pendingSyncCount}` : 'Syncing',
        headline: 'Syncing with Database...',
        subtitle: 'Uploading locally saved changes and refreshing school data.',
        bg: isDark ? 'rgba(59,130,246,0.28)' : '#EFF6FF',
        border: isDark ? 'rgba(147,197,253,0.6)' : '#BFDBFE',
        fg: isDark ? '#FFFFFF' : '#1D4ED8',
        badgeBg: '#EFF6FF',
        badgeFg: '#1D4ED8',
        icon: 'refresh-cw' as const,
      };
    }
    if (isOffline) {
      return {
        label: pendingSyncCount > 0 ? `Offline · ${pendingSyncCount}` : 'Offline',
        headline: 'Offline · Local Mode',
        subtitle:
          'No internet connection. Your previously loaded data is available and any changes are saved locally until you are back online.',
        bg: isDark ? 'rgba(245,158,11,0.24)' : '#FFFBEB',
        border: isDark ? 'rgba(252,211,77,0.6)' : '#FCD34D',
        fg: isDark ? '#FEF3C7' : '#B45309',
        badgeBg: '#FFFBEB',
        badgeFg: '#B45309',
        icon: 'wifi-off' as const,
      };
    }
    if (pendingSyncCount > 0) {
      return {
        label: `Sync · ${pendingSyncCount}`,
        headline: 'Online · Pending Sync',
        subtitle:
          'Internet is connected. Tap Sync Now to upload your locally saved changes to the database.',
        bg: isDark ? 'rgba(59,130,246,0.28)' : '#EFF6FF',
        border: isDark ? 'rgba(147,197,253,0.6)' : '#93C5FD',
        fg: isDark ? '#DBEAFE' : '#1D4ED8',
        badgeBg: '#EFF6FF',
        badgeFg: '#1D4ED8',
        icon: 'upload-cloud' as const,
      };
    }
    return {
      label: 'Online',
      headline: 'Online · Connected',
      subtitle: 'Connected to the school database. All changes sync automatically in real time.',
      bg: isDark ? 'rgba(16,185,129,0.22)' : '#ECFDF5',
      border: isDark ? 'rgba(110,231,183,0.5)' : '#A7F3D0',
      fg: isDark ? '#D1FAE5' : '#047857',
      badgeBg: '#ECFDF5',
      badgeFg: '#047857',
      icon: 'wifi' as const,
    };
  })();

  const handleOpen = () => {
    setSyncResultNote('');
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    setModalVisible(true);
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setSyncResultNote('');
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
    const ok = await syncPendingChanges();
    setSyncResultNote(
      ok
        ? 'Connected and synced with the database.'
        : 'Still offline. Changes remain safely stored on this device.',
    );
  };

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={handleOpen}
        accessibilityRole="button"
        accessibilityLabel={`Connection status: ${statusMeta.label}. Tap for sync options.`}
        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        style={[
          s.pill,
          {
            backgroundColor: statusMeta.bg,
            borderColor: statusMeta.border,
          },
        ]}
      >
        {isSyncing ? (
          <ActivityIndicator size="small" color={statusMeta.fg} style={s.spinner} />
        ) : !isOffline && pendingSyncCount === 0 ? (
          <View
            style={[
              s.dot,
              { backgroundColor: isDark ? '#34D399' : '#10B981' },
            ]}
          />
        ) : (
          <Feather name={statusMeta.icon} size={11} color={statusMeta.fg} />
        )}
        <Text style={[s.pillText, { color: statusMeta.fg }]} numberOfLines={1}>
          {statusMeta.label}
        </Text>
      </TouchableOpacity>

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <Pressable style={s.overlay} onPress={() => setModalVisible(false)}>
          <Pressable style={s.card} onPress={(e) => e.stopPropagation()}>
            <View style={s.cardHeader}>
              <View style={[s.iconCircle, { backgroundColor: statusMeta.badgeBg }]}>
                {isSyncing ? (
                  <ActivityIndicator size="small" color={statusMeta.badgeFg} />
                ) : (
                  <Feather name={statusMeta.icon} size={20} color={statusMeta.badgeFg} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.headline}>{statusMeta.headline}</Text>
                <Text style={s.subBadge}>
                  {isOffline ? 'Local device storage active' : 'Live database sync active'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={s.closeBtn}
                accessibilityLabel="Close connection status"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Feather name="x" size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={s.description}>{statusMeta.subtitle}</Text>

            <View style={s.infoBox}>
              <View style={s.infoRow}>
                <Text style={s.infoLabel}>Network Status</Text>
                <Text
                  style={[
                    s.infoValue,
                    { color: isOffline ? '#B45309' : '#047857' },
                  ]}
                >
                  {isOffline ? 'Offline' : 'Online'}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.infoRow}>
                <Text style={s.infoLabel}>Pending Local Changes</Text>
                <Text
                  style={[
                    s.infoValue,
                    { color: pendingSyncCount > 0 ? '#1D4ED8' : '#0F172A' },
                  ]}
                >
                  {pendingSyncCount > 0
                    ? `${pendingSyncCount} ${pendingSyncCount === 1 ? 'change' : 'changes'}`
                    : 'All synced'}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.infoRow}>
                <Text style={s.infoLabel}>Last Synced</Text>
                <Text style={s.infoValue}>{formatSyncTime(lastSyncedAt)}</Text>
              </View>
            </View>

            {syncResultNote ? (
              <Text style={s.resultNote}>{syncResultNote}</Text>
            ) : null}

            <View style={s.actions}>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isSyncing}
                onPress={() => void handleManualSync()}
                style={[s.syncBtn, isSyncing && { opacity: 0.7 }]}
              >
                {isSyncing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Feather name="refresh-cw" size={15} color="#FFFFFF" />
                )}
                <Text style={s.syncBtnText}>
                  {isSyncing ? 'Syncing...' : 'Sync Now'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setModalVisible(false)}
                style={s.doneBtn}
              >
                <Text style={s.doneBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 108,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  spinner: {
    transform: [{ scale: 0.65 }],
    width: 12,
    height: 12,
  },
  pillText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.1,
    includeFontPadding: false,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  subBadge: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  description: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
    marginBottom: 14,
  },
  infoBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 14,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  infoLabel: {
    fontSize: 12.5,
    color: '#64748B',
    fontWeight: '600',
  },
  infoValue: {
    fontSize: 12.5,
    color: '#0F172A',
    fontWeight: '800',
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  resultNote: {
    fontSize: 12,
    color: '#1D4ED8',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  syncBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#1D4ED8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  doneBtn: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  doneBtnText: {
    color: '#475569',
    fontSize: 14,
    fontWeight: '700',
  },
});
