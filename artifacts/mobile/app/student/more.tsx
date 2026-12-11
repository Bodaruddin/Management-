import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { SCHOOL_INFO } from '@/constants/schoolInfo';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import { StudentAccountSwitcherModal } from '@/components/StudentAccountSwitcherModal';

const LINKS: Array<{ title: string; subtitle: string; icon: keyof typeof Feather.glyphMap; tint: string; route: string }> = [
  { title: 'Fee Details & Receipts', subtitle: 'View paid fees, pending dues & download receipts', icon: 'credit-card', tint: '#E11D48', route: '/student/fees' },
  { title: 'Notices & Announcements', subtitle: 'School circulars, exam alerts & fee reminders', icon: 'bell', tint: '#0D9488', route: '/student/notices' },
  { title: 'Class Routine', subtitle: 'Daily timetable & subject teachers', icon: 'clock', tint: '#2563EB', route: '/student/routine' },
  { title: 'Holiday List', subtitle: 'Official school holiday calendar', icon: 'sun', tint: '#D97706', route: '/student/holidays' },
  { title: 'Study Materials', subtitle: 'Downloadable notes & reference links', icon: 'folder', tint: '#EA580C', route: '/student/study-materials' },
  { title: 'Homework & Assignments', subtitle: 'Check deadlines & submit homework', icon: 'edit-3', tint: '#4F46E5', route: '/student/homework' },
  { title: 'Leaderboard', subtitle: 'Class academic rankings', icon: 'award', tint: '#7C3AED', route: '/student/leaderboard' },
];

export default function StudentMoreScreen() {
  const colors = useColors();
  const { user, savedStudentAccounts, removeStudentAccount, logoutAllStudentAccounts } = useAuth();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const onLogout = () => {
    if (savedStudentAccounts.length > 1 && user?.id) {
      Alert.alert(
        'Sign Out',
        `You have ${savedStudentAccounts.length} student accounts saved on this device.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign Out This Account',
            onPress: async () => {
              const res = await removeStudentAccount(user.id);
              if (res.loggedOutAll) {
                router.replace('/login');
              } else {
                router.replace('/student' as any);
              }
            },
          },
          {
            text: 'Sign Out All Accounts',
            style: 'destructive',
            onPress: async () => {
              await logoutAllStudentAccounts();
              router.replace('/login');
            },
          },
        ],
      );
      return;
    }

    Alert.alert('Sign Out', 'Log out of Student Panel?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await logoutAllStudentAccounts();
          router.replace('/login');
        },
      },
    ]);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="More" subtitle="All student utilities & school info" showBack={false} />
      <ScrollView contentContainerStyle={styles.body}>
        <TouchableOpacity
          style={[styles.switchCard, { backgroundColor: colors.card, borderColor: '#C7D2FE' }]}
          onPress={() => setSwitcherOpen(true)}
          activeOpacity={0.82}
        >
          <View style={[styles.iconBox, { backgroundColor: '#EEF2FF' }]}>
            <Feather name="users" size={18} color="#4F46E5" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.text }]}>Switch or Add Student Account</Text>
            <Text style={[styles.sub, { color: colors.mutedForeground }]}>
              {savedStudentAccounts.length > 1
                ? `${savedStudentAccounts.length} student accounts linked on this device`
                : 'Add another student ID to switch easily'}
            </Text>
          </View>
          <Feather name="chevron-right" size={18} color="#4F46E5" />
        </TouchableOpacity>

        <View style={[styles.listCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {LINKS.map((item, idx) => (
            <TouchableOpacity
              key={item.title}
              style={[styles.row, idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
              onPress={() => router.push(item.route as any)}
              activeOpacity={0.78}
            >
              <View style={[styles.iconBox, { backgroundColor: `${item.tint}18` }]}>
                <Feather name={item.icon} size={18} color={item.tint} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
                <Text style={[styles.sub, { color: colors.mutedForeground }]}>{item.subtitle}</Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.schoolCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.schoolName, { color: colors.text }]}>{SCHOOL_INFO.name}</Text>
          <Text style={[styles.schoolLine, { color: colors.mutedForeground }]}>{SCHOOL_INFO.address}</Text>
          <Text style={[styles.schoolLine, { color: colors.mutedForeground }]}>Phone: {SCHOOL_INFO.contact} • Email: {SCHOOL_INFO.email}</Text>
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout} activeOpacity={0.85}>
          <Feather name="log-out" size={16} color="#DC2626" />
          <Text style={styles.logoutText}>
            {savedStudentAccounts.length > 1 ? 'Sign Out Options' : 'Sign Out'}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      <StudentAccountSwitcherModal
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onSwitched={() => router.replace('/student' as any)}
        onLoggedOutAll={() => router.replace('/login')}
      />

      <StudentBottomNav active="more" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 14,
  },
  listCard: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  iconBox: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, fontWeight: '800' },
  sub: { fontSize: 11.5, marginTop: 1, fontWeight: '600' },
  schoolCard: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 4 },
  schoolName: { fontSize: 14.5, fontWeight: '900' },
  schoolLine: { fontSize: 12, fontWeight: '600', lineHeight: 17 },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FEE2E2', borderRadius: 14, paddingVertical: 14 },
  logoutText: { color: '#DC2626', fontSize: 15, fontWeight: '800' },
});
