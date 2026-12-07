// Sony MDR protocol framing (Bluetooth RFCOMM), per mos9527/SonyHeadphonesClient libmdr
// (include/mdr/Command.hpp, src/Command.cpp, include/mdr/Generated/ProtocolV2T1.hpp).
// Pure functions: no I/O.

export const MDR_UUID_V2 = '956c7b26-d49a-4ba8-b03f-b17d393cb6e2';
export const MDR_UUID_V1 = '96cc203e-5068-46ad-b32d-e316f5e069ba';

export const DataType = { data: 0x00, ack: 0x01, mdr: 0x0c, mdrNo2: 0x0e };

const START = 0x3e;
const END = 0x3c;
const ESC = 0x3d;

// Read-only GETs. Each is [command, inquiredType]. Ids from ProtocolV2T1.hpp.
export const Gets = {
	protocolInfo: [0x00, 0x00], // CONNECT_GET_PROTOCOL_INFO, FIXED_VALUE
	capabilityInfo: [0x02, 0x00], // CONNECT_GET_CAPABILITY_INFO
	modelName: [0x04, 0x01], // CONNECT_GET_DEVICE_INFO, MODEL_NAME
	firmware: [0x04, 0x02], // CONNECT_GET_DEVICE_INFO, FW_VERSION
	supportFunction: [0x06, 0x00], // CONNECT_GET_SUPPORT_FUNCTION
	eqCapability: [0x50, 0x00], // EQEBB_GET_CAPABILITY, PRESET_EQ
	eqStatus: [0x52, 0x00], // EQEBB_GET_STATUS, PRESET_EQ
	eqParam: [0x56, 0x00], // EQEBB_GET_PARAM, PRESET_EQ
};

const sum8 = (bytes) => bytes.reduce((s, b) => (s + b) & 0xff, 0);

export function pack(type, seq, data) {
	const n = data.length;
	const body = [type, seq, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...data];
	body.push(sum8(body));
	const out = [START];
	for (const b of body) {
		if (b === END || b === ESC || b === START) out.push(ESC, b - 0x10);
		else out.push(b);
	}
	out.push(END);
	return Uint8Array.from(out);
}

// Returns { type, seq, data, checksumOk } or { error }.
export function unpack(frame) {
	if (frame[0] !== START || frame[frame.length - 1] !== END) return { error: 'bad marker' };
	const body = [];
	for (let i = 1; i < frame.length - 1; i++) {
		if (frame[i] === ESC) body.push(frame[++i] + 0x10);
		else body.push(frame[i]);
	}
	if (body.length < 7) return { error: 'short' };
	const size = ((body[2] << 24) | (body[3] << 16) | (body[4] << 8) | body[5]) >>> 0;
	const data = Uint8Array.from(body.slice(6, body.length - 1));
	return {
		type: body[0],
		seq: body[1],
		data,
		checksumOk: sum8(body.slice(0, -1)) === body[body.length - 1] && size === data.length,
	};
}

// Splits a byte stream into frames on START..END.
export function createFramer(onFrame) {
	let buf = [];
	return (chunk) => {
		for (const b of chunk) {
			if (b === START) buf = [b];
			else if (buf.length) {
				buf.push(b);
				if (b === END) {
					onFrame(Uint8Array.from(buf));
					buf = [];
				}
			}
		}
	};
}
