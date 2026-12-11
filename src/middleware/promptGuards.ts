import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

/**
 * Guards for POST /api/prompt. The endpoint triggers a paid LLM call and an
 * admin-level Overseerr request, so it must not rely on the reverse proxy alone.
 */

/** A prompt is one spoken sentence; anything bigger than this is not a prompt. */
export const MAX_BODY_BYTES = 4 * 1024;

export const promptBodyLimit = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json({ message: 'Request body too large' }, 413),
});

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Requires `Authorization: Bearer <PROMPT_TOKEN>` when PROMPT_TOKEN is set.
 * When it is not set the request is let through (index.ts warns at startup), so
 * deploying this before the caller sends the header does not break it.
 */
export const promptAuth: MiddlewareHandler = async (c, next) => {
  const expected = process.env.PROMPT_TOKEN;
  if (!expected) return next();

  const header = c.req.header('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const presented = match?.[1]?.trim() ?? '';

  // Compare fixed-length digests: timingSafeEqual needs equal lengths, and
  // hashing first keeps the token length out of the timing as well.
  if (!presented || !timingSafeEqual(digest(presented), digest(expected))) {
    return c.json({ message: 'Unauthorized' }, 401);
  }
  return next();
};

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Small in-memory limit, global rather than per-IP: the service has a single
 * legitimate caller, and behind a tunnel + proxy the client address is not
 * trustworthy anyway. Every request that passes auth counts, including ones
 * later rejected by validation.
 */
export function createPromptRateLimit(
  perMinute = positiveInt(process.env.RATE_LIMIT_PER_MINUTE, 10),
  perDay = positiveInt(process.env.RATE_LIMIT_PER_DAY, 100),
): MiddlewareHandler {
  let hits: number[] = []; // timestamps within the last day, oldest first

  return async (c, next) => {
    const now = Date.now();
    hits = hits.filter((t) => now - t < DAY_MS);
    const lastMinute = hits.filter((t) => now - t < MINUTE_MS).length;

    if (hits.length >= perDay || lastMinute >= perMinute) {
      const oldestBlocking = hits.length >= perDay ? hits[0]! + DAY_MS : hits[hits.length - perMinute]! + MINUTE_MS;
      c.header('Retry-After', String(Math.max(1, Math.ceil((oldestBlocking - now) / 1000))));
      return c.json({ message: 'Too many requests. Try again later.' }, 429);
    }

    hits.push(now);
    return next();
  };
}
