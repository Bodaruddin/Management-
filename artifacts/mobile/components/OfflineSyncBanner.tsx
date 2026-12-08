import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';

export function OfflineSyncBanner() {
  const { user } = useAuth();
  const { isOffline, isSyncing, pendingSyncCount, syncPendingChanges } = useApp();
  const insets = useSafeAreaInsets();
  const [showSyncedToast, setShowSyncedToast] = useState(false);
  const hadOfflineOrPendingRef = useRef(false);

  useEffect(() => {
    if (isOffline || pendingSyncCount > 0) {
      hadOfflineOrPendingRef.current = true;
      setShowSyncedToast(false);
      return;
    }

    if (!isSyncing && hadOfflineOrPendingRef.current) {
      hadOfflineOrPendingRef.current = false;
      setShowSyncedToast(true);
      const timer = setTimeout(() => setShowSyncedToast(false), 3_000);
      return () => clearTimeout(timer);
    }
  }, [isOffline, isSyncing, pendingSyncCount]);

  if (!user) return null;
  if (!isOffline && !isSyncing && pendingSyncCount === 0 && !showSyncedToast) {
    return null;
  }

  const topPad = Platform.OS === 'web' ? 6 : Math.max(insets.top, 8) + 2;

  if (showSyncedToast && !isOffline && !isSyncing && pendingSyncCount === 0) {
    return (
      <View style={[styles.container, styles.syncedBg, { paddingTop: topPad }]}>
        <View style={styles.row}>
          <Feather name="check-circle" size={14} color="#FFFFFF" />
          <Text style={styles.text} numberOfLines={1}>
            Back online · All changes synced to database
          </Text>
        </View>
      </View>
    );
  }

  if (isSyncing) {
    const syncLabel =
      pendingSyncCount > 0
        ? `Syncing ${pendingSyncCount} ${pendingSyncCount === 1 ? 'change' : 'changes'} to database...`
        : 'Syncing with database...';
    return (
      <View style={[styles.container, styles.syncingBg, { paddingTop: topPad }]}>
        <View style={styles.row}>
          <ActivityIndicator size="small" color="#FFFFFF" />
          <Text style={styles.text} numberOfLines={1}>
            {syncLabel}
          </Text>
        </View>
      </View>
    );
  }

  const message =
    pendingSyncCount > 0
      ? isOffline
        ? `Offline · ${pendingSyncCount} ${pendingSyncCount === 1 ? 'change' : 'changes'} saved locally`
        : `${pendingSyncCount} local ${pendingSyncCount === 1 ? 'change' : 'changes'} waiting to sync`
      : 'Offline · Showing saved data';

  return (
    <View style={[styles.container, styles.offlineBg, { paddingTop: topPad }]}>
      <View style={styles.row}>
        <Feather name={isOffline ? 'wifi-off' : 'upload-cloud'} size={14} color="#FFFFFF" />
        <Text style={styles.text} numberOfLines={1}>
          {message}
        </Text>
        <Pressable
          onPress={() => { void syncPendingChanges(); }}
          style={({ pressed }) => [styles.syncBtn, pressed && styles.syncBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel="Sync pending changes now"
        >
          <Feather name="refresh-cw" size={12} color="#FFFFFF" />
          <Text style={styles.syncBtnText}>Sync</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: 14,
    paddingBottom: 7,
    zIndex: 50,
  },
  offlineBg: {
    backgroundColor: '#B45309',
  },
  syncingBg: {
    backgroundColor: '#1D4ED8',
  },
  syncedBg: {
    backgroundColor: '#15803D',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    flexShrink: 1,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  syncBtnPressed: {
    opacity: 0.75,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
  },
});
