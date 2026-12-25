import { handleSimulationRequest, type SimulationRequest, type SimulationResponse } from './simulation.ts';

interface WorkerScope {
  addEventListener(type: 'message', listener: (event: MessageEvent<SimulationRequest>) => void): void;
  postMessage(message: SimulationResponse): void;
}

const workerScope = globalThis as unknown as WorkerScope;
workerScope.addEventListener('message', (event) => {
  workerScope.postMessage(handleSimulationRequest(event.data));
});
