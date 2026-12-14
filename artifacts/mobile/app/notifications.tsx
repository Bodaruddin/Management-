import React, { useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getGetAdminNotificationsQueryKey,
  getGetTeacherNotificationInboxQueryKey,
  useDeleteAdminNotification,
  useDeleteTeacherInboxNotification,
  useEditAdminNotification,
  useGetAdminNotifications,
  useGetTeacherNotificationInbox,
  useMarkTeacherNotificationRead,
  useRegisterTeacherNotificationDevice,
  useSaveDailyNotificationSchedule,
  useSendTeacherNotification,
} from "@workspace/api-client-react";
import { useAuth } from "@/context/AuthContext";
import {
  getExpoPushToken,
  isAndroidExpoGo,
  requestPushPermission,
} from "@/utils/pushNotifications";
import AdminStudentNotificationsPanel from "@/components/AdminStudentNotificationsPanel";

type DeleteTarget = {
  id: string;
  title: string;
  scope: "all" | "mine";
};

const C = {
  navy: "#0F2456",
  blue: "#2563EB",
  paleBlue: "#EFF6FF",
  gold: "#C8A040",
  ink: "#15213B",
  muted: "#64748B",
  border: "#E2E8F0",
  page: "#F5F7FB",
  white: "#FFFFFF",
  green: "#047857",
  paleGreen: "#ECFDF5",
  red: "#B91C1C",
  paleRed: "#FEF2F2",
};

const inputStyle = {
  minHeight: 48,
  borderWidth: 1,
  borderColor: C.border,
  borderRadius: 12,
  backgroundColor: C.white,
  paddingHorizontal: 14,
  paddingVertical: 12,
  color: C.ink,
  fontSize: 15,
} as const;

function RecipientChooser({
  teachers,
  selected,
  onSelect,
}: {
  teachers: Array<{ id: string; name: string }>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => onSelect(null)}
        style={[s.recipientChip, selected === null && s.recipientChipActive]}
      >
        <Feather name="users" size={14} color={selected === null ? C.white : C.muted} />
        <Text style={[s.recipientText, selected === null && s.recipientTextActive]}>All teachers</Text>
      </Pressable>
      {teachers.map((teacher) => {
        const active = selected === teacher.id;
        return (
          <Pressable
            key={teacher.id}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(teacher.id)}
            style={[s.recipientChip, active && s.recipientChipActive]}
          >
            <Text style={[s.recipientText, active && s.recipientTextActive]} numberOfLines={1}>
              {teacher.name}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { user, isLoading, authenticatedFetch } = useAuth();
  const isAdmin = user?.role === "admin";
  const adminQuery = useGetAdminNotifications({
    query: {
      queryKey: getGetAdminNotificationsQueryKey(),
      enabled: Boolean(isAdmin),
      refetchInterval: 180_000,
      refetchIntervalInBackground: false,
      staleTime: 120_000,
    },
  });
  const inboxQuery = useGetTeacherNotificationInbox({
    query: {
      queryKey: getGetTeacherNotificationInboxQueryKey(),
      enabled: Boolean(user?.role === "teacher"),
      refetchInterval: 180_000,
      refetchIntervalInBackground: false,
      staleTime: 120_000,
    },
  });
  const [feedback, setFeedback] = useState("");
  const [adminAudienceTab, setAdminAudienceTab] = useState<"teachers" | "students">("teachers");
  const [notificationSettingsBlocked, setNotificationSettingsBlocked] = useState(false);
  const [sendTitle, setSendTitle] = useState("");
  const [sendBody, setSendBody] = useState("");
  const [sendTeacherId, setSendTeacherId] = useState<string | null>(null);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [scheduleEnabled, setScheduleEnabled] = useState(true);
  const [scheduleTitle, setScheduleTitle] = useState("");
  const [scheduleBody, setScheduleBody] = useState("");
  const [scheduleTime, setScheduleTime] = useState("08:00");
  const [scheduleTeacherId, setScheduleTeacherId] = useState<string | null>(null);
  const [scheduleFormError, setScheduleFormError] = useState("");
  const [deletingScheduleId, setDeletingScheduleId] = useState<string | null>(null);
  const unreadInboxCount = inboxQuery.data?.notifications?.filter((item) => !item.read).length ?? 0;
  const adminAlerts: Array<{
    id: string;
    type?: string;
    title: string;
    body: string;
    sentAt: string;
    read?: boolean;
    paymentId?: string | null;
    studentName?: string | null;
    className?: string | null;
    amount?: number | null;
    transactionId?: string | null;
    feeTypeName?: string | null;
    screen?: string | null;
  }> = Array.isArray((adminQuery.data as any)?.adminAlerts)
    ? (adminQuery.data as any).adminAlerts
    : [];
  const unreadAdminAlertCount = adminAlerts.filter((a) => !a.read).length;
  const adminNotificationCount = adminQuery.data?.history?.length ?? 0;
  const bellCount = isAdmin ? unreadAdminAlertCount : unreadInboxCount;
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);

  const handleOpenAdminAlert = async (alert: (typeof adminAlerts)[number]) => {
    if (!alert.read) {
      setBusyAlertId(alert.id);
      try {
        await authenticatedFetch(`/notifications/admin/alerts/${encodeURIComponent(alert.id)}/read`, {
          method: "PATCH",
        });
        void adminQuery.refetch();
      } catch {
        // continue navigation even if mark-read fails
      } finally {
        setBusyAlertId(null);
      }
    }
    router.push((alert.screen === "admin-payment-gateway" ? "/admin-payment-gateway" : "/admin-payment-gateway") as any);
  };

  const handleMarkAllAdminAlertsRead = async () => {
    setMarkingAllRead(true);
    try {
      await authenticatedFetch("/notifications/admin/alerts/read-all", { method: "POST" });
      await adminQuery.refetch();
    } catch {
      setFeedback("Could not mark alerts as read.");
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleDeleteAdminAlert = async (id: string) => {
    setBusyAlertId(id);
    try {
      const res = await authenticatedFetch(`/notifications/admin/alerts/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete alert");
      await adminQuery.refetch();
    } catch {
      setFeedback("Could not delete notification alert.");
    } finally {
      setBusyAlertId(null);
    }
  };
  const [editingNotification, setEditingNotification] = useState<{ id: string } | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null);
  const [actionError, setActionError] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isDeletingNotification, setIsDeletingNotification] = useState(false);
  const editMutation = useEditAdminNotification();
  const deleteAdminMutation = useDeleteAdminNotification();
  const deleteTeacherMutation = useDeleteTeacherInboxNotification();

  const sendMutation = useSendTeacherNotification({
    mutation: {
      onSuccess: (result) => {
        const pushStatus = result.pushAccepted === 0 && result.pushFailed === 0
          ? "No recipient phone is registered for push yet. Teachers must enable alerts in the installed app."
          : `Expo accepted ${result.pushAccepted} push alert${result.pushAccepted === 1 ? "" : "s"}; ${result.pushFailed} failed.`;
        setFeedback(`Saved for ${result.inAppCount} teacher${result.inAppCount === 1 ? "" : "s"}. ${pushStatus}`);
        setSendTitle("");
        setSendBody("");
        void adminQuery.refetch();
      },
      onError: (error) => setFeedback(errorText(error, "Could not send the notification.")),
    },
  });
  const scheduleMutation = useSaveDailyNotificationSchedule({
    mutation: {
      onSuccess: (saved) => {
        setScheduleFormError("");
        setShowScheduleForm(false);
        setEditingScheduleId(null);
        setFeedback(saved.enabled ? "Daily notification schedule saved." : "Daily notification schedule turned off.");
        void adminQuery.refetch();
      },
      onError: (error) => {
        const msg = errorText(error, "Could not save the daily schedule.");
        setScheduleFormError(msg);
        setFeedback(msg);
      },
    },
  });
  const markReadMutation = useMarkTeacherNotificationRead({
    mutation: {
      onSuccess: () => void inboxQuery.refetch(),
      onError: (error) => setFeedback(errorText(error, "Could not mark this notification as read.")),
    },
  });
  const registerMutation = useRegisterTeacherNotificationDevice({
    mutation: {
      onSuccess: async () => {
        setFeedback("Push notifications are enabled on this device.");
        await inboxQuery.refetch();
      },
      onError: (error) => setFeedback(errorText(error, "Could not enable push notifications.")),
    },
  });

  const teachers = adminQuery.data?.teachers ?? [];
  const schedulesList = adminQuery.data?.schedules ?? (adminQuery.data?.schedule && (adminQuery.data.schedule.title || adminQuery.data.schedule.enabled) ? [adminQuery.data.schedule] : []);
  const contentTop = (Platform.OS === "web" ? 20 : insets.top) + 14;
  const contentBottom = (Platform.OS === "web" ? 28 : insets.bottom) + 24;

  const sendNow = () => {
    const title = sendTitle.trim();
    const body = sendBody.trim();
    if (!title || !body) {
      setFeedback("Add a title and message before sending.");
      return;
    }
    sendMutation.mutate({ data: { title, body, teacherId: sendTeacherId } });
  };

  const openNewScheduleForm = () => {
    setScheduleFormError("");
    setEditingScheduleId(null);
    setScheduleEnabled(true);
    setScheduleTitle("");
    setScheduleBody("");
    setScheduleTime("08:30");
    setScheduleTeacherId(null);
    setShowScheduleForm(true);
  };

  const openEditSchedule = (item: any) => {
    setScheduleFormError("");
    setEditingScheduleId(item.id ?? null);
    setScheduleEnabled(item.enabled);
    setScheduleTitle(item.title);
    setScheduleBody(item.body);
    setScheduleTime(item.time);
    setScheduleTeacherId(item.teacherId ?? null);
    setShowScheduleForm(true);
  };

  const saveSchedule = () => {
    const trimmedTime = scheduleTime.trim();
    const normalizedTime = /^\d:[0-5]\d$/.test(trimmedTime) ? `0${trimmedTime}` : trimmedTime;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(normalizedTime)) {
      const msg = "Enter a valid time in 24-hour format, such as 08:30 or 14:00.";
      setScheduleFormError(msg);
      setFeedback(msg);
      return;
    }
    const cleanTitle = scheduleTitle.trim();
    const cleanBody = scheduleBody.trim();
    if (!cleanTitle || !cleanBody) {
      const msg = "Add a title and message for the daily notification.";
      setScheduleFormError(msg);
      setFeedback(msg);
      return;
    }
    setScheduleFormError("");
    scheduleMutation.mutate({
      data: {
        ...(editingScheduleId ? { id: editingScheduleId } : {}),
        enabled: scheduleEnabled,
        title: cleanTitle,
        body: cleanBody,
        time: normalizedTime,
        teacherId: scheduleTeacherId,
      },
    });
  };

  const toggleSchedule = (item: any) => {
    scheduleMutation.mutate({
      data: {
        id: item.id,
        enabled: !item.enabled,
        title: item.title,
        body: item.body,
        time: item.time,
        teacherId: item.teacherId,
      },
    });
  };

  const deleteSchedule = async (id: string) => {
    if (deletingScheduleId) return;
    setDeletingScheduleId(id);
    try {
      const res = await authenticatedFetch(`/notifications/schedule/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        let message = "Could not delete schedule.";
        try {
          const errBody = await res.json();
          if (errBody && typeof errBody.error === "string" && errBody.error) {
            message = errBody.error;
          }
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(message);
      }
      if (editingScheduleId === id) {
        setShowScheduleForm(false);
        setEditingScheduleId(null);
      }
      setFeedback("Scheduled notification removed.");
      await adminQuery.refetch();
    } catch (err) {
      setFeedback(errorText(err, "Could not delete schedule."));
    } finally {
      setDeletingScheduleId(null);
    }
  };

  const enablePush = async () => {
    setFeedback("");
    setNotificationSettingsBlocked(false);
    if (Platform.OS === "web") {
      setFeedback("Push setup is available in the installed mobile app. Your in-app inbox still works here.");
      return;
    }
    if (isAndroidExpoGo()) {
      setFeedback(
        "Android remote push is unavailable in Expo Go. Install a development or release build to receive phone alerts.",
      );
      return;
    }
    try {
      const permission = await requestPushPermission();
      if (!permission.granted) {
        const blocked = !permission.canAskAgain;
        setNotificationSettingsBlocked(blocked);
        setFeedback(
          blocked
            ? "Notifications are blocked for this app. Open phone settings to allow school alerts."
            : "Allow notifications in your device settings to receive push alerts.",
        );
        return;
      }
      const token = await getExpoPushToken();
      await registerMutation.mutateAsync({ data: { token } });
    } catch (error) {
      setFeedback(errorText(error, "Could not enable push notifications on this device."));
    }
  };

  const openNotificationSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      setFeedback("Open this app’s notification settings from your phone settings.");
    }
  };

  const openEdit = (item: { id: string; title: string; body: string }) => {
    setActionError("");
    setEditingNotification({ id: item.id });
    setEditTitle(item.title);
    setEditBody(item.body);
  };

  const saveEdit = async () => {
    if (!editingNotification || isSavingEdit) return;
    const title = editTitle.trim();
    const body = editBody.trim();
    if (!title || !body) {
      setActionError("Add a title and message before saving.");
      return;
    }
    if (title.length > 100 || body.length > 500) {
      setActionError("Title must be 1–100 characters and message 1–500 characters.");
      return;
    }

    setIsSavingEdit(true);
    setActionError("");
    try {
      await editMutation.mutateAsync({
        id: editingNotification.id,
        data: { title, body },
      });
      setEditingNotification(null);
      setFeedback("Updated the saved inbox message. Push alerts already delivered are unchanged.");
      await adminQuery.refetch();
    } catch (error) {
      setActionError(errorText(error, "Could not update the notification."));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const deleteNotification = async () => {
    if (!pendingDelete || isDeletingNotification) return;
    const target = pendingDelete;

    setIsDeletingNotification(true);
    setActionError("");
    try {
      const mutation = target.scope === "all" ? deleteAdminMutation : deleteTeacherMutation;
      await mutation.mutateAsync({ id: target.id });
      setPendingDelete(null);
      setFeedback(
        target.scope === "all"
          ? "Removed from all teacher inboxes and admin history. Delivered push alerts cannot be recalled."
          : "Removed from your inbox. Other recipients are not affected.",
      );
      await (target.scope === "all" ? adminQuery.refetch() : inboxQuery.refetch());
    } catch (error) {
      setActionError(errorText(error, "Could not delete the notification."));
    } finally {
      setIsDeletingNotification(false);
    }
  };

  if (isLoading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={C.blue} />
      </View>
    );
  }

  if (!user) {
    return (
      <View style={s.center}>
        <Feather name="lock" size={28} color={C.muted} />
        <Text style={s.emptyTitle}>Sign in to view notifications</Text>
        <Pressable style={s.primaryButton} onPress={() => router.replace("/login" as any)}>
          <Text style={s.primaryButtonText}>Go to sign in</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={s.page}
        contentContainerStyle={[s.pageContent, { paddingTop: contentTop, paddingBottom: contentBottom }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={s.container}>
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={s.backButton}
          >
            <Feather name="arrow-left" size={20} color={C.navy} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>{isAdmin ? "ADMIN TOOLS" : "TEACHER INBOX"}</Text>
            <Text style={s.pageTitle}>Notifications</Text>
          </View>
          <View style={s.headerIcon}>
            <Feather name="bell" size={19} color={C.blue} />
            {bellCount > 0 && (
              <View style={s.bellBadge}>
                <Text style={s.bellBadgeText}>{bellCount > 99 ? "99+" : bellCount}</Text>
              </View>
            )}
          </View>
        </View>

        {!!feedback && (
          <View style={s.feedback}>
            <Feather name="info" size={16} color={C.navy} />
            <Text style={s.feedbackText}>{feedback}</Text>
            <Pressable accessibilityLabel="Dismiss message" onPress={() => setFeedback("")}>
              <Feather name="x" size={16} color={C.muted} />
            </Pressable>
          </View>
        )}

        {isAdmin ? (
          <>
            <View style={s.audienceTabs}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: adminAudienceTab === "teachers" }}
                onPress={() => setAdminAudienceTab("teachers")}
                style={[s.audienceTabBtn, adminAudienceTab === "teachers" && s.audienceTabBtnActive]}
              >
                <Feather
                  name="briefcase"
                  size={15}
                  color={adminAudienceTab === "teachers" ? C.white : C.navy}
                />
                <Text
                  style={[
                    s.audienceTabText,
                    adminAudienceTab === "teachers" && s.audienceTabTextActive,
                  ]}
                >
                  Teachers
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: adminAudienceTab === "students" }}
                onPress={() => setAdminAudienceTab("students")}
                style={[
                  s.audienceTabBtn,
                  adminAudienceTab === "students" && s.audienceTabBtnStudentsActive,
                ]}
              >
                <Feather
                  name="users"
                  size={15}
                  color={adminAudienceTab === "students" ? C.white : C.navy}
                />
                <Text
                  style={[
                    s.audienceTabText,
                    adminAudienceTab === "students" && s.audienceTabTextActive,
                  ]}
                >
                  Students
                </Text>
              </Pressable>
            </View>

            {adminAudienceTab === "students" ? (
              <AdminStudentNotificationsPanel onFeedback={setFeedback} />
            ) : (
              <>
            {adminQuery.isLoading && (
              <View style={s.loadingRow}>
                <ActivityIndicator color={C.blue} />
                <Text style={s.mutedText}>Loading notification settings…</Text>
              </View>
            )}
            {adminQuery.isError && (
              <Pressable style={s.errorCard} onPress={() => void adminQuery.refetch()}>
                <Feather name="alert-circle" size={18} color={C.red} />
                <Text style={s.errorText}>Could not load notification settings. Tap to retry.</Text>
              </Pressable>
            )}

            <View style={s.card}>
              <View style={s.cardHeading}>
                <View style={[s.cardIcon, { backgroundColor: "#FEF3C7" }]}>
                  <Feather name="credit-card" size={17} color="#B45309" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Student Payment Alerts</Text>
                  <Text style={s.cardSubtitle}>
                    Instant alerts when students submit manual QR / UPI fee payments.
                  </Text>
                </View>
                {unreadAdminAlertCount > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    disabled={markingAllRead}
                    onPress={() => void handleMarkAllAdminAlertsRead()}
                    style={s.markAllBadge}
                  >
                    <Text style={s.markAllBadgeText}>
                      {markingAllRead ? "…" : `Mark ${unreadAdminAlertCount} read`}
                    </Text>
                  </Pressable>
                )}
              </View>

              {adminAlerts.length === 0 ? (
                <Text style={s.emptyInline}>No student manual payment alerts yet.</Text>
              ) : (
                adminAlerts.map((alert) => {
                  const busy = busyAlertId === alert.id;
                  return (
                    <View
                      key={alert.id}
                      style={[s.inboxItem, !alert.read && s.inboxItemUnread]}
                    >
                      <View style={s.inboxItemHeading}>
                        {!alert.read && <View style={s.unreadDot} />}
                        <Text style={s.inboxTitle}>{alert.title}</Text>
                      </View>
                      <Text style={s.inboxBody}>{alert.body}</Text>
                      <View style={s.inboxBottom}>
                        <Text style={s.historyMeta}>{formatDate(alert.sentAt)}</Text>
                        <View style={s.itemActions}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            onPress={() => void handleOpenAdminAlert(alert)}
                            style={s.reviewAlertAction}
                          >
                            <Feather name="check-circle" size={12} color={C.white} />
                            <Text style={s.reviewAlertActionText}>Verify & Approve</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Delete payment alert"
                            disabled={busy}
                            onPress={() => void handleDeleteAdminAlert(alert.id)}
                            style={[s.editAction, s.deleteAction]}
                          >
                            <Feather name="trash-2" size={12} color={C.red} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View style={s.card}>
              <View style={s.cardHeading}>
                <View style={[s.cardIcon, { backgroundColor: C.paleBlue }]}>
                  <Feather name="send" size={17} color={C.blue} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Send a notification</Text>
                  <Text style={s.cardSubtitle}>Deliver now to a teacher or the whole staff.</Text>
                </View>
              </View>
              <Text style={s.fieldLabel}>Recipient</Text>
              {teachers.length > 0 ? (
                <RecipientChooser teachers={teachers} selected={sendTeacherId} onSelect={setSendTeacherId} />
              ) : (
                <Text style={s.mutedText}>No teacher accounts are available yet.</Text>
              )}
              {teachers.length > 0 && (
                <Text style={s.helperText}>
                  {sendTeacherId
                    ? teachers.find((teacher) => teacher.id === sendTeacherId)?.hasPushToken
                      ? "This teacher has a phone registered for push alerts."
                      : "This teacher has not registered a phone for push alerts."
                    : `${teachers.filter((teacher) => teacher.hasPushToken).length} of ${teachers.length} teachers have a phone registered for push alerts.`}
                </Text>
              )}
              <Text style={s.fieldLabel}>Title</Text>
              <TextInput
                value={sendTitle}
                onChangeText={setSendTitle}
                placeholder="e.g. Staff meeting"
                placeholderTextColor="#94A3B8"
                maxLength={100}
                style={inputStyle}
              />
              <Text style={s.fieldLabel}>Message</Text>
              <TextInput
                value={sendBody}
                onChangeText={setSendBody}
                placeholder="Write the announcement for teachers…"
                placeholderTextColor="#94A3B8"
                maxLength={500}
                multiline
                textAlignVertical="top"
                style={[inputStyle, { minHeight: 104 }]}
              />
              <Text style={s.characterCount}>{sendBody.length}/500</Text>
              <Pressable
                accessibilityRole="button"
                disabled={sendMutation.isPending || teachers.length === 0}
                onPress={sendNow}
                style={[s.primaryButton, (sendMutation.isPending || teachers.length === 0) && s.disabledButton]}
              >
                {sendMutation.isPending
                  ? <ActivityIndicator color={C.white} />
                  : <Feather name="send" size={16} color={C.white} />}
                <Text style={s.primaryButtonText}>
                  {sendMutation.isPending ? "Sending…" : "Send now"}
                </Text>
              </Pressable>
              <Text style={s.helperText}>Every recipient also gets this message in their app inbox.</Text>
            </View>

            <View style={s.card}>
              <View style={s.cardHeading}>
                <View style={[s.cardIcon, { backgroundColor: "#FEF3C7" }]}>
                  <Feather name="clock" size={17} color="#A16207" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={s.cardTitle}>Daily schedules</Text>
                    {schedulesList.filter((s: any) => s.enabled).length > 0 && (
                      <View style={{
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                        backgroundColor: C.paleGreen,
                      }}>
                        <Text style={{ fontSize: 10, fontWeight: "800", color: C.green }}>
                          {schedulesList.filter((s: any) => s.enabled).length} ACTIVE
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={s.cardSubtitle}>Automatically send alerts to teachers at scheduled times every day.</Text>
                </View>
                {!showScheduleForm && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={openNewScheduleForm}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                      backgroundColor: C.blue,
                      paddingHorizontal: 11,
                      paddingVertical: 7,
                      borderRadius: 9,
                    }}
                  >
                    <Feather name="plus" size={14} color="#fff" />
                    <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>Add schedule</Text>
                  </Pressable>
                )}
              </View>

              {/* List of scheduled notifications */}
              {schedulesList.length === 0 && !showScheduleForm ? (
                <View style={{ paddingVertical: 18, alignItems: "center" }}>
                  <Text style={s.mutedText}>No daily notifications scheduled yet.</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={openNewScheduleForm}
                    style={[s.secondaryButton, { marginTop: 10 }]}
                  >
                    <Feather name="plus" size={15} color={C.navy} />
                    <Text style={s.secondaryButtonText}>Create first schedule</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ gap: 10, marginBottom: showScheduleForm ? 14 : 0 }}>
                  {schedulesList.map((item: any, idx: number) => {
                    const recipientName = item.teacherId
                      ? teachers.find((t) => t.id === item.teacherId)?.name ?? "1 teacher"
                      : "All teachers";
                    return (
                      <View
                        key={item.id || `schedule-${idx}`}
                        style={{
                          backgroundColor: "#F8FAFC",
                          borderRadius: 12,
                          padding: 12,
                          borderWidth: 1.5,
                          borderColor: item.enabled ? "#BFDBFE" : "#E2E8F0",
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <View style={{
                              backgroundColor: item.enabled ? C.blue : "#94A3B8",
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 6,
                            }}>
                              <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>{item.time}</Text>
                            </View>
                            <View style={{
                              backgroundColor: item.enabled ? C.paleGreen : "#F1F5F9",
                              paddingHorizontal: 6,
                              paddingVertical: 2,
                              borderRadius: 4,
                            }}>
                              <Text style={{
                                color: item.enabled ? C.green : C.muted,
                                fontSize: 10,
                                fontWeight: "800",
                              }}>
                                {item.enabled ? "ACTIVE" : "PAUSED"}
                              </Text>
                            </View>
                          </View>
                          <Switch
                            value={item.enabled}
                            onValueChange={() => toggleSchedule(item)}
                            trackColor={{ false: "#CBD5E1", true: C.blue }}
                            thumbColor={C.white}
                            accessibilityLabel={`Toggle schedule ${item.title}`}
                          />
                        </View>

                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E293B", marginBottom: 2 }}>
                          {item.title}
                        </Text>
                        <Text style={{ fontSize: 12, color: "#64748B", marginBottom: 8 }} numberOfLines={2}>
                          {item.body}
                        </Text>

                        <View style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          borderTopWidth: 1,
                          borderTopColor: "#E2E8F0",
                          paddingTop: 8,
                        }}>
                          <Text style={{ fontSize: 11, color: "#475569", fontWeight: "600" }}>
                            To: {recipientName}
                          </Text>
                          <View style={{ flexDirection: "row", gap: 12 }}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Test popup"
                              onPress={() => {
                                sendMutation.mutate({
                                  data: {
                                    title: `[Alert] ${item.title}`,
                                    body: item.body,
                                    teacherId: item.teacherId,
                                  },
                                });
                              }}
                              style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                            >
                              <Feather name="bell" size={12} color={C.blue} />
                              <Text style={{ fontSize: 11, fontWeight: "700", color: C.blue }}>Test</Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Edit schedule"
                              onPress={() => openEditSchedule(item)}
                              style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                            >
                              <Feather name="edit-2" size={12} color={C.blue} />
                              <Text style={{ fontSize: 11, fontWeight: "700", color: C.blue }}>Edit</Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Delete schedule"
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              disabled={deletingScheduleId === item.id}
                              onPress={() => item.id && void deleteSchedule(item.id)}
                              style={{ flexDirection: "row", alignItems: "center", gap: 3, opacity: deletingScheduleId === item.id ? 0.5 : 1 }}
                            >
                              {deletingScheduleId === item.id
                                ? <ActivityIndicator size="small" color={C.red} />
                                : <Feather name="trash-2" size={12} color={C.red} />}
                              <Text style={{ fontSize: 11, fontWeight: "700", color: C.red }}>
                                {deletingScheduleId === item.id ? "Deleting…" : "Delete"}
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Add / Edit schedule form */}
              {showScheduleForm && (
                <View style={{
                  backgroundColor: "#F8FAFC",
                  borderRadius: 12,
                  padding: 14,
                  marginTop: 10,
                  borderWidth: 1.5,
                  borderColor: C.blue,
                }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: "800", color: "#0F172A" }}>
                      {editingScheduleId ? "Edit scheduled notification" : "Schedule new daily notification"}
                    </Text>
                    <Pressable
                      accessibilityLabel="Close schedule form"
                      onPress={() => { setShowScheduleForm(false); setEditingScheduleId(null); }}
                    >
                      <Feather name="x" size={18} color="#64748B" />
                    </Pressable>
                  </View>

                  <Text style={s.fieldLabel}>Recipient</Text>
                  {teachers.length > 0 ? (
                    <RecipientChooser
                      teachers={teachers}
                      selected={scheduleTeacherId}
                      onSelect={setScheduleTeacherId}
                    />
                  ) : (
                    <Text style={s.mutedText}>No teacher accounts are available yet.</Text>
                  )}

                  <Text style={s.fieldLabel}>Send time (24-hour, e.g. 08:30 or 14:00)</Text>
                  <TextInput
                    value={scheduleTime}
                    onChangeText={setScheduleTime}
                    placeholder="08:30"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numbers-and-punctuation"
                    maxLength={5}
                    style={inputStyle}
                  />

                  <Text style={s.fieldLabel}>Title</Text>
                  <TextInput
                    value={scheduleTitle}
                    onChangeText={setScheduleTitle}
                    placeholder="e.g. Morning Staff Reminder"
                    placeholderTextColor="#94A3B8"
                    maxLength={100}
                    style={inputStyle}
                  />

                  <Text style={s.fieldLabel}>Message</Text>
                  <TextInput
                    value={scheduleBody}
                    onChangeText={setScheduleBody}
                    placeholder="Write the message that should go out at this time…"
                    placeholderTextColor="#94A3B8"
                    maxLength={500}
                    multiline
                    textAlignVertical="top"
                    style={[inputStyle, { minHeight: 88 }]}
                  />

                  {scheduleFormError ? (
                    <Text style={{ color: C.red, fontSize: 12, fontWeight: "600", marginTop: 8 }}>
                      {scheduleFormError}
                    </Text>
                  ) : null}

                  <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={scheduleMutation.isPending}
                      onPress={saveSchedule}
                      style={[s.primaryButton, { flex: 1 }, scheduleMutation.isPending && s.disabledPrimaryButton]}
                    >
                      {scheduleMutation.isPending
                        ? <ActivityIndicator color="#fff" />
                        : <Feather name="check" size={16} color="#fff" />}
                      <Text style={s.primaryButtonText}>
                        {scheduleMutation.isPending ? "Saving…" : (editingScheduleId ? "Update schedule" : "Save schedule")}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { setShowScheduleForm(false); setEditingScheduleId(null); }}
                      style={[s.secondaryButton, { flex: 0.6 }]}
                    >
                      <Text style={s.secondaryButtonText}>Cancel</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>

            <View style={s.card}>
              <View style={s.cardHeading}>
                <View style={[s.cardIcon, { backgroundColor: C.paleGreen }]}>
                  <Feather name="activity" size={17} color={C.green} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Recent sends</Text>
                  <Text style={s.cardSubtitle}>Latest immediate and daily notifications.</Text>
                </View>
              </View>
              <Text style={s.historyActionNote}>
                Edits change the saved inbox message only. Push alerts already delivered and future daily schedules are unchanged.
              </Text>
              {(adminQuery.data?.history.length ?? 0) === 0 ? (
                <Text style={s.emptyInline}>No notifications have been sent yet.</Text>
              ) : (
                adminQuery.data?.history.slice(0, 20).map((item) => (
                  <View key={item.id} style={s.historyItem}>
                    <View style={s.historyTop}>
                      <Text style={s.historyTitle} numberOfLines={1}>{item.title}</Text>
                      <View style={s.historyBadge}>
                        <Text style={s.historyBadgeText}>{item.source === "daily" ? "DAILY" : "SENT"}</Text>
                      </View>
                    </View>
                    <Text style={s.historyBody} numberOfLines={2}>{item.body}</Text>
                    <Text style={s.historyMeta}>
                      {item.teacherId
                        ? teachers.find((teacher) => teacher.id === item.teacherId)?.name ?? "1 teacher"
                        : `${item.recipientCount} teacher${item.recipientCount === 1 ? "" : "s"}`}
                      {" · "}{formatDate(item.sentAt)}
                    </Text>
                    <Text style={s.historyMeta}>
                      {item.pushAccepted === 0 && item.pushFailed === 0
                        ? "No registered recipient phones at send time"
                        : `Push service: ${item.pushAccepted} accepted · ${item.pushFailed} failed`}
                    </Text>
                    <View style={s.itemActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Edit notification: ${item.title}`}
                        onPress={() => openEdit(item)}
                        style={s.editAction}
                      >
                        <Feather name="edit-2" size={13} color={C.blue} />
                        <Text style={s.editActionText}>Edit</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete notification: ${item.title}`}
                        onPress={() => {
                          setActionError("");
                          setPendingDelete({ id: item.id, title: item.title, scope: "all" });
                        }}
                        style={[s.editAction, s.deleteAction]}
                      >
                        <Feather name="trash-2" size={13} color={C.red} />
                        <Text style={s.deleteActionText}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
            </View>
              </>
            )}
          </>
        ) : (
          <>
            <View style={s.pushCard}>
              <View style={[s.cardIcon, { backgroundColor: "rgba(255,255,255,0.14)" }]}>
                <Feather name="bell" size={18} color={C.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.pushTitle}>
                  {inboxQuery.data?.pushEnabled ? "Push notifications are on" : "Get school alerts"}
                </Text>
                <Text style={s.pushSubtitle}>
                  {isAndroidExpoGo()
                    ? "Android remote push needs the installed app build; Expo Go preview cannot receive it."
                    : "Enable push alerts on this phone. Messages also stay in your inbox."}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={registerMutation.isPending}
                onPress={() => void (notificationSettingsBlocked ? openNotificationSettings() : enablePush())}
                style={s.pushButton}
              >
                {registerMutation.isPending
                  ? <ActivityIndicator color={C.navy} size="small" />
                  : <Text style={s.pushButtonText}>
                    {notificationSettingsBlocked ? "Open Settings" : inboxQuery.data?.pushEnabled ? "Refresh" : "Enable"}
                  </Text>}
              </Pressable>
            </View>

            {inboxQuery.isLoading && (
              <View style={s.loadingRow}>
                <ActivityIndicator color={C.blue} />
                <Text style={s.mutedText}>Loading your inbox…</Text>
              </View>
            )}
            {inboxQuery.isError && (
              <Pressable style={s.errorCard} onPress={() => void inboxQuery.refetch()}>
                <Feather name="alert-circle" size={18} color={C.red} />
                <Text style={s.errorText}>Could not load your inbox. Tap to retry.</Text>
              </Pressable>
            )}
            <View style={s.card}>
              <View style={s.cardHeading}>
                <View style={[s.cardIcon, { backgroundColor: C.paleBlue }]}>
                  <Feather name="inbox" size={17} color={C.blue} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Your inbox</Text>
                  <Text style={s.cardSubtitle}>Announcements from your school administrator.</Text>
                </View>
                <Text style={s.unreadCount}>
                  {inboxQuery.data?.notifications.filter((item) => !item.read).length ?? 0} new
                </Text>
              </View>
              {(inboxQuery.data?.notifications.length ?? 0) === 0 ? (
                <View style={s.emptyBox}>
                  <Feather name="bell-off" size={22} color="#94A3B8" />
                  <Text style={s.emptyTitle}>You’re all caught up</Text>
                  <Text style={s.mutedText}>New school announcements will appear here.</Text>
                </View>
              ) : (
                inboxQuery.data?.notifications.map((item) => (
                  <View key={item.id} style={[s.inboxItem, !item.read && s.inboxItemUnread]}>
                    <View style={s.inboxItemHeading}>
                      <Text style={s.inboxTitle}>{item.title}</Text>
                      {!item.read && <View style={s.unreadDot} />}
                    </View>
                    <Text style={s.inboxBody}>{item.body}</Text>
                    <View style={s.inboxBottom}>
                      <Text style={[s.historyMeta, { flex: 1 }]}>
                        {item.source === "daily" ? "Daily reminder" : "School announcement"} · {formatDate(item.sentAt)}
                      </Text>
                      <View style={s.inboxActions}>
                        {!item.read && (
                          <Pressable
                            accessibilityRole="button"
                            disabled={markReadMutation.isPending}
                            onPress={() => markReadMutation.mutate({ id: item.id })}
                          >
                            <Text style={s.markReadText}>Mark read</Text>
                          </Pressable>
                        )}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove notification: ${item.title}`}
                          onPress={() => {
                            setActionError("");
                            setPendingDelete({ id: item.id, title: item.title, scope: "mine" });
                          }}
                        >
                          <Text style={s.deleteActionText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        )}

        <Text style={s.footerNote}>
          {isAdmin
            ? adminAudienceTab === "students"
              ? "Student notifications appear immediately in their portal inbox and send push alerts to registered student devices."
              : "Push alerts go to teachers who enabled notifications. All announcements are also saved to their app inbox."
            : "Your inbox refreshes automatically while this screen is open."}
        </Text>
      </View>
      </ScrollView>

      <Modal
        visible={!!editingNotification}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSavingEdit) {
            setEditingNotification(null);
            setActionError("");
          }
        }}
      >
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit notification</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close edit notification"
                disabled={isSavingEdit}
                onPress={() => {
                  setEditingNotification(null);
                  setActionError("");
                }}
              >
                <Feather name="x" size={21} color={C.muted} />
              </Pressable>
            </View>
            <Text style={s.modalBody}>
              This updates the saved inbox message only. Push alerts already delivered and future daily schedules are unchanged.
            </Text>
            <Text style={s.fieldLabel}>Title</Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Notification title"
              placeholderTextColor="#94A3B8"
              maxLength={100}
              style={inputStyle}
            />
            <Text style={s.fieldLabel}>Message</Text>
            <TextInput
              value={editBody}
              onChangeText={setEditBody}
              placeholder="Notification message"
              placeholderTextColor="#94A3B8"
              maxLength={500}
              multiline
              textAlignVertical="top"
              style={[inputStyle, { minHeight: 110 }]}
            />
            {!!actionError && <Text style={s.modalError}>{actionError}</Text>}
            <View style={s.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isSavingEdit}
                onPress={() => {
                  setEditingNotification(null);
                  setActionError("");
                }}
                style={[s.modalButton, s.cancelModalButton]}
              >
                <Text style={s.cancelModalText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isSavingEdit}
                onPress={() => void saveEdit()}
                style={[s.modalButton, s.saveModalButton, isSavingEdit && s.disabledButton]}
              >
                {isSavingEdit
                  ? <ActivityIndicator color={C.white} size="small" />
                  : <Feather name="save" size={15} color={C.white} />}
                <Text style={s.modalActionText}>{isSavingEdit ? "Saving…" : "Save changes"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!pendingDelete}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isDeletingNotification) {
            setPendingDelete(null);
            setActionError("");
          }
        }}
      >
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <View style={s.deleteIcon}>
              <Feather name="trash-2" size={22} color={C.red} />
            </View>
            <Text style={s.modalTitle}>
              {pendingDelete ? `Delete “${pendingDelete.title}”?` : "Delete notification?"}
            </Text>
            <Text style={s.modalBody}>
              {pendingDelete?.scope === "all"
                ? "This removes the notification from admin history and every recipient’s inbox. Push alerts already delivered cannot be recalled. This cannot be undone."
                : "This removes the notification from your inbox only. Other recipients will still see it. This cannot be undone."}
            </Text>
            {!!actionError && <Text style={s.modalError}>{actionError}</Text>}
            <View style={s.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDeletingNotification}
                onPress={() => {
                  setPendingDelete(null);
                  setActionError("");
                }}
                style={[s.modalButton, s.cancelModalButton]}
              >
                <Text style={s.cancelModalText}>Keep notification</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isDeletingNotification}
                onPress={() => void deleteNotification()}
                style={[s.modalButton, s.confirmDeleteButton, isDeletingNotification && s.disabledButton]}
              >
                {isDeletingNotification
                  ? <ActivityIndicator color={C.white} size="small" />
                  : <Feather name="trash-2" size={15} color={C.white} />}
                <Text style={s.modalActionText}>{isDeletingNotification ? "Deleting…" : "Delete"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = {
  page: { flex: 1, backgroundColor: C.page },
  pageContent: { paddingHorizontal: 16 },
  container: { width: "100%" as const, maxWidth: 760, alignSelf: "center" as const, gap: 14 },
  center: { flex: 1, alignItems: "center" as const, justifyContent: "center" as const, gap: 14, backgroundColor: C.page, padding: 24 },
  header: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, marginBottom: 4 },
  backButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.white, alignItems: "center" as const, justifyContent: "center" as const, borderWidth: 1, borderColor: C.border },
  eyebrow: { color: C.gold, fontSize: 10, fontWeight: "800" as const, letterSpacing: 1.3 },
  pageTitle: { color: C.navy, fontSize: 24, fontWeight: "800" as const, marginTop: 2 },
  headerIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.paleBlue, alignItems: "center" as const, justifyContent: "center" as const, position: "relative" as const },
  audienceTabs: {
    flexDirection: "row" as const,
    backgroundColor: C.white,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: C.border,
    gap: 6,
  },
  audienceTabBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 11,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 7,
  },
  audienceTabBtnActive: {
    backgroundColor: C.blue,
  },
  audienceTabBtnStudentsActive: {
    backgroundColor: "#0F766E",
  },
  audienceTabText: {
    color: C.navy,
    fontSize: 14,
    fontWeight: "700" as const,
  },
  audienceTabTextActive: {
    color: C.white,
  },
  bellBadge: {
    position: "absolute" as const,
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.red,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: C.white,
  },
  bellBadgeText: {
    color: C.white,
    fontSize: 10,
    fontWeight: "800" as const,
  },
  testAlertButton: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 7,
    paddingHorizontal: 14,
  },
  testAlertButtonText: {
    color: C.blue,
    fontSize: 13,
    fontWeight: "700" as const,
  },
  feedback: { flexDirection: "row" as const, alignItems: "center" as const, gap: 9, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: "#E8F0FF" },
  feedbackText: { color: C.navy, fontSize: 13, fontWeight: "600" as const, flex: 1, lineHeight: 19 },
  card: { padding: 17, borderRadius: 18, borderWidth: 1, borderColor: C.border, backgroundColor: C.white, gap: 12 },
  cardHeading: { flexDirection: "row" as const, alignItems: "center" as const, gap: 11, marginBottom: 2 },
  cardIcon: { width: 40, height: 40, borderRadius: 13, alignItems: "center" as const, justifyContent: "center" as const },
  cardTitle: { color: C.ink, fontSize: 16, fontWeight: "800" as const },
  cardSubtitle: { color: C.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  fieldLabel: { color: C.ink, fontSize: 13, fontWeight: "700" as const, marginTop: 2 },
  fieldLabelNoMargin: { color: C.ink, fontSize: 14, fontWeight: "700" as const },
  recipientChip: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6, minHeight: 36, borderRadius: 20, paddingHorizontal: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.white, maxWidth: 190 },
  recipientChipActive: { backgroundColor: C.navy, borderColor: C.navy },
  recipientText: { color: C.muted, fontSize: 12, fontWeight: "700" as const, flexShrink: 1 },
  recipientTextActive: { color: C.white },
  characterCount: { color: "#94A3B8", fontSize: 11, textAlign: "right" as const, marginTop: -7 },
  primaryButton: { minHeight: 48, borderRadius: 13, backgroundColor: C.blue, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 9, paddingHorizontal: 16 },
  primaryButtonText: { color: C.white, fontSize: 14, fontWeight: "800" as const },
  disabledButton: { opacity: 0.55 },
  secondaryButton: { minHeight: 48, borderRadius: 13, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE", flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 9, paddingHorizontal: 16 },
  secondaryButtonText: { color: C.navy, fontSize: 14, fontWeight: "800" as const },
  disabledSecondaryButton: { opacity: 0.55 },
  helperText: { color: C.muted, fontSize: 11, lineHeight: 16 },
  switchRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingVertical: 4 },
  scheduleStatus: { flexDirection: "row" as const, alignItems: "center" as const, gap: 7, padding: 10, borderRadius: 10, backgroundColor: C.paleGreen },
  scheduleStatusText: { color: C.green, fontSize: 12, fontWeight: "700" as const, flex: 1 },
  historyItem: { borderTopWidth: 1, borderColor: C.border, paddingTop: 12, gap: 5 },
  historyTop: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
  historyTitle: { flex: 1, color: C.ink, fontSize: 14, fontWeight: "700" as const },
  historyBadge: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, backgroundColor: C.paleBlue },
  historyBadgeText: { color: C.blue, fontSize: 9, fontWeight: "800" as const, letterSpacing: 0.5 },
  historyBody: { color: "#475569", fontSize: 13, lineHeight: 19 },
  historyMeta: { color: "#94A3B8", fontSize: 10, lineHeight: 15 },
  historyActionNote: { color: C.muted, fontSize: 11, lineHeight: 16 },
  itemActions: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, marginTop: 3 },
  editAction: { minHeight: 34, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 6, paddingHorizontal: 11, borderRadius: 10, backgroundColor: C.paleBlue },
  editActionText: { color: C.blue, fontSize: 11, fontWeight: "800" as const },
  deleteAction: { backgroundColor: C.paleRed },
  deleteActionText: { color: C.red, fontSize: 11, fontWeight: "800" as const },
  markAllBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#FEF3C7",
  },
  markAllBadgeText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "800" as const,
  },
  reviewAlertAction: {
    minHeight: 34,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: "#15803D",
  },
  reviewAlertActionText: {
    color: C.white,
    fontSize: 11,
    fontWeight: "800" as const,
  },
  emptyInline: { color: C.muted, fontSize: 13, paddingVertical: 8 },
  pushCard: { flexDirection: "row" as const, alignItems: "center" as const, gap: 11, padding: 15, borderRadius: 18, backgroundColor: C.navy },
  pushTitle: { color: C.white, fontSize: 14, fontWeight: "800" as const },
  pushSubtitle: { color: "#CBD5E1", fontSize: 11, lineHeight: 16, marginTop: 3 },
  pushButton: { minWidth: 68, height: 38, paddingHorizontal: 11, borderRadius: 11, backgroundColor: C.white, alignItems: "center" as const, justifyContent: "center" as const },
  pushButtonText: { color: C.navy, fontSize: 12, fontWeight: "800" as const },
  unreadCount: { color: C.blue, fontSize: 11, fontWeight: "800" as const, backgroundColor: C.paleBlue, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5 },
  emptyBox: { alignItems: "center" as const, paddingVertical: 28, gap: 8 },
  emptyTitle: { color: C.ink, fontSize: 16, fontWeight: "800" as const },
  inboxItem: { borderTopWidth: 1, borderColor: C.border, paddingTop: 13, gap: 8 },
  inboxItemUnread: { borderLeftWidth: 3, borderLeftColor: C.blue, paddingLeft: 10 },
  inboxItemHeading: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
  inboxTitle: { flex: 1, color: C.ink, fontSize: 15, fontWeight: "800" as const },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.blue },
  inboxBody: { color: "#475569", fontSize: 13, lineHeight: 20 },
  inboxBottom: { flexDirection: "row" as const, alignItems: "flex-start" as const, justifyContent: "space-between" as const, gap: 8 },
  inboxActions: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12 },
  markReadText: { color: C.blue, fontSize: 11, fontWeight: "800" as const },
  modalOverlay: { flex: 1 as const, backgroundColor: "rgba(15, 36, 86, 0.48)", justifyContent: "center" as const, padding: 18 },
  modalCard: { width: "100%" as const, maxWidth: 520, alignSelf: "center" as const, borderRadius: 20, padding: 20, backgroundColor: C.white, gap: 12 },
  modalHeader: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const },
  modalTitle: { color: C.navy, fontSize: 18, fontWeight: "800" as const },
  modalBody: { color: C.muted, fontSize: 13, lineHeight: 19 },
  modalError: { color: C.red, fontSize: 12, lineHeight: 18, fontWeight: "700" as const },
  modalActions: { flexDirection: "row" as const, gap: 10, marginTop: 4 },
  modalButton: { flex: 1, minHeight: 46, borderRadius: 12, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 7, paddingHorizontal: 10 },
  cancelModalButton: { backgroundColor: C.paleBlue, borderWidth: 1, borderColor: "#BFDBFE" },
  cancelModalText: { color: C.navy, fontSize: 12, fontWeight: "800" as const, textAlign: "center" as const },
  saveModalButton: { backgroundColor: C.blue },
  confirmDeleteButton: { backgroundColor: C.red },
  modalActionText: { color: C.white, fontSize: 12, fontWeight: "800" as const },
  deleteIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: C.paleRed, alignItems: "center" as const, justifyContent: "center" as const },
  loadingRow: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 9, padding: 12 },
  mutedText: { color: C.muted, fontSize: 12, lineHeight: 18 },
  errorCard: { flexDirection: "row" as const, gap: 9, alignItems: "center" as const, borderRadius: 12, padding: 13, backgroundColor: C.paleRed },
  errorText: { color: C.red, fontSize: 12, fontWeight: "600" as const, flex: 1 },
  footerNote: { color: "#94A3B8", fontSize: 11, lineHeight: 16, textAlign: "center" as const, paddingHorizontal: 8 },
};
