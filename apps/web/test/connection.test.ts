import { ReceiverProductId, SONY_VENDOR_ID } from 'inzone-sdk';
import { expect, test, vi } from 'vitest';
import { connectionReducer, startConnection, type Connection } from '../src/connection.ts';
import { SimulatedHid } from '../src/dev/simulated-hid.ts';

const status = (c: { getState(): Connection }) => c.getState().status;

async function grantedInBothModes() {
  const hid = new SimulatedHid({ mode: 'other' });
  await hid.requestDevice();
  hid.flip('pc');
  await hid.requestDevice();
  return hid;
}

test('without WebHID the app reports the browser as unsupported', () => {
  expect(status(startConnection(undefined))).toBe('unsupported');
});

test('a receiver granted earlier reconnects on load without a click', async () => {
  const hid = new SimulatedHid();
  await hid.requestDevice();
  const connection = startConnection(hid);
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));
});

test('choosing a receiver on OTHER lands in wrong-mode', async () => {
  const connection = startConnection(new SimulatedHid({ mode: 'other' }));
  expect(status(connection)).toBe('idle');
  await connection.request();
  expect(status(connection)).toBe('wrong-mode');
});

test('flipping the switch to OTHER and back moves between wrong-mode and connected without a reload', async () => {
  const hid = await grantedInBothModes();
  const connection = startConnection(hid);
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));

  hid.flip('other');
  expect(status(connection)).toBe('wrong-mode');

  hid.flip('pc');
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));
  const state = connection.getState();
  if (state.status !== 'connected') throw new Error('not connected');
  await vi.waitFor(() => expect(state.session.getState().values.volume?.level).toBe(20));
});

test('flipping to a mode this browser has not been granted falls back to idle until the user chooses it', async () => {
  const hid = new SimulatedHid();
  const connection = startConnection(hid);
  await connection.request();
  await vi.waitFor(() => expect(status(connection)).toBe('connected'));

  hid.flip('other');
  expect(status(connection)).toBe('idle');
  await connection.request();
  expect(status(connection)).toBe('wrong-mode');
});

const controlCollection = { usagePage: 0xff04, outputReports: [{ reportId: 0x02 }] };
const pc = { vendorId: SONY_VENDOR_ID, productId: ReceiverProductId.pc, collections: [controlCollection] };
const other = { vendorId: SONY_VENDOR_ID, productId: ReceiverProductId.other, collections: [] };

test('disconnect then connect of a 0x0FA9 receiver lands in wrong-mode', () => {
  let state: Connection = { status: 'connecting', device: pc };
  state = connectionReducer(state, { type: 'disconnected', device: pc });
  state = connectionReducer(state, { type: 'found', devices: [other] });
  expect(state).toEqual({ status: 'wrong-mode', device: other });
});

test('an open that finishes after the receiver went away is dropped', () => {
  let state: Connection = { status: 'connecting', device: pc };
  state = connectionReducer(state, { type: 'disconnected', device: pc });
  state = connectionReducer(state, { type: 'opened', device: pc, session: {} as never });
  expect(state.status).toBe('idle');
});

test('unplugging an unrelated device leaves the connection alone', () => {
  const state: Connection = { status: 'wrong-mode', device: other };
  expect(connectionReducer(state, { type: 'disconnected', device: { ...other } })).toBe(state);
});

test('a failed open shows the reason', () => {
  const state = connectionReducer({ status: 'connecting', device: pc }, { type: 'open-failed', device: pc, message: 'busy' });
  expect(state).toEqual({ status: 'error', message: 'busy' });
});

test('a non-Sony device is ignored', () => {
  const state = connectionReducer({ status: 'idle' }, { type: 'found', devices: [{ vendorId: 1, productId: 2, collections: [controlCollection] }] });
  expect(state).toEqual({ status: 'idle' });
});

test('startup finding no receiver while the chooser is open does not report a chooser error', () => {
  let state: Connection = { status: 'requesting' };
  state = connectionReducer(state, { type: 'found', devices: [] });
  expect(state).toEqual({ status: 'requesting' });
  state = connectionReducer(state, { type: 'request-cancelled' });
  expect(state).toEqual({ status: 'idle' });
});
