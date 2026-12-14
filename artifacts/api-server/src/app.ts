import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { gzip } from "node:zlib";
import router from "./routes";
import { logger } from "./lib/logger";
import { egressMonitorMiddleware } from "./lib/egressMonitor";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(egressMonitorMiddleware());

// Compress JSON payloads > 1 KB using native Node.js zlib (60–85% smaller over mobile networks)
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers["accept-encoding"] ?? "");
  if (req.method === "HEAD" || !/\bgzip\b/i.test(acceptEncoding)) {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.headersSent) return res;
    let payload: string;
    try {
      payload = JSON.stringify(body);
    } catch {
      return origJson(body);
    }
    if (!payload || payload.length < 1024) {
      return origJson(body);
    }
    const rawBuf = Buffer.from(payload, "utf8");
    (res.locals as any).__egressRawBytes = rawBuf.length;
    gzip(rawBuf, { level: 5 }, (err, compressed) => {
      if (res.headersSent) return;
      if (err || !compressed || compressed.length >= rawBuf.length) {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(rawBuf);
        return;
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", String(compressed.length));
      res.end(compressed);
    });
    return res;
  }) as typeof res.json;
  next();
});

app.get("/", (_req, res) => {
  res.json({ status: "ok", message: "API server is running" });
});

app.use("/api", router);

// ── Global JSON error handler ─────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = typeof err?.status === "number" ? err.status
    : typeof err?.statusCode === "number" ? err.statusCode
    : err?.code === "NO_DB_CONNECTION" ? 503
    : 500;
  const message = err?.message ?? "Internal server error";
  logger.error({ err, status }, message);
  if (!res.headersSent) {
    res.status(status).json({ error: message });
  }
});

export default app;
