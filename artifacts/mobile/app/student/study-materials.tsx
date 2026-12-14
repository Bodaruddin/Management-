import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { readStudentCache, sanitizeStudentErrorMessage, studentApiFetch } from '@/utils/studentApi';
import { downloadAndOpenStudyMaterialPdf, formatFileSize } from '@/utils/studyMaterialPdf';

function formatUploadedDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function StudentMaterialsScreen() {
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const activeIdRef = useRef<string | undefined>(user?.id);
  activeIdRef.current = user?.id;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMeta, setOfflineMeta] = useState<{ offline: boolean; cachedAt?: string | null }>({ offline: false });
  const [materials, setMaterials] = useState<any[]>([]);
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    const sid = user?.id;
    if (isRefresh) setRefreshing(true);
    else {
      const cached = await readStudentCache('/student/study-materials', sid);
      if (activeIdRef.current !== sid) return;
      if (cached?.data && Array.isArray(cached.data.materials)) {
        setMaterials(cached.data.materials);
        setLoading(false);
      } else {
        setMaterials([]);
        setLoading(true);
      }
    }
    const res = await studentApiFetch(authenticatedFetch, '/student/study-materials', undefined, { studentId: sid });
    if (activeIdRef.current !== sid) return;
    if (res.ok && res.data) {
      setMaterials(Array.isArray(res.data.materials) ? res.data.materials : []);
      setOfflineMeta({ offline: Boolean(res.fromCache), cachedAt: res.cachedAt });
    } else if (res.error === 'NETWORK_ERROR') {
      setOfflineMeta({ offline: true, cachedAt: null });
    }
    setLoading(false);
    setRefreshing(false);
  }, [authenticatedFetch, user?.id]);

  useEffect(() => {
    setSubjectFilter('ALL');
    void load();
  }, [load]);

  const subjects = useMemo(() => {
    const s = new Set<string>();
    materials.forEach((m) => { if (m.subject) s.add(String(m.subject)); });
    return ['ALL', ...Array.from(s)];
  }, [materials]);

  const filtered = useMemo(
    () => (subjectFilter === 'ALL' ? materials : materials.filter((m) => String(m.subject) === subjectFilter)),
    [materials, subjectFilter],
  );

  const openPdf = async (item: any) => {
    setDownloadingId(String(item.id));
    try {
      await downloadAndOpenStudyMaterialPdf(
        authenticatedFetch,
        `/student/study-materials/${encodeURIComponent(String(item.id))}/pdf`,
        item.fileName || `${item.title || 'study-material'}.pdf`,
      );
    } catch (err: any) {
      Alert.alert(
        'PDF Unavailable',
        sanitizeStudentErrorMessage(err, 'You are offline. Connect to the internet to download this PDF.'),
      );
    } finally {
      setDownloadingId(null);
    }
  };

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
      <StudentScreenHeader title="Study Materials" subtitle="Class notes, PDFs & resources" colors={['#B45309', '#D97706', '#F59E0B']} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <StudentOfflineBanner visible={offlineMeta.offline} cachedAt={offlineMeta.cachedAt} hasData={materials.length > 0} />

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
          filtered.map((item) => {
            const hasPdf = Boolean(item.hasPdf);
            const hasLink = Boolean(item.fileUrl && /^https?:\/\//i.test(String(item.fileUrl)));
            return (
              <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.row}>
                  <View style={[styles.iconBox, hasPdf ? { backgroundColor: '#FEE2E2' } : null]}>
                    <Feather
                      name={hasPdf ? 'file-text' : 'book-open'}
                      size={20}
                      color={hasPdf ? '#DC2626' : '#B45309'}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {item.subject} • Shared by {item.uploadedBy || 'School'}
                      {item.uploadedAt ? ` • ${formatUploadedDate(item.uploadedAt)}` : ''}
                    </Text>
                  </View>
                </View>
                {item.description ? <Text style={[styles.desc, { color: colors.mutedForeground }]}>{item.description}</Text> : null}
                {hasPdf && (
                  <View style={styles.pdfChip}>
                    <Feather name="file" size={12} color="#B91C1C" />
                    <Text style={styles.pdfChipText} numberOfLines={1}>
                      {item.fileName || 'Document.pdf'}
                      {item.fileSize ? ` • ${formatFileSize(item.fileSize)}` : ''}
                    </Text>
                  </View>
                )}
                {(hasPdf || hasLink) && (
                  <View style={styles.actionRow}>
                    {hasPdf && (
                      <TouchableOpacity
                        style={styles.pdfBtn}
                        onPress={() => void openPdf(item)}
                        disabled={downloadingId === String(item.id)}
                      >
                        {downloadingId === String(item.id) ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Feather name="download" size={14} color="#FFFFFF" />
                            <Text style={styles.openBtnText}>Download PDF</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                    {hasLink && (
                      <TouchableOpacity
                        style={[styles.openBtn, hasPdf && styles.secondaryLinkBtn]}
                        onPress={() => void openLink(item.fileUrl)}
                      >
                        <Feather name="external-link" size={14} color={hasPdf ? '#B45309' : '#FFFFFF'} />
                        <Text style={[styles.openBtnText, hasPdf && { color: '#B45309' }]}>Open Link</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })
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
  pdfChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: '100%',
  },
  pdfChipText: { fontSize: 11.5, fontWeight: '700', color: '#991B1B', flexShrink: 1 },
  actionRow: { flexDirection: 'row', gap: 10 },
  pdfBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#DC2626', borderRadius: 12, paddingVertical: 11 },
  openBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#D97706', borderRadius: 12, paddingVertical: 11 },
  secondaryLinkBtn: { backgroundColor: '#FEF3C7' },
  openBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
});
