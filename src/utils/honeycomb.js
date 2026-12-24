// Honeycomb blinds (2026-12-24, owner's request). Everything that makes a
// honeycomb blind different from the other blind types lives here:
//   - its TYPE: Standard, Top to Bottom or Day & Night. Stored per window
//     group on a quote and per window on a measurement sheet as
//     `honeycombStyle` ('' = Standard). It is only ever read when the blind is
//     a honeycomb, so a value left over from an earlier fabric never counts.
//   - its price list (data/honeycombData.js), which depends on the type.
//   - the supplier's own billing rules (minimum area, wide blinds).
//   - no cassette: S1 / V3 / S3 PLUS are for roller and zebra blinds.
// Imports only the honeycomb price list, so the quote screens, pricing and the
// supplier sheet can all use it (see the isolation note in measurementUtils.js).
import { HONEYCOMB_FABRICS } from '../data/honeycombData';

export const HONEYCOMB = 'Honeycomb';

export const HONEYCOMB_STYLES = [
  { id: '', label: 'Standard', supplierLabel: 'Standard', priceField: 'manual' },
  { id: 'TopDown', label: 'Top to Bottom', supplierLabel: 'Top Down Bottom Up', priceField: 'topDown' },
  { id: 'DayNight', label: 'Day & Night', supplierLabel: 'Day & Night', priceField: 'dayNight' }
];

const styleOf = (value) => HONEYCOMB_STYLES.find(s => s.id === value) || HONEYCOMB_STYLES[0];

/** The stored style, cleaned: anything unknown or missing is Standard (''). */
export const honeycombStyleOf = (windowOrRow) => styleOf(windowOrRow && windowOrRow.honeycombStyle).id;
export const honeycombStyleLabel = (windowOrRow) => styleOf(windowOrRow && windowOrRow.honeycombStyle).label;

const BY_NUMBER = new Map(HONEYCOMB_FABRICS.map(f => [f.number, f]));
export const findHoneycombFabric = (number) => BY_NUMBER.get(String(number || '').trim().toUpperCase()) || null;
/** A 93xxx number that isn't on the list (a new colour, or a typo) is still a honeycomb: no other blind type uses 93xxx. */
export const looksLikeHoneycombFabric = (number) => /^93\d{3}[A-Z]?\d?$/.test(String(number || '').trim().toUpperCase());

const splitFabrics = (text) => String(text || '').split(',').map(f => f.trim()).filter(Boolean);
/** Does this typed fabric text ("93020A, 82086K") contain a honeycomb fabric? */
export const hasHoneycombFabric = (fabricText) => splitFabrics(fabricText).some(looksLikeHoneycombFabric);
/** "26 mm Blackout" for the honeycomb fabrics typed, '' if none is on the list. */
export const honeycombFabricNames = (fabricText) => (
  [...new Set(splitFabrics(fabricText).map(f => findHoneycombFabric(f)?.name).filter(Boolean))].join(', ')
);

/** Cell sizes in mm the supplier lists for a honeycomb fabric: ['26'], or ['38', '45'] for a "38 / 45 mm" one. [] if unknown. */
export const honeycombCellSizes = (number) => {
  const m = /^([\d /]+) mm /.exec(findHoneycombFabric(number)?.name || '');
  return m ? m[1].split('/').map(s => s.trim()) : [];
};

// ---- Which blinds are honeycomb --------------------------------------------
const typesOf = (room) => (Array.isArray(room && room.blindTypes) ? room.blindTypes : []);
/** The room is a honeycomb, or honeycomb is one of the types it is choosing between. */
export const isHoneycombRoom = (room) => typesOf(room).includes(HONEYCOMB);
/** The room can only be honeycomb (so it has no cassette). */
export const isOnlyHoneycombRoom = (room) => isHoneycombRoom(room) && typesOf(room).every(t => t === HONEYCOMB);
export const isHoneycombRow = (row) => !!row && row.blindType === HONEYCOMB;

// ---- Names -----------------------------------------------------------------
/**
 * Adds the type to a blind-type text: "Honeycomb - Day & Night",
 * "Roller / Honeycomb - Day & Night". Standard is only written out for the
 * supplier (who must never have to guess). Text without Honeycomb is unchanged.
 */
export function blindTypeWithStyle(blindTypeText, windowOrRow, { supplier = false } = {}) {
  const text = String(blindTypeText ?? '');
  if (!text.includes(HONEYCOMB)) return text;
  const style = styleOf(windowOrRow && windowOrRow.honeycombStyle);
  if (style.id === '' && !supplier) return text;
  return text.replace(HONEYCOMB, `${HONEYCOMB} - ${supplier ? style.supplierLabel : style.label}`);
}

// ---- Fabrics that aren't made in every type --------------------------------
/** true when the supplier's list has this fabric but not in this type (e.g. a sheer in Day & Night). */
export function isStyleUnavailable(fabricNumber, windowOrRow) {
  const fabric = findHoneycombFabric(fabricNumber);
  return !!fabric && fabric[styleOf(windowOrRow && windowOrRow.honeycombStyle).priceField] === null;
}

/** Problems that must be fixed before a quote is saved, one line each. */
export function honeycombRoomProblems(rooms) {
  const out = [];
  (rooms || []).filter(isHoneycombRoom).forEach(room => {
    const seen = new Set();
    (room.windowGroups || []).forEach(group => splitFabrics(room.fabricInput).forEach(f => {
      if (!isStyleUnavailable(f, group)) return;
      const line = `${String(room.name || '').trim() || 'A room'}: ${f.toUpperCase()} (${findHoneycombFabric(f).name}) is not made in ${honeycombStyleLabel(group)}`;
      if (!seen.has(line)) { seen.add(line); out.push(line); }
    }));
  });
  return out;
}

// ---- Price -----------------------------------------------------------------
// The supplier's rules: each blind is billed for at least 1.0 sq m (the other
// blind types: 1.5), and a blind more than 1.8 times as wide as it is high
// adds 30% to its fabric value.
export const HONEYCOMB_MIN_AREA = 1.0;
export const HONEYCOMB_WIDE_RATIO = 1.8;
export const HONEYCOMB_WIDE_FACTOR = 1.3;

/** Every price per sq m for this window's type (for an estimate with no fabric yet). */
export const honeycombPrices = (group) => {
  const field = styleOf(group && group.honeycombStyle).priceField;
  return HONEYCOMB_FABRICS.map(f => f[field]).filter(p => p !== null);
};

/**
 * Price per sq m of one fabric in this window's type. A number that isn't on
 * the list (or isn't made in this type) uses the highest price for the type,
 * so it is never undercharged - the same rule the other blind types follow.
 */
export const honeycombPrice = (fabricNumber, group) => {
  const fabric = findHoneycombFabric(fabricNumber);
  const price = fabric ? fabric[styleOf(group && group.honeycombStyle).priceField] : null;
  return price === null ? Math.max(...honeycombPrices(group)) : price;
};

/** What the supplier bills for the blind itself. width / height in inches. */
export const honeycombBlindCost = (width, height, pricePerSqm) => (
  Math.max(HONEYCOMB_MIN_AREA, (width * height) / 1550) * pricePerSqm
  * (height > 0 && width > height * HONEYCOMB_WIDE_RATIO ? HONEYCOMB_WIDE_FACTOR : 1)
);
