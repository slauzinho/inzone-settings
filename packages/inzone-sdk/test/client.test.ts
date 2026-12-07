import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  InzoneClient,
  PacketType,
  TimeoutError,
  UnsupportedError,
  createReassembler,
  decodePacket,
  encodePacket,
  toReportBodies,
  type Packet,
  type SettingEvent,
  type Transport,
} from '../src/index.ts';
import { bytes, hex } from './bytes.ts';

class FakeReceiver implements Transport {
  readonly state = new Map<number, Uint8Array>([
    [0x21, bytes('00 14 ff')],
    [0x22, bytes('14')],
    [0x23, bytes('04 ff')],
    [0x41, bytes('02 14 ff 00')],
  ]);
  readonly appliesLate = new Set([0x41]);
  readonly writes: string[] = [];
  accept: (id: number, param: Uint8Array) => Uint8Array = (_id, param) => param;
  #listeners = new Set<(reportId: number, body: Uint8Array) => void>();
  #feed = createReassembler((raw) => this.#handle(decodePacket(raw)!));

  async send(body: Uint8Array) {
    this.#feed(body);
  }

  onReport(cb: (reportId: number, body: Uint8Array) => void) {
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  async close() {}

  emit(packet: Omit<Packet, 'kind' | 'dst' | 'src'>) {
    const raw = encodePacket({ kind: 'event', dst: 1, src: 4, ...packet });
    queueMicrotask(() => {
      for (const body of toReportBodies(raw)) for (const cb of this.#listeners) cb(0x02, body);
    });
  }

  #handle({ id, type, txn, param }: Packet) {
    const current = this.state.get(id);
    if (!current) return;
    if (type === PacketType.get) return this.emit({ id, type: PacketType.ret, txn, param: current });
    this.writes.push(hex(param));
    this.emit({ id, type: PacketType.ntfy, txn, param });
    const stored = this.accept(id, param);
    if (!this.appliesLate.has(id)) return void this.state.set(id, stored);
    setTimeout(() => {
      this.state.set(id, stored);
      this.emit({ id, type: PacketType.ntfyActive, txn: 1, param: stored });
    }, 50);
  }
}

let receiver: FakeReceiver;
let client: InzoneClient;

beforeEach(() => {
  receiver = new FakeReceiver();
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

test('set on a read-only setting rejects with UnsupportedError', async () => {
  await expect(client.set('micMuted' as never, true as never)).rejects.toThrow(UnsupportedError);
});

describe('silence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('a missing reply rejects with TimeoutError after 1.5 s, and the next request still works', async () => {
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

  test('readAll returns the settings that answered and omits the silent ones', async () => {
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
