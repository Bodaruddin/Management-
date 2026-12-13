import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";

const router = Router();

let alumniSyncAt = 0;
let alumniSyncPromise: Promise<void> | null = null;

async function syncGraduatedStudentsOnce(): Promise<void> {
  if (Date.now() - alumniSyncAt < 60_000) return;
  if (alumniSyncPromise) return alumniSyncPromise;
  alumniSyncPromise = getAdapter().alumni.syncGraduatedStudents()
    .then(() => { alumniSyncAt = Date.now(); })
    .finally(() => { alumniSyncPromise = null; });
  return alumniSyncPromise;
}

router.get("/students", async (req, res) => {
  // Repair legacy Alumni imports before returning the active student list.
  // This keeps parallel dashboard loads from briefly exposing graduated
  // students with their old class assignment.
  const includeGraduated = req.query.includeGraduated === "true";
  const lite = req.query.lite === "true";
  const className = typeof req.query.class === "string" ? req.query.class : undefined;
  const updatedSince = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
  const hasOpts = Boolean(className || updatedSince || Number.isFinite(limit) || Number.isFinite(offset));
  const opts = hasOpts
    ? {
        className,
        updatedSince,
        limit: Number.isFinite(limit) ? limit : undefined,
        offset: Number.isFinite(offset) ? offset : undefined,
      }
    : undefined;
  if (includeGraduated && !updatedSince) await syncGraduatedStudentsOnce();
  const rows = lite
    ? await getAdapter().students.listLite(includeGraduated, opts)
    : await getAdapter().students.list(includeGraduated, opts);
  res.json(rows);
});

router.get("/students/:id/photo", async (req, res) => {
  const photo = await getAdapter().students.getPhoto(req.params.id);
  if (photo === null) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  res.set("Cache-Control", "private, max-age=600");
  res.json({ id: req.params.id, photo });
});

router.post("/students", async (req, res) => {
  const body = req.body;
  if (!body.name || !body.class || !body.rollNumber) {
    res.status(400).json({ error: "name, class, and rollNumber are required" });
    return;
  }
  const row = await getAdapter().students.create(body);
  res.status(201).json(row);
});

router.put("/students/:id", async (req, res) => {
  const row = await getAdapter().students.update(req.params.id, req.body);
  if (!row) { res.status(404).json({ error: "Student not found" }); return; }
  res.json(row);
});

router.put("/students/:id/status", async (req, res) => {
  const { status } = req.body;
  if (!["active", "inactive", "graduated"].includes(status)) {
    res.status(400).json({ error: "status must be 'active', 'inactive', or 'graduated'" });
    return;
  }
  const row = await getAdapter().students.setStatus(req.params.id, status as "active" | "inactive" | "graduated");
  if (!row) { res.status(404).json({ error: "Student not found" }); return; }
  res.json(row);
});

router.delete("/students/:id", async (req, res) => {
  await getAdapter().students.delete(req.params.id);
  res.status(204).send();
});

export default router;
