# Proof of concept

Throwaway instruments that prove communication with the INZONE H9 II. They are not the app.

| File | What it does | Status |
|---|---|---|
| `protocol.js` | Settings protocol: encode, decode, report framing, reassembly. No I/O. | Verified on hardware |
| `index.html` | WebHID page: connect, read every setting, sidetone round trip | Verified in Chrome 158 on macOS |
| `probe.mjs` | The same over node-hid, from a terminal | Verified on hardware |
| `mdr.js`, `mdr.html` | Bluetooth MDR over Web Serial: device info and EQ GETs | Not run |
| `*.test.mjs` | Encoder checks against bytes published by openinzone and zoneout | Pass |

## Run

Set the receiver switch to **PC** first. On OTHER, the settings channel does not exist.

```sh
npm install                      # node-hid, for probe.mjs only
node --test poc/*.test.mjs
node poc/probe.mjs               # GET every documented id, then listen 10 s
node poc/probe.mjs --roundtrip-sidetone
python3 -m http.server 8765 --bind 127.0.0.1 --directory poc
```

Then open `http://127.0.0.1:8765/index.html` in Chrome or Edge. WebHID needs a secure origin, and localhost counts.

The pages and the probe send documented GETs. The only write is the sidetone round trip, which restores the original value. Nothing in `poc/` sends on the `0xFF13` RACE collection. The separate [tools/race_version.py](../tools/race_version.py) sends two read-only RACE version queries.
