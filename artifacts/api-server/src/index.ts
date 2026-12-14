import app from "./app";
import { logger } from "./lib/logger";
import { initDbManager } from "./lib/dbManager";
import { runDailyNotificationScheduler } from "./lib/teacherNotifications";
import {
  markForgottenTeacherCheckouts,
  markMissedTeacherAttendance,
} from "./routes/teacherAttendance";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await initDbManager();

let absenceTickBusy = false;
const runAbsenceSweep = async () => {
  if (absenceTickBusy) return;
  absenceTickBusy = true;
  try {
    const result = await markMissedTeacherAttendance();
    if (result.created > 0) logger.info({ date: result.date, created: result.created }, "Automatic teacher absence records created");
  } catch (error) {
    logger.error({ error }, "Automatic teacher absence sweep failed");
  } finally {
    absenceTickBusy = false;
  }
};

let autoCheckoutTickBusy = false;
const runAutomaticCheckoutSweep = async () => {
  if (autoCheckoutTickBusy) return;
  autoCheckoutTickBusy = true;
  try {
    const result = await markForgottenTeacherCheckouts();
    if (result.closed > 0) {
      logger.info({ date: result.date, closed: result.closed }, "Automatic teacher checkout records created");
    }
  } catch (error) {
    logger.error({ error }, "Automatic teacher checkout sweep failed");
  } finally {
    autoCheckoutTickBusy = false;
  }
};

// 15-minute reconciliation sweeps (96/day vs 288/day) — both sweeps short-circuit
// via cached settings and date completion guards outside school cutoff windows.
const SWEEP_INTERVAL_MS = 15 * 60_000;

await runAbsenceSweep();
const absenceSweepTimer = setInterval(() => {
  void runAbsenceSweep();
}, SWEEP_INTERVAL_MS);
absenceSweepTimer.unref?.();

void runDailyNotificationScheduler();
const notificationTimer = setInterval(() => {
  void runDailyNotificationScheduler();
}, 60_000);
notificationTimer.unref?.();

await runAutomaticCheckoutSweep();
const automaticCheckoutSweepTimer = setInterval(() => {
  void runAutomaticCheckoutSweep();
}, SWEEP_INTERVAL_MS);
automaticCheckoutSweepTimer.unref?.();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
