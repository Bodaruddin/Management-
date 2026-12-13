import crypto from "crypto";
import type { DataAdapter } from "./adapter.js";
import { getAdapter } from "./dbManager.js";

const PAYMENT_SETTINGS_KEY = "student_payment_gateway_settings";
const MANUAL_QR_META_KEY = "student_payment_manual_qr_meta";
const MANUAL_QR_CHUNK_PREFIX = "student_payment_manual_qr_chunk_";
const MANUAL_PAYMENTS_KEY = "student_manual_fee_payments";
const RAZORPAY_ORDERS_KEY = "student_razorpay_fee_orders";

const QR_CHUNK_SIZE = 250_000;
export const MAX_QR_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface PaymentGatewaySettings {
  razorpayEnabled: boolean;
  razorpayMode: "test" | "live";
  razorpayKeyId: string;
  razorpayKeySecretEnc: string;
  manualEnabled: boolean;
  manualUpiId: string;
  manualPayeeName: string;
  manualInstructions: string;
  manualQrMimeType?: string | null;
  manualQrUpdatedAt?: string | null;
  hasManualQrImage: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentGatewaySettings = {
  razorpayEnabled: false,
  razorpayMode: "test",
  razorpayKeyId: "",
  razorpayKeySecretEnc: "",
  manualEnabled: false,
  manualUpiId: "",
  manualPayeeName: "DR. APJ ABDUL KALAM JATIYA VIDYALAYA",
  manualInstructions:
    "Scan the school QR code using any UPI app (PhonePe, Google Pay, Paytm, BHIM), complete the fee payment, and enter the 12-digit UTR / Transaction Number below for admin verification.",
  manualQrMimeType: null,
  manualQrUpdatedAt: null,
  hasManualQrImage: false,
};

export interface RazorpayOrderRecord {
  id: string;
  razorpayOrderId: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  feeCategory: "annual" | "additional";
  feeTypeId: string | null;
  feeTypeName: string;
  amount: number;
  amountPaise: number;
  currency: "INR";
  status: "created" | "paid" | "failed";
  checkoutTokenHash: string;
  checkoutExpiresAt: string;
  razorpayPaymentId?: string;
  receiptNumber?: string;
  feeRecordId?: string;
  createdAt: string;
  paidAt?: string;
}

export interface ManualPaymentSubmission {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  feeCategory: "annual" | "additional";
  feeTypeId: string | null;
  feeTypeName: string;
  amount: number;
  transactionId: string;
  payerNote?: string;
  status: "pending" | "approved" | "rejected";
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  adminRemarks?: string;
  feeRecordId?: string;
  receiptNumber?: string;
}

function getEncryptionKey(): Buffer {
  const seed =
    process.env.PAYMENT_SECRET_ENC_KEY ||
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL ||
    process.env.FIREBASE_PROJECT_ID ||
    "apj-kalam-vidyalaya-payment-secret-v1";
  return crypto.createHash("sha256").update(String(seed)).digest();
}

export function encryptPaymentSecret(plain: string): string {
  const trimmed = plain.trim();
  if (!trimmed) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decryptPaymentSecret(encoded?: string): string {
  if (!encoded || typeof encoded !== "string") return "";
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return "";
  try {
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const data = Buffer.from(parts[3], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (!s) return "";
  if (s.length <= 4) return "••••";
  return `${"•".repeat(Math.min(12, s.length - 4))}${s.slice(-4)}`;
}

export function hashCheckoutToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateCheckoutToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await getAdapter().appSettings.get(key);
    if (row && row.value !== undefined && row.value !== null) {
      return row.value as T;
    }
  } catch {
    // ignore missing setting
  }
  return fallback;
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  await getAdapter().appSettings.set(key, value);
}

export async function getPaymentSettings(): Promise<PaymentGatewaySettings> {
  const stored = await readSetting<Partial<PaymentGatewaySettings>>(PAYMENT_SETTINGS_KEY, {});
  return {
    ...DEFAULT_PAYMENT_SETTINGS,
    ...(stored && typeof stored === "object" ? stored : {}),
  };
}

export async function savePaymentSettings(
  settings: PaymentGatewaySettings,
): Promise<PaymentGatewaySettings> {
  const sanitized: PaymentGatewaySettings = {
    razorpayEnabled: Boolean(settings.razorpayEnabled),
    razorpayMode: settings.razorpayMode === "live" ? "live" : "test",
    razorpayKeyId: String(settings.razorpayKeyId ?? ""),
    razorpayKeySecretEnc: String(settings.razorpayKeySecretEnc ?? ""),
    manualEnabled: Boolean(settings.manualEnabled),
    manualUpiId: String(settings.manualUpiId ?? ""),
    manualPayeeName: String(settings.manualPayeeName ?? DEFAULT_PAYMENT_SETTINGS.manualPayeeName),
    manualInstructions: String(settings.manualInstructions ?? ""),
    manualQrMimeType: settings.manualQrMimeType ?? null,
    manualQrUpdatedAt: settings.manualQrUpdatedAt ?? null,
    hasManualQrImage: Boolean(settings.hasManualQrImage),
    updatedAt: settings.updatedAt ?? new Date().toISOString(),
    updatedBy: settings.updatedBy ?? "Administrator",
  };
  await writeSetting(PAYMENT_SETTINGS_KEY, sanitized);
  return sanitized;
}

export function resolveEffectiveRazorpayCredentials(settings: PaymentGatewaySettings): {
  keyId: string;
  keySecret: string;
  source: "admin" | "env" | "none";
} {
  const adminKeyId = settings.razorpayKeyId.trim();
  const adminSecret = decryptPaymentSecret(settings.razorpayKeySecretEnc);
  if (adminKeyId && adminSecret) {
    return { keyId: adminKeyId, keySecret: adminSecret, source: "admin" };
  }
  const envKeyId = String(process.env.RAZORPAY_KEY_ID ?? "").trim();
  const envSecret = String(process.env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (envKeyId && envSecret) {
    return { keyId: envKeyId, keySecret: envSecret, source: "env" };
  }
  return { keyId: adminKeyId || envKeyId, keySecret: adminSecret || envSecret, source: "none" };
}

export function validateAndDecodeQrImage(rawInput: string): {
  cleanBase64: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  sizeBytes: number;
} {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) {
    throw new Error("QR image data is empty.");
  }

  let base64Body = trimmed;
  const dataUriMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(trimmed);
  if (dataUriMatch) {
    const declaredMime = dataUriMatch[1].toLowerCase();
    if (
      declaredMime !== "image/png" &&
      declaredMime !== "image/jpeg" &&
      declaredMime !== "image/jpg" &&
      declaredMime !== "image/webp"
    ) {
      throw new Error("Unsupported QR image format. Please upload a PNG, JPEG, or WebP image.");
    }
    base64Body = dataUriMatch[2];
  }

  const cleanBase64 = base64Body.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    throw new Error("Invalid QR image encoding.");
  }

  const buf = Buffer.from(cleanBase64, "base64");
  if (buf.length < 10) {
    throw new Error("QR image file is too small or corrupted.");
  }
  if (buf.length > MAX_QR_IMAGE_BYTES) {
    throw new Error("QR image is too large. Maximum allowed size is 5 MB.");
  }

  // Verify real image magic bytes (reject SVG/HTML/scripts disguised as PNG/JPEG)
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  if (!isPng && !isJpeg && !isWebp) {
    throw new Error("Invalid QR image file. Only genuine PNG, JPEG, or WebP images are allowed.");
  }

  const mimeType: "image/png" | "image/jpeg" | "image/webp" = isPng
    ? "image/png"
    : isJpeg
      ? "image/jpeg"
      : "image/webp";

  return { cleanBase64, mimeType, sizeBytes: buf.length };
}

export async function saveManualQrImage(rawInput: string): Promise<{
  mimeType: string;
  sizeBytes: number;
  updatedAt: string;
}> {
  const decoded = validateAndDecodeQrImage(rawInput);
  const prevMeta = await readSetting<{ chunkCount?: number } | null>(MANUAL_QR_META_KEY, null);
  const prevCount = prevMeta?.chunkCount ?? 0;
  const chunkCount = Math.max(1, Math.ceil(decoded.cleanBase64.length / QR_CHUNK_SIZE));
  const updatedAt = new Date().toISOString();

  const writeTasks: Array<Promise<void>> = [];
  for (let i = 0; i < chunkCount; i++) {
    const slice = decoded.cleanBase64.slice(i * QR_CHUNK_SIZE, (i + 1) * QR_CHUNK_SIZE);
    writeTasks.push(writeSetting(`${MANUAL_QR_CHUNK_PREFIX}${i}`, { data: slice }));
  }
  await Promise.all(writeTasks);
  await writeSetting(MANUAL_QR_META_KEY, {
    mimeType: decoded.mimeType,
    chunkCount,
    sizeBytes: decoded.sizeBytes,
    updatedAt,
  });
  if (prevCount > chunkCount) {
    const cleanupTasks: Array<Promise<void>> = [];
    for (let i = chunkCount; i < prevCount; i++) {
      cleanupTasks.push(
        writeSetting(`${MANUAL_QR_CHUNK_PREFIX}${i}`, null).catch(() => undefined),
      );
    }
    await Promise.all(cleanupTasks);
  }

  return { mimeType: decoded.mimeType, sizeBytes: decoded.sizeBytes, updatedAt };
}

export async function getManualQrImageDataUrl(): Promise<string | null> {
  const meta = await readSetting<{
    mimeType?: string;
    chunkCount?: number;
  } | null>(MANUAL_QR_META_KEY, null);
  if (!meta || !meta.mimeType || !meta.chunkCount || meta.chunkCount < 1) {
    return null;
  }
  const indices = Array.from({ length: meta.chunkCount }, (_, i) => i);
  const chunks = await Promise.all(
    indices.map((i) => readSetting<{ data?: string } | null>(`${MANUAL_QR_CHUNK_PREFIX}${i}`, null)),
  );
  const parts: string[] = [];
  for (const chunk of chunks) {
    if (!chunk?.data) return null;
    parts.push(chunk.data);
  }
  return `data:${meta.mimeType};base64,${parts.join("")}`;
}

export async function deleteManualQrImage(): Promise<void> {
  const meta = await readSetting<{ chunkCount?: number } | null>(MANUAL_QR_META_KEY, null);
  const count = meta?.chunkCount ?? 0;
  if (count > 0) {
    const indices = Array.from({ length: count }, (_, i) => i);
    await Promise.all(
      indices.map((i) =>
        writeSetting(`${MANUAL_QR_CHUNK_PREFIX}${i}`, null).catch(() => undefined),
      ),
    );
  }
  await writeSetting(MANUAL_QR_META_KEY, null);
}

export function buildPublicPaymentConfig(
  settings: PaymentGatewaySettings,
  qrImageDataUrl: string | null,
) {
  const creds = resolveEffectiveRazorpayCredentials(settings);
  const razorpayReady = Boolean(settings.razorpayEnabled && creds.keyId && creds.keySecret);
  const manualReady = Boolean(
    settings.manualEnabled && (Boolean(qrImageDataUrl) || Boolean(settings.manualUpiId.trim())),
  );
  return {
    razorpayEnabled: razorpayReady,
    razorpayMode: settings.razorpayMode,
    manualEnabled: manualReady,
    manualUpiId: settings.manualUpiId,
    manualPayeeName: settings.manualPayeeName,
    manualInstructions: settings.manualInstructions,
    manualQrImageDataUrl: manualReady ? qrImageDataUrl : null,
  };
}

export function buildAdminPaymentConfig(
  settings: PaymentGatewaySettings,
  qrImageDataUrl: string | null,
) {
  const adminSecret = decryptPaymentSecret(settings.razorpayKeySecretEnc);
  const creds = resolveEffectiveRazorpayCredentials(settings);
  return {
    razorpayEnabled: settings.razorpayEnabled,
    razorpayMode: settings.razorpayMode,
    razorpayKeyId: settings.razorpayKeyId,
    hasRazorpayKeySecret: Boolean(adminSecret || creds.source === "env"),
    razorpayKeySecretMasked: adminSecret
      ? maskSecret(adminSecret)
      : creds.source === "env"
        ? "Configured via server env"
        : "",
    razorpayReady: Boolean(settings.razorpayEnabled && creds.keyId && creds.keySecret),
    razorpayCredentialSource: creds.source,
    manualEnabled: settings.manualEnabled,
    manualUpiId: settings.manualUpiId,
    manualPayeeName: settings.manualPayeeName,
    manualInstructions: settings.manualInstructions,
    hasManualQrImage: Boolean(qrImageDataUrl),
    manualQrImageDataUrl: qrImageDataUrl,
    manualQrUpdatedAt: settings.manualQrUpdatedAt ?? null,
    updatedAt: settings.updatedAt ?? null,
    updatedBy: settings.updatedBy ?? null,
  };
}

export async function getManualPaymentSubmissions(): Promise<ManualPaymentSubmission[]> {
  const list = await readSetting<ManualPaymentSubmission[]>(MANUAL_PAYMENTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function saveManualPaymentSubmissions(
  list: ManualPaymentSubmission[],
): Promise<void> {
  await writeSetting(MANUAL_PAYMENTS_KEY, list.slice(0, 500));
}

export async function getRazorpayOrders(): Promise<RazorpayOrderRecord[]> {
  const list = await readSetting<RazorpayOrderRecord[]>(RAZORPAY_ORDERS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function saveRazorpayOrders(list: RazorpayOrderRecord[]): Promise<void> {
  await writeSetting(RAZORPAY_ORDERS_KEY, list.slice(0, 500));
}

export async function deleteLinkedPaymentsForFeeRecord(params: {
  feeRecordId: string;
  receiptNumber?: string | null;
  studentId?: string | null;
  amount?: number | null;
  description?: string | null;
}): Promise<{
  deletedManualIds: string[];
  deletedOrderIds: string[];
  receiptNumbers: string[];
}> {
  const targetFeeId = String(params.feeRecordId ?? "").trim();
  const targetReceipt = String(params.receiptNumber ?? "").trim().toLowerCase();
  const targetStudentId = String(params.studentId ?? "").trim();
  const targetAmount = params.amount != null ? Number(params.amount) : null;
  const targetDesc = String(params.description ?? "").toLowerCase();

  const [manualList, orderList] = await Promise.all([
    getManualPaymentSubmissions(),
    getRazorpayOrders(),
  ]);

  const deletedManualIds: string[] = [];
  const receiptSet = new Set<string>();
  if (params.receiptNumber && String(params.receiptNumber).trim()) {
    receiptSet.add(String(params.receiptNumber).trim());
  }

  const remainingManual = manualList.filter((m) => {
    const matchByFeeId = Boolean(targetFeeId) && String(m.feeRecordId ?? "").trim() === targetFeeId;
    const matchByReceipt =
      Boolean(targetReceipt) &&
      String(m.receiptNumber ?? "").trim().toLowerCase() === targetReceipt;
    const tx = String(m.transactionId ?? "").trim().toLowerCase();
    const matchByDescUtr =
      Boolean(tx) &&
      Boolean(targetDesc) &&
      targetDesc.includes(tx) &&
      (!targetStudentId || String(m.studentId) === targetStudentId) &&
      (targetAmount === null || Number(m.amount) === targetAmount);

    if (matchByFeeId || matchByReceipt || matchByDescUtr) {
      deletedManualIds.push(m.id);
      if (m.receiptNumber) receiptSet.add(String(m.receiptNumber).trim());
      return false;
    }
    return true;
  });

  const deletedOrderIds: string[] = [];
  const remainingOrders = orderList.filter((o) => {
    const matchByFeeId = Boolean(targetFeeId) && String(o.feeRecordId ?? "").trim() === targetFeeId;
    const matchByReceipt =
      Boolean(targetReceipt) &&
      String(o.receiptNumber ?? "").trim().toLowerCase() === targetReceipt;
    if (matchByFeeId || matchByReceipt) {
      deletedOrderIds.push(o.id);
      if (o.receiptNumber) receiptSet.add(String(o.receiptNumber).trim());
      return false;
    }
    return true;
  });

  const tasks: Array<Promise<void>> = [];
  if (deletedManualIds.length > 0) {
    tasks.push(saveManualPaymentSubmissions(remainingManual));
  }
  if (deletedOrderIds.length > 0) {
    tasks.push(saveRazorpayOrders(remainingOrders));
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  return {
    deletedManualIds,
    deletedOrderIds,
    receiptNumbers: Array.from(receiptSet),
  };
}

export async function deleteManualPaymentSubmission(
  id: string,
): Promise<ManualPaymentSubmission | null> {
  const list = await getManualPaymentSubmissions();
  const idx = list.findIndex((m) => String(m.id) === String(id));
  if (idx < 0) return null;
  const [removed] = list.splice(idx, 1);
  await saveManualPaymentSubmissions(list);
  return removed;
}

export async function pruneOrphanApprovedManualPayments(
  existingFeeRecords: any[],
): Promise<ManualPaymentSubmission[]> {
  const list = await getManualPaymentSubmissions();
  if (list.length === 0) return list;

  const feeIdSet = new Set(
    existingFeeRecords.map((r) => String(r?.id ?? "").trim()).filter(Boolean),
  );
  const receiptSet = new Set(
    existingFeeRecords
      .map((r) => String(r?.receiptNumber ?? r?.receiptNo ?? "").trim().toLowerCase())
      .filter(Boolean),
  );

  let changed = false;
  const cleaned = list.filter((m) => {
    const status = String(m.status ?? "pending").trim().toLowerCase();
    if (status !== "approved") return true;

    const fid = String(m.feeRecordId ?? "").trim();
    const rcpt = String(m.receiptNumber ?? "").trim().toLowerCase();
    // If an approved manual submission points to a feeRecordId or receiptNumber
    // that no longer exists in feeRecords (admin deleted it), remove it everywhere.
    if (fid && feeIdSet.has(fid)) return true;
    if (rcpt && receiptSet.has(rcpt)) return true;
    if (!fid && !rcpt) return true;

    changed = true;
    return false;
  });

  if (changed) {
    await saveManualPaymentSubmissions(cleaned);
  }
  return cleaned;
}

export async function pruneOrphanApprovedManualPaymentsUsingAdapter(
  adapter: DataAdapter,
): Promise<ManualPaymentSubmission[]> {
  const list = await getManualPaymentSubmissions();
  if (list.length === 0) return list;

  const approvedIds: string[] = [];
  const approvedReceipts: string[] = [];
  for (const m of list) {
    if (String(m.status ?? "pending").trim().toLowerCase() !== "approved") continue;
    const fid = String(m.feeRecordId ?? "").trim();
    const rcpt = String(m.receiptNumber ?? "").trim();
    if (fid) approvedIds.push(fid);
    if (rcpt) approvedReceipts.push(rcpt);
  }

  if (approvedIds.length === 0 && approvedReceipts.length === 0) {
    return list;
  }

  const { ids: existingIds, receipts: existingReceipts } =
    await adapter.feeRecords.findExistingRefs(approvedIds, approvedReceipts);

  let changed = false;
  const cleaned = list.filter((m) => {
    const status = String(m.status ?? "pending").trim().toLowerCase();
    if (status !== "approved") return true;

    const fid = String(m.feeRecordId ?? "").trim();
    const rcpt = String(m.receiptNumber ?? "").trim().toLowerCase();
    if (fid && existingIds.has(fid)) return true;
    if (rcpt && existingReceipts.has(rcpt)) return true;
    if (!fid && !rcpt) return true;

    changed = true;
    return false;
  });

  if (changed) {
    await saveManualPaymentSubmissions(cleaned);
  }
  return cleaned;
}

export async function createRazorpayOrderRemote(params: {
  keyId: string;
  keySecret: string;
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string; status: string }> {
  const authHeader = Buffer.from(`${params.keyId}:${params.keySecret}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: "INR",
      receipt: params.receipt.slice(0, 40),
      notes: params.notes,
    }),
  });
  const payload: any = await response.json().catch(() => null);
  if (!response.ok || !payload?.id) {
    const errMsg =
      payload?.error?.description ||
      payload?.error?.reason ||
      `Razorpay API returned HTTP ${response.status}`;
    throw new Error(errMsg);
  }
  return {
    id: String(payload.id),
    amount: Number(payload.amount),
    currency: String(payload.currency || "INR"),
    status: String(payload.status || "created"),
  };
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const { orderId, paymentId, signature, keySecret } = params;
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function escapeHtml(str: string): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
