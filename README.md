# INZONE settings

A browser page that reads and changes the settings of a Sony INZONE H9 II headset through its USB receiver. It needs no Sony software and no install. It talks to the receiver directly over WebHID.

Not affiliated with or endorsed by Sony. "INZONE" is a trademark of Sony Group Corporation.

## What it does

- Shows battery, charging, microphone, Bluetooth and link state, model, serial and firmware.
- Changes headset volume, game/chat balance, sidetone, noise cancelling and ambient sound, auto power-off, the power-on modes, and voice guidance.
- Updates live when you use the buttons on the headset.

It cannot change the equalizer. With the receiver on PC, INZONE Hub's EQ runs on the computer inside Sony's Windows audio driver. The EQ stored in the headset is written only by Sony Sound Connect over Bluetooth. [FEASIBILITY.md](FEASIBILITY.md) explains why.

## Use it

1. Set the switch on the USB receiver to **PC**. With the switch on OTHER, the receiver has no settings channel.
2. Open the page in Chrome or Edge on a desktop. Firefox and Safari have no WebHID.
3. Click **Connect** and pick the INZONE H9 II.

On Linux, give your user access to the receiver's `hidraw` device with a udev rule first.

## Develop

```sh
npm install
npm run dev -w apps/web     # open the printed URL; add ?simulate to use a simulated headset
npm test
npm run typecheck
npm run build -w apps/web   # static files in apps/web/dist
```

| Path | Contents |
|---|---|
| `packages/inzone-sdk` | Protocol library: packets, the settings table, the client, and WebHID and node-hid transports |
| `apps/web` | The React app |
| `scripts/hw-roundtrip.ts` | Writes, reads back and restores every setting on a real headset |
| `poc/` | The first throwaway probes from the investigation |
| `evidence/` | Raw captures from the hardware runs. The headset serial is redacted. |

## Protocol

[PROTOCOL.md](PROTOCOL.md) documents the receiver's interfaces, the packet format and every setting, with captured bytes. [INVESTIGATION.md](INVESTIGATION.md) covers how it was found. The protocol knowledge builds on [zoneout](https://github.com/marcinjakubowski/zoneout), [openinzone](https://github.com/penguinwokrs/openinzone) and [HeadsetControl](https://github.com/Sapd/HeadsetControl). No code was copied from them.

## Safety

The app sends only output report `0x02` to the receiver's `0xFF04` settings collection. It refuses to connect if any other collection declares that report. The receiver also exposes Airoha's factory protocol (RACE) on usage page `0xFF13`, which accepts flash and firmware commands. Nothing in the app or the library writes to it.

## License

[MIT](LICENSE)
