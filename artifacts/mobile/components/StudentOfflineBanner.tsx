import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

export default function StudentOfflineBanner({
  visible,
  cachedAt,
  hasData = true,
  message,
}: {
  visible: boolean;
  cachedAt?: string | null;
  hasData?: boolean;
  message?: string;
}) {
  if (!visible) return null;
  let timeHint = '';
  if (cachedAt) {
    const d = new Date(cachedAt);
    if (!Number.isNaN(d.getTime())) {
      timeHint = ` • Saved ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
  }
  const displayText =
    message ||
    (hasData
      ? `Offline mode — showing previously loaded data${timeHint}`
      : "You're offline — connect to the internet once to save data for offline viewing");
  return (
    <View style={styles.banner}>
      <Feather name="wifi-off" size={14} color="#92400E" />
      <Text style={styles.text}>{displayText}</Text>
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
