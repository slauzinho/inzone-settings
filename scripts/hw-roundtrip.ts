import { isDeepStrictEqual } from 'node:util';
import {
  AUTO_POWER_OFF_MINUTES,
  InzoneClient,
  decodeSetting,
  ReceiverUnavailableError,
  type SettingValue,
  type Transport,
  type WritableKey,
} from 'inzone-sdk';
import { openNodeTransport } from 'inzone-sdk/node';
import { restore } from './lib/restore.ts';

const t0 = Date.now();
const log = (line: string) => console.log(`+${((Date.now() - t0) / 1000).toFixed(2)}s ${line}`);
const show = (value: unknown) => (value instanceof Error ? `${value.name}` : JSON.stringify(value));
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const payload = (body: Uint8Array) => hex(body.subarray(1, 1 + body[0]!));

function logged(transport: Transport): Transport {
  return {
    send(body) {
      log(`TX ${payload(body)}`);
      return transport.send(body);
    },
    onReport: (cb) =>
      transport.onReport((reportId, body) => {
        log(`RX ${payload(body)}`);
        cb(reportId, body);
      }),
    close: () => transport.close(),
  };
}

const others = <T>(all: readonly T[], current: T) => all.filter((v) => v !== current);

const targets: { [K in WritableKey]: (original: SettingValue<K>) => SettingValue<K>[] } = {
  volume: (o) => [{ ...o, level: o.level === 10 ? 12 : 10 }],
  balance: (o) => [o === 50 ? 60 : 50],
  sidetone: (o) => [o === 0 ? 3 : 0],
  noiseControl: (o) => [
    ...others(['off', 'nc', 'ambient'] as const, o.mode).map((mode) => ({ ...o, mode })),
    { ...o, ambientLevel: o.ambientLevel === 10 ? 15 : 10 },
    { ...o, voiceFocus: !o.voiceFocus },
  ],
  ncAtPowerOn: (o) => others(['off', 'nc', 'ambient', 'last'] as const, o),
  bluetoothAtPowerOn: (o) => others(['off', 'on', 'last'] as const, o),
  autoPowerOffMinutes: (o) => others(AUTO_POWER_OFF_MINUTES, o),
  voiceLanguage: (o) => others(['en', 'ja', 'zh'] as const, o),
  voiceGuidance: (o) => [!o],
};

interface Row {
  key: string;
  original: unknown;
  target: unknown;
  result: unknown;
  readback: unknown;
  ok: boolean;
}

interface Restore {
  key: string;
  original: string;
  readback: string;
  ok: boolean;
}

const rows: Row[] = [];
const restores: Restore[] = [];

async function attempt<T>(run: () => Promise<T>): Promise<T | Error> {
  try {
    return await run();
  } catch (error) {
    return error as Error;
  }
}

async function exercise<K extends WritableKey>(client: InzoneClient, key: K) {
  const raw = await client.getRaw(key);
  const original = decodeSetting(key, raw);
  log(`${key} original ${show(original)} [${hex(raw)}]`);
  try {
    for (const target of targets[key](original)) {
      log(`${key} set ${show(target)}`);
      const result = await attempt(() => client.set(key, target));
      const readback = await attempt(() => client.get(key));
      const ok = isDeepStrictEqual(result, target) && isDeepStrictEqual(readback, target);
      rows.push({ key, original, target, result, readback, ok });
      log(`${key} set() ${show(result)} readback ${show(readback)} ${ok ? 'OK' : 'FAIL'}`);
    }
  } finally {
    log(`${key} restore [${hex(raw)}]`);
    const outcome = await attempt(() => restore(client, key, raw));
    const readback = outcome instanceof Error ? show(outcome) : hex(outcome.readback);
    const ok = !(outcome instanceof Error) && outcome.ok;
    restores.push({ key, original: hex(raw), readback, ok });
    log(`${key} restored [${readback}] ${ok ? 'OK' : 'FAIL'}`);
  }
}

function table(title: string, header: string[], lines: string[][]) {
  const widths = header.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i]!.length)));
  const fmt = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join(' | ');
  console.log(`\n${title}\n${fmt(header)}\n${widths.map((w) => '-'.repeat(w)).join('-|-')}`);
  for (const line of lines) console.log(fmt(line));
}

let transport: Transport;
try {
  transport = await openNodeTransport();
} catch (error) {
  if (error instanceof ReceiverUnavailableError) {
    console.log(`STOP: ${error.message}`);
    process.exit(2);
  }
  throw error;
}

const client = new InzoneClient(logged(transport));
console.log(`hw-roundtrip ${new Date().toISOString()} receiver PID 0x0FA8 (PC mode)`);
log(`model ${show(await client.get('model'))}`);
log(`firmware ${show(await client.get('firmware'))}`);

try {
  for (const key of Object.keys(targets) as WritableKey[]) await exercise(client, key);
} finally {
  await client.close();
}

table(
  'ROUND TRIPS',
  ['setting', 'original', 'target', 'set()', 'readback', 'result'],
  rows.map((r) => [r.key, show(r.original), show(r.target), show(r.result), show(r.readback), r.ok ? 'OK' : 'FAIL']),
);
table(
  'RESTORED',
  ['setting', 'original bytes', 'readback bytes', 'result'],
  restores.map((r) => [r.key, r.original, r.readback, r.ok ? 'OK' : 'FAIL']),
);

const failed = [...rows, ...restores].filter((r) => !r.ok).length;
console.log(`\n${rows.length} round trips, ${restores.length} restores, ${failed} failures`);
process.exitCode = failed ? 1 : 0;
