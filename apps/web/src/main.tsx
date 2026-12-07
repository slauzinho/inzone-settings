import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { startConnection } from './connection.ts';
import { webHidPort } from './hid.ts';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

if (import.meta.env.DEV && new URLSearchParams(location.search).has('simulate')) {
  const { startSimulation } = await import('./dev/simulation.tsx');
  const { connection, panel } = startSimulation();
  root.render(
    <StrictMode>
      <App connection={connection} />
      {panel}
    </StrictMode>,
  );
} else {
  const connection = startConnection('hid' in navigator ? webHidPort(navigator.hid) : undefined);
  root.render(
    <StrictMode>
      <App connection={connection} />
    </StrictMode>,
  );
}
