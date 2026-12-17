import { tool } from 'ai';
import { z } from 'zod';
import * as tasks from './tasks';

/** Tools are built per request so every handler is scoped to the caller's user id. */
export function taskTools(userId: string) {
  return {
    listTasks: tool({
      description: "List the user's tasks.",
      inputSchema: z.object({ status: z.enum(['all', 'open', 'done']).default('all') }),
      execute: async ({ status }) => tasks.listTasks(userId, status),
    }),
    searchTasks: tool({
      description: "Search the user's tasks by words in the title.",
      inputSchema: z.object({ query: z.string().min(1) }),
      execute: async ({ query }) => tasks.searchTasks(userId, query),
    }),
    createTask: tool({
      description: 'Create a new task.',
      inputSchema: z.object({ title: z.string().min(1).max(200) }),
      execute: async ({ title }) => tasks.createTask(userId, title),
    }),
    completeTask: tool({
      description: 'Mark a task as done. Needs the task id; look it up with listTasks or searchTasks first.',
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => tasks.completeTask(userId, id) ?? { error: `task ${id} not found` },
    }),
    deleteTask: tool({
      description: 'Delete a task permanently. Needs the task id; look it up first.',
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => (tasks.deleteTask(userId, id) ? { deleted: id } : { error: `task ${id} not found` }),
    }),
  };
}

export type TaskTools = ReturnType<typeof taskTools>;

/** Reads run automatically; every write waits for a human click in the UI. */
export const toolApproval = {
  createTask: 'user-approval',
  completeTask: 'user-approval',
  deleteTask: 'user-approval',
} as const;
