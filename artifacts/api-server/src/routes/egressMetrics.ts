import { Router } from "express";
import { bearerToken, findAuthSession } from "../lib/authSessions.js";
import { getEgressReport, resetEgressMetrics } from "../lib/egressMonitor.js";

const router = Router();

router.get("/admin/egress-metrics", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "ADMIN_SESSION_REQUIRED", message: "Please sign in as an administrator." });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "FORBIDDEN", message: "Only administrators can view egress metrics." });
    return;
  }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(getEgressReport());
});

router.post("/admin/egress-metrics/reset", async (req, res) => {
  const session = await findAuthSession(bearerToken(req.get("authorization")));
  if (!session) {
    res.status(401).json({ error: "ADMIN_SESSION_REQUIRED", message: "Please sign in as an administrator." });
    return;
  }
  if (session.role !== "admin") {
    res.status(403).json({ error: "FORBIDDEN", message: "Only administrators can reset egress metrics." });
    return;
  }
  resetEgressMetrics();
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ success: true, resetAt: new Date().toISOString() });
});

export default router;
