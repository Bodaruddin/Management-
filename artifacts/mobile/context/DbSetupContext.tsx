import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBase } from '@/constants/api';

export const SETUP_KEY = '@db_setup_complete';
export const PENDING_CONFIG_KEY = '@db_pending_config';

export type DbProvider = 'supabase' | 'firebase' | 'postgresql' | 'custom';

export interface PendingDbConfig {
  provider: DbProvider;
  name: string;
  // PostgreSQL / Supabase / Custom
  url?: string;
  // Firebase
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  serviceAccountJson?: string;
}

interface DbSetupContextType {
  isSetupComplete: boolean | null; // null = loading
  localConfig: PendingDbConfig | null;
  markSetupComplete: () => Promise<void>;
  resetSetup: () => Promise<void>;
  saveLocalConfig: (config: PendingDbConfig) => Promise<void>;
  clearLocalConfig: () => Promise<void>;
}

const DbSetupContext = createContext<DbSetupContextType | null>(null);

async function fetchWithTimeout(
  input: RequestInfo | URL,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export function DbSetupProvider({ children }: { children: React.ReactNode }) {
  const [isSetupComplete, setIsSetupComplete] = useState<boolean | null>(null);
  const [localConfig, setLocalConfig] = useState<PendingDbConfig | null>(null);

  useEffect(() => {
    checkSetupStatus();
  }, []);

  async function checkSetupStatus() {
    const [setup, cfg] = await AsyncStorage.multiGet([SETUP_KEY, PENDING_CONFIG_KEY]);
    let savedConfig: PendingDbConfig | null = null;
    if (cfg[1]) {
      try {
        savedConfig = JSON.parse(cfg[1]) as PendingDbConfig;
      } catch {
        await AsyncStorage.removeItem(PENDING_CONFIG_KEY);
      }
    }
    setLocalConfig(savedConfig);

    // Use the cached value immediately so a returning user is not blocked on
    // the network request before the app can choose the correct route.
    const localDone = setup[1] === 'true';
    setIsSetupComplete(localDone);

    // Always verify with the server — the local cache may be stale if the
    // admin reset the DB connection from another device or the server restarted.
    try {
      const res = await fetchWithTimeout(
        `${getApiBase()}/api/db-connections/active`,
        15000,
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.connected === true) {
          await AsyncStorage.setItem(SETUP_KEY, 'true');
          setIsSetupComplete(true);
          return;
        }
        if (data?.connected === false) {
          // Server explicitly reports no active user-configured DB
          await AsyncStorage.removeItem(SETUP_KEY);
          setIsSetupComplete(false);
          return;
        }
      }
      // Non-200 server response (e.g. 502/503 waking up) — keep cached status for offline use
      setIsSetupComplete(localDone);
    } catch {
      // Server unreachable — keep using the cached value so staff can still use the app.
      setIsSetupComplete(localDone);
    }
  }

  const markSetupComplete = async () => {
    await AsyncStorage.setItem(SETUP_KEY, 'true');
    setIsSetupComplete(true);
  };

  const resetSetup = async () => {
    await AsyncStorage.multiRemove([SETUP_KEY, PENDING_CONFIG_KEY]);
    setIsSetupComplete(false);
    setLocalConfig(null);
  };

  const saveLocalConfig = async (config: PendingDbConfig) => {
    await AsyncStorage.setItem(PENDING_CONFIG_KEY, JSON.stringify(config));
    setLocalConfig(config);
  };

  const clearLocalConfig = async () => {
    await AsyncStorage.removeItem(PENDING_CONFIG_KEY);
    setLocalConfig(null);
  };

  return (
    <DbSetupContext.Provider
      value={{ isSetupComplete, localConfig, markSetupComplete, resetSetup, saveLocalConfig, clearLocalConfig }}
    >
      {children}
    </DbSetupContext.Provider>
  );
}

export function useDbSetup() {
  const ctx = useContext(DbSetupContext);
  if (!ctx) throw new Error('useDbSetup must be used within DbSetupProvider');
  return ctx;
}
