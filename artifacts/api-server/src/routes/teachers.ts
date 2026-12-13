import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";
import {
  bearerToken,
  createAuthSession,
  findAuthSession,
  revokeTeacherSessions,
} from "../lib/authSessions.js";

const router = Router();

router.get("/teachers", async (req, res) => {
  const lite = req.query.lite === "true";
  const updatedSince = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
  if (lite) {
    const rows = await getAdapter().teachers.listLite();
    res.json(rows);
    return;
  }
  const hasOpts = Boolean(updatedSince || Number.isFinite(limit) || Number.isFinite(offset));
  const rows = await getAdapter().teachers.list(
    hasOpts
      ? {
          updatedSince,
          limit: Number.isFinite(limit) ? limit : undefined,
          offset: Number.isFinite(offset) ? offset : undefined,
        }
      : undefined,
  );
  res.json(rows);
});

/** POST /api/teachers/login  { username, password } → teacher (without password) */
router.post("/teachers/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!username || !password) {
    res.status(400).json({ error: "username and password are required" });
    return;
  }
  let candidate: any;
  try {
    candidate = await getAdapter().teachers.findByUsername(String(username));
  } catch (error: any) {
    if (error?.code === "NO_DB_CONNECTION") {
      res.status(503).json({ error: "DATABASE_NOT_READY" });
      return;
    }
    throw error;
  }
  const teacher = candidate && candidate.password === password ? candidate : null;
  if (!teacher) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }
  // Never send the password back to the client
  const { password: _pw, ...safeTeacher } = teacher;
  const session = await createAuthSession(String(teacher.id), "teacher");
  res.json({ ...safeTeacher, ...session });
});

router.post("/teachers/:id/force-logout", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "ADMIN_SESSION_REQUIRED" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Only an administrator can sign out a teacher" });
    return;
  }

  const teacherId = req.params.id;
  const teacher = await getAdapter().teachers.getById(teacherId);
  if (!teacher) {
    res.status(404).json({ error: "Teacher not found" });
    return;
  }

  const revokedSessions = await revokeTeacherSessions(teacherId);
  res.json({ success: true, revokedSessions });
});

router.post("/teachers", async (req, res) => {
  const body = req.body;
  if (!body.name || !body.username || (body.salary !== undefined && (!Number.isInteger(body.salary) || body.salary < 0))) {
    res.status(400).json({ error: "name and username are required; monthly salary must be a non-negative integer when provided" });
    return;
  }
  if (
    body.permissions?.facelessAttendance === true ||
    body.permissions?.uploadStudyMaterial === true ||
    body.permissions?.giveAssignment === true ||
    body.permissions?.manageClassRoutine === true
  ) {
    const session = await findAuthSession(bearerToken(req.get("authorization")));
    if (!session) {
      res.status(401).json({ error: "A valid administrator session is required to grant restricted teacher permissions" });
      return;
    }
    if (session.role !== "admin") {
      res.status(403).json({ error: "Only administrators can grant restricted teacher permissions" });
      return;
    }
  }
  const row = await getAdapter().teachers.create(body);
  res.status(201).json(row);
});

router.put("/teachers/:id", async (req, res) => {
  const body = req.body ?? {};
  if (body.salary !== undefined && (!Number.isInteger(body.salary) || body.salary < 0)) {
    res.status(400).json({ error: "monthly salary must be a non-negative integer" });
    return;
  }
  const touchesRestrictedPerm = Boolean(
    body.permissions && (
      Object.prototype.hasOwnProperty.call(body.permissions, "facelessAttendance") ||
      Object.prototype.hasOwnProperty.call(body.permissions, "uploadStudyMaterial") ||
      Object.prototype.hasOwnProperty.call(body.permissions, "giveAssignment") ||
      Object.prototype.hasOwnProperty.call(body.permissions, "manageClassRoutine")
    ),
  );
  if (touchesRestrictedPerm) {
    const session = await findAuthSession(bearerToken(req.get("authorization")));
    if (!session) {
      res.status(401).json({ error: "A valid administrator session is required to change restricted teacher permissions" });
      return;
    }
    if (session.role !== "admin") {
      res.status(403).json({ error: "Only administrators can change restricted teacher permissions" });
      return;
    }
  }

  // Keep separately-administered permissions when older profile-edit
  // screens send an object containing only the established permission fields.
  let changes = body;
  if (
    body.permissions &&
    (
      body.permissions.facelessAttendance === undefined ||
      body.permissions.uploadStudyMaterial === undefined ||
      body.permissions.giveAssignment === undefined ||
      body.permissions.manageClassRoutine === undefined
    )
  ) {
    const currentTeacher = await getAdapter().teachers.getById(req.params.id);
    if (currentTeacher) {
      changes = {
        ...body,
        permissions: { ...(currentTeacher.permissions ?? {}), ...body.permissions },
      };
    }
  }

  const row = await getAdapter().teachers.update(req.params.id, changes);
  if (!row) { res.status(404).json({ error: "Teacher not found" }); return; }
  res.json(row);
});

router.put("/teachers/:id/faceless-attendance-permission", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "A valid administrator session is required" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Only administrators can change face-free attendance permission" });
    return;
  }

  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  const adapter = getAdapter();
  const teacher = await adapter.teachers.getById(req.params.id);
  if (!teacher) {
    res.status(404).json({ error: "Teacher not found" });
    return;
  }
  await adapter.teachers.updatePermissions(req.params.id, {
    ...(teacher.permissions ?? {}),
    facelessAttendance: enabled,
  });
  res.json({ teacherId: req.params.id, enabled });
});

router.put("/teachers/:id/study-material-permission", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "A valid administrator session is required" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Only administrators can change study material upload permission" });
    return;
  }
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  const adapter = getAdapter();
  const teacher = await adapter.teachers.getById(req.params.id);
  if (!teacher) {
    res.status(404).json({ error: "Teacher not found" });
    return;
  }
  await adapter.teachers.updatePermissions(req.params.id, {
    ...(teacher.permissions ?? {}),
    uploadStudyMaterial: enabled,
  });
  res.json({ teacherId: req.params.id, enabled });
});

router.put("/teachers/:id/assignment-permission", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "A valid administrator session is required" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Only administrators can change teacher assignment permission" });
    return;
  }
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  const adapter = getAdapter();
  const teacher = await adapter.teachers.getById(req.params.id);
  if (!teacher) {
    res.status(404).json({ error: "Teacher not found" });
    return;
  }
  await adapter.teachers.updatePermissions(req.params.id, {
    ...(teacher.permissions ?? {}),
    giveAssignment: enabled,
  });
  res.json({ teacherId: req.params.id, enabled });
});

router.put("/teachers/:id/class-routine-permission", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "A valid administrator session is required" });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "Only administrators can change class routine permission" });
    return;
  }
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  const adapter = getAdapter();
  const teacher = await adapter.teachers.getById(req.params.id);
  if (!teacher) {
    res.status(404).json({ error: "Teacher not found" });
    return;
  }
  await adapter.teachers.updatePermissions(req.params.id, {
    ...(teacher.permissions ?? {}),
    manageClassRoutine: enabled,
  });
  res.json({ teacherId: req.params.id, enabled });
});

router.delete("/teachers/:id", async (req, res) => {
  await getAdapter().teachers.delete(req.params.id);
  res.status(204).send();
});

export default router;
