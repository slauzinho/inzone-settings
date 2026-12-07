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
import { bytes, hex } from './bytes.ts';

const recorded: [SettingKey, string, unknown][] = [
  ['link', '04 ff 0a 00 96 c3 12 01 10 10 00 01 8d', { up: true }],
  [
    'model',
    '04 ff 29 00 96 c3 14 02 10 11 00 05 01 ff ff ff 00 33 33 33 33 33 33 33 00 33 33 33 33 33 33 33 00 00 00 00 00 00 00 00 00 01 ff 5d',
    { modelId: 5, name: 'INZONE H9 II', serial: '3333333' },
  ],
  [
    'firmware',
    '04 ff 11 00 96 c3 14 03 10 12 00 01 01 00 00 01 01 00 00 96',
    { raw: [1, 1, 0, 0, 1, 1, 0, 0], inferredVersions: ['1.1.0.0', '1.1.0.0'] },
  ],
  ['battery', '04 ff 0b 00 96 c3 14 04 10 13 00 00 24 b8', { charging: false, percent: 36 }],
  ['volume', '04 ff 0c 00 96 c3 14 21 10 19 00 00 14 ff ca', { muted: false, level: 20 }],
  ['balance', '04 ff 0a 00 96 c3 14 22 10 1a 00 14 cd', 20],
  ['sidetone', '04 ff 0b 00 96 c3 14 23 10 1b 00 04 ff be', 4],
  ['micMuted', '04 ff 0c 00 96 c3 14 24 10 1c 00 00 ff ff bb', false],
  ['noiseControl', '04 ff 0d 00 96 c3 14 41 10 1e 00 02 14 ff 00 f1', { mode: 'ambient', ambientLevel: 20, voiceFocus: false }],
  ['ncAtPowerOn', '04 ff 0a 00 96 c3 14 43 10 20 00 00 e0', 'off'],
  ['bluetooth', '04 ff 0b 00 96 c3 14 61 10 21 00 00 03 02', { enabled: false, connected: null }],
  ['bluetoothAtPowerOn', '04 ff 0a 00 96 c3 14 63 10 23 00 02 05', 'last'],
  ['autoPowerOffMinutes', '04 ff 0b 00 96 c3 14 81 10 24 00 05 05 2c', 5],
  ['voiceLanguage', '04 ff 0a 00 96 c3 14 83 10 26 00 00 26', 'en'],
  ['voiceGuidance', '04 ff 0a 00 96 c3 14 84 10 27 00 01 29', true],
  ['micAttached', '04 ff 0a 00 96 c3 14 8f 10 2a 00 00 36', true],
];

describe('decodes the replies recorded from this H9 II (evidence/2026-12-07-pc-mode-probe.txt)', () => {
  test.each(recorded)('%s', (key, raw, expected) => {
    const packet = decodePacket(bytes(raw));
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
