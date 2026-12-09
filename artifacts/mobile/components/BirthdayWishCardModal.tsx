import React, { useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Student } from '@/context/AppContext';
import {
  buildBirthdayWishMessage,
  sendBirthdayCardWhatsApp,
  shareBirthdayCardImage,
} from '@/utils/reminder';

const BIRTHDAY_CARD_BG = require('@/assets/images/birthday-card-template.jpg');

export default function BirthdayWishCardModal({
  student,
  onClose,
}: {
  student: Student | null;
  onClose: () => void;
}) {
  const cardRef = useRef<View>(null);
  const [cardWidth, setCardWidth] = useState(340);
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);

  const handleSendWhatsApp = async () => {
    if (!student || sendingWhatsApp) return;
    setSendingWhatsApp(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      const message = buildBirthdayWishMessage(student);
      await sendBirthdayCardWhatsApp(cardRef, student, message);
      onClose();
    } catch (err: any) {
      Alert.alert('WhatsApp Error', err?.message ?? 'Could not open WhatsApp. Please try again.');
    } finally {
      setSendingWhatsApp(false);
    }
  };

  const handleShareCardImage = async () => {
    if (!student || sharingImage) return;
    setSharingImage(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      await shareBirthdayCardImage(cardRef, student);
    } catch (err: any) {
      Alert.alert('Sharing Error', err?.message ?? 'Could not share the birthday card image.');
    } finally {
      setSharingImage(false);
    }
  };

  // Scale the ribbon greeting font proportionally to the square card width so
  // it fits cleanly inside the pink ribbon across all phone & tablet widths.
  const ribbonFontSize = Math.max(12, Math.round(cardWidth * 0.056));

  return (
    <Modal
      visible={!!student}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View style={s.overlay}>
        <View style={s.container}>
          {student && (
            <>
              <View
                ref={cardRef}
                collapsable={false}
                nativeID="birthday-card-capture"
                style={s.cardFrame}
                onLayout={e => {
                  const w = e.nativeEvent.layout.width;
                  if (w > 0 && Math.abs(w - cardWidth) > 2) setCardWidth(w);
                }}
              >
                <Image
                  source={BIRTHDAY_CARD_BG}
                  style={s.cardImage}
                  resizeMode="cover"
                />
                <View style={s.ribbonNameBox} pointerEvents="none">
                  <Text
                    style={[s.ribbonNameText, { fontSize: ribbonFontSize }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.48}
                  >
                    Dear {student.name},
                  </Text>
                </View>
              </View>

              <View style={s.actions}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={sendingWhatsApp}
                  onPress={handleSendWhatsApp}
                  style={s.whatsappBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Send birthday wish to ${student.name} on WhatsApp`}
                >
                  <LinearGradient
                    colors={['#128C7E', '#25D366']}
                    style={s.whatsappGrad}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                  >
                    <Feather name="message-circle" size={20} color="#FFFFFF" />
                    <Text style={s.whatsappTxt}>
                      {sendingWhatsApp ? 'Opening WhatsApp…' : 'Send on WhatsApp'}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.82}
                  disabled={sharingImage}
                  onPress={handleShareCardImage}
                  style={s.shareImgBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Share birthday card image"
                >
                  <Feather name="image" size={16} color="#FFFFFF" />
                  <Text style={s.shareImgTxt}>
                    {sharingImage ? 'Preparing Card…' : 'Share Card Image'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={s.closeBtn}
                  onPress={onClose}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Close birthday card"
                >
                  <Feather name="x" size={16} color="rgba(255,255,255,0.72)" />
                  <Text style={s.closeTxt}>Close</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(10, 12, 28, 0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  container: {
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
  },
  cardFrame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#FFF0F7',
    borderWidth: 2,
    borderColor: 'rgba(255, 224, 150, 0.85)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
    elevation: 12,
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  ribbonNameBox: {
    position: 'absolute',
    left: '53.5%',
    top: '31.3%',
    width: '35%',
    height: '6.8%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  ribbonNameText: {
    color: '#0A1468',
    fontWeight: '800',
    fontStyle: 'italic',
    textAlign: 'center',
    includeFontPadding: false,
    letterSpacing: -0.2,
  },
  actions: {
    width: '100%',
    marginTop: 14,
    gap: 9,
  },
  whatsappBtn: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#25D366',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  whatsappGrad: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingVertical: 14,
  },
  whatsappTxt: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  shareImgBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  shareImgTxt: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  closeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  closeTxt: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 14,
    fontWeight: '600',
  },
});
