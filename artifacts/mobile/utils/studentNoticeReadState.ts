import AsyncStorage from '@react-native-async-storage/async-storage';

const SEEN_NOTICES_KEY_PREFIX = '@student_seen_notices:';
const MAX_SEEN_IDS = 250;

const memorySeenMap = new Map<string, Set<string>>();
const listeners = new Set<(studentId: string) => void>();

function storageKey(studentId: string): string {
  return `${SEEN_NOTICES_KEY_PREFIX}${studentId}`;
}

function notifyListeners(studentId: string): void {
  for (const listener of listeners) {
    try {
      listener(studentId);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeStudentSeenNotices(listener: (studentId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function peekLocalStudentSeenNoticeIds(studentId?: string | null): Set<string> {
  const sid = String(studentId || '').trim();
  if (!sid) return new Set();
  const hit = memorySeenMap.get(sid);
  return hit ? new Set(hit) : new Set();
}

export async function loadLocalStudentSeenNoticeIds(studentId?: string | null): Promise<Set<string>> {
  const sid = String(studentId || '').trim();
  if (!sid) return new Set();
  const mem = memorySeenMap.get(sid);
  if (mem) return new Set(mem);
  try {
    const raw = await AsyncStorage.getItem(storageKey(sid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const set = new Set<string>(
          parsed.map((id) => String(id || '').trim()).filter(Boolean),
        );
        memorySeenMap.set(sid, set);
        return new Set(set);
      }
    }
  } catch {
    // ignore corrupt storage
  }
  const empty = new Set<string>();
  memorySeenMap.set(sid, empty);
  return new Set();
}

export async function markLocalStudentNoticesSeen(
  studentId: string | null | undefined,
  noticeIds: string[],
): Promise<Set<string>> {
  const sid = String(studentId || '').trim();
  if (!sid) return new Set();

  const existing = await loadLocalStudentSeenNoticeIds(sid);
  let changed = false;
  for (const rawId of noticeIds) {
    const id = String(rawId || '').trim();
    if (id && !existing.has(id)) {
      existing.add(id);
      changed = true;
    }
  }

  const trimmedList = Array.from(existing).slice(-MAX_SEEN_IDS);
  const nextSet = new Set(trimmedList);
  memorySeenMap.set(sid, nextSet);

  if (changed) {
    try {
      await AsyncStorage.setItem(storageKey(sid), JSON.stringify(trimmedList));
    } catch {
      // best-effort local persistence
    }
    notifyListeners(sid);
  }

  return new Set(nextSet);
}
