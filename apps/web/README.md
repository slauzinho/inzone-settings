# INZONE web app

A settings panel for the INZONE H9 II that runs in the browser. It talks to the headset through the USB receiver over WebHID, using the SDK in `packages/inzone-sdk`. It is not affiliated with Sony.

## Run

```sh
npm install
npm run dev -w apps/web
```

Open the printed `localhost` address in Chrome or Edge on a desktop. Firefox and Safari have no WebHID.

1. Set the switch on the receiver to **PC**. In OTHER mode the receiver has no settings channel.
2. Click **Connect receiver** and choose the receiver in Chrome's list.

Chrome treats the receiver in PC mode and in OTHER mode as two devices, because the receiver changes its USB product id when the switch moves. After you have chosen it once in each mode, the page follows the switch without a click or a reload.

## What the page shows

While a write is in flight, the control shows the value you asked for and says "Saving". Every other value on the page is one the headset confirmed: the read on connect, the value read back after each write, and the events the headset sends. If the write fails, or the headset keeps a different value, the control returns to the stored value and says so. The message clears when the headset later reports the value you asked for. Sliders write once, when you let go.

The equalizer can't be changed here. INZONE Hub's PC-mode equalizer is processing on Windows, and the equalizer stored in the headset is written only over Bluetooth. See [FEASIBILITY.md](../../FEASIBILITY.md).

## Simulated receiver

In the dev server, add `?simulate` to the address to use a simulated receiver instead of WebHID. It answers with the replies recorded from a real H9 II (`inzone-sdk/testing`). A panel in the corner flips the receiver switch, presses the headset's NC button, and makes the headset ignore writes. The production build does not include it.

## Checks

```sh
npm run typecheck              # SDK, app and scripts
npm test                       # SDK, app and POC tests
npm run build -w apps/web      # builds dist/ and fails if simulator code is in it
```

The tests never open a real receiver.
