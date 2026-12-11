import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

export type StudentNavTab = 'home' | 'academics' | 'attendance' | 'profile' | 'more';

const TABS: Array<{
  key: StudentNavTab;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  route: string;
}> = [
  { key: 'home', label: 'Home', icon: 'home', route: '/student' },
  { key: 'academics', label: 'Academics', icon: 'book-open', route: '/student/academics' },
  { key: 'attendance', label: 'Attendance', icon: 'calendar', route: '/student/attendance' },
  { key: 'profile', label: 'Profile', icon: 'user', route: '/student/profile' },
  { key: 'more', label: 'More', icon: 'more-horizontal', route: '/student/more' },
];

export default function StudentBottomNav({ active }: { active: StudentNavTab }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      <View style={styles.inner}>
        {TABS.map((tab) => {
          const isActive = active === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={styles.item}
              activeOpacity={0.75}
              onPress={() => {
                if (!isActive) router.replace(tab.route as any);
              }}
              accessibilityLabel={tab.label}
              accessibilityRole="tab"
            >
              <View style={[styles.iconWrap, isActive && styles.iconWrapActive]}>
                <Feather
                  name={tab.icon}
                  size={20}
                  color={isActive ? '#4F46E5' : '#64748B'}
                />
              </View>
              <Text style={[styles.label, isActive && styles.labelActive]}>{tab.label}</Text>
              {isActive && <View style={styles.indicator} />}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: 1,
    paddingTop: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 12,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    paddingHorizontal: 6,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    gap: 2,
  },
  iconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  iconWrapActive: {
    backgroundColor: '#EEF2FF',
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  labelActive: {
    color: '#4F46E5',
    fontWeight: '800',
  },
  indicator: {
    width: 24,
    height: 3,
    borderRadius: 99,
    backgroundColor: '#4F46E5',
    marginTop: 2,
  },
});
