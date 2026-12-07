// node --test poc/protocol.test.mjs
// Vectors are bytes published by openinzone (docs/PROTOCOL.md "Worked example")
// and zoneout (src/zoneout/device.py _get_report), not values derived from this code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeCommand, decodePacket, toReportBodies, createReassembler, hex, Type } from './protocol.js';

const bytes = (s) => Uint8Array.from(s.trim().split(/\s+/), (h) => parseInt(h, 16));

test('GET balance matches openinzone', () => {
	assert.equal(hex(encodeCommand({ id: 0x22, type: Type.get, txn: 1 })), '01 00 fc 08 96 c3 41 22 01 01 00 be');
});

test('SET balance 30 matches openinzone', () => {
	assert.equal(hex(encodeCommand({ id: 0x22, type: Type.set, txn: 0x65, param: [30] })), '01 00 fc 09 96 c3 41 22 02 65 00 1e 41');
});

test('GET audio status (0x06) matches zoneout report framing', () => {
	const [body] = toReportBodies(encodeCommand({ id: 0x06, type: Type.get, txn: 1 }));
	// zoneout writes: 02 0C 01 00 FC 08 96 C3 41 06 01 01 00 (0x06+0x9C)
	assert.equal(hex(body.subarray(0, 13)), '0c 01 00 fc 08 96 c3 41 06 01 01 00 a2');
	assert.equal(body.length, 63);
});

test('decodes openinzone RET and NTFY events', () => {
	const ret = decodePacket(bytes('04 FF 0A 00 96 C3 14 22 10 01 00 32 D2'));
	assert.deepEqual([ret.kind, ret.id, ret.type, ret.txn, ret.param[0], ret.checksumOk], ['event', 0x22, Type.ret, 1, 50, true]);
	const ntfy = decodePacket(bytes('04 FF 0A 00 96 C3 14 22 20 65 00 1E 32'));
	assert.deepEqual([ntfy.type, ntfy.txn, ntfy.param[0], ntfy.checksumOk], [Type.notify, 0x65, 30, true]);
});

test('reassembles a packet split across two reports', () => {
	const out = [];
	const feed = createReassembler((p) => out.push(hex(p)));
	const pkt = bytes('04 FF 0A 00 96 C3 14 22 10 01 00 32 D2');
	feed(Uint8Array.from([5, ...pkt.subarray(0, 5)]));
	feed(Uint8Array.from([8, ...pkt.subarray(5), 0, 0]));
	assert.deepEqual(out, ['04 ff 0a 00 96 c3 14 22 10 01 00 32 d2']);
});
