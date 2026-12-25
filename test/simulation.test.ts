import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSimulationRunner,
  handleSimulationRequest,
  type SimulationRequest,
  type SimulationResponse,
} from '../src/simulation.ts';
import { newGame, type GameAction } from '../src/sim.ts';

class FakeWorker {
  onmessage: ((event: MessageEvent<SimulationResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminated = false;

  postMessage(request: SimulationRequest): void {
    queueMicrotask(() => {
      if (!this.terminated) this.onmessage?.({ data: handleSimulationRequest(request) } as MessageEvent<SimulationResponse>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

test('worker request handler returns deterministic simulation results', () => {
  const request: SimulationRequest = { id: 7, state: newGame(), action: { type: 'day' } };
  const response = handleSimulationRequest(request);

  assert.equal(response.id, request.id);
  assert.equal(response.result.ok, true);
  if (response.result.ok) assert.equal(response.result.state.day, 2);
  assert.equal(request.state.day, 1);
});

test('simulation runner uses a worker and falls back to local simulation after disposal', async () => {
  const worker = new FakeWorker();
  const runner = createSimulationRunner(() => worker);
  const action: GameAction = { type: 'hire' };

  const result = await runner.run(newGame(), action);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.state.staff, 3);

  runner.dispose();
  assert.equal(worker.terminated, true);
  const fallback = await runner.run(newGame(), { type: 'day' });
  assert.equal(fallback.ok, true);
  if (fallback.ok) assert.equal(fallback.state.day, 2);
});

test('runner falls back locally when a worker cannot be created', async () => {
  const runner = createSimulationRunner(() => {
    throw new Error('Worker unavailable');
  });
  const result = await runner.run(newGame(), { type: 'day' });

  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.state.day, 2);
});
