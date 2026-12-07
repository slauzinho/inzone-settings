import { ReceiverProductId, SONY_VENDOR_ID, type ReceiverMode } from 'inzone-sdk';
import { SimulatedReceiver } from 'inzone-sdk/testing';
import { expect, test, vi } from 'vitest';
import { startConnection, type Connection } from '../src/connection.ts';
import { webHidPort } from '../src/hid.ts';

const collection = (usagePage: number, input: number[], output: number[]): HIDCollectionInfo => ({
  usagePage,
  usage: 1,
  children: [],
  inputReports: input.map((reportId) => ({ reportId, items: [] })),
  outputReports: output.map((reportId) => ({ reportId, items: [] })),
  featureReports: [],
});

function fakeDevice(mode: ReceiverMode, collections: HIDCollectionInfo[], receiver?: SimulatedReceiver) {
  const device = {
    vendorId: SONY_VENDOR_ID,
    productId: ReceiverProductId[mode],
    collections,
    opened: false,
    async open() {
      device.opened = true;
    },
    async close() {},
    async sendReport(_reportId: number, body: Uint8Array) {
      if (!receiver) throw new Error('this interface has no settings channel');
      await receiver.send(body);
    },
    addEventListener(_type: string, listener: (event: { reportId: number; data: DataView }) => void) {
      receiver?.onReport((reportId, body) =>
        listener({ reportId, data: new DataView(body.buffer, body.byteOffset, body.byteLength) }),
      );
    },
    removeEventListener() {},
  };
  return device as unknown as HIDDevice;
}

const sibling = () => fakeDevice('pc', [collection(0xff13, [0x07], [0x06]), collection(0x000c, [0x0c], [])]);
const control = () => fakeDevice('pc', [collection(0xff04, [0x02], [0x02])], new SimulatedReceiver());
const otherMode = () => fakeDevice('other', [collection(0xff13, [0x07], [0x06])]);

function fakeHid(devices: HIDDevice[], granted = devices) {
  return {
    getDevices: async () => granted,
    requestDevice: async () => devices,
    addEventListener() {},
    removeEventListener() {},
  } as unknown as HID;
}

const status = (c: { getState(): Connection<HIDDevice> }) => c.getState().status;
const settle = () => new Promise((r) => setTimeout(r, 20));

test('on load, a granted receiver connects through its settings interface even when a sibling interface is listed first', async () => {
  const connection = startConnection(webHidPort(fakeHid([sibling(), control()])));
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));
});

test('choosing a receiver whose sibling interface comes first connects through the settings interface', async () => {
  const connection = startConnection(webHidPort(fakeHid([sibling(), control()], [])));
  await connection.request();
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));
});

test('a PC-mode receiver with no settings interface is not reported as the OTHER switch position', async () => {
  const connection = startConnection(webHidPort(fakeHid([sibling()])));
  await settle();
  expect(status(connection)).toBe('idle');
});

test('a receiver on OTHER lands in wrong-mode', async () => {
  const connection = startConnection(webHidPort(fakeHid([otherMode()])));
  await vi.waitFor(() => expect(status(connection)).toBe('wrong-mode'));
});
