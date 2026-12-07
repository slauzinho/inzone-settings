import { Address } from './packet.ts';
import { DecodeError, InvalidValueError, UnsupportedError } from './errors.ts';

export interface ReadOnlySetting<V> {
  readonly id: number;
  readonly dst: Address;
  readonly readOnlyReason?: string;
  decode(param: Uint8Array): V;
}

export interface WritableSetting<V> extends ReadOnlySetting<V> {
  readonly appliesAsync: boolean;
  encode(value: V, current: Uint8Array): Uint8Array;
}

interface Def<V> {
  id: number;
  size: number;
  dst?: Address;
  decode(param: Uint8Array): V;
}

function sized<V>(def: Def<V>) {
  return {
    id: def.id,
    dst: def.dst ?? Address.headset,
    decode(param: Uint8Array): V {
      if (param.length < def.size) {
        throw new DecodeError(`Setting 0x${def.id.toString(16)} needs ${def.size} bytes, got ${param.length}.`);
      }
      return def.decode(param);
    },
  };
}

function readOnly<V>(def: Def<V> & { reason?: string }): ReadOnlySetting<V> {
  return def.reason === undefined ? sized(def) : { ...sized(def), readOnlyReason: def.reason };
}

function writable<V>(
  def: Def<V> & { appliesAsync?: true; encode(value: V, current: Uint8Array): Uint8Array },
): WritableSetting<V> {
  return { ...sized(def), appliesAsync: def.appliesAsync ?? false, encode: def.encode };
}

function patch(current: Uint8Array, fields: Record<number, number>): Uint8Array {
  const next = current.slice();
  for (const [offset, value] of Object.entries(fields)) next[Number(offset)] = value;
  return next;
}

function range(value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new InvalidValueError(`${value} is outside ${min}-${max}.`);
  }
  return value;
}

function choice<const T extends string>(names: readonly T[]) {
  return {
    decode(byte: number): T {
      const name = names[byte];
      if (name === undefined) throw new DecodeError(`Unknown value ${byte}; expected 0-${names.length - 1}.`);
      return name;
    },
    encode(name: T): number {
      const byte = names.indexOf(name);
      if (byte < 0) throw new InvalidValueError(`${String(name)} is not one of ${names.join(', ')}.`);
      return byte;
    },
  };
}

const flag = (value: boolean) => (value ? 1 : 0);

export const MODEL_NAMES = [
  'INZONE H9',
  'INZONE H7',
  'INZONE H3',
  'INZONE H5',
  'INZONE Buds',
  'INZONE H9 II',
  'INZONE E9',
  'INZONE H6 Air',
] as const;

export const HEADPHONE_MUTE_READ_ONLY =
  'The H9 II echoes a written headphone mute but never applies it (evidence/2026-12-07-sdk-write-settle-probe.txt).';

export const AUTO_POWER_OFF_MINUTES = [0, 5, 10, 15, 30, 60, 180] as const;

const noiseMode = choice(['off', 'nc', 'ambient']);
const ncAtPowerOn = choice(['off', 'nc', 'ambient', 'last']);
const bluetoothAtPowerOn = choice(['off', 'on', 'last']);
const language = choice(['en', 'ja', 'zh']);

function cString(bytes: Uint8Array, start: number): string {
  const end = bytes.indexOf(0, start);
  return String.fromCharCode(...bytes.subarray(start, end < 0 ? undefined : end));
}

const version = (p: Uint8Array, at: number) => Array.from(p.subarray(at, at + 4)).join('.');

export const settings = {
  link: readOnly({ id: 0x01, size: 1, dst: Address.transmitter, decode: (p) => ({ up: p[0] === 1 }) }),
  model: readOnly({
    id: 0x02,
    size: 6,
    decode: (p) => ({ modelId: p[0], name: MODEL_NAMES[p[0]] as string | undefined, serial: cString(p, 6) }),
  }),
  firmware: readOnly({
    id: 0x03,
    size: 8,
    decode: (p) => ({ raw: Array.from(p), inferredVersions: [version(p, 0), version(p, 4)] }),
  }),
  battery: readOnly({
    id: 0x04,
    size: 2,
    decode: (p) => ({ charging: p[0] === 1, percent: p[1] === 0xff ? null : p[1] }),
  }),
  volume: writable({
    id: 0x21,
    size: 3,
    decode: (p) => ({ muted: p[0] === 1, level: p[1] }),
    encode: (v, cur) => {
      if (v.muted !== (cur[0] === 1)) throw new UnsupportedError(HEADPHONE_MUTE_READ_ONLY);
      return patch(cur, { 1: range(v.level, 0, 30) });
    },
  }),
  balance: writable({
    id: 0x22,
    size: 1,
    decode: (p) => p[0],
    encode: (v, cur) => patch(cur, { 0: range(v, 0, 100) }),
  }),
  sidetone: writable({
    id: 0x23,
    size: 2,
    decode: (p) => p[0],
    encode: (v, cur) => patch(cur, { 0: range(v, 0, 10) }),
  }),
  micMuted: readOnly({
    id: 0x24,
    size: 3,
    decode: (p) => p[0] === 1,
    reason: 'The H9 II ignores a written mic mute (openinzone issue #19).',
  }),
  noiseControl: writable({
    id: 0x41,
    size: 4,
    appliesAsync: true,
    decode: (p) => ({ mode: noiseMode.decode(p[0]), ambientLevel: p[1], voiceFocus: p[3] === 1 }),
    encode: (v, cur) =>
      patch(cur, { 0: noiseMode.encode(v.mode), 1: range(v.ambientLevel, 1, 20), 3: flag(v.voiceFocus) }),
  }),
  ncAtPowerOn: writable({
    id: 0x43,
    size: 1,
    decode: (p) => ncAtPowerOn.decode(p[0]),
    encode: (v, cur) => patch(cur, { 0: ncAtPowerOn.encode(v) }),
  }),
  bluetooth: readOnly({
    id: 0x61,
    size: 2,
    decode: (p) => ({ enabled: p[0] === 1, connected: p[1] === 3 ? null : p[1] === 1 }),
  }),
  bluetoothAtPowerOn: writable({
    id: 0x63,
    size: 1,
    decode: (p) => bluetoothAtPowerOn.decode(p[0]),
    encode: (v, cur) => patch(cur, { 0: bluetoothAtPowerOn.encode(v) }),
  }),
  autoPowerOffMinutes: writable({
    id: 0x81,
    size: 1,
    appliesAsync: true,
    decode: (p) => p[0],
    encode: (v, cur) => {
      if (!(AUTO_POWER_OFF_MINUTES as readonly number[]).includes(v)) {
        throw new InvalidValueError(`${v} is not one of ${AUTO_POWER_OFF_MINUTES.join(', ')} minutes.`);
      }
      return patch(cur, { 0: v });
    },
  }),
  voiceLanguage: writable({
    id: 0x83,
    size: 1,
    appliesAsync: true,
    decode: (p) => language.decode(p[0]),
    encode: (v, cur) => patch(cur, { 0: language.encode(v) }),
  }),
  voiceGuidance: writable({
    id: 0x84,
    size: 1,
    appliesAsync: true,
    decode: (p) => p[0] === 1,
    encode: (v, cur) => patch(cur, { 0: flag(v) }),
  }),
  micAttached: readOnly({ id: 0x8f, size: 1, decode: (p) => p[0] === 0 }),
};

export type Settings = typeof settings;
export type SettingKey = keyof Settings;
export type SettingValue<K extends SettingKey> = ReturnType<Settings[K]['decode']>;
export type SettingValues = { [K in SettingKey]?: SettingValue<K> };
export type WritableKey = { [K in SettingKey]: Settings[K] extends { encode: unknown } ? K : never }[SettingKey];

export const settingKeys = Object.keys(settings) as SettingKey[];

export function isWritable(key: SettingKey): key is WritableKey {
  return 'encode' in settings[key];
}

export function keyForId(id: number): SettingKey | undefined {
  return settingKeys.find((key) => settings[key].id === id);
}

export function decodeSetting<K extends SettingKey>(key: K, param: Uint8Array): SettingValue<K> {
  return settings[key].decode(param) as SettingValue<K>;
}

export function encodeSetting<K extends WritableKey>(key: K, value: SettingValue<K>, current: Uint8Array): Uint8Array {
  return (settings[key] as WritableSetting<SettingValue<K>>).encode(value, current);
}
