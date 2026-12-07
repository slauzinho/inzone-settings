"""Passive listener: prints every input report from the INZONE receiver. Sends nothing.

usage: python listen.py [seconds] [pid_hex]
"""
import sys
import time

import hid

VID = 0x054C
seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 30
pid = int(sys.argv[2], 16) if len(sys.argv) > 2 else None

infos = [d for d in hid.enumerate(VID) if pid is None or d["product_id"] == pid]
if not infos:
	sys.exit("no Sony HID device found")
for d in infos:
	print(f"found pid={d['product_id']:#06x} page={d['usage_page']:#06x} usage={d['usage']:#04x} if={d['interface_number']}")

dev = hid.device()
dev.open_path(infos[0]["path"])
dev.set_nonblocking(False)
print(f"listening {seconds:.0f}s on {infos[0]['path']!r}")
end = time.time() + seconds
while time.time() < end:
	data = dev.read(128, timeout_ms=250)
	if data:
		print(f"{time.strftime('%H:%M:%S')} id={data[0]:#04x} len={len(data)} {bytes(data).hex(' ')}", flush=True)
dev.close()
