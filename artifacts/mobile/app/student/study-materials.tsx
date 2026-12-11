import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import StudentScreenHeader from '@/components/StudentScreenHeader';
import StudentBottomNav from '@/components/StudentBottomNav';
import StudentOfflineBanner from '@/components/StudentOfflineBanner';
import { readStudentCache, studentApiFetch } from '@/utils/studentApi';

export default function StudentMaterialsScreen() {
  const colors = useColors();
  const { authenticatedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [materials, setMaterials] = useState<any[]>([]);
  const [subjectFilter, setSubjectFilter] = useState('ALL');

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/study-materials');
      if (cached?.data && Array.isArray(cached.data.materials)) { setMaterials(cached.data.materials); setLoading(false); }
      else setLoading(true);
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/study-materials');
    if (res.ok && res.data) {
      setMaterials(Array.isArray(res.data.materials) ? res.data.materials : []);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch]);

  useEffect(() => { void load(); }, [load]);

  const subjects = useMemo(() => {
    const s = new Set<string>();
    materials.forEach((m) => { if (m.subject) s.add(String(m.subject)); });
    return ['ALL', ...Array.from(s)];
  }, [materials]);

  const filtered = useMemo(
    () => (subjectFilter === 'ALL' ? materials : materials.filter((m) => String(m.subject) === subjectFilter)),
    [materials, subjectFilter],
  );

  const openLink = async (url: string) => {
    if (!url || !/^https?:\/\//i.test(url)) {
      Alert.alert('No External Link', 'This study material has no downloadable web URL attached.');
      return;
    }
    const supported = await Linking.canOpenURL(url);
    if (supported) await Linking.openURL(url);
    else Alert.alert('Cannot Open Link', url);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StudentScreenHeader title="Study Materials" subtitle="Class notes, chapters & resources" colors={['#B45309', '#D97706', '#F59E0B']} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} />
        {subjects.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {subjects.map((sub) => (
              <TouchableOpacity
                key={sub}
                style={[styles.chip, subjectFilter === sub && styles.chipActive]}
                onPress={() => setSubjectFilter(sub)}
              >
                <Text style={[styles.chipText, subjectFilter === sub && styles.chipTextActive]}>
                  {sub === 'ALL' ? 'All Subjects' : sub}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {loading ? (
          <ActivityIndicator size="large" color="#D97706" style={{ marginTop: 40 }} />
        ) : filtered.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="folder" size={36} color="#D97706" />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Study Materials Yet</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              Notes and PDFs uploaded by your teachers or school admin will appear here.
            </Text>
          </View>
        ) : (
          filtered.map((item) => (
            <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Feather name="book-open" size={20} color="#B45309" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {item.subject} • Shared by {item.uploadedBy || 'School'}
                  </Text>
                </View>
              </View>
              {item.description ? <Text style={[styles.desc, { color: colors.mutedForeground }]}>{item.description}</Text> : null}
              {item.fileUrl ? (
                <TouchableOpacity style={styles.openBtn} onPress={() => void openLink(item.fileUrl)}>
                  <Feather name="external-link" size={14} color="#FFFFFF" />
                  <Text style={styles.openBtnText}>Open Resource</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>
      <StudentBottomNav active="academics" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 780, alignSelf: 'center', paddingBottom: 24 },
  chipRow: { flexDirection: 'row', gap: 8, paddingBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: '#E2E8F0' },
  chipActive: { backgroundColor: '#D97706' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  emptyCard: { borderRadius: 20, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 18 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  card: { borderRadius: 18, borderWidth: 1, padding: 15, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800' },
  meta: { fontSize: 12, marginTop: 2 },
  desc: { fontSize: 13, lineHeight: 19 },
  openBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#D97706', borderRadius: 12, paddingVertical: 11 },
  openBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
});
