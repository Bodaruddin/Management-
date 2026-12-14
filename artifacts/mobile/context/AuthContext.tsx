import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBase } from '@/constants/api';
import { setAuthTokenGetter } from '@workspace/api-client-react';
import { loadCachedAppState } from '@/utils/offlineSync';
import { clearAllStudentCaches, clearStudentCacheForId, patchStudentAvatarInCache, setActiveStudentCacheId } from '@/utils/studentApi';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: 'admin' | 'teacher' | 'student';
  studentLoginId?: string;
  studentClass?: string;
  studentSection?: string;
  rollNumber?: string;
  photo?: string | null;
  avatarId?: string | null;
  linkedTeacherId?: string | null;
  isAdminTeacher?: boolean;
  adminId?: string;
  permissions?: {
    addStudent: boolean;
    feeCollection: boolean;
    manageClasses: boolean;
    manageExams: boolean;
    manageResults: boolean;
    promoteStudents: boolean;
    sendFeeReminder: boolean;
    allowMarkEdit: boolean;
    reEnrollFace: boolean;
    facelessAttendance: boolean;
    uploadStudyMaterial: boolean;
    giveAssignment: boolean;
    manageClassRoutine: boolean;
  };
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string, password: string, role: 'admin' | 'teacher' | 'student') => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  changeStudentPassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  changeAdminCredentials: (currentPassword: string, newUsername?: string, newPassword?: string) => Promise<{ success: boolean; error?: string }>;
  listAdminUsers: () => Promise<AdminUser[]>;
  createAdminUser: (data: { name: string; username: string; password: string; linkedTeacherId?: string | null }) => Promise<{ success: boolean; error?: string }>;
  updateAdminUser: (id: string, data: { name?: string; password?: string; linkedTeacherId?: string | null }) => Promise<{ success: boolean; error?: string }>;
  forceLogoutTeacher: (teacherId: string) => Promise<{ success: boolean; error?: string; revokedSessions?: number }>;
  switchToTeacher: (options?: SwitchToTeacherOptions) => Promise<{ success: boolean; error?: string }>;
  switchToAdmin: () => Promise<{ success: boolean; error?: string }>;
  savedStudentAccounts: SavedStudentAccount[];
  addStudentAccount: (studentId: string, password: string) => Promise<{ success: boolean; error?: string; user?: AuthUser }>;
  switchStudentAccount: (studentId: string) => Promise<{ success: boolean; error?: string }>;
  removeStudentAccount: (studentId: string) => Promise<{ success: boolean; switchedTo?: AuthUser | null; loggedOutAll?: boolean }>;
  updateStudentAvatar: (avatarId: string | null) => Promise<{ success: boolean; synced: boolean; error?: string }>;
  syncActiveStudentMeta: (patch: Partial<Pick<AuthUser, 'name' | 'studentClass' | 'studentSection' | 'rollNumber' | 'photo' | 'avatarId'>>) => Promise<void>;
  logoutAllStudentAccounts: () => Promise<void>;
}

export interface SavedStudentAccount {
  user: AuthUser;
  sessionToken: string;
  addedAt: string;
  lastUsedAt: string;
}

export interface SwitchToTeacherFallback {
  id: string;
  name: string;
  username?: string;
  permissions?: Partial<NonNullable<AuthUser['permissions']>>;
}

export interface SwitchToTeacherOptions {
  offline?: boolean;
  fallbackTeacher?: SwitchToTeacherFallback | null;
}

export interface AdminUser {
  id: string;
  name: string;
  username: string;
  linkedTeacherId?: string | null;
  createdAt?: string;
}

const AuthContext = createContext<AuthContextType | null>(null);

const AUTH_KEY = '@school_auth_user';
const ADMIN_SESSION_KEY = '@school_admin_session';
const LINKED_TEACHER_CACHE_KEY = '@school_linked_teacher_cache';
export const AUTH_TOKEN_KEY = '@school_auth_session_token';
const SAVED_STUDENT_ACCOUNTS_KEY = '@school_saved_student_accounts_v1';
const SESSION_CHECK_INTERVAL_MS = 5 * 60_000;
const SESSION_FOREGROUND_COOLDOWN_MS = 60_000;
const SWITCH_REQUEST_TIMEOUT_MS = 4_500;
const UPGRADE_REQUEST_TIMEOUT_MS = 6_000;

const DEFAULT_TEACHER_PERMISSIONS: NonNullable<AuthUser['permissions']> = {
  addStudent: false,
  feeCollection: false,
  manageClasses: false,
  manageExams: false,
  manageResults: false,
  promoteStudents: false,
  sendFeeReminder: false,
  allowMarkEdit: false,
  reEnrollFace: false,
  facelessAttendance: false,
  uploadStudyMaterial: false,
  giveAssignment: false,
  manageClassRoutine: false,
};

function buildTeacherUser(
  adminId: string,
  teacher: {
    id: string;
    name?: string;
    username?: string;
    permissions?: Partial<NonNullable<AuthUser['permissions']>>;
  },
  fallbackName: string,
  fallbackUsername: string,
): AuthUser {
  return {
    id: String(teacher.id),
    name: teacher.name?.trim() ? teacher.name : fallbackName,
    username: teacher.username?.trim() ? teacher.username : fallbackUsername,
    role: 'teacher',
    isAdminTeacher: true,
    adminId,
    permissions: {
      ...DEFAULT_TEACHER_PERMISSIONS,
      ...(teacher.permissions ?? {}),
    },
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function saveCachedLinkedTeacher(adminId: string, teacherUser: AuthUser): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(LINKED_TEACHER_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, SwitchToTeacherFallback>) : {};
    map[adminId] = {
      id: teacherUser.id,
      name: teacherUser.name,
      username: teacherUser.username,
      permissions: teacherUser.permissions,
    };
    await AsyncStorage.setItem(LINKED_TEACHER_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Best-effort cache write; never block panel switching.
  }
}

async function resolveOfflineLinkedTeacher(
  adminUser: AuthUser,
  fallbackTeacher?: SwitchToTeacherFallback | null,
): Promise<SwitchToTeacherFallback> {
  const linkedId = String(adminUser.linkedTeacherId ?? '');

  if (fallbackTeacher && String(fallbackTeacher.id) === linkedId) {
    return fallbackTeacher;
  }

  try {
    const cachedApp = await loadCachedAppState<{ teachers?: any[] }>({ teachers: [] });
    const cachedTeachers = cachedApp?.state?.teachers;
    if (Array.isArray(cachedTeachers)) {
      const match = cachedTeachers.find(item => String(item?.id) === linkedId);
      if (match) {
        return {
          id: String(match.id),
          name: typeof match.name === 'string' ? match.name : adminUser.name,
          username: typeof match.username === 'string' ? match.username : adminUser.username,
          permissions: match.permissions ?? undefined,
        };
      }
    }
  } catch {
    // Fall through to dedicated linked-teacher cache.
  }

  try {
    const raw = await AsyncStorage.getItem(LINKED_TEACHER_CACHE_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, SwitchToTeacherFallback>;
      const cached = map?.[adminUser.id];
      if (cached && String(cached.id) === linkedId) {
        return cached;
      }
    }
  } catch {
    // Fall through to minimal linked-teacher profile.
  }

  return {
    id: linkedId,
    name: adminUser.name,
    username: adminUser.username,
    permissions: DEFAULT_TEACHER_PERMISSIONS,
  };
}

async function readApiError(response: Response): Promise<string | undefined> {
  try {
    const data = await response.json();
    return typeof data?.error === 'string' ? data.error : undefined;
  } catch {
    return undefined;
  }
}

async function loginTeacher(
  username: string,
  password: string,
): Promise<{ success: boolean; user?: AuthUser; sessionToken?: string; error?: string }> {
  try {
    // Teacher credentials are verified by the API so staff do not need to
    // configure a database on their own device.
    const res = await fetch(`${getApiBase()}/api/teachers/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    if (res.status === 401) return { success: false, error: 'Invalid teacher credentials' };
    if (res.status === 503) return { success: false, error: 'DATABASE_NOT_READY' };
    if (!res.ok) {
      return {
        success: false,
        error: (await readApiError(res)) ?? `Server error (${res.status})`,
      };
    }
    const t: any = await res.json();
    if (typeof t.sessionToken !== 'string' || !t.sessionToken) {
      return { success: false, error: 'The server could not start a secure session. Please try again.' };
    }
    const u: AuthUser = {
      id: t.id, name: t.name, username: t.username, role: 'teacher',
      permissions: {
        addStudent: false,
        feeCollection: false,
        manageClasses: false,
        manageExams: false,
        manageResults: false,
        promoteStudents: false,
        sendFeeReminder: false,
        allowMarkEdit: false,
        reEnrollFace: false,
        facelessAttendance: false,
        uploadStudyMaterial: false,
        giveAssignment: false,
        manageClassRoutine: false,
        ...(t.permissions ?? {}),
      },
    };
    return { success: true, user: u, sessionToken: t.sessionToken };
  } catch {
    return { success: false, error: 'Could not connect to server. Please try again.' };
  }
}

async function loginStudent(
  studentLoginId: string,
  password: string,
): Promise<{ success: boolean; user?: AuthUser; sessionToken?: string; error?: string }> {
  try {
    const res = await fetch(`${getApiBase()}/api/student/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: studentLoginId.trim(), password }),
    });
    if (res.status === 503) return { success: false, error: 'DATABASE_NOT_READY' };
    if (!res.ok) {
      return {
        success: false,
        error: (await readApiError(res)) ?? 'Invalid Student ID or password',
      };
    }
    const data: any = await res.json();
    if (typeof data.sessionToken !== 'string' || !data.sessionToken || !data.student?.id) {
      return { success: false, error: 'The server could not start a secure session. Please try again.' };
    }
    const s = data.student;
    const u: AuthUser = {
      id: String(s.id),
      name: String(s.name ?? 'Student'),
      username: String(s.studentLoginId ?? studentLoginId.trim()),
      role: 'student',
      studentLoginId: String(s.studentLoginId ?? studentLoginId.trim()),
      studentClass: String(s.class ?? ''),
      studentSection: String(s.section ?? 'A'),
      rollNumber: String(s.rollNumber ?? ''),
      photo: typeof s.photo === 'string' ? s.photo : null,
      avatarId: typeof s.avatarId === 'string' ? s.avatarId : null,
    };
    return { success: true, user: u, sessionToken: data.sessionToken };
  } catch {
    return { success: false, error: 'Could not connect to server. Please try again.' };
  }
}


function parseSavedStudentAccounts(raw: string | null): SavedStudentAccount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: SavedStudentAccount[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        item.user &&
        typeof item.user.id === 'string' &&
        item.user.role === 'student' &&
        typeof item.sessionToken === 'string' &&
        item.sessionToken.length > 0 &&
        !seen.has(item.user.id)
      ) {
        seen.add(item.user.id);
        valid.push({
          user: item.user as AuthUser,
          sessionToken: item.sessionToken,
          addedAt: typeof item.addedAt === 'string' ? item.addedAt : new Date().toISOString(),
          lastUsedAt: typeof item.lastUsedAt === 'string' ? item.lastUsedAt : new Date().toISOString(),
        });
      }
    }
    return valid;
  } catch {
    return [];
  }
}

function upsertStudentAccountList(
  list: SavedStudentAccount[],
  nextUser: AuthUser,
  token: string,
): SavedStudentAccount[] {
  const now = new Date().toISOString();
  const idx = list.findIndex((item) => item.user.id === nextUser.id);
  if (idx >= 0) {
    const existing = list[idx];
    const updated = [...list];
    updated[idx] = {
      user: {
        ...existing.user,
        ...nextUser,
        avatarId: nextUser.avatarId !== undefined ? nextUser.avatarId : existing.user.avatarId ?? null,
      },
      sessionToken: token,
      addedAt: existing.addedAt,
      lastUsedAt: now,
    };
    return updated;
  }
  return [
    ...list,
    {
      user: nextUser,
      sessionToken: token,
      addedAt: now,
      lastUsedAt: now,
    },
  ];
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [savedStudentAccounts, setSavedStudentAccounts] = useState<SavedStudentAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const authenticatedFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!path.startsWith('/')) throw new Error('Authenticated API paths must be relative to /api.');
    if (!sessionToken) throw new Error('Your session has expired. Please sign in again.');
    const headers = {
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${sessionToken}`,
    };
    const normalizedPath = path.startsWith('/api/') ? path.slice(4) : path;
    return fetch(`${getApiBase()}/api${normalizedPath}`, { ...init, headers });
  }, [sessionToken]);

  useEffect(() => {
    setAuthTokenGetter(() => sessionToken);
    return () => setAuthTokenGetter(null);
  }, [sessionToken]);

  const clearLocalSession = useCallback(async (clearSavedStudents = true) => {
    const keysToRemove = [AUTH_KEY, ADMIN_SESSION_KEY, AUTH_TOKEN_KEY, LINKED_TEACHER_CACHE_KEY];
    if (clearSavedStudents) {
      keysToRemove.push(SAVED_STUDENT_ACCOUNTS_KEY);
    }
    await AsyncStorage.multiRemove(keysToRemove);
    setActiveStudentCacheId(null);
    if (clearSavedStudents) {
      void clearAllStudentCaches();
      setSavedStudentAccounts([]);
    }
    setUser(null);
    setSessionToken(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        // Read keys individually so multiple saved student accounts with photos
        // never trip Android AsyncStorage's 2 MB CursorWindow limit on multiGet.
        const [savedUser, savedToken, savedAccountsRaw] = await Promise.all([
          AsyncStorage.getItem(AUTH_KEY).catch(() => null),
          AsyncStorage.getItem(AUTH_TOKEN_KEY).catch(() => null),
          AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY).catch(() => null),
        ]);
        if (cancelled) return;
        let accounts = parseSavedStudentAccounts(savedAccountsRaw ?? null);
        if (!savedUser || !savedToken) {
          await AsyncStorage.multiRemove([AUTH_KEY, ADMIN_SESSION_KEY, AUTH_TOKEN_KEY]);
          setSavedStudentAccounts(accounts);
          return;
        }
        try {
          const parsedUser = JSON.parse(savedUser) as AuthUser;
          if (parsedUser.role === 'student') {
            setActiveStudentCacheId(parsedUser.id);
            const existing = accounts.find((a) => a.user.id === parsedUser.id);
            const mergedUser: AuthUser = existing
              ? {
                  ...existing.user,
                  ...parsedUser,
                  avatarId: parsedUser.avatarId ?? existing.user.avatarId ?? null,
                }
              : parsedUser;
            accounts = upsertStudentAccountList(accounts, mergedUser, savedToken);
            void AsyncStorage.setItem(SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(accounts));
            setSavedStudentAccounts(accounts);
            setUser(mergedUser);
            setSessionToken(savedToken);
          } else {
            setActiveStudentCacheId(null);
            setSavedStudentAccounts(accounts);
            setUser(parsedUser);
            setSessionToken(savedToken);
          }
        } catch {
          await AsyncStorage.multiRemove([AUTH_KEY, ADMIN_SESSION_KEY, AUTH_TOKEN_KEY]);
          setSavedStudentAccounts(accounts);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void restoreSession();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user || !sessionToken) return;
    let mounted = true;
    let checking = false;

    const validateSession = async () => {
      if (!mounted || checking) return;
      checking = true;
      try {
        // If this admin switched into the Teacher Panel while offline, the
        // session temporarily keeps the admin token. Once internet returns,
        // silently upgrade it to a dedicated server-issued teacher session.
        if (user.role === 'teacher' && user.isAdminTeacher) {
          const storedAdmin = await AsyncStorage.getItem(ADMIN_SESSION_KEY);
          if (storedAdmin) {
            try {
              const snapshot = JSON.parse(storedAdmin) as { user?: AuthUser; sessionToken?: unknown };
              const adminUser = snapshot.user;
              const adminToken = typeof snapshot.sessionToken === 'string' ? snapshot.sessionToken : null;
              if (adminUser?.id && adminToken && adminToken === sessionToken) {
                const upgradeRes = await fetchWithTimeout(
                  `${getApiBase()}/api/settings/admin-users/${encodeURIComponent(adminUser.id)}/switch-teacher`,
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${adminToken}`,
                    },
                  },
                  UPGRADE_REQUEST_TIMEOUT_MS,
                );
                if (mounted && upgradeRes.status === 401) {
                  await clearLocalSession();
                  return;
                }
                if (mounted && upgradeRes.ok) {
                  const teacher = await upgradeRes.json();
                  if (!mounted) return;
                  if (typeof teacher.sessionToken === 'string' && teacher.sessionToken) {
                    const upgradedUser = buildTeacherUser(
                      adminUser.id,
                      teacher,
                      user.name,
                      user.username,
                    );
                    await AsyncStorage.multiSet([
                      [AUTH_KEY, JSON.stringify(upgradedUser)],
                      [AUTH_TOKEN_KEY, teacher.sessionToken],
                    ]);
                    void saveCachedLinkedTeacher(adminUser.id, upgradedUser);
                    if (mounted) {
                      setSessionToken(teacher.sessionToken);
                      setUser(upgradedUser);
                    }
                  }
                }
                return;
              }
            } catch {
              // Still offline or server unreachable; keep the offline-switched
              // teacher session active and retry on the next check.
              return;
            }
          }
        }

        const response = await fetch(`${getApiBase()}/api/auth/session`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        if (mounted && response.status === 401) {
          if (user.role === 'student') {
            const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
            const remaining = parseSavedStudentAccounts(rawSaved).filter(
              (acc) => acc.user.id !== user.id && acc.sessionToken !== sessionToken,
            );
            await clearStudentCacheForId(user.id);
            if (remaining.length > 0) {
              const fallback = [...remaining].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))[0];
              setActiveStudentCacheId(fallback.user.id);
              await AsyncStorage.multiSet([
                [AUTH_KEY, JSON.stringify(fallback.user)],
                [AUTH_TOKEN_KEY, fallback.sessionToken],
                [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(remaining)],
              ]);
              if (mounted) {
                setSavedStudentAccounts(remaining);
                setSessionToken(fallback.sessionToken);
                setUser(fallback.user);
              }
            } else {
              await clearLocalSession(true);
            }
          } else {
            await clearLocalSession(false);
          }
        }
      } catch {
        // Keep the cached session during a network outage. Retry on the next
        // interval or when the app returns to the foreground.
      } finally {
        checking = false;
      }
    };

    let lastValidatedAt = 0;
    const runValidation = (force = false) => {
      const now = Date.now();
      if (!force && now - lastValidatedAt < SESSION_FOREGROUND_COOLDOWN_MS) return;
      lastValidatedAt = now;
      void validateSession();
    };

    runValidation(true);
    const interval = setInterval(() => { runValidation(true); }, SESSION_CHECK_INTERVAL_MS);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') runValidation(false);
    });
    return () => {
      mounted = false;
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, [user?.id, user?.role, sessionToken, clearLocalSession]);

  const persistLogin = async (nextUser: AuthUser, token: string) => {
    if (nextUser.role === 'student') {
      const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
      const existingList = parseSavedStudentAccounts(rawSaved);
      const nextList = upsertStudentAccountList(existingList, nextUser, token);
      const savedEntry = nextList.find((item) => item.user.id === nextUser.id);
      const finalUser = savedEntry?.user ?? nextUser;
      setActiveStudentCacheId(finalUser.id);
      await AsyncStorage.multiSet([
        [AUTH_KEY, JSON.stringify(finalUser)],
        [AUTH_TOKEN_KEY, token],
        [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(nextList)],
      ]);
      setSavedStudentAccounts(nextList);
      setSessionToken(token);
      setUser(finalUser);
      return;
    }
    setActiveStudentCacheId(null);
    await AsyncStorage.multiSet([
      [AUTH_KEY, JSON.stringify(nextUser)],
      [AUTH_TOKEN_KEY, token],
    ]);
    setSessionToken(token);
    setUser(nextUser);
  };

  const login = async (username: string, password: string, role: 'admin' | 'teacher' | 'student'): Promise<{ success: boolean; error?: string }> => {
    if (role === 'student') {
      const studentResult = await loginStudent(username, password);
      if (studentResult.success && studentResult.user && studentResult.sessionToken) {
        await persistLogin(studentResult.user, studentResult.sessionToken);
        return { success: true };
      }
      return { success: false, error: studentResult.error ?? 'Invalid Student ID or password' };
    }
    if (role === 'admin') {
      try {
        const res = await fetch(`${getApiBase()}/api/settings/admin-credentials/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: username.trim(), password }),
        });
        if (res.status === 503) return { success: false, error: 'DATABASE_NOT_READY' };
        if (!res.ok) {
          return {
            success: false,
            error: (await readApiError(res)) ?? `Server error (${res.status})`,
          };
        }
        const data = await res.json();
        if (data.valid) {
          if (typeof data.sessionToken !== 'string' || !data.sessionToken) {
            return { success: false, error: 'The server could not start a secure session. Please try again.' };
          }
          const admin = data.admin ?? { id: 'admin', name: 'Administrator', username: username.trim(), linkedTeacherId: null };
          const u: AuthUser = {
            id: admin.id,
            name: admin.name,
            username: admin.username,
            role: 'admin',
            linkedTeacherId: admin.linkedTeacherId ?? null,
          };
          await persistLogin(u, data.sessionToken);
          return { success: true };
        }
        // Staff can sign in directly with their teacher credentials even when
        // the role toggle is still set to Admin (its default value).
        const teacherResult = await loginTeacher(username, password);
        if (teacherResult.success && teacherResult.user && teacherResult.sessionToken) {
          await persistLogin(teacherResult.user, teacherResult.sessionToken);
          return { success: true };
        }
        return { success: false, error: teacherResult.error ?? 'Invalid credentials' };
      } catch {
        return { success: false, error: 'Could not connect to server. Please try again.' };
      }
    }
    const teacherResult = await loginTeacher(username, password);
    if (teacherResult.success && teacherResult.user && teacherResult.sessionToken) {
      await persistLogin(teacherResult.user, teacherResult.sessionToken);
      return { success: true };
    }
    return { success: false, error: teacherResult.error ?? 'Invalid teacher credentials' };
  };

  const logout = async () => {
    const tokens = new Set<string>();
    if (sessionToken) tokens.add(sessionToken);
    if (user?.role === 'student') {
      for (const acc of savedStudentAccounts) {
        if (acc.sessionToken) tokens.add(acc.sessionToken);
      }
    }
    try {
      const storedAdminSession = await AsyncStorage.getItem(ADMIN_SESSION_KEY);
      if (storedAdminSession) {
        const snapshot = JSON.parse(storedAdminSession) as { sessionToken?: unknown };
        if (typeof snapshot.sessionToken === 'string') tokens.add(snapshot.sessionToken);
      }
    } catch {
      // A malformed saved admin snapshot must not block local sign-out.
    }
    await Promise.all([...tokens].map(async token => {
      try {
        await fetch(`${getApiBase()}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Local sign-out must still complete if the server is offline.
      }
    }));
    await clearLocalSession(user?.role === 'student');
  };

  const logoutAllStudentAccounts = async () => {
    const tokens = new Set<string>();
    if (sessionToken && user?.role === 'student') tokens.add(sessionToken);
    for (const acc of savedStudentAccounts) {
      if (acc.sessionToken) tokens.add(acc.sessionToken);
    }
    await Promise.all([...tokens].map(async (token) => {
      try {
        await fetch(`${getApiBase()}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Best-effort server revoke when offline.
      }
    }));
    await clearLocalSession(true);
  };

  const addStudentAccount = async (
    studentId: string,
    password: string,
  ): Promise<{ success: boolean; error?: string; user?: AuthUser }> => {
    const trimmed = studentId.trim();
    if (!trimmed || !password) {
      return { success: false, error: 'Please enter Student ID and password.' };
    }
    const result = await loginStudent(trimmed, password);
    if (!result.success || !result.user || !result.sessionToken) {
      return { success: false, error: result.error ?? 'Invalid Student ID or password.' };
    }
    await persistLogin(result.user, result.sessionToken);
    return { success: true, user: result.user };
  };

  const switchStudentAccount = async (
    studentId: string,
  ): Promise<{ success: boolean; error?: string }> => {
    const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
    const list = parseSavedStudentAccounts(rawSaved);
    const currentList = list.length > 0 ? list : savedStudentAccounts;
    const target = currentList.find((acc) => acc.user.id === studentId);
    if (!target || !target.sessionToken) {
      return { success: false, error: 'Saved student account not found. Please add the account again.' };
    }
    if (user?.role === 'student' && user.id === target.user.id && sessionToken === target.sessionToken) {
      return { success: true };
    }
    const now = new Date().toISOString();
    const updatedList = currentList.map((acc) =>
      acc.user.id === target.user.id ? { ...acc, lastUsedAt: now } : acc,
    );
    setActiveStudentCacheId(target.user.id);
    await AsyncStorage.multiSet([
      [AUTH_KEY, JSON.stringify(target.user)],
      [AUTH_TOKEN_KEY, target.sessionToken],
      [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(updatedList)],
    ]);
    setSavedStudentAccounts(updatedList);
    setSessionToken(target.sessionToken);
    setUser(target.user);
    return { success: true };
  };

  const removeStudentAccount = async (
    studentId: string,
  ): Promise<{ success: boolean; switchedTo?: AuthUser | null; loggedOutAll?: boolean }> => {
    const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
    const currentList = parseSavedStudentAccounts(rawSaved);
    const list = currentList.length > 0 ? currentList : savedStudentAccounts;
    const target = list.find((acc) => acc.user.id === studentId);
    const remaining = list.filter((acc) => acc.user.id !== studentId);

    const tokenToRevoke = target?.sessionToken || (user?.id === studentId ? sessionToken : null);
    if (tokenToRevoke) {
      void fetch(`${getApiBase()}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => undefined);
    }
    await clearStudentCacheForId(studentId);

    if (user?.role === 'student' && user.id === studentId) {
      if (remaining.length > 0) {
        const nextAcc = [...remaining].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))[0];
        setActiveStudentCacheId(nextAcc.user.id);
        await AsyncStorage.multiSet([
          [AUTH_KEY, JSON.stringify(nextAcc.user)],
          [AUTH_TOKEN_KEY, nextAcc.sessionToken],
          [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(remaining)],
        ]);
        setSavedStudentAccounts(remaining);
        setSessionToken(nextAcc.sessionToken);
        setUser(nextAcc.user);
        return { success: true, switchedTo: nextAcc.user, loggedOutAll: false };
      }
      await clearLocalSession(true);
      return { success: true, switchedTo: null, loggedOutAll: true };
    }

    await AsyncStorage.setItem(SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(remaining));
    setSavedStudentAccounts(remaining);
    return { success: true, switchedTo: null, loggedOutAll: false };
  };

  const syncActiveStudentMeta = useCallback(async (
    patch: Partial<Pick<AuthUser, 'name' | 'studentClass' | 'studentSection' | 'rollNumber' | 'photo' | 'avatarId'>>,
  ) => {
    if (!user || user.role !== 'student') return;
    const nextUser: AuthUser = {
      ...user,
      ...(patch.name !== undefined && patch.name ? { name: patch.name } : {}),
      ...(patch.studentClass !== undefined ? { studentClass: patch.studentClass } : {}),
      ...(patch.studentSection !== undefined ? { studentSection: patch.studentSection } : {}),
      ...(patch.rollNumber !== undefined ? { rollNumber: patch.rollNumber } : {}),
      ...(patch.photo !== undefined ? { photo: patch.photo } : {}),
      ...(patch.avatarId !== undefined ? { avatarId: patch.avatarId } : {}),
    };
    const changed =
      nextUser.name !== user.name ||
      nextUser.studentClass !== user.studentClass ||
      nextUser.studentSection !== user.studentSection ||
      nextUser.rollNumber !== user.rollNumber ||
      nextUser.photo !== user.photo ||
      nextUser.avatarId !== user.avatarId;
    if (!changed) return;

    const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
    const currentList = parseSavedStudentAccounts(rawSaved);
    const updatedList = (currentList.length > 0 ? currentList : savedStudentAccounts).map((acc) =>
      acc.user.id === nextUser.id ? { ...acc, user: nextUser } : acc,
    );
    await AsyncStorage.multiSet([
      [AUTH_KEY, JSON.stringify(nextUser)],
      [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(updatedList)],
    ]);
    setSavedStudentAccounts(updatedList);
    setUser(nextUser);
  }, [user, savedStudentAccounts]);

  const updateStudentAvatar = async (
    avatarId: string | null,
  ): Promise<{ success: boolean; synced: boolean; error?: string }> => {
    if (!user || user.role !== 'student' || !sessionToken) {
      return { success: false, synced: false, error: 'Please sign in as a student first.' };
    }
    const nextUser: AuthUser = { ...user, avatarId };
    const rawSaved = await AsyncStorage.getItem(SAVED_STUDENT_ACCOUNTS_KEY);
    const currentList = parseSavedStudentAccounts(rawSaved);
    const baseList = currentList.length > 0 ? currentList : savedStudentAccounts;
    const updatedList = upsertStudentAccountList(baseList, nextUser, sessionToken);

    await AsyncStorage.multiSet([
      [AUTH_KEY, JSON.stringify(nextUser)],
      [SAVED_STUDENT_ACCOUNTS_KEY, JSON.stringify(updatedList)],
    ]);
    await patchStudentAvatarInCache(user.id, avatarId);
    setSavedStudentAccounts(updatedList);
    setUser(nextUser);

    try {
      const res = await fetchWithTimeout(
        `${getApiBase()}/api/student/profile/avatar`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ avatarId }),
        },
        6_000,
      );
      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          return {
            success: false,
            synced: false,
            error: (await readApiError(res)) ?? 'Could not save avatar.',
          };
        }
        return { success: true, synced: false };
      }
      return { success: true, synced: true };
    } catch {
      return { success: true, synced: false };
    }
  };

  const forceLogoutTeacher = async (teacherId: string) => {
    if (!user || user.role !== 'admin' || !sessionToken) {
      return { success: false, error: 'Sign in as an administrator to manage teacher access.' };
    }
    try {
      const res = await fetch(`${getApiBase()}/api/teachers/${encodeURIComponent(teacherId)}/force-logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) {
        const error = (await readApiError(res)) ?? `Server error (${res.status})`;
        if (res.status === 401) await clearLocalSession();
        return { success: false, error };
      }
      const data = await res.json();
      return { success: true, revokedSessions: Number(data.revokedSessions) || 0 };
    } catch {
      return { success: false, error: 'Could not connect to the server. Please try again.' };
    }
  };

  const changeStudentPassword = async (
    currentPassword: string,
    newPassword: string,
  ): Promise<{ success: boolean; error?: string }> => {
    if (!user || user.role !== 'student' || !sessionToken) {
      return { success: false, error: 'Please sign in as a student to change your password.' };
    }
    try {
      const res = await fetch(`${getApiBase()}/api/student/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error ?? 'Could not update password' };
      return { success: true };
    } catch {
      return { success: false, error: 'Could not connect to server. Please try again.' };
    }
  };

  const changeAdminCredentials = async (
    currentPassword: string,
    newUsername?: string,
    newPassword?: string,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`${getApiBase()}/api/settings/admin-credentials`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminId: user?.id ?? 'admin', currentPassword, newUsername, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error ?? 'Update failed' };
      // Update cached user if username changed
      if (newUsername && user) {
        const updated = { ...user, username: newUsername.trim() };
        await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(updated));
        setUser(updated);
      }
      return { success: true };
    } catch {
      return { success: false, error: 'Could not connect to server. Please try again.' };
    }
  };

  const listAdminUsers = async (): Promise<AdminUser[]> => {
    try {
      const res = await fetch(`${getApiBase()}/api/settings/admin-users`);
      if (!res.ok) throw new Error((await readApiError(res)) ?? `Server error (${res.status})`);
      return await res.json();
    } catch (error: any) {
      throw new Error(error?.message ?? 'Could not load administrator accounts');
    }
  };

  const createAdminUser = async (data: {
    name: string; username: string; password: string; linkedTeacherId?: string | null;
  }): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`${getApiBase()}/api/settings/admin-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, adminId: user?.id }),
      });
      if (!res.ok) return { success: false, error: (await readApiError(res)) ?? `Server error (${res.status})` };
      return { success: true };
    } catch {
      return { success: false, error: 'Could not connect to server. Please try again.' };
    }
  };

  const updateAdminUser = async (
    id: string,
    data: { name?: string; password?: string; linkedTeacherId?: string | null },
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`${getApiBase()}/api/settings/admin-users/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, adminId: user?.id }),
      });
      if (!res.ok) return { success: false, error: (await readApiError(res)) ?? `Server error (${res.status})` };
      const updated = await res.json();
      if (user?.id === id) {
        const nextUser = { ...user, name: updated.name, linkedTeacherId: updated.linkedTeacherId ?? null };
        await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(nextUser));
        setUser(nextUser);
      }
      return { success: true };
    } catch {
      return { success: false, error: 'Could not connect to server. Please try again.' };
    }
  };

  const switchToTeacher = async (
    options?: SwitchToTeacherOptions,
  ): Promise<{ success: boolean; error?: string }> => {
    if (!user || user.role !== 'admin' || !user.linkedTeacherId) {
      return { success: false, error: 'Link this administrator to a teacher profile first.' };
    }
    if (!sessionToken) {
      return { success: false, error: 'Your administrator session has expired. Please sign in again.' };
    }

    const completeOfflineSwitch = async (): Promise<{ success: boolean; error?: string }> => {
      try {
        const offlineTeacher = await resolveOfflineLinkedTeacher(user, options?.fallbackTeacher);
        const teacherUser = buildTeacherUser(user.id, offlineTeacher, user.name, user.username);
        // Keep the existing admin token active while offline so returning to
        // Admin Panel does not revoke it; validateSession upgrades it to a
        // dedicated teacher token automatically once internet returns.
        await AsyncStorage.multiSet([
          [ADMIN_SESSION_KEY, JSON.stringify({ user, sessionToken })],
          [AUTH_KEY, JSON.stringify(teacherUser)],
          [AUTH_TOKEN_KEY, sessionToken],
        ]);
        void saveCachedLinkedTeacher(user.id, teacherUser);
        setUser(teacherUser);
        return { success: true };
      } catch {
        return { success: false, error: 'Could not switch panels while offline. Please try again.' };
      }
    };

    if (options?.offline) {
      return completeOfflineSwitch();
    }

    try {
      const res = await fetchWithTimeout(
        `${getApiBase()}/api/settings/admin-users/${encodeURIComponent(user.id)}/switch-teacher`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
        },
        SWITCH_REQUEST_TIMEOUT_MS,
      );
      if (!res.ok) {
        // Explicit client/auth rejection from a reachable server should be surfaced.
        if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
          return { success: false, error: (await readApiError(res)) ?? `Server error (${res.status})` };
        }
        return completeOfflineSwitch();
      }
      const teacher = await res.json();
      if (typeof teacher.sessionToken !== 'string' || !teacher.sessionToken) {
        return completeOfflineSwitch();
      }
      const teacherUser = buildTeacherUser(user.id, teacher, user.name, user.username);
      await AsyncStorage.multiSet([
        [ADMIN_SESSION_KEY, JSON.stringify({ user, sessionToken })],
        [AUTH_KEY, JSON.stringify(teacherUser)],
        [AUTH_TOKEN_KEY, teacher.sessionToken],
      ]);
      void saveCachedLinkedTeacher(user.id, teacherUser);
      setSessionToken(teacher.sessionToken);
      setUser(teacherUser);
      return { success: true };
    } catch {
      return completeOfflineSwitch();
    }
  };

  const switchToAdmin = async (): Promise<{ success: boolean; error?: string }> => {
    if (!user?.isAdminTeacher) return { success: false, error: 'This teacher account is not linked to an administrator.' };
    try {
      const stored = await AsyncStorage.getItem(ADMIN_SESSION_KEY);
      if (!stored) return { success: false, error: 'The administrator session has expired. Please sign in again.' };
      const snapshot = JSON.parse(stored) as { user?: AuthUser; sessionToken?: unknown } & Partial<AuthUser>;
      const adminUser = snapshot.user ?? snapshot as AuthUser;
      // Older app versions left the admin token active while switching panels.
      const adminToken = typeof snapshot.sessionToken === 'string' ? snapshot.sessionToken : sessionToken;
      if (!adminToken) return { success: false, error: 'The administrator session has expired. Please sign in again.' };

      await AsyncStorage.multiSet([
        [AUTH_KEY, JSON.stringify(adminUser)],
        [AUTH_TOKEN_KEY, adminToken],
      ]);
      await AsyncStorage.removeItem(ADMIN_SESSION_KEY);
      const teacherToken = sessionToken;
      setSessionToken(adminToken);
      setUser(adminUser);
      if (teacherToken && teacherToken !== adminToken) {
        void fetch(`${getApiBase()}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${teacherToken}` },
        }).catch(() => undefined);
      }
      return { success: true };
    } catch {
      return { success: false, error: 'Could not switch panels. Please try again.' };
    }
  };

  return (
    <AuthContext.Provider value={{
      user, isLoading, authenticatedFetch, login, logout, changeStudentPassword, changeAdminCredentials, forceLogoutTeacher,
      listAdminUsers, createAdminUser, updateAdminUser, switchToTeacher, switchToAdmin,
      savedStudentAccounts, addStudentAccount, switchStudentAccount, removeStudentAccount,
      updateStudentAvatar, syncActiveStudentMeta, logoutAllStudentAccounts,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
