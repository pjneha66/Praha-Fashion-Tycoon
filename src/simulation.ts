import { apply, type ActionResult, type GameAction, type GameState } from './sim.ts';

export interface SimulationRequest {
  id: number;
  state: GameState;
  action: GameAction;
}

export interface SimulationResponse {
  id: number;
  result: ActionResult;
}

interface SimulationWorkerPort {
  onmessage: ((event: MessageEvent<SimulationResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: SimulationRequest): void;
  terminate(): void;
}

export type SimulationWorkerFactory = () => SimulationWorkerPort;

export interface SimulationRunner {
  run(state: GameState, action: GameAction): Promise<ActionResult>;
  dispose(): void;
}

export function handleSimulationRequest(request: SimulationRequest): SimulationResponse {
  return { id: request.id, result: apply(request.state, request.action) };
}

function createBrowserWorker(): SimulationWorkerPort {
  return new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' }) as unknown as SimulationWorkerPort;
}

export function createSimulationRunner(
  workerFactory: SimulationWorkerFactory | undefined =
    typeof Worker === 'undefined' ? undefined : createBrowserWorker,
): SimulationRunner {
  let worker: SimulationWorkerPort | undefined;
  let unavailable = workerFactory === undefined;
  let disposed = false;
  let nextId = 0;
  const pending = new Map<number, { request: SimulationRequest; resolve: (result: ActionResult) => void }>();

  const runLocally = (request: SimulationRequest): ActionResult => apply(request.state, request.action);

  function failWorker(): void {
    worker?.terminate();
    worker = undefined;
    unavailable = true;
    for (const { request, resolve } of pending.values()) resolve(runLocally(request));
    pending.clear();
  }

  function getWorker(): SimulationWorkerPort | undefined {
    if (worker || unavailable || disposed || !workerFactory) return worker;
    try {
      worker = workerFactory();
      worker.onmessage = ({ data }) => {
        const queued = pending.get(data.id);
        if (!queued) return;
        pending.delete(data.id);
        queued.resolve(data.result);
      };
      worker.onerror = failWorker;
      worker.onmessageerror = failWorker;
    } catch {
      unavailable = true;
    }
    return worker;
  }

  return {
    run(state, action) {
      const request: SimulationRequest = { id: nextId++, state: structuredClone(state), action };
      const activeWorker = getWorker();
      if (!activeWorker) return Promise.resolve(runLocally(request));

      return new Promise((resolve) => {
        pending.set(request.id, { request, resolve });
        try {
          activeWorker.postMessage(request);
        } catch {
          pending.delete(request.id);
          resolve(runLocally(request));
        }
      });
    },
    dispose() {
      disposed = true;
      failWorker();
    },
  };
}
