import { useSyncExternalStore } from 'react';
import type { ConnectionController } from './connection.ts';
import { Dashboard } from './Dashboard.tsx';

export function App({ connection }: { connection: ConnectionController }) {
  const state = useSyncExternalStore(connection.subscribe, connection.getState);
  const choose = () => void connection.request();
  return (
    <div className="app" data-status={state.status}>
      {state.status === 'connected' ? (
        <Dashboard session={state.session} />
      ) : (
        <main className="gate">
          {state.status === 'unsupported' && (
            <>
              <h1>This browser can't reach the receiver</h1>
              <p>
                Headset settings travel over WebHID, which Chrome and Edge on desktop support. Firefox and Safari
                don't. Open this page in Chrome or Edge.
              </p>
            </>
          )}
          {(state.status === 'idle' || state.status === 'requesting') && (
            <>
              <h1>Connect your INZONE receiver</h1>
              <p>Plug in the USB receiver of your INZONE H9 II, set its switch to PC, then choose it from the list Chrome shows.</p>
              <button type="button" className="primary" onClick={choose} disabled={state.status === 'requesting'}>
                {state.status === 'requesting' ? 'Choosing receiver' : 'Connect receiver'}
              </button>
            </>
          )}
          {state.status === 'connecting' && (
            <>
              <h1>Opening the receiver</h1>
              <p>The settings channel is opening.</p>
            </>
          )}
          {state.status === 'wrong-mode' && (
            <>
              <ReceiverSwitch />
              <h1>The receiver switch is on OTHER</h1>
              <p>
                In OTHER mode the receiver plays audio but has no settings channel. Slide the switch on the receiver to PC.
                This page connects by itself once Chrome has been allowed to use the receiver in PC mode. The first time,
                choose it again.
              </p>
              <button type="button" className="quiet" onClick={choose}>
                Choose receiver
              </button>
            </>
          )}
          {state.status === 'error' && (
            <>
              <h1>The receiver didn't open</h1>
              <p>{state.message}</p>
              <p>Close other apps that use the receiver, such as INZONE Hub, then try again.</p>
              <button type="button" className="primary" onClick={choose}>
                Try again
              </button>
            </>
          )}
        </main>
      )}
      <footer className="footer">
        Not affiliated with Sony. An open-source tool built from documented protocol notes; see PROTOCOL.md and
        FEASIBILITY.md in the repository.
      </footer>
    </div>
  );
}

function ReceiverSwitch() {
  return (
    <div className="receiver-switch" aria-hidden>
      <span className="switch-label">PC</span>
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
      <span className="switch-label active">OTHER</span>
    </div>
  );
}
