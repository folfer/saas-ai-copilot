const VALID_ID = /^[a-z0-9_-]{1,32}$/i;

/**
 * Fake auth for the demo: `x-user-id` header, then `uid` cookie, then "demo".
 * Anyone can claim any id. Replace with a real session before trusting it.
 */
export function getUserId(req: Request): string {
  const cookie = req.headers.get('cookie')?.match(/(?:^|;\s*)uid=([^;]+)/)?.[1];
  const id = req.headers.get('x-user-id') ?? cookie ?? 'demo';
  return VALID_ID.test(id) ? id : 'demo';
}
