import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import {
  downloadAndOpenStudyMaterialPdf,
  formatFileSize,
  pickStudyMaterialPdf,
  type PickedPdfFile,
} from '@/utils/studyMaterialPdf';

interface StudyMaterialItem {
  id: string;
  title: string;
  subject: string;
  className: string;
  description?: string;
  fileUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  hasPdf?: boolean;
  uploadedBy: string;
  uploadedById?: string;
  uploadedByRole?: 'admin' | 'teacher';
  uploadedAt: string;
}

function formatDateLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function TeacherStudyMaterialsScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { user, authenticatedFetch } = useAuth();
  const { classes: appClasses, subjects: appSubjects, teachers, refreshTeachers } = useApp();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [canUpload, setCanUpload] = useState<boolean>(
    user?.role === 'admin' || user?.permissions?.uploadStudyMaterial === true,
  );
  const [serverClasses, setServerClasses] = useState<string[]>([]);
  const [serverSubjects, setServerSubjects] = useState<string[]>([]);
  const [materials, setMaterials] = useState<StudyMaterialItem[]>([]);

  // Form state
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [className, setClassName] = useState('ALL');
  const [description, setDescription] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [pickedPdf, setPickedPdf] = useState<PickedPdfFile | null>(null);
  const [pickingPdf, setPickingPdf] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // List filters
  const [listScope, setListScope] = useState<'mine' | 'all'>('mine');
  const [classFilter, setClassFilter] = useState('ALL');

  const currentTeacher = useMemo(
    () => teachers.find((t) => String(t.id) === String(user?.id)),
    [teachers, user?.id],
  );

  const classOptions = useMemo(() => {
    const merged = Array.from(new Set([...serverClasses, ...appClasses].map((c) => String(c).trim()).filter(Boolean)));
    return ['ALL', ...merged];
  }, [serverClasses, appClasses]);

  const subjectOptions = useMemo(() => {
    const merged = Array.from(new Set([...serverSubjects, ...appSubjects].map((s) => String(s).trim()).filter(Boolean)));
    return merged.slice(0, 14);
  }, [serverSubjects, appSubjects]);

  const loadMaterials = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await authenticatedFetch('/staff/student-portal/materials', { method: 'GET' });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data) {
        setCanUpload(Boolean(data.canUpload));
        setMaterials(Array.isArray(data.materials) ? data.materials : []);
        if (Array.isArray(data.classes)) setServerClasses(data.classes.map(String));
        if (Array.isArray(data.subjects)) setServerSubjects(data.subjects.map(String));
        if (data.teacherSubject) {
          setSubject((prev) => (prev ? prev : String(data.teacherSubject)));
        }
      } else if (res.status === 403) {
        setCanUpload(false);
        setMaterials([]);
      }
    } catch {
      // Keep last known permission state if temporarily offline
      if (user?.role !== 'admin') {
        setCanUpload(currentTeacher?.permissions?.uploadStudyMaterial === true || user?.permissions?.uploadStudyMaterial === true);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authenticatedFetch, currentTeacher?.permissions?.uploadStudyMaterial, user?.permissions?.uploadStudyMaterial, user?.role]);

  useFocusEffect(
    useCallback(() => {
      void refreshTeachers().catch(() => undefined);
      void loadMaterials(false);
    }, [loadMaterials, refreshTeachers]),
  );

  useEffect(() => {
    if (!subject && currentTeacher?.subject) {
      setSubject(currentTeacher.subject);
    }
  }, [currentTeacher?.subject, subject]);

  const handlePickPdf = async () => {
    if (pickingPdf) return;
    setPickingPdf(true);
    try {
      const file = await pickStudyMaterialPdf();
      if (file) {
        setPickedPdf(file);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    } catch (err: any) {
      Alert.alert('PDF Selection Failed', err?.message || 'Could not select the PDF file.');
    } finally {
      setPickingPdf(false);
    }
  };

  const handleUpload = async () => {
    if (!canUpload) {
      Alert.alert('Permission Required', 'Admin permission is required to upload study materials.');
      return;
    }
    if (!title.trim()) {
      Alert.alert('Missing Title', 'Please enter a title for the study material.');
      return;
    }
    if (!subject.trim()) {
      Alert.alert('Missing Subject', 'Please enter or select a subject.');
      return;
    }
    if (!pickedPdf && !fileUrl.trim()) {
      Alert.alert('Attach PDF Required', 'Please attach a PDF file (or enter a valid https:// resource link).');
      return;
    }
    if (fileUrl.trim() && !/^https?:\/\//i.test(fileUrl.trim())) {
      Alert.alert('Invalid Link', 'Resource link must start with https:// or http://');
      return;
    }

    setUploading(true);
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        subject: subject.trim(),
        className,
        description: description.trim(),
        fileUrl: fileUrl.trim(),
        fileName: pickedPdf ? pickedPdf.fileName : title.trim(),
      };
      if (pickedPdf) {
        payload.pdfBase64 = pickedPdf.base64;
      }

      const res = await authenticatedFetch('/staff/student-portal/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 403) {
          setCanUpload(false);
        }
        throw new Error(data?.message || data?.error || `Upload failed (${res.status})`);
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setTitle('');
      setDescription('');
      setFileUrl('');
      setPickedPdf(null);
      await loadMaterials(true);
      Alert.alert(
        'Uploaded Successfully',
        `Study material has been published for ${className === 'ALL' ? 'All Classes' : className}.`,
      );
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Could not upload study material.');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenPdf = async (item: StudyMaterialItem) => {
    setDownloadingId(item.id);
    try {
      await downloadAndOpenStudyMaterialPdf(
        authenticatedFetch,
        `/staff/student-portal/materials/${encodeURIComponent(item.id)}/pdf`,
        item.fileName || `${item.title}.pdf`,
      );
    } catch (err: any) {
      Alert.alert('Open PDF Failed', err?.message || 'Could not open this PDF document.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleOpenLink = async (url: string) => {
    if (!/^https?:\/\//i.test(url)) {
      Alert.alert('Invalid Link', 'Only http:// and https:// links can be opened.');
      return;
    }
    const supported = await Linking.canOpenURL(url);
    if (supported) await Linking.openURL(url);
    else Alert.alert('Cannot Open Link', url);
  };

  const confirmDelete = (item: StudyMaterialItem) => {
    Alert.alert(
      'Delete Study Material?',
      `Remove "${item.title}" from the student portal? Students will no longer be able to download it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item.id);
            try {
              const res = await authenticatedFetch(
                `/staff/student-portal/materials/${encodeURIComponent(item.id)}`,
                { method: 'DELETE' },
              );
              const data: any = await res.json().catch(() => null);
              if (!res.ok) throw new Error(data?.message || data?.error || 'Could not delete material.');
              await loadMaterials(true);
            } catch (err: any) {
              Alert.alert('Delete Failed', err?.message || 'Could not delete study material.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  };

  const filteredMaterials = useMemo(() => {
    return materials.filter((m) => {
      if (listScope === 'mine' && user?.role === 'teacher') {
        const isMine =
          (m.uploadedById && String(m.uploadedById) === String(user.id)) ||
          (!m.uploadedById && m.uploadedBy === user.name);
        if (!isMine) return false;
      }
      if (classFilter !== 'ALL' && m.className !== classFilter) {
        return false;
      }
      return true;
    });
  }, [classFilter, listScope, materials, user?.id, user?.name, user?.role]);

  const myUploadCount = useMemo(() => {
    if (user?.role === 'admin') return materials.length;
    return materials.filter(
      (m) =>
        (m.uploadedById && String(m.uploadedById) === String(user?.id)) ||
        (!m.uploadedById && m.uploadedBy === user?.name),
    ).length;
  }, [materials, user?.id, user?.name, user?.role]);

  const topPad = Platform.OS === 'web' ? 20 : insets.top + 8;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <LinearGradient
        colors={['#0F766E', '#0D9488', '#14B8A6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: topPad }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Study Materials</Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {user?.name || 'Teacher'} • Upload PDF notes for students
            </Text>
          </View>
          <View style={styles.countPill}>
            <Feather name="file-text" size={13} color="#FFFFFF" />
            <Text style={styles.countPillText}>{myUploadCount}</Text>
          </View>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#0D9488" />
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
            Checking permission & loading study materials…
          </Text>
        </View>
      ) : !canUpload ? (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadMaterials(true)} />}
        >
          <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.lockedIconCircle}>
              <Feather name="lock" size={32} color="#DC2626" />
            </View>
            <Text style={[styles.lockedTitle, { color: colors.text }]}>Admin Permission Required</Text>
            <Text style={[styles.lockedDesc, { color: colors.mutedForeground }]}>
              You currently do not have permission to upload study materials. Ask the School Administrator to enable{' '}
              <Text style={{ fontWeight: '700', color: colors.text }}>Upload Study Materials</Text> for your account.
            </Text>
            <TouchableOpacity style={styles.refreshPermBtn} onPress={() => void loadMaterials(true)}>
              <Feather name="refresh-cw" size={15} color="#FFFFFF" />
              <Text style={styles.refreshPermBtnText}>Check Permission Again</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadMaterials(true)} />}
        >
          {/* Upload Form Card */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderIcon}>
                <Feather name="upload-cloud" size={18} color="#0F766E" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Upload New Study Material</Text>
                <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>
                  Attach a PDF document (up to 5 MB) for your students
                </Text>
              </View>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Material Title *</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Chapter 4 – Light & Reflection Notes"
              placeholderTextColor={colors.mutedForeground}
              maxLength={160}
            />

            <Text style={[styles.label, { color: colors.text }]}>Subject *</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={subject}
              onChangeText={setSubject}
              placeholder="e.g. Science, Mathematics, English"
              placeholderTextColor={colors.mutedForeground}
              maxLength={100}
            />
            {subjectOptions.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
                style={{ marginTop: 6 }}
              >
                {subjectOptions.map((sub) => {
                  const active = subject.trim().toLowerCase() === sub.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={sub}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSubject(sub)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{sub}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <Text style={[styles.label, { color: colors.text }]}>Target Class *</Text>
            <View style={styles.wrapChips}>
              {classOptions.map((cls) => {
                const active = className === cls;
                return (
                  <TouchableOpacity
                    key={cls}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setClassName(cls)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.text }]}>PDF Document *</Text>
            {pickedPdf ? (
              <View style={styles.pdfSelectedCard}>
                <View style={styles.pdfBadgeIcon}>
                  <Feather name="file-text" size={20} color="#DC2626" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pdfSelectedName} numberOfLines={1}>
                    {pickedPdf.fileName}
                  </Text>
                  <Text style={styles.pdfSelectedMeta}>
                    PDF Ready • {formatFileSize(pickedPdf.sizeBytes)}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.pdfRemoveBtn}
                  onPress={() => setPickedPdf(null)}
                  accessibilityLabel="Remove selected PDF"
                >
                  <Feather name="x" size={16} color="#B91C1C" />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.pdfDropzone, { borderColor: '#0D9488', backgroundColor: '#F0FDFA' }]}
                onPress={() => void handlePickPdf()}
                disabled={pickingPdf}
                activeOpacity={0.8}
              >
                {pickingPdf ? (
                  <ActivityIndicator size="small" color="#0D9488" />
                ) : (
                  <Feather name="file-plus" size={24} color="#0F766E" />
                )}
                <Text style={styles.pdfDropzoneTitle}>
                  {pickingPdf ? 'Opening PDF Picker…' : 'Select PDF File from Device'}
                </Text>
                <Text style={styles.pdfDropzoneSub}>Only .pdf files • Maximum size 5 MB</Text>
              </TouchableOpacity>
            )}

            <Text style={[styles.label, { color: colors.text }]}>Optional External Link</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.muted }]}
              value={fileUrl}
              onChangeText={setFileUrl}
              placeholder="Optional Google Drive / web URL (https://...)"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              keyboardType="url"
            />

            <Text style={[styles.label, { color: colors.text }]}>Description / Notes (Optional)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: colors.text,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  minHeight: 74,
                  textAlignVertical: 'top',
                },
              ]}
              value={description}
              onChangeText={setDescription}
              placeholder="Brief instructions or topics covered in this PDF…"
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={1500}
            />

            <TouchableOpacity
              style={[styles.uploadBtn, uploading && { opacity: 0.7 }]}
              onPress={() => void handleUpload()}
              disabled={uploading}
              activeOpacity={0.85}
            >
              {uploading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Feather name="upload" size={16} color="#FFFFFF" />
                  <Text style={styles.uploadBtnText}>Upload & Publish Study Material</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* Uploaded List Header & Filters */}
          <View style={styles.listHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Published Study Materials ({filteredMaterials.length})
            </Text>
            {user?.role === 'teacher' && (
              <View style={styles.scopeToggle}>
                <TouchableOpacity
                  style={[styles.scopeBtn, listScope === 'mine' && styles.scopeBtnActive]}
                  onPress={() => setListScope('mine')}
                >
                  <Text style={[styles.scopeBtnText, listScope === 'mine' && styles.scopeBtnTextActive]}>
                    My Uploads
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.scopeBtn, listScope === 'all' && styles.scopeBtnActive]}
                  onPress={() => setListScope('all')}
                >
                  <Text style={[styles.scopeBtnText, listScope === 'all' && styles.scopeBtnTextActive]}>
                    All
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {classOptions.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {classOptions.map((cls) => {
                const active = classFilter === cls;
                return (
                  <TouchableOpacity
                    key={`filter-${cls}`}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setClassFilter(cls)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {cls === 'ALL' ? 'All Classes' : cls}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {filteredMaterials.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="folder" size={32} color="#0D9488" />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No Study Materials Yet</Text>
              <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
                Upload your first PDF above and students in that class will receive it immediately.
              </Text>
            </View>
          ) : (
            filteredMaterials.map((item) => {
              const canDelete =
                user?.role === 'admin' ||
                (item.uploadedById && String(item.uploadedById) === String(user?.id));
              return (
                <View
                  key={item.id}
                  style={[styles.materialCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={styles.materialTopRow}>
                    <View style={[styles.matIconBox, item.hasPdf ? { backgroundColor: '#FEE2E2' } : { backgroundColor: '#FEF3C7' }]}>
                      <Feather
                        name={item.hasPdf ? 'file-text' : 'book-open'}
                        size={20}
                        color={item.hasPdf ? '#DC2626' : '#B45309'}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.matTitle, { color: colors.text }]}>{item.title}</Text>
                      <Text style={[styles.matMeta, { color: colors.mutedForeground }]}>
                        {item.subject} • {item.className === 'ALL' ? 'All Classes' : item.className}
                      </Text>
                      <Text style={[styles.matMetaSmall, { color: colors.mutedForeground }]}>
                        By {item.uploadedBy || 'Staff'}
                        {item.uploadedAt ? ` • ${formatDateLabel(item.uploadedAt)}` : ''}
                      </Text>
                    </View>
                    {canDelete && (
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => confirmDelete(item)}
                        disabled={deletingId === item.id}
                        accessibilityLabel="Delete study material"
                      >
                        {deletingId === item.id ? (
                          <ActivityIndicator size="small" color="#DC2626" />
                        ) : (
                          <Feather name="trash-2" size={16} color="#DC2626" />
                        )}
                      </TouchableOpacity>
                    )}
                  </View>

                  {item.description ? (
                    <Text style={[styles.matDesc, { color: colors.mutedForeground }]}>{item.description}</Text>
                  ) : null}

                  <View style={styles.matBadgeRow}>
                    {item.hasPdf && (
                      <View style={styles.pdfTag}>
                        <Feather name="file" size={12} color="#B91C1C" />
                        <Text style={styles.pdfTagText} numberOfLines={1}>
                          {item.fileName || 'Document.pdf'}
                          {item.fileSize ? ` • ${formatFileSize(item.fileSize)}` : ''}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.matActionRow}>
                    {item.hasPdf && (
                      <TouchableOpacity
                        style={styles.openPdfBtn}
                        onPress={() => void handleOpenPdf(item)}
                        disabled={downloadingId === item.id}
                      >
                        {downloadingId === item.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Feather name="download" size={14} color="#FFFFFF" />
                            <Text style={styles.openPdfBtnText}>Open PDF</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                    {item.fileUrl ? (
                      <TouchableOpacity
                        style={styles.openLinkBtn}
                        onPress={() => void handleOpenLink(item.fileUrl!)}
                      >
                        <Feather name="external-link" size={14} color="#0F766E" />
                        <Text style={styles.openLinkBtnText}>Open Link</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 18,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.88)', marginTop: 2 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  countPillText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  loadingText: { fontSize: 13.5, fontWeight: '600' },
  body: { padding: 16, gap: 14, width: '100%', maxWidth: 780, alignSelf: 'center' },
  lockedCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 26,
    alignItems: 'center',
    marginTop: 20,
    gap: 10,
  },
  lockedIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  lockedTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  lockedDesc: { fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  refreshPermBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0D9488',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
  },
  refreshPermBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  cardHeaderIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSubtitle: { fontSize: 12, marginTop: 2 },
  label: { fontSize: 12.5, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
  },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
  },
  chipActive: { backgroundColor: '#0D9488' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  pdfDropzone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pdfDropzoneTitle: { fontSize: 14, fontWeight: '800', color: '#0F766E' },
  pdfDropzoneSub: { fontSize: 12, color: '#475569' },
  pdfSelectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    padding: 12,
  },
  pdfBadgeIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfSelectedName: { fontSize: 13.5, fontWeight: '800', color: '#991B1B' },
  pdfSelectedMeta: { fontSize: 12, color: '#B91C1C', marginTop: 2 },
  pdfRemoveBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0D9488',
    borderRadius: 14,
    paddingVertical: 14,
  },
  uploadBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  sectionTitle: { fontSize: 15.5, fontWeight: '800' },
  scopeToggle: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 10,
    padding: 3,
  },
  scopeBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  scopeBtnActive: { backgroundColor: '#0D9488' },
  scopeBtnText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  scopeBtnTextActive: { color: '#FFFFFF' },
  emptyCard: { borderRadius: 18, borderWidth: 1, padding: 26, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  materialCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  materialTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  matIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matTitle: { fontSize: 15, fontWeight: '800' },
  matMeta: { fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  matMetaSmall: { fontSize: 11.5, marginTop: 2 },
  matDesc: { fontSize: 13, lineHeight: 19 },
  matBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pdfTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    maxWidth: '100%',
  },
  pdfTagText: { fontSize: 11.5, fontWeight: '700', color: '#991B1B', flexShrink: 1 },
  matActionRow: { flexDirection: 'row', gap: 10 },
  openPdfBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0D9488',
    borderRadius: 12,
    paddingVertical: 11,
  },
  openPdfBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  openLinkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#CCFBF1',
    borderRadius: 12,
    paddingVertical: 11,
  },
  openLinkBtnText: { color: '#0F766E', fontSize: 13, fontWeight: '800' },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
