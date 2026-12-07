// Sony INZONE vendor protocol over HID, as documented by openinzone (docs/PROTOCOL.md)
// and zoneout (SPECS.md). Pure functions, no I/O: runs in the browser and in Node.

export const SONY_VID = 0x054c;
export const CONTROL_USAGE_PAGE = 0xff04;
export const CONTROL_REPORT_ID = 0x02;
export const REPORT_LENGTH = 64; // including the report id byte
export const MAX_CHUNK = REPORT_LENGTH - 2;

export const Addr = { pc: 0x1, transmitter: 0x2, receiver: 0x4 };
export const Type = { get: 0x01, set: 0x02, ret: 0x10, notify: 0x20, notifyActive: 0xa0 };

// Ids from INZONE Hub's EVENT_ID enum, via openinzone src/OpenInzone.Core/Protocol/Enums.cs.
// `dst` is where a GET must go: link state lives on the transmitter (dongle).
export const Ids = {
	0x01: { name: 'ConnectStatus2Ghz', dst: Addr.transmitter },
	0x02: { name: 'ModelInfo' },
	0x03: { name: 'FirmwareVersion' },
	0x04: { name: 'BatteryInfo' },
	0x05: { name: 'HostSelectSwitch', dst: Addr.transmitter },
	0x06: { name: 'AllFunctionSettingsPart1' },
	0x07: { name: 'AllFunctionSettingsPart2' },
	0x08: { name: 'AllFunctionSettingsPart3' },
	0x09: { name: 'BootStatus', dst: Addr.transmitter },
	0x21: { name: 'HeadphoneVolume' },
	0x22: { name: 'GameChatBalance' },
	0x23: { name: 'Sidetone' },
	0x24: { name: 'Mic' },
	0x25: { name: 'Surround' },
	0x41: { name: 'AmbientSetting' },
	0x42: { name: 'NoiseCancellingToggle' },
	0x43: { name: 'NcStartupMode' },
	0x61: { name: 'BluetoothStatus' },
	0x62: { name: 'BluetoothSoundQuality' },
	0x63: { name: 'BluetoothStartupMode' },
	0x81: { name: 'AutoPowerOff' },
	0x82: { name: 'Led' },
	0x83: { name: 'VoicePromptLanguage' },
	0x84: { name: 'Guidance' },
	0x85: { name: 'ConnectionDestinationMode' },
	0x8e: { name: 'IncomingPermission' },
	0x8f: { name: 'MicAttachedStatus' },
};

export const idName = (id) => Ids[id]?.name ?? `0x${hex1(id)}`;
export const typeName = (t) => Object.keys(Type).find((k) => Type[k] === t) ?? `0x${hex1(t)}`;
export const hex1 = (b) => b.toString(16).padStart(2, '0');
export const hex = (bytes) => Array.from(bytes, hex1).join(' ');

function sum8(bytes, from, to) {
	let s = 0;
	for (let i = from; i < to; i++) s += bytes[i];
	return s & 0xff;
}

export function encodeCommand({ id, type, txn, param = [], dst = Ids[id]?.dst ?? Addr.receiver }) {
	const p = Uint8Array.from(param);
	const b = new Uint8Array(12 + p.length);
	b.set([0x01, 0x00, 0xfc, 8 + p.length, 0x96, 0xc3, (dst << 4) | Addr.pc, id, type, txn & 0xff, txn >> 8]);
	b.set(p, 11);
	b[b.length - 1] = sum8(b, 4, b.length - 1);
	return b;
}

// Total packet length from the first bytes of a packet, or null if not enough bytes yet.
export function packetLength(bytes) {
	if (bytes[0] === 0x01 && bytes.length >= 4) return bytes[3] + 4;
	if (bytes[0] === 0x04 && bytes.length >= 3) return bytes[2] + 3;
	return null;
}

export function decodePacket(bytes) {
	if (bytes.length < 12) return { error: 'short' };
	const kind = bytes[0] === 0x01 ? 'command' : bytes[0] === 0x04 ? 'event' : null;
	if (!kind) return { error: `unknown packet type 0x${hex1(bytes[0])}` };
	if (bytes[4] !== 0x96 || bytes[5] !== 0xc3) return { error: 'bad key id' };
	const headerLen = kind === 'command' ? 4 : 3;
	const checksumOk = sum8(bytes, headerLen, bytes.length - 1) === bytes[bytes.length - 1];
	return {
		kind,
		dst: bytes[6] >> 4,
		src: bytes[6] & 0x0f,
		id: bytes[7],
		type: bytes[8],
		txn: bytes[9] | (bytes[10] << 8),
		param: bytes.slice(11, bytes.length - 1),
		checksumOk,
	};
}

// Split a packet into HID report bodies. Each body excludes the report id
// (WebHID sendReport and node-hid both take it separately or as byte 0).
export function toReportBodies(packet) {
	const bodies = [];
	for (let off = 0; off < packet.length; off += MAX_CHUNK) {
		const chunk = packet.subarray(off, off + MAX_CHUNK);
		const body = new Uint8Array(REPORT_LENGTH - 1);
		body[0] = chunk.length;
		body.set(chunk, 1);
		bodies.push(body);
	}
	return bodies;
}

// Reassembles input report bodies ([len][payload...]) into whole packets.
export function createReassembler(onPacket) {
	let buf = new Uint8Array(0);
	return (body) => {
		const n = Math.min(body[0], body.length - 1);
		const next = new Uint8Array(buf.length + n);
		next.set(buf);
		next.set(body.subarray(1, 1 + n), buf.length);
		buf = next;
		for (;;) {
			const len = packetLength(buf);
			if (len === null) {
				if (buf.length && buf[0] !== 0x01 && buf[0] !== 0x04) buf = new Uint8Array(0); // resync
				return;
			}
			if (buf.length < len) return;
			onPacket(buf.slice(0, len));
			buf = buf.slice(len);
		}
	};
}

// Parameter decoders. Each cites where its layout comes from.
export const describe = {
	// openinzone PROTOCOL.md "Model info"
	0x02: (p) => ({ modelId: p[0], model: MODELS[p[0]] ?? 'unknown', destination: p[1], serial: p[2] | (p[3] << 8), colour: p[4], status: p[5] }),
	// openinzone: headsets report [status, percent]
	0x04: (p) => ({ status: p[0], percent: p[1] === 0xff ? null : p[1], rest: hex(p.slice(2)) }),
	0x21: (p) => ({ mute: p[0], volume: p[1], percent: p[2] }),
	0x22: (p) => ({ balance: p[0], note: '0 = all game, 100 = all chat' }),
	0x23: (p) => ({ sidetone: p[0], percent: p[1] }),
	0x24: (p) => ({ micMute: p[0], value: p[1], percent: p[2] }),
	0x41: (p) => ({ mode: ['off', 'noise cancelling', 'ambient'][p[0]] ?? p[0], ambientLevel: p[1], voiceFocus: p[3] }),
	0x81: (p) => ({ autoPowerOffMinutes: p[0] }),
};

export const MODELS = ['INZONE H9', 'INZONE H7', 'INZONE H3', 'INZONE H5', 'INZONE Buds', 'INZONE H9 II', 'INZONE E9', 'INZONE H6 Air'];
