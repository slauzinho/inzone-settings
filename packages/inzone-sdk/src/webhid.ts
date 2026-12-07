import type { Transport } from './client.ts';
import { CONTROL_USAGE_PAGE, classifyReceiver } from './device.ts';
import { ReceiverUnavailableError } from './errors.ts';
import { CONTROL_REPORT_ID } from './packet.ts';

export async function openWebHidTransport(device: HIDDevice): Promise<Transport> {
  const mode = classifyReceiver(device);
  if (mode === undefined) throw new ReceiverUnavailableError('absent');
  if (mode === 'other' || !device.collections.some((c) => c.usagePage === CONTROL_USAGE_PAGE)) {
    throw new ReceiverUnavailableError('other-mode');
  }
  if (!device.opened) await device.open();
  return {
    send: (body) => device.sendReport(CONTROL_REPORT_ID, body),
    onReport(cb) {
      const listener = (event: HIDInputReportEvent) =>
        cb(event.reportId, new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength));
      device.addEventListener('inputreport', listener);
      return () => device.removeEventListener('inputreport', listener);
    },
    close: () => device.close(),
  };
}
