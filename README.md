# SaaS AI Copilot
> A tiny Next.js task manager with an AI copilot that reads freely but asks before it writes.

[![CI](https://github.com/folfer/saas-ai-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/folfer/saas-ai-copilot/actions/workflows/ci.yml) ![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6) ![Next.js](https://img.shields.io/badge/Next.js-16-black)

## What this demonstrates

- **Human-in-the-loop tool calling**: read tools (`listTasks`, `searchTasks`) run automatically. Write tools (`createTask`, `completeTask`, `deleteTask`) stop at an approval request the user must click, using AI SDK 7's native `toolApproval`.
- **Approvals the client can't forge**: approval requests are HMAC-signed (`experimental_toolApprovalSecret`), so an edited request body can't approve a call the server never issued or change its input. There are tests for both attacks.
- **SaaS guardrails around the LLM**: a per-user rate limit (429 + `Retry-After`), a cost log on every request (tokens × configurable price) and the user's history validated at the trust boundary (`validateUIMessages`).
- **Testable AI code**: the tool-calling flow (auto-run, approve, deny, forged approval, per-user scoping) is tested offline with a scripted mock model.
- **Measured, not guessed**: a smoke script drives the real route handler against DeepSeek and records latency and cost per request.

## Architecture

```mermaid
sequenceDiagram
  participant U as Browser (useChat)
  participant R as POST /api/chat
  participant L as LLM (deepseek-flash)
  participant S as Task store (in-memory)
  U->>R: messages (+ uid cookie)
  R->>R: rate limit per user · validateUIMessages
  R->>L: streamText(tools, toolApproval)
  L-->>R: tool call listTasks
  R->>S: read (runs automatically)
  L-->>R: tool call createTask
  R-->>U: approval-requested (HMAC-signed)
  U->>U: user clicks Approve / Deny
  U->>R: messages + approval response
  R->>R: verify signature + input
  R->>S: write (only if approved)
  R-->>U: streamed answer + cost metadata
  R->>R: log {userId, tokens, costUsd, latencyMs}
```

## Quick start

```bash
pnpm install
cp .env.example .env     # set DEEPSEEK_API_KEY
pnpm dev                 # http://localhost:3000

pnpm test                # offline, mocked model
pnpm typecheck && pnpm build
pnpm smoke 5             # real round-trips against the configured LLM (costs ~$0.0005 per run)
```

Try "what is still open?", "create a task to call the bank" (Approve or Deny) or "mark the checkout PR as done". Switch the user in the top-left select to see that each user has their own tasks and their own rate limit.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `LLM_PROVIDER` | `deepseek` | `deepseek` \| `openai` \| `anthropic` \| `ollama` |
| `LLM_MODEL` | `deepseek-flash` | Required for providers other than DeepSeek |
| `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | – | Key for the chosen provider |
| `OLLAMA_BASE_URL` | `http://localhost:11434/v1` | Local Ollama (the model must support tool calling) |
| `LLM_THINKING` | `disabled` | DeepSeek only: `enabled` turns on thinking mode |
| `RATE_LIMIT_PER_MINUTE` | `10` | Chat requests per minute per user (approval round-trips count) |
| `TOOL_APPROVAL_SECRET` | random per process | HMAC key for approvals. **Set it** when running more than one instance |
| `PRICE_INPUT_PER_MTOK` / `PRICE_CACHED_INPUT_PER_MTOK` / `PRICE_OUTPUT_PER_MTOK` | `0.30` / `0.006` / `1.20` | USD per 1M tokens. Defaults: `deepseek-flash` peak-hour list price on 2026-12-17 |

## How it works

| File | Role |
|---|---|
| `lib/chat.ts` | The core. Validates the incoming UI messages, runs `streamText` with tools, `toolApproval` and the approval secret, logs cost in `onEnd` and attaches cost metadata to the streamed message. |
| `lib/tools.ts` | Tools are built per request, closed over `userId`, so a handler can only touch the caller's tasks. `toolApproval` marks the three write tools as `'user-approval'`. |
| `lib/rate-limit.ts` | Fixed-window limiter keyed by user id, with an injectable clock for tests. |
| `lib/llm.ts` | Provider picker from env, DeepSeek thinking toggle, `costUsd(usage)`. |
| `lib/user.ts` | Fake auth: `x-user-id` header → `uid` cookie → `demo`. |
| `app/api/chat/route.ts` | Thin HTTP layer: user id, rate limit (429), 400 on malformed history. |
| `components/App.tsx` | `useChat` + `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`. Renders tool parts and shows Approve/Deny buttons for pending approvals. |
| `scripts/chat-client.ts` | Drives the route in-process with the same `DefaultChatTransport` the browser uses. Shared by tests and the smoke script. |

## Results

`pnpm smoke 5` on **2026-12-17**, `deepseek-flash`, thinking off. Each run is one conversation for a fresh user, driven through the real `POST /api/chat` handler (latency is wall-clock until the stream ends, measured in-process, so there's no HTTP overhead):

| Step | Model calls | Latency median (min–max) | Cost median per request |
|---|---|---|---|
| "Quais tarefas eu tenho em aberto?" → `listTasks` runs automatically, then answer | 2 | 2,153 ms (1,447–2,499) | $0.000243 |
| "Crie uma tarefa…" → stops at `createTask` approval, data unchanged | 1 | 886 ms (713–1,034) | $0.000104 |
| Approve → server executes `createTask`, model confirms | 1 | 745 ms (722–1,115) | $0.000107 |

- All 15 requests passed their checks: tool state, the store unchanged before approval and the task present after it.
- **$0.00045 per full 3-request conversation, about $0.45 per 1,000.** Most of the input (~900 tokens per call) is the system prompt plus the five tool schemas. The user's text is a rounding error.
- Raw log: [`results/smoke-2026-12-17.txt`](results/smoke-2026-12-17.txt).

## Where this breaks

- **Fake identity.** The user id is a cookie or header anyone can set, so per-user isolation and rate limiting are only as strong as that. In production, derive `userId` from a real session (Auth.js, Clerk, etc.).
- **In-memory state.** Tasks and rate-limit windows live in one Node process. They reset on restart and aren't shared across serverless instances. Use Postgres and Redis/Upstash, with the same function signatures.
- **Approvals are per call, not per intent.** The user approves `deleteTask {id: "t3"}`, so the UI has to show *what* t3 is. Here it shows the raw input, which is fine for a demo but not for a real product.
- **No conversation persistence.** History lives in the browser; reload and it's gone.
- **The model can still be wrong about reads.** A read tool runs without asking, so prompt injection stored in a task title could steer the model. The approval gate is what keeps a steered model from writing.
- **Cost log is an estimate.** It's tokens × configured price; the provider invoice is the source of truth (off-peak DeepSeek is half price).

## Project structure

```
├── app/
│   ├── api/chat/route.ts   # rate limit + handleChat
│   ├── api/tasks/route.ts  # GET tasks of the current user
│   ├── layout.tsx · page.tsx · globals.css
├── components/App.tsx      # task list + copilot chat with Approve/Deny
├── lib/                    # chat, tools, tasks, rate-limit, llm, user
├── scripts/
│   ├── chat-client.ts      # in-process client (tests + smoke)
│   └── smoke.ts            # real end-to-end run with latency/cost table
├── test/                   # offline tests with MockLanguageModelV4
└── results/                # smoke run log
```

## 🇧🇷 Resumo em português

**O que é:** um mini SaaS de tarefas em Next.js (App Router) com um copiloto de IA no chat (`useChat` + tool calling do AI SDK 7). As ferramentas de leitura rodam sozinhas. As de escrita (criar, concluir, apagar) só executam depois que o usuário clica em *Approve*, e essa aprovação é assinada com HMAC no servidor, então um cliente adulterado não consegue forjá-la. Tem rate limit por usuário e log de custo por requisição.

**Como rodar:** `pnpm install`, coloque a `DEEPSEEK_API_KEY` no `.env` e rode `pnpm dev`. `pnpm test` roda offline com modelo mockado. `pnpm smoke 5` faz conversas reais contra a API e imprime latência e custo.

**O que demonstra:** human-in-the-loop de verdade em agentes, segurança na fronteira de confiança (validação do histórico, aprovação assinada, escopo por usuário), controle de custo e testes de fluxos de IA sem gastar tokens. Medido: cerca de US$ 0,45 por 1.000 conversas de 3 turnos com `deepseek-flash`.

## License

MIT © 2026 Victor Calazans
