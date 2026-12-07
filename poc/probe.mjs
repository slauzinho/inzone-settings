// Hardware probe for INZONE receivers via node-hid. Same protocol.js as the browser page.
//
//   node poc/probe.mjs                      enumerate, GET every documented id, listen 10 s
//   node poc/probe.mjs --listen 60          also listen longer for unsolicited events
//   node poc/probe.mjs --get 0x21           GET one id
//   node poc/probe.mjs --roundtrip-sidetone the only write: read, change, read back, restore
//
// Never sends a SET other than the sidetone round trip, and never sends anything on a
// collection other than usage page 0xFF04.
import HID from 'node-hid';
import {
	SONY_VID, CONTROL_USAGE_PAGE, CONTROL_REPORT_ID, Type, Ids, idName, typeName, hex, hex1,
	encodeCommand, decodePacket, toReportBodies, createReassembler, describe,
} from './protocol.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);

const all = HID.devices().filter((d) => d.vendorId === SONY_VID);
if (!all.length) exit('no Sony HID device found');
for (const d of all) {
	console.log(`collection pid=0x${d.productId.toString(16).padStart(4, '0')} page=0x${d.usagePage.toString(16)} usage=0x${d.usage.toString(16)} if=${d.interface} "${d.product}"`);
}
const control = all.find((d) => d.usagePage === CONTROL_USAGE_PAGE);
if (!control) {
	exit('no 0xFF04 control collection. Receiver switch on OTHER? Only PC mode is expected to expose it.');
}

const dev = new HID.HID(control.path);
const pending = new Map(); // txn -> resolve
let txn = 0x10;
const t0 = Date.now();
const stamp = () => `+${((Date.now() - t0) / 1000).toFixed(2)}s`;

const feed = createReassembler((raw) => {
	const p = decodePacket(raw);
	if (p.error) return console.log(stamp(), 'RX ?', p.error, hex(raw));
	const decoded = describe[p.id] && p.param.length ? JSON.stringify(describe[p.id](p.param)) : '';
	console.log(stamp(), `RX ${typeName(p.type).padEnd(12)} ${idName(p.id).padEnd(26)} txn=${p.txn} param=[${hex(p.param)}] ${p.checksumOk ? '' : 'BAD-CHECKSUM '}${decoded}`);
	console.log(`         raw ${hex(raw)}`);
	pending.get(p.txn)?.(p);
});
dev.on('data', (buf) => {
	const b = Uint8Array.from(buf);
	// hidapi on macOS returns numbered reports with the id in byte 0.
	if (b[0] === CONTROL_REPORT_ID && b.length === 64) feed(b.subarray(1));
	else console.log(stamp(), `RX other report ${hex(b.subarray(0, 16))}`);
});
dev.on('error', (e) => console.log('hid error', e.message));

function send(id, type, param = []) {
	const t = txn++;
	const pkt = encodeCommand({ id, type, txn: t, param });
	console.log(stamp(), `TX ${typeName(type).padEnd(12)} ${idName(id).padEnd(26)} txn=${t} raw ${hex(pkt)}`);
	for (const body of toReportBodies(pkt)) dev.write([CONTROL_REPORT_ID, ...body]);
	return new Promise((resolve) => {
		const timer = setTimeout(() => { pending.delete(t); resolve(null); }, 1500);
		pending.set(t, (p) => { clearTimeout(timer); pending.delete(t); resolve(p); });
	});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (flag('--get')) {
	const id = parseInt(opt('--get'), 16);
	const r = await send(id, Type.get);
	if (!r) console.log(`no answer for 0x${hex1(id)}`);
} else if (flag('--roundtrip-sidetone')) {
	const before = await send(0x23, Type.get);
	if (!before) exit('sidetone GET unanswered; not writing');
	const [value, percent] = before.param;
	const target = value === 0 ? 3 : 0;
	console.log(`sidetone is ${value}; setting ${target}, then restoring ${value}`);
	await send(0x23, Type.set, [target, percent]);
	const mid = await send(0x23, Type.get);
	await send(0x23, Type.set, [value, percent]);
	const after = await send(0x23, Type.get);
	console.log(`RESULT read=${value} wrote=${target} readback=${mid?.param[0]} restored=${after?.param[0]}`);
} else {
	const results = [];
	for (const id of Object.keys(Ids).map(Number)) {
		const r = await send(id, Type.get);
		results.push(`${idName(id).padEnd(26)} ${r ? `[${hex(r.param)}]` : 'no answer'}`);
	}
	console.log('\nSUMMARY\n' + results.join('\n'));
}

const listen = Number(opt('--listen', flag('--get') || flag('--roundtrip-sidetone') ? 1 : 10));
console.log(`\nlistening ${listen}s for unsolicited events...`);
await sleep(listen * 1000);
dev.close();

function exit(msg) {
	console.log(msg);
	process.exit(0);
}
