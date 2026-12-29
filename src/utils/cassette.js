// Cassette: the supplier's cassette names (Supplier Measurements) and the
// cassette chosen on a quote (2026-11-24). Imports only parseUnits, so the
// quote screens, pricing, the invoice and the supplier sheet can all use it
// without crossing the quote / measurement isolation line.
import { parseUnits } from './formatters';

export const CASSETTE_S1 = 'Fabric inserted top (S1) and Type C Fabric wrapped';
export const CASSETTE_S3 = 'Fabric inserted top (S3 PLUS) and Type C Fabric wrapped';
export const CASSETTE_OPTIONS = [
  'Fabric Wrapped (V3) and Type C Fabric wrapped',
  'Fabric Wrapped (V3) - White and Type C Fabric wrapped',
  'Fabric Wrapped (V3) - Grey and Type C Fabric wrapped',
  'Fabric Wrapped (V3) - Black and Type C Fabric wrapped',
  '(V3) - White and Type C Fabric wrapped',
  '(V3) - Grey and Type C Fabric wrapped',
  '(V3) - Black and Type C Fabric wrapped',
  CASSETTE_S1,
  CASSETTE_S3,
  'Custom'
];
export const DEFAULT_CASSETTE = CASSETTE_S1;
// Roman blinds have their own cassettes (owner, 2026-12-29). A Roman window's
// Standard is just "Standard", at any height: it is '' on a quote (like every
// other blind) and written out on the sheet.
export const ROMAN_STANDARD_CASSETTE = 'Standard';
export const ROMAN_CASSETTE_OPTIONS = [
  'V3 with fabric wrap',
  'V3 without fabric wrap',
  'S3 with fabric wrap',
  'S3 without fabric wrap'
];
const isKnownCassette = (c) => CASSETTE_OPTIONS.includes(c) || ROMAN_CASSETTE_OPTIONS.includes(c);
// Height threshold (inches) above which a window needs the bigger S3 PLUS
// cassette by default instead of the standard S1.
export const CASSETTE_S3_HEIGHT_THRESHOLD = 90;

// ---- Cassette chosen on the QUOTE (2026-11-24) ----------------------------
// A quote window group can carry group.cassette (one of CASSETTE_OPTIONS) and
// group.cassetteCustomText. '' (or missing, on quotes saved before this
// existed) means "Standard": S1, or S3 PLUS over the height threshold - the
// same default a sheet row has always got. Both the quote screens and the
// sheet builders use these helpers so the rule lives in one place.

/** The standard cassette for a window of this height (typed text or inches). */
export function autoCassetteForHeight(height) {
  const h = typeof height === 'number' ? height : parseUnits(String(height ?? ''));
  return (Number.isFinite(h) ? h : 0) > CASSETTE_S3_HEIGHT_THRESHOLD ? CASSETTE_S3 : CASSETTE_S1;
}

/** true when a quote group has a real cassette chosen (not Standard). */
export function hasChosenCassette(group) {
  const c = group && group.cassette;
  if (!c || !isKnownCassette(c)) return false;
  return c !== 'Custom' || !!String(group.cassetteCustomText || '').trim();
}

/** Can this cassette go on this kind of blind? ('' = Standard, always.) */
export const cassetteFits = (value, roman) => (
  !value || (roman ? value === ROMAN_STANDARD_CASSETTE || ROMAN_CASSETTE_OPTIONS.includes(value) : CASSETTE_OPTIONS.includes(value))
);

/**
 * The cassette fields for a window whose blind became a Roman, or stopped
 * being one. V3 / S3 carry over (same price); anything without an exact match
 * (Custom, or a "without fabric wrap" going back to Roller) becomes Standard.
 * A cassette that already fits is left alone.
 */
export function cassetteForBlind(group, roman) {
  const c = (group && group.cassette) || '';
  if (cassetteFits(c, roman)) return { cassette: c, cassetteCustomText: (group && group.cassetteCustomText) || '' };
  let next = '';
  if (roman) {
    if (c.includes('(V3)')) next = c.startsWith('Fabric Wrapped') ? ROMAN_CASSETTE_OPTIONS[0] : ROMAN_CASSETTE_OPTIONS[1];
    else if (c === CASSETTE_S3) next = ROMAN_CASSETTE_OPTIONS[2];
  } else if (c === ROMAN_CASSETTE_OPTIONS[0]) next = CASSETTE_OPTIONS[0];
  else if (c === ROMAN_CASSETTE_OPTIONS[2]) next = CASSETTE_S3;
  return { cassette: next, cassetteCustomText: '' };
}

/** The same for a measurement-sheet row, where Standard is written out by name. */
export function rowCassetteForBlind(row, roman) {
  const height = String(row.quotedHeight ?? '').trim() || row.height;
  // A tall Roller window's standard S3 PLUS is Standard, not a chosen S3.
  if (roman && row.cassette === autoCassetteForHeight(height)) return { cassette: ROMAN_STANDARD_CASSETTE, cassetteCustomText: '' };
  const next = cassetteForBlind(row, roman);
  return next.cassette ? next : { cassette: roman ? ROMAN_STANDARD_CASSETTE : autoCassetteForHeight(height), cassetteCustomText: '' };
}

/** { cassette, cassetteCustomText } a sheet row gets from a quote group. */
export function cassetteFromQuoteGroup(group, roman = false) {
  if (hasChosenCassette(group)) {
    return { cassette: group.cassette, cassetteCustomText: group.cassette === 'Custom' ? String(group.cassetteCustomText || '').trim() : '' };
  }
  return { cassette: roman ? ROMAN_STANDARD_CASSETTE : autoCassetteForHeight(group && group.height), cassetteCustomText: '' };
}

/**
 * { cassette, cassetteCustomText } for a quote group built from a sheet row.
 * A row that still has the standard cassette for the quoted height stays
 * Standard ('') so regenerating a quote never turns an old quote's default
 * into an explicit choice (which could change its price).
 */
export function quoteCassetteFromRow(row, quotedHeight, srcGroup = null) {
  const c = row && row.cassette;
  // (a Roman row's 'Standard' is not a choice either)
  if (!c || !isKnownCassette(c)) return { cassette: '', cassetteCustomText: '' };
  if (c === 'Custom') {
    const text = String(row.cassetteCustomText || '').trim();
    return text ? { cassette: 'Custom', cassetteCustomText: text } : { cassette: '', cassetteCustomText: '' };
  }
  // The quote already chose this exact cassette: keep its choice.
  if (hasChosenCassette(srcGroup) && srcGroup.cassette === c) return { cassette: c, cassetteCustomText: '' };
  const h = String(quotedHeight ?? '').trim() || String(row.quotedHeight ?? '').trim() || String(row.height ?? '').trim();
  if (c === autoCassetteForHeight(h)) return { cassette: '', cassetteCustomText: '' };
  return { cassette: c, cassetteCustomText: '' };
}

/** Short on-screen name: drops the shared " and Type C Fabric wrapped" tail. */
export function cassetteShortName(value, customText) {
  if (!value) return '';
  if (value === 'Custom') return String(customText || '').trim() || 'Custom';
  return value.replace(/ and Type C Fabric wrapped$/, '');
}

/** What a quote group shows: its chosen cassette, or "Standard (S1)" / "Standard (S3 PLUS)". */
export function quoteCassetteLabel(group, roman = false) {
  if (hasChosenCassette(group)) return cassetteShortName(group.cassette, group.cassetteCustomText);
  if (roman) return ROMAN_STANDARD_CASSETTE;
  return autoCassetteForHeight(group && group.height) === CASSETTE_S3 ? 'Standard (S3 PLUS)' : 'Standard (S1)';
}

// ---- Cassette price (owner, 2026-11-24) ------------------------------------
// S1 is the default and costs nothing extra. V3 (every V3 option) and S3 PLUS
// cost the supplier $6 per square meter, added to the window's COST exactly
// like the fabric (same area, same 1.5 sq m minimum), so the client price
// goes up by the same amount and the profit per window doesn't change.
// Custom: $0 extra (unknown) - set the window's price by hand if it costs more.
//
// Old quotes never change price: they have no chosen cassette, and the
// Standard S3 PLUS that tall windows get is only charged when the quote's own
// pricing snapshot says CHARGE_AUTO_S3_CASSETTE: true (new quotes only).
export const CASSETTE_UPGRADE_PER_SQM = 6;
const UPGRADE_CASSETTES = new Set([...CASSETTE_OPTIONS.filter(c => c.includes('(V3)') || c === CASSETTE_S3), ...ROMAN_CASSETTE_OPTIONS]);

/** true when this cassette option costs extra (V3 family, S3 PLUS). */
export const isUpgradeCassette = (value) => UPGRADE_CASSETTES.has(value);

/** Extra supplier cost per square meter for this window's cassette (0 = none). */
export function cassetteUpgradePerSqm(group, pricing) {
  const p = pricing || {};
  const rate = typeof p.CASSETTE_UPGRADE_PER_SQM === 'number' ? p.CASSETTE_UPGRADE_PER_SQM : CASSETTE_UPGRADE_PER_SQM;
  if (hasChosenCassette(group)) return isUpgradeCassette(group.cassette) ? rate : 0;
  if (p.CHARGE_AUTO_S3_CASSETTE !== true) return 0;
  return autoCassetteForHeight(group && group.height) === CASSETTE_S3 ? rate : 0;
}
