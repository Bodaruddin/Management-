import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";

const router = Router();

router.get("/exam-results", async (req, res) => {
  const examId = typeof req.query.examId === "string" ? req.query.examId : undefined;
  const className = typeof req.query.class === "string" ? req.query.class : undefined;
  const studentId = typeof req.query.studentId === "string" ? req.query.studentId : undefined;
  const updatedSince = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
  const hasFilters = Boolean(examId || className || studentId || updatedSince || Number.isFinite(limit) || Number.isFinite(offset));
  const rows = await getAdapter().examResults.list(
    hasFilters
      ? {
          examId,
          className,
          studentId,
          updatedSince,
          limit: Number.isFinite(limit) ? limit : undefined,
          offset: Number.isFinite(offset) ? offset : undefined,
        }
      : undefined,
  );
  res.json(rows);
});

router.post("/exam-results/bulk", async (req, res) => {
  const records: any[] = Array.isArray(req.body) ? req.body : req.body.results ?? [];
  if (!records.length) { res.status(400).json({ error: "results array required" }); return; }
  const adapter = getAdapter();
  const inserted = await adapter.examResults.bulkUpsert(records);

  // Bulk saves are also used when an admin clears/resets marks. Reconcile
  // submission state after the write so an old submitted/locked state can
  // never survive after any student no longer has a valid mark.
  const affectedExamIds = new Set(
    records.map((r: any) => String(r?.examId ?? "")).filter(Boolean),
  );
  const submissions = (await adapter.markSubmissions.list()).filter(
    (s: any) =>
      (s.status === "submitted" || s.status === "locked") &&
      (affectedExamIds.size === 0 || affectedExamIds.has(String(s.examId ?? ""))),
  );
  if (submissions.length === 0) {
    res.status(201).json(inserted);
    return;
  }

  const examIdsToLoad = Array.from(
    new Set(submissions.map((s: any) => String(s.examId ?? "")).filter(Boolean)),
  );
  const [students, resultsByExam] = await Promise.all([
    adapter.students.listLite(),
    Promise.all(examIdsToLoad.map((id) => adapter.examResults.listByExam(id))),
  ]);
  const results = resultsByExam.flat();
  for (const submission of submissions) {
    const classStudentIds = students
      .filter((student: any) => student.class === submission.class)
      .map((student: any) => student.id);
    const marksByStudent = new Map(
      results
        .filter((result: any) =>
          result.examId === submission.examId &&
          result.class === submission.class &&
          classStudentIds.includes(result.studentId),
        )
        .map((result: any) => [result.studentId, result.marks?.[submission.subject]]),
    );
    const complete = classStudentIds.length > 0 &&
      classStudentIds.every((studentId: string) => {
        const mark = marksByStudent.get(studentId);
        return typeof mark === "number" && Number.isFinite(mark) && mark >= 0;
      });
    if (!complete) {
      await adapter.markSubmissions.upsert({
        examId: submission.examId,
        class: submission.class,
        subject: submission.subject,
        status: "draft",
        teacherId: null,
        teacherName: null,
        submittedAt: null,
        lockedBy: null,
        lockedAt: null,
      });
    }
  }
  res.status(201).json(inserted);
});

router.post("/exam-results", async (req, res) => {
  const row = await getAdapter().examResults.create(req.body);
  res.status(201).json(row);
});

export default router;
