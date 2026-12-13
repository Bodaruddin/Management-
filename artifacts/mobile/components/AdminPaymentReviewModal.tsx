import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { formatRupees } from '@/utils/studentApi';

export interface AdminPaymentReviewPayload {
  studentName: string;
  feeTypeName: string;
  amount: number;
  transactionId: string;
  decision: 'approved' | 'rejected';
  remarks?: string;
}

interface Props {
  visible: boolean;
  payload: AdminPaymentReviewPayload | null;
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function CardGlossyBackdrop({ isReject }: { isReject: boolean }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 360 390"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <SvgLinearGradient id="revCardBase" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={isReject ? '#FFE7EC' : '#DCEBFF'} />
            <Stop offset="0.32" stopColor="#F6F9FF" />
            <Stop offset="0.68" stopColor="#FFFFFF" />
            <Stop offset="1" stopColor={isReject ? '#FCE4EC' : '#E3E5FF'} />
          </SvgLinearGradient>

          <SvgLinearGradient id="revTopWaveLeft" x1="0" y1="0" x2="0.95" y2="1">
            <Stop offset="0" stopColor={isReject ? '#FB7185' : '#3B82F6'} stopOpacity="0.68" />
            <Stop offset="0.52" stopColor={isReject ? '#FDA4AF' : '#7CB8FF'} stopOpacity="0.36" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </SvgLinearGradient>

          <SvgLinearGradient id="revTopWaveRight" x1="1" y1="0" x2="0.1" y2="1">
            <Stop offset="0" stopColor={isReject ? '#F472B6' : '#639BFF'} stopOpacity="0.58" />
            <Stop offset="0.55" stopColor={isReject ? '#FBCFE8' : '#A9CBFF'} stopOpacity="0.28" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </SvgLinearGradient>

          <SvgLinearGradient id="revSilkCenter" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.96" />
            <Stop offset="0.65" stopColor="#F8FAFF" stopOpacity="0.92" />
            <Stop offset="1" stopColor={isReject ? '#FFF1F2' : '#EEF4FF'} stopOpacity="0.72" />
          </SvgLinearGradient>

          <SvgLinearGradient id="revBottomLeft" x1="0" y1="1" x2="1" y2="0.2">
            <Stop offset="0" stopColor={isReject ? '#FB7185' : '#60A5FA'} stopOpacity="0.58" />
            <Stop offset="0.52" stopColor={isReject ? '#FECDD3' : '#93C5FD'} stopOpacity="0.26" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </SvgLinearGradient>

          <SvgLinearGradient id="revBottomRight" x1="1" y1="1" x2="0.15" y2="0.2">
            <Stop offset="0" stopColor={isReject ? '#E11D48' : '#7C69FF'} stopOpacity="0.52" />
            <Stop offset="0.52" stopColor={isReject ? '#FDA4AF' : '#A5B4FC'} stopOpacity="0.25" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </SvgLinearGradient>
        </Defs>

        {/* Luminous card base */}
        <Rect x="0" y="0" width="360" height="390" fill="url(#revCardBase)" />

        {/* Top-left & top-right glossy blue waves */}
        <Path
          d="M0,0 L248,0 C192,46 138,76 80,82 C44,86 18,98 0,118 Z"
          fill="url(#revTopWaveLeft)"
        />
        <Path
          d="M140,0 L360,0 L360,126 C312,92 268,94 218,110 C172,124 148,58 140,0 Z"
          fill="url(#revTopWaveRight)"
        />

        {/* Silky sweeping white center field */}
        <Path
          d="M0,104 C58,64 114,96 180,106 C248,116 300,72 360,102 L360,322 C302,354 244,376 180,374 C112,372 56,342 0,318 Z"
          fill="url(#revSilkCenter)"
        />

        {/* Delicate white top specular ribbon */}
        <Path
          d="M0,90 C68,64 122,116 186,114 C252,112 302,68 360,92"
          fill="none"
          stroke="rgba(255,255,255,0.82)"
          strokeWidth="2.4"
        />

        {/* Bottom soft sky-blue & lavender waves */}
        <Path
          d="M0,308 C64,344 134,372 216,374 C272,375 318,358 360,332 L360,390 L0,390 Z"
          fill="url(#revBottomLeft)"
        />
        <Path
          d="M126,390 C210,376 284,352 360,302 L360,390 Z"
          fill="url(#revBottomRight)"
        />
        <Path
          d="M0,342 C72,372 158,386 248,372 C298,364 334,344 360,324"
          fill="none"
          stroke="rgba(255,255,255,0.72)"
          strokeWidth="2"
        />
      </Svg>
    </View>
  );
}

function HeroCardShieldGraphic({ isReject }: { isReject: boolean }) {
  return (
    <Svg width={226} height={118} viewBox="0 0 226 118">
      <Defs>
        {/* Translucent circular halo orb behind the 3D card */}
        <RadialGradient id="orbGlow" cx="50%" cy="46%" r="50%">
          <Stop offset="0" stopColor={isReject ? '#FECDD3' : '#BFDBFE'} stopOpacity="0.88" />
          <Stop offset="0.58" stopColor={isReject ? '#FDA4AF' : '#60A5FA'} stopOpacity="0.46" />
          <Stop offset="0.88" stopColor={isReject ? '#F43F5E' : '#3B82F6'} stopOpacity="0.18" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>

        <SvgLinearGradient id="orbRim" x1="0.5" y1="0" x2="0.5" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <Stop offset="0.55" stopColor="#DBEAFE" stopOpacity="0.48" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0.06" />
        </SvgLinearGradient>

        {/* Glossy 3D royal blue credit card */}
        <SvgLinearGradient id="cardBodyGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4FA3FF" />
          <Stop offset="0.48" stopColor="#1D56F0" />
          <Stop offset="1" stopColor="#0C2FA3" />
        </SvgLinearGradient>

        <SvgLinearGradient id="cardGlossBand" x1="0" y1="0" x2="1" y2="0.5">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.45" />
          <Stop offset="0.55" stopColor="#93C5FD" stopOpacity="0.18" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>

        <SvgLinearGradient id="cardTopStripe" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#E0F2FE" stopOpacity="0.96" />
          <Stop offset="0.7" stopColor="#93C5FD" stopOpacity="0.92" />
          <Stop offset="1" stopColor="#60A5FA" stopOpacity="0.72" />
        </SvgLinearGradient>

        {/* Golden EMV chip */}
        <SvgLinearGradient id="goldChip" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FEF08A" />
          <Stop offset="0.55" stopColor="#FACC15" />
          <Stop offset="1" stopColor="#D97706" />
        </SvgLinearGradient>

        {/* 3D Emerald / Rose Shield */}
        <SvgLinearGradient id="shieldRimGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={isReject ? '#FECDD3' : '#A7F3D0'} />
          <Stop offset="0.5" stopColor={isReject ? '#FB7185' : '#34D399'} />
          <Stop offset="1" stopColor={isReject ? '#9F1239' : '#047857'} />
        </SvgLinearGradient>

        <SvgLinearGradient id="shieldFaceGrad" x1="0.15" y1="0" x2="0.88" y2="1">
          <Stop offset="0" stopColor={isReject ? '#FB7185' : '#4ADE80'} />
          <Stop offset="0.52" stopColor={isReject ? '#E11D48' : '#10B981'} />
          <Stop offset="1" stopColor={isReject ? '#9F1239' : '#047857'} />
        </SvgLinearGradient>

        <SvgLinearGradient id="shieldSheen" x1="0" y1="0" x2="0.4" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.62" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>

        {/* Orbit ring gradient */}
        <SvgLinearGradient id="orbitStroke" x1="0" y1="0.5" x2="1" y2="0.5">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.35" />
          <Stop offset="0.32" stopColor="#60A5FA" stopOpacity="0.92" />
          <Stop offset="0.68" stopColor="#FFFFFF" stopOpacity="0.98" />
          <Stop offset="1" stopColor="#93C5FD" stopOpacity="0.55" />
        </SvgLinearGradient>

        {/* Golden sparkle star */}
        <SvgLinearGradient id="sparkleGold" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FEF08A" />
          <Stop offset="1" stopColor="#F59E0B" />
        </SvgLinearGradient>
      </Defs>

      {/* Translucent spherical halo */}
      <Circle cx="113" cy="59" r="54" fill="url(#orbGlow)" />
      <Circle
        cx="113"
        cy="59"
        r="50.5"
        fill="rgba(255,255,255,0.18)"
        stroke="url(#orbRim)"
        strokeWidth="1.8"
      />

      {/* Back half of elliptical orbit swoosh */}
      <Path
        d="M52,70 C54,52 94,40 134,42 C164,44 182,53 180,64"
        fill="none"
        stroke="rgba(255,255,255,0.45)"
        strokeWidth="1.6"
      />

      {/* Soft ground shadow under card & shield */}
      <Ellipse cx="112" cy="96" rx="46" ry="8" fill="rgba(29, 78, 216, 0.18)" />

      {/* Tilted glossy royal-blue 3D payment card */}
      <G transform="rotate(-14 103 58)">
        {/* 3D bottom extrusion edge */}
        <Rect x="64" y="34" width="76" height="51" rx="10" fill="#0B2274" />
        {/* Main glossy card face */}
        <Rect
          x="63"
          y="31"
          width="76"
          height="50"
          rx="10"
          fill="url(#cardBodyGrad)"
          stroke="rgba(255,255,255,0.52)"
          strokeWidth="1.1"
        />
        {/* Diagonal glass reflection */}
        <Path
          d="M73,31 L129,31 C134.5,31 139,35.5 139,41 L139,50 L63,62 L63,41 C63,35.5 67.5,31 73,31 Z"
          fill="url(#cardGlossBand)"
        />
        {/* Bright icy top card stripe */}
        <Rect x="71" y="40" width="60" height="7.5" rx="3.75" fill="url(#cardTopStripe)" />

        {/* Golden EMV Chip */}
        <Rect
          x="72"
          y="53"
          width="15"
          height="12"
          rx="2.6"
          fill="url(#goldChip)"
          stroke="#FFFBEB"
          strokeWidth="0.6"
        />
        <Path
          d="M79.5,53 L79.5,65 M72,59 L87,59"
          stroke="rgba(146,64,14,0.55)"
          strokeWidth="0.9"
        />

        {/* Subtle embossed number lines */}
        <Rect x="72" y="70" width="24" height="3.2" rx="1.6" fill="rgba(191,219,254,0.82)" />
        <Rect x="100" y="70" width="14" height="3.2" rx="1.6" fill="rgba(191,219,254,0.55)" />
      </G>

      {/* Overlapping glossy 3D Shield Badge (bottom-right of card) */}
      <G transform="translate(112, 43)">
        {/* Ambient shadow behind shield */}
        <Path
          d="M25,4 L45,11 C46.8,11.6 48,13.3 48,15.2 L48,27.5 C48,41.2 38.2,50.8 26.2,55.8 C25.4,56.1 24.6,56.1 23.8,55.8 C11.8,50.8 2,41.2 2,27.5 L2,15.2 C2,13.3 3.2,11.6 5,11 Z"
          fill={isReject ? 'rgba(190,18,60,0.28)' : 'rgba(5,150,105,0.28)'}
          transform="translate(0, 3)"
        />
        {/* Outer bevel rim */}
        <Path
          d="M25,2 L46,9.5 C47.8,10.2 49,11.9 49,13.8 L49,26.5 C49,40.8 38.8,50.7 26.3,55.8 C25.5,56.1 24.5,56.1 23.7,55.8 C11.2,50.7 1,40.8 1,26.5 L1,13.8 C1,11.9 2.2,10.2 4,9.5 Z"
          fill="url(#shieldRimGrad)"
          stroke="rgba(255,255,255,0.88)"
          strokeWidth="1.2"
        />
        {/* Inner rich shield face */}
        <Path
          d="M25,5.2 L43.4,11.8 C44.8,12.3 45.8,13.6 45.8,15.1 L45.8,26.3 C45.8,38.7 36.9,47.5 26,52 C25.4,52.3 24.6,52.3 24,52 C13.1,47.5 4.2,38.7 4.2,26.3 L4.2,15.1 C4.2,13.6 5.2,12.3 6.6,11.8 Z"
          fill="url(#shieldFaceGrad)"
        />
        {/* Upper glass sheen highlight */}
        <Path
          d="M25,6.2 L42.5,12.4 C43.6,12.8 44.4,13.8 44.4,15 L44.4,21.5 C34,25.5 18,27 5.6,23.5 L5.6,15 C5.6,13.8 6.4,12.8 7.5,12.4 Z"
          fill="url(#shieldSheen)"
        />
        {/* Crisp white Checkmark (Approve) or X (Reject) */}
        {isReject ? (
          <Path
            d="M17.5,21 L32.5,36 M32.5,21 L17.5,36"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <Path
            d="M15.5,28.5 L22.2,35.2 L35.5,21.2"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </G>

      {/* Sweeping foreground white/sky-blue elliptical orbit swoosh */}
      <Path
        d="M52,70 C47,84 82,95 126,90 C158,86 184,74 180,62"
        fill="none"
        stroke="url(#orbitStroke)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* Bright white specular flare on the orbit ring */}
      <Circle cx="163" cy="80" r="4.8" fill="rgba(255,255,255,0.55)" />
      <Circle cx="163" cy="80" r="2.2" fill="#FFFFFF" />
      <Circle cx="65" cy="81" r="2.2" fill="rgba(255,255,255,0.88)" />

      {/* Golden 4-point sparkles */}
      <Path
        d="M46,45 L48.4,51.6 L55,54 L48.4,56.4 L46,63 L43.6,56.4 L37,54 L43.6,51.6 Z"
        fill="url(#sparkleGold)"
      />
      <Path
        d="M167,29 L168.7,33.8 L173.5,35.5 L168.7,37.2 L167,42 L165.3,37.2 L160.5,35.5 L165.3,33.8 Z"
        fill="url(#sparkleGold)"
      />
      <Circle cx="60" cy="40" r="1.8" fill="#FFFFFF" opacity="0.9" />
      <Circle cx="182" cy="48" r="1.6" fill="#FDE047" opacity="0.88" />
    </Svg>
  );
}

function DividerShieldBadge({ isReject }: { isReject: boolean }) {
  return (
    <Svg width={22} height={25} viewBox="0 0 22 25">
      <Defs>
        <SvgLinearGradient id="divShield" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={isReject ? '#FB7185' : '#2E7BFF'} />
          <Stop offset="1" stopColor={isReject ? '#BE123C' : '#1D4ED8'} />
        </SvgLinearGradient>
      </Defs>
      <Path
        d="M11,1.2 L20.2,4.5 C20.9,4.8 21.4,5.5 21.4,6.3 L21.4,12 C21.4,18 16.9,22.2 11.5,24.2 C11.2,24.3 10.8,24.3 10.5,24.2 C5.1,22.2 0.6,18 0.6,12 L0.6,6.3 C0.6,5.5 1.1,4.8 1.8,4.5 Z"
        fill="url(#divShield)"
      />
      {isReject ? (
        <Path
          d="M7.6,9.2 L14.4,16 M14.4,9.2 L7.6,16"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <Path
          d="M6.8,12.6 L9.8,15.6 L15.4,9.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

export default function AdminPaymentReviewModal({
  visible,
  payload,
  submitting = false,
  onCancel,
  onConfirm,
}: Props) {
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.88)).current;
  const cardTranslateY = useRef(new Animated.Value(20)).current;
  const emblemScale = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    if (!visible) return;
    backdropOpacity.setValue(0);
    cardScale.setValue(0.88);
    cardTranslateY.setValue(20);
    emblemScale.setValue(0.6);

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.spring(cardScale, {
        toValue: 1,
        tension: 78,
        friction: 9,
        useNativeDriver: true,
      }),
      Animated.spring(cardTranslateY, {
        toValue: 0,
        tension: 78,
        friction: 9,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(55),
        Animated.spring(emblemScale, {
          toValue: 1,
          tension: 92,
          friction: 7,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [visible, backdropOpacity, cardScale, cardTranslateY, emblemScale]);

  const handleDismiss = () => {
    if (submitting) return;
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(cardScale, {
        toValue: 0.92,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onCancel();
    });
  };

  if (!payload) return null;

  const isReject = payload.decision === 'rejected';
  const amountText = formatRupees(payload.amount);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <Animated.View style={[styles.overlayRoot, { opacity: backdropOpacity }]}>
        {Platform.OS === 'web' ? (
          <View style={styles.webBackdrop} />
        ) : (
          <BlurView
            intensity={28}
            tint="dark"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
        )}
        <Pressable
          style={styles.dimLayer}
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close payment confirmation popup"
        />

        <Animated.View
          style={[
            styles.cardStage,
            {
              transform: [{ scale: cardScale }, { translateY: cardTranslateY }],
            },
          ]}
        >
          {/* Floating 3D payment card & shield emblem overlapping the top card edge */}
          <Animated.View
            pointerEvents="none"
            style={[styles.floatingEmblem, { transform: [{ scale: emblemScale }] }]}
          >
            <HeroCardShieldGraphic isReject={isReject} />
          </Animated.View>

          <View
            style={[
              styles.cardOuter,
              { shadowColor: isReject ? '#BE123C' : '#1D4ED8' },
            ]}
          >
            <View style={styles.cardInner}>
              <CardGlossyBackdrop isReject={isReject} />

              {/* Top-right circular slate-blue close button */}
              <TouchableOpacity
                style={[styles.closeBtn, submitting && { opacity: 0.5 }]}
                onPress={handleDismiss}
                disabled={submitting}
                activeOpacity={0.78}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close popup"
              >
                <Feather name="x" size={17} color="#FFFFFF" />
              </TouchableOpacity>

              {/* Bold deep-navy title */}
              <Text style={styles.title}>
                {isReject ? 'Reject Payment Submission?' : 'Approve & Credit Fee?'}
              </Text>

              {/* Rich confirmation message with rounded light-blue UTR pill */}
              <View style={styles.messageBlock}>
                <View style={styles.utrInlineRow}>
                  <Text style={styles.bodyText}>
                    {isReject ? 'Reject UTR ' : 'Confirm UTR '}
                  </Text>
                  <View style={[styles.utrPill, isReject && styles.utrPillReject]}>
                    <Text
                      style={[styles.utrPillText, isReject && styles.utrPillTextReject]}
                      numberOfLines={1}
                    >
                      “{payload.transactionId}”
                    </Text>
                  </View>
                  <Text style={styles.bodyText}> for</Text>
                </View>

                <Text style={styles.bodyParagraph}>
                  <Text style={styles.studentNameBold}>{payload.studentName}</Text>
                  {' ('}
                  <Text style={isReject ? styles.amountRejectHighlight : styles.amountHighlight}>
                    {amountText} – {payload.feeTypeName}
                  </Text>
                  {')? '}
                  {isReject
                    ? 'No fee will be credited and the student will be notified.'
                    : 'This will immediately create an official fee receipt and update their dues.'}
                </Text>

                {payload.remarks ? (
                  <View style={styles.remarksBadge}>
                    <Feather name="message-square" size={12} color="#475569" />
                    <Text style={styles.remarksText} numberOfLines={2}>
                      Note: {payload.remarks}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Soft horizontal divider with centered shield badge */}
              <View style={styles.dividerRow}>
                <View style={[styles.dividerLine, isReject && styles.dividerLineReject]} />
                <View style={styles.dividerIconWrap}>
                  <DividerShieldBadge isReject={isReject} />
                </View>
                <View style={[styles.dividerLine, isReject && styles.dividerLineReject]} />
              </View>

              {/* Dual pill action buttons */}
              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={styles.cancelWrap}
                  onPress={handleDismiss}
                  disabled={submitting}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                >
                  <LinearGradient
                    colors={['rgba(255,255,255,0.92)', 'rgba(227,235,255,0.92)']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={[styles.cancelPill, isReject && styles.cancelPillReject]}
                  >
                    <Feather name="x-circle" size={19} color="#0E1A3D" />
                    <Text style={styles.cancelText}>Cancel</Text>
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.confirmShadowWrap,
                    { shadowColor: isReject ? '#E11D48' : '#2546F0' },
                    submitting && { opacity: 0.88 },
                  ]}
                  onPress={onConfirm}
                  disabled={submitting}
                  activeOpacity={0.86}
                  accessibilityRole="button"
                  accessibilityLabel={isReject ? 'Reject Payment' : 'Approve and Credit'}
                >
                  <LinearGradient
                    colors={
                      isReject
                        ? ['#F43F5E', '#E11D48', '#BE123C']
                        : ['#0074FF', '#2445F2', '#5F1CE5']
                    }
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.confirmPill}
                  >
                    {submitting ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.confirmText} numberOfLines={1}>
                          {isReject ? 'Rejecting...' : 'Approving...'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <View style={styles.confirmIconCircle}>
                          <Feather
                            name={isReject ? 'x' : 'check'}
                            size={14}
                            color={isReject ? '#E11D48' : '#1D4ED8'}
                          />
                        </View>
                        <Text
                          style={styles.confirmText}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.82}
                        >
                          {isReject ? 'Reject Payment' : 'Approve & Credit'}
                        </Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  webBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
  },
  dimLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.36)',
  },
  cardStage: {
    width: '100%',
    maxWidth: 378,
    paddingTop: 40,
    alignItems: 'center',
  },
  floatingEmblem: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    zIndex: 8,
    elevation: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardOuter: {
    width: '100%',
    borderRadius: 28,
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.34,
    shadowRadius: 28,
    elevation: 20,
  },
  cardInner: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1.75,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    paddingTop: 78,
    paddingBottom: 22,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: '#F6FAFF',
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(84, 111, 166, 0.72)',
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    zIndex: 6,
  },
  title: {
    fontSize: 23.5,
    fontWeight: '800',
    color: '#0A122E',
    textAlign: 'center',
    letterSpacing: -0.45,
    marginBottom: 14,
    paddingHorizontal: 6,
  },
  messageBlock: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  utrInlineRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    marginBottom: 3,
  },
  utrPill: {
    backgroundColor: '#DAE9FF',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.55)',
    maxWidth: '72%',
  },
  utrPillReject: {
    backgroundColor: '#FFE4E6',
    borderColor: 'rgba(253, 164, 175, 0.65)',
  },
  utrPillText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0D1B44',
    letterSpacing: 0.2,
  },
  utrPillTextReject: {
    color: '#9F1239',
  },
  bodyText: {
    fontSize: 15.5,
    lineHeight: 24,
    color: '#1E293B',
    fontWeight: '500',
  },
  bodyParagraph: {
    fontSize: 15.5,
    lineHeight: 24.5,
    color: '#1E293B',
    fontWeight: '500',
    textAlign: 'center',
  },
  studentNameBold: {
    fontWeight: '800',
    color: '#0A122E',
  },
  amountHighlight: {
    fontWeight: '800',
    color: '#1A49D8',
  },
  amountRejectHighlight: {
    fontWeight: '800',
    color: '#BE123C',
  },
  remarksBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(226, 236, 255, 0.7)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
  },
  remarksText: {
    fontSize: 12.5,
    color: '#334155',
    fontWeight: '600',
    flexShrink: 1,
  },
  dividerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 18,
    paddingHorizontal: 4,
  },
  dividerLine: {
    flex: 1,
    height: 1.2,
    backgroundColor: 'rgba(147, 179, 240, 0.45)',
  },
  dividerLineReject: {
    backgroundColor: 'rgba(251, 113, 133, 0.35)',
  },
  dividerIconWrap: {
    marginHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  cancelWrap: {
    flex: 0.86,
    borderRadius: 999,
  },
  cancelPill: {
    height: 49,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
    borderWidth: 1.4,
    borderColor: '#9BB5F4',
  },
  cancelPillReject: {
    borderColor: '#FDA4AF',
  },
  cancelText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#0D173A',
  },
  confirmShadowWrap: {
    flex: 1.26,
    borderRadius: 999,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.38,
    shadowRadius: 14,
    elevation: 10,
  },
  confirmPill: {
    height: 49,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.4)',
  },
  confirmIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.15,
    flexShrink: 1,
  },
});
