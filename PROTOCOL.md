# INZONE H9 II receiver protocol

Reference for the USB receiver of the Sony INZONE H9 II. Each fact carries a label:

- **HW**: observed on the hardware in this repo's [evidence/](evidence/) folder, 2026-12-07, macOS, Chrome 158.
- **SRC**: read in another project's source code or Sony's documentation. The source is named.
- **INF**: inferred from the above. Not observed.

The headset serial in every capture is replaced with `3333333`. Its digits have the same sum as the real serial's, so every packet checksum stays valid. A Bluetooth address and a macOS registry ID are masked as `XX` and `<redacted>`.

## Device identifiers

The receiver has a physical switch with two positions, PC and OTHER. The position changes the USB product ID and the interfaces.

| Switch | VID | PID | Label | What it exposes |
|---|---|---|---|---|
| OTHER | `0x054C` | `0x0FA9` | HW | 1 audio control interface, 2 audio streaming interfaces, 1 HID interface. macOS sees one stereo output and one mono input. |
| PC | `0x054C` | `0x0FA8` | HW | Separate Game and Chat audio devices, and HID interface 5 with a `0xFF04` control collection. HeadsetControl, zoneout and openinzone target the same IDs. |

linzone-hub's table, taken from INZONE Hub, lists `0x0FA9` as the H9 II's "PS5 (mobile)" variant (SRC, `docs/INZONE_Hub_Technical_Reference.md`).

## HID descriptor, switch on OTHER (HW)

macOS reports one HID interface with three top-level collections. Raw descriptor in [evidence/2026-12-07-other-mode-hid.txt](evidence/2026-12-07-other-mode-hid.txt).

| Usage page | Usage | Report ID | Direction | Size | Purpose |
|---|---|---|---|---|---|
| `0xFF13` | `0x01` | `0x06` | output | 61 bytes | Airoha RACE, host to receiver |
| `0xFF13` | `0x01` | `0x07` | input | 61 bytes | Airoha RACE, receiver to host |
| `0x000C` consumer | `0x01` | `0x0C` | input | 1 byte | volume up and down, mute, play/pause, next, previous |
| `0x000B` telephony | `0x05` | `0x05` | input | 1 byte | hook switch, phone mute, flash, redial, button 1 |
| `0x000B` telephony | `0x05` | `0x05` | output | 1 byte | LEDs: off-hook, mute, ring, hold, microphone, on-line |

There are no feature reports (`MaxFeatureReportSize = 1`).

A passive listen of 120 seconds, during which the volume wheel, the microphone button and the NC/AMB button were used, received zero input reports on all three collections (HW). On OTHER, the headset handles its own controls and tells the host nothing.

## HID descriptor, switch on PC (HW)

With the switch on PC, the receiver re-enumerates as PID `0x0FA8`. macOS then shows two audio devices, "INZONE H9 II - Game" and "INZONE H9 II - Chat", and HID interface 5 has four collections. Chrome 158 exposes all four to WebHID:

| Usage page | Reports |
|---|---|
| `0xFF13` | in `0x07` 61 B, out `0x06` 61 B (Airoha RACE) |
| `0x000C` | in `0x0C` 1 B |
| `0xFF04` | in `0x02` 63 B, out `0x02` 63 B (control channel) |
| `0x000B` | in `0x05` 1 B, out `0x05` 1 B |

## Control protocol, switch on PC (HW)

This is the protocol that every open-source H9 II tool uses. Its encoder in [poc/protocol.js](poc/protocol.js) matches bytes published by openinzone and zoneout ([poc/protocol.test.mjs](poc/protocol.test.mjs)). On 2026-12-07 it ran on this receiver from Node ([evidence/2026-12-07-pc-mode-probe.txt](evidence/2026-12-07-pc-mode-probe.txt)) and from Chrome over WebHID ([evidence/2026-12-07-pc-mode-webhid-chrome158.txt](evidence/2026-12-07-pc-mode-webhid-chrome158.txt)), with byte-identical replies. Node and Chrome held the device open at the same time without conflict.

### Report framing

Output and input report ID `0x02`, 64 bytes including the ID:

```
[0]      0x02            report id
[1]      n               payload bytes in this report (max 62)
[2..n+1] payload         one packet or a piece of one
         zero padding
```

A longer packet continues in the next report. In WebHID, `sendReport(0x02, body)` takes the 63 bytes after the ID, and `inputreport` events deliver the same 63 bytes.

### Packet

Command, host to device:

```
[0]      0x01             packet type: command
[1..2]   0x00 0xFC        opcode 0xFC00, little endian
[3]      8 + len(param)
[4..5]   0x96 0xC3        Sony key id
[6]      dst << 4 | src   addresses: 1 PC, 2 transmitter (receiver), 4 headset
[7]      event id
[8]      event type       0x01 GET, 0x02 SET
[9..10]  transaction id, little endian
[11..]   param
[last]   checksum = sum(bytes[4 .. last-1]) & 0xFF
```

Event, device to host. The layout matches from byte 4 on:

```
[0] 0x04   [1] 0xFF   [2] 9 + len(param)   [3] 0x00
[4..]      as above. Event types: 0x10 RET (reply to GET), 0x20 NTFY (reply to SET and unsolicited change)
[last]     checksum = sum(bytes[3 .. last-1]) & 0xFF
```

### Annotated examples (SRC, openinzone `docs/PROTOCOL.md`)

```
GET game/chat balance
01 00 FC 08 96 C3 41 22 01 01 00 BE
|  |---| |  |---| |  |  |  |---| checksum
|  op    len key  |  |  GET txn=1
cmd               |  id 0x22 balance
                  dst 4 (headset), src 1 (PC)

RET balance = 50
04 FF 0A 00 96 C3 14 22 10 01 00 32 D2
                  |     |        param 0x32 = 50
                  dst 1, src 4   RET

SET balance = 30, reply is NTFY with the same txn
01 00 FC 09 96 C3 41 22 02 65 00 1E 41
04 FF 0A 00 96 C3 14 22 20 65 00 1E 32
```

### Replies from this H9 II (HW)

Every GET below went to the headset (`dst 4`), except where the line says it went to the transmitter (`dst 2`). A missing reply means nothing came back within 1.5 s.

| ID | Reply param | Decoded |
|---|---|---|
| `0x01` (dst 2) | `01` | 2.4 GHz link up (INF) |
| `0x02` | `05 01 FF FF FF 00 "3333333" 00 "3333333" 00 ... 01 FF` | model id 5 = INZONE H9 II. Serial strings start at byte 6. |
| `0x03` | `01 01 00 00 01 01 00 00` | two 4-byte versions, each 1.1.0.0 (INF: headset and receiver) |
| `0x04` | `00 24` | status 0, battery 36 % |
| `0x05` (dst 2) | `00` | host select. Meaning unknown. |
| `0x06` | `05 00 24 00 14 FF 14 04 FF` | model 5, battery `00 24`, volume `00 14 FF`, balance `14`, sidetone `04 FF` |
| `0x07` | `00 FF FF 02 14 FF 00 01 01 01` | mic `00 FF FF`, ambient `02 14 FF 00`, NC toggle `01 01 01` |
| `0x08` | `00 00 03 FF 02 05 05 FF 00 01 FF 00` | NC power-on `00`, Bluetooth `00 03 FF 02`, auto-off `05 05`, LED `FF`, language `00`, guidance `01`, destination `FF`, then one unexplained `00` |
| `0x09` (dst 2) | `00` | boot status |
| `0x21` | `00 14 FF` | not muted, volume 20 of 30 |
| `0x22` | `14` | balance 20 |
| `0x23` | `04 FF` | sidetone 4 of 10 |
| `0x24` | `00 FF FF` | mic not muted |
| `0x41` | `02 14 FF 00` | ambient sound, level 20, voice focus off |
| `0x42` | `01 01 01` | NC button cycle setting. Layout undocumented. |
| `0x43` | `00` | power-on mode: off |
| `0x61` | `00 03` | Bluetooth off, connection n/a |
| `0x63` | `02` | Bluetooth at power-on: remember last |
| `0x81` | `05 05` | 5 minutes. **2 bytes on the H9 II**; openinzone documents 1 byte on the H9. Meaning of the second byte unknown. |
| `0x83` | `00` | English |
| `0x84` | `01` | voice guidance on |
| `0x8F` | `00` | mic attached |
| `0x25`, `0x62`, `0x82`, `0x85`, `0x8E` | none | not on this model |

### Write round trip (HW, [evidence/2026-12-07-pc-mode-sidetone-roundtrip.txt](evidence/2026-12-07-pc-mode-sidetone-roundtrip.txt))

```
TX 01 00 FC 08 96 C3 41 23 01 10 00 CE         GET sidetone
RX ret  param 04 FF                            4
TX 01 00 FC 0A 96 C3 41 23 02 11 00 00 FF CF   SET sidetone 0, percent byte echoed
RX notify txn 17 param 00 FF                   a SET is answered with NTFY
TX GET -> RX ret 00 FF                         read back 0
TX 01 00 FC 0A 96 C3 41 23 02 13 00 04 FF D5   SET sidetone 4
RX notify 04 FF, then GET -> ret 04 FF         restored
```

### Event IDs

From the `EVENT_ID` enum in INZONE Hub's own DLL, via openinzone `src/OpenInzone.Core/Protocol/Enums.cs`. "Seen on" names the model where another project observed the reply. The table above holds this receiver's own replies.

| ID | Name | Param | Seen on |
|---|---|---|---|
| `0x01` | link status | addressed to the transmitter | Buds, H9 |
| `0x02` | model info | `[modelId, dest, serial lo, serial hi, colour, status, ...]`, model id 5 = H9 II | Buds |
| `0x03` | firmware version | layout undocumented | not decoded |
| `0x04` | battery | headsets: `[status, percent]` | H9 II (zoneout), H9 |
| `0x06`-`0x08` | all settings, parts 1 to 3 | every setting in id order, `0xFF` where absent | Buds, H9 |
| `0x21` | headphone volume | `[mute, 0-30, percent]` | H9 II (zoneout). Level written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). A SET's `0x20` NTFY echoes the request bytes; a written mute is echoed and never applied ([evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| `0x22` | game/chat balance | `[0-100]`, 0 all game, 100 all chat | H9 II (zoneout), written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| `0x23` | sidetone | `[0-10, percent]` | H9 II (zoneout), written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| `0x24` | microphone | `[mute, value, percent]`. The H9 II reports mute but does not accept a written mute (openinzone issue #19). | H9 II |
| `0x41` | NC and ambient | `[mode 0 off / 1 NC / 2 ambient, level 1-20, 0xFF, voice focus]` | H9 II (zoneout), written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). Applies ~250 ms after the SET, then an `0xA0` NTFY carries the new value; a GET before it reads the old one ([evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| `0x43` | NC mode at power-on | `[0 off, 1 NC, 2 ambient, 3 last]` | H9 II (zoneout), written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| `0x61` | Bluetooth status | `[enabled, connected]` | H9 II (zoneout) |
| `0x63` | Bluetooth at power-on | `[0 off, 1 on, 2 last]` | H9 II (zoneout), written here ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| `0x81` | auto power off | `[minutes]`, 0 = never | H9 II (zoneout), H9. The H9 II stores `[minutes, minutes]` and accepts 0, 5, 10, 15, 30, 60, 180; after 0 the second byte keeps the last non-zero value. Applies after an `0xA0` NTFY ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt), [evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| `0x83` | voice guide language | `[0 English, 1 Japanese, 2 Chinese]` | H9 II (zoneout), written here; an `0xA0` NTFY follows ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| `0x84` | voice guidance | `[0 off, 1 on]` | H9 II (zoneout), written here; applies after an `0xA0` NTFY ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt), [evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)) |
| `0x8F` | mic attached | `[0 attached, 1 detached]` | H9 II (zoneout) |

**No equalizer ID exists in this list.** INZONE Hub's EQ runs on the PC and never reaches the headset (see the EQ section).

zoneout numbers bytes from the start of the report, so its offsets are two higher than the packet offsets here. Its per-command checksum constants equal the general checksum rule above (openinzone `docs/PROTOCOL.md`, "Reading zoneout's tables").

## Airoha RACE, collection `0xFF13`

Present in both switch positions (HW). The receiver uses an Airoha AB157x chip (HW).

### Framing (SRC, auracast-research/race-toolkit `librace/transport.py`; matches HW)

```
host to receiver, output report 0x06:   06 [len u16 LE] [RACE packet]
receiver to host, input report 0x07:    07 [len u16 LE] [RACE packet or a piece of one]
```

race-toolkit reads replies with `GET_REPORT` on input report 7. An empty report (`07 00 00`, or `07 01 00 00` as observed) ends a reply.

### RACE packet (SRC, race-toolkit `librace/packets.py`)

```
[0]    head    0x05 (0x15 for firmware update)
[1]    type    0x5A request, 0x5B response, 0x5C command without response, 0x5D indication
[2..3] length  u16 LE, counts the id and the payload
[4..5] id      u16 LE
[6..]  payload
```

### Observed exchanges (HW, [evidence/2026-12-07-other-mode-race-version.txt](evidence/2026-12-07-other-mode-race-version.txt))

```
TX 06 06 00 | 05 5A 02 00 08 1E                   RACE_GET_BUILD_VERSION (0x1E08)
RX 07 3B 00 | 05 5B 73 00 08 1E 00 "ab157x_evk" ...
             "IoT_SDK_for_BT_Audio_V5.1.0.AB157x_c138sp_4" ... "2025/10/21 15:13:54 GMT +08:00"

TX 06 06 00 | 05 5A 02 00 01 03                   RACE_READ_SDK_VERSION (0x0301)
RX 07 33 00 | 05 5B 2F 00 01 03 2C "IoT_SDK_for_BT_Audio_V5.1.0.AB157x_c138sp_4" 00
```

On the first run, before the reply, the receiver sent a backlog of unsolicited packets:

```
05 5C 03 00 80 2C 01          type 0x5C, id 0x2C80, param 01 (or 03)
05 5D 0E 00 B1 2C 00 02 01 01 XX XX XX XX XX XX 80 01
                              indication 0x2CB1. The 6 bytes DE..E4 look like a Bluetooth address (INF).
```

Their meaning is unknown.

### Commands deliberately not sent

RACE also exposes flash page program and erase (`0x0402`, `0x0404`), RAM write (`0x1681`), NVDM writes and firmware update (`0x1Cxx`). ERNW's research documents these as factory debug commands (CVE-2025-20700 to 20702). No public source documents a Sony EQ command, or Airoha's relay command IDs, so nothing beyond the two version reads was sent.

## Bluetooth MDR protocol (SRC, implemented in [poc/mdr.js](poc/mdr.js), not yet run on hardware)

Sony's app protocol over Bluetooth Classic RFCOMM. This is the only documented path that Sony uses to write the headset's stored EQ. Source: mos9527/SonyHeadphonesClient `libmdr`.

- Service UUIDs: `956C7B26-D49A-4BA8-B03F-B17D393CB6E2` (v2) and `96CC203E-5068-46AD-B32D-E316F5E069BA` (v1).
- Frame: `3E [type] [seq] [size u32 BE] [data] [sum8 of type..data] 3C`. The bytes `3C`, `3D` and `3E` inside are escaped as `3D 2C`, `3D 2D` and `3D 2E`.
- Types: `0x0C` MDR data, `0x01` ACK. Acknowledge each data frame with an ACK whose seq is `1 - seq`.
- Init: `3E 0C 00 00 00 00 02 00 00 0E 3C` (`CONNECT_GET_PROTOCOL_INFO`).
- EQ: `0x50` GET_CAPABILITY, `0x52` GET_STATUS, `0x56` GET_PARAM, `0x58` SET_PARAM, `0x59` NTFY_PARAM. The band count and step range come from the capability reply. The H9 II's values are unknown.
