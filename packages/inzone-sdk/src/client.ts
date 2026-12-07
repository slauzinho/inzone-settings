import {
  CONTROL_REPORT_ID,
  PacketType,
  createReassembler,
  decodePacket,
  encodeCommand,
  toReportBodies,
  type Packet,
} from './packet.ts';
import {
  decodeSetting,
  encodeSetting,
  isWritable,
  keyForId,
  settingKeys,
  settings,
  type SettingKey,
  type SettingValue,
  type SettingValues,
  type WritableKey,
  type WritableSetting,
} from './settings.ts';
import { ClosedError, InzoneError, TimeoutError, UnsupportedError } from './errors.ts';

export interface Transport {
  send(body: Uint8Array<ArrayBuffer>): Promise<void>;
  onReport(cb: (reportId: number, body: Uint8Array) => void): () => void;
  close(): Promise<void>;
}

export type SettingEvent = { [K in SettingKey]: { key: K; value: SettingValue<K> } }[SettingKey];

export interface ClientOptions {
  timeoutMs?: number;
}

interface Pending {
  id: number;
  txn: number;
  type: number;
  resolve(packet: Packet): void;
  reject(error: InzoneError): void;
}

const NO_PARAM = new Uint8Array(0);

export class InzoneClient {
  readonly #transport: Transport;
  readonly #timeoutMs: number;
  readonly #listeners = new Set<(event: SettingEvent) => void>();
  readonly #stopListening: () => void;
  #queue: Promise<unknown> = Promise.resolve();
  #pending: Pending | undefined;
  #applying: { key: SettingKey; wanted: string; done(): void } | undefined;
  #txn = 0;
  #closed = false;

  constructor(transport: Transport, options: ClientOptions = {}) {
    this.#transport = transport;
    this.#timeoutMs = options.timeoutMs ?? 1500;
    const feed = createReassembler((bytes) => this.#onPacket(bytes));
    this.#stopListening = transport.onReport((reportId, body) => {
      if (reportId === CONTROL_REPORT_ID) feed(body);
    });
  }

  get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    return this.#serialize(async () => decodeSetting(key, await this.#read(key)));
  }

  getRaw(key: SettingKey): Promise<Uint8Array> {
    return this.#serialize(() => this.#read(key));
  }

  set<K extends WritableKey>(key: K, value: SettingValue<K>): Promise<SettingValue<K>> {
    if (!isWritable(key)) {
      const reason = settings[key as SettingKey].readOnlyReason ?? 'it has no documented write';
      return Promise.reject(new UnsupportedError(`${key} is read-only: ${reason}`));
    }
    const { appliesAsync } = settings[key] as WritableSetting<unknown>;
    return this.#serialize(async () => {
      const current = await this.#read(key);
      const before = decodeSetting(key, current);
      const next = encodeSetting(key, value, current);
      if (next.every((b, i) => b === current[i])) return before;
      const applied = appliesAsync ? this.#applied(key, decodeSetting(key, next)) : undefined;
      await this.#request(key, PacketType.set, next);
      await applied;
      return decodeSetting(key, await this.#read(key));
    });
  }

  async readAll(): Promise<SettingValues> {
    const values: SettingValues = {};
    const read = async <K extends SettingKey>(key: K) => {
      try {
        (values as { [P in K]?: SettingValue<P> })[key] = await this.get(key);
      } catch (error) {
        if (!(error instanceof TimeoutError)) throw error;
      }
    };
    for (const key of settingKeys) await read(key);
    return values;
  }

  subscribe(listener: (event: SettingEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#pending?.reject(new ClosedError());
    this.#stopListening();
    await this.#transport.close();
  }

  #serialize<T>(run: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(() => {
      if (this.#closed) throw new ClosedError();
      return run();
    });
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async #read(key: SettingKey): Promise<Uint8Array> {
    return (await this.#request(key, PacketType.get, NO_PARAM)).param;
  }

  #applied(key: SettingKey, wanted: unknown): Promise<void> {
    return new Promise((resolve) => {
      const waiter = {
        key,
        wanted: JSON.stringify(wanted),
        done: () => {
          clearTimeout(timer);
          if (this.#applying === waiter) this.#applying = undefined;
          resolve();
        },
      };
      const timer = setTimeout(waiter.done, this.#timeoutMs);
      this.#applying = waiter;
    });
  }

  #request(key: SettingKey, type: number, param: Uint8Array): Promise<Packet> {
    const { id, dst } = settings[key];
    this.#txn = (this.#txn % 0xffff) + 1;
    const txn = this.#txn;
    return new Promise<Packet>((resolve, reject) => {
      const settle = (finish: () => void) => {
        clearTimeout(timer);
        if (this.#pending === pending) this.#pending = undefined;
        finish();
      };
      const pending: Pending = {
        id,
        txn,
        type: type === PacketType.get ? PacketType.ret : PacketType.ntfy,
        resolve: (packet) => settle(() => resolve(packet)),
        reject: (error) => settle(() => reject(error)),
      };
      const timer = setTimeout(() => pending.reject(new TimeoutError(key, this.#timeoutMs)), this.#timeoutMs);
      this.#pending = pending;
      (async () => {
        for (const body of toReportBodies(encodeCommand({ dst, id, type, txn, param }))) {
          await this.#transport.send(body);
        }
      })().catch((error: unknown) =>
        pending.reject(new InzoneError('Sending to the receiver failed.', { cause: error })),
      );
    });
  }

  #onPacket(bytes: Uint8Array): void {
    const packet = decodePacket(bytes);
    if (packet?.kind !== 'event') return;
    const pending = this.#pending;
    if (pending && packet.id === pending.id && packet.txn === pending.txn && packet.type === pending.type) {
      pending.resolve(packet);
    }
    if (packet.type !== PacketType.ntfyActive) return;
    const key = keyForId(packet.id);
    if (key === undefined) return;
    let value: SettingValue<typeof key>;
    try {
      value = decodeSetting(key, packet.param);
    } catch {
      return;
    }
    if (this.#applying?.key === key && this.#applying.wanted === JSON.stringify(value)) this.#applying.done();
    const event = { key, value } as SettingEvent;
    for (const listener of this.#listeners) listener(event);
  }
}
