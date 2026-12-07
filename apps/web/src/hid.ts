import { classifyReceiver, openWebHidTransport, receiverFilters, type Transport } from 'inzone-sdk';

export interface Receiver {
  readonly vendorId: number;
  readonly productId: number;
  readonly collections: readonly HIDCollectionInfo[];
}

export interface HidPort<D extends Receiver = Receiver> {
  getDevices(): Promise<D[]>;
  requestDevice(): Promise<D[]>;
  watch(onConnect: (device: D) => void, onDisconnect: (device: D) => void): () => void;
  open(device: D): Promise<Transport>;
}

export function webHidPort(hid: HID): HidPort<HIDDevice> {
  const receivers = (devices: HIDDevice[]) => devices.filter((d) => classifyReceiver(d) !== undefined);
  return {
    getDevices: async () => receivers(await hid.getDevices()),
    requestDevice: async () => receivers(await hid.requestDevice({ filters: receiverFilters })),
    watch(onConnect, onDisconnect) {
      const connect = (event: HIDConnectionEvent) => onConnect(event.device);
      const disconnect = (event: HIDConnectionEvent) => onDisconnect(event.device);
      hid.addEventListener('connect', connect);
      hid.addEventListener('disconnect', disconnect);
      return () => {
        hid.removeEventListener('connect', connect);
        hid.removeEventListener('disconnect', disconnect);
      };
    },
    open: openWebHidTransport,
  };
}
