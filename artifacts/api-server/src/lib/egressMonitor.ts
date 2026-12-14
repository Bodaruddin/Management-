/**
 * Privacy-safe backend egress & database cache monitor.
 *
 * Records ONLY aggregated operational metrics:
 *  - Normalized API endpoint path (IDs replaced with `:id`, query strings stripped)
 *  - Request count
 *  - Wire response size in bytes (actual transmitted bytes, after gzip if compressed)
 *  - Uncompressed payload size in bytes
 *  - Daily totals (rolling 14-day window)
 *  - Most data-intensive endpoints
 *  - In-memory adapter cache hit vs. remote DB query counts
 *
 * NEVER logs passwords, auth tokens, headers, query parameters, or student PII.
 */
import type { NextFunction, Request, Response } from "express";

const MAX_DAILY_BUCKETS = 14;
const MAX_ENDPOINT_BUCKETS = 250;
const SCHOOL_TIME_ZONE = process.env.SCHOOL_TIME_ZONE ?? "Asia/Kolkata";

export interface EndpointMetric {
  endpoint: string;
  requests: number;
  wireBytes: number;
  rawBytes: number;
  notModifiedCount: number;
  lastSeenAt: string;
}

interface DailyBucket {
  date: string;
  requests: number;
  wireBytes: number;
  rawBytes: number;
  notModifiedCount: number;
  endpoints: Map<string, EndpointMetric>;
}

interface DbResourceStats {
  cacheHits: number;
  dbQueries: number;
}

const startedAt = new Date().toISOString();
const startedAtMs = Date.now();
const totalEndpoints = new Map<string, EndpointMetric>();
const dailyBuckets = new Map<string, DailyBucket>();
const dbCacheByResource = new Map<string, DbResourceStats>();

let totalRequests = 0;
let totalWireBytes = 0;
let totalRawBytes = 0;
let totalNotModified = 0;

function todayDateKey(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: SCHOOL_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
    const date = `${part("year")}-${part("month")}-${part("day")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  } catch {
    // Fallback to UTC date
  }
  return new Date().toISOString().slice(0, 10);
}

const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_RE = /^\d+$/;
const LONG_HEX_RE = /^[0-9a-f]{16,}$/i;
const GENERATED_ID_RE = /^(?:[a-z]{1,12}_[0-9a-z_-]{6,}|[a-z]+-\d{8,}[a-z0-9-]*)$/i;
const DATE_SEGMENT_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize an HTTP path so dynamic entity IDs, dates, and query strings are
 * stripped before aggregation. Prevents PII or tokens from ever entering metrics.
 */
export function normalizeEndpointPath(rawUrl: string): string {
  const pathOnly = String(rawUrl || "/").split("?")[0].split("#")[0];
  const segments = pathOnly.split("/").filter(Boolean);
  if (segments.length === 0) return "/";

  const normalized = segments.map((seg) => {
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      decoded = seg;
    }
    if (
      UUID_SEGMENT_RE.test(decoded) ||
      NUMERIC_SEGMENT_RE.test(decoded) ||
      LONG_HEX_RE.test(decoded) ||
      GENERATED_ID_RE.test(decoded) ||
      DATE_SEGMENT_RE.test(decoded) ||
      decoded.length > 36
    ) {
      return ":id";
    }
    return decoded;
  });

  const joined = "/" + normalized.join("/");
  return joined.length > 120 ? joined.slice(0, 120) : joined;
}

function bytesToMB(bytes: number): number {
  return Number((bytes / (1024 * 1024)).toFixed(3));
}

function pruneOldDays(): void {
  if (dailyBuckets.size <= MAX_DAILY_BUCKETS) return;
  const sortedDates = Array.from(dailyBuckets.keys()).sort();
  while (sortedDates.length > MAX_DAILY_BUCKETS) {
    const oldest = sortedDates.shift();
    if (oldest) dailyBuckets.delete(oldest);
  }
}

function upsertEndpointMetric(
  map: Map<string, EndpointMetric>,
  key: string,
  wireBytes: number,
  rawBytes: number,
  statusCode: number,
  nowIso: string,
): void {
  let effectiveKey = key;
  if (!map.has(effectiveKey) && map.size >= MAX_ENDPOINT_BUCKETS) {
    effectiveKey = "OTHER";
  }
  const existing = map.get(effectiveKey);
  if (existing) {
    existing.requests += 1;
    existing.wireBytes += wireBytes;
    existing.rawBytes += rawBytes;
    if (statusCode === 304) existing.notModifiedCount += 1;
    existing.lastSeenAt = nowIso;
  } else {
    map.set(effectiveKey, {
      endpoint: effectiveKey,
      requests: 1,
      wireBytes,
      rawBytes,
      notModifiedCount: statusCode === 304 ? 1 : 0,
      lastSeenAt: nowIso,
    });
  }
}

export function recordHttpEgress(
  method: string,
  rawPath: string,
  statusCode: number,
  wireBytes: number,
  rawBytes?: number,
): void {
  const safeWire = Math.max(0, Math.floor(Number.isFinite(wireBytes) ? wireBytes : 0));
  const safeRaw = Math.max(safeWire, Math.floor(Number.isFinite(rawBytes ?? safeWire) ? (rawBytes ?? safeWire) : safeWire));
  const normalizedMethod = String(method || "GET").toUpperCase().slice(0, 10);
  const normalizedPath = normalizeEndpointPath(rawPath);
  const key = `${normalizedMethod} ${normalizedPath}`;
  const nowIso = new Date().toISOString();
  const dateKey = todayDateKey();

  totalRequests += 1;
  totalWireBytes += safeWire;
  totalRawBytes += safeRaw;
  if (statusCode === 304) totalNotModified += 1;

  upsertEndpointMetric(totalEndpoints, key, safeWire, safeRaw, statusCode, nowIso);

  let day = dailyBuckets.get(dateKey);
  if (!day) {
    day = {
      date: dateKey,
      requests: 0,
      wireBytes: 0,
      rawBytes: 0,
      notModifiedCount: 0,
      endpoints: new Map(),
    };
    dailyBuckets.set(dateKey, day);
    pruneOldDays();
  }
  day.requests += 1;
  day.wireBytes += safeWire;
  day.rawBytes += safeRaw;
  if (statusCode === 304) day.notModifiedCount += 1;
  upsertEndpointMetric(day.endpoints, key, safeWire, safeRaw, statusCode, nowIso);
}

export function recordDbAccess(resource: string, cacheHit: boolean): void {
  const key = String(resource || "other").slice(0, 48);
  let stats = dbCacheByResource.get(key);
  if (!stats) {
    stats = { cacheHits: 0, dbQueries: 0 };
    dbCacheByResource.set(key, stats);
  }
  if (cacheHit) {
    stats.cacheHits += 1;
  } else {
    stats.dbQueries += 1;
  }
}

function chunkByteLength(chunk: unknown, encoding?: BufferEncoding): number {
  if (chunk === null || chunk === undefined) return 0;
  if (Buffer.isBuffer(chunk)) return chunk.length;
  if (chunk instanceof Uint8Array) return chunk.byteLength;
  if (typeof chunk === "string") return Buffer.byteLength(chunk, encoding || "utf8");
  return 0;
}

export function egressMonitorMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    let wireBytes = 0;
    let recorded = false;

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: any, encoding?: any, cb?: any) => {
      wireBytes += chunkByteLength(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : undefined);
      return origWrite(chunk, encoding, cb);
    }) as typeof res.write;

    res.end = ((chunk?: any, encoding?: any, cb?: any) => {
      if (chunk !== undefined && typeof chunk !== "function") {
        wireBytes += chunkByteLength(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : undefined);
      }
      if (!recorded) {
        recorded = true;
        const rawBytesHint = typeof (res.locals as any)?.__egressRawBytes === "number"
          ? (res.locals as any).__egressRawBytes
          : wireBytes;
        const routePath = req.originalUrl || req.url || "/";
        recordHttpEgress(req.method, routePath, res.statusCode, wireBytes, rawBytesHint);
      }
      return origEnd(chunk, encoding, cb);
    }) as typeof res.end;

    next();
  };
}

function formatEndpointRow(item: EndpointMetric) {
  return {
    endpoint: item.endpoint,
    requests: item.requests,
    wireBytes: item.wireBytes,
    wireMB: bytesToMB(item.wireBytes),
    rawBytes: item.rawBytes,
    rawMB: bytesToMB(item.rawBytes),
    avgWireBytes: item.requests > 0 ? Math.round(item.wireBytes / item.requests) : 0,
    notModifiedCount: item.notModifiedCount,
    lastSeenAt: item.lastSeenAt,
  };
}

function compressionSavingsPct(rawBytes: number, wireBytes: number): number {
  if (rawBytes <= 0 || wireBytes >= rawBytes) return 0;
  return Number((((rawBytes - wireBytes) / rawBytes) * 100).toFixed(1));
}

export function getEgressReport() {
  const dateKey = todayDateKey();
  const todayBucket = dailyBuckets.get(dateKey);

  const dailyTotals = Array.from(dailyBuckets.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((day) => ({
      date: day.date,
      requests: day.requests,
      wireBytes: day.wireBytes,
      wireMB: bytesToMB(day.wireBytes),
      rawBytes: day.rawBytes,
      rawMB: bytesToMB(day.rawBytes),
      notModifiedCount: day.notModifiedCount,
      compressionSavedPercent: compressionSavingsPct(day.rawBytes, day.wireBytes),
    }));

  const sortedAllEndpoints = Array.from(totalEndpoints.values())
    .sort((a, b) => b.wireBytes - a.wireBytes)
    .map(formatEndpointRow);

  const todayTopEndpoints = todayBucket
    ? Array.from(todayBucket.endpoints.values())
        .sort((a, b) => b.wireBytes - a.wireBytes)
        .slice(0, 15)
        .map(formatEndpointRow)
    : [];

  let totalHits = 0;
  let totalDbQueries = 0;
  const byResource = Array.from(dbCacheByResource.entries())
    .map(([resource, stats]) => {
      totalHits += stats.cacheHits;
      totalDbQueries += stats.dbQueries;
      const total = stats.cacheHits + stats.dbQueries;
      return {
        resource,
        cacheHits: stats.cacheHits,
        dbQueries: stats.dbQueries,
        hitRatePercent: total > 0 ? Number(((stats.cacheHits / total) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.dbQueries - a.dbQueries);

  const totalDbLookups = totalHits + totalDbQueries;

  return {
    startedAt,
    uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
    todayDate: dateKey,
    today: {
      requests: todayBucket?.requests ?? 0,
      wireBytes: todayBucket?.wireBytes ?? 0,
      wireMB: bytesToMB(todayBucket?.wireBytes ?? 0),
      rawBytes: todayBucket?.rawBytes ?? 0,
      rawMB: bytesToMB(todayBucket?.rawBytes ?? 0),
      notModifiedCount: todayBucket?.notModifiedCount ?? 0,
      compressionSavedPercent: compressionSavingsPct(
        todayBucket?.rawBytes ?? 0,
        todayBucket?.wireBytes ?? 0,
      ),
    },
    sinceBoot: {
      requests: totalRequests,
      wireBytes: totalWireBytes,
      wireMB: bytesToMB(totalWireBytes),
      rawBytes: totalRawBytes,
      rawMB: bytesToMB(totalRawBytes),
      notModifiedCount: totalNotModified,
      compressionSavedPercent: compressionSavingsPct(totalRawBytes, totalWireBytes),
    },
    dailyTotals,
    todayTopEndpoints,
    topEndpoints: sortedAllEndpoints.slice(0, 20),
    endpointCount: sortedAllEndpoints.length,
    dbCacheStats: {
      totalLookups: totalDbLookups,
      cacheHits: totalHits,
      dbQueries: totalDbQueries,
      hitRatePercent: totalDbLookups > 0 ? Number(((totalHits / totalDbLookups) * 100).toFixed(1)) : 0,
      byResource,
    },
  };
}

export function resetEgressMetrics(): void {
  totalEndpoints.clear();
  dailyBuckets.clear();
  dbCacheByResource.clear();
  totalRequests = 0;
  totalWireBytes = 0;
  totalRawBytes = 0;
  totalNotModified = 0;
}
