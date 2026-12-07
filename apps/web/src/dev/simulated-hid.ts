import { ReceiverProductId, ReceiverUnavailableError, SONY_VENDOR_ID, type ReceiverMode } from 'inzone-sdk';
import { SimulatedReceiver, type SimulatedReceiverOptions } from 'inzone-sdk/testing';
import type { HidPort, Receiver } from '../hid.ts';

export interface SimulatedHidOptions extends SimulatedReceiverOptions {
  mode?: ReceiverMode;
}

export class SimulatedHid implements HidPort<Receiver> {
  readonly receiver: SimulatedReceiver;
  #device: Receiver;
  readonly #granted = new Set<number>();
  readonly #connect = new Set<(device: Receiver) => void>();
  readonly #disconnect = new Set<(device: Receiver) => void>();

  constructor({ mode = 'pc', ...receiver }: SimulatedHidOptions = {}) {
    this.receiver = new SimulatedReceiver(receiver);
    this.#device = { vendorId: SONY_VENDOR_ID, productId: ReceiverProductId[mode] };
  }

  get mode(): ReceiverMode {
    return this.#device.productId === ReceiverProductId.pc ? 'pc' : 'other';
  }

  flip(mode: ReceiverMode): void {
    const old = this.#device;
    if (this.#granted.has(old.productId)) for (const cb of this.#disconnect) cb(old);
    const device = { vendorId: SONY_VENDOR_ID, productId: ReceiverProductId[mode] };
    this.#device = device;
    if (this.#granted.has(device.productId)) for (const cb of this.#connect) cb(device);
  }

  async getDevices(): Promise<Receiver[]> {
    return this.#granted.has(this.#device.productId) ? [this.#device] : [];
  }

  async requestDevice(): Promise<Receiver> {
    this.#granted.add(this.#device.productId);
    return this.#device;
  }

  watch(onConnect: (device: Receiver) => void, onDisconnect: (device: Receiver) => void): () => void {
    this.#connect.add(onConnect);
    this.#disconnect.add(onDisconnect);
    return () => {
      this.#connect.delete(onConnect);
      this.#disconnect.delete(onDisconnect);
    };
  }

  async open(device: Receiver): Promise<SimulatedReceiver> {
    if (device !== this.#device) throw new ReceiverUnavailableError('absent');
    if (device.productId !== ReceiverProductId.pc) throw new ReceiverUnavailableError('other-mode');
    return this.receiver;
  }
}
