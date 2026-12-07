# Feasibility by feature

This page answers one question per feature: can a browser page read, change and persist it through the H9 II's USB receiver?

## Evidence levels

- **Verified here**: run against this headset and receiver on 2026-12-07, from Chrome 158 over WebHID and from Node. The raw output is in [evidence/](evidence/).
- **Verified elsewhere**: another project observed it on an H9 II over the receiver. That project is named.
- **Documented**: Sony's help guide or INZONE Hub's own command list says so. No reply has been seen from an H9 II.
- **Theoretical**: follows from the above. Nobody has observed it.
- **Unknown**: no evidence either way.

Two facts shape the whole table:

1. With the switch on **OTHER** (PID `0x0FA9`), the receiver has no settings channel. Verified here. Every settings row below needs the switch on **PC** (PID `0x0FA8`).
2. The headset has two EQs, and the switch picks one (help guide p. 82). On PC, the receiver uses INZONE Hub's EQ, which runs on the computer. On OTHER, it uses the EQ stored in the headset, which only Sound Connect can write, over Bluetooth.

## Settings over the receiver (switch on PC, `0xFF04`, WebHID)

| Feature | Read | Change | Persists in headset | Evidence |
|---|---|---|---|---|
| Battery percentage | **yes** | n/a | n/a | Verified here: `0x04` returned 36 % |
| Charging status | likely | n/a | n/a | Verified here: status byte `00` while not charging. Verified elsewhere: zoneout reads a charging flag. The value while charging was not tested here. |
| Firmware version | **yes, raw** | no | n/a | Verified here: `0x03` returned `01 01 00 00 01 01 00 00`. Reading it as two 1.1.0.0 versions is an inference. |
| 2.4 GHz link status | **yes** | n/a | n/a | Verified here: `0x01` to the transmitter returned `01` |
| Bluetooth on/off and connected | **yes** | unknown | unknown | Verified here: `0x61` returned `00 03`. No documented write. |
| Bluetooth at power-on | **yes** | **yes** | yes | Verified here: read `0x63` = `02`. Wrote off and on, read back, restored ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). |
| Noise cancelling and ambient mode | **yes** | **yes** | until power-off | Verified here: wrote off, NC and ambient, read back, restored ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). The change applies about 250 ms after the SET and is announced by an `0xA0` event ([evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| Ambient level and voice focus | **yes** | **yes** | yes, per help guide | Verified here: wrote level 10 and voice focus on, read back, restored ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| NC mode at power-on | **yes** | **yes** | yes | Verified here: wrote all four values, read back, restored ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| Microphone mute status | **yes** | **no** | n/a | Verified here: read `0x24`. Verified elsewhere: the H9 II ignores a written mute (openinzone #19). |
| Microphone gain | no | no | n/a | Verified elsewhere: INZONE Hub's slider sets the Windows capture volume, not a HID command (openinzone). A browser cannot set OS input volume. |
| Sidetone | **yes** | **yes** | unknown | Verified here: wrote 0, read back 0, restored 4 (also [evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| Game/chat balance | **yes** | **yes** | unknown | Verified here: wrote 50, read back, restored 20 ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)) |
| Headset volume | **yes** | **yes**, level only | unknown | Verified here: wrote level 10, read back, restored 20 ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). A written mute byte is echoed but never applied ([evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| Auto power-off | **yes** | **yes** | yes | Verified here: wrote 0, 10, 15, 30, 60 and 180 minutes, read back, restored 5 ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). The device stores `[minutes, minutes]`; after 0 (never) the second byte keeps the last non-zero value. |
| Voice guidance and language | **yes** | **yes** | yes | Verified here: wrote Japanese, Chinese and guidance off, read back, restored ([evidence/2026-12-07-sdk-hw-roundtrip.txt](evidence/2026-12-07-sdk-hw-roundtrip.txt)). Guidance applies after an `0xA0` event. Language reads back the new value on the GET right after the SET, and an `0xA0` follows ([evidence/2026-12-07-sdk-write-settle-probe.txt](evidence/2026-12-07-sdk-write-settle-probe.txt)). |
| Live change events | **yes** | n/a | n/a | Verified here: each SET was answered by an NTFY event. Verified elsewhere: zoneout receives NTFY on button and wheel use. |
| All settings in 3 reads | **yes** | n/a | n/a | Verified here: `0x06`-`0x08` returned every setting in id order |

"Theoretical" in the Change column means another project wrote the setting on an H9 II with these exact bytes, and the sidetone write proved this receiver accepts SETs. Each still needs one round trip before it ships.

## Settings over the receiver (switch on OTHER)

| Feature | Status | Evidence |
|---|---|---|
| Any setting above | **not available** | Verified here: there is no `0xFF04` collection, and controls produce no reports |
| Receiver chip and firmware identity | yes | Verified here: RACE version reads return the AB157x chip, IoT SDK 5.1.0, and a 2025-10-21 build |
| Headset settings through the RACE relay | unknown | Airoha has a relay mechanism. Its command IDs are not public, and RACE also exposes flash writes. |

## Equalizer

| Question | Answer | Evidence |
|---|---|---|
| Where does INZONE Hub's EQ run? | On the PC, in Sony's Windows audio processing object (APO) | Verified elsewhere: openinzone (Buds), inzone-linux (`inzonevirtualizer.dll`). Documented: Sony FAQ, "stored in the computer". |
| Does Hub send its EQ to the headset? | No | INZONE Hub's `EVENT_ID` enum has no EQ id. Changing Hub's sound settings sends nothing over HID (openinzone). On this receiver, every id that answered is a non-EQ setting. |
| Where is the persistent EQ? | In the headset. Sound Connect writes it. | Documented: help guide p. 82, "stored in the main unit and remain valid even when Bluetooth is not connected" |
| When does the headset EQ apply? | Receiver on OTHER, and Bluetooth | Documented: help guide pp. 7 and 82 |
| Can it be written through the receiver? | **No known path** | Sound Connect writes it only "when connected via Bluetooth" (help guide). The PC channel has no EQ id. The other channel is RACE, which has no public EQ or relay commands. |
| Can it be written from a browser? | **Theoretical, over Bluetooth** | Chrome 117+ desktop Web Serial opens RFCOMM services on paired devices. Sony's MDR protocol uses RFCOMM. The probe is ready ([poc/mdr.html](poc/mdr.html)) and has not run, because the owner does not want a Bluetooth connection. |
| Band count, gain range, precision | Unknown | They come from the MDR `EQEBB_GET_CAPABILITY` reply. No source lists the H9 II. |
| Custom parametric EQ in the headset | Unlikely | The MDR EQ is a preset plus fixed band steps (libmdr). Parametric filters would need firmware support that nothing shows. |
| Parametric EQ on the host | Possible, outside the browser | Needs a system audio driver: Sony's APO on Windows, or a virtual device on macOS such as eqMac or a custom CoreAudio driver. A web page can only filter the audio it plays itself. |
| Does the stored EQ follow the headset to a PS5? | Yes, per Sony | Documented: the headset EQ applies on OTHER, and the help guide tells you to use OTHER for a PS5. Not tested. |

## Browser access

| API | Reaches | Status |
|---|---|---|
| WebHID | `0xFF04` control channel (PC) and `0xFF13` RACE (both positions) | **Verified here** in Chrome 158 on macOS. Not on Chromium's HID blocklist. Chrome and Edge only. |
| WebHID | consumer `0x0C` and telephony `0x0B` collections | Verified here: Chrome exposes both. They carry button events only. |
| Web Serial over Bluetooth | MDR service, which holds the headset EQ | Chrome 117+ desktop, paired device. Not tested here. |
| Web Bluetooth | GATT only | Cannot open RFCOMM. race-toolkit lists a Sony GATT service (`dc405470-...`). Its use on the H9 II is unknown. |
| WebUSB | nothing useful | The OS HID driver claims the HID interface. WebUSB cannot claim it. |

Linux needs a udev rule that gives the user access to `hidraw`, as zoneout and inzone-linux ship. Windows and macOS need no setup for vendor HID collections (SRC). Only macOS was observed here.
