import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { ACCESS_UNAVAILABLE_TEXT } from '@/utils/studentApi';

interface Props {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export default function StudentAccessGate({
  title = 'Section Unavailable',
  message = ACCESS_UNAVAILABLE_TEXT,
  onRetry,
}: Props) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.iconCircle}>
        <Feather name="lock" size={28} color="#4F46E5" />
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.msg, { color: colors.mutedForeground }]}>{message}</Text>
      <View style={styles.btnRow}>
        {onRetry && (
          <TouchableOpacity style={styles.outlineBtn} onPress={onRetry} activeOpacity={0.8}>
            <Feather name="refresh-cw" size={14} color="#4F46E5" />
            <Text style={styles.outlineText}>Refresh</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/student' as any)} activeOpacity={0.8}>
          <Feather name="home" size={14} color="#FFF" />
          <Text style={styles.primaryText}>Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    marginTop: 24,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  msg: { fontSize: 14, textAlign: 'center', lineHeight: 21, marginTop: 8, maxWidth: 340 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#4F46E5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  outlineText: { color: '#4F46E5', fontWeight: '700', fontSize: 13 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#4F46E5',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
});
