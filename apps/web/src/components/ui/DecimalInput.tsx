'use client';

import { InputHTMLAttributes, useEffect, useRef, useState } from 'react';
import {
  DECIMAL_INPUT_HTML_PROPS,
  formatDecimalInputValue,
  normalizeDecimalInput,
  parseDecimalInput,
} from '@mesa/shared';
import { FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';

type DecimalInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
};

export function DecimalInput({
  value,
  onChange,
  min = 0,
  max,
  className = '',
  onFocus,
  onBlur,
  ...props
}: DecimalInputProps) {
  const [text, setText] = useState(() => formatDecimalInputValue(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (focusedRef.current) return;
    setText(formatDecimalInputValue(value));
  }, [value]);

  return (
    <input
      {...props}
      {...DECIMAL_INPUT_HTML_PROPS}
      value={text}
      onFocus={(e) => {
        focusedRef.current = true;
        onFocus?.(e);
      }}
      onChange={(e) => {
        const normalized = normalizeDecimalInput(e.target.value);
        setText(normalized);
        onChange(parseDecimalInput(normalized, { min, max }));
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        const n = parseDecimalInput(text, { min, max });
        const formatted = formatDecimalInputValue(n);
        setText(formatted);
        onChange(n);
        onBlur?.(e);
      }}
      className={`${FORM_CONTROL_TEXT_CLASS} ${className}`.trim()}
    />
  );
}
