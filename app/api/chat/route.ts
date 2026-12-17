import { handleChat } from '../../../lib/chat';
import { getModel } from '../../../lib/llm';
import { createRateLimiter } from '../../../lib/rate-limit';
import { getUserId } from '../../../lib/user';

export const maxDuration = 30;

const limit = createRateLimiter({
  limit: Number(process.env.RATE_LIMIT_PER_MINUTE || 10),
  windowMs: 60_000,
});

export async function POST(req: Request) {
  const userId = getUserId(req);
  const rl = limit(userId);
  if (!rl.ok)
    return Response.json(
      { error: `Rate limit exceeded, try again in ${rl.retryAfterS}s` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterS) } },
    );

  const body = await req.json().catch(() => null);
  try {
    return await handleChat({ messages: body?.messages, userId, model: getModel() });
  } catch (err) {
    // validateUIMessages rejects malformed or tampered history. Details stay in the server log.
    console.warn('invalid chat request', userId, err instanceof Error ? err.message : err);
    return Response.json({ error: 'Invalid messages' }, { status: 400 });
  }
}
