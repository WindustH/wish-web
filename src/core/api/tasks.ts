import { get, post } from './client.ts';

export interface TaskProcess {
  status: 'running' | 'exited' | 'killed' | 'interrupted' | 'unknown';
  exit_code: number | null;
  term_signal: number | null;
  error: string | null;
}
export interface BackgroundTask {
  task_id: string;
  command: string;
  started_at: number;
  background: boolean;
  process: TaskProcess;
}
export interface TaskOutput {
  process: TaskProcess;
  text: string;
  output_bytes: number;
  next_offset: number;
}
const path = (session: string) => `/sessions/${encodeURIComponent(session)}/tasks`;
export const sessionTasks = (session: string, signal: AbortSignal): Promise<{ tasks: BackgroundTask[] }> =>
  get(path(session), { signal });
export const taskOutput = (
  session: string,
  taskId: string,
  offset: number,
  maxBytes: number,
  signal: AbortSignal,
): Promise<TaskOutput> =>
  post(
    path(session),
    {
      action: 'execute',
      operation: { operation: 'poll', execution_id: taskId, offset, max_bytes: maxBytes, wait_ms: 0, encoding: 'utf8' },
    },
    { signal },
  );

export const terminateTask = (
  session: string,
  taskId: string,
  mode: 'graceful' | 'force',
): Promise<{ execution_id: string; process: TaskProcess }> =>
  post(path(session), {
    action: 'execute',
    operation: { operation: 'kill', execution_id: taskId, mode },
  });

export const startBackgroundTask = (
  session: string,
  command: string,
): Promise<{ execution_id?: string; task_id?: string; process?: TaskProcess }> =>
  post(path(session), {
    action: 'execute',
    operation: { operation: 'start', command, timeout: 0 },
  });

export const writeTaskInput = (
  session: string,
  taskId: string,
  data: string,
  close = false,
): Promise<{ execution_id?: string; process?: TaskProcess }> =>
  post(path(session), {
    action: 'execute',
    operation: { operation: 'write', execution_id: taskId, data, encoding: 'utf8', close },
  });

export const removeTask = (session: string, taskId: string): Promise<{ removed: string }> =>
  post(path(session), { action: 'remove', task_id: taskId });

export interface TaskSummary {
  running: number;
  total: number;
  revision: string;
}
export interface TaskPage extends TaskSummary {
  tasks: BackgroundTask[];
  matched: number;
  matched_running: number;
}
export const backgroundCount = (session: string, signal: AbortSignal): Promise<{ running: number }> =>
  get(path(session), { signal, query: { view: 'running_count' } });
export const backgroundSummary = (session: string, signal: AbortSignal): Promise<TaskSummary> =>
  get(path(session), { signal, query: { view: 'background', limit: 0 } });
export const backgroundPage = (
  session: string,
  signal: AbortSignal,
  options: { start?: number; limit: number; filter?: string; query?: string },
): Promise<TaskPage> => get(path(session), { signal, query: { view: 'background', ...options } });
export const finishedTaskIds = (session: string): Promise<{ ids: string[] }> =>
  get(path(session), { query: { view: 'finished_ids' } });
export const showTask = (session: string, id: string, signal: AbortSignal): Promise<BackgroundTask> =>
  post(path(session), { action: 'show', task_id: id }, { signal });
