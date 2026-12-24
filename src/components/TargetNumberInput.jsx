import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatNumber } from '../utils/helpers';

const normalizeDigits = value => {
  const raw = String(value ?? '').replace(/[０-９]/g, ch => String(ch.charCodeAt(0) - 0xff10)).replace(/[,，]/g, '');
  return /^\d*$/.test(raw) ? raw : null;
};
const digitsBefore = (text, position) => (String(text).slice(0, position).match(/[0-9０-９]/g) || []).length;
const positionAfterDigits = (text, count) => {
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i += 1) if (/\d/.test(text[i]) && ++seen === count) return i + 1;
  return text.length;
};

export default function TargetNumberInput({ value = '', onValueChange, disabled, ...props }) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const [revision, setRevision] = useState(0);
  const inputRef = useRef(null);
  const composing = useRef(false);
  const pendingCommit = useRef(false);
  const timer = useRef(null);
  const selection = useRef(null);
  const lastValid = useRef('');

  const accept = (text, start, end = start) => {
    const raw = normalizeDigits(text);
    const accepted = raw === null ? lastValid.current : raw;
    const formatted = formatNumber(accepted);
    selection.current = [positionAfterDigits(formatted, digitsBefore(text, start)), positionAfterDigits(formatted, digitsBefore(text, end))];
    setDraft(formatted);
    setRevision(n => n + 1);
    if (raw !== null && raw !== lastValid.current) {
      lastValid.current = raw;
      onValueChange(raw);
    }
  };
  const flushComposition = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pendingCommit.current = false;
    const input = inputRef.current;
    if (input) accept(input.value, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length);
  };
  const scheduleComposition = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flushComposition, 0);
  };
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (selection.current && input && document.activeElement === input && !composing.current && !pendingCommit.current) {
      input.setSelectionRange(...selection.current);
    }
    selection.current = null;
  }, [draft, revision]);

  return <input {...props} ref={inputRef} type="text" inputMode="numeric" disabled={disabled}
    value={focused ? draft : formatNumber(value)}
    onFocus={() => { const raw = normalizeDigits(value) ?? ''; lastValid.current = raw; setDraft(formatNumber(raw)); setFocused(true); }}
    onChange={event => {
      if (composing.current || event.nativeEvent.isComposing || pendingCommit.current) {
        setDraft(event.target.value);
        if (pendingCommit.current && !composing.current) scheduleComposition();
      } else accept(event.target.value, event.target.selectionStart ?? event.target.value.length, event.target.selectionEnd ?? event.target.value.length);
    }}
    onKeyDown={event => {
      if (composing.current || event.nativeEvent.isComposing || pendingCommit.current) return;
      const input = event.currentTarget, start = input.selectionStart, end = input.selectionEnd, text = input.value;
      if (start !== end || start === null) return;
      if (event.key === 'Backspace' && start > 1 && text[start - 1] === ',') {
        event.preventDefault(); accept(text.slice(0, start - 2) + text.slice(start), start - 2);
      } else if (event.key === 'Delete' && text[start] === ',' && start + 1 < text.length) {
        event.preventDefault(); accept(text.slice(0, start) + text.slice(start + 2), start);
      }
    }}
    onCompositionStart={() => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; pendingCommit.current = false; composing.current = true; }}
    onCompositionEnd={event => { composing.current = false; pendingCommit.current = true; setDraft(event.currentTarget.value); scheduleComposition(); }}
    onBlur={event => { composing.current = false; if (pendingCommit.current) flushComposition(); else accept(event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length, event.currentTarget.selectionEnd ?? event.currentTarget.value.length); setFocused(false); }}
  />;
}
