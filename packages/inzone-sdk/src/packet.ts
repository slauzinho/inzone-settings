export const Address = { pc: 0x1, transmitter: 0x2, headset: 0x4 } as const;
export type Address = (typeof Address)[keyof typeof Address];

export const PacketType = { get: 0x01, set: 0x02, ret: 0x10, ntfy: 0x20, ntfyActive: 0xa0 } as const;
export type PacketType = (typeof PacketType)[keyof typeof PacketType];

export type PacketKind = 'command' | 'event';

export interface Packet {
  kind: PacketKind;
  dst: number;
  src: number;
  id: number;
  type: number;
  txn: number;
  param: Uint8Array;
}

export const CONTROL_REPORT_ID = 0x02;
export const REPORT_BODY_LENGTH = 63;
const MAX_CHUNK = REPORT_BODY_LENGTH - 1;

const COMMAND_LEAD = 0x01;
const EVENT_LEAD = 0x04;
const KEY = [0x96, 0xc3] as const;
const checksumStart = (kind: PacketKind) => (kind === 'command' ? 4 : 3);

function sum8(bytes: Uint8Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += bytes[i];
  return s & 0xff;
}

export function encodePacket(p: Packet): Uint8Array {
  const n = p.param.length;
  const out = new Uint8Array(12 + n);
  out.set(p.kind === 'command' ? [COMMAND_LEAD, 0x00, 0xfc, 8 + n] : [EVENT_LEAD, 0xff, 9 + n, 0x00]);
  out.set([...KEY, (p.dst << 4) | p.src, p.id, p.type, p.txn & 0xff, (p.txn >> 8) & 0xff], 4);
  out.set(p.param, 11);
  out[out.length - 1] = sum8(out, checksumStart(p.kind), out.length - 1);
  return out;
}

export function encodeCommand(c: Pick<Packet, 'dst' | 'id' | 'type' | 'txn' | 'param'>): Uint8Array {
  return encodePacket({ kind: 'command', src: Address.pc, ...c });
}

function packetLength(buf: Uint8Array): number | undefined {
  if (buf[0] === COMMAND_LEAD && buf.length >= 4) return buf[3] + 4;
  if (buf[0] === EVENT_LEAD && buf.length >= 3) return buf[2] + 3;
  return undefined;
}

export function decodePacket(bytes: Uint8Array): Packet | undefined {
  if (bytes.length < 12 || bytes.length !== packetLength(bytes)) return undefined;
  if (bytes[4] !== KEY[0] || bytes[5] !== KEY[1]) return undefined;
  const kind: PacketKind = bytes[0] === COMMAND_LEAD ? 'command' : 'event';
  if (sum8(bytes, checksumStart(kind), bytes.length - 1) !== bytes[bytes.length - 1]) return undefined;
  return {
    kind,
    dst: bytes[6] >> 4,
    src: bytes[6] & 0x0f,
    id: bytes[7],
    type: bytes[8],
    txn: bytes[9] | (bytes[10] << 8),
    param: bytes.slice(11, -1),
  };
}

export function toReportBodies(packet: Uint8Array): Uint8Array<ArrayBuffer>[] {
  const bodies: Uint8Array<ArrayBuffer>[] = [];
  for (let off = 0; off < packet.length; off += MAX_CHUNK) {
    const chunk = packet.subarray(off, off + MAX_CHUNK);
    const body = new Uint8Array(REPORT_BODY_LENGTH);
    body[0] = chunk.length;
    body.set(chunk, 1);
    bodies.push(body);
  }
  return bodies;
}

export function createReassembler(onPacket: (packet: Uint8Array) => void): (body: Uint8Array) => void {
  let buf = new Uint8Array(0);
  return (body) => {
    const n = Math.min(body[0] ?? 0, body.length - 1);
    const next = new Uint8Array(buf.length + n);
    next.set(buf);
    next.set(body.subarray(1, 1 + n), buf.length);
    buf = next;
    for (;;) {
      if (buf.length && buf[0] !== COMMAND_LEAD && buf[0] !== EVENT_LEAD) {
        buf = new Uint8Array(0);
        return;
      }
      const len = packetLength(buf);
      if (len === undefined || buf.length < len) return;
      onPacket(buf.slice(0, len));
      buf = buf.slice(len);
    }
  };
}
