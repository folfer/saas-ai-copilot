export type Task = { id: string; title: string; done: boolean; createdAt: string };

// ponytail: in-memory per process. Swap for a DB table when tasks must survive restarts or multiple instances.
const store = new Map<string, Task[]>();

const seed = (): Task[] =>
  [
    'Revisar PR do checkout',
    'Atualizar dependências do backend',
    'Escrever testes do webhook de pagamento',
  ].map((title, i) => ({ id: `t${i + 1}`, title, done: i === 1, createdAt: new Date().toISOString() }));

function tasksOf(userId: string): Task[] {
  if (!store.has(userId)) store.set(userId, seed());
  return store.get(userId)!;
}

export function listTasks(userId: string, status: 'all' | 'open' | 'done' = 'all'): Task[] {
  return tasksOf(userId).filter((t) => status === 'all' || t.done === (status === 'done'));
}

export function searchTasks(userId: string, query: string): Task[] {
  const q = query.toLowerCase();
  return tasksOf(userId).filter((t) => t.title.toLowerCase().includes(q));
}

export function createTask(userId: string, title: string): Task {
  const task = { id: crypto.randomUUID().slice(0, 8), title, done: false, createdAt: new Date().toISOString() };
  tasksOf(userId).push(task);
  return task;
}

export function completeTask(userId: string, id: string): Task | null {
  const task = tasksOf(userId).find((t) => t.id === id);
  if (task) task.done = true;
  return task ?? null;
}

export function deleteTask(userId: string, id: string): boolean {
  const list = tasksOf(userId);
  const i = list.findIndex((t) => t.id === id);
  if (i >= 0) list.splice(i, 1);
  return i >= 0;
}

/** Test helper. */
export const resetTasks = () => store.clear();
