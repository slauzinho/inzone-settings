import {
  TimeoutError,
  settingKeys,
  type InzoneClient,
  type SettingEvent,
  type SettingKey,
  type SettingValue,
  type SettingValues,
  type WritableKey,
} from 'inzone-sdk';
import { createStore, type Store } from './store.ts';

export type Write<K extends WritableKey> =
  | { status: 'writing'; seq: number; requested: SettingValue<K> }
  | { status: 'failed'; seq: number; requested: SettingValue<K>; message: string };

export type Load =
  | { status: 'reading'; first: boolean; changed: readonly SettingKey[] }
  | { status: 'done' }
  | { status: 'failed'; message: string };

export interface DeviceState {
  load: Load;
  values: SettingValues;
  writes: { [K in WritableKey]?: Write<K> };
}

type WriteRequest = { [K in WritableKey]: { key: K; value: SettingValue<K> } }[WritableKey];

export type DeviceEvent =
  | { type: 'load-started' }
  | { type: 'loaded' }
  | { type: 'load-failed'; message: string }
  | { type: 'changed'; change: SettingEvent }
  | { type: 'write-started'; seq: number; request: WriteRequest }
  | { type: 'write-confirmed'; seq: number; change: SettingEvent }
  | { type: 'write-failed'; seq: number; key: WritableKey; message: string };

export const initialDevice: DeviceState = { load: { status: 'reading', first: true, changed: [] }, values: {}, writes: {} };

export const NOT_APPLIED = 'The headset kept a different value.';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function withoutConfirmedFailures(state: DeviceState): DeviceState {
  const settled = Object.entries(state.writes).filter(
    ([key, write]) => write?.status === 'failed' && same(write.requested, state.values[key as SettingKey]),
  );
  if (settled.length === 0) return state;
  const writes = { ...state.writes };
  for (const [key] of settled) delete writes[key as WritableKey];
  return { ...state, writes };
}

function withValue(state: DeviceState, { key, value }: SettingEvent): DeviceState {
  const { load } = state;
  const changed = load.status === 'reading' && !load.changed.includes(key) ? [...load.changed, key] : undefined;
  return withoutConfirmedFailures({
    ...state,
    load: load.status === 'reading' && changed ? { ...load, changed } : load,
    values: { ...state.values, [key]: value },
  });
}

function withWrite<K extends WritableKey>(state: DeviceState, key: K, write: Write<K> | undefined): DeviceState {
  return { ...state, writes: { ...state.writes, [key]: write } };
}

export function deviceReducer(state: DeviceState, event: DeviceEvent): DeviceState {
  switch (event.type) {
    case 'load-started': {
      const first = state.load.status === 'done' ? false : state.load.status === 'reading' ? state.load.first : Object.keys(state.values).length === 0;
      return { ...state, load: { status: 'reading', first, changed: [] } };
    }
    case 'loaded': {
      const answered = state.load.status === 'reading' ? state.load.changed : [];
      const values = Object.fromEntries(answered.map((key) => [key, state.values[key]])) as SettingValues;
      return withoutConfirmedFailures({ ...state, load: { status: 'done' }, values });
    }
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
      if (write.status !== 'writing' || same(write.requested, event.change.value)) return withWrite(next, key, undefined);
      const failed = { status: 'failed', seq: event.seq, requested: write.requested, message: NOT_APPLIED };
      return withWrite(next, key, failed as Write<typeof key>);
    }
    case 'write-failed': {
      const write = state.writes[event.key];
      if (write?.seq !== event.seq) return state;
      const failed = { status: 'failed', seq: event.seq, requested: write.requested, message: event.message };
      return withoutConfirmedFailures(withWrite(state, event.key, failed as Write<typeof event.key>));
    }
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
    store.dispatch({ type: 'load-started' });
    try {
      for (const key of settingKeys) {
        const value = await client.get(key).catch((error: unknown) => {
          if (error instanceof TimeoutError) return undefined;
          throw error;
        });
        if (value !== undefined) store.dispatch({ type: 'changed', change: { key, value } as SettingEvent });
      }
      store.dispatch({ type: 'loaded' });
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
