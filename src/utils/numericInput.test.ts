import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeNumericDraft,
  evaluateNumericDraft,
  commitNumericDraft,
} from './numericInput';

test('Quantity typing supports replacing 1 with 2, 10, 12, 13, 25, 100 and clearing', () => {
  // User clears field with backspace -> stays empty while typing
  const cleared = evaluateNumericDraft('', { allowDecimal: false, min: 1 });
  assert.equal(cleared.draftText, '');
  assert.equal(cleared.isEmpty, true);
  assert.equal(cleared.numericValue, 0);

  // Typing 2, 10, 12, 13, 25, 100 produces exact integer values
  for (const qty of ['2', '10', '12', '13', '25', '100']) {
    const res = evaluateNumericDraft(qty, { allowDecimal: false, min: 1 });
    assert.equal(res.draftText, qty);
    assert.equal(res.numericValue, Number(qty));
    assert.equal(res.exceededMax, false);
  }

  // Leading zero normalization ("02" -> "2")
  assert.equal(sanitizeNumericDraft('02', { allowDecimal: false }), '2');
  assert.equal(sanitizeNumericDraft('0013', { allowDecimal: false }), '13');

  // Non-digit characters are stripped cleanly
  assert.equal(sanitizeNumericDraft('12abc.5', { allowDecimal: false }), '125');
});

test('Quantity enforces stock max cap and blur restores minimum 1 when empty or 0', () => {
  const capped = evaluateNumericDraft('18', { allowDecimal: false, min: 1, max: 10 });
  assert.equal(capped.exceededMax, true);
  assert.equal(capped.rawNumericValue, 18);
  assert.equal(capped.numericValue, 10);
  assert.equal(capped.draftText, '10');

  const committedEmpty = commitNumericDraft('', { allowDecimal: false, min: 1 });
  assert.equal(committedEmpty.numericValue, 1);
  assert.equal(committedEmpty.draftText, '1');

  const committedZero = commitNumericDraft('0', { allowDecimal: false, min: 1 });
  assert.equal(committedZero.numericValue, 1);
  assert.equal(committedZero.draftText, '1');
});

test('Rate and Discount support clearing, decimals, leading zero cleanup, and blur commit to 0', () => {
  assert.equal(sanitizeNumericDraft('050', { allowDecimal: true }), '50');
  assert.equal(sanitizeNumericDraft('0.5', { allowDecimal: true }), '0.5');
  assert.equal(sanitizeNumericDraft('12.50', { allowDecimal: true }), '12.50');
  assert.equal(sanitizeNumericDraft('12.5.9', { allowDecimal: true }), '12.59');

  const trailingDot = evaluateNumericDraft('45.', { allowDecimal: true, min: 0 });
  assert.equal(trailingDot.draftText, '45.');
  assert.equal(trailingDot.numericValue, 45);

  const committedDot = commitNumericDraft('45.', { allowDecimal: true, min: 0 });
  assert.equal(committedDot.draftText, '45');
  assert.equal(committedDot.numericValue, 45);

  const committedEmpty = commitNumericDraft('', { allowDecimal: true, min: 0 });
  assert.equal(committedEmpty.draftText, '0');
  assert.equal(committedEmpty.numericValue, 0);
});
