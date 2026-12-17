/**
 * Real end-to-end run against the configured LLM, through the actual route handler
 * (rate limit, user id, tools, approval, continuation). Usage: pnpm smoke [runs]
 */
import type { UIMessage } from 'ai';
import { POST } from '../app/api/chat/route';
import type { ChatMetadata } from '../lib/chat';
import { listTasks } from '../lib/tasks';
import { answerApprovals, send, toolParts, userMessage } from './chat-client';

const runs = Number(process.argv[2] ?? 1);
type Row = { run: number; step: string; latencyMs: number; costUsd: number; tokens: string; tools: string; ok: boolean };
const rows: Row[] = [];

async function timed(run: number, step: string, userId: string, history: UIMessage[], check: (m: UIMessage) => boolean) {
  const t0 = performance.now();
  const reply = await send(POST, history, { 'x-user-id': userId });
  const meta = (reply.metadata ?? {}) as ChatMetadata;
  rows.push({
    run,
    step,
    latencyMs: Math.round(performance.now() - t0),
    costUsd: meta.costUsd ?? 0,
    tokens: `${meta.inputTokens}+${meta.outputTokens}`,
    tools: toolParts(reply).map((p) => `${p.type.slice(5)}:${p.state}`).join(', '),
    ok: check(reply),
  });
  return reply;
}

for (let run = 1; run <= runs; run++) {
  const userId = `smoke${run}`;
  const lastText = (m: UIMessage) => m.parts.findLast((p) => p.type === 'text')?.text ?? '';

  // 1. read: should call listTasks/searchTasks automatically and answer
  const q1 = [userMessage('Quais tarefas eu tenho em aberto?')];
  const r1 = await timed(run, 'read (auto tool)', userId, q1, (m) => toolParts(m).some((p) => p.state === 'output-available') && !!lastText(m));
  console.log(`[run ${run}] copilot: ${lastText(r1)}`);

  // 2. write: must stop at an approval request without changing data
  const before = listTasks(userId).length;
  const q2 = [...q1, r1, userMessage('Crie uma tarefa: preparar demo do copiloto')];
  const r2 = await timed(run, 'write → approval request', userId, q2, (m) =>
    toolParts(m).some((p) => p.type === 'tool-createTask' && p.state === 'approval-requested') && listTasks(userId).length === before,
  );

  // 3. approve: the server executes the tool and the model confirms
  const r3 = await timed(run, 'approve → execute', userId, [...q2, answerApprovals(r2, true)], () =>
    listTasks(userId).some((t) => /demo do copiloto/i.test(t.title)),
  );
  console.log(`[run ${run}] copilot: ${lastText(r3)}`);
}

console.table(rows);
const total = rows.reduce((a, r) => a + r.costUsd, 0);
console.log(`all checks passed: ${rows.every((r) => r.ok)}; total cost $${total.toFixed(6)} for ${rows.length} requests`);
