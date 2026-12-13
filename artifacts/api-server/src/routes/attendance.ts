import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";
import {
  getStudentHolidayStatus,
  syncStudentHolidayAttendance,
} from "../lib/studentHolidayAttendance.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/attendance", async (req, res) => {
  const adapter = getAdapter();
  const date = typeof req.query.date === "string" ? req.query.date : undefined;
  const className = typeof req.query.class === "string" ? req.query.class : undefined;
  const studentId = typeof req.query.studentId === "string" ? req.query.studentId : undefined;
  const fromDate = typeof req.query.fromDate === "string" ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === "string" ? req.query.toDate : undefined;
  const updatedSince = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
  const hasFilters = Boolean(date || className || studentId || fromDate || toDate || updatedSince || Number.isFinite(limit) || Number.isFinite(offset));
  const rows = await adapter.attendance.list(
    hasFilters
      ? {
          date,
          className,
          studentId,
          fromDate,
          toDate,
          updatedSince,
          limit: Number.isFinite(limit) ? limit : undefined,
          offset: Number.isFinite(offset) ? offset : undefined,
        }
      : undefined,
  );
  res.json(rows);
  if (!hasFilters) {
    void syncStudentHolidayAttendance(adapter).catch((error) => {
      logger.warn({ error }, "Background student holiday attendance sync failed");
    });
  }
});

router.post("/attendance", async (req, res) => {
  const submittedRecords: any[] = Array.isArray(req.body) ? req.body : req.body.records ?? [];
  if (!submittedRecords.length) { res.status(400).json({ error: "records array is required" }); return; }
  const { date, class: cls } = submittedRecords[0];
  const adapter = getAdapter();
  const holiday = await getStudentHolidayStatus(adapter, date);
  if (holiday.isHoliday) {
    await syncStudentHolidayAttendance(adapter);
    res.status(409).json({ error: `${holiday.name ?? "This date"} is a holiday; attendance is generated automatically.` });
    return;
  }

  // Keep an attendance row for every currently inactive student whenever a
  // class attendance day is submitted. Without this, inactive students
  // disappear from reports after their last active attendance record.
  const inactiveStudents = (await adapter.students.listByClassLite(cls))
    .filter((student: any) => student.status === "inactive");
  const submittedStudentIds = new Set(submittedRecords.map((record: any) => record.studentId));
  const inactiveRecords = inactiveStudents
    .filter((student: any) => !submittedStudentIds.has(student.id))
    .map((student: any) => ({
      studentId: student.id,
      studentName: student.name,
      class: cls,
      date,
      status: "inactive",
      takenBy: "System",
    }));
  const records = [...submittedRecords, ...inactiveRecords];
  let inserted = await adapter.attendance.bulkUpsert(date, cls, records);

  // Auto-inactivate students who exceed their class's consecutive absent limit
  const absentIds = records
    .filter((r: any) => r.status === "absent")
    .map((r: any) => r.studentId)
    .filter(Boolean);

  let inactivated: string[] = [];
  try {
    inactivated = await adapter.attendance.checkAndMarkInactive(date, cls, absentIds);
  } catch {
    // Non-fatal: auto-inactive check failure should not block attendance submission
  }

  // The auto-inactivation check replaces a transition-day absence with an
  // inactive row. Return the final rows so the client does not briefly show
  // the old absent status until the next full refresh.
  if (inactivated.length > 0) {
    inserted = await adapter.attendance.list({ className: cls, date });
  }

  res.status(201).json({ records: inserted, inactivated });
});

export default router;
