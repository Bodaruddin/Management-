import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";
import { z } from "zod";

const router = Router();

const CreateSchema = z.object({
  studentId: z.string().min(1),
  studentName: z.string().min(1),
  studentClass: z.string().min(1),
  teacherId: z.string().min(1),
  teacherName: z.string().min(1),
  reason: z.string().min(1, "Reason is required"),
  documentBase64: z.string().optional().nullable(),
  documentName: z.string().optional().nullable(),
  documentMimeType: z.string().optional().nullable(),
});

const ReviewSchema = z.object({
  adminNote: z.string().optional(),
});

// List all inactivation requests
router.get("/inactivation-requests", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const includeDocument = req.query.includeDocument === "true";
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const updatedSince = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
  const opts = {
    status,
    updatedSince,
    limit: Number.isFinite(limit) ? limit : undefined,
    offset: Number.isFinite(offset) ? offset : undefined,
  };
  if (includeDocument) {
    const rows = await getAdapter().inactivationRequests.list();
    res.json(rows);
    return;
  }
  const rows = await getAdapter().inactivationRequests.listLite(opts);
  res.json(rows);
});

// List requests for a specific student
router.get("/inactivation-requests/student/:studentId", async (req, res) => {
  const rows = await getAdapter().inactivationRequests.listByStudent(req.params.studentId);
  res.json(rows);
});

// Load one request with its document only when the review screen needs it.
router.get("/inactivation-requests/:id", async (req, res) => {
  const row = await getAdapter().inactivationRequests.get(req.params.id);
  if (!row) {
    res.status(404).json({ error: "Request not found" });
    return;
  }
  res.json(row);
});

// Teacher submits a reactivation request for an inactive student
router.post("/inactivation-requests", async (req, res) => {
  const parsed = CreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    return;
  }

  // Check that the student is currently inactive
  const student = await getAdapter().students.getById(parsed.data.studentId);
  if (!student) {
    res.status(404).json({ error: "Student not found" });
    return;
  }
  if ((student.status ?? "active") !== "inactive") {
    res.status(409).json({ error: "Student is not inactive — no reactivation request needed" });
    return;
  }

  // Check for existing pending request
  const existing = await getAdapter().inactivationRequests.listByStudent(parsed.data.studentId);
  const hasPending = existing.some((r: any) => r.status === "pending");
  if (hasPending) {
    res.status(409).json({ error: "A pending reactivation request already exists for this student" });
    return;
  }

  const row = await getAdapter().inactivationRequests.create(parsed.data);
  res.status(201).json(row);
});

// Admin approves a reactivation request → student becomes active
router.put("/inactivation-requests/:id/approve", async (req, res) => {
  const parsed = ReviewSchema.safeParse(req.body);
  const adminNote = parsed.success ? parsed.data.adminNote : undefined;
  const row = await getAdapter().inactivationRequests.updateStatus(req.params.id, "approved", adminNote);
  if (!row) { res.status(404).json({ error: "Request not found" }); return; }
  res.json(row);
});

// Admin rejects a reactivation request
router.put("/inactivation-requests/:id/reject", async (req, res) => {
  const parsed = ReviewSchema.safeParse(req.body);
  const adminNote = parsed.success ? parsed.data.adminNote : undefined;
  const row = await getAdapter().inactivationRequests.updateStatus(req.params.id, "rejected", adminNote);
  if (!row) { res.status(404).json({ error: "Request not found" }); return; }
  res.json(row);
});

// Admin removes only the supporting document from a request
router.delete("/inactivation-requests/:id/document", async (req, res) => {
  const row = await getAdapter().inactivationRequests.clearDocument(req.params.id);
  if (!row) { res.status(404).json({ error: "Request not found" }); return; }
  res.json(row);
});

// Admin permanently deletes an entire reactivation request and its uploaded document.
router.delete("/inactivation-requests/:id", async (req, res) => {
  const adapter = getAdapter();
  const deleted = await adapter.inactivationRequests.delete(req.params.id);
  if (!deleted) { res.status(404).json({ error: "Request not found" }); return; }

  // Confirm against the active database adapter before acknowledging the
  // delete. This prevents a stale/local-only success from looking permanent.
  const remaining = await adapter.inactivationRequests.get(req.params.id);
  if (remaining) {
    res.status(500).json({ error: "Request was not removed from the database" });
    return;
  }

  res.status(200).json({ deleted: true, id: req.params.id });
});

export default router;
