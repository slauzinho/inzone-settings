# INZONE H9 II browser control: investigation

Investigation dated 2026-12-07. Hardware: one INZONE H9 II with its USB receiver, on macOS with Chrome 158.

## The answer

**Settings: yes.** A browser page can read and change the H9 II's settings through the USB receiver, with no Sony software and no native code. This page did so over WebHID in Chrome on this hardware: battery, volume, game/chat balance, sidetone, NC and ambient, Bluetooth state, auto power-off, voice guidance and firmware, and a sidetone write that was read back and restored. The receiver switch must be on **PC**. On **OTHER** the receiver exposes no settings channel.

**Equalizer through the receiver: no, with what is known today.** The H9 II has two EQs. Neither can be changed through the receiver:

- On **PC**, the EQ is INZONE Hub's. It runs on the computer inside Sony's Windows audio driver (APO) and never reaches the headset. The receiver's command set has no EQ command.
- On **OTHER**, the EQ is stored in the headset and survives power cycles. Sony writes it only from Sound Connect, over Bluetooth. Nobody has published a way to write it through the receiver.

A browser can probably write the stored headset EQ over **Bluetooth**, using Web Serial over RFCOMM in desktop Chrome 117+. This is a one-time setup step. After it, the EQ applies on the receiver in OTHER mode, including on a PS5, with Bluetooth off. It is untested, because the owner does not want a Bluetooth connection.

So a "fully functional" INZONE Hub replacement that writes the headset EQ through the receiver alone is not possible with current knowledge. Everything else is.

## What was done

1. Read the source of zoneout, openinzone, HeadsetControl's H9 II driver, linzone-hub, inzone-linux, mos9527/SonyHeadphonesClient and ERNW's race-toolkit. Also read Sony's H9 II help guide.
2. Read the receiver's USB and HID descriptors from the macOS IORegistry in both switch positions.
3. Wrote one pure protocol module ([poc/protocol.js](poc/protocol.js)) and checked it against bytes published by two independent projects ([poc/protocol.test.mjs](poc/protocol.test.mjs)).
4. Ran it on the hardware from Node ([poc/probe.mjs](poc/probe.mjs)) and from Chrome over WebHID ([poc/index.html](poc/index.html)). Both returned identical bytes.
5. Sent two read-only Airoha RACE version queries ([tools/race_version.py](tools/race_version.py)) to identify the receiver chip in OTHER mode.
6. Wrote a Bluetooth MDR probe for the headset EQ ([poc/mdr.html](poc/mdr.html), [poc/mdr.js](poc/mdr.js)). It has not been run.

Raw output from every hardware run is in [evidence/](evidence/).

## Findings

### The switch changes the USB device

| | OTHER | PC |
|---|---|---|
| Product ID | `0x0FA9` | `0x0FA8` |
| Audio devices on macOS | one output, one input | "Game" and "Chat" outputs, one input |
| HID collections | `0xFF13`, consumer, telephony | `0xFF13`, consumer, `0xFF04`, telephony |
| Settings channel | none | `0xFF04`, report `0x02` |
| Button and wheel events to host | none observed in 120 s of use | NTFY events (zoneout) |
| EQ in effect | headset EQ (Sound Connect) | INZONE Hub EQ on Windows only (help guide p. 82) |

On a Mac in PC mode, no EQ applies at all, because INZONE Hub's EQ needs Sony's Windows driver. This follows from the help guide's table and was not tested by ear.

### The settings protocol is Sony's own HCI-like format

Every packet has the key `96 C3`, address nibbles, an event id, GET, SET, RET or NTFY, a 16-bit transaction id and an 8-bit sum. A SET is answered with NTFY. INZONE Hub's own `EVENT_ID` enum, recovered by openinzone, names every id. Three ids (`0x06`-`0x08`) return every setting in one pass, with `0xFF` marking absent settings. A client can read the model's capabilities without a per-model table. See [PROTOCOL.md](PROTOCOL.md).

One difference from earlier documentation: on the H9 II, auto power-off is 2 bytes (`05 05`), where openinzone documents 1 byte on the H9.

### The `0xFF13` collection is Airoha RACE

The receiver is an Airoha AB157x running "IoT_SDK_for_BT_Audio_V5.1.0", build of 2025-10-21. That chip family is in ERNW's 2025 RACE disclosure (CVE-2025-20700 to 20702). RACE is a factory protocol with commands for flash, RAM, NVDM and firmware update. Any web page the user grants WebHID access to this device can reach it. A production app must never send RACE commands it has not identified, and should warn its users about this.

### Where the EQ lives

- INZONE Hub's EQ: in `SoundProfile.json` and an APO YAML file on Windows. Sony's `inzonevirtualizer.dll` applies it (openinzone, inzone-linux). Sony's FAQ says it "is stored in the computer".
- Headset EQ: in the headset. Help guide p. 82 says "The equalizer settings registered in 'Sound Connect' app are stored in the main unit and remain valid even when Bluetooth is not connected."
- INZONE Hub for Web ([inzone-hub-for-web.sony.net](https://inzone-hub-for-web.sony.net/)) uses WebHID, but only for Sony's INZONE keyboard and mouse (PIDs 4014-4016). Its bundle has no headset code.

### Browser APIs

- WebHID works on Chrome and Edge. Chrome exposed all four collections, including the vendor pages. Nothing on this device is blocklisted.
- Web Serial over Bluetooth (Chrome 117+ desktop) is the only browser route to the headset EQ.
- Web Bluetooth only speaks GATT. WebUSB cannot claim a HID interface the OS already drives.
- Firefox and Safari have no WebHID. A browser-only app is limited to Chromium browsers.

## Challenged assumptions

- **"zoneout's SPECS.md matches my receiver."** Only on PC. The PID it names (`0x0FA8`) is the PC-mode PID. On OTHER, the protocol does not exist.
- **"zoneout uses feature reports."** Its SPECS.md says so, but its code writes and reads interrupt reports. The descriptor has no feature reports.
- **"INZONE Hub uses a separate EQ in PC mode, so it must store an EQ in the headset."** It does not. It is host-side DSP.
- **"Without Bluetooth."** The only documented write path for the stored EQ is Bluetooth. Requiring "no Bluetooth" rules out the main EQ goal.
- **"OTHER is the mode to target."** OTHER is where the stored EQ applies, but it has no control channel. An app needs PC for settings and Bluetooth for the stored EQ.

## Unresolved questions

1. Is the headset EQ also applied in PC mode? Test: set an extreme EQ in Sound Connect, then compare by ear on PC and on OTHER.
2. The H9 II's EQ band count, step range and preset list. Test: run [poc/mdr.html](poc/mdr.html) once with the headset paired over Bluetooth.
3. Does `EQEBB_SET_PARAM` over Web Serial persist? Test: write a preset, power-cycle the headset, read it back over Bluetooth, and listen on OTHER.
4. Can the receiver relay RACE to the headset, and does any RACE command reach the EQ? This needs Airoha's relay command IDs from a documented source, or a capture of Sony software that uses them. Sony's software is not known to do this.
5. Do sidetone, volume and balance survive a power cycle?
6. The second byte of auto power-off (`05 05`), the meaning of `0x42` (`01 01 01`), and the trailing `00` in part 3.
7. The decoding of the firmware version bytes, and how they compare with Sound Connect's display.
8. Windows and Linux behaviour. The protocol is the same; access rules differ (Linux needs a udev rule).

## Sources

Projects read at source level:

- [marcinjakubowski/zoneout](https://github.com/marcinjakubowski/zoneout), MIT. H9 II and Buds, Python.
- [penguinwokrs/openinzone](https://github.com/penguinwokrs/openinzone), GPL-3.0. Decompiled INZONE Hub's command set. Buds and H9.
- [Sapd/HeadsetControl](https://github.com/Sapd/HeadsetControl), GPL-3.0. `lib/devices/sony_inzone_h9_ii.hpp`, merged in PR #569.
- [RobotRoss/linzone-hub](https://github.com/RobotRoss/linzone-hub), MIT. PID table, Airoha RACE framing.
- [TomoriLab/inzone-linux](https://github.com/TomoriLab/inzone-linux). Linux control and analysis of the EQ DLL.
- [mos9527/SonyHeadphonesClient](https://github.com/mos9527/SonyHeadphonesClient), MIT. `libmdr`, the Bluetooth MDR protocol.
- [auracast-research/race-toolkit](https://github.com/auracast-research/race-toolkit). RACE over USB HID. No license file.

Documents:

- Sony INZONE H9 II help guide: [web](https://helpguide.sony.net/mdr/2987/v1/en/contents/TP1002014131.html), [PDF](https://helpguide.sony.net/mdr/2987/v1/en/print.pdf). EQ matrix on pp. 7 and 82.
- [ERNW white paper 74](https://static.ernw.de/whitepaper/ERNW_White_Paper_74_1.0.pdf) and [full disclosure post](https://insinuator.net/2025/12/bluetooth-headphone-jacking-full-disclosure-of-airoha-race-vulnerabilities/) on Airoha RACE.
- [Chrome: Serial over Bluetooth on the web](https://developer.chrome.com/blog/serial-over-bluetooth) (Chrome 117).
- [Chrome: WebHID](https://developer.chrome.com/docs/capabilities/hid).

## Recommended next steps

1. Decide the EQ question with the owner. The options are in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md#equalizer-decision).
2. Round-trip each remaining SET once on this headset: volume, balance, NC and ambient, auto power-off, voice guidance, power-on modes.
3. Test persistence across a power cycle.
4. If the owner allows a single Bluetooth pairing, run [poc/mdr.html](poc/mdr.html). That one run answers unresolved questions 2 and 3.
