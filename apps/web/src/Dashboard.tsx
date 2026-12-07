import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { AUTO_POWER_OFF_MINUTES, type SettingValue, type SettingValues } from 'inzone-sdk';
import { Field, Segmented, SliderField, Toggle, WriteStatus, useDraft } from './controls.tsx';
import { shown, type DeviceSession, type DeviceState } from './device.ts';

const noiseModes = [
  { value: 'off', label: 'Off' },
  { value: 'nc', label: 'Noise canceling' },
  { value: 'ambient', label: 'Ambient sound' },
] as const;

const ncAtPowerOn = [...noiseModes, { value: 'last', label: 'Last used' }] as const;

const bluetoothAtPowerOn = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
  { value: 'last', label: 'Last used' },
] as const;

const languages = [
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'zh', label: '中文' },
] as const;

function minutes(m: number) {
  if (m === 0) return 'Never';
  if (m % 60 === 0) return m === 60 ? '1 hour' : `${m / 60} hours`;
  return `${m} minutes`;
}

const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');

export function Dashboard({ session }: { session: DeviceSession }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const { values, load } = state;
  const reading = load.status === 'reading';
  const firstRead = reading && Object.keys(values).length === 0;
  return (
    <div className="dashboard">
      <header className="masthead">
        <h1>{values.model?.name ?? 'INZONE headset'}</h1>
        {!firstRead && <Summary values={values} />}
      </header>
      <div className="layout">
        <StatusRail values={values} reading={reading} onRefresh={() => void session.refresh()} />
        <main className="settings">
          {load.status === 'failed' && <p className="load-failed">Reading the headset failed. {load.message}</p>}
          {firstRead ? <p className="loading">Reading the headset</p> : <Settings state={state} session={session} />}
          <Equalizer />
        </main>
      </div>
    </div>
  );
}

function Summary({ values }: { values: SettingValues }) {
  const { battery, link } = values;
  return (
    <p className="summary">
      <span data-ok={link?.up}>{link?.up ? 'Headset linked' : 'Headset not linked'}</span>
      {battery && (
        <span>
          {battery.percent === null ? 'Battery unknown' : `${battery.percent}% battery`}
          {battery.charging ? ', charging' : ''}
        </span>
      )}
    </p>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd>{children ?? <span className="muted">Not reported</span>}</dd>
    </div>
  );
}

function bluetoothText(bt: SettingValue<'bluetooth'> | undefined) {
  if (!bt) return undefined;
  if (!bt.enabled) return 'Off';
  if (bt.connected === null) return 'On, connection unknown';
  return bt.connected ? 'On, connected' : 'On, not connected';
}

function StatusRail({ values, reading, onRefresh }: { values: SettingValues; reading: boolean; onRefresh: () => void }) {
  const { battery, link, micMuted, micAttached, model, firmware } = values;
  return (
    <aside className="rail" aria-label="Status">
      <h2>Status</h2>
      {battery && (
        <div className="battery" style={{ '--level': `${battery.percent ?? 0}%` } as CSSProperties}>
          <span className="battery-figure">{battery.percent ?? '–'}</span>
          <span className="battery-unit">%</span>
          <span className="battery-state">{battery.charging ? 'Charging' : 'On battery'}</span>
          <span className="battery-bar" aria-hidden />
        </div>
      )}
      <dl>
        <Row label="2.4 GHz link">{link && (link.up ? 'Connected' : 'No link')}</Row>
        <Row label="Microphone">{micMuted === undefined ? undefined : micMuted ? 'Muted' : 'Live'}</Row>
        <Row label="Mic boom">{micAttached === undefined ? undefined : micAttached ? 'Attached' : 'Detached'}</Row>
        <Row label="Bluetooth">{bluetoothText(values.bluetooth)}</Row>
        <Row label="Model">{model && (model.name ?? `Unknown model ${model.modelId}`)}</Row>
        <Row label="Serial">{model?.serial}</Row>
        <Row label="Firmware bytes">{firmware && <span className="bytes">{hex(firmware.raw)}</span>}</Row>
        <Row label="Firmware (inferred)">{firmware?.inferredVersions.join(' and ')}</Row>
      </dl>
      <button type="button" className="quiet" onClick={onRefresh} disabled={reading}>
        Read again
      </button>
    </aside>
  );
}

function Settings({ state, session }: { state: DeviceState; session: DeviceSession }) {
  const { writes } = state;
  const volume = shown(state, 'volume');
  const balance = shown(state, 'balance');
  const sidetone = shown(state, 'sidetone');
  const noise = shown(state, 'noiseControl');
  const autoOff = shown(state, 'autoPowerOffMinutes');
  const guidance = shown(state, 'voiceGuidance');

  return (
    <>
      <section className="group audio" aria-labelledby="audio-title">
        <h2 id="audio-title">Audio</h2>
        {balance !== undefined && (
          <Crossfader value={balance} write={writes.balance} onCommit={(v) => void session.write('balance', v)} />
        )}
        <div className="pair">
          {volume && (
            <SliderField
              label="Headset volume"
              value={volume.level}
              min={0}
              max={30}
              write={writes.volume}
              format={(v) => (volume.muted ? `${v}, muted on headset` : v)}
              onCommit={(level) => void session.write('volume', { ...volume, level })}
            />
          )}
          {sidetone !== undefined && (
            <SliderField
              label="Sidetone"
              value={sidetone}
              min={0}
              max={10}
              write={writes.sidetone}
              format={(v) => (v === 0 ? 'Off' : v)}
              onCommit={(v) => void session.write('sidetone', v)}
            />
          )}
        </div>
      </section>

      {noise && (
        <section className="group" aria-labelledby="noise-title">
          <h2 id="noise-title">Noise control</h2>
          <Field label="Mode" write={writes.noiseControl}>
            {(id) => (
              <Segmented
                id={id}
                value={noise.mode}
                options={noiseModes}
                onChange={(mode) => void session.write('noiseControl', { ...noise, mode })}
              />
            )}
          </Field>
          <div className="pair">
            <SliderField
              label="Ambient sound level"
              value={noise.ambientLevel}
              min={1}
              max={20}
              disabled={noise.mode !== 'ambient'}
              write={undefined}
              onCommit={(ambientLevel) => void session.write('noiseControl', { ...noise, ambientLevel })}
            />
            <Field label="Voice focus">
              {(id) => (
                <Toggle
                  id={id}
                  checked={noise.voiceFocus}
                  onChange={(voiceFocus) => void session.write('noiseControl', { ...noise, voiceFocus })}
                />
              )}
            </Field>
          </div>
        </section>
      )}

      <section className="group" aria-labelledby="power-title">
        <h2 id="power-title">Power and startup</h2>
        {autoOff !== undefined && (
          <Field label="Turn off when idle" write={writes.autoPowerOffMinutes}>
            {(id) => (
              <select
                id={id}
                value={autoOff}
                onChange={(e) => void session.write('autoPowerOffMinutes', Number(e.currentTarget.value))}
              >
                {AUTO_POWER_OFF_MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? 'Never' : `After ${minutes(m)}`}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Noise control at power-on" write={writes.ncAtPowerOn}>
          {(id) => (
            <Segmented
              id={id}
              value={shown(state, 'ncAtPowerOn')}
              options={ncAtPowerOn}
              onChange={(v) => void session.write('ncAtPowerOn', v)}
            />
          )}
        </Field>
        <Field label="Bluetooth at power-on" write={writes.bluetoothAtPowerOn}>
          {(id) => (
            <Segmented
              id={id}
              value={shown(state, 'bluetoothAtPowerOn')}
              options={bluetoothAtPowerOn}
              onChange={(v) => void session.write('bluetoothAtPowerOn', v)}
            />
          )}
        </Field>
      </section>

      <section className="group" aria-labelledby="voice-title">
        <h2 id="voice-title">Voice guidance</h2>
        {guidance !== undefined && (
          <Field label="Spoken prompts" write={writes.voiceGuidance}>
            {(id) => <Toggle id={id} checked={guidance} onChange={(v) => void session.write('voiceGuidance', v)} />}
          </Field>
        )}
        <Field label="Language" write={writes.voiceLanguage}>
          {(id) => (
            <Segmented
              id={id}
              value={shown(state, 'voiceLanguage')}
              options={languages}
              onChange={(v) => void session.write('voiceLanguage', v)}
            />
          )}
        </Field>
      </section>
    </>
  );
}

function Crossfader({
  value,
  write,
  onCommit,
}: {
  value: number;
  write: DeviceState['writes']['balance'];
  onCommit: (value: number) => void;
}) {
  const { shown: chat, inputProps } = useDraft(value, onCommit);
  return (
    <div className="crossfader" data-write={write?.status}>
      <div className="crossfader-readout">
        <span className="side game">
          <span className="share">{100 - chat}</span>
          <span className="side-name">Game</span>
        </span>
        <label htmlFor="balance">Game and chat mix</label>
        <span className="side chat">
          <span className="share">{chat}</span>
          <span className="side-name">Chat</span>
        </span>
      </div>
      <input
        id="balance"
        className="crossfader-input"
        min={0}
        max={100}
        step={10}
        aria-valuetext={`${100 - chat}% game, ${chat}% chat`}
        {...inputProps}
      />
      <WriteStatus write={write} />
    </div>
  );
}

function Equalizer() {
  return (
    <section className="group equalizer" aria-labelledby="eq-title">
      <h2 id="eq-title">Equalizer</h2>
      <p>
        The headset equalizer can't be changed through the USB receiver. In PC mode, INZONE Hub's equalizer is
        processing on the Windows computer, not a setting in the headset. The equalizer stored in the headset is
        written only over Bluetooth, by Sony's Sound Connect app.
      </p>
    </section>
  );
}
