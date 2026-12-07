// node --test poc/mdr.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, createFramer, DataType, Gets } from './mdr.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

test('GET_PROTOCOL_INFO is the init packet other Sony clients send', () => {
	// 3e 0c 00 00000002 00 00 0e 3c: type 0x0c, seq 0, size 2, checksum 0x0c+0x02 = 0x0e
	assert.equal(hex(pack(DataType.mdr, 0, Gets.protocolInfo)), '3e 0c 00 00 00 00 02 00 00 0e 3c');
});

test('escapes 0x3c, 0x3d and 0x3e and round-trips', () => {
	const data = [0x3c, 0x3d, 0x3e, 0x01];
	const frame = pack(DataType.mdr, 1, data);
	assert.ok(!frame.slice(1, -1).some((b) => b === 0x3c || b === 0x3e));
	const r = unpack(frame);
	assert.deepEqual([r.type, r.seq, Array.from(r.data), r.checksumOk], [DataType.mdr, 1, data, true]);
});

test('framer splits a stream with two frames and noise', () => {
	const a = pack(DataType.ack, 1, []);
	const b = pack(DataType.mdr, 0, [0x01, 0x00]);
	const out = [];
	const feed = createFramer((f) => out.push(hex(f)));
	feed([0x99, ...a.slice(0, 3)]);
	feed([...a.slice(3), ...b]);
	assert.deepEqual(out, [hex(a), hex(b)]);
});
