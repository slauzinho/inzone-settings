import { describe, expect, test } from 'vitest';
import {
  Address,
  DecodeError,
  InvalidValueError,
  PacketType,
  UnsupportedError,
  decodePacket,
  decodeSetting,
  encodeCommand,
  encodeSetting,
  isWritable,
  settingKeys,
  type SettingKey,
} from '../src/index.ts';
import { H9_II_REPLIES } from '../src/testing.ts';
import { bytes, hex } from './bytes.ts';

const recorded: [SettingKey, unknown][] = [
  ['link', { up: true }],
  ['model', { modelId: 5, name: 'INZONE H9 II', serial: '3333333' }],
  ['firmware', { raw: [1, 1, 0, 0, 1, 1, 0, 0], inferredVersions: ['1.1.0.0', '1.1.0.0'] }],
  ['battery', { charging: false, percent: 36 }],
  ['volume', { muted: false, level: 20 }],
  ['balance', 20],
  ['sidetone', 4],
  ['micMuted', false],
  ['noiseControl', { mode: 'ambient', ambientLevel: 20, voiceFocus: false }],
  ['ncAtPowerOn', 'off'],
  ['bluetooth', { enabled: false, connected: null }],
  ['bluetoothAtPowerOn', 'last'],
  ['autoPowerOffMinutes', 5],
  ['voiceLanguage', 'en'],
  ['voiceGuidance', true],
  ['micAttached', true],
];

describe('decodes the replies recorded from this H9 II (evidence/2026-12-07-pc-mode-probe.txt)', () => {
  test.each(recorded)('%s', (key, expected) => {
    const packet = decodePacket(bytes(H9_II_REPLIES[key]));
    expect(packet?.type).toBe(PacketType.ret);
    expect(decodeSetting(key, packet!.param)).toEqual(expected);
  });
});

describe('encode changes only the bytes it owns', () => {
  test('SET sidetone 0 matches the bytes sent in the recorded round trip', () => {
    const param = encodeSetting('sidetone', 0, bytes('04 ff'));
    const packet = encodeCommand({ dst: Address.headset, id: 0x23, type: PacketType.set, txn: 0x11, param });
    expect(hex(packet)).toBe('01 00 fc 0a 96 c3 41 23 02 11 00 00 ff cf');
  });

  test.each([
    ['volume', { muted: false, level: 7 }, '00 14 ab', '00 07 ab'],
    ['noiseControl', { mode: 'nc', ambientLevel: 3, voiceFocus: true }, '02 14 ab 00', '01 03 ab 01'],
    ['autoPowerOffMinutes', 30, '05 ab', '1e ab'],
    ['balance', 60, '14', '3c'],
    ['ncAtPowerOn', 'last', '00', '03'],
    ['bluetoothAtPowerOn', 'on', '02', '01'],
    ['voiceLanguage', 'zh', '00', '02'],
    ['voiceGuidance', false, '01', '00'],
  ] as const)('%s', (key, value, current, expected) => {
    expect(hex(encodeSetting(key, value as never, bytes(current)))).toBe(expected);
  });
});

describe('invalid input is rejected with typed errors', () => {
  test.each([
    ['volume', { muted: false, level: 31 }, '00 14 ff'],
    ['balance', 101, '14'],
    ['sidetone', 1.5, '04 ff'],
    ['noiseControl', { mode: 'ambient', ambientLevel: 0, voiceFocus: false }, '02 14 ff 00'],
    ['autoPowerOffMinutes', 7, '05 05'],
    ['voiceLanguage', 'de', '00'],
  ] as const)('%s %j', (key, value, current) => {
    expect(() => encodeSetting(key, value as never, bytes(current))).toThrow(InvalidValueError);
  });

  test('changing headphone mute is UnsupportedError', () => {
    expect(() => encodeSetting('volume', { muted: true, level: 20 }, bytes('00 14 ff'))).toThrow(UnsupportedError);
  });

  test('a short or unknown reply is a DecodeError', () => {
    expect(() => decodeSetting('noiseControl', bytes('02 14'))).toThrow(DecodeError);
    expect(() => decodeSetting('voiceLanguage', bytes('07'))).toThrow(DecodeError);
  });
});

test('exactly the round-tripped settings are writable', () => {
  expect(settingKeys.filter(isWritable)).toEqual([
    'volume',
    'balance',
    'sidetone',
    'noiseControl',
    'ncAtPowerOn',
    'bluetoothAtPowerOn',
    'autoPowerOffMinutes',
    'voiceLanguage',
    'voiceGuidance',
  ]);
});
