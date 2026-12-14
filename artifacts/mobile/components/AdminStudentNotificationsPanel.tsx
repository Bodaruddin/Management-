import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";

const C = {
  navy: "#0F2456",
  blue: "#2563EB",
  paleBlue: "#EFF6FF",
  teal: "#0F766E",
  paleTeal: "#F0FDFA",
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

type AudienceMode = "all" | "class" | "student";

interface StudentLite {
  id: string;
  name: string;
  class: string;
  section?: string;
  rollNumber?: string;
  hasPushToken?: boolean;
}

interface StudentNoticeItem {
  id: string;
  title: string;
  body: string;
  category: string;
  targetClass: string;
  targetStudentId?: string | null;
  targetStudentName?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

const CATEGORIES: Array<{ id: string; label: string; icon: keyof typeof Feather.glyphMap; bg: string; fg: string }> = [
  { id: "general", label: "General", icon: "bell", bg: "#EEF2FF", fg: "#4338CA" },
  { id: "exam", label: "Exam", icon: "calendar", bg: "#E0F2FE", fg: "#0369A1" },
  { id: "fee", label: "Fee", icon: "credit-card", bg: "#FEF3C7", fg: "#B45309" },
  { id: "holiday", label: "Holiday", icon: "sun", bg: "#FFE4E6", fg: "#BE123C" },
  { id: "homework", label: "Homework", icon: "clipboard", bg: "#FFEDD5", fg: "#C2410C" },
  { id: "result", label: "Result", icon: "award", bg: "#EDE9FE", fg: "#6D28D9" },
  { id: "admit_card", label: "Admit Card", icon: "file-text", bg: "#DCFCE7", fg: "#047857" },
];

function getCategoryMeta(catId?: string) {
  return CATEGORIES.find((c) => c.id === catId) ?? CATEGORIES[0];
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function AdminStudentNotificationsPanel({
  onFeedback,
}: {
  onFeedback: (msg: string) => void;
}) {
  const { authenticatedFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [classes, setClasses] = useState<string[]>([]);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [notices, setNotices] = useState<StudentNoticeItem[]>([]);
  const [registeredStudentCount, setRegisteredStudentCount] = useState(0);

  // Composer state
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("all");
  const [selectedClass, setSelectedClass] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [category, setCategory] = useState<string>("general");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  // Edit / Delete modal state
  const [editingNotice, setEditingNotice] = useState<StudentNoticeItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<StudentNoticeItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState("");

  const fetchOverview = useCallback(async () => {
    setLoadError("");
    try {
      const res = await authenticatedFetch("/staff/student-portal/notifications/overview");
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        throw new Error(json?.error || "Could not load student notifications.");
      }
      const nextClasses: string[] = Array.isArray(json.classes) ? json.classes : [];
      const nextStudents: StudentLite[] = Array.isArray(json.students) ? json.students : [];
      const nextNotices: StudentNoticeItem[] = Array.isArray(json.notices) ? json.notices : [];

      setClasses(nextClasses);
      setStudents(nextStudents);
      setNotices(nextNotices);
      setRegisteredStudentCount(Number(json.registeredStudentCount ?? 0));
      setSelectedClass((prev) => (prev && nextClasses.includes(prev) ? prev : nextClasses[0] ?? ""));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load student notifications.");
    } finally {
      setLoading(false);
    }
  }, [authenticatedFetch]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const classStudentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const st of students) {
      const key = String(st.class || "").trim();
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [students]);

  const selectedStudent = useMemo(
    () => students.find((st) => st.id === selectedStudentId) ?? null,
    [students, selectedStudentId],
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students.slice(0, 20);
    return students
      .filter((st) => {
        const hay = `${st.name} ${st.class} ${st.section ?? ""} ${st.rollNumber ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 25);
  }, [students, studentSearch]);

  const handleSend = async () => {
    if (sending) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      onFeedback("Enter both a notification title and message before sending.");
      return;
    }
    if (audienceMode === "class" && !selectedClass) {
      onFeedback("Please select a target class.");
      return;
    }
    if (audienceMode === "student" && !selectedStudentId) {
      onFeedback("Please select a student to notify.");
      return;
    }

    setSending(true);
    try {
      const payload: Record<string, unknown> = {
        title: cleanTitle,
        body: cleanBody,
        category,
        targetClass: audienceMode === "class" ? selectedClass : "ALL",
      };
      if (audienceMode === "student" && selectedStudentId) {
        payload.targetStudentId = selectedStudentId;
      }

      const res = await authenticatedFetch("/staff/student-portal/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Could not send notification to students.");
      }

      setTitle("");
      setBody("");
      const count = Number(json?.recipientCount ?? 0);
      const pushAccepted = Number(json?.pushAccepted ?? 0);
      const targetLabel =
        audienceMode === "student" && selectedStudent
          ? selectedStudent.name
          : audienceMode === "class"
            ? `${selectedClass} (${count} ${count === 1 ? "student" : "students"})`
            : `All students (${count})`;

      const pushSuffix =
        pushAccepted > 0
          ? ` Push sent to ${pushAccepted} ${pushAccepted === 1 ? "device" : "devices"}.`
          : " Delivered to student app inbox.";
      onFeedback(`Sent to ${targetLabel}.${pushSuffix}`);
      await fetchOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : "Could not send notification to students.");
    } finally {
      setSending(false);
    }
  };

  const openEditModal = (item: StudentNoticeItem) => {
    setModalError("");
    setEditingNotice(item);
    setEditTitle(item.title);
    setEditBody(item.body);
  };

  const handleSaveEdit = async () => {
    if (!editingNotice || savingEdit) return;
    const cleanTitle = editTitle.trim();
    const cleanBody = editBody.trim();
    if (!cleanTitle || !cleanBody) {
      setModalError("Add both a title and message before saving.");
      return;
    }
    setSavingEdit(true);
    setModalError("");
    try {
      const res = await authenticatedFetch(
        `/staff/student-portal/notices/${encodeURIComponent(editingNotice.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: cleanTitle, body: cleanBody }),
        },
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Could not update notification.");
      }
      setEditingNotice(null);
      onFeedback("Student notification updated.");
      await fetchOverview();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not update notification.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setModalError("");
    try {
      const res = await authenticatedFetch(
        `/staff/student-portal/notices/${encodeURIComponent(pendingDelete.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || "Could not delete notification.");
      }
      setPendingDelete(null);
      onFeedback("Removed notification from all student inboxes.");
      await fetchOverview();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not delete notification.");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <View style={s.loadingRow}>
        <ActivityIndicator color={C.teal} />
        <Text style={s.mutedText}>Loading students and notice history…</Text>
      </View>
    );
  }

  return (
    <>
      {!!loadError && (
        <Pressable style={s.errorCard} onPress={() => void fetchOverview()}>
          <Feather name="alert-circle" size={18} color={C.red} />
          <Text style={s.errorText}>{loadError} Tap to retry.</Text>
        </Pressable>
      )}

      {/* Composer Card */}
      <View style={s.card}>
        <View style={s.cardHeading}>
          <View style={[s.cardIcon, { backgroundColor: C.paleTeal }]}>
            <Feather name="send" size={17} color={C.teal} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>Send notification to students</Text>
            <Text style={s.cardSubtitle}>
              {students.length} active {students.length === 1 ? "student" : "students"}
              {registeredStudentCount > 0 ? ` • ${registeredStudentCount} with push alerts` : ""}
            </Text>
          </View>
        </View>

        <Text style={s.fieldLabel}>Audience</Text>
        <View style={s.audienceRow}>
          {([
            { id: "all", label: "All Students", icon: "users" },
            { id: "class", label: "By Class", icon: "layers" },
            { id: "student", label: "One Student", icon: "user" },
          ] as const).map((opt) => {
            const active = audienceMode === opt.id;
            return (
              <Pressable
                key={opt.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setAudienceMode(opt.id)}
                style={[s.audiencePill, active && s.audiencePillActive]}
              >
                <Feather name={opt.icon} size={13} color={active ? C.white : C.muted} />
                <Text style={[s.audiencePillText, active && s.audiencePillTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {audienceMode === "class" && (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>Select class</Text>
            {classes.length === 0 ? (
              <Text style={s.emptyInline}>No classes found yet.</Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
              >
                {classes.map((cls) => {
                  const active = selectedClass === cls;
                  const count = classStudentCounts.get(cls) ?? 0;
                  return (
                    <Pressable
                      key={cls}
                      accessibilityRole="button"
                      onPress={() => setSelectedClass(cls)}
                      style={[s.chip, active && s.chipActive]}
                    >
                      <Text style={[s.chipText, active && s.chipTextActive]}>
                        {cls} ({count})
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        )}

        {audienceMode === "student" && (
          <View style={{ gap: 8 }}>
            <Text style={s.fieldLabel}>Choose student</Text>
            {selectedStudent && (
              <View style={s.selectedStudentBar}>
                <Feather name="check-circle" size={15} color={C.teal} />
                <Text style={s.selectedStudentText} numberOfLines={1}>
                  {selectedStudent.name} • {selectedStudent.class}
                  {selectedStudent.rollNumber ? ` (Roll ${selectedStudent.rollNumber})` : ""}
                </Text>
                <Pressable onPress={() => setSelectedStudentId(null)} hitSlop={8}>
                  <Feather name="x" size={15} color={C.muted} />
                </Pressable>
              </View>
            )}
            <TextInput
              value={studentSearch}
              onChangeText={setStudentSearch}
              placeholder="Search student by name, class, or roll no…"
              placeholderTextColor="#94A3B8"
              style={inputStyle}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
            >
              {filteredStudents.length === 0 ? (
                <Text style={s.emptyInline}>No matching students found.</Text>
              ) : (
                filteredStudents.map((st) => {
                  const active = selectedStudentId === st.id;
                  return (
                    <Pressable
                      key={st.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedStudentId(st.id)}
                      style={[s.chip, active && s.chipActive]}
                    >
                      <Text style={[s.chipText, active && s.chipTextActive]} numberOfLines={1}>
                        {st.name} • {st.class}
                        {st.rollNumber ? ` #${st.rollNumber}` : ""}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        )}

        <Text style={s.fieldLabel}>Category</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <Pressable
                key={cat.id}
                accessibilityRole="button"
                onPress={() => setCategory(cat.id)}
                style={[
                  s.chip,
                  active && { backgroundColor: cat.fg, borderColor: cat.fg },
                ]}
              >
                <Feather name={cat.icon} size={13} color={active ? C.white : cat.fg} />
                <Text style={[s.chipText, active && s.chipTextActive]}>{cat.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={s.fieldLabel}>Title</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Tomorrow is a School Holiday"
          placeholderTextColor="#94A3B8"
          maxLength={120}
          style={inputStyle}
        />

        <Text style={s.fieldLabel}>Message</Text>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder="Write the announcement or alert for students…"
          placeholderTextColor="#94A3B8"
          maxLength={1000}
          multiline
          textAlignVertical="top"
          style={[inputStyle, { minHeight: 100 }]}
        />

        <Pressable
          accessibilityRole="button"
          disabled={sending}
          onPress={() => void handleSend()}
          style={[s.primaryButton, sending && s.disabledButton]}
        >
          {sending ? (
            <ActivityIndicator color={C.white} size="small" />
          ) : (
            <Feather name="send" size={16} color={C.white} />
          )}
          <Text style={s.primaryButtonText}>
            {sending ? "Sending to students…" : "Send to Students"}
          </Text>
        </Pressable>
      </View>

      {/* Sent History Card */}
      <View style={s.card}>
        <View style={s.cardHeading}>
          <View style={[s.cardIcon, { backgroundColor: C.paleBlue }]}>
            <Feather name="clock" size={17} color={C.blue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>Recent student notifications</Text>
            <Text style={s.cardSubtitle}>
              {notices.length} {notices.length === 1 ? "notice" : "notices"} visible in student portals
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh student notifications"
            onPress={() => void fetchOverview()}
            style={s.refreshBtn}
          >
            <Feather name="refresh-cw" size={14} color={C.blue} />
          </Pressable>
        </View>

        {notices.length === 0 ? (
          <Text style={s.emptyInline}>No student notifications sent yet.</Text>
        ) : (
          notices.map((item) => {
            const cat = getCategoryMeta(item.category);
            const targetLabel = item.targetStudentId
              ? `${item.targetStudentName || "Student"} (${item.targetClass})`
              : item.targetClass === "ALL"
                ? "All Students"
                : item.targetClass;

            return (
              <View key={item.id} style={s.historyItem}>
                <View style={s.historyTop}>
                  <Text style={s.historyTitle}>{item.title}</Text>
                  <View style={[s.pill, { backgroundColor: cat.bg }]}>
                    <Text style={[s.pillText, { color: cat.fg }]}>{cat.label}</Text>
                  </View>
                </View>
                <Text style={s.historyBody}>{item.body}</Text>
                <View style={s.metaBar}>
                  <View style={s.targetPill}>
                    <Feather
                      name={item.targetStudentId ? "user" : item.targetClass === "ALL" ? "users" : "layers"}
                      size={11}
                      color={C.teal}
                    />
                    <Text style={s.targetPillText}>{targetLabel}</Text>
                  </View>
                  <Text style={s.historyMeta}>
                    {item.createdBy || "Admin"} • {formatDate(item.createdAt)}
                    {item.updatedAt ? " • Edited" : ""}
                  </Text>
                </View>
                <View style={s.itemActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openEditModal(item)}
                    style={s.editAction}
                  >
                    <Feather name="edit-2" size={13} color={C.blue} />
                    <Text style={s.editActionText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setModalError("");
                      setPendingDelete(item);
                    }}
                    style={[s.editAction, s.deleteAction]}
                  >
                    <Feather name="trash-2" size={13} color={C.red} />
                    <Text style={s.deleteActionText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Edit Student Notification Modal */}
      <Modal
        visible={!!editingNotice}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!savingEdit) setEditingNotice(null);
        }}
      >
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit student notification</Text>
              <Pressable
                disabled={savingEdit}
                onPress={() => setEditingNotice(null)}
              >
                <Feather name="x" size={20} color={C.muted} />
              </Pressable>
            </View>
            <Text style={s.modalBody}>
              Updates the saved notification shown in student inboxes.
            </Text>
            <Text style={s.fieldLabel}>Title</Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              maxLength={120}
              style={inputStyle}
            />
            <Text style={s.fieldLabel}>Message</Text>
            <TextInput
              value={editBody}
              onChangeText={setEditBody}
              maxLength={1000}
              multiline
              textAlignVertical="top"
              style={[inputStyle, { minHeight: 100 }]}
            />
            {!!modalError && <Text style={s.modalError}>{modalError}</Text>}
            <View style={s.modalActions}>
              <Pressable
                disabled={savingEdit}
                onPress={() => setEditingNotice(null)}
                style={[s.modalButton, s.cancelModalButton]}
              >
                <Text style={s.cancelModalText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={savingEdit}
                onPress={() => void handleSaveEdit()}
                style={[s.modalButton, s.saveModalButton, savingEdit && s.disabledButton]}
              >
                {savingEdit ? (
                  <ActivityIndicator color={C.white} size="small" />
                ) : (
                  <Text style={s.modalActionText}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Student Notification Modal */}
      <Modal
        visible={!!pendingDelete}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
      >
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Delete student notification?</Text>
              <Pressable
                disabled={deleting}
                onPress={() => setPendingDelete(null)}
              >
                <Feather name="x" size={20} color={C.muted} />
              </Pressable>
            </View>
            <Text style={s.modalBody}>
              This removes “{pendingDelete?.title}” from all student inboxes. Push alerts already delivered cannot be recalled.
            </Text>
            {!!modalError && <Text style={s.modalError}>{modalError}</Text>}
            <View style={s.modalActions}>
              <Pressable
                disabled={deleting}
                onPress={() => setPendingDelete(null)}
                style={[s.modalButton, s.cancelModalButton]}
              >
                <Text style={s.cancelModalText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={deleting}
                onPress={() => void handleConfirmDelete()}
                style={[s.modalButton, s.confirmDeleteButton, deleting && s.disabledButton]}
              >
                {deleting ? (
                  <ActivityIndicator color={C.white} size="small" />
                ) : (
                  <Feather name="trash-2" size={14} color={C.white} />
                )}
                <Text style={s.modalActionText}>{deleting ? "Deleting…" : "Delete"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = {
  loadingRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 10,
    backgroundColor: C.white,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  mutedText: { color: C.muted, fontSize: 13.5 },
  errorCard: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 10,
    backgroundColor: C.paleRed,
    borderColor: "#FECACA",
    borderWidth: 1,
    padding: 14,
    borderRadius: 14,
  },
  errorText: { color: C.red, fontSize: 13, fontWeight: "600" as const, flex: 1 },
  card: {
    backgroundColor: C.white,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: C.border,
    gap: 10,
  },
  cardHeading: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12 },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  cardTitle: { color: C.navy, fontSize: 16, fontWeight: "800" as const },
  cardSubtitle: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  fieldLabel: { color: C.navy, fontSize: 12.5, fontWeight: "700" as const, marginTop: 4 },
  audienceRow: { flexDirection: "row" as const, gap: 8 },
  audiencePill: {
    flex: 1,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.page,
  },
  audiencePillActive: {
    backgroundColor: C.teal,
    borderColor: C.teal,
  },
  audiencePillText: { color: C.ink, fontSize: 12.5, fontWeight: "700" as const },
  audiencePillTextActive: { color: C.white },
  chip: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.page,
  },
  chipActive: { backgroundColor: C.navy, borderColor: C.navy },
  chipText: { color: C.ink, fontSize: 13, fontWeight: "600" as const },
  chipTextActive: { color: C.white },
  selectedStudentBar: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: C.paleTeal,
    borderWidth: 1,
    borderColor: "#99F6E4",
  },
  selectedStudentText: { color: C.teal, fontSize: 13, fontWeight: "700" as const, flex: 1 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: C.teal,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 8,
    marginTop: 6,
  },
  primaryButtonText: { color: C.white, fontSize: 15, fontWeight: "700" as const },
  disabledButton: { opacity: 0.6 },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.paleBlue,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  emptyInline: { color: C.muted, fontSize: 13, paddingVertical: 6 },
  historyItem: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    padding: 13,
    gap: 6,
    backgroundColor: "#FAFBFD",
  },
  historyTop: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 8,
  },
  historyTitle: { color: C.ink, fontSize: 14.5, fontWeight: "800" as const, flex: 1 },
  historyBody: { color: "#334155", fontSize: 13.5, lineHeight: 19 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: "700" as const },
  metaBar: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    flexWrap: "wrap" as const,
    gap: 8,
    marginTop: 2,
  },
  targetPill: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 4,
    backgroundColor: C.paleTeal,
    borderWidth: 1,
    borderColor: "#CCFBF1",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  targetPillText: { color: C.teal, fontSize: 11, fontWeight: "700" as const },
  historyMeta: { color: C.muted, fontSize: 11.5 },
  itemActions: {
    flexDirection: "row" as const,
    justifyContent: "flex-end" as const,
    gap: 8,
    marginTop: 4,
  },
  editAction: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: C.paleBlue,
  },
  editActionText: { color: C.blue, fontSize: 12, fontWeight: "700" as const },
  deleteAction: { backgroundColor: C.paleRed },
  deleteActionText: { color: C.red, fontSize: 12, fontWeight: "700" as const },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center" as const,
    padding: 20,
  },
  modalCard: {
    backgroundColor: C.white,
    borderRadius: 20,
    padding: 18,
    gap: 10,
    maxWidth: 460,
    width: "100%" as const,
    alignSelf: "center" as const,
  },
  modalHeader: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
  },
  modalTitle: { color: C.navy, fontSize: 17, fontWeight: "800" as const },
  modalBody: { color: C.muted, fontSize: 13, lineHeight: 19 },
  modalError: { color: C.red, fontSize: 12.5, fontWeight: "600" as const },
  modalActions: {
    flexDirection: "row" as const,
    gap: 10,
    marginTop: 8,
  },
  modalButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
  },
  cancelModalButton: {
    backgroundColor: C.page,
    borderWidth: 1,
    borderColor: C.border,
  },
  cancelModalText: { color: C.ink, fontSize: 14, fontWeight: "700" as const },
  saveModalButton: { backgroundColor: C.teal },
  confirmDeleteButton: { backgroundColor: C.red },
  modalActionText: { color: C.white, fontSize: 14, fontWeight: "700" as const },
};
