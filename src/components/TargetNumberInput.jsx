import React, { useRef, useState } from 'react';
import { formatNumber } from '../utils/helpers';

// Keep the browser's composition text untouched until the input method commits.
const normalizeDigits = value => {
  const raw = String(value ?? '').replace(/[０-９]/g, ch => String(ch.charCodeAt(0) - 0xff10)).replace(/[,，]/g, '');
  return /^\d*$/.test(raw) ? raw : null;
};

export default function TargetNumberInput({ value = '', onValueChange, disabled, ...props }) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const composing = useRef(false);
  const lastValid = useRef('');

  const accept = text => {
    const next = normalizeDigits(text);
    if (next === null) { setDraft(lastValid.current); return; }
    setDraft(next);
    if (next !== lastValid.current) {
      lastValid.current = next;
      onValueChange(next);
    }
  };

  return <input {...props} type="text" inputMode="numeric" disabled={disabled}
    value={focused ? draft : formatNumber(value)}
    onFocus={() => { const raw = normalizeDigits(value) ?? ''; lastValid.current = raw; setDraft(raw); setFocused(true); }}
    onChange={event => {
      if (composing.current || event.nativeEvent.isComposing) setDraft(event.target.value);
      else accept(event.target.value);
    }}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={event => { composing.current = false; accept(event.currentTarget.value); }}
    onBlur={event => { composing.current = false; accept(event.currentTarget.value); setFocused(false); }}
  />;
}
