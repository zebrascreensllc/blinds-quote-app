// Parse various unit formats (feet, inches, fractional)
export const parseUnits = (input) => {
  if (!input) return 0;
  input = input.trim().toUpperCase();
  
  // Match formats: 3'6", 3ft6in, 3ft 6in, 8' 8", etc.
  // ✅ FIX: this used to fire on ANY input containing a bare `"` even with NO
  // apostrophe at all - `['ft]*` matches zero-or-more of those chars, so the
  // regex engine backtracked into splitting a plain inches value like `83"`
  // into "feet"="8" + "inches"="3" (the LAST digit before the quote), then
  // computed 8*12+3=99 instead of 83. Same for `36"` -> 42, `10"` -> 12 -
  // any 2+-digit measurement written with the standard double-quote inches
  // mark, one of the most natural ways to type a measurement, silently fed
  // the wrong number straight into width/height surcharge tier lookups and
  // the same-size price-matching check. An apostrophe is the actual,
  // unambiguous feet marker - a bare `"` is inches, not feet-and-inches -
  // so this path now only runs when the input genuinely contains one.
  if (input.includes("'")) {
    const feetInchMatch = input.match(/(\d+)\s*'\s*(\d+)?\s*['"]?/);
    if (feetInchMatch) {
      const feet = parseInt(feetInchMatch[1]);
      const inches = feetInchMatch[2] ? parseInt(feetInchMatch[2]) : 0;
      return feet * 12 + inches;
    }
  }

  // ✅ FIX: a fraction with no whole-number part at all (e.g. "5/16", a
  // small measurement someone types without a leading "0") was silently
  // misread as the numerator alone - parseUnits('5/16') returned 5 (a 16x
  // overestimate of the true 0.3125) because the fractional-match regex
  // below always requires (and greedily consumes) a leading \d+ for the
  // whole-number group, leaving nothing for the fraction's own numerator to
  // match against. Checked as its own case, before that regex runs, so it
  // can never eat the fraction's digits.
  const fractionOnlyMatch = input.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fractionOnlyMatch && !input.includes("'") && !input.includes('FT')) {
    const numerator = parseInt(fractionOnlyMatch[1]);
    const denominator = parseInt(fractionOnlyMatch[2]);
    return denominator > 0 ? numerator / denominator : 0;
  }

  // Handle format like "83in 12/16" or "83 12/16" or "83.75"
  // ✅ FIX: the "in"/quote marker and the fraction used to sit in two
  // separately-optional pieces (`\s*(?:in|")?` then its own `(?:\s+...)?`),
  // so the first `\s*` greedily ate the single space between the whole
  // number and the fraction, leaving nothing for the fraction group's
  // `\s+` to match - the WHOLE fraction (e.g. "12/16") silently vanished
  // for the single most common input shape, "83 12/16", with no error and
  // no visible sign anything was wrong (parseUnits('83 12/16') returned 83,
  // not 83.75). Nesting the marker+fraction inside ONE optional group fixes
  // it - either that whole chunk matches or none of it does. Also added a
  // decimal branch ("40.5") for the same reason, and matched "IN" against
  // the already-uppercased input instead of lowercase "in", which never
  // matched. This fed directly into width/height surcharge tier lookups
  // and the same-size price-matching check - a `40 1/2` input has been
  // silently pricing as a plain `40` since this was written.
  const fractionalMatch = input.match(/(\d+)(?:\.(\d+))?(?:\s*(?:IN|")?\s*(\d+)\/(\d+))?/);
  if (fractionalMatch && !input.includes("'") && !input.includes("FT")) {
    const inches = parseInt(fractionalMatch[1]) || 0;
    const decimalPart = fractionalMatch[2] ? parseFloat(`0.${fractionalMatch[2]}`) : 0;
    const numerator = fractionalMatch[3] ? parseInt(fractionalMatch[3]) : 0;
    const denominator = fractionalMatch[4] ? parseInt(fractionalMatch[4]) : 1;
    const fraction = denominator > 0 ? numerator / denominator : 0;
    return inches + decimalPart + fraction;
  }

  // Match just inches or feet
  const justNumberMatch = input.match(/(\d+)/);
  if (justNumberMatch) {
    const num = parseInt(justNumberMatch[1]);
    if (input.includes("'") || input.includes('FT')) {
      return num * 12;
    }
    return num;
  }
  
  return 0;
};

// Format price range (min-max) with $ symbol
export const formatPrice = (min, max) => {
  if (min === undefined || max === undefined || isNaN(min) || isNaN(max)) {
    return '$0';
  }
  const minRounded = Math.round(min);
  const maxRounded = Math.round(max);
  return minRounded === maxRounded ? `$${minRounded}` : `$${minRounded}-$${maxRounded}`;
};

// Format currency with 2 decimals
export const formatCurrency = (value) => {
  return typeof value === 'number' ? value.toFixed(2) : '0.00';
};

// Format a dollar amount: 42.00 -> "42", 42.5 -> "42.50"
export const formatMoney = (num) => {
  const val = parseFloat(num);
  if (isNaN(val)) return '0';
  // Whole dollars drop the cents ($42); anything else keeps both digits
  // ($42.50, $1698.90) - "$1698.9" on a client invoice looked like a typo.
  return val.toFixed(2).replace(/\.00$/, '');
};

// True if v is a valid {min, max} custom range price override.
export const isRangeOverride = (v) => v !== null && typeof v === 'object' && typeof v.min === 'number' && typeof v.max === 'number';

// Formats either a plain number or a range override for display, including the "$" sign.
// Thousands commas for what the CLIENT reads ($1,603.06, $1,500-$1,650):
// invoice / quote PDF and Word, and the Copy text. Same rounding as
// formatMoney / formatPrice. Never use these to fill a text box - a typed
// "1,603.06" would not read back as a number.
// (Every digit run gets commas: cents are only ever 2 digits, so never touched.)
const withCommas = (text) => String(text).replace(/\d+/g, (d) => d.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
export const formatMoneyText = (num) => withCommas(formatMoney(num));
export const formatPriceText = (min, max) => withCommas(formatPrice(min, max));
export const formatPriceOverride = (v) => isRangeOverride(v) ? formatPrice(v.min, v.max) : `$${formatMoney(v)}`;

// Filters raw text input down to valid decimal number text as the user types
// (digits + at most one decimal point + max 2 decimal places). A plain text
// input (not type="number") avoids known mobile Safari/Chrome bugs where
// number inputs "stick" or revert on backspace/decimal entry.
export const filterNumericText = (raw) => {
  if (raw === '') return '';
  let filtered = raw.replace(/[^0-9.]/g, '');
  const parts = filtered.split('.');
  if (parts.length > 2) {
    filtered = parts[0] + '.' + parts.slice(1).join('');
  }
  const dotIndex = filtered.indexOf('.');
  if (dotIndex !== -1 && filtered.length - dotIndex - 1 > 2) {
    filtered = filtered.slice(0, dotIndex + 3);
  }
  return filtered;
};

// Format date to readable string
export const formatDate = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

// Generate unique ID
export const generateId = () => Math.random().toString(36).substr(2, 9);

// Create deep copy of object
export const deepCopy = (obj) => JSON.parse(JSON.stringify(obj));

// ---- Sizes typed on the QUOTE (2026-11-25) ---------------------------------
// parseUnits silently read "35-1/2", "35½" and "35 ¼" as 35, and "-5" as 5.
// parseUnits itself is NOT changed (saved quotes must keep their price), so
// new text is tidied before it is saved instead: normalizeSizeText turns the
// common ways of writing a size into the form parseUnits already reads, and
// sizeTextProblem says when the text still can't be read.
const UNICODE_FRACTIONS = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅓': '1/3', '⅔': '2/3' };

export function normalizeSizeText(text) {
  let s = String(text ?? '').trim();
  if (!s) return '';
  // Unicode fractions -> " 1/2" (35½ -> 35 1/2, ½ -> 1/2)
  s = s.replace(/[½¼¾⅛⅜⅝⅞⅓⅔]/g, ch => ` ${UNICODE_FRACTIONS[ch]}`);
  // Fraction slash / curly quotes from iPhone keyboards
  s = s.replace(/⁄/g, '/').replace(/[’′]/g, "'").replace(/[“”″]/g, '"');
  // 35-1/2 -> 35 1/2 (a dash between the inches and the fraction)
  s = s.replace(/(\d)\s*-\s*(\d+\s*\/\s*\d+)/g, '$1 $2');
  // tidy "1 / 2" -> "1/2" and repeated spaces
  s = s.replace(/(\d)\s*\/\s*(\d)/g, '$1/$2').replace(/\s+/g, ' ').trim();
  return s;
}

// null when the (normalized) size can be read, else a short reason.
export function sizeTextProblem(text) {
  const s = normalizeSizeText(text);
  if (!s) return 'missing';
  if (/cm|mm|\bm\b/i.test(s)) return '- use inches';
  if (s.startsWith('-')) return "can't be negative";
  const inches = String.raw`\d+(?:\.\d+)?(?: \d+/\d+)?`;
  const ok = new RegExp(String.raw`^(?:${inches}|\d+/\d+)\s*(?:"|in|inch|inches)?$`, 'i').test(s)
    || new RegExp(String.raw`^\d+\s*(?:'|ft)\s*(?:${inches})?\s*(?:"|in)?$`, 'i').test(s);
  if (!ok) return "can't be read";
  const fr = s.match(/(\d+)\/(\d+)/);
  if (fr && (parseInt(fr[2], 10) === 0 || parseInt(fr[1], 10) >= parseInt(fr[2], 10))) return "the fraction isn't right";
  if (!(parseUnits(s) > 0)) return 'must be more than 0';
  return null;
}

// ---- Sizes shown to the CLIENT (invoice / quote PDF and Word) -------------
// Sizes copied from a measurement sheet are in the supplier's sixteenths
// ("69 8/16", "34 14/16") and a typed size can carry an inch mark ("48\"").
// On a client document that read as "69 8/16" next to "69 1/2". This only
// changes how the size is SHOWN: the same number, written the usual way
// ("69 1/2", "34 7/8", "48"). Text that isn't a plain inch size (feet, an
// odd decimal like 35.3, anything unreadable) is shown as typed, minus a
// trailing inch mark, so nothing is ever rounded into a different size.
const reduceFraction = (num, den) => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const g = gcd(num, den);
  return `${num / g}/${den / g}`;
};

export function sizeForDisplay(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  if (/['’′]|ft|feet/i.test(raw)) return raw; // feet: exactly as typed
  const noMark = raw.replace(/\s*(?:"|”|″|inches|inch|in)\s*$/i, '').trim();
  // Only plain inch sizes are rewritten ("69 8/16", "35.5", "5/16"). Feet,
  // "35-1/2" and anything else unusual stay as typed (minus the inch mark).
  if (!/^(?:\d+(?: \d+\/\d+)?|\d+\.\d+|\d+\/\d+)$/.test(noMark)) return noMark || raw;
  const value = parseUnits(noMark);
  if (!(value > 0)) return noMark || raw;
  const sixteenths = value * 16;
  if (Math.abs(sixteenths - Math.round(sixteenths)) > 1e-9) return noMark;
  const whole = Math.floor(Math.round(sixteenths) / 16);
  const rem = Math.round(sixteenths) % 16;
  if (rem === 0) return String(whole);
  return whole > 0 ? `${whole} ${reduceFraction(rem, 16)}` : reduceFraction(rem, 16);
}

// A sales tax rate typed on the quote screen, in percent. "825" (the dot
// forgotten) used to be saved as 825% tax with no question (2026-12-16).
// Returns '' when fine, else what to tell the owner.
export const MAX_TAX_PERCENT = 15;
export function taxPercentProblem(percent) {
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) return 'Type the tax rate as a percent, e.g. 8.25.';
  if (percent > MAX_TAX_PERCENT) return `${percent}% tax looks wrong. Type the rate as a percent, e.g. 8.25 (not 825).`;
  return '';
}
