import type {
  InzoneClient,
  SettingEvent,
  SettingKey,
  SettingValue,
  SettingValues,
  WritableKey,
} from 'inzone-sdk';
import { createStore, type Store } from './store.ts';

export type Write<K extends WritableKey> =
  | { status: 'writing'; seq: number; requested: SettingValue<K> }
  | { status: 'failed'; seq: number; message: string };

export type Load = { status: 'reading' } | { status: 'done' } | { status: 'failed'; message: string };

export interface DeviceState {
  load: Load;
  values: SettingValues;
  writes: { [K in WritableKey]?: Write<K> };
}

type WriteRequest = { [K in WritableKey]: { key: K; value: SettingValue<K> } }[WritableKey];

export type DeviceEvent =
  | { type: 'loaded'; values: SettingValues }
  | { type: 'load-failed'; message: string }
  | { type: 'changed'; change: SettingEvent }
  | { type: 'write-started'; seq: number; request: WriteRequest }
  | { type: 'write-confirmed'; seq: number; change: SettingEvent }
  | { type: 'write-failed'; seq: number; key: WritableKey; message: string };

export const initialDevice: DeviceState = { load: { status: 'reading' }, values: {}, writes: {} };

export const NOT_APPLIED = 'The headset kept a different value.';

function withValue(state: DeviceState, { key, value }: SettingEvent): DeviceState {
  return { ...state, values: { ...state.values, [key]: value } };
}

function withWrite<K extends WritableKey>(state: DeviceState, key: K, write: Write<K> | undefined): DeviceState {
  return { ...state, writes: { ...state.writes, [key]: write } };
}

export function deviceReducer(state: DeviceState, event: DeviceEvent): DeviceState {
  switch (event.type) {
    case 'loaded':
      return { ...state, load: { status: 'done' }, values: { ...state.values, ...event.values } };
    case 'load-failed':
      return { ...state, load: { status: 'failed', message: event.message } };
    case 'changed':
      return withValue(state, event.change);
    case 'write-started': {
      const { key, value } = event.request;
      return withWrite(state, key, { status: 'writing', seq: event.seq, requested: value } as Write<typeof key>);
    }
    case 'write-confirmed': {
      const next = withValue(state, event.change);
      const key = event.change.key as WritableKey;
      const write = state.writes[key];
      if (write?.seq !== event.seq) return next;
      const kept = write.status === 'writing' && JSON.stringify(write.requested) !== JSON.stringify(event.change.value);
      return withWrite(next, key, kept ? { status: 'failed', seq: event.seq, message: NOT_APPLIED } : undefined);
    }
    case 'write-failed':
      if (state.writes[event.key]?.seq !== event.seq) return state;
      return withWrite(state, event.key, { status: 'failed', seq: event.seq, message: event.message });
  }
}

export function shown<K extends SettingKey>(state: DeviceState, key: K): SettingValue<K> | undefined {
  const write = (state.writes as { [P in SettingKey]?: Write<WritableKey> })[key];
  if (write?.status === 'writing') return write.requested as SettingValue<K>;
  return state.values[key] as SettingValue<K> | undefined;
}

export interface DeviceSession extends Store<DeviceState> {
  write<K extends WritableKey>(key: K, value: SettingValue<K>): Promise<void>;
  refresh(): Promise<void>;
  dispose(): void;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function startDeviceSession(client: InzoneClient): DeviceSession {
  const store = createStore(deviceReducer, initialDevice);
  const unsubscribe = client.subscribe((change) => store.dispatch({ type: 'changed', change }));
  let seq = 0;

  const refresh = async () => {
    try {
      store.dispatch({ type: 'loaded', values: await client.readAll() });
    } catch (error) {
      store.dispatch({ type: 'load-failed', message: messageOf(error) });
    }
  };
  void refresh();

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    refresh,
    async write(key, value) {
      const id = ++seq;
      store.dispatch({ type: 'write-started', seq: id, request: { key, value } as WriteRequest });
      try {
        const confirmed = await client.set(key, value);
        store.dispatch({ type: 'write-confirmed', seq: id, change: { key, value: confirmed } as SettingEvent });
      } catch (error) {
        store.dispatch({ type: 'write-failed', seq: id, key, message: messageOf(error) });
        const current = await client.get(key).catch(() => undefined);
        if (current !== undefined) store.dispatch({ type: 'changed', change: { key, value: current } as SettingEvent });
      }
    },
    dispose() {
      unsubscribe();
      client.close().catch(() => undefined);
    },
  };
}
