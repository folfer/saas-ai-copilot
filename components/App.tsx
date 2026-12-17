'use client';

import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from 'ai';
import { useEffect, useState } from 'react';
import type { ChatMetadata } from '../lib/chat';
import type { Task } from '../lib/tasks';

type Msg = UIMessage<ChatMetadata>;
const USERS = ['demo', 'alice', 'bob'];

function currentUser() {
  return document.cookie.match(/(?:^|;\s*)uid=([^;]+)/)?.[1] ?? 'demo';
}

export function App() {
  const [user, setUser] = useState('demo');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [input, setInput] = useState('');
  const { messages, sendMessage, status, error, addToolApprovalResponse } = useChat<Msg>({
    transport: new DefaultChatTransport({ api: '/api/chat' }),
    // After the user answers every approval, send the history back so the server runs (or skips) the tool.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  useEffect(() => setUser(currentUser()), []);
  useEffect(() => {
    if (status !== 'ready') return;
    fetch('/api/tasks')
      .then((r) => r.json())
      .then(setTasks);
  }, [status, user]);

  const switchUser = (id: string) => {
    document.cookie = `uid=${id}; path=/; samesite=lax`;
    location.reload();
  };

  return (
    <main>
      <section className="tasks">
        <header>
          <h1>Tasks</h1>
          <label>
            user{' '}
            <select value={user} onChange={(e) => switchUser(e.target.value)}>
              {USERS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
        </header>
        <ul>
          {tasks.map((t) => (
            <li key={t.id} className={t.done ? 'done' : ''}>
              <code>{t.id}</code> {t.title}
            </li>
          ))}
        </ul>
      </section>

      <section className="chat">
        <h2>Copilot</h2>
        <div className="messages">
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.parts.map((part, i) => {
                if (part.type === 'text') return <p key={i}>{part.text}</p>;
                if (!isToolUIPart(part)) return null;
                const name = getToolName(part);
                const pending = part.state === 'approval-requested' && !part.approval.isAutomatic;
                return (
                  <div key={part.toolCallId} className={`tool ${pending ? 'pending' : ''}`}>
                    <div>
                      <strong>{name}</strong> <code>{JSON.stringify(part.input)}</code>{' '}
                      <span className="state">{part.state}</span>
                    </div>
                    {pending && (
                      <div className="actions">
                        <button onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: true })}>
                          Approve
                        </button>
                        <button
                          className="secondary"
                          onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: false })}
                        >
                          Deny
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {m.metadata?.costUsd != null && (
                <small>
                  {m.metadata.inputTokens}+{m.metadata.outputTokens} tokens · ${m.metadata.costUsd.toFixed(6)}
                </small>
              )}
            </div>
          ))}
          {error && <p className="error">{error.message}</p>}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim()) return;
            sendMessage({ text: input });
            setInput('');
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. what is still open? / create a task to call the bank"
            disabled={status !== 'ready'}
          />
          <button disabled={status !== 'ready'}>Send</button>
        </form>
      </section>
    </main>
  );
}
