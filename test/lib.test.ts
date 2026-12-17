import { describe, expect, it } from 'vitest';
import { costUsd } from '../lib/llm';
import { createRateLimiter } from '../lib/rate-limit';
import { getUserId } from '../lib/user';

describe('rate limiter', () => {
  it('allows `limit` requests per window per key, then reports when to retry', () => {
    let now = 0;
    const limit = createRateLimiter({ limit: 2, windowMs: 60_000, now: () => now });

    expect(limit('alice')).toEqual({ ok: true, remaining: 1 });
    expect(limit('alice')).toEqual({ ok: true, remaining: 0 });
    now = 15_000;
    expect(limit('alice')).toEqual({ ok: false, retryAfterS: 45 });
    expect(limit('bob').ok).toBe(true); // separate bucket

    now = 60_000; // new window
    expect(limit('alice')).toEqual({ ok: true, remaining: 1 });
  });
});

describe('costUsd', () => {
  const p = { input: 0.3, cachedInput: 0.006, output: 1.2 };
  const usage = (input: number, cached: number, output: number) =>
    ({
      inputTokens: input,
      inputTokenDetails: { noCacheTokens: input - cached, cacheReadTokens: cached, cacheWriteTokens: undefined },
      outputTokens: output,
      outputTokenDetails: { textTokens: output, reasoningTokens: undefined },
      totalTokens: input + output,
    }) as Parameters<typeof costUsd>[0];

  it('prices uncached input, cached input and output separately', () => {
    // 600 uncached * 0.3 + 400 cached * 0.006 + 200 out * 1.2, per 1M tokens
    expect(costUsd(usage(1000, 400, 200), p)).toBeCloseTo((600 * 0.3 + 400 * 0.006 + 200 * 1.2) / 1e6, 12);
  });

  it('treats missing usage as zero', () => {
    expect(costUsd({} as Parameters<typeof costUsd>[0], p)).toBe(0);
  });
});

describe('getUserId', () => {
  const req = (headers: Record<string, string>) => new Request('http://x', { headers });

  it('reads the header first, then the cookie, then falls back to demo', () => {
    expect(getUserId(req({ 'x-user-id': 'alice', cookie: 'uid=bob' }))).toBe('alice');
    expect(getUserId(req({ cookie: 'theme=dark; uid=bob' }))).toBe('bob');
    expect(getUserId(req({}))).toBe('demo');
  });

  it('rejects ids that are not short slugs', () => {
    expect(getUserId(req({ 'x-user-id': '../../etc' }))).toBe('demo');
  });
});
