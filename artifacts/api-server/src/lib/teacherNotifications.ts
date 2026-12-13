import { randomUUID } from "node:crypto";
import { getAdapter } from "./dbManager.js";
import { logger } from "./logger.js";

const STORE_KEY = "teacher_notifications_v1";
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const MAX_HISTORY = 300;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface DailyNotificationSchedule {
  id?: string;
  enabled: boolean;
  title: string;
  body: string;
  time: string;
  timeZone: string;
  teacherId: string | null;
  lastSentDate: string | null;
  createdAt?: string;
}

interface DeviceRegistration {
  teacherId: string;
  role?: "admin" | "teacher";
  token: string;
  updatedAt: string;
}

export interface AdminAlertNotification {
  id: string;
  type: "manual_payment";
  title: string;
  body: string;
  sentAt: string;
  readAt: Record<string, string>;
  hiddenFor?: string[];
  paymentId?: string;
  studentId?: string;
  studentName?: string;
  className?: string;
  amount?: number;
  transactionId?: string;
  feeTypeName?: string;
  screen?: string;
}

interface StoredNotification {
  id: string;
  title: string;
  body: string;
  sentAt: string;
  teacherIds: string[];
  readAt: Record<string, string>;
  hiddenFor?: string[];
  source: "manual" | "daily";
  pushAccepted: number;
  pushFailed: number;
  scheduleDate?: string;
}

interface NotificationState {
  devices: DeviceRegistration[];
  notifications: StoredNotification[];
  adminAlerts: AdminAlertNotification[];
  schedule: DailyNotificationSchedule;
  schedules: DailyNotificationSchedule[];
}

interface PushResult {
  accepted: number;
  failed: number;
  invalidTokens: Set<string>;
}

const defaultTimeZone = (() => {
  const candidate = process.env.SCHOOL_TIME_ZONE || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Kolkata";
  }
})();

function emptyState(): NotificationState {
  const defaultSchedule: DailyNotificationSchedule = {
    id: "default-schedule",
    enabled: false,
    title: "",
    body: "",
    time: "08:00",
    timeZone: defaultTimeZone,
    teacherId: null,
    lastSentDate: null,
    createdAt: new Date().toISOString(),
  };
  return {
    devices: [],
    notifications: [],
    adminAlerts: [],
    schedule: defaultSchedule,
    schedules: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isExpoToken(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) return false;
  return (
    /^(Expo|Exponent)PushToken\[[^\]\s]+\]$/.test(value) ||
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  );
}

async function loadState(): Promise<NotificationState> {
  const stored = await getAdapter().appSettings.get(STORE_KEY);
  const value = isRecord(stored?.value) ? stored.value : {};
  const defaults = emptyState();
  const rawSchedule = isRecord(value.schedule) ? value.schedule : {};
  const schedule: DailyNotificationSchedule = {
    id: typeof rawSchedule.id === "string" && rawSchedule.id.trim() ? rawSchedule.id.trim() : undefined,
    enabled: rawSchedule.enabled === true,
    title: typeof rawSchedule.title === "string" ? rawSchedule.title : "",
    body: typeof rawSchedule.body === "string" ? rawSchedule.body : "",
    time: typeof rawSchedule.time === "string" && TIME_PATTERN.test(rawSchedule.time)
      ? rawSchedule.time
      : defaults.schedule.time,
    timeZone: typeof rawSchedule.timeZone === "string" ? rawSchedule.timeZone : defaultTimeZone,
    teacherId: typeof rawSchedule.teacherId === "string" ? rawSchedule.teacherId : null,
    lastSentDate: typeof rawSchedule.lastSentDate === "string" ? rawSchedule.lastSentDate : null,
  };
  try {
    new Intl.DateTimeFormat("en", { timeZone: schedule.timeZone });
  } catch {
    schedule.timeZone = defaultTimeZone;
  }

  const devices = Array.isArray(value.devices)
    ? value.devices.filter((device: unknown): device is DeviceRegistration => (
      isRecord(device)
      && typeof device.teacherId === "string"
      && isExpoToken(device.token)
      && typeof device.updatedAt === "string"
    ))
    : [];
  const notifications = Array.isArray(value.notifications)
    ? value.notifications.filter((item: unknown): item is StoredNotification => (
      isRecord(item)
      && typeof item.id === "string"
      && typeof item.title === "string"
      && typeof item.body === "string"
      && typeof item.sentAt === "string"
      && Array.isArray(item.teacherIds)
      && item.teacherIds.every((id) => typeof id === "string")
      && isRecord(item.readAt)
       && (item.hiddenFor === undefined
         || (Array.isArray(item.hiddenFor) && item.hiddenFor.every((id: unknown) => typeof id === "string")))
      && (item.source === "manual" || item.source === "daily")
    )).slice(0, MAX_HISTORY)
    : [];

  let schedules: DailyNotificationSchedule[] = [];
  if (Array.isArray(value.schedules)) {
    const usedIds = new Set<string>();
    schedules = value.schedules
      .filter((item: unknown): item is DailyNotificationSchedule => (
        isRecord(item)
        && typeof item.title === "string"
        && typeof item.body === "string"
        && typeof item.time === "string"
        && TIME_PATTERN.test(item.time)
      ))
      .map((s, idx) => {
        const rawId = typeof s.id === "string" && s.id.trim() ? s.id.trim() : "";
        let id = rawId || `schedule-${idx + 1}`;
        while (usedIds.has(id)) {
          id = `${id}-${idx + 1}`;
        }
        usedIds.add(id);
        return {
          id,
          enabled: s.enabled === true,
          title: s.title,
          body: s.body,
          time: s.time,
          timeZone: typeof s.timeZone === "string" ? s.timeZone : defaultTimeZone,
          teacherId: typeof s.teacherId === "string" ? s.teacherId : null,
          lastSentDate: typeof s.lastSentDate === "string" ? s.lastSentDate : null,
          createdAt: typeof s.createdAt === "string" ? s.createdAt : new Date().toISOString(),
        };
      });
  }

  if (schedules.length === 0 && (schedule.title.trim() || schedule.enabled)) {
    schedules.push({
      ...schedule,
      id: schedule.id || "schedule-1",
      createdAt: new Date().toISOString(),
    });
  }

  const adminAlerts = Array.isArray(value.adminAlerts)
    ? value.adminAlerts
        .filter((item: unknown): item is AdminAlertNotification => (
          isRecord(item)
          && typeof item.id === "string"
          && typeof item.title === "string"
          && typeof item.body === "string"
          && typeof item.sentAt === "string"
          && isRecord(item.readAt)
        ))
        .slice(0, MAX_HISTORY)
    : [];

  const primarySchedule = schedules[0] ?? schedule;
  return { devices, notifications, adminAlerts, schedule: primarySchedule, schedules };
}

let stateQueue: Promise<unknown> = Promise.resolve();

async function updateState<T>(
  update: (state: NotificationState) => T | Promise<T>,
  shouldSave: (value: T) => boolean = () => true,
): Promise<T> {
  const result = stateQueue.then(async () => {
    const state = await loadState();
    const value = await update(state);
    if (shouldSave(value)) await getAdapter().appSettings.set(STORE_KEY, state);
    return value;
  });
  stateQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function getNotificationState(): Promise<NotificationState> {
  await stateQueue;
  return loadState();
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

async function sendPushMessages(
  notification: Pick<StoredNotification, "id" | "title" | "body">,
  devices: DeviceRegistration[],
  extraData?: Record<string, unknown>,
): Promise<PushResult> {
  const result: PushResult = { accepted: 0, failed: 0, invalidTokens: new Set() };
  for (const batch of chunk(devices, 100)) {
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Accept-Encoding": "gzip, deflate",
        },
        body: JSON.stringify(batch.map((device) => ({
          to: device.token,
          sound: "default",
          title: notification.title,
          body: notification.body,
          priority: "high",
          channelId: "school_alerts_v2",
          badge: 1,
          ttl: 86400,
          _displayInForeground: true,
          data: { notificationId: notification.id, screen: "notifications", ...(extraData ?? {}) },
        }))),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        result.failed += batch.length;
        logger.warn({ status: response.status, count: batch.length }, "Expo push delivery request failed");
        continue;
      }

      const payload = await response.json() as { data?: Array<{
        status?: string;
        details?: { error?: string };
      }> };
      const tickets = Array.isArray(payload.data) ? payload.data : [];
      const ticketErrors: Record<string, number> = {};
      for (let index = 0; index < batch.length; index += 1) {
        const ticket = tickets[index];
        if (ticket?.status === "ok") {
          result.accepted += 1;
        } else {
          result.failed += 1;
          const errorCode = ticket?.details?.error ?? ticket?.status ?? "MissingPushTicket";
          ticketErrors[errorCode] = (ticketErrors[errorCode] ?? 0) + 1;
          if (errorCode === "DeviceNotRegistered") {
            result.invalidTokens.add(batch[index].token);
          }
        }
      }
      if (Object.keys(ticketErrors).length > 0) {
        logger.warn(
          { errorCounts: ticketErrors },
          "Expo push tickets returned errors",
        );
      }
    } catch (error) {
      result.failed += batch.length;
      logger.warn({ error, count: batch.length }, "Expo push service could not be reached");
    }
  }
  return result;
}

async function createAndDeliver(input: {
  title: string;
  body: string;
  teacherId: string | null;
  source: "manual" | "daily";
  scheduleDate?: string;
}): Promise<{
  notificationId: string;
  targetCount: number;
  pushAccepted: number;
  pushFailed: number;
  inAppCount: number;
}> {
  const teachers = await getAdapter().teachers.listLite();
  const recipients = input.teacherId
    ? teachers.filter((teacher) => String(teacher.id) === input.teacherId)
    : teachers;
  const teacherIds = recipients.map((teacher) => String(teacher.id));
  const notification: StoredNotification = {
    id: randomUUID(),
    title: input.title,
    body: input.body,
    sentAt: new Date().toISOString(),
    teacherIds,
    readAt: {},
    source: input.source,
    pushAccepted: 0,
    pushFailed: 0,
    ...(input.scheduleDate ? { scheduleDate: input.scheduleDate } : {}),
  };

  const devices = await updateState((state) => {
    state.notifications.unshift(notification);
    state.notifications = state.notifications.slice(0, MAX_HISTORY);
    const recipientsSet = new Set(teacherIds);
    return state.devices.filter((device) => recipientsSet.has(device.teacherId));
  });

  const pushResult = await sendPushMessages(notification, devices);
  await updateState((state) => {
    const saved = state.notifications.find((item) => item.id === notification.id);
    if (saved) {
      saved.pushAccepted = pushResult.accepted;
      saved.pushFailed = pushResult.failed;
    }
    if (pushResult.invalidTokens.size > 0) {
      state.devices = state.devices.filter((device) => !pushResult.invalidTokens.has(device.token));
    }
  });

  return {
    notificationId: notification.id,
    targetCount: teacherIds.length,
    pushAccepted: pushResult.accepted,
    pushFailed: pushResult.failed,
    inAppCount: teacherIds.length,
  };
}

export async function sendTeacherNotification(input: {
  title: string;
  body: string;
  teacherId: string | null;
}): Promise<{
  notificationId: string;
  targetCount: number;
  pushAccepted: number;
  pushFailed: number;
  inAppCount: number;
}> {
  return createAndDeliver({ ...input, source: "manual" });
}

export async function saveDailyNotificationSchedule(input: {
  id?: string;
  enabled: boolean;
  title: string;
  body: string;
  time: string;
  teacherId: string | null;
}): Promise<DailyNotificationSchedule> {
  return updateState((state) => {
    const normalizedId = typeof input.id === "string" && input.id.trim() ? input.id.trim() : undefined;
    const existing = normalizedId ? state.schedules.find((s) => s.id === normalizedId) : undefined;
    let target: DailyNotificationSchedule;

    if (existing) {
      const isConfigChanged =
        existing.time !== input.time ||
        existing.title !== input.title ||
        existing.body !== input.body ||
        existing.teacherId !== input.teacherId;

      existing.enabled = input.enabled;
      existing.title = input.title;
      existing.body = input.body;
      existing.time = input.time;
      existing.teacherId = input.teacherId;
      if (isConfigChanged) {
        existing.lastSentDate = null;
      }
      target = existing;
    } else {
      target = {
        id: normalizedId || randomUUID(),
        enabled: input.enabled,
        title: input.title,
        body: input.body,
        time: input.time,
        timeZone: defaultTimeZone,
        teacherId: input.teacherId,
        lastSentDate: null,
        createdAt: new Date().toISOString(),
      };
      state.schedules.push(target);
    }

    state.schedule = state.schedules[0] ?? target;
    return target;
  });
}

export async function deleteDailyNotificationSchedule(id: string): Promise<boolean> {
  return updateState((state) => {
    const idx = state.schedules.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    state.schedules.splice(idx, 1);
    if (state.schedules.length > 0) {
      state.schedule = state.schedules[0];
    } else {
      state.schedule = emptyState().schedule;
    }
    return true;
  });
}

export async function registerNotificationDevice(
  teacherId: string,
  token: string,
  role?: "admin" | "teacher",
): Promise<void> {
  await updateState((state) => {
    state.devices = state.devices.filter((device) => device.token !== token);
    state.devices.push({
      teacherId,
      ...(role ? { role } : {}),
      token,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function sendAdminManualPaymentAlert(input: {
  paymentId: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber?: string;
  feeTypeName: string;
  amount: number;
  transactionId: string;
}): Promise<{ alert: AdminAlertNotification; pushAccepted: number; pushFailed: number }> {
  const formattedAmt = `₹${Math.round(Number(input.amount || 0)).toLocaleString("en-IN")}`;
  const classLabel = input.className ? ` (Class ${input.className})` : "";
  const alert: AdminAlertNotification = {
    id: randomUUID(),
    type: "manual_payment",
    title: `Manual Fee Payment: ${formattedAmt}`,
    body: `${input.studentName}${classLabel} submitted ${formattedAmt} for ${input.feeTypeName}. UTR: ${input.transactionId}. Tap to verify & approve.`,
    sentAt: new Date().toISOString(),
    readAt: {},
    paymentId: input.paymentId,
    studentId: input.studentId,
    studentName: input.studentName,
    className: input.className,
    amount: input.amount,
    transactionId: input.transactionId,
    feeTypeName: input.feeTypeName,
    screen: "admin-payment-gateway",
  };

  let teacherIdSet = new Set<string>();
  try {
    const teachers = await getAdapter().teachers.listLite();
    teacherIdSet = new Set(teachers.map((t: any) => String(t.id)));
  } catch {
    // ignore fallback error
  }

  const adminDevices = await updateState((state) => {
    state.adminAlerts.unshift(alert);
    state.adminAlerts = state.adminAlerts.slice(0, MAX_HISTORY);
    return state.devices.filter(
      (device) =>
        device.role === "admin" ||
        (!device.role && !teacherIdSet.has(String(device.teacherId))),
    );
  });

  if (adminDevices.length === 0) {
    return { alert, pushAccepted: 0, pushFailed: 0 };
  }

  void sendPushMessages(alert, adminDevices, {
    screen: "admin-payment-gateway",
    paymentId: input.paymentId,
    type: "manual_payment",
  })
    .then(async (pushResult) => {
      if (pushResult.invalidTokens.size > 0) {
        await updateState((state) => {
          state.devices = state.devices.filter((device) => !pushResult.invalidTokens.has(device.token));
        });
      }
    })
    .catch((err) => {
      logger.warn({ err }, "Background admin manual payment push failed");
    });

  return { alert, pushAccepted: adminDevices.length, pushFailed: 0 };
}

export async function markAdminAlertRead(id: string, adminId: string): Promise<boolean> {
  return updateState((state) => {
    const alert = state.adminAlerts.find((item) => item.id === id);
    if (!alert) return false;
    alert.readAt[adminId] = new Date().toISOString();
    return true;
  }, (updated) => updated);
}

export async function markAllAdminAlertsRead(adminId: string): Promise<number> {
  return updateState((state) => {
    const now = new Date().toISOString();
    let count = 0;
    for (const alert of state.adminAlerts) {
      if (!alert.readAt[adminId]) {
        alert.readAt[adminId] = now;
        count += 1;
      }
    }
    return count;
  }, (count) => count > 0);
}

export async function markAdminAlertsReadByPaymentId(
  paymentId: string,
  adminId: string,
): Promise<void> {
  if (!paymentId) return;
  await updateState((state) => {
    const now = new Date().toISOString();
    let changed = false;
    for (const alert of state.adminAlerts) {
      if (alert.paymentId === paymentId && !alert.readAt[adminId]) {
        alert.readAt[adminId] = now;
        changed = true;
      }
    }
    return changed;
  }, (changed) => changed);
}

export async function deleteAdminAlert(id: string): Promise<boolean> {
  return updateState((state) => {
    const idx = state.adminAlerts.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    state.adminAlerts.splice(idx, 1);
    return true;
  }, (deleted) => deleted);
}

export async function deleteAdminAlertsByPaymentIds(paymentIds: string[]): Promise<void> {
  if (!paymentIds.length) return;
  const idSet = new Set(paymentIds.map(String));
  await updateState((state) => {
    const before = state.adminAlerts.length;
    state.adminAlerts = state.adminAlerts.filter(
      (alert) => !alert.paymentId || !idSet.has(String(alert.paymentId)),
    );
    return state.adminAlerts.length !== before;
  }, (changed) => changed);
}

export async function markNotificationRead(id: string, teacherId: string): Promise<boolean> {
  return updateState((state) => {
    const notification = state.notifications.find((item) => item.id === id);
    if (!notification || !notification.teacherIds.includes(teacherId)) return false;
    notification.readAt[teacherId] = new Date().toISOString();
    return true;
  });
}

export async function editStoredNotification(
  id: string,
  title: string,
  body: string,
): Promise<boolean> {
  return updateState((state) => {
    const notification = state.notifications.find((item) => item.id === id);
    if (!notification) return false;
    notification.title = title;
    notification.body = body;
    return true;
  }, (updated) => updated);
}

export async function deleteStoredNotification(id: string): Promise<boolean> {
  return updateState((state) => {
    const index = state.notifications.findIndex((item) => item.id === id);
    if (index === -1) return false;
    state.notifications.splice(index, 1);
    return true;
  }, (deleted) => deleted);
}

export async function hideNotificationForTeacher(id: string, teacherId: string): Promise<boolean> {
  return updateState((state) => {
    const notification = state.notifications.find((item) => item.id === id);
    if (!notification || !notification.teacherIds.includes(teacherId)) return false;
    notification.hiddenFor ??= [];
    if (!notification.hiddenFor.includes(teacherId)) notification.hiddenFor.push(teacherId);
    return true;
  });
}

function getSchoolClock(timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

let schedulerRunning = false;

export async function runDailyNotificationScheduler(): Promise<void> {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    // Fast pre-check via cached notification state before entering the write queue
    const previewState = await getNotificationState();
    const hasDueSchedule = previewState.schedules.some((schedule) => {
      if (!schedule.enabled || !schedule.title.trim() || !schedule.body.trim()) return false;
      const local = getSchoolClock(schedule.timeZone || defaultTimeZone);
      return local.time >= schedule.time && schedule.lastSentDate !== local.date;
    });
    if (!hasDueSchedule) return;

    const dueItems = await updateState((state) => {
      const dueList: Array<{
        scheduleId: string;
        title: string;
        body: string;
        teacherId: string | null;
        date: string;
      }> = [];

      for (const schedule of state.schedules) {
        if (!schedule.enabled || !schedule.title.trim() || !schedule.body.trim()) continue;
        const local = getSchoolClock(schedule.timeZone || defaultTimeZone);
        if (local.time < schedule.time || schedule.lastSentDate === local.date) continue;
        schedule.lastSentDate = local.date;
        dueList.push({
          scheduleId: schedule.id || "default",
          title: schedule.title,
          body: schedule.body,
          teacherId: schedule.teacherId,
          date: local.date,
        });
      }

      if (state.schedules[0]) {
        state.schedule = state.schedules[0];
      }
      return dueList;
    }, (items) => items.length > 0);

    for (const item of dueItems) {
      try {
        const result = await createAndDeliver({
          title: item.title,
          body: item.body,
          teacherId: item.teacherId,
          source: "daily",
          scheduleDate: item.date,
        });
        logger.info(
          { scheduleId: item.scheduleId, date: item.date, targetCount: result.targetCount, pushAccepted: result.pushAccepted },
          "Daily scheduled teacher notification sent",
        );
      } catch (itemError) {
        logger.error({ error: itemError, scheduleId: item.scheduleId }, "Failed delivering scheduled notification");
      }
    }
  } catch (error) {
    logger.error({ error }, "Daily teacher notification scheduler failed");
  } finally {
    schedulerRunning = false;
  }
}

export { TIME_PATTERN, isExpoToken };
