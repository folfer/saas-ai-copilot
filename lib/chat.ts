import { randomBytes } from 'node:crypto';
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type LanguageModel,
} from 'ai';
import { costUsd, providerOptions } from './llm';
import { taskTools, toolApproval } from './tools';

const INSTRUCTIONS = `You are the copilot inside a small task manager. Reply in the user's language, briefly.
Read with listTasks/searchTasks whenever you need data; never guess task ids.
Change data only with createTask/completeTask/deleteTask. The user approves each change in the UI.
If a change is denied, acknowledge it and do not try it again.`;

// The client sends the whole history each turn, so a modified client could fake an "approved" part.
// Signing approvals (HMAC) makes the server reject approvals it did not issue.
// ponytail: random per-process secret when unset; set TOOL_APPROVAL_SECRET when running more than one instance.
const approvalSecret = process.env.TOOL_APPROVAL_SECRET || randomBytes(32).toString('base64');

export type CostLog = {
  event: 'chat_cost';
  userId: string;
  model: string;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
};

export type ChatMetadata = { costUsd?: number; inputTokens?: number; outputTokens?: number };

export async function handleChat({
  messages,
  userId,
  model,
  log = (entry: CostLog) => console.log(JSON.stringify(entry)),
}: {
  messages: unknown;
  userId: string;
  model: LanguageModel;
  log?: (entry: CostLog) => void;
}): Promise<Response> {
  const tools = taskTools(userId);
  // Trust boundary: the history comes from the browser. Validate shape and tool inputs before using it.
  const uiMessages = await validateUIMessages({ messages, tools });
  const modelId = typeof model === 'string' ? model : `${model.provider}:${model.modelId}`;
  const started = performance.now();

  const result = streamText({
    model,
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages(uiMessages, { tools }),
    tools,
    toolApproval,
    experimental_toolApprovalSecret: approvalSecret,
    stopWhen: isStepCount(5),
    providerOptions,
    onEnd: ({ totalUsage, steps }) =>
      log({
        event: 'chat_cost',
        userId,
        model: modelId,
        steps: steps.length,
        inputTokens: totalUsage.inputTokens ?? 0,
        outputTokens: totalUsage.outputTokens ?? 0,
        costUsd: costUsd(totalUsage),
        latencyMs: Math.round(performance.now() - started),
      }),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      tools,
      originalMessages: uiMessages,
      messageMetadata: ({ part }): ChatMetadata | undefined =>
        part.type === 'finish'
          ? {
              costUsd: costUsd(part.totalUsage),
              inputTokens: part.totalUsage.inputTokens,
              outputTokens: part.totalUsage.outputTokens,
            }
          : undefined,
    }),
  });
}
