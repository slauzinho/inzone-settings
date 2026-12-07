import { expect, test, vi } from 'vitest';
import { DescriptorMismatchError, ReceiverProductId, ReceiverUnavailableError, SONY_VENDOR_ID, openWebHidTransport } from '../src/index.ts';

const collection = (usagePage: number, input: number[], output: number[]): HIDCollectionInfo => ({
  usagePage,
  usage: 1,
  children: [],
  inputReports: input.map((reportId) => ({ reportId, items: [] })),
  outputReports: output.map((reportId) => ({ reportId, items: [] })),
  featureReports: [],
});

const H9_II_PC = [
  collection(0xff13, [0x07], [0x06]),
  collection(0x000c, [0x0c], []),
  collection(0xff04, [0x02], [0x02]),
  collection(0x000b, [0x05], [0x05]),
];

function fakeDevice(collections: HIDCollectionInfo[]) {
  return {
    vendorId: SONY_VENDOR_ID,
    productId: ReceiverProductId.pc,
    collections,
    opened: false,
    open: vi.fn(async () => undefined),
    sendReport: vi.fn(async () => undefined),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    close: vi.fn(async () => undefined),
  };
}

const open = (device: ReturnType<typeof fakeDevice>) => openWebHidTransport(device as unknown as HIDDevice);

test('the H9 II PC-mode layout opens and writes report 0x02', async () => {
  const device = fakeDevice(H9_II_PC);
  const transport = await open(device);
  await transport.send(new Uint8Array(63));
  expect(device.sendReport).toHaveBeenCalledWith(0x02, expect.any(Uint8Array));
});

test('a layout where 0xFF13 owns output report 0x02 is refused before the device is opened', async () => {
  const device = fakeDevice([collection(0xff13, [0x07], [0x02]), collection(0xff04, [0x02], [])]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
  expect(device.open).not.toHaveBeenCalled();
  expect(device.sendReport).not.toHaveBeenCalled();
});

test('a layout where both 0xFF04 and another collection declare output report 0x02 is refused', async () => {
  const device = fakeDevice([collection(0xff13, [0x07], [0x02]), collection(0xff04, [0x02], [0x02])]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
  expect(device.open).not.toHaveBeenCalled();
});

test('an output report 0x02 declared in a nested collection of another page is refused', async () => {
  const nested = { ...collection(0xff13, [], []), children: [collection(0xff13, [], [0x02])] };
  const device = fakeDevice([nested, collection(0xff04, [0x02], [0x02])]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
});

test('a 0xFF04 collection without output report 0x02 is refused', async () => {
  const device = fakeDevice([collection(0xff13, [0x07], [0x06]), collection(0xff04, [0x02], [0x03])]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
  expect(device.open).not.toHaveBeenCalled();
});

test('a PC-mode interface without the 0xFF04 collection is reported as the wrong interface', async () => {
  const device = fakeDevice([collection(0xff13, [0x07], [0x06])]);
  await expect(open(device)).rejects.toThrow(ReceiverUnavailableError);
});

test('an output report 0x02 declared by a non-0xFF04 child of the 0xFF04 collection is refused', async () => {
  const parent = { ...collection(0xff04, [0x02], []), children: [collection(0xff13, [], [0x02])] };
  const device = fakeDevice([parent]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
  expect(device.open).not.toHaveBeenCalled();
});

test('two 0xFF04 collections that both declare output report 0x02 are refused', async () => {
  const device = fakeDevice([collection(0xff04, [0x02], [0x02]), collection(0xff04, [0x02], [0x02])]);
  await expect(open(device)).rejects.toThrow(DescriptorMismatchError);
  expect(device.open).not.toHaveBeenCalled();
});
