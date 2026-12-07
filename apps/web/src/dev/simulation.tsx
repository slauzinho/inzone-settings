import { useState } from 'react';
import type { ReceiverMode } from 'inzone-sdk';
import { startConnection } from '../connection.ts';
import { SimulatedHid } from './simulated-hid.ts';

const nextMode = { off: 'nc', nc: 'ambient', ambient: 'off' } as const;

export function startSimulation() {
  const hid = new SimulatedHid({ replyDelayMs: 20, applyDelayMs: 250 });
  Object.assign(window, { simulatedHid: hid });
  return { connection: startConnection(hid), panel: <SimulationPanel hid={hid} /> };
}

function SimulationPanel({ hid }: { hid: SimulatedHid }) {
  const [mode, setMode] = useState<ReceiverMode>(hid.mode);
  const [ignoring, setIgnoring] = useState(false);
  const [deviceAccept] = useState(() => hid.receiver.accept);
  const flip = (next: ReceiverMode) => {
    hid.flip(next);
    setMode(next);
  };
  const pressNcButton = () => {
    const noise = hid.receiver.current('noiseControl');
    hid.receiver.notify('noiseControl', { ...noise, mode: nextMode[noise.mode] });
  };
  const ignoreWrites = (next: boolean) => {
    hid.receiver.accept = next ? (_id, _param, current) => current : deviceAccept;
    setIgnoring(next);
  };
  return (
    <aside className="sim-panel" aria-label="Simulated receiver">
      <h2>Simulated receiver</h2>
      <div className="segmented" role="radiogroup" aria-label="Receiver switch">
        {(['pc', 'other'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => mode !== m && flip(m)}>
            Switch on {m === 'pc' ? 'PC' : 'OTHER'}
          </button>
        ))}
      </div>
      <button type="button" className="quiet" onClick={pressNcButton}>
        Simulate headset button: NC
      </button>
      <label className="sim-check">
        <input type="checkbox" checked={ignoring} onChange={(e) => ignoreWrites(e.currentTarget.checked)} />
        Headset ignores writes
      </label>
    </aside>
  );
}
