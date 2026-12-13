export interface NumericSanitizeOptions {
  allowDecimal?: boolean;
}

export interface NumericEvaluateOptions {
  allowDecimal?: boolean;
  min: number;
  max?: number;
}

export interface NumericEvaluateResult {
  draftText: string;
  numericValue: number;
  rawNumericValue: number;
  exceededMax: boolean;
  isEmpty: boolean;
}

export interface NumericCommitOptions {
  allowDecimal?: boolean;
  min: number;
  max?: number;
  fallback?: number;
}

export interface NumericCommitResult {
  draftText: string;
  numericValue: number;
}

/**
 * Cleans user-typed numeric text while allowing empty drafts and normal editing
 * (backspace, delete, multi-digit entry, cursor edits, optional decimals).
 */
export function sanitizeNumericDraft(
  raw: string,
  options: NumericSanitizeOptions = {}
): string {
  const { allowDecimal = false } = options;
  if (!raw) return '';

  let cleaned = '';
  let hasDecimal = false;

  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (allowDecimal && ch === '.' && !hasDecimal) {
      hasDecimal = true;
      cleaned += '.';
    }
  }

  if (!cleaned) return '';

  // Normalize redundant leading zeros for integers (e.g. "02" -> "2", "00" -> "0")
  // while preserving decimal drafts like "0." or "0.5".
  if (allowDecimal && cleaned.includes('.')) {
    const [intPart, fracPart] = cleaned.split('.');
    const normInt = intPart === '' ? '0' : intPart.replace(/^0+(?=\d)/, '');
    return `${normInt}.${fracPart}`;
  }

  return cleaned.replace(/^0+(?=\d)/, '');
}

/**
 * Evaluates an in-progress numeric draft for live calculation (subtotal, grand total, stock cap)
 * without forcing empty drafts back to minimum while the user is actively typing.
 */
export function evaluateNumericDraft(
  raw: string,
  options: NumericEvaluateOptions
): NumericEvaluateResult {
  const { allowDecimal = false, max } = options;
  const sanitized = sanitizeNumericDraft(raw, { allowDecimal });

  if (sanitized === '' || sanitized === '.') {
    return {
      draftText: sanitized,
      numericValue: 0,
      rawNumericValue: 0,
      exceededMax: false,
      isEmpty: true,
    };
  }

  const parsed = allowDecimal ? Number.parseFloat(sanitized) : Number.parseInt(sanitized, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      draftText: '',
      numericValue: 0,
      rawNumericValue: 0,
      exceededMax: false,
      isEmpty: true,
    };
  }

  if (max !== undefined && parsed > max) {
    return {
      draftText: String(max),
      numericValue: max,
      rawNumericValue: parsed,
      exceededMax: true,
      isEmpty: false,
    };
  }

  return {
    draftText: sanitized,
    numericValue: parsed,
    rawNumericValue: parsed,
    exceededMax: false,
    isEmpty: false,
  };
}

/**
 * Commits a numeric draft when the field loses focus (or submits), enforcing min/max bounds
 * and removing dangling decimal points.
 */
export function commitNumericDraft(
  raw: string,
  options: NumericCommitOptions
): NumericCommitResult {
  const { allowDecimal = false, min, max, fallback = min } = options;
  const sanitized = sanitizeNumericDraft(raw, { allowDecimal });

  if (sanitized === '' || sanitized === '.') {
    const boundedFallback =
      max !== undefined ? Math.min(max, Math.max(min, fallback)) : Math.max(min, fallback);
    return {
      draftText: String(boundedFallback),
      numericValue: boundedFallback,
    };
  }

  let parsed = allowDecimal ? Number.parseFloat(sanitized) : Number.parseInt(sanitized, 10);
  if (!Number.isFinite(parsed)) {
    parsed = fallback;
  }

  if (parsed < min) parsed = min;
  if (max !== undefined && parsed > max) parsed = max;

  return {
    draftText: String(parsed),
    numericValue: parsed,
  };
}
