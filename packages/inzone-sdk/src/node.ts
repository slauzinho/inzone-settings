import HID from 'node-hid';
import type { Transport } from './client.ts';
import { CONTROL_USAGE_PAGE, classifyReceiver } from './device.ts';
import { ReceiverUnavailableError } from './errors.ts';
import { CONTROL_REPORT_ID } from './packet.ts';

export async function openNodeTransport(): Promise<Transport> {
  const receivers = (await HID.devicesAsync()).filter((d) => classifyReceiver(d) !== undefined);
  const control = receivers.find((d) => classifyReceiver(d) === 'pc' && d.usagePage === CONTROL_USAGE_PAGE);
  if (control?.path === undefined) {
    throw new ReceiverUnavailableError(receivers.length ? 'other-mode' : 'absent');
  }
  const device = await HID.HIDAsync.open(control.path);
  return {
    async send(body) {
      await device.write([CONTROL_REPORT_ID, ...body]);
    },
    onReport(cb) {
      const listener = (data: Buffer) => cb(data[0], new Uint8Array(data.subarray(1)));
      device.on('data', listener);
      return () => device.off('data', listener);
    },
    close: () => device.close(),
  };
}

