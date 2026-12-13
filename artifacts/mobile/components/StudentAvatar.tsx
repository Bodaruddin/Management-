import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  type ImageSourcePropType,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

const AVATAR_GIRL_BLOSSOM = require('../assets/avatars/girl_blossom.jpg');
const AVATAR_GIRL_VIBE = require('../assets/avatars/girl_vibe.jpg');
const AVATAR_GIRL_SCHOLAR = require('../assets/avatars/girl_scholar.jpg');
const AVATAR_GIRL_RIBBON = require('../assets/avatars/girl_ribbon.jpg');
const AVATAR_GIRL_MUSIC = require('../assets/avatars/girl_music.jpg');
const AVATAR_BOY_CROWN = require('../assets/avatars/boy_crown.jpg');
const AVATAR_BOY_SHADES = require('../assets/avatars/boy_shades.jpg');
const AVATAR_BOY_CHEERFUL = require('../assets/avatars/boy_cheerful.jpg');
const AVATAR_BOY_STAR = require('../assets/avatars/boy_star.jpg');
const AVATAR_BOY_SCHOLAR = require('../assets/avatars/boy_scholar.jpg');

// Keep all backend-accepted IDs in the union for seamless compatibility with
// already-saved student avatars while exposing the 10 new illustrated avatars.
export const STUDENT_AVATAR_IDS = [
  'girl_star',
  'girl_artist',
  'girl_glasses',
  'girl_hijab',
  'girl_scholar',
  'boy_cap',
  'boy_topi',
  'boy_scholar',
  'boy_science',
  'boy_glasses',
  'owl_wisdom',
  'rocket_dreamer',
] as const;

export type StudentAvatarId = (typeof STUDENT_AVATAR_IDS)[number];

export interface StudentAvatarOption {
  id: StudentAvatarId;
  label: string;
  group: 'girls' | 'boys';
  accent: string;
  source: ImageSourcePropType;
}

export const STUDENT_AVATAR_OPTIONS: StudentAvatarOption[] = [
  // Top row — 5 Girls
  { id: 'girl_star',    label: 'Pink Blossom',  group: 'girls', accent: '#EC4899', source: AVATAR_GIRL_BLOSSOM },
  { id: 'girl_artist',  label: 'Violet Vibe',   group: 'girls', accent: '#9333EA', source: AVATAR_GIRL_VIBE },
  { id: 'girl_glasses', label: 'Smart Scholar', group: 'girls', accent: '#0284C7', source: AVATAR_GIRL_SCHOLAR },
  { id: 'girl_hijab',   label: 'Mint Ribbon',   group: 'girls', accent: '#06B6D4', source: AVATAR_GIRL_RIBBON },
  { id: 'girl_scholar', label: 'Music Lover',   group: 'girls', accent: '#A855F7', source: AVATAR_GIRL_MUSIC },
  // Bottom row — 5 Boys
  { id: 'boy_cap',      label: 'Royal King',    group: 'boys',  accent: '#2563EB', source: AVATAR_BOY_CROWN },
  { id: 'boy_topi',     label: 'Cool Shades',   group: 'boys',  accent: '#7C3AED', source: AVATAR_BOY_SHADES },
  { id: 'boy_scholar',  label: 'Cheerful Star', group: 'boys',  accent: '#16A34A', source: AVATAR_BOY_CHEERFUL },
  { id: 'boy_science',  label: 'Golden Hero',   group: 'boys',  accent: '#EA580C', source: AVATAR_BOY_STAR },
  { id: 'boy_glasses',  label: 'Tech Scholar',  group: 'boys',  accent: '#0891B2', source: AVATAR_BOY_SCHOLAR },
];

const AVATAR_SOURCE_MAP: Record<StudentAvatarId, ImageSourcePropType> = {
  girl_star: AVATAR_GIRL_BLOSSOM,
  girl_artist: AVATAR_GIRL_VIBE,
  girl_glasses: AVATAR_GIRL_SCHOLAR,
  girl_hijab: AVATAR_GIRL_RIBBON,
  girl_scholar: AVATAR_GIRL_MUSIC,
  boy_cap: AVATAR_BOY_CROWN,
  boy_topi: AVATAR_BOY_SHADES,
  boy_scholar: AVATAR_BOY_CHEERFUL,
  boy_science: AVATAR_BOY_STAR,
  boy_glasses: AVATAR_BOY_SCHOLAR,
  // Graceful fallbacks if a student had a legacy ID saved earlier
  owl_wisdom: AVATAR_BOY_SCHOLAR,
  rocket_dreamer: AVATAR_GIRL_MUSIC,
};

export function isValidStudentAvatarId(value: unknown): value is StudentAvatarId {
  return typeof value === 'string' && (STUDENT_AVATAR_IDS as readonly string[]).includes(value);
}

export function getStudentAvatarOption(avatarId?: string | null): StudentAvatarOption | null {
  if (!isValidStudentAvatarId(avatarId)) return null;
  const direct = STUDENT_AVATAR_OPTIONS.find((item) => item.id === avatarId);
  if (direct) return direct;
  if (avatarId === 'owl_wisdom') return STUDENT_AVATAR_OPTIONS.find((item) => item.id === 'boy_glasses') ?? null;
  if (avatarId === 'rocket_dreamer') return STUDENT_AVATAR_OPTIONS.find((item) => item.id === 'girl_scholar') ?? null;
  return null;
}

function getInitials(name?: string | null): string {
  const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'S';
}

interface StudentAvatarProps {
  avatarId?: string | null;
  photo?: string | null;
  name?: string | null;
  size?: number;
}

export function StudentAvatar({ avatarId, photo, name, size = 64 }: StudentAvatarProps) {
  const validId = isValidStudentAvatarId(avatarId) ? avatarId : null;
  const source = validId ? AVATAR_SOURCE_MAP[validId] : null;
  // Slight 4% optical bleed inside the circular mask ensures vibrant edge-to-edge fill with zero white seam.
  const imgSize = Math.ceil(size * 1.04);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {source ? (
        <Image
          source={source}
          style={{ width: imgSize, height: imgSize }}
          resizeMode="cover"
        />
      ) : photo ? (
        <Image source={{ uri: photo }} style={{ width: size, height: size }} resizeMode="cover" />
      ) : (
        <LinearGradient
          colors={['#60A5FA', '#4F46E5']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: Math.round(size * 0.36), fontWeight: '900' }}>
            {getInitials(name)}
          </Text>
        </LinearGradient>
      )}
    </View>
  );
}

interface StudentAvatarPickerModalProps {
  visible: boolean;
  currentAvatarId?: string | null;
  photo?: string | null;
  studentName?: string | null;
  saving?: boolean;
  onClose: () => void;
  onSelect: (avatarId: StudentAvatarId | null) => Promise<void> | void;
}

export function StudentAvatarPickerModal({
  visible,
  currentAvatarId,
  photo,
  studentName,
  saving = false,
  onClose,
  onSelect,
}: StudentAvatarPickerModalProps) {
  const colors = useColors();
  const [selected, setSelected] = useState<StudentAvatarId | null>(
    isValidStudentAvatarId(currentAvatarId) ? currentAvatarId : null,
  );

  useEffect(() => {
    if (visible) {
      setSelected(isValidStudentAvatarId(currentAvatarId) ? currentAvatarId : null);
    }
  }, [visible, currentAvatarId]);

  const selectedOpt = selected ? getStudentAvatarOption(selected) : null;
  const selectedLabel = selectedOpt
    ? selectedOpt.label
    : photo
      ? 'School Photo'
      : 'Initials Badge';

  const girlAvatars = STUDENT_AVATAR_OPTIONS.filter((o) => o.group === 'girls');
  const boyAvatars = STUDENT_AVATAR_OPTIONS.filter((o) => o.group === 'boys');

  const renderTile = (opt: StudentAvatarOption) => {
    const active = selected === opt.id;
    return (
      <TouchableOpacity
        key={opt.id}
        style={[
          styles.tile,
          {
            borderColor: active ? opt.accent : colors.border,
            backgroundColor: active ? `${opt.accent}14` : colors.background,
          },
        ]}
        onPress={() => setSelected(opt.id)}
        activeOpacity={0.82}
      >
        <View style={styles.tileAvatarWrap}>
          <StudentAvatar avatarId={opt.id} name={studentName} size={60} />
          {active && (
            <View style={[styles.checkBadge, { backgroundColor: opt.accent }]}>
              <Feather name="check" size={11} color="#FFFFFF" />
            </View>
          )}
        </View>
        <Text
          style={[styles.tileLabel, { color: active ? opt.accent : colors.text }]}
          numberOfLines={1}
        >
          {opt.label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>Choose Your Avatar</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Personalize your Student Panel profile
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.muted }]}
              accessibilityLabel="Close avatar picker"
            >
              <Feather name="x" size={18} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={[styles.previewBanner, { backgroundColor: colors.muted, borderColor: colors.border }]}>
            <View style={[styles.previewRing, selectedOpt ? { borderColor: selectedOpt.accent } : null]}>
              <StudentAvatar avatarId={selected} photo={photo} name={studentName} size={74} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.previewName, { color: colors.text }]} numberOfLines={1}>
                {studentName || 'Student'}
              </Text>
              <View style={styles.previewPill}>
                <Feather name="star" size={12} color="#4F46E5" />
                <Text style={styles.previewPillText}>{selectedLabel}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={[
                styles.resetPhotoBtn,
                {
                  borderColor: selected === null ? '#4F46E5' : colors.border,
                  backgroundColor: selected === null ? '#EEF2FF' : colors.card,
                },
              ]}
              onPress={() => setSelected(null)}
              activeOpacity={0.82}
            >
              <Feather name={photo ? 'image' : 'user'} size={13} color={selected === null ? '#4338CA' : colors.mutedForeground} />
              <Text style={[styles.resetPhotoText, { color: selected === null ? '#4338CA' : colors.text }]}>
                {photo ? 'Photo' : 'Initials'}
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.gridScroll}
            contentContainerStyle={styles.sectionsWrap}
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.groupLabel, { color: colors.mutedForeground }]}>Girls</Text>
            <View style={styles.grid}>{girlAvatars.map(renderTile)}</View>

            <Text style={[styles.groupLabel, { color: colors.mutedForeground, marginTop: 10 }]}>Boys</Text>
            <View style={styles.grid}>{boyAvatars.map(renderTile)}</View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.cancelBtn, { backgroundColor: colors.muted }]}
              onPress={onClose}
              disabled={saving}
            >
              <Text style={[styles.cancelText, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.saveBtn}
              onPress={() => void onSelect(selected)}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Feather name="check-circle" size={16} color="#FFFFFF" />
                  <Text style={styles.saveText}>Save Avatar</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.62)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    maxHeight: '88%',
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  title: { fontSize: 18, fontWeight: '900' },
  subtitle: { fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  previewRing: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: '#4F46E5',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  previewName: { fontSize: 15.5, fontWeight: '900' },
  previewPill: {
    marginTop: 6,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  previewPillText: { color: '#4338CA', fontSize: 11.5, fontWeight: '800' },
  resetPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1.25,
  },
  resetPhotoText: { fontSize: 11.5, fontWeight: '800' },
  gridScroll: { maxHeight: 370 },
  sectionsWrap: { paddingBottom: 8 },
  groupLabel: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  tile: {
    width: '31%',
    borderRadius: 16,
    borderWidth: 1.5,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
  },
  tileAvatarWrap: {
    position: 'relative',
  },
  checkBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    backgroundColor: '#4F46E5',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: { fontSize: 11.5, fontWeight: '800', textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  cancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: '800' },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4F46E5',
    borderRadius: 14,
    paddingVertical: 13,
  },
  saveText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
});
