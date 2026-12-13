import { Router } from "express";
import { getAdapter } from "../lib/dbManager.js";
import { deleteLinkedPaymentsForFeeRecord } from "../lib/studentPaymentStore.js";
import { getSchoolNotices, saveSchoolNotices } from "../lib/studentPortalStore.js";
import { deleteAdminAlertsByPaymentIds } from "../lib/teacherNotifications.js";

const router = Router();

router.get("/fee-records", async (_req, res) => {
  const rows = await getAdapter().feeRecords.list();
  res.json(rows);
});

router.post("/fee-records", async (req, res) => {
  const body = req.body;
  if (!body.studentId || body.amount == null) {
    res.status(400).json({ error: "studentId and amount are required" });
    return;
  }
  const row = await getAdapter().feeRecords.create(body);
  res.status(201).json(row);
});

router.put("/fee-records/:id", async (req, res) => {
  const row = await getAdapter().feeRecords.update(req.params.id, req.body);
  if (!row) {
    res.status(404).json({ error: "Fee record not found" });
    return;
  }
  res.json(row);
});

router.delete("/fee-records/:id", async (req, res) => {
  const feeRecordId = String(req.params.id ?? "").trim();
  let existing: any = null;
  try {
    const allRecords = await getAdapter().feeRecords.list();
    existing = allRecords.find((r: any) => String(r?.id ?? "") === feeRecordId) ?? null;
  } catch {
    existing = null;
  }

  await getAdapter().feeRecords.delete(feeRecordId);

  // Cascade-delete linked manual QR submissions, Razorpay orders, admin alerts, and receipt notices
  // so deleting payment history removes it cleanly across Admin, Teacher, and Student panels.
  try {
    const cascade = await deleteLinkedPaymentsForFeeRecord({
      feeRecordId,
      receiptNumber: existing?.receiptNumber ?? existing?.receiptNo ?? null,
      studentId: existing?.studentId ?? null,
      amount: existing?.amount ?? null,
      description: existing?.description ?? null,
    });

    if (cascade.deletedManualIds.length > 0) {
      await deleteAdminAlertsByPaymentIds(cascade.deletedManualIds).catch(() => undefined);
    }

    if (cascade.receiptNumbers.length > 0) {
      const lowerReceipts = cascade.receiptNumbers
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean);
      const notices = await getSchoolNotices();
      const filteredNotices = notices.filter((n) => {
        if (n.category !== "fee") return true;
        const hay = `${n.title ?? ""} ${n.body ?? ""}`.toLowerCase();
        return !lowerReceipts.some((rcpt) => hay.includes(rcpt));
      });
      if (filteredNotices.length !== notices.length) {
        await saveSchoolNotices(filteredNotices);
      }
    }
  } catch {
    // Non-fatal: primary fee record is already deleted
  }

  res.status(204).send();
});

export default router;
