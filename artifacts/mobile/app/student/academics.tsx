import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';

const ACADEMIC_CARDS: Array<{
  title: string;
  desc: string;
  icon: keyof typeof Feather.glyphMap;
  colors: [string, string];
  route: string;
}> = [
  { title: 'My Results & Marksheets', desc: 'View published exam scores & download official PDF marksheet', icon: 'award', colors: ['#7C3AED', '#4F46E5'], route: '/student/results' },
  { title: 'Admit Card', desc: 'Check live fee clearance & download exam admit card PDF', icon: 'file-text', colors: ['#059669', '#0D9488'], route: '/student/admit-card' },
  { title: 'Exam Schedule', desc: 'Upcoming examination timetable, dates & subjects', icon: 'calendar', colors: ['#0284C7', '#2563EB'], route: '/student/exam-schedule' },
  { title: 'Study Materials', desc: 'Notes, PDFs, and class learning resources', icon: 'folder', colors: ['#D97706', '#EA580C'], route: '/student/study-materials' },
  { title: 'Homework & Assignments', desc: 'View due assignments and submit answers online', icon: 'edit-3', colors: ['#4F46E5', '#6366F1'], route: '/student/homework' },
  { title: 'Class Routine', desc: 'Day-wise class timetable and subject periods', icon: 'clock', colors: ['#0891B2', '#06B6D4'], route: '/student/routine' },
  { title: 'Class Leaderboard', desc: 'Rankings across published school examinations', icon: 'bar-chart-2', colors: ['#9333EA', '#C026D3'], route: '/student/leaderboard' },
];

export default function StudentAcademicsScreen() {
  const colors = useColors();

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Academics" subtitle="Results, Admit Cards, Materials & Timetables" showBack={false} />
      <ScrollView contentContainerStyle={styles.body}>
        {ACADEMIC_CARDS.map((card) => (
          <TouchableOpacity
            key={card.title}
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push(card.route as any)}
            activeOpacity={0.82}
          >
            <LinearGradient colors={card.colors} style={styles.iconBox}>
              <Feather name={card.icon} size={22} color="#FFFFFF" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>{card.title}</Text>
              <Text style={[styles.desc, { color: colors.mutedForeground }]}>{card.desc}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  iconBox: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800' },
  desc: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
});
