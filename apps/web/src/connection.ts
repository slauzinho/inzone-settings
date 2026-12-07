import { InzoneClient, classifyReceiver } from 'inzone-sdk';
import { startDeviceSession, type DeviceSession } from './device.ts';
import type { HidPort, Receiver } from './hid.ts';
import { createStore, type Store } from './store.ts';

export type Connection<D extends Receiver = Receiver> =
  | { status: 'unsupported' }
  | { status: 'idle' }
  | { status: 'requesting' }
  | { status: 'wrong-mode'; device: D }
  | { status: 'connecting'; device: D }
  | { status: 'connected'; device: D; session: DeviceSession }
  | { status: 'error'; message: string };

export type ConnectionEvent<D extends Receiver = Receiver> =
  | { type: 'request' }
  | { type: 'request-cancelled' }
  | { type: 'request-failed'; message: string }
  | { type: 'found'; device: D }
  | { type: 'opened'; device: D; session: DeviceSession }
  | { type: 'open-failed'; device: D; message: string }
  | { type: 'disconnected'; device: D };

export function connectionReducer<D extends Receiver>(state: Connection<D>, event: ConnectionEvent<D>): Connection<D> {
  if (state.status === 'unsupported') return state;
  const busy = state.status === 'connecting' || state.status === 'connected';
  switch (event.type) {
    case 'request':
      return busy ? state : { status: 'requesting' };
    case 'request-cancelled':
      return state.status === 'requesting' ? { status: 'idle' } : state;
    case 'request-failed':
      return state.status === 'requesting' ? { status: 'error', message: event.message } : state;
    case 'found': {
      const mode = classifyReceiver(event.device);
      if (busy || mode === undefined) return state;
      return { status: mode === 'pc' ? 'connecting' : 'wrong-mode', device: event.device };
    }
    case 'opened':
      return state.status === 'connecting' && state.device === event.device
        ? { status: 'connected', device: event.device, session: event.session }
        : state;
    case 'open-failed':
      return state.status === 'connecting' && state.device === event.device
        ? { status: 'error', message: event.message }
        : state;
    case 'disconnected':
      return 'device' in state && state.device === event.device ? { status: 'idle' } : state;
  }
}

export interface ConnectionController<D extends Receiver = Receiver> extends Store<Connection<D>> {
  request(): Promise<void>;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const preferPc = <D extends Receiver>(devices: D[]) =>
  devices.find((d) => classifyReceiver(d) === 'pc') ?? devices.find((d) => classifyReceiver(d) === 'other');

export function startConnection<D extends Receiver>(port: HidPort<D> | undefined): ConnectionController<D> {
  const store = createStore<Connection<D>, ConnectionEvent<D>>(
    connectionReducer,
    port ? { status: 'idle' } : { status: 'unsupported' },
  );
  const controller = { getState: store.getState, subscribe: store.subscribe };
  if (!port) return { ...controller, request: async () => undefined };

  const dispatch = (event: ConnectionEvent<D>) => {
    const prev = store.getState();
    store.dispatch(event);
    const next = store.getState();
    if (next.status === 'connecting' && next !== prev) void open(next.device);
    if (prev.status === 'connected' && next !== prev) prev.session.dispose();
  };

  const open = async (device: D) => {
    try {
      const session = startDeviceSession(new InzoneClient(await port.open(device)));
      dispatch({ type: 'opened', device, session });
      const now = store.getState();
      if (now.status !== 'connected' || now.session !== session) session.dispose();
    } catch (error) {
      dispatch({ type: 'open-failed', device, message: messageOf(error) });
    }
  };

  port.watch(
    (device) => dispatch({ type: 'found', device }),
    (device) => dispatch({ type: 'disconnected', device }),
  );
  void port.getDevices().then((devices) => {
    const device = preferPc(devices);
    if (device) dispatch({ type: 'found', device });
  });

  return {
    ...controller,
    async request() {
      dispatch({ type: 'request' });
      try {
        const device = await port.requestDevice();
        dispatch(device ? { type: 'found', device } : { type: 'request-cancelled' });
      } catch (error) {
        dispatch({ type: 'request-failed', message: messageOf(error) });
      }
    },
  };
}
