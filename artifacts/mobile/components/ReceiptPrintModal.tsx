import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { DocumentBranding, FeeRecord, SalaryRecord, Student, Teacher } from '@/context/AppContext';
import {
  BluetoothPrintMode,
  printFeeReceiptWithOptions,
  printSalaryReceiptWithOptions,
  RECEIPT_PAPER_OPTIONS,
  ReceiptPaperSize,
  ReceiptPrinterType,
} from '@/utils/receipt';
import {
  getPairedBluetoothPrinters,
  isNativeBluetoothPrinterAvailable,
  openDeviceBluetoothSettings,
  PairedBluetoothDevice,
} from '@/utils/bluetoothPrinter';

const PREFS_KEY = '@receipt_print_prefs_v1';

interface SavedPrintPrefs {
  paperSize: ReceiptPaperSize;
  printerType: ReceiptPrinterType;
  bluetoothMode: BluetoothPrintMode;
  bluetoothAddress?: string;
  bluetoothName?: string;
}

interface ReceiptPrintModalProps {
  visible: boolean;
  record?: FeeRecord | null;
  student?: Student;
  salaryRecord?: SalaryRecord | null;
  teacher?: Teacher;
  branding?: DocumentBranding;
  onClose: () => void;
}

const BLUETOOTH_MODES: { id: BluetoothPrintMode; label: string; hint: string }[] = [
  {
    id: 'direct_bt',
    label: 'Direct BT',
    hint: 'Print directly to your paired 58mm/80mm Bluetooth printer (no extra app needed)',
  },
  {
    id: 'app_pdf',
    label: 'BT Print App',
    hint: 'Send sized PDF to Bluetooth Print / Thermer / NokoPrint',
  },
  {
    id: 'rawbt_escpos',
    label: 'RawBT',
    hint: 'Send ESC/POS commands through RawBT driver app',
  },
];

type BtStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'permission_denied'
  | 'bluetooth_off'
  | 'native_unavailable'
  | 'error';

export default function ReceiptPrintModal({
  visible,
  record = null,
  student,
  salaryRecord = null,
  teacher,
  branding,
  onClose,
}: ReceiptPrintModalProps) {
  const colors = useColors();
  const [printerType, setPrinterType] = useState<ReceiptPrinterType>('wifi');
  const [paperSize, setPaperSize] = useState<ReceiptPaperSize>('a4');
  const [bluetoothMode, setBluetoothMode] = useState<BluetoothPrintMode>('direct_bt');
  const [selectedBtAddress, setSelectedBtAddress] = useState<string>('');
  const [selectedBtName, setSelectedBtName] = useState<string>('');
  const [pairedDevices, setPairedDevices] = useState<PairedBluetoothDevice[]>([]);
  const [btStatus, setBtStatus] = useState<BtStatus>('idle');
  const [btErrorMsg, setBtErrorMsg] = useState<string>('');
  const [isPrinting, setIsPrinting] = useState(false);

  const persistPrefs = useCallback((next: SavedPrintPrefs) => {
    AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(PREFS_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as Partial<SavedPrintPrefs>;
        if (parsed.paperSize && ['58mm', '80mm', 'a5', 'a4'].includes(parsed.paperSize)) {
          setPaperSize(parsed.paperSize);
        }
        if (parsed.printerType === 'wifi' || parsed.printerType === 'bluetooth') {
          setPrinterType(parsed.printerType);
        }
        if (
          parsed.bluetoothMode === 'direct_bt' ||
          parsed.bluetoothMode === 'app_pdf' ||
          parsed.bluetoothMode === 'rawbt_escpos'
        ) {
          setBluetoothMode(parsed.bluetoothMode);
        } else if (parsed.bluetoothMode === 'system_print') {
          // Migrate old broken System Service choice to Direct Bluetooth
          setBluetoothMode('direct_bt');
        }
        if (typeof parsed.bluetoothAddress === 'string' && parsed.bluetoothAddress) {
          setSelectedBtAddress(parsed.bluetoothAddress);
        }
        if (typeof parsed.bluetoothName === 'string' && parsed.bluetoothName) {
          setSelectedBtName(parsed.bluetoothName);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const loadPairedPrinters = useCallback(async () => {
    if (Platform.OS !== 'android' || !isNativeBluetoothPrinterAvailable()) {
      setBtStatus('native_unavailable');
      setPairedDevices([]);
      return;
    }

    setBtStatus('loading');
    setBtErrorMsg('');
    try {
      const list = await getPairedBluetoothPrinters();
      setPairedDevices(list);
      setBtStatus('ready');

      if (list.length > 0) {
        setSelectedBtAddress((prevAddr) => {
          const stillExists = list.find((d) => d.address === prevAddr);
          if (stillExists) {
            setSelectedBtName(stillExists.name);
            return prevAddr;
          }
          const preferred = list.find((d) => d.isPrinterLikely) ?? list[0];
          setSelectedBtName(preferred.name);
          persistPrefs({
            paperSize,
            printerType,
            bluetoothMode,
            bluetoothAddress: preferred.address,
            bluetoothName: preferred.name,
          });
          return preferred.address;
        });
      }
    } catch (err: any) {
      const code = String(err?.code || err?.message || '');
      if (code.includes('PERMISSION_DENIED')) {
        setBtStatus('permission_denied');
      } else if (code.includes('BLUETOOTH_OFF')) {
        setBtStatus('bluetooth_off');
      } else if (code.includes('NATIVE_UNAVAILABLE')) {
        setBtStatus('native_unavailable');
      } else {
        setBtStatus('error');
        setBtErrorMsg(err?.message || 'Could not load paired Bluetooth printers.');
      }
      setPairedDevices([]);
    }
  }, [bluetoothMode, paperSize, persistPrefs, printerType]);

  const hasTarget = Boolean(record || salaryRecord);
  const isSalary = Boolean(salaryRecord && !record);

  useEffect(() => {
    if (visible && hasTarget && printerType === 'bluetooth' && bluetoothMode === 'direct_bt') {
      void loadPairedPrinters();
    }
  }, [visible, hasTarget, printerType, bluetoothMode, loadPairedPrinters]);

  const selectPrinterType = (nextType: ReceiptPrinterType) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    setPrinterType(nextType);
    let nextSize = paperSize;
    if (nextType === 'bluetooth' && (paperSize === 'a4' || paperSize === 'a5')) {
      nextSize = '58mm';
      setPaperSize(nextSize);
    } else if (nextType === 'wifi' && paperSize === '58mm') {
      nextSize = 'a4';
      setPaperSize(nextSize);
    }
    persistPrefs({
      paperSize: nextSize,
      printerType: nextType,
      bluetoothMode,
      bluetoothAddress: selectedBtAddress || undefined,
      bluetoothName: selectedBtName || undefined,
    });
  };

  const selectPaperSize = (nextSize: ReceiptPaperSize) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    setPaperSize(nextSize);
    persistPrefs({
      paperSize: nextSize,
      printerType,
      bluetoothMode,
      bluetoothAddress: selectedBtAddress || undefined,
      bluetoothName: selectedBtName || undefined,
    });
  };

  const selectBluetoothMode = (nextMode: BluetoothPrintMode) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    setBluetoothMode(nextMode);
    persistPrefs({
      paperSize,
      printerType,
      bluetoothMode: nextMode,
      bluetoothAddress: selectedBtAddress || undefined,
      bluetoothName: selectedBtName || undefined,
    });
  };

  const selectBluetoothDevice = (device: PairedBluetoothDevice) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    setSelectedBtAddress(device.address);
    setSelectedBtName(device.name);
    persistPrefs({
      paperSize,
      printerType,
      bluetoothMode,
      bluetoothAddress: device.address,
      bluetoothName: device.name,
    });
  };

  const handlePrint = async (action: 'print' | 'share_pdf') => {
    if (!hasTarget || isPrinting) return;

    if (
      action === 'print' &&
      printerType === 'bluetooth' &&
      bluetoothMode === 'direct_bt' &&
      !selectedBtAddress
    ) {
      if (btStatus === 'native_unavailable') {
        selectBluetoothMode('app_pdf');
        return;
      }
      void loadPairedPrinters();
      return;
    }

    setIsPrinting(true);
    try {
      const printOptions = {
        paperSize,
        printerType,
        bluetoothMode,
        bluetoothAddress: selectedBtAddress || undefined,
        bluetoothName: selectedBtName || undefined,
        action,
      };
      if (salaryRecord && !record) {
        await printSalaryReceiptWithOptions(salaryRecord, printOptions, teacher, branding);
      } else if (record) {
        await printFeeReceiptWithOptions(record, printOptions, student, branding);
      }
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
      onClose();
    } catch {
      // Keep modal open so user can retry, pick another printer, or switch print mode
    } finally {
      setIsPrinting(false);
    }
  };

  const selectedPaper =
    RECEIPT_PAPER_OPTIONS.find((opt) => opt.id === paperSize) ?? RECEIPT_PAPER_OPTIONS[3];

  const isDirectBtMissingPrinter =
    printerType === 'bluetooth' && bluetoothMode === 'direct_bt' && !selectedBtAddress;

  const primaryButtonLabel = (() => {
    if (isPrinting) {
      return printerType === 'bluetooth' && bluetoothMode === 'direct_bt'
        ? 'Printing to Bluetooth...'
        : 'Preparing Receipt...';
    }
    if (printerType === 'wifi') {
      return `Print Wi-Fi (${selectedPaper.shortLabel})`;
    }
    if (bluetoothMode === 'direct_bt') {
      if (selectedBtName) {
        const shortName =
          selectedBtName.length > 16 ? `${selectedBtName.slice(0, 15)}…` : selectedBtName;
        return `Print to ${shortName} (${selectedPaper.shortLabel})`;
      }
      return btStatus === 'native_unavailable'
        ? 'Use BT Print App Instead'
        : 'Refresh Paired Printers';
    }
    return `Print Bluetooth (${selectedPaper.shortLabel})`;
  })();

  return (
    <Modal visible={visible && hasTarget} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={[s.sheet, { backgroundColor: colors.card }]}>
          {/* Header */}
          <View style={[s.header, { borderBottomColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={[s.headerIcon, { backgroundColor: colors.primary + '18' }]}>
                <Feather name="printer" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.title, { color: colors.text }]}>
                  {isSalary ? 'Print Salary Receipt' : 'Print Payment Receipt'}
                </Text>
                <Text style={[s.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                  Choose printer type &amp; receipt paper size
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={s.closeBtn}
              accessibilityLabel="Close print options"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ maxHeight: 560 }}
            contentContainerStyle={s.body}
            showsVerticalScrollIndicator={false}
          >
            {/* Receipt Summary Banner */}
            {record ? (
              <View
                style={[
                  s.summaryCard,
                  { backgroundColor: colors.background, borderColor: colors.border },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[s.summaryName, { color: colors.text }]} numberOfLines={1}>
                    {record.studentName}
                  </Text>
                  <Text style={[s.summaryMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {record.class} · {record.paymentMethod || 'Cash'}
                    {record.receiptNumber ? ` · #${record.receiptNumber}` : ''}
                  </Text>
                </View>
                <View style={[s.amountBadge, { backgroundColor: colors.success + '18' }]}>
                  <Text style={[s.amountBadgeText, { color: colors.success }]}>
                    ₹{record.amount.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            ) : salaryRecord ? (
              <View
                style={[
                  s.summaryCard,
                  { backgroundColor: colors.background, borderColor: colors.border },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[s.summaryName, { color: colors.text }]} numberOfLines={1}>
                    {salaryRecord.teacherName}
                  </Text>
                  <Text style={[s.summaryMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {salaryRecord.month} {salaryRecord.year}
                    {teacher?.subject ? ` · ${teacher.subject}` : ''}
                    {salaryRecord.receiptNumber ? ` · #${salaryRecord.receiptNumber}` : ''}
                  </Text>
                </View>
                <View style={[s.amountBadge, { backgroundColor: colors.success + '18' }]}>
                  <Text style={[s.amountBadgeText, { color: colors.success }]}>
                    ₹{salaryRecord.amount.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* 1. Printer Connection Type */}
            <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>
              1. PRINTER CONNECTION
            </Text>
            <View style={s.printerRow}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => selectPrinterType('wifi')}
                style={[
                  s.printerCard,
                  {
                    backgroundColor:
                      printerType === 'wifi' ? colors.primary + '14' : colors.background,
                    borderColor: printerType === 'wifi' ? colors.primary : colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    s.printerIconWrap,
                    {
                      backgroundColor:
                        printerType === 'wifi' ? colors.primary : colors.border + '60',
                    },
                  ]}
                >
                  <Feather
                    name="wifi"
                    size={18}
                    color={printerType === 'wifi' ? '#fff' : colors.mutedForeground}
                  />
                </View>
                <Text
                  style={[
                    s.printerTitle,
                    { color: printerType === 'wifi' ? colors.primary : colors.text },
                  ]}
                >
                  Wi-Fi Printer
                </Text>
                <Text style={[s.printerSub, { color: colors.mutedForeground }]}>
                  Network / AirPrint / Mopria
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => selectPrinterType('bluetooth')}
                style={[
                  s.printerCard,
                  {
                    backgroundColor:
                      printerType === 'bluetooth' ? colors.primary + '14' : colors.background,
                    borderColor: printerType === 'bluetooth' ? colors.primary : colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    s.printerIconWrap,
                    {
                      backgroundColor:
                        printerType === 'bluetooth' ? colors.primary : colors.border + '60',
                    },
                  ]}
                >
                  <Feather
                    name="bluetooth"
                    size={18}
                    color={printerType === 'bluetooth' ? '#fff' : colors.mutedForeground}
                  />
                </View>
                <Text
                  style={[
                    s.printerTitle,
                    { color: printerType === 'bluetooth' ? colors.primary : colors.text },
                  ]}
                >
                  Bluetooth Printer
                </Text>
                <Text style={[s.printerSub, { color: colors.mutedForeground }]}>
                  58mm / 80mm Thermal POS
                </Text>
              </TouchableOpacity>
            </View>

            {/* 2. Paper Size Selection */}
            <Text style={[s.sectionLabel, { color: colors.mutedForeground, marginTop: 16 }]}>
              2. RECEIPT PAPER SIZE
            </Text>
            <View style={s.sizeGrid}>
              {RECEIPT_PAPER_OPTIONS.map((option) => {
                const selected = paperSize === option.id;
                const isRecommended =
                  (printerType === 'bluetooth' &&
                    (option.id === '58mm' || option.id === '80mm')) ||
                  (printerType === 'wifi' && (option.id === 'a4' || option.id === 'a5'));
                return (
                  <TouchableOpacity
                    key={option.id}
                    activeOpacity={0.8}
                    onPress={() => selectPaperSize(option.id)}
                    style={[
                      s.sizeCard,
                      {
                        backgroundColor: selected ? colors.primary + '12' : colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <View style={s.sizeTopRow}>
                      <View
                        style={[
                          s.sizeTag,
                          { backgroundColor: selected ? colors.primary : colors.border + '80' },
                        ]}
                      >
                        <Text
                          style={[
                            s.sizeTagText,
                            { color: selected ? '#fff' : colors.text },
                          ]}
                        >
                          {option.shortLabel}
                        </Text>
                      </View>
                      {selected ? (
                        <Feather name="check-circle" size={16} color={colors.primary} />
                      ) : isRecommended ? (
                        <Text style={[s.recBadge, { color: colors.success }]}>Best</Text>
                      ) : null}
                    </View>
                    <Text style={[s.sizeLabel, { color: colors.text }]} numberOfLines={1}>
                      {option.label}
                    </Text>
                    <Text style={[s.sizeSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {option.dimensionsLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {printerType === 'wifi' && (
              <Text style={[s.btHint, { color: colors.mutedForeground, marginTop: 10 }]}>
                Ensure your Wi-Fi printer is powered on and connected to the same Wi-Fi network, or tap Share PDF.
              </Text>
            )}

            {/* 3. Bluetooth Print Mode & Paired Printer Picker */}
            {printerType === 'bluetooth' && (
              <View style={{ marginTop: 16 }}>
                <Text style={[s.sectionLabel, { color: colors.mutedForeground }]}>
                  3. BLUETOOTH DRIVER MODE
                </Text>
                <View style={s.btModeRow}>
                  {BLUETOOTH_MODES.map((mode) => {
                    const active = bluetoothMode === mode.id;
                    return (
                      <TouchableOpacity
                        key={mode.id}
                        activeOpacity={0.8}
                        onPress={() => selectBluetoothMode(mode.id)}
                        style={[
                          s.btModeChip,
                          {
                            backgroundColor: active ? colors.primary : colors.background,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.btModeChipText,
                            { color: active ? '#fff' : colors.text },
                          ]}
                          numberOfLines={1}
                        >
                          {mode.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={[s.btHint, { color: colors.mutedForeground }]}>
                  {BLUETOOTH_MODES.find((m) => m.id === bluetoothMode)?.hint}
                </Text>

                {/* 4. Paired Bluetooth Printer Selector (for Direct BT mode) */}
                {bluetoothMode === 'direct_bt' && (
                  <View style={{ marginTop: 14 }}>
                    <View style={s.btSectionHeader}>
                      <Text style={[s.sectionLabel, { color: colors.mutedForeground, marginBottom: 0 }]}>
                        4. SELECT PAIRED PRINTER
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <TouchableOpacity
                          onPress={() => void loadPairedPrinters()}
                          style={s.btMiniAction}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Feather name="refresh-cw" size={12} color={colors.primary} />
                          <Text style={[s.btMiniActionText, { color: colors.primary }]}>Refresh</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => void openDeviceBluetoothSettings()}
                          style={s.btMiniAction}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Feather name="settings" size={12} color={colors.primary} />
                          <Text style={[s.btMiniActionText, { color: colors.primary }]}>BT Settings</Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {btStatus === 'loading' ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[s.btNoticeText, { color: colors.mutedForeground }]}>
                          Finding paired Bluetooth printers...
                        </Text>
                      </View>
                    ) : btStatus === 'permission_denied' ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <Text style={[s.btNoticeText, { color: colors.text }]}>
                          Bluetooth access is needed to list your paired thermal printer.
                        </Text>
                        <TouchableOpacity
                          onPress={() => void loadPairedPrinters()}
                          style={[s.btSmallBtn, { backgroundColor: colors.primary }]}
                        >
                          <Text style={s.btSmallBtnText}>Allow Bluetooth Access</Text>
                        </TouchableOpacity>
                      </View>
                    ) : btStatus === 'bluetooth_off' ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <Text style={[s.btNoticeText, { color: colors.text }]}>
                          Bluetooth is turned off. Turn on Bluetooth and tap Refresh.
                        </Text>
                        <TouchableOpacity
                          onPress={() => void openDeviceBluetoothSettings()}
                          style={[s.btSmallBtn, { backgroundColor: colors.primary }]}
                        >
                          <Text style={s.btSmallBtnText}>Open Bluetooth Settings</Text>
                        </TouchableOpacity>
                      </View>
                    ) : btStatus === 'native_unavailable' ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <Text style={[s.btNoticeText, { color: colors.mutedForeground }]}>
                          Direct Bluetooth printing is available in the installed Android APK. You can also use BT Print App or RawBT above.
                        </Text>
                      </View>
                    ) : btStatus === 'error' ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <Text style={[s.btNoticeText, { color: colors.destructive }]}>
                          {btErrorMsg || 'Could not load Bluetooth printers.'}
                        </Text>
                      </View>
                    ) : pairedDevices.length === 0 ? (
                      <View style={[s.btNoticeBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <Text style={[s.btNoticeText, { color: colors.text }]}>
                          No paired Bluetooth devices found. Pair your thermal printer in phone Bluetooth Settings, then tap Refresh.
                        </Text>
                        <TouchableOpacity
                          onPress={() => void openDeviceBluetoothSettings()}
                          style={[s.btSmallBtn, { backgroundColor: colors.primary }]}
                        >
                          <Text style={s.btSmallBtnText}>Pair Printer in BT Settings</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        {pairedDevices.map((device) => {
                          const selected = selectedBtAddress === device.address;
                          return (
                            <TouchableOpacity
                              key={device.address}
                              activeOpacity={0.8}
                              onPress={() => selectBluetoothDevice(device)}
                              style={[
                                s.btDeviceCard,
                                {
                                  backgroundColor: selected ? colors.primary + '12' : colors.background,
                                  borderColor: selected ? colors.primary : colors.border,
                                },
                              ]}
                            >
                              <View
                                style={[
                                  s.btDeviceIcon,
                                  {
                                    backgroundColor: selected
                                      ? colors.primary
                                      : colors.border + '60',
                                  },
                                ]}
                              >
                                <Feather
                                  name={device.isPrinterLikely ? 'printer' : 'bluetooth'}
                                  size={14}
                                  color={selected ? '#fff' : colors.mutedForeground}
                                />
                              </View>
                              <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Text
                                    style={[s.btDeviceName, { color: colors.text }]}
                                    numberOfLines={1}
                                  >
                                    {device.name}
                                  </Text>
                                  {device.isPrinterLikely && (
                                    <View style={[s.btPrinterBadge, { backgroundColor: colors.success + '18' }]}>
                                      <Text style={[s.btPrinterBadgeText, { color: colors.success }]}>
                                        PRINTER
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                <Text style={[s.btDeviceAddr, { color: colors.mutedForeground }]}>
                                  {device.address}
                                </Text>
                              </View>
                              {selected && (
                                <Feather name="check-circle" size={17} color={colors.primary} />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}

            {/* Actions */}
            <View style={s.actions}>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isPrinting}
                onPress={() => handlePrint('print')}
                style={[
                  s.primaryBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: isPrinting ? 0.65 : isDirectBtMissingPrinter ? 0.85 : 1,
                  },
                ]}
              >
                {isPrinting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Feather
                    name={printerType === 'bluetooth' ? 'bluetooth' : 'wifi'}
                    size={18}
                    color="#fff"
                  />
                )}
                <Text style={s.primaryBtnText} numberOfLines={1}>
                  {primaryButtonLabel}
                </Text>
              </TouchableOpacity>

              <View style={s.secondaryRow}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={isPrinting}
                  onPress={() => handlePrint('share_pdf')}
                  style={[
                    s.secondaryBtn,
                    {
                      flex: 1,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Feather name="share-2" size={15} color={colors.primary} />
                  <Text style={[s.secondaryBtnText, { color: colors.primary }]}>
                    Share {selectedPaper.shortLabel} PDF
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={isPrinting}
                  onPress={onClose}
                  style={[
                    s.secondaryBtn,
                    {
                      paddingHorizontal: 18,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[s.secondaryBtnText, { color: colors.mutedForeground }]}>
                    Cancel
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 1,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 18,
    paddingBottom: 12,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 13,
    borderWidth: 1,
    marginBottom: 16,
  },
  summaryName: {
    fontSize: 14,
    fontWeight: '700',
  },
  summaryMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  amountBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  amountBadgeText: {
    fontSize: 14,
    fontWeight: '800',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  printerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  printerCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    alignItems: 'flex-start',
  },
  printerIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  printerTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  printerSub: {
    fontSize: 11,
    marginTop: 2,
  },
  sizeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  sizeCard: {
    width: '48%',
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 11,
  },
  sizeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 7,
  },
  sizeTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sizeTagText: {
    fontSize: 11,
    fontWeight: '800',
  },
  recBadge: {
    fontSize: 10,
    fontWeight: '800',
  },
  sizeLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  sizeSub: {
    fontSize: 11,
    marginTop: 2,
  },
  btModeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  btModeChip: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btModeChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  btHint: {
    fontSize: 11,
    marginTop: 6,
  },
  btSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  btMiniAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  btMiniActionText: {
    fontSize: 11,
    fontWeight: '700',
  },
  btNoticeBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    alignItems: 'center',
  },
  btNoticeText: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  btSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9,
  },
  btSmallBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  btDeviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  btDeviceIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btDeviceName: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  btDeviceAddr: {
    fontSize: 11,
    marginTop: 1,
  },
  btPrinterBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  btPrinterBadgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  actions: {
    marginTop: 18,
    gap: 10,
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
