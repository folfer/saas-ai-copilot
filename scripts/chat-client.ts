import { DefaultChatTransport, isToolUIPart, readUIMessageStream, type UIMessage } from 'ai';

type Handler = (req: Request) => Promise<Response>;

/**
 * Talks to the chat route exactly like the browser does (DefaultChatTransport + UI message stream),
 * but calls the handler in-process. Used by the tests and by scripts/smoke.ts.
 */
export async function send(handler: Handler, messages: UIMessage[], headers: Record<string, string> = {}): Promise<UIMessage> {
  const transport = new DefaultChatTransport({
    api: 'http://localhost/api/chat',
    headers,
    fetch: (url, init) => handler(new Request(url, init)),
  });
  const stream = await transport.sendMessages({
    trigger: 'submit-message',
    chatId: 'local',
    messageId: undefined,
    messages,
    abortSignal: undefined,
  });
  const last = messages.at(-1);
  let message: UIMessage | undefined;
  for await (const m of readUIMessageStream({ stream, message: last?.role === 'assistant' ? last : undefined, terminateOnError: true }))
    message = m;
  if (!message) throw new Error('empty response');
  return message;
}

/** Same change useChat's addToolApprovalResponse makes to pending approval parts. */
export function answerApprovals(message: UIMessage, approved: boolean): UIMessage {
  return {
    ...message,
    parts: message.parts.map((p) =>
      isToolUIPart(p) && p.state === 'approval-requested'
        ? { ...p, state: 'approval-responded' as const, approval: { ...p.approval, approved } }
        : p,
    ),
  };
}

export const userMessage = (text: string): UIMessage => ({
  id: crypto.randomUUID(),
  role: 'user',
  parts: [{ type: 'text', text }],
});

export const toolParts = (m: UIMessage) => m.parts.filter(isToolUIPart);
