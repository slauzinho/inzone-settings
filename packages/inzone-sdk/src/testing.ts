import type { Transport } from './client.ts';
import {
  Address,
  CONTROL_REPORT_ID,
  PacketType,
  createReassembler,
  decodePacket,
  encodePacket,
  toReportBodies,
  type Packet,
} from './packet.ts';
import {
  decodeSetting,
  encodeSetting,
  isWritable,
  keyForId,
  settings,
  type SettingKey,
  type SettingValue,
  type WritableKey,
  type WritableSetting,
} from './settings.ts';

export const H9_II_REPLIES: Record<SettingKey, string> = {
  link: '04 ff 0a 00 96 c3 12 01 10 10 00 01 8d',
  model:
    '04 ff 29 00 96 c3 14 02 10 11 00 05 01 ff ff ff 00 33 33 33 33 33 33 33 00 33 33 33 33 33 33 33 00 00 00 00 00 00 00 00 00 01 ff 5d',
  firmware: '04 ff 11 00 96 c3 14 03 10 12 00 01 01 00 00 01 01 00 00 96',
  battery: '04 ff 0b 00 96 c3 14 04 10 13 00 00 24 b8',
  volume: '04 ff 0c 00 96 c3 14 21 10 19 00 00 14 ff ca',
  balance: '04 ff 0a 00 96 c3 14 22 10 1a 00 14 cd',
  sidetone: '04 ff 0b 00 96 c3 14 23 10 1b 00 04 ff be',
  micMuted: '04 ff 0c 00 96 c3 14 24 10 1c 00 00 ff ff bb',
  noiseControl: '04 ff 0d 00 96 c3 14 41 10 1e 00 02 14 ff 00 f1',
  ncAtPowerOn: '04 ff 0a 00 96 c3 14 43 10 20 00 00 e0',
  bluetooth: '04 ff 0b 00 96 c3 14 61 10 21 00 00 03 02',
  bluetoothAtPowerOn: '04 ff 0a 00 96 c3 14 63 10 23 00 02 05',
  autoPowerOffMinutes: '04 ff 0b 00 96 c3 14 81 10 24 00 05 05 2c',
  voiceLanguage: '04 ff 0a 00 96 c3 14 83 10 26 00 00 26',
  voiceGuidance: '04 ff 0a 00 96 c3 14 84 10 27 00 01 29',
  micAttached: '04 ff 0a 00 96 c3 14 8f 10 2a 00 00 36',
};

const parseHex = (s: string) => Uint8Array.from(s.trim().split(/\s+/), (h) => parseInt(h, 16));
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

export interface SimulatedReceiverOptions {
  replyDelayMs?: number;
  applyDelayMs?: number;
}

export class SimulatedReceiver implements Transport {
  readonly state = new Map<number, Uint8Array>(
    Object.values(H9_II_REPLIES).map((raw) => {
      const { id, param } = decodePacket(parseHex(raw))!;
      return [id, param];
    }),
  );
  readonly writes: string[] = [];
  accept: (id: number, param: Uint8Array, current: Uint8Array) => Uint8Array = (id, param, current) => {
    const key = keyForId(id);
    if (key === undefined || !isWritable(key)) return current;
    if (key === 'volume') return Uint8Array.of(current[0]!, ...param.subarray(1));
    if (key === 'autoPowerOffMinutes') return Uint8Array.of(param[0]!, param[0] === 0 ? current[1]! : param[0]!);
    return param;
  };
  readonly #replyDelayMs: number;
  readonly #applyDelayMs: number;
  readonly #listeners = new Set<(reportId: number, body: Uint8Array) => void>();
  readonly #feed = createReassembler((raw) => {
    const packet = decodePacket(raw);
    if (packet) this.#handle(packet);
  });

  constructor(options: SimulatedReceiverOptions = {}) {
    this.#replyDelayMs = options.replyDelayMs ?? 0;
    this.#applyDelayMs = options.applyDelayMs ?? 50;
  }

  async send(body: Uint8Array): Promise<void> {
    this.#feed(body);
  }

  onReport(cb: (reportId: number, body: Uint8Array) => void): () => void {
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  async close(): Promise<void> {}

  current<K extends SettingKey>(key: K): SettingValue<K> {
    return decodeSetting(key, this.state.get(settings[key].id)!);
  }

  notify<K extends WritableKey>(key: K, value: SettingValue<K>): void {
    const { id } = settings[key];
    const param = encodeSetting(key, value, this.state.get(id)!);
    this.state.set(id, param);
    this.emit({ id, type: PacketType.ntfyActive, txn: 1, param });
  }

  emit(packet: Omit<Packet, 'kind' | 'dst' | 'src'>): void {
    const key = keyForId(packet.id);
    const src = key === undefined ? Address.headset : settings[key].dst;
    const raw = encodePacket({ kind: 'event', dst: Address.pc, src, ...packet });
    this.#later(this.#replyDelayMs, () => {
      for (const body of toReportBodies(raw)) for (const cb of this.#listeners) cb(CONTROL_REPORT_ID, body);
    });
  }

  #handle({ id, type, txn, param }: Packet): void {
    const current = this.state.get(id);
    if (!current) return;
    if (type === PacketType.get) return this.emit({ id, type: PacketType.ret, txn, param: current });
    if (type !== PacketType.set) return;
    this.writes.push(toHex(param));
    this.emit({ id, type: PacketType.ntfy, txn, param });
    const stored = this.accept(id, param, current);
    const key = keyForId(id);
    const appliesAsync = key !== undefined && isWritable(key) && (settings[key] as WritableSetting<unknown>).appliesAsync;
    if (!appliesAsync) return void this.state.set(id, stored);
    this.#later(this.#applyDelayMs, () => {
      this.state.set(id, stored);
      this.emit({ id, type: PacketType.ntfyActive, txn: 1, param: stored });
    });
  }

  #later(ms: number, run: () => void): void {
    if (ms === 0) queueMicrotask(run);
    else setTimeout(run, ms);
  }
}
