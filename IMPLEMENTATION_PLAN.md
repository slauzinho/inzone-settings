# Implementation plan

This plan builds on the verified results in [INVESTIGATION.md](INVESTIGATION.md). It does not start the build.

## Recommendation

Build a static web app on WebHID, written in TypeScript, around a framework-free protocol SDK.

- **SDK package** (`inzone-protocol`, working name). Pure encode and decode, the capability parser for ids `0x06`-`0x08`, and typed settings. It does no I/O. [poc/protocol.js](poc/protocol.js) is its seed.
- **Transports**: a WebHID adapter for the app, and a node-hid adapter for the CLI and hardware tests. Each one moves 63-byte report bodies and nothing else.
- **App**: React with Vite, built as static files and served over HTTPS. React fits. The app is a settings panel driven by device events, and nothing about it needs a server.
- **Connection state** as an explicit state machine: `idle`, `requesting`, `wrong-mode` (PID `0x0FA9`), `connected`, `disconnected`. A receiver on OTHER gets a screen that says "switch the receiver to PC".
- **Device state** as one store, updated from RET and NTFY packets only. The UI never assumes that a write succeeded. It shows the value from the NTFY that answers the SET.

### Why not the alternatives

| Option | Verdict |
|---|---|
| WebHID static app | **Chosen.** Verified on this hardware. No install, and it works on macOS, Windows and Linux in Chrome and Edge. |
| Electron or Tauri | Adds an install and an update channel. It earns its place only if host-side EQ becomes a goal, because that needs a system audio driver. |
| Native helper with a local WebSocket | Same install cost, plus a localhost attack surface. Nothing requires it today. |
| WebUSB | The OS HID driver already claims the interface. |
| Web Bluetooth | GATT only. It cannot reach the MDR service. |

## Equalizer decision

The owner has to pick one of these. Each has a different cost:

| Option | What the user gets | Cost | Status |
|---|---|---|---|
| A. No EQ | Settings only | none | ready |
| B. Headset EQ over Bluetooth, one-time | The stored EQ, which then applies on the receiver in OTHER mode and on a PS5 | One Bluetooth pairing while setting the EQ. Chrome 117+ desktop. | probe written, untested |
| C. Reverse-engineer RACE for EQ | Receiver-only headset EQ, if it exists | Weeks. Needs Airoha relay documentation or a capture. Bricking risk from flash-level commands. | no lead |
| D. Host EQ in a native app | Parametric EQ on the Mac's audio output | Leaves the browser: a CoreAudio virtual device, or an existing tool such as eqMac | not explored |

My recommendation is A now and B as an opt-in feature. C has no documented starting point, so it is not a plan, and it risks the hardware. D gives up the browser-only goal.

## Phases

Each phase ends with a check on the real headset.

1. **SDK core.** Move `protocol.js` to TypeScript. Add typed decoders for every id in [PROTOCOL.md](PROTOCOL.md) and the capability parser. Check: unit tests from published vectors and recorded hardware replies in [evidence/](evidence/).
2. **Write coverage.** Round-trip every SET on this headset with a node-hid script that reads, writes, reads back and restores, like `--roundtrip-sidetone`. Check: the script output is saved to `evidence/`.
3. **Persistence.** Write each setting, power-cycle the headset, and read again. Check: a table of which settings persist.
4. **App shell.** Connect, wrong-mode screen, live state from NTFY, disconnect handling. Check: a manual run in Chrome on macOS, then Windows and Linux.
5. **Settings UI.** One control per verified setting, shown only when the capability map has the slot. Check: drive each control and watch the headset respond.
6. **Bluetooth EQ (option B, if chosen).** Run `poc/mdr.html` to get the capability reply. Then implement the EQ read, the preset write and the band write. Check: write, power-cycle, read back, and listen on OTHER.
7. **Other models.** Add a model only after its capability map has been captured from real hardware. The protocol and ids are shared with the H9, H7, H5, H3, Buds and H6 Air (openinzone, HeadsetControl).

## Testing

- **Unit**: decode the recorded hardware replies from `evidence/` and assert on the decoded settings, not on internals.
- **Hardware**: one node-hid script per phase, run by a person with the headset. It reads first, restores every value it changes, and saves its output.
- **Browser**: a manual checklist per OS for connect, read, write and unplug. A browser cannot be automated through Chrome's device chooser.
- **No fuzzing**: send only documented ids. The probe already enforces this. Its only SET is sidetone, and it never sends on `0xFF13`.

## Security

- The receiver's `0xFF13` RACE channel accepts flash and firmware commands. A WebHID grant covers the whole HID interface: Chrome on macOS exposed all four collections, RACE included, to this page. A `usagePage: 0xFF04` filter only narrows the chooser. So the SDK sends output report `0x02` only and offers no raw-send API.
- Serve over HTTPS with a strict Content-Security-Policy. A WebHID grant lasts until the user revokes it.

## Licensing

- Protocol facts are not copyrightable. The POC was written from the documented byte layouts and copies no code.
- An SDK copied from openinzone or HeadsetControl would inherit GPL-3.0. Keep the SDK an independent implementation, and credit those projects as sources of protocol knowledge. Then MIT or Apache-2.0 both work.
- Do not ship Sony assets, names in the product name, or decompiled Sony code. Say that the project is not affiliated with Sony.

## Remaining risks

| Risk | Impact | Mitigation |
|---|---|---|
| A Sony firmware update changes ids or layouts | Broken settings | Use the capability map, and decode by slot width, not by fixed offset |
| The headset EQ cannot be written through the receiver | The main motivation is only partly met | Option B. Ask the owner to decide. |
| The MDR EQ format for the H9 II differs from other Sony models | Option B takes longer | One capability read settles it |
| Users leave the switch on OTHER | The app shows nothing | The wrong-mode screen explains the switch |
| No WebHID in Firefox and Safari | Those users are excluded | State it on the landing page. A small native CLI is possible later. |
