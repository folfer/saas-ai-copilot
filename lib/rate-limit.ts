export type RateLimitResult = { ok: true; remaining: number } | { ok: false; retryAfterS: number };

/**
 * Fixed-window limiter: `limit` requests per `windowMs` per key.
 * ponytail: in-memory and per instance. Use Redis/Upstash (same interface) once there is more than one instance.
 */
export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }) {
  const windows = new Map<string, { start: number; count: number }>();

  return (key: string): RateLimitResult => {
    const t = now();
    // Drop expired windows so random keys can't grow the map forever.
    if (windows.size > 10_000) for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);

    let w = windows.get(key);
    if (!w || t - w.start >= windowMs) windows.set(key, (w = { start: t, count: 0 }));
    if (w.count >= limit) return { ok: false, retryAfterS: Math.ceil((w.start + windowMs - t) / 1000) };
    w.count++;
    return { ok: true, remaining: limit - w.count };
  };
}
