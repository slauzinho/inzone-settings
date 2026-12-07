import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  InzoneClient,
  PacketType,
  TimeoutError,
  UnsupportedError,
  type SettingEvent,
  type Transport,
} from '../src/index.ts';
import { SimulatedReceiver } from '../src/testing.ts';
import { bytes } from './bytes.ts';

let receiver: SimulatedReceiver;
let client: InzoneClient;

beforeEach(() => {
  receiver = new SimulatedReceiver();
  client = new InzoneClient(receiver);
});

test('get decodes the RET for its own transaction and ignores others', async () => {
  receiver.emit({ id: 0x22, type: PacketType.ret, txn: 0x7777, param: bytes('63') });
  expect(await client.get('balance')).toBe(20);
});

test('set resolves with the value the device stored, not the echo of the request', async () => {
  receiver.accept = (_id, param) => Uint8Array.of(Math.min(param[0]!, 50));
  expect(await client.set('balance', 70)).toBe(50);
  expect(await client.get('balance')).toBe(50);
});

test('a write that the headset applies late resolves with the applied value', async () => {
  expect(await client.set('noiseControl', { mode: 'nc', ambientLevel: 20, voiceFocus: false })).toEqual({
    mode: 'nc',
    ambientLevel: 20,
    voiceFocus: false,
  });
});

test('setting the current value sends no write', async () => {
  expect(await client.set('sidetone', 4)).toBe(4);
  expect(receiver.writes).toEqual([]);
});

test('changing headphone mute is refused before anything is written', async () => {
  await expect(client.set('volume', { muted: true, level: 20 })).rejects.toThrow(UnsupportedError);
  expect(receiver.writes).toEqual([]);
});

test('set writes from the current bytes and keeps the bytes it does not own', async () => {
  await client.set('volume', { muted: false, level: 10 });
  expect(receiver.writes).toEqual(['00 0a ff']);
});

test('concurrent calls are serialized and each gets its own reply', async () => {
  const results = await Promise.all([
    client.get('volume'),
    client.set('sidetone', 7),
    client.get('sidetone'),
    client.get('balance'),
  ]);
  expect(results).toEqual([{ muted: false, level: 20 }, 7, 7, 20]);
});

test('subscribers get headset events, not the echo of a SET', async () => {
  const events: SettingEvent[] = [];
  client.subscribe((e) => events.push(e));
  await client.set('balance', 30);
  await client.set('noiseControl', { mode: 'off', ambientLevel: 20, voiceFocus: false });
  expect(events).toEqual([{ key: 'noiseControl', value: { mode: 'off', ambientLevel: 20, voiceFocus: false } }]);
});

test('an unsolicited NTFY reaches subscribers until they unsubscribe', async () => {
  const events: SettingEvent[] = [];
  const unsubscribe = client.subscribe((e) => events.push(e));
  receiver.emit({ id: 0x21, type: PacketType.ntfyActive, txn: 0, param: bytes('00 0c ff') });
  receiver.emit({ id: 0x41, type: PacketType.ntfyActive, txn: 0, param: bytes('01 14 ff 00') });
  await vi.waitFor(() => expect(events).toHaveLength(2));
  expect(events).toEqual([
    { key: 'volume', value: { muted: false, level: 12 } },
    { key: 'noiseControl', value: { mode: 'nc', ambientLevel: 20, voiceFocus: false } },
  ]);
  unsubscribe();
  receiver.emit({ id: 0x22, type: PacketType.ntfyActive, txn: 0, param: bytes('1e') });
  await client.get('balance');
  expect(events).toHaveLength(2);
});

test('a change made on the headset reaches subscribers and later reads', async () => {
  const events: SettingEvent[] = [];
  client.subscribe((e) => events.push(e));
  receiver.notify('noiseControl', { mode: 'nc', ambientLevel: 20, voiceFocus: false });
  await vi.waitFor(() => expect(events).toHaveLength(1));
  expect(events[0]).toEqual({ key: 'noiseControl', value: { mode: 'nc', ambientLevel: 20, voiceFocus: false } });
  expect(await client.get('noiseControl')).toEqual({ mode: 'nc', ambientLevel: 20, voiceFocus: false });
});

test('a headset button press while a write is applying does not end the wait for the requested value', async () => {
  const applying = new SimulatedReceiver({ applyDelayMs: 100 });
  const writer = new InzoneClient(applying);
  const ambient = { mode: 'ambient', ambientLevel: 20, voiceFocus: false } as const;
  const nc = { ...ambient, mode: 'nc' } as const;
  const setting = writer.set('noiseControl', nc);
  setTimeout(() => applying.notify('noiseControl', ambient), 20);
  expect(await setting).toEqual(nc);
});

test('set on a read-only setting rejects with UnsupportedError', async () => {
  await expect(client.set('micMuted' as never, true as never)).rejects.toThrow(UnsupportedError);
});

describe('silence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('a missing reply rejects with TimeoutError after 1.5 s, and the next request still works', async () => {
    receiver.state.delete(0x04);
    const pending = client.get('battery');
    const assertion = expect(pending).rejects.toThrow(TimeoutError);
    await vi.advanceTimersByTimeAsync(1499);
    let settled = false;
    pending.catch(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(await client.get('sidetone')).toBe(4);
  });

  test('a send that fails after its request timed out does not fail the next request', async () => {
    const slow = new SimulatedReceiver({ replyDelayMs: 1000 });
    let stalled = false;
    const transport: Transport = {
      send(body) {
        if (stalled) return slow.send(body);
        stalled = true;
        return new Promise((_, reject) => setTimeout(() => reject(new Error('stalled')), 2000));
      },
      onReport: (cb) => slow.onReport(cb),
      close: () => slow.close(),
    };
    const stalling = new InzoneClient(transport);
    const first = stalling.get('battery');
    const firstFails = expect(first).rejects.toThrow(TimeoutError);
    const second = stalling.get('sidetone');
    await vi.advanceTimersByTimeAsync(3000);
    await firstFails;
    expect(await second).toBe(4);
  });

  test('readAll returns the settings that answered and omits the silent ones', async () => {
    for (const id of receiver.state.keys()) if (![0x21, 0x22, 0x23, 0x41].includes(id)) receiver.state.delete(id);
    const all = client.readAll();
    await vi.runAllTimersAsync();
    expect(await all).toEqual({
      volume: { muted: false, level: 20 },
      balance: 20,
      sidetone: 4,
      noiseControl: { mode: 'ambient', ambientLevel: 20, voiceFocus: false },
    });
  });
});
