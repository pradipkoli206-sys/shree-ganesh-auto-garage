import React, { useEffect, useRef, useState } from 'react';
import {
  commitNumericDraft,
  evaluateNumericDraft,
} from '../utils/numericInput';

export interface NumericInputProps {
  id?: string;
  value: number;
  onValueChange: (nextValue: number) => void;
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  onExceedMax?: (attempted: number, max: number) => void;
  ariaLabel?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  dataTestId?: string;
}

/**
 * Touch- and desktop-friendly numeric input for POS Qty, Rate, and Discount fields.
 * - Uses type="text" + inputMode="numeric"/"decimal" so mobile keyboards open the numeric pad
 *   AND programmatic full selection works reliably on Android Chrome, iOS Safari, and Desktop.
 * - Automatically selects the entire existing value on tap/focus so typing "2" replaces "1"
 *   instead of producing "12", while still supporting multi-digit typing (10, 12, 13, 25, 100),
 *   clearing with Backspace/Delete, and normal cursor editing when already focused.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  id,
  value,
  onValueChange,
  min = 0,
  max,
  allowDecimal = false,
  onExceedMax,
  ariaLabel,
  className = '',
  placeholder,
  disabled = false,
  dataTestId,
}) => {
  const [draft, setDraft] = useState<string>(() => String(value));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const justFocusedRef = useRef(false);
  const lastEmittedRef = useRef<number>(value);

  // Sync draft when external value changes (e.g. barcode scan +1, held bill resume, reset)
  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(String(value));
      lastEmittedRef.current = value;
      return;
    }
    if (value !== lastEmittedRef.current) {
      setDraft(String(value));
      lastEmittedRef.current = value;
    }
  }, [value]);

  const selectAllText = (el: HTMLInputElement) => {
    try {
      el.select();
      el.setSelectionRange(0, el.value.length);
    } catch {
      // Fallback safely if browser restricts selection
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const initialVal = el.value;
    isFocusedRef.current = true;
    justFocusedRef.current = true;

    selectAllText(el);

    // Deferred select for Android mobile touch browsers where touch completion can
    // briefly collapse selection right after focus. Strictly guarded so fast typing
    // (which clears justFocusedRef or changes el.value) is never interrupted.
    requestAnimationFrame(() => {
      if (
        document.activeElement === el &&
        justFocusedRef.current &&
        el.value === initialVal
      ) {
        selectAllText(el);
      }
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
    // Prevent the initial click's mouseup from deselecting the auto-selected text,
    // while allowing all subsequent clicks/drags inside an already-focused input
    // to move the caret or select text normally.
    if (justFocusedRef.current) {
      e.preventDefault();
      justFocusedRef.current = false;
    }
  };

  const handleKeyDown = () => {
    justFocusedRef.current = false;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    justFocusedRef.current = false;
    const result = evaluateNumericDraft(e.target.value, {
      allowDecimal,
      min,
      max,
    });

    setDraft(result.draftText);
    if (result.exceededMax && max !== undefined) {
      onExceedMax?.(result.rawNumericValue, max);
    }

    lastEmittedRef.current = result.numericValue;
    onValueChange(result.numericValue);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    justFocusedRef.current = false;

    const committed = commitNumericDraft(draft, {
      allowDecimal,
      min,
      max,
      fallback: min,
    });

    setDraft(committed.draftText);
    if (committed.numericValue !== value) {
      lastEmittedRef.current = committed.numericValue;
      onValueChange(committed.numericValue);
    }
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      pattern={allowDecimal ? '[0-9]*[.,]?[0-9]*' : '[0-9]*'}
      autoComplete="off"
      value={draft}
      onFocus={handleFocus}
      onMouseUp={handleMouseUp}
      onKeyDown={handleKeyDown}
      onChange={handleChange}
      onBlur={handleBlur}
      aria-label={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      data-testid={dataTestId}
      className={className}
    />
  );
};
