import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

export default function StudentOfflineBanner({
  visible,
  cachedAt,
}: {
  visible: boolean;
  cachedAt?: string | null;
}) {
  if (!visible) return null;
  let timeHint = '';
  if (cachedAt) {
    const d = new Date(cachedAt);
    if (!Number.isNaN(d.getTime())) {
      timeHint = ` • Saved ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
  }
  return (
    <View style={styles.banner}>
      <Feather name="wifi-off" size={14} color="#92400E" />
      <Text style={styles.text}>Offline mode — showing previously loaded data{timeHint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 4,
  },
  text: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
});
