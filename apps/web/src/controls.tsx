import { useId, useState, type ChangeEvent, type CSSProperties, type ReactNode } from 'react';
import type { Write } from './device.ts';
import type { WritableKey } from 'inzone-sdk';

export function WriteStatus({ write }: { write: Write<WritableKey> | undefined }) {
  if (write?.status === 'writing') return <span className="write writing">Saving</span>;
  if (write?.status === 'failed') return <span className="write failed">Not saved. {write.message}</span>;
  return null;
}

interface FieldProps {
  label: string;
  write?: Write<WritableKey> | undefined;
  value?: ReactNode;
  children: (id: string) => ReactNode;
}

export function Field({ label, write, value, children }: FieldProps) {
  const id = useId();
  return (
    <div className="field" data-write={write?.status}>
      <div className="field-head">
        <label id={`${id}-label`} htmlFor={id}>
          {label}
        </label>
        {value !== undefined && <output htmlFor={id}>{value}</output>}
      </div>
      {children(id)}
      <WriteStatus write={write} />
    </div>
  );
}

export function useDraft(value: number, onCommit: (value: number) => void) {
  const [draft, setDraft] = useState<number>();
  const commit = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    if (draft !== value) onCommit(draft);
  };
  const shown = draft ?? value;
  return {
    shown,
    inputProps: {
      type: 'range',
      value: shown,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(Number(e.currentTarget.value)),
      onPointerUp: commit,
      onKeyUp: commit,
      onBlur: commit,
    },
  } as const;
}

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  write: Write<WritableKey> | undefined;
  format?: (value: number) => ReactNode;
  onCommit: (value: number) => void;
}

export function SliderField({ label, value, min, max, step = 1, disabled = false, write, format = String, onCommit }: SliderFieldProps) {
  const { shown, inputProps } = useDraft(value, onCommit);
  return (
    <Field label={label} write={write} value={format(shown)}>
      {(id) => (
        <input
          id={id}
          className="slider"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          style={{ '--fill': `${((shown - min) / (max - min)) * 100}%` } as CSSProperties}
          {...inputProps}
        />
      )}
    </Field>
  );
}

interface SegmentedProps<T extends string | number> {
  id: string;
  value: T | undefined;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({ id, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" id={id} aria-labelledby={`${id}-label`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => option.value !== value && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button id={id} type="button" role="switch" className="toggle" aria-checked={checked} onClick={() => onChange(!checked)}>
      <span className="toggle-knob" />
    </button>
  );
}
