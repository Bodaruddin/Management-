import React, { useEffect, useRef } from 'react';
import {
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

export interface PaymentFeedbackPayload {
  title: string;
  amountLabel: string;
  prefixText: string;
  suffixText: string;
  buttonLabel?: string;
}

interface Props {
  visible: boolean;
  payload: PaymentFeedbackPayload | null;
  onDismiss: () => void;
}

function CardWaveDecor() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 360 440"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
      <Defs>
        <SvgLinearGradient id="bgBase" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#D8E9FF" />
          <Stop offset="0.34" stopColor="#F5F9FF" />
          <Stop offset="0.68" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#E6E1FF" />
        </SvgLinearGradient>
        <SvgLinearGradient id="topWaveLeft" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#7BB8FF" stopOpacity="0.58" />
          <Stop offset="0.55" stopColor="#A9D2FF" stopOpacity="0.28" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="topWaveRight" x1="1" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#A5B8FF" stopOpacity="0.48" />
          <Stop offset="0.6" stopColor="#C9D8FF" stopOpacity="0.22" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="bottomWaveLeft" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor="#4FA4FF" stopOpacity="0.72" />
          <Stop offset="0.45" stopColor="#8EC5FF" stopOpacity="0.35" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="bottomWaveRight" x1="1" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor="#8B5CF6" stopOpacity="0.62" />
          <Stop offset="0.48" stopColor="#A5B4FC" stopOpacity="0.34" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="whiteSilk" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.96" />
          <Stop offset="1" stopColor="#F7FAFF" stopOpacity="0.88" />
        </SvgLinearGradient>
      </Defs>

      {/* Luminous base */}
      <Rect x="0" y="0" width="360" height="440" fill="url(#bgBase)" />

      {/* Top silky flowing ribbons */}
      <Path
        d="M0,0 L360,0 L360,118 C295,78 242,126 178,108 C110,88 52,58 0,104 Z"
        fill="url(#topWaveLeft)"
      />
      <Path
        d="M115,0 L360,0 L360,136 C312,96 266,112 214,132 C164,150 132,74 115,0 Z"
        fill="url(#topWaveRight)"
      />
      <Path
        d="M0,122 C66,76 128,118 192,118 C258,118 308,82 360,114 L360,368 C298,396 246,422 180,418 C114,414 58,368 0,342 Z"
        fill="url(#whiteSilk)"
      />
      <Path
        d="M0,88 C62,64 112,114 176,120 C248,126 300,66 360,94"
        fill="none"
        stroke="rgba(255,255,255,0.75)"
        strokeWidth="2.5"
      />

      {/* Bottom blue-to-violet glossy ribbons */}
      <Path
        d="M0,336 C64,364 118,410 194,416 C254,420 310,398 360,378 L360,440 L0,440 Z"
        fill="url(#bottomWaveLeft)"
      />
      <Path
        d="M110,440 C196,424 276,396 360,330 L360,440 Z"
        fill="url(#bottomWaveRight)"
      />
      <Path
        d="M0,382 C72,414 156,432 246,418 C298,410 334,386 360,362"
        fill="none"
        stroke="rgba(255,255,255,0.7)"
        strokeWidth="2"
      />
      </Svg>
    </View>
  );
}

function SuccessMedallionGraphic() {
  return (
    <Svg width={216} height={116} viewBox="0 0 216 116">
      <Defs>
        <RadialGradient id="emeraldGlow" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#22C55E" stopOpacity="0.52" />
          <Stop offset="0.55" stopColor="#34D399" stopOpacity="0.24" />
          <Stop offset="1" stopColor="#34D399" stopOpacity="0" />
        </RadialGradient>
        <SvgLinearGradient id="medallionOuter" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#86EFAC" />
          <Stop offset="0.5" stopColor="#22C55E" />
          <Stop offset="1" stopColor="#059669" />
        </SvgLinearGradient>
        <SvgLinearGradient id="medallionCore" x1="0.2" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor="#4ADE80" />
          <Stop offset="0.45" stopColor="#16A34A" />
          <Stop offset="1" stopColor="#047857" />
        </SvgLinearGradient>
        <SvgLinearGradient id="medallionSheen" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.68" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="goldStar" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FDE047" />
          <Stop offset="1" stopColor="#F59E0B" />
        </SvgLinearGradient>
      </Defs>

      {/* Soft ambient emerald glow */}
      <Circle cx="108" cy="58" r="56" fill="url(#emeraldGlow)" />

      {/* Celebratory confetti dashes */}
      <Rect
        x="48"
        y="25"
        width="18"
        height="6"
        rx="3"
        fill="#22C55E"
        transform="rotate(44 57 28)"
      />
      <Rect
        x="38"
        y="43"
        width="17"
        height="5.5"
        rx="2.75"
        fill="#2563EB"
        transform="rotate(20 46.5 45.75)"
      />
      <Rect
        x="150"
        y="25"
        width="18"
        height="6"
        rx="3"
        fill="#22C55E"
        transform="rotate(-44 159 28)"
      />
      <Rect
        x="160"
        y="43"
        width="17"
        height="5.5"
        rx="2.75"
        fill="#2563EB"
        transform="rotate(-20 168.5 45.75)"
      />

      {/* Golden 4-point sparkles */}
      <Path
        d="M36 58 L39.2 66.8 L48 70 L39.2 73.2 L36 82 L32.8 73.2 L24 70 L32.8 66.8 Z"
        fill="url(#goldStar)"
      />
      <Path
        d="M188 34 L190 39.5 L195.5 41.5 L190 43.5 L188 49 L186 43.5 L180.5 41.5 L186 39.5 Z"
        fill="url(#goldStar)"
      />
      <Path
        d="M174 68 L176.6 75.2 L183.8 77.8 L176.6 80.4 L174 87.6 L171.4 80.4 L164.2 77.8 L171.4 75.2 Z"
        fill="url(#goldStar)"
      />

      {/* Micro sparkle dots */}
      <Circle cx="72" cy="18" r="2.2" fill="#86EFAC" opacity="0.9" />
      <Circle cx="145" cy="18" r="2" fill="#60A5FA" opacity="0.9" />
      <Circle cx="52" cy="84" r="2" fill="#FDE047" opacity="0.85" />
      <Circle cx="163" cy="58" r="1.8" fill="#A7F3D0" opacity="0.9" />

      {/* Outer glossy emerald rim */}
      <Circle cx="108" cy="58" r="40" fill="url(#medallionOuter)" />
      {/* Inner recessed white highlight ring */}
      <Circle
        cx="108"
        cy="58"
        r="35.5"
        fill="url(#medallionCore)"
        stroke="rgba(255,255,255,0.62)"
        strokeWidth="2.2"
      />
      {/* Top glossy glass sheen */}
      <Ellipse cx="108" cy="39" rx="26" ry="14" fill="url(#medallionSheen)" />

      {/* Crisp bold white checkmark */}
      <Path
        d="M91 58.5 L103 70.5 L127 45.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function PaymentCardBadgeIcon() {
  return (
    <Svg width={56} height={48} viewBox="0 0 56 48">
      <Defs>
        <SvgLinearGradient id="blueCard" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3B82F6" />
          <Stop offset="0.55" stopColor="#2563EB" />
          <Stop offset="1" stopColor="#1D4ED8" />
        </SvgLinearGradient>
        <SvgLinearGradient id="cardGloss" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.45" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </SvgLinearGradient>
        <SvgLinearGradient id="miniGreen" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4ADE80" />
          <Stop offset="1" stopColor="#16A34A" />
        </SvgLinearGradient>
      </Defs>

      {/* Tilted glossy payment card */}
      <G transform="rotate(-7 24 22)">
        <Rect x="4" y="8" width="40" height="27" rx="6.5" fill="url(#blueCard)" />
        <Rect x="4" y="8" width="40" height="12" rx="6.5" fill="url(#cardGloss)" />
        {/* White stripe & card detail lines */}
        <Rect x="4" y="15" width="40" height="4.5" fill="rgba(255,255,255,0.88)" />
        <Rect x="9" y="23.5" width="11" height="3.2" rx="1.6" fill="rgba(255,255,255,0.92)" />
        <Rect x="9" y="28.5" width="7" height="2.4" rx="1.2" fill="rgba(255,255,255,0.65)" />
      </G>

      {/* Overlapping emerald checkmark badge */}
      <Circle cx="41" cy="34" r="11" fill="#FFFFFF" />
      <Circle cx="41" cy="34" r="9.2" fill="url(#miniGreen)" />
      <Path
        d="M36.8 34.2 L39.7 37.1 L45.5 31.2"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function PaymentVerificationModal({ visible, payload, onDismiss }: Props) {
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.86)).current;
  const cardTranslateY = useRef(new Animated.Value(22)).current;
  const badgeScale = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    if (!visible) return;
    backdropOpacity.setValue(0);
    cardScale.setValue(0.86);
    cardTranslateY.setValue(22);
    badgeScale.setValue(0.45);

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.spring(cardScale, {
        toValue: 1,
        tension: 76,
        friction: 9,
        useNativeDriver: true,
      }),
      Animated.spring(cardTranslateY, {
        toValue: 0,
        tension: 76,
        friction: 9,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(70),
        Animated.spring(badgeScale, {
          toValue: 1,
          tension: 95,
          friction: 7,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [visible, backdropOpacity, cardScale, cardTranslateY, badgeScale]);

  const handleClose = () => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(cardScale, {
        toValue: 0.92,
        duration: 150,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onDismiss();
    });
  };

  if (!payload) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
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
        <Pressable style={styles.dimLayer} onPress={handleClose} accessibilityRole="button" accessibilityLabel="Dismiss popup" />

        <Animated.View
          style={[
            styles.cardOuter,
            {
              transform: [{ scale: cardScale }, { translateY: cardTranslateY }],
            },
          ]}
        >
          <View style={styles.cardInner}>
            <CardWaveDecor />

            {/* Top-right frosted close button */}
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={handleClose}
              activeOpacity={0.78}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Feather name="x" size={19} color="#4A5582" />
            </TouchableOpacity>

            {/* Top celebratory green medallion */}
            <Animated.View style={[styles.medallionWrap, { transform: [{ scale: badgeScale }] }]}>
              <SuccessMedallionGraphic />
            </Animated.View>

            {/* Bold deep-navy headline */}
            <Text style={styles.title}>{payload.title}</Text>

            {/* Frosted icy-blue inset details box */}
            <LinearGradient
              colors={['rgba(235,244,255,0.95)', 'rgba(224,236,255,0.95)', 'rgba(217,231,255,0.95)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.detailCard}
            >
              <View style={styles.detailIconCol}>
                <PaymentCardBadgeIcon />
              </View>
              <View style={styles.detailDivider} />
              <Text style={styles.detailText}>
                {payload.prefixText}
                <Text style={styles.detailAmount}>{payload.amountLabel}</Text>
                {payload.suffixText}
              </Text>
            </LinearGradient>

            {/* Vibrant royal-blue to violet pill CTA */}
            <TouchableOpacity
              style={styles.ctaShadowWrap}
              onPress={handleClose}
              activeOpacity={0.86}
              accessibilityRole="button"
              accessibilityLabel={payload.buttonLabel || 'OK'}
            >
              <LinearGradient
                colors={['#0052F5', '#2E4BFF', '#6D28F9', '#8E24F5']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.ctaPill}
              >
                <Text style={styles.ctaText}>{payload.buttonLabel || 'OK'}</Text>
                <View style={styles.ctaArrowWrap}>
                  <Feather name="arrow-right" size={20} color="#FFFFFF" />
                </View>
              </LinearGradient>
            </TouchableOpacity>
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
    paddingHorizontal: 22,
  },
  webBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
  },
  dimLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.36)',
  },
  cardOuter: {
    width: '100%',
    maxWidth: 374,
    borderRadius: 30,
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.3,
    shadowRadius: 30,
    elevation: 20,
  },
  cardInner: {
    borderRadius: 30,
    overflow: 'hidden',
    borderWidth: 1.75,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    paddingTop: 10,
    paddingBottom: 24,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: '#F6FAFF',
  },
  closeBtn: {
    position: 'absolute',
    top: 15,
    right: 15,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
    borderWidth: 1.25,
    borderColor: 'rgba(255, 255, 255, 0.88)',
    zIndex: 4,
  },
  medallionWrap: {
    marginTop: 2,
    marginBottom: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 23,
    fontWeight: '800',
    color: '#0C1844',
    textAlign: 'center',
    letterSpacing: -0.4,
    marginTop: 2,
    marginBottom: 18,
    paddingHorizontal: 8,
  },
  detailCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1.35,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    paddingVertical: 16,
    paddingHorizontal: 14,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  detailIconCol: {
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailDivider: {
    width: 1.2,
    alignSelf: 'stretch',
    marginVertical: 4,
    marginHorizontal: 13,
    backgroundColor: 'rgba(99, 132, 204, 0.30)',
  },
  detailText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22.5,
    color: '#111C44',
    fontWeight: '500',
  },
  detailAmount: {
    color: '#0057FF',
    fontWeight: '800',
    fontSize: 16,
  },
  ctaShadowWrap: {
    width: '84%',
    marginTop: 22,
    borderRadius: 999,
    shadowColor: '#3B3BFF',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.36,
    shadowRadius: 16,
    elevation: 10,
  },
  ctaPill: {
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.25,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    flexDirection: 'row',
  },
  ctaText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  ctaArrowWrap: {
    position: 'absolute',
    right: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
