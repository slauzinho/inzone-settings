import { describe, expect, test } from 'vitest';
import { Address, PacketType, createReassembler, decodePacket, encodeCommand, toReportBodies } from '../src/index.ts';
import { bytes, hex } from './bytes.ts';

const get = (id: number, txn: number) =>
  encodeCommand({ dst: Address.headset, id, type: PacketType.get, txn, param: new Uint8Array() });

describe('encodeCommand matches published bytes', () => {
  test('GET balance (openinzone)', () => {
    expect(hex(get(0x22, 1))).toBe('01 00 fc 08 96 c3 41 22 01 01 00 be');
  });

  test('SET balance 30 (openinzone)', () => {
    const packet = encodeCommand({ dst: Address.headset, id: 0x22, type: PacketType.set, txn: 0x65, param: Uint8Array.of(30) });
    expect(hex(packet)).toBe('01 00 fc 09 96 c3 41 22 02 65 00 1e 41');
  });

  test('GET link status to the transmitter (this receiver)', () => {
    const packet = encodeCommand({ dst: Address.transmitter, id: 0x01, type: PacketType.get, txn: 16, param: new Uint8Array() });
    expect(hex(packet)).toBe('01 00 fc 08 96 c3 21 01 01 10 00 8c');
  });

  test('GET 0x06 framed as a report body (zoneout)', () => {
    const [body, ...rest] = toReportBodies(get(0x06, 1));
    expect(rest).toEqual([]);
    expect(body).toHaveLength(63);
    expect(hex(body!.subarray(0, 13))).toBe('0c 01 00 fc 08 96 c3 41 06 01 01 00 a2');
    expect(body!.subarray(13).every((b) => b === 0)).toBe(true);
  });
});

describe('decodePacket', () => {
  test('decodes openinzone RET and NTFY', () => {
    expect(decodePacket(bytes('04 FF 0A 00 96 C3 14 22 10 01 00 32 D2'))).toEqual({
      kind: 'event', dst: 1, src: 4, id: 0x22, type: PacketType.ret, txn: 1, param: Uint8Array.of(50),
    });
    expect(decodePacket(bytes('04 FF 0A 00 96 C3 14 22 20 65 00 1E 32'))).toMatchObject({
      type: PacketType.ntfy, txn: 0x65, param: Uint8Array.of(30),
    });
  });

  test('rejects a bad checksum, a wrong key and a truncated packet', () => {
    expect(decodePacket(bytes('04 FF 0A 00 96 C3 14 22 10 01 00 32 D3'))).toBeUndefined();
    expect(decodePacket(bytes('04 FF 0A 00 96 C4 14 22 10 01 00 32 D3'))).toBeUndefined();
    expect(decodePacket(bytes('04 FF 0A 00 96 C3 14 22 10 01 00 D2'))).toBeUndefined();
  });
});

describe('createReassembler', () => {
  const ret = bytes('04 FF 0A 00 96 C3 14 22 10 01 00 32 D2');

  test('joins a packet split across two reports', () => {
    const out: string[] = [];
    const feed = createReassembler((p) => out.push(hex(p)));
    feed(Uint8Array.of(5, ...ret.subarray(0, 5)));
    feed(Uint8Array.of(8, ...ret.subarray(5), 0, 0));
    expect(out).toEqual([hex(ret)]);
  });

  test('splits two packets in one report and drops garbage', () => {
    const out: string[] = [];
    const feed = createReassembler((p) => out.push(hex(p)));
    feed(Uint8Array.of(3, 0x55, 0x55, 0x55));
    feed(Uint8Array.of(26, ...ret, ...ret));
    expect(out).toEqual([hex(ret), hex(ret)]);
  });

  test('round-trips a packet longer than one report', () => {
    const param = Uint8Array.from({ length: 70 }, (_, i) => i);
    const packet = encodeCommand({ dst: Address.headset, id: 0x22, type: PacketType.set, txn: 7, param });
    const out: Uint8Array[] = [];
    const feed = createReassembler((p) => out.push(p));
    const bodies = toReportBodies(packet);
    expect(bodies).toHaveLength(2);
    bodies.forEach(feed);
    expect(out.map((p) => decodePacket(p)?.param)).toEqual([param]);
  });
});
