const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
  createRunOncePlugin,
} = require('expo/config-plugins');

function buildBluetoothPrinterModuleKt(packageName) {
  return `package ${packageName}

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

class BluetoothPrinterModule(
  reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  private val executor = Executors.newSingleThreadExecutor()

  override fun getName(): String = "BluetoothPrinter"

  private fun getAdapter(): BluetoothAdapter? {
    val manager =
      reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    @Suppress("DEPRECATION")
    return manager?.adapter ?: BluetoothAdapter.getDefaultAdapter()
  }

  private fun hasConnectPermission(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    return ContextCompat.checkSelfPermission(
      reactApplicationContext,
      Manifest.permission.BLUETOOTH_CONNECT,
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun isLikelyThermalPrinter(name: String, majorClass: Int): Boolean {
    if (majorClass == BluetoothClass.Device.Major.IMAGING) return true
    val lower = name.lowercase()
    val keywords = listOf(
      "print", "pos", "thermal", "mtp", "mpt", "rpp", "xp-", "xprinter",
      "gp-", "gprinter", "pt-", "bt-", "tvs", "rugtek", "everycom",
      "shreyans", "bixolon", "epson", "star", "sunmi", "hoin", "goojprt",
      "zjiang", "zj-", "58mm", "80mm", "innerprinter", "bluetoothprinter",
    )
    return keywords.any { lower.contains(it) }
  }

  @ReactMethod
  fun isBluetoothEnabled(promise: Promise) {
    try {
      val adapter = getAdapter()
      promise.resolve(adapter != null && adapter.isEnabled)
    } catch (e: Throwable) {
      promise.resolve(false)
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun getPairedDevices(promise: Promise) {
    if (!hasConnectPermission()) {
      promise.reject("PERMISSION_DENIED", "Bluetooth permission is required to view paired printers.")
      return
    }
    try {
      val adapter = getAdapter()
      if (adapter == null) {
        promise.reject("NO_BLUETOOTH", "This device does not support Bluetooth.")
        return
      }
      if (!adapter.isEnabled) {
        promise.reject("BLUETOOTH_OFF", "Bluetooth is turned off. Please enable Bluetooth first.")
        return
      }

      val bonded = adapter.bondedDevices ?: emptySet()
      val sorted = bonded.sortedWith(
        compareByDescending<BluetoothDevice> { device ->
          val deviceName = device.name ?: device.address ?: ""
          val majorClass = device.bluetoothClass?.majorDeviceClass ?: 0
          isLikelyThermalPrinter(deviceName, majorClass)
        }.thenBy { device ->
          (device.name ?: device.address ?: "").lowercase()
        },
      )

      val result = Arguments.createArray()
      for (device in sorted) {
        val address = device.address ?: continue
        val name = device.name?.takeIf { it.isNotBlank() } ?: address
        val majorClass = device.bluetoothClass?.majorDeviceClass ?: 0
        val map = Arguments.createMap()
        map.putString("name", name)
        map.putString("address", address)
        map.putInt("majorClass", majorClass)
        map.putBoolean("isPrinterLikely", isLikelyThermalPrinter(name, majorClass))
        result.pushMap(map)
      }
      promise.resolve(result)
    } catch (e: SecurityException) {
      promise.reject("PERMISSION_DENIED", e.message ?: "Bluetooth permission denied.")
    } catch (e: Throwable) {
      promise.reject("BT_LIST_ERROR", e.message ?: "Failed to list paired Bluetooth devices.")
    }
  }

  @SuppressLint("MissingPermission")
  private fun openPrinterSocket(device: BluetoothDevice): BluetoothSocket {
    var lastError: Throwable? = null

    // 1. Standard Secure SPP RFCOMM socket
    try {
      val socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
      socket.connect()
      return socket
    } catch (e: Throwable) {
      lastError = e
    }

    // 2. Insecure SPP RFCOMM socket (helps with many 58mm/80mm POS printers on Android 12+)
    try {
      val socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
      socket.connect()
      return socket
    } catch (e: Throwable) {
      lastError = e
    }

    // 3. Fallback RFCOMM Channel 1 reflection (for printers without standard SDP entry)
    try {
      val method = device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
      val socket = method.invoke(device, 1) as BluetoothSocket
      socket.connect()
      return socket
    } catch (e: Throwable) {
      lastError = e
    }

    throw IOException(
      lastError?.message ?: "Could not connect to Bluetooth printer. Make sure it is turned on and nearby.",
    )
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun printRawBase64(address: String, base64Data: String, promise: Promise) {
    if (!hasConnectPermission()) {
      promise.reject("PERMISSION_DENIED", "Bluetooth permission is required to print.")
      return
    }
    val adapter = getAdapter()
    if (adapter == null) {
      promise.reject("NO_BLUETOOTH", "This device does not support Bluetooth.")
      return
    }
    if (!adapter.isEnabled) {
      promise.reject("BLUETOOTH_OFF", "Bluetooth is turned off. Please enable Bluetooth first.")
      return
    }

    val payload = try {
      Base64.decode(base64Data, Base64.DEFAULT)
    } catch (e: Throwable) {
      promise.reject("INVALID_DATA", "Invalid receipt print payload.")
      return
    }

    executor.execute {
      var socket: BluetoothSocket? = null
      try {
        try {
          if (adapter.isDiscovering) {
            adapter.cancelDiscovery()
          }
        } catch (_: Throwable) {
          // Ignore if BLUETOOTH_SCAN is not granted
        }

        val device = adapter.getRemoteDevice(address)
        socket = openPrinterSocket(device)
        val out = socket.outputStream

        // Write in small chunks to avoid overflowing buffers on 58mm thermal printers
        val chunkSize = 512
        var offset = 0
        while (offset < payload.size) {
          val len = minOf(chunkSize, payload.size - offset)
          out.write(payload, offset, len)
          out.flush()
          offset += len
          if (offset < payload.size) {
            Thread.sleep(15)
          }
        }
        // Allow printer radio buffer to drain completely before closing RFCOMM socket
        Thread.sleep(350)
        promise.resolve(true)
      } catch (e: SecurityException) {
        promise.reject("PERMISSION_DENIED", e.message ?: "Bluetooth permission denied.")
      } catch (e: Throwable) {
        promise.reject(
          "PRINT_FAILED",
          e.message ?: "Failed to print to Bluetooth printer. Check that it is powered on and paired.",
        )
      } finally {
        try {
          socket?.close()
        } catch (_: Throwable) {
        }
      }
    }
  }

  @ReactMethod
  fun openBluetoothSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_BLUETOOTH_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactApplicationContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Throwable) {
      promise.reject("SETTINGS_ERROR", e.message ?: "Could not open Bluetooth settings.")
    }
  }

  override fun invalidate() {
    super.invalidate()
    try {
      executor.shutdownNow()
    } catch (_: Throwable) {
    }
  }

  companion object {
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  }
}
`;
}

function buildBluetoothPrinterPackageJava(packageName) {
  return `package ${packageName};

import androidx.annotation.NonNull;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;
import java.util.Collections;
import java.util.List;

public class BluetoothPrinterPackage implements ReactPackage {
  @NonNull
  @Override
  public List<NativeModule> createNativeModules(@NonNull ReactApplicationContext reactContext) {
    return Collections.<NativeModule>singletonList(new BluetoothPrinterModule(reactContext));
  }

  @NonNull
  @Override
  @SuppressWarnings("rawtypes")
  public List<ViewManager> createViewManagers(@NonNull ReactApplicationContext reactContext) {
    return Collections.emptyList();
  }
}
`;
}

function ensurePermission(permissions, attrs) {
  const name = attrs['android:name'];
  const existing = permissions.find((p) => p?.$?.['android:name'] === name);
  if (existing) {
    existing.$ = { ...existing.$, ...attrs };
  } else {
    permissions.push({ $: attrs });
  }
}

const withBluetoothPrinter = (config) => {
  // 1. Add Android Bluetooth permissions (Android <= 11 and Android 12+)
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const perms = manifest['uses-permission'];

    ensurePermission(perms, {
      'android:name': 'android.permission.BLUETOOTH',
      'android:maxSdkVersion': '30',
    });
    ensurePermission(perms, {
      'android:name': 'android.permission.BLUETOOTH_ADMIN',
      'android:maxSdkVersion': '30',
    });
    ensurePermission(perms, {
      'android:name': 'android.permission.BLUETOOTH_CONNECT',
    });
    ensurePermission(perms, {
      'android:name': 'android.permission.BLUETOOTH_SCAN',
      'android:usesPermissionFlags': 'neverForLocation',
      'tools:targetApi': 's',
    });

    return modConfig;
  });

  // 2. Write BluetoothPrinterModule.kt and BluetoothPrinterPackage.java
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const packageName = modConfig.android?.package || 'com.schoolmanagement.app';
      const packagePath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        ...packageName.split('.'),
      );
      fs.mkdirSync(packagePath, { recursive: true });
      fs.writeFileSync(
        path.join(packagePath, 'BluetoothPrinterModule.kt'),
        buildBluetoothPrinterModuleKt(packageName),
        'utf8',
      );
      fs.writeFileSync(
        path.join(packagePath, 'BluetoothPrinterPackage.java'),
        buildBluetoothPrinterPackageJava(packageName),
        'utf8',
      );
      return modConfig;
    },
  ]);

  // 3. Register BluetoothPrinterPackage in MainApplication.kt (or .java)
  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (contents.includes('BluetoothPrinterPackage')) {
      return modConfig;
    }

    if (modConfig.modResults.language === 'kt') {
      if (/PackageList\(this\)\.packages\.apply\s*\{/.test(contents)) {
        contents = contents.replace(
          /PackageList\(this\)\.packages\.apply\s*\{/g,
          'PackageList(this).packages.apply {\n              add(BluetoothPrinterPackage())',
        );
      } else if (/PackageList\(this\)\.packages/.test(contents)) {
        contents = contents.replace(
          /PackageList\(this\)\.packages/g,
          'PackageList(this).packages.apply { add(BluetoothPrinterPackage()) }',
        );
      }
    } else {
      if (contents.includes('List<ReactPackage> packages = new PackageList(this).getPackages();')) {
        contents = contents.replace(
          'List<ReactPackage> packages = new PackageList(this).getPackages();',
          'List<ReactPackage> packages = new PackageList(this).getPackages();\n      packages.add(new BluetoothPrinterPackage());',
        );
      }
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
};

module.exports = createRunOncePlugin(
  withBluetoothPrinter,
  'withBluetoothPrinter',
  '1.0.0',
);
