import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

export const STUDENT_AVATAR_IDS = [
  'boy_scholar',
  'girl_scholar',
  'boy_glasses',
  'girl_glasses',
  'boy_cap',
  'girl_hijab',
  'boy_topi',
  'girl_artist',
  'boy_science',
  'girl_star',
  'owl_wisdom',
  'rocket_dreamer',
] as const;

export type StudentAvatarId = (typeof STUDENT_AVATAR_IDS)[number];

export interface StudentAvatarOption {
  id: StudentAvatarId;
  label: string;
  bgStart: string;
  bgEnd: string;
  accent: string;
}

export const STUDENT_AVATAR_OPTIONS: StudentAvatarOption[] = [
  { id: 'boy_scholar', label: 'Scholar Boy', bgStart: '#60A5FA', bgEnd: '#2563EB', accent: '#1D4ED8' },
  { id: 'girl_scholar', label: 'Scholar Girl', bgStart: '#C084FC', bgEnd: '#7C3AED', accent: '#6D28D9' },
  { id: 'boy_glasses', label: 'Smart Boy', bgStart: '#34D399', bgEnd: '#059669', accent: '#047857' },
  { id: 'girl_glasses', label: 'Smart Girl', bgStart: '#FB923C', bgEnd: '#EA580C', accent: '#C2410C' },
  { id: 'boy_cap', label: 'Sporty Boy', bgStart: '#FBBF24', bgEnd: '#D97706', accent: '#B45309' },
  { id: 'girl_hijab', label: 'Graceful Girl', bgStart: '#F472B6', bgEnd: '#DB2777', accent: '#BE185D' },
  { id: 'boy_topi', label: 'Classic Boy', bgStart: '#818CF8', bgEnd: '#4338CA', accent: '#3730A3' },
  { id: 'girl_artist', label: 'Creative Girl', bgStart: '#FACC15', bgEnd: '#EAB308', accent: '#A16207' },
  { id: 'boy_science', label: 'Science Whiz', bgStart: '#22D3EE', bgEnd: '#0891B2', accent: '#0E7490' },
  { id: 'girl_star', label: 'Star Student', bgStart: '#E879F9', bgEnd: '#A21CAF', accent: '#86198F' },
  { id: 'owl_wisdom', label: 'Scholar Owl', bgStart: '#A78BFA', bgEnd: '#4C1D95', accent: '#5B21B6' },
  { id: 'rocket_dreamer', label: 'Space Dreamer', bgStart: '#38BDF8', bgEnd: '#1E3A8A', accent: '#1E40AF' },
];

export function isValidStudentAvatarId(value: unknown): value is StudentAvatarId {
  return typeof value === 'string' && (STUDENT_AVATAR_IDS as readonly string[]).includes(value);
}

export function getStudentAvatarOption(avatarId?: string | null): StudentAvatarOption | null {
  if (!isValidStudentAvatarId(avatarId)) return null;
  return STUDENT_AVATAR_OPTIONS.find((item) => item.id === avatarId) ?? null;
}

function getInitials(name?: string | null): string {
  const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'S';
}

function renderAvatarArtwork(avatarId: StudentAvatarId, gradId: string) {
  const opt = STUDENT_AVATAR_OPTIONS.find((o) => o.id === avatarId) ?? STUDENT_AVATAR_OPTIONS[0];

  const renderEyes = (y = 49, glasses = false) => (
    <G>
      <Circle cx={40} cy={y} r={3.6} fill="#1E293B" />
      <Circle cx={60} cy={y} r={3.6} fill="#1E293B" />
      <Circle cx={41.3} cy={y - 1.2} r={1.2} fill="#FFFFFF" />
      <Circle cx={61.3} cy={y - 1.2} r={1.2} fill="#FFFFFF" />
      <Ellipse cx={34} cy={y + 6.5} rx={3.8} ry={2.2} fill="#FDA4AF" opacity={0.65} />
      <Ellipse cx={66} cy={y + 6.5} rx={3.8} ry={2.2} fill="#FDA4AF" opacity={0.65} />
      {glasses && (
        <G>
          <Circle cx={40} cy={y} r={7.4} fill="rgba(255,255,255,0.22)" stroke="#1E293B" strokeWidth={2.2} />
          <Circle cx={60} cy={y} r={7.4} fill="rgba(255,255,255,0.22)" stroke="#1E293B" strokeWidth={2.2} />
          <Path d={`M47.4 ${y} L52.6 ${y}`} stroke="#1E293B" strokeWidth={2.2} />
        </G>
      )}
    </G>
  );

  const renderSmile = (y = 58.5) => (
    <Path
      d={`M43 ${y} Q50 ${y + 6.2} 57 ${y}`}
      fill="none"
      stroke="#9F1239"
      strokeWidth={2.4}
      strokeLinecap="round"
    />
  );

  const renderUniformTorso = (shirtColor = '#FFFFFF', tieColor = '#1D4ED8', blazerColor?: string) => (
    <G>
      <Path d="M20 98 C22 76 34 70 50 70 C66 70 78 76 80 98 Z" fill={blazerColor || shirtColor} />
      {blazerColor && (
        <Polygon points="41,71 50,89 59,71" fill={shirtColor} />
      )}
      <Rect x={44.5} y={64} width={11} height={10} rx={4} fill="#F8C8A0" />
      <Polygon points="44,71 50,79 41,77" fill="#E2E8F0" />
      <Polygon points="56,71 50,79 59,77" fill="#E2E8F0" />
      <Polygon points="48,77 52,77 53.5,93 50,97 46.5,93" fill={tieColor} />
    </G>
  );

  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <SvgLinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={opt.bgStart} />
          <Stop offset="100%" stopColor={opt.bgEnd} />
        </SvgLinearGradient>
      </Defs>
      <Circle cx={50} cy={50} r={50} fill={`url(#${gradId})`} />
      <Circle cx={24} cy={22} r={14} fill="#FFFFFF" opacity={0.14} />
      <Circle cx={82} cy={76} r={18} fill="#FFFFFF" opacity={0.08} />

      {avatarId === 'boy_scholar' && (
        <G>
          {renderUniformTorso('#FFFFFF', '#1D4ED8', '#1E3A8A')}
          <Circle cx={29} cy={50} r={4.5} fill="#F5BC91" />
          <Circle cx={71} cy={50} r={4.5} fill="#F5BC91" />
          <Circle cx={50} cy={48} r={21} fill="#FCD5B5" />
          <Path d="M28 45 C29 24 44 20 56 22 C67 24 72 34 72 45 C66 37 59 35 48 35 C38 35 33 38 28 45 Z" fill="#1E293B" />
          <Path d="M35 28 C44 22 57 22 65 28" fill="none" stroke="#334155" strokeWidth={2} strokeLinecap="round" />
          {renderEyes(49, false)}
          {renderSmile(58.5)}
        </G>
      )}

      {avatarId === 'girl_scholar' && (
        <G>
          <Circle cx={24} cy={54} r={10} fill="#27191C" />
          <Circle cx={76} cy={54} r={10} fill="#27191C" />
          <Circle cx={27} cy={44} r={3.6} fill="#F472B6" />
          <Circle cx={73} cy={44} r={3.6} fill="#F472B6" />
          {renderUniformTorso('#FFFFFF', '#7C3AED', '#4C1D95')}
          <Circle cx={50} cy={48} r={20.5} fill="#FCD5B5" />
          <Path d="M29 47 C29 24 71 24 71 47 C64 38 56 35 50 35 C44 35 36 38 29 47 Z" fill="#27191C" />
          {renderEyes(49.5, false)}
          {renderSmile(58.5)}
        </G>
      )}

      {avatarId === 'boy_glasses' && (
        <G>
          {renderUniformTorso('#FFFFFF', '#059669', '#065F46')}
          <Circle cx={29} cy={50} r={4.2} fill="#F2B88C" />
          <Circle cx={71} cy={50} r={4.2} fill="#F2B88C" />
          <Circle cx={50} cy={48} r={20.5} fill="#F9CBA7" />
          <Path d="M29 44 C29 24 71 24 71 44 C66 35 61 36 55 33 C49 36 43 32 37 36 C33 37 31 40 29 44 Z" fill="#3B2314" />
          {renderEyes(49, true)}
          {renderSmile(59)}
        </G>
      )}

      {avatarId === 'girl_glasses' && (
        <G>
          <Path d="M25 50 C25 25 75 25 75 50 L75 68 C67 72 33 72 25 68 Z" fill="#3B1D14" />
          {renderUniformTorso('#FFFFFF', '#EA580C', '#0F766E')}
          <Circle cx={50} cy={48} r={20} fill="#FCD5B5" />
          <Path d="M30 43 C32 27 68 27 70 43 C62 36 38 36 30 43 Z" fill="#3B1D14" />
          {renderEyes(49.5, true)}
          {renderSmile(59)}
        </G>
      )}

      {avatarId === 'boy_cap' && (
        <G>
          <Path d="M20 98 C22 76 34 70 50 70 C66 70 78 76 80 98 Z" fill="#DC2626" />
          <Path d="M40 70 L50 82 L60 70 Z" fill="#FEF3C7" />
          <Rect x={44.5} y={64} width={11} height={10} rx={4} fill="#F5BC91" />
          <Circle cx={29} cy={51} r={4.2} fill="#F5BC91" />
          <Circle cx={71} cy={51} r={4.2} fill="#F5BC91" />
          <Circle cx={50} cy={50} r={20.5} fill="#FCD5B5" />
          <Path d="M28 41 C28 22 72 22 72 41 Z" fill="#1E3A8A" />
          <Path d="M24 41 Q50 34 78 41 Q50 45 24 41 Z" fill="#EF4444" />
          <Circle cx={50} cy={31} r={3.5} fill="#FACC15" />
          {renderEyes(51, false)}
          {renderSmile(60.5)}
        </G>
      )}

      {avatarId === 'girl_hijab' && (
        <G>
          <Path d="M22 98 C23 73 34 66 50 66 C66 66 77 73 78 98 Z" fill="#0D9488" />
          <Path d="M25 50 C25 22 75 22 75 50 C75 68 65 78 50 78 C35 78 25 68 25 50 Z" fill="#14B8A6" />
          <Path d="M30 49 C30 29 70 29 70 49 C70 64 62 72 50 72 C38 72 30 64 30 49 Z" fill="#0F766E" />
          <Ellipse cx={50} cy={50} rx={17.5} ry={19} fill="#FCD5B5" />
          <Path d="M32 45 C36 33 64 33 68 45 C61 38 39 38 32 45 Z" fill="#F0FDFA" opacity={0.9} />
          <Circle cx={50} cy={71} r={2.5} fill="#FACC15" />
          {renderEyes(50.5, false)}
          {renderSmile(59.5)}
        </G>
      )}

      {avatarId === 'boy_topi' && (
        <G>
          <Path d="M20 98 C22 76 34 70 50 70 C66 70 78 76 80 98 Z" fill="#E0E7FF" />
          <Path d="M44 70 L50 86 L56 70" fill="none" stroke="#4F46E5" strokeWidth={2.2} />
          <Circle cx={50} cy={76} r={1.6} fill="#4F46E5" />
          <Circle cx={50} cy={81} r={1.6} fill="#4F46E5" />
          <Rect x={44.5} y={64} width={11} height={10} rx={4} fill="#F2B88C" />
          <Circle cx={29} cy={50} r={4.2} fill="#F2B88C" />
          <Circle cx={71} cy={50} r={4.2} fill="#F2B88C" />
          <Circle cx={50} cy={49} r={20.5} fill="#F9CBA7" />
          <Path d="M30 39 C30 22 70 22 70 39 Z" fill="#FFFFFF" stroke="#C7D2FE" strokeWidth={1.5} />
          <Path d="M32 36 Q50 33 68 36" fill="none" stroke="#6366F1" strokeWidth={1.8} strokeDasharray="3,2" />
          {renderEyes(50, false)}
          {renderSmile(59.5)}
        </G>
      )}

      {avatarId === 'girl_artist' && (
        <G>
          <Path d="M25 50 C25 27 75 27 75 50 L78 70 C68 74 32 74 22 70 Z" fill="#451A03" />
          <Path d="M20 98 C22 76 34 70 50 70 C66 70 78 76 80 98 Z" fill="#EC4899" />
          <Circle cx={42} cy={83} r={3.5} fill="#FDE047" />
          <Circle cx={58} cy={86} r={3} fill="#38BDF8" />
          <Rect x={44.5} y={64} width={11} height={10} rx={4} fill="#F5BC91" />
          <Circle cx={50} cy={49} r={19.5} fill="#FCD5B5" />
          <Ellipse cx={52} cy={29} rx={22} ry={10} fill="#BE185D" />
          <Path d="M51 19 L55 24" stroke="#BE185D" strokeWidth={3} strokeLinecap="round" />
          {renderEyes(50, false)}
          {renderSmile(59)}
        </G>
      )}

      {avatarId === 'boy_science' && (
        <G>
          <Path d="M20 98 C22 76 34 70 50 70 C66 70 78 76 80 98 Z" fill="#F8FAFC" />
          <Polygon points="42,71 50,92 58,71" fill="#0EA5E9" />
          <Circle cx={64} cy={83} r={4.5} fill="#FACC15" />
          <Rect x={44.5} y={64} width={11} height={10} rx={4} fill="#F5BC91" />
          <Circle cx={29} cy={50} r={4.2} fill="#F5BC91" />
          <Circle cx={71} cy={50} r={4.2} fill="#F5BC91" />
          <Circle cx={50} cy={49} r={20} fill="#FCD5B5" />
          <Polygon points="29,43 32,26 42,32 50,20 58,31 68,26 71,43 62,36 50,35 38,36" fill="#0F172A" />
          {renderEyes(50, true)}
          {renderSmile(59.5)}
        </G>
      )}

      {avatarId === 'girl_star' && (
        <G>
          <Path d="M24 52 C24 24 76 24 76 52 L77 72 C68 77 32 77 23 72 Z" fill="#1F172A" />
          {renderUniformTorso('#FFFFFF', '#DB2777', '#701A75')}
          <Circle cx={50} cy={49} r={20} fill="#FCD5B5" />
          <Path d="M30 43 C32 25 68 25 70 43 C62 35 38 35 30 43 Z" fill="#1F172A" />
          <Path d="M31 37 Q50 23 69 37" fill="none" stroke="#F472B6" strokeWidth={4} strokeLinecap="round" />
          <Polygon points="62,25 64,29 68,29.5 65,32 66,36 62,34 58,36 59,32 56,29.5 60,29" fill="#FACC15" />
          {renderEyes(50, false)}
          {renderSmile(59)}
        </G>
      )}

      {avatarId === 'owl_wisdom' && (
        <G>
          <Ellipse cx={50} cy={62} rx={27} ry={28} fill="#78350F" />
          <Ellipse cx={50} cy={70} rx={18} ry={17} fill="#FDE68A" />
          <Circle cx={39} cy={52} r={10.5} fill="#FEF3C7" stroke="#1E293B" strokeWidth={2.2} />
          <Circle cx={61} cy={52} r={10.5} fill="#FEF3C7" stroke="#1E293B" strokeWidth={2.2} />
          <Path d="M49.5 52 L50.5 52" stroke="#1E293B" strokeWidth={2.2} />
          <Circle cx={39} cy={52} r={4.8} fill="#0F172A" />
          <Circle cx={61} cy={52} r={4.8} fill="#0F172A" />
          <Circle cx={40.6} cy={50.4} r={1.6} fill="#FFFFFF" />
          <Circle cx={62.6} cy={50.4} r={1.6} fill="#FFFFFF" />
          <Polygon points="45,59 55,59 50,67" fill="#F59E0B" />
          <Polygon points="50,18 76,28 50,37 24,28" fill="#1E293B" />
          <Rect x={37} y={31} width={26} height={7} rx={2} fill="#334155" />
          <Path d="M72 29 L72 41" stroke="#FACC15" strokeWidth={2.2} />
          <Circle cx={72} cy={42} r={2.6} fill="#FACC15" />
        </G>
      )}

      {avatarId === 'rocket_dreamer' && (
        <G>
          <Circle cx={19} cy={28} r={1.8} fill="#FEF08A" />
          <Circle cx={80} cy={22} r={2.2} fill="#FEF08A" />
          <Circle cx={83} cy={46} r={1.5} fill="#FFFFFF" />
          <Circle cx={17} cy={62} r={1.4} fill="#FFFFFF" />
          <Path d="M22 98 C24 76 35 71 50 71 C65 71 76 76 78 98 Z" fill="#F8FAFC" />
          <Rect x={39} y={77} width={22} height={11} rx={4} fill="#2563EB" />
          <Circle cx={45} cy={82.5} r={2.2} fill="#FACC15" />
          <Circle cx={55} cy={82.5} r={2.2} fill="#34D399" />
          <Circle cx={50} cy={49} r={25} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={2} />
          <Circle cx={50} cy={50} r={18.5} fill="#0F172A" />
          <Path d="M37 42 Q44 35 54 37" fill="none" stroke="#38BDF8" strokeWidth={2.5} strokeLinecap="round" opacity={0.7} />
          <Circle cx={43} cy={50} r={3} fill="#38BDF8" />
          <Circle cx={57} cy={50} r={3} fill="#38BDF8" />
          <Path d="M44 57.5 Q50 63 56 57.5" fill="none" stroke="#38BDF8" strokeWidth={2.4} strokeLinecap="round" />
        </G>
      )}
    </Svg>
  );
}

interface StudentAvatarProps {
  avatarId?: string | null;
  photo?: string | null;
  name?: string | null;
  size?: number;
}

export function StudentAvatar({ avatarId, photo, name, size = 64 }: StudentAvatarProps) {
  const validId = isValidStudentAvatarId(avatarId) ? avatarId : null;
  const gradId = `av_grad_${validId || 'default'}_${size}`;

  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
      {validId ? (
        renderAvatarArtwork(validId, gradId)
      ) : photo ? (
        <Image source={{ uri: photo }} style={{ width: size, height: size }} />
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

  const selectedLabel = selected
    ? (getStudentAvatarOption(selected)?.label ?? 'Avatar')
    : photo
      ? 'School Photo'
      : 'Initials Badge';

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
            <View style={styles.previewRing}>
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
          </View>

          <ScrollView
            style={styles.gridScroll}
            contentContainerStyle={styles.grid}
            showsVerticalScrollIndicator={false}
          >
            {/* Default / School Photo option */}
            <TouchableOpacity
              style={[
                styles.tile,
                {
                  borderColor: selected === null ? '#4F46E5' : colors.border,
                  backgroundColor: selected === null ? '#EEF2FF' : colors.background,
                },
              ]}
              onPress={() => setSelected(null)}
              activeOpacity={0.82}
            >
              <View style={styles.tileAvatarWrap}>
                <StudentAvatar avatarId={null} photo={photo} name={studentName} size={56} />
                {selected === null && (
                  <View style={styles.checkBadge}>
                    <Feather name="check" size={11} color="#FFFFFF" />
                  </View>
                )}
              </View>
              <Text style={[styles.tileLabel, { color: selected === null ? '#3730A3' : colors.text }]} numberOfLines={1}>
                {photo ? 'School Photo' : 'Initials'}
              </Text>
            </TouchableOpacity>

            {STUDENT_AVATAR_OPTIONS.map((opt) => {
              const active = selected === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[
                    styles.tile,
                    {
                      borderColor: active ? '#4F46E5' : colors.border,
                      backgroundColor: active ? '#EEF2FF' : colors.background,
                    },
                  ]}
                  onPress={() => setSelected(opt.id)}
                  activeOpacity={0.82}
                >
                  <View style={styles.tileAvatarWrap}>
                    <StudentAvatar avatarId={opt.id} name={studentName} size={56} />
                    {active && (
                      <View style={styles.checkBadge}>
                        <Feather name="check" size={11} color="#FFFFFF" />
                      </View>
                    )}
                  </View>
                  <Text
                    style={[styles.tileLabel, { color: active ? '#3730A3' : colors.text }]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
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
    maxHeight: '86%',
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
    gap: 14,
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    marginBottom: 14,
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
  previewName: { fontSize: 16, fontWeight: '900' },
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
  previewPillText: { color: '#4338CA', fontSize: 12, fontWeight: '800' },
  gridScroll: { maxHeight: 340 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingBottom: 6,
    justifyContent: 'space-between',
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
    width: 20,
    height: 20,
    borderRadius: 10,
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
