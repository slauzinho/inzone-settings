import type { Transport } from './client.ts';
import { CONTROL_USAGE_PAGE, classifyReceiver } from './device.ts';
import { DescriptorMismatchError, ReceiverUnavailableError } from './errors.ts';
import { CONTROL_REPORT_ID } from './packet.ts';

const everyCollection = (cs: readonly HIDCollectionInfo[]): HIDCollectionInfo[] =>
  cs.flatMap((c) => [c, ...everyCollection(c.children ?? [])]);

const declaresControlOutput = (c: HIDCollectionInfo): boolean =>
  (c.outputReports ?? []).some((r) => r.reportId === CONTROL_REPORT_ID);

export function hasControlCollection(device: { collections: readonly HIDCollectionInfo[] }): boolean {
  return device.collections.some((c) => c.usagePage === CONTROL_USAGE_PAGE);
}

export async function openWebHidTransport(device: HIDDevice): Promise<Transport> {
  const mode = classifyReceiver(device);
  if (mode === undefined) throw new ReceiverUnavailableError('absent');
  if (mode === 'other' || !hasControlCollection(device)) throw new ReceiverUnavailableError('other-mode');
  const owners = everyCollection(device.collections).filter(declaresControlOutput);
  if (owners.length !== 1 || owners[0]!.usagePage !== CONTROL_USAGE_PAGE) {
    throw new DescriptorMismatchError();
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
