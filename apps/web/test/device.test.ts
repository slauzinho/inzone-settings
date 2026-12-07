import { InzoneClient, settings } from 'inzone-sdk';
import { SimulatedReceiver } from 'inzone-sdk/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { NOT_APPLIED, deviceReducer, initialDevice, shown, startDeviceSession, type DeviceSession } from '../src/device.ts';

let receiver: SimulatedReceiver;
let session: DeviceSession;

beforeEach(async () => {
  receiver = new SimulatedReceiver();
  session = startDeviceSession(new InzoneClient(receiver));
  await vi.waitFor(() => expect(session.getState().load.status).toBe('done'));
});

test('connecting reads every setting the headset reports', () => {
  const { values } = session.getState();
  expect(values.volume).toEqual({ muted: false, level: 20 });
  expect(values.battery).toEqual({ charging: false, percent: 36 });
  expect(values.model?.name).toBe('INZONE H9 II');
});

test('the volume shown after a write is the value set() read back, though volume emits no event', async () => {
  await session.write('volume', { muted: false, level: 10 });
  expect(shown(session.getState(), 'volume')).toEqual({ muted: false, level: 10 });
  expect(session.getState().writes.volume).toBeUndefined();
  expect(receiver.current('volume')).toEqual({ muted: false, level: 10 });
});

test('a control shows the requested value while the write is in flight', async () => {
  const writing = session.write('noiseControl', { mode: 'nc', ambientLevel: 20, voiceFocus: false });
  expect(session.getState().writes.noiseControl?.status).toBe('writing');
  expect(shown(session.getState(), 'noiseControl')?.mode).toBe('nc');
  expect(session.getState().values.noiseControl?.mode).toBe('ambient');
  await writing;
  expect(session.getState().values.noiseControl?.mode).toBe('nc');
});

test('the store shows what the device stored, not what was asked for', async () => {
  receiver.accept = (_id, param) => Uint8Array.of(Math.min(param[0]!, 50));
  await session.write('balance', 70);
  expect(shown(session.getState(), 'balance')).toBe(50);
  expect(session.getState().writes.balance).toMatchObject({ status: 'failed', message: NOT_APPLIED });
});

test('a failed write reverts the control to the confirmed value and keeps the reason', async () => {
  await session.write('balance', 101);
  const state = session.getState();
  expect(shown(state, 'balance')).toBe(20);
  expect(state.writes.balance).toMatchObject({ status: 'failed' });
  expect(receiver.writes).toEqual([]);
});

test('a change made on the headset updates the store', async () => {
  receiver.notify('noiseControl', { mode: 'off', ambientLevel: 20, voiceFocus: false });
  await vi.waitFor(() => expect(session.getState().values.noiseControl?.mode).toBe('off'));
});

test('after dispose, headset events no longer reach the store', async () => {
  session.dispose();
  receiver.emit({ id: settings.noiseControl.id, type: 0xa0, txn: 1, param: Uint8Array.of(1, 20, 0xff, 0) });
  await new Promise((r) => setTimeout(r, 10));
  expect(session.getState().values.noiseControl?.mode).toBe('ambient');
});

test('an older write that settles late does not clear a newer pending write', () => {
  let state = deviceReducer(initialDevice, { type: 'write-started', seq: 1, request: { key: 'sidetone', value: 2 } });
  state = deviceReducer(state, { type: 'write-started', seq: 2, request: { key: 'sidetone', value: 6 } });
  state = deviceReducer(state, { type: 'write-confirmed', seq: 1, change: { key: 'sidetone', value: 2 } });
  expect(shown(state, 'sidetone')).toBe(6);
  state = deviceReducer(state, { type: 'write-failed', seq: 1, key: 'sidetone', message: 'late' });
  expect(state.writes.sidetone?.status).toBe('writing');
  state = deviceReducer(state, { type: 'write-confirmed', seq: 2, change: { key: 'sidetone', value: 6 } });
  expect(state.writes.sidetone).toBeUndefined();
  expect(shown(state, 'sidetone')).toBe(6);
});

test('a reply that cannot be decoded ends the read with the reason instead of loading forever', async () => {
  const broken = new SimulatedReceiver();
  broken.state.set(settings.voiceLanguage.id, Uint8Array.of(7));
  const failing = startDeviceSession(new InzoneClient(broken));
  await vi.waitFor(() => expect(failing.getState().load.status).toBe('failed'));
});

function sessionWith(receiver: SimulatedReceiver, timeoutMs?: number) {
  return startDeviceSession(new InzoneClient(receiver, timeoutMs === undefined ? {} : { timeoutMs }));
}

test('a headset change that arrives while the settings load wins over the older read', async () => {
  const slow = new SimulatedReceiver({ replyDelayMs: 5 });
  const send = slow.send.bind(slow);
  slow.send = async (body) => {
    await send(body);
    if (body[8] === settings.balance.id && body[9] === 0x01) setTimeout(() => slow.notify('balance', 80), 10);
  };
  const loading = sessionWith(slow);
  await vi.waitFor(() => expect(loading.getState().load.status).toBe('done'));
  expect(loading.getState().values.balance).toBe(80);
});

test('a refresh drops a setting that no longer answers instead of keeping its old value', async () => {
  const fading = new SimulatedReceiver();
  const refreshing = sessionWith(fading, 20);
  await vi.waitFor(() => expect(refreshing.getState().load.status).toBe('done'));
  expect(refreshing.getState().values.sidetone).toBe(4);
  fading.state.delete(settings.sidetone.id);
  await refreshing.refresh();
  expect(refreshing.getState().values.sidetone).toBeUndefined();
  expect(refreshing.getState().values.balance).toBe(20);
});

test('a write that the headset applies after set() gave up clears its error when the requested value arrives', async () => {
  const late = new SimulatedReceiver({ applyDelayMs: 100 });
  const writing = sessionWith(late, 30);
  await vi.waitFor(() => expect(writing.getState().load.status).toBe('done'));
  await writing.write('voiceGuidance', false);
  expect(writing.getState().writes.voiceGuidance).toMatchObject({ status: 'failed', message: NOT_APPLIED });
  await vi.waitFor(() => expect(writing.getState().values.voiceGuidance).toBe(false));
  expect(writing.getState().writes.voiceGuidance).toBeUndefined();
});

test('a headset change that arrives before a setting is read loses to that later read', async () => {
  const slow = new SimulatedReceiver({ replyDelayMs: 5 });
  slow.state.set(settings.balance.id, Uint8Array.of(60));
  const send = slow.send.bind(slow);
  let sent = false;
  slow.send = async (body) => {
    await send(body);
    if (!sent) {
      sent = true;
      slow.emit({ id: settings.balance.id, type: 0xa0, txn: 1, param: Uint8Array.of(80) });
    }
  };
  const loading = sessionWith(slow);
  await vi.waitFor(() => expect(loading.getState().load.status).toBe('done'));
  expect(loading.getState().values.balance).toBe(60);
});

test('the first load keeps the reading placeholder until every setting is read, and a refresh does not', () => {
  let state = deviceReducer(initialDevice, { type: 'load-started' });
  state = deviceReducer(state, { type: 'changed', change: { key: 'link', value: { up: true } } });
  expect(state.load).toMatchObject({ status: 'reading', first: true });
  state = deviceReducer(state, { type: 'loaded' });
  state = deviceReducer(state, { type: 'load-started' });
  expect(state.load).toMatchObject({ status: 'reading', first: false });
});
