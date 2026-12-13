import React, { useEffect, useState } from 'react';

interface NumInputProps {
  value: number;
  onValueChange: (val: number) => void;
  min?: number;
  max?: number;
  decimal?: boolean;
  emptyFallback?: number;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

export function isValidNumericDraft(raw: string, decimal = false): boolean {
  return (decimal ? /^\d*\.?\d*$/ : /^\d*$/).test(raw);
}

/**
 * Mobile & desktop friendly numeric input that allows erasing default 0/1 completely while typing
 * and clamps to [min, max] on blur rather than snapping back mid-keystroke.
 */
export const NumInput: React.FC<NumInputProps> = ({
  value,
  onValueChange,
  min = 0,
  max,
  decimal = false,
  emptyFallback,
  disabled = false,
  required = false,
  placeholder,
  className = '',
  ariaLabel,
  title,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const fallback = emptyFallback !== undefined ? emptyFallback : min;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!isValidNumericDraft(raw, decimal)) return;
    setDraft(raw);
    if (raw === '' || raw === '.') {
      if (min === 0) onValueChange(fallback);
      return;
    }
    let parsed = decimal ? parseFloat(raw) : parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    if (max !== undefined && parsed > max) parsed = max;
    if (parsed >= min) {
      onValueChange(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (draft === '' || draft === '.') {
      setDraft(String(fallback));
      onValueChange(fallback);
      return;
    }
    let parsed = decimal ? parseFloat(draft) : parseInt(draft, 10);
    if (!Number.isFinite(parsed)) parsed = fallback;
    if (parsed < min) parsed = min;
    if (max !== undefined && parsed > max) parsed = max;
    setDraft(String(parsed));
    onValueChange(parsed);
  };

  return (
    <input
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      disabled={disabled}
      required={required}
      placeholder={placeholder}
      aria-label={ariaLabel}
      title={title}
      className={className}
    />
  );
};
