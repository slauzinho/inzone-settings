"""Read-only Airoha RACE identification over the receiver's 0xFF13 HID collection.

Sends only RACE_GET_BUILD_VERSION (0x1E08) and RACE_READ_SDK_VERSION (0x0301), the
read-only identification commands from auracast-research/race-toolkit
(librace/constants.py, librace/transport.py USBHIDTransport). No storage, flash, RAM or
FOTA command is sent. Packets go to the local device (the receiver), not relayed.
"""
import struct
import sys
import time

import hid

COMMANDS = {"build_version": 0x1E08, "sdk_version": 0x0301}

info = next((d for d in hid.enumerate(0x054C) if d["usage_page"] == 0xFF13), None)
if not info:
	sys.exit("no 0xFF13 collection")
dev = hid.device()
dev.open_path(info["path"])
print(f"opened pid={info['product_id']:#06x} page=0xff13")


def read_report():
	r = bytes(dev.get_input_report(7, 62))
	n = struct.unpack("<H", r[1:3])[0] if len(r) >= 3 else 0
	return r, n


for name, cmd in COMMANDS.items():
	race = struct.pack("<BBHH", 0x05, 0x5A, 2, cmd)
	out = b"\x06" + struct.pack("<H", len(race)) + race
	print(f"TX {name:14} {out.hex(' ')}")
	dev.write(out)
	deadline = time.time() + 2
	got = b""
	while time.time() < deadline:
		r, n = read_report()
		if n and r[0] == 0x07:
			got += r[3 : 3 + n]
			print(f"RX report  {r[: 3 + n].hex(' ')}")
		elif got:
			break
		else:
			time.sleep(0.05)
	if got:
		head, typ, length, rid = struct.unpack("<BBHH", got[:6])
		payload = got[6 : 4 + length]
		print(f"   RACE head={head:#04x} type={typ:#04x} id={rid:#06x} payload={payload.hex(' ')} ascii={payload.decode('ascii', 'replace')!r}")
	else:
		print("   no answer")
dev.close()
