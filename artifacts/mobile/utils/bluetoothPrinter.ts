import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';

export interface PairedBluetoothDevice {
  name: string;
  address: string;
  majorClass: number;
  isPrinterLikely: boolean;
}

interface NativeBluetoothPrinterModule {
  isBluetoothEnabled: () => Promise<boolean>;
  getPairedDevices: () => Promise<PairedBluetoothDevice[]>;
  printRawBase64: (address: string, base64Data: string) => Promise<boolean>;
  openBluetoothSettings: () => Promise<boolean>;
}

function getNativeModule(): NativeBluetoothPrinterModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as Record<string, unknown>).BluetoothPrinter as
    | NativeBluetoothPrinterModule
    | undefined;
  return mod && typeof mod.getPairedDevices === 'function' ? mod : null;
}

export function isNativeBluetoothPrinterAvailable(): boolean {
  return getNativeModule() !== null;
}

export async function requestBluetoothPrinterPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0;
  if (apiLevel < 31) return true;

  try {
    const connectPerm =
      (PermissionsAndroid.PERMISSIONS as Record<string, string>).BLUETOOTH_CONNECT ??
      'android.permission.BLUETOOTH_CONNECT';
    const scanPerm =
      (PermissionsAndroid.PERMISSIONS as Record<string, string>).BLUETOOTH_SCAN ??
      'android.permission.BLUETOOTH_SCAN';

    const alreadyGranted = await PermissionsAndroid.check(connectPerm as any);
    if (alreadyGranted) return true;

    const results = await PermissionsAndroid.requestMultiple([
      connectPerm as any,
      scanPerm as any,
    ]);
    return results[connectPerm] === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function isBluetoothAdapterEnabled(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.isBluetoothEnabled();
  } catch {
    return false;
  }
}

export async function getPairedBluetoothPrinters(): Promise<PairedBluetoothDevice[]> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('NATIVE_UNAVAILABLE');
  }
  const granted = await requestBluetoothPrinterPermissions();
  if (!granted) {
    throw new Error('PERMISSION_DENIED');
  }
  const devices = await mod.getPairedDevices();
  return Array.isArray(devices) ? devices : [];
}

export async function printEscPosBase64ToBluetooth(
  address: string,
  base64Data: string,
): Promise<void> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error(
      'Direct Bluetooth printing requires installing the latest Android APK build.',
    );
  }
  const granted = await requestBluetoothPrinterPermissions();
  if (!granted) {
    throw new Error(
      'Bluetooth permission was denied. Allow Nearby Devices / Bluetooth access to print.',
    );
  }
  await mod.printRawBase64(address, base64Data);
}

export async function openDeviceBluetoothSettings(): Promise<void> {
  const mod = getNativeModule();
  if (mod && typeof mod.openBluetoothSettings === 'function') {
    try {
      await mod.openBluetoothSettings();
      return;
    } catch {
      // fall back to generic settings
    }
  }
  await Linking.openSettings().catch(() => undefined);
}
