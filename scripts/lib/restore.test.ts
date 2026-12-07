import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InzoneClient, settings } from 'inzone-sdk';
import { SimulatedReceiver } from 'inzone-sdk/testing';
import { restore } from './restore.ts';

test('auto power-off "never" returns to its original bytes after a sweep through other values', async () => {
  const receiver = new SimulatedReceiver({ applyDelayMs: 1 });
  receiver.state.set(settings.autoPowerOffMinutes.id, Uint8Array.of(0, 5));
  const client = new InzoneClient(receiver);
  const original = await client.getRaw('autoPowerOffMinutes');
  for (const minutes of [10, 60, 180] as const) await client.set('autoPowerOffMinutes', minutes);
  const { ok } = await restore(client, 'autoPowerOffMinutes', original);
  assert.deepEqual(Array.from(receiver.state.get(settings.autoPowerOffMinutes.id)!), [0, 5]);
  assert.equal(ok, true);
});

test('a restore that leaves different bytes behind is reported as failed', async () => {
  const receiver = new SimulatedReceiver();
  const client = new InzoneClient(receiver);
  const original = await client.getRaw('balance');
  receiver.accept = (_id, param) => Uint8Array.of(Math.min(param[0]!, 10));
  await client.set('balance', 5);
  assert.equal((await restore(client, 'balance', original)).ok, false);
});
