// ============================================================================
// Supplier Measurement Sheet - isolated utility functions
// ============================================================================
// Deliberately has ZERO imports from utils/pricing.js, utils/constants.js, or
// data/pricingData.js. The only thing this feature reads from the main app is
// a plain quote object (rooms/windowGroups/fabric/client name) passed in from
// App.js - it never reads or writes quote pricing state, and nothing in the
// quoting/calculation engine ever imports from this file. A bug here cannot
// break quote generation, pricing, or saving, and vice versa.
// ============================================================================

import { parseUnits } from './formatters';
import { DEFAULT_CASSETTE, cassetteFromQuoteGroup } from './cassette';
import { isSmallMotor, SMALL_MOTOR_SHEET_TYPE } from './smallMotor';
import { isRomanRoom } from './roman';
import { isHoneycombRow, isStyleUnavailable, honeycombStyleOf, honeycombStyleLabel, blindTypeWithStyle } from './honeycomb';
import { quoteMotorOnlyItems, motorOnlySheetType, MOTOR_ONLY_BLIND_TYPE, DEFAULT_MOTOR_ONLY_KIND, isMotorOnlyKind } from './motorOnly';

// Motor-only rows (a motor sold with no blind, see utils/motorOnly.js):
// row.motorOnly = the kind ('small' | 'zigbee' | 'cordless'), row.motor = the
// supplier's motor type. They need no width/height/fabric/cassette/mount.
export const isMotorOnlyRow = (row) => !!(row && row.motorOnly);

// ---- Dropdown option constants -------------------------------------------

// Chain wand options are manual (no motor) windows - the owner asked for them
// at the bottom of the list (2026-11-14). Use isManualMotor() for every
// "is this window manual?" check, never `motor === 'Manual'`.
export const CHAIN_WAND_OPTIONS = [
  'Manual - Chain wand - White',
  'Manual - Chain wand - Sage',
  'Manual - Chain wand - Grey',
  'Manual - Chain wand - Black'
];
// 'Custom' is a typed-in SMART (motor) type. 'Manual - Custom' is a typed-in
// MANUAL detail, e.g. a custom chain length "chain 6ft" (2026-11-16: a custom
// chain typed under 'Custom' showed as Smart). Both keep the text in
// row.motorCustomText.
export const MANUAL_CUSTOM_MOTOR = 'Manual - Custom';
// A Cordless blind (no chain, no motor) - a quote choice that is priced
// higher than Manual. Before 2026-12-16 the sheet had no Cordless option, so a
// cordless window reached the supplier as plain "Manual" (a chain blind) and a
// quote made back from the sheet re-priced it as Manual. It is a manual-type
// window (no remote) and exports as Manual + Motor-type "Cordless".
export const CORDLESS_MOTOR = 'Cordless';
// 'Small motor' (2026-11-26) is a Smart type (needs a remote like any motor);
// the quote prices it at $65 instead of $80 - see utils/smallMotor.js.
export const MOTOR_OPTIONS = ['Manual', CORDLESS_MOTOR, 'motor-recharge', 'motor-Zigbee', 'motor-wire-zigbee', SMALL_MOTOR_SHEET_TYPE, 'Custom', ...CHAIN_WAND_OPTIONS, MANUAL_CUSTOM_MOTOR];
export const isManualMotor = motor => motor === 'Manual' || motor === CORDLESS_MOTOR || motor === MANUAL_CUSTOM_MOTOR || CHAIN_WAND_OPTIONS.includes(motor);
export const isCustomMotor = motor => motor === 'Custom' || motor === MANUAL_CUSTOM_MOTOR;
// Dropdown text only - the stored value stays the plain option.
export const motorOptionLabel = opt => opt === 'Custom' ? 'Custom (Smart / motor)' : opt === MANUAL_CUSTOM_MOTOR ? 'Manual - Custom (e.g. chain length)' : opt;
// Typed text that clearly describes a manual window - used only to warn when
// it is typed under the Smart 'Custom' option.
export const looksManualText = text => /\b(chain|manual|wand|cord|crank)/i.test(text || '');
// What a row's motor reads as on screen (custom text instead of "Custom").
export function motorDisplay(row) {
  if (row.motor === 'Custom') return row.motorCustomText || 'Custom';
  if (row.motor === MANUAL_CUSTOM_MOTOR) return manualCustomText(row.motorCustomText);
  return row.motor;
}
function manualCustomText(text) {
  const t = (text || '').trim();
  if (!t) return MANUAL_CUSTOM_MOTOR;
  return /^manual\b/i.test(t) ? t : `Manual - ${t}`;
}
export const DEFAULT_MOTOR_TYPE = 'motor-Zigbee';

// ✅ NEW: Solar went from a plain yes/no to naming which panel/wire was
// used - blank/false means "no solar", same falsy-check semantics every
// existing consumer already relies on (row.solar is read with a plain
// `if (row.solar)` everywhere, so this is a drop-in superset, not a
// breaking change to any existing check).
export const SOLAR_PANEL_OPTIONS = ['AOK', 'G3 - Regular wire', 'G3 - 1meter wire'];

// Cassette options and the quote-side cassette helpers live in cassette.js
// (no imports at all) so the quote, the invoice and this file share ONE list.
export {
  CASSETTE_OPTIONS, DEFAULT_CASSETTE, CASSETTE_S3_HEIGHT_THRESHOLD,
  autoCassetteForHeight, hasChosenCassette, cassetteFromQuoteGroup,
  quoteCassetteFromRow, cassetteShortName, quoteCassetteLabel
} from './cassette';
// Picking this mount asks how many extended brackets each window needs
// (row.extendedBrackets). The count is shown next to the mount everywhere
// (screen + CSV/Excel via mountDisplay) and the export is blocked until it's set.
export const EXTENDED_BRACKETS_MOUNT = 'Outside - No Deduction - with Extended Brackets';

// Whole number >= 1, or null. Accepts a number or typed text.
export function parseBracketCount(value) {
  const str = String(value ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const n = parseInt(str, 10);
  return n >= 1 ? n : null;
}

export function needsBracketCount(row) {
  return row.mount === EXTENDED_BRACKETS_MOUNT;
}

// What the supplier sees in the MOUNT column.
export function mountDisplay(row) {
  if (!needsBracketCount(row)) return row.mount;
  const n = parseBracketCount(row.extendedBrackets);
  return n ? `${row.mount} - ${n} extended bracket${n > 1 ? 's' : ''}` : row.mount;
}

export const MOUNT_OPTIONS = [
  'Inside',
  'Inside-side',
  'Inside - No deduction',
  'Inside - only height deduction',
  'Inside - Side Mount - with Brackets',
  'Outside - No deduction',
  'Outside - only height deduction',
  EXTENDED_BRACKETS_MOUNT,
  'Outside - stand deduction'
];
export const DEFAULT_MOUNT = 'Inside';

// ---- Per-window Mount / Side (2026-12-10, owner's request) ----------------
// The window card in Supplier Measurements sets these right next to width and
// height. They write the SAME fields, with the SAME side effects, as the bulk
// Mount / Motor Side / Chain Side tools, so both ways of changing a window
// always agree.

// Which side field a window uses: motorSide for a motorized window, chainSide
// for a Manual (chain) one - the same split buildRowExportFields reads.
export function sideFieldFor(row) {
  return isManualMotor(row.motor) ? 'chainSide' : 'motorSide';
}

// 'Left' or 'Right' (Right = '' = the default, never exported).
export function windowSide(row) {
  return row[sideFieldFor(row)] === 'Left' ? 'Left' : 'Right';
}

// Patch for updateRow. Only the window's own side field is written.
export function sidePatch(row, side) {
  return { [sideFieldFor(row)]: side === 'Left' ? 'Left' : '' };
}

// Patch for updateRow. Like the bulk tool, any mount other than Extended
// Brackets clears the bracket count so a stale number can't follow the
// window; staying on Extended Brackets keeps the count already typed.
export function mountPatch(row, mount) {
  const keepCount = mount === EXTENDED_BRACKETS_MOUNT && row.mount === EXTENDED_BRACKETS_MOUNT;
  return { mount, extendedBrackets: keepCount ? (row.extendedBrackets ?? null) : null };
}

// Choices for the window card's Mount dropdown: the standard list, plus the
// window's current mount when it is a custom one typed in the bulk tool (so
// the dropdown shows it instead of silently showing a different mount).
export function mountChoicesFor(row) {
  const current = row.mount || DEFAULT_MOUNT;
  return MOUNT_OPTIONS.includes(current) ? MOUNT_OPTIONS : [...MOUNT_OPTIONS, current];
}

// Short note for a collapsed window card, listing only what is NOT default,
// e.g. "Outside - No deduction · Chain Left". '' when everything is default.
export function windowMountSideNote(row) {
  const parts = [];
  const mount = row.mount || DEFAULT_MOUNT;
  if (mount !== DEFAULT_MOUNT) parts.push(mountDisplay({ ...row, mount }));
  if (windowSide(row) === 'Left') parts.push(`${sideFieldFor(row) === 'chainSide' ? 'Chain' : 'Motor'} Left`);
  return parts.join(' · ');
}

// Same-room size difference beyond this (in inches) gets flagged as a likely typo.
// Tuned against a real example: siblings within ~1/16"-1/8" of each other are normal,
// a window off by 13/16" from the rest of its room is almost always a mistake.
// ✅ CHANGED: tightened from 0.75 to 0.5 inch per explicit request - a real
// incident where a typo (33 4/16" instead of 32 4/16") in a group whose
// other windows were 32 12/16"/32 15/16" needed the whole blind reordered
// because it wasn't caught in time.
export const SIZE_OUTLIER_THRESHOLD_INCHES = 0.5;

// ---- Measurement parsing & validation -------------------------------------

/**
 * Parses a measurement string in the format this business actually uses:
 *   "34"       -> whole inches only
 *   "34 5/16"  -> whole + sixteenths (the normal case)
 *   "5/16"     -> fraction only, no whole part
 * The denominator must be EXACTLY 16 - this business always measures to the
 * nearest sixteenth, so anything else (5/15, 5/17) is treated as a typo and
 * flagged, not silently accepted. (1/2, 1/4, 1/8, ½, 35-1/2 and exact
 * decimals are converted to sixteenths by toSixteenths as they're typed.)
 *
 * Returns { valid, decimal, message }. Empty string is treated as "not yet
 * entered" - valid, but decimal is null.
 */
export function validateMeasurementFormat(text) {
  const trimmed = (text || '').trim();
  if (trimmed === '') {
    return { valid: true, decimal: null, message: null };
  }

  // Whole number only, e.g. "34". A window can't be 0 inches: "0" used to pass
  // and reach the supplier file as a size (2026-12-16).
  if (/^\d+$/.test(trimmed)) {
    const n = parseInt(trimmed, 10);
    if (n < 1) return { valid: false, decimal: null, message: `"${trimmed}" - a window can't be ${n} inches. Check for a typo.` };
    return { valid: true, decimal: n, message: null };
  }

  // Whole + fraction ("34 5/16") or fraction alone ("5/16")
  const match = trimmed.match(/^(\d+\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (match) {
    const whole = match[1] ? parseInt(match[1].trim(), 10) : 0;
    const numerator = parseInt(match[2], 10);
    const denominator = parseInt(match[3], 10);

    if (denominator !== 16) {
      return {
        valid: false,
        decimal: null,
        message: `"${trimmed}" - the denominator must be 16 (e.g. 5/16), not ${denominator}. Check for a typo.`
      };
    }
    if (numerator <= 0 || numerator >= 16) {
      return {
        valid: false,
        decimal: null,
        message: `"${trimmed}" - ${numerator}/16 isn't valid, numerator must be 1-15.`
      };
    }
    // A fraction with no whole inches ("5/16") is a missing number, not a window.
    if (whole < 1) return { valid: false, decimal: null, message: `"${trimmed}" is less than 1 inch - the whole inches are missing (e.g. 34 5/16).` };
    return { valid: true, decimal: whole + numerator / 16, message: null };
  }

  return {
    valid: false,
    decimal: null,
    message: `"${trimmed}" doesn't look like a measurement. Use a format like 34 5/16.`
  };
}

/**
 * Rewrites a measurement typed in halves, quarters or eighths into the
 * sixteenths this business sends the supplier: "70 1/2" -> "70 8/16",
 * "3/4" -> "12/16", "34 7/8\"" -> "34 14/16". A trailing inch mark is
 * dropped ("34\"" -> "34"). Anything else comes back unchanged, so a real
 * typo (5/15, 1/3) is still caught by validateMeasurementFormat.
 *
 * Safe to run on every keystroke: 2, 4 and 8 can never be the start of
 * "16", so a value is only rewritten once its denominator is complete.
 */
const SHEET_UNICODE_FRACTIONS = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };

// ✅ 2026-11-25: also "35-1/2" / "35-5/16" (dash between inches and the
// fraction) and "35½" / "35 ¾" (one-character fractions from the iPhone
// keyboard), which used to be rejected. With { final: true } (when the box
// is left) an exact decimal is converted too: "35.5" -> "35 8/16",
// "35.25" -> "35 4/16". Decimals are never converted while typing, because
// "35.5" may still be on its way to "35.56".
export function toSixteenths(text, { final = false } = {}) {
  if (typeof text !== 'string') return text;
  let input = text;
  if (/[½¼¾⅛⅜⅝⅞]/.test(input)) input = input.replace(/\s*([½¼¾⅛⅜⅝⅞])/g, (_, ch) => ` ${SHEET_UNICODE_FRACTIONS[ch]}`).trim();
  input = input.replace(/^(\s*\d+)\s*-\s*(\d+\s*\/)/, '$1 $2');
  if (final) {
    const dec = input.match(/^\s*(\d+)\.(\d+)\s*(?:"|”|in|inch|inches)?\s*$/i);
    if (dec) {
      const sixteenths = parseFloat(`0.${dec[2]}`) * 16;
      if (Math.abs(sixteenths - Math.round(sixteenths)) < 1e-9) {
        const n = Math.round(sixteenths);
        return n === 0 ? dec[1] : `${dec[1]} ${n}/16`;
      }
    }
  }
  // Dash or ½-style input was rewritten to "35 1/2": finish it the normal way.
  if (input !== text) return toSixteenths(input);
  const m = text.match(/^\s*(\d+\s+)?(\d+)\s*\/\s*(2|4|8)\s*(?:"|”|in|inch|inches)?\s*$/i);
  if (m) {
    const numerator = parseInt(m[2], 10);
    const denominator = parseInt(m[3], 10);
    if (numerator <= 0 || numerator >= denominator) return text;
    const sixteenths = `${numerator * (16 / denominator)}/16`;
    return m[1] ? `${m[1].trim()} ${sixteenths}` : sixteenths;
  }
  const inchMark = text.match(/^\s*(\d+(?:\s+\d+\s*\/\s*16)?)\s*(?:"|”)\s*$/);
  if (inchMark) return inchMark[1];
  return text;
}

/**
 * Derives a "room family" from a location name by stripping a trailing
 * number - "Living 1" / "Living 2" / "Living 3" (space before the number)
 * AND "bf1" / "bf2" / "master1" / "master4" (no space) all normalize to
 * "Living" / "bf" / "master". Rooms named the exact same thing already
 * group correctly without this (that's the common case, e.g. a quote-
 * derived "Living Room" on every window in it); this exists for Bulk
 * Measurements' manual entry, where each window's Location is typed
 * individually and someone numbering them by hand still expects them
 * compared as one room, not treated as unrelated single-window "rooms".
 * ✅ FIX: required a space before the trailing digits (`\s+\d+$`), so a
 * genuinely common naming style with no space at all ("bf1"-"bf4",
 * "master1"-"master4") never stripped to anything, meaning every one of
 * those windows was its own separate "room" of exactly 1 - the outlier
 * check below only ever compares 2+ measurements in the same room, so it
 * silently never had anything to compare and never warned, no matter how
 * different the sizes actually were.
 */
function normalizeRoomKey(locationBase) {
  const trimmed = (locationBase || '').trim();
  const stripped = trimmed.replace(/\s*\d+$/, '');
  return stripped || trimmed;
}

/**
 * ✅ FIX: a sheet can combine rows from SEVERAL different quotes at once
 * ("Select Quote(s)" explicitly supports picking multiple - "handy when
 * several clients confirm the same week"). The outlier/mixed-fabric checks
 * below used to group purely by normalizeRoomKey(locationBase), with no
 * awareness of which quote/client a row came from - two unrelated clients
 * who both happened to name a room "Living Room" would get their windows
 * compared against EACH OTHER's sizes and fabric, producing a confusing,
 * wrong warning for two completely unrelated jobs. Scoping by sourceQuoteId
 * (falling back to clientName for manually-added "Start blank" rows, which
 * have no source quote) keeps every comparison within one actual job.
 */
function roomScopeKey(row) {
  return `${row.sourceQuoteId || (row.clientName || '').trim()}::${normalizeRoomKey(row.locationBase)}`;
}

/**
 * The size this window was QUOTED at, for one field ('width' | 'height'),
 * as a number of inches - or null when there's no quote behind the row (a
 * "Start blank" window) or the quoted value can't be read.
 *
 * Rows made since 2026-11-14 carry quotedWidth/quotedHeight themselves (set
 * in expandQuoteIntoRows). Older sheets don't, so for those this looks the
 * group up in `quotes` by sourceQuoteId/sourceRoomId/sourceGroupIdx. Each
 * quote version is its own document, so that lookup can't drift if the
 * quote is edited later (an edit saves a NEW version with a new id).
 */
export function getQuotedSize(row, field, quotes) {
  const own = field === 'width' ? row.quotedWidth : row.quotedHeight;
  let raw = (own !== undefined && own !== null && String(own).trim() !== '') ? String(own) : '';
  if (!raw && row.sourceQuoteId && Array.isArray(quotes)) {
    const quote = quotes.find(q => q && q.id === row.sourceQuoteId);
    const room = quote && (quote.rooms || []).find(r => r && r.id === row.sourceRoomId);
    const group = room && typeof row.sourceGroupIdx === 'number' ? (room.windowGroups || [])[row.sourceGroupIdx] : null;
    if (group && group[field] !== undefined && group[field] !== null) raw = String(group[field]);
  }
  if (!raw.trim()) return null;
  const value = parseUnits(raw);
  if (!(value > 0)) return null;
  // Nearest 1/16" so "35" and "35.0" (or "35 0/16") land in the same bucket.
  return Math.round(value * 16) / 16;
}

/**
 * Given all rows on a sheet, finds rows whose width/height is an outlier
 * compared to the median of the other windows that should be the SAME size:
 * same room of the same job (see roomScopeKey) AND quoted at the same value
 * for this field.
 *
 * ✅ FIX (2026-11-14, reported several times by the owner): this used to
 * compare every window in a room against each other, whatever size it was
 * quoted at. A Living Room quoted as 3 windows at 35x70 plus 3 at 35x35
 * gave a median height of 52.5, so EVERY window's correct height was flagged
 * (and a real typo on one of them was lost among the false alarms). Now each
 * window is only compared with windows quoted at the same width (for the
 * width check) / same height (for the height check) in its room - so the
 * 35x70 windows are checked against 70, the 35x35 against 35, and all six
 * widths still against each other since they were all quoted at 35.
 * Rows with no quoted size ("Start blank" sheets) keep the room-only
 * comparison, since there's nothing else to go on. If a quoted size can't be
 * found for an older quote row, its window group (sourceGroupIdx) is used, so
 * two different quoted sizes are still never mixed.
 *
 * `quotes` is optional - only needed for sheets created before rows stored
 * their own quoted size. Only compares groups with 2+ parseable measurements.
 * Returns a Set of row ids.
 */
export function findRoomSizeOutliers(rows, field, quotes) {
  const byRoom = {};
  rows.forEach(row => {
    const quoted = getQuotedSize(row, field, quotes);
    let sizeKey = '';
    if (quoted !== null) sizeKey = `q${quoted}`;
    else if (row.sourceQuoteId && typeof row.sourceGroupIdx === 'number') sizeKey = `g${row.sourceRoomId}:${row.sourceGroupIdx}`;
    const key = `${roomScopeKey(row)}::${sizeKey}`;
    const parsed = validateMeasurementFormat(row[field]);
    if (parsed.valid && parsed.decimal !== null) {
      if (!byRoom[key]) byRoom[key] = [];
      byRoom[key].push({ id: row.id, value: parsed.decimal });
    }
  });

  const outlierIds = new Set();
  Object.values(byRoom).forEach(list => {
    if (list.length < 2) return;
    const values = list.map(x => x.value).sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const median = values.length % 2 === 0 ? (values[mid - 1] + values[mid]) / 2 : values[mid];
    list.forEach(x => {
      if (Math.abs(x.value - median) > SIZE_OUTLIER_THRESHOLD_INCHES) outlierIds.add(x.id);
    });
  });
  return outlierIds;
}

// ---- Location label ("Living 1", "Living 2", or just "Entrance" if only 1) --

export function getLocationLabel(row) {
  // A quote-derived row's locationBase is never blank (expandQuoteIntoRows
  // always falls back to 'Room'), so this branch only fires for a Bulk
  // Measurements window that hasn't been named yet - a clean sequential
  // "Window N" (never written back into locationBase itself) instead of a
  // blank or confusing label. recomputeLocationIndices already numbers
  // every not-yet-named row sequentially among each other for this.
  if (!row.locationBase || !row.locationBase.trim()) {
    return `Window ${row.locationIndex || 1}`;
  }
  return row.totalInLocation > 1 ? `${row.locationBase} ${row.locationIndex}` : row.locationBase;
}

// ---- Remote channel computation (derived, never stored) -------------------

/**
 * Given rows IN TABLE ORDER, computes "Remote {group}#{channel}" for every
 * row that has a remoteGroup assigned. Channel numbers are the row's position
 * within its group, so reordering or adding/removing rows can never leave a
 * stale/wrong channel number sitting in stored state - there's nothing to
 * store, it's recalculated fresh every time.
 * Returns a Map from row.id -> label string ('' if no group assigned).
 */
/**
 * ✅ BUGFIX: previously derived "Remote {group}#{channel}" purely from each
 * row's POSITION in the table, recalculated fresh every render. That seemed
 * elegant (nothing to store, nothing to go stale) - but it meant channel
 * order always followed table order (which comes from quote-generation room
 * order) and completely ignored the order you actually selected windows in
 * inside the Bulk Assign Remote Group tool. Selecting Living 1→2→3 then
 * Bf nook 1→2 could assign Bf nook the FIRST channels instead of the last,
 * because Bf nook simply appeared earlier in the underlying row list.
 *
 * Channel numbers are now explicitly STORED per row (row.remoteChannel),
 * assigned once at the moment a group is set - see getNextRemoteChannel.
 * This function just reads them back and formats the label.
 */
export function computeRemoteLabels(rows) {
  const labels = {};
  rows.forEach(row => {
    if (row.remoteGroup && typeof row.remoteChannel === 'number') {
      labels[row.id] = `Remote ${row.remoteGroup}#${row.remoteChannel}`;
    } else {
      labels[row.id] = '';
    }
  });
  return labels;
}

// Max channels a single physical remote supports.
export const MAX_REMOTE_CHANNELS = 16;

/** Returns the next available channel number for a group - i.e. one past
 * whatever the highest currently-assigned channel in that group is (0 if the
 * group is empty so far). Shared by both the bulk tool and the single-row
 * dropdown, so channel assignment can never drift between the two paths. */
export function getNextRemoteChannel(rows, groupNumber) {
  const existing = rows
    .filter(r => r.remoteGroup === groupNumber && typeof r.remoteChannel === 'number')
    .map(r => r.remoteChannel);
  return (existing.length > 0 ? Math.max(...existing) : 0) + 1;
}

/** How many channels a group currently has in use. */
export function countInRemoteGroup(rows, groupNumber) {
  return rows.filter(r => r.remoteGroup === groupNumber && typeof r.remoteChannel === 'number').length;
}


// ---- Building rows from a quote --------------------------------------------

/**
 * Expands a quote into one row per PHYSICAL window (not one row per window
 * GROUP) - a room with a group of qty 2 and a group of qty 1 becomes 3 rows,
 * numbered 1-3 within that room. A room with exactly one window keeps its
 * plain name with no number suffix, matching this business's own convention.
 *
 * Width/height are left BLANK by default: this tool exists to capture NEW
 * precise measurements, and pre-filling the quote's rough estimate risks an
 * old estimate silently going out to the supplier as if it were precise.
 *
 * Pass { prefillMeasurements: true } to instead carry over the quote's own
 * rough width/height as-is (decimal, un-validated) - used by the quick
 * "send to supplier for quote confirmation" export, where the point IS to
 * share the quote's current rough numbers, not a precise measurement.
 */
// How many windows a quote group stands for - the same count its price uses
// (blank, 0 or unreadable = 1). Older quotes could save qty 0 or blank: the
// client was charged for 1 window but the sheet used to leave it out, so the
// supplier never got it (2026-11-25). Kept here (not imported from
// quoteGroups) so this file stays independent of the quote code.
const sheetGroupQty = (group) => {
  const n = parseInt(group && group.quantity, 10);
  // An empty leftover group (no qty, no size) on an old quote is not a window.
  if (!Number.isFinite(n) && !String(group?.width ?? '').trim() && !String(group?.height ?? '').trim()) return 0;
  return Number.isFinite(n) && n >= 1 ? n : 1;
};

export function expandQuoteIntoRows(quote, options = {}) {
  const prefillMeasurements = !!options.prefillMeasurements;
  const rows = [];
  (quote.rooms || []).forEach(room => {
    const totalWindows = (room.windowGroups || []).reduce((sum, g) => sum + sheetGroupQty(g), 0);
    const fabricParts = (room.fabricInput || '').split(',').map(f => f.trim()).filter(f => f);
    const singleFabric = fabricParts.length === 1 ? fabricParts[0].toUpperCase() : '';
    const blindType = (room.blindTypes && room.blindTypes[0]) || 'Roller';

    let windowCounter = 0;
    (room.windowGroups || []).forEach((group, groupIdx) => {
      const qty = sheetGroupQty(group);
      const isMotor = group.controlType === 'Motor';
      // ✅ NEW: windows over the S3 threshold default to the bigger S3 PLUS
      // cassette instead of S1 - based on the quote's own rough height, since
      // this row's own height field starts blank (see note above) and won't
      // have a precise measurement yet at creation time.
      // A cassette chosen on the quote wins; otherwise Standard by height.
      const groupCassette = cassetteFromQuoteGroup(group, isRomanRoom(room));
      for (let i = 0; i < qty; i++) {
        windowCounter += 1;
        rows.push({
          id: `row-${Date.now()}-${rows.length}-${Math.random().toString(36).slice(2, 8)}`,
          clientName: quote.clientName || '',
          locationBase: room.name || 'Room',
          locationIndex: windowCounter,
          totalInLocation: totalWindows,
          motor: isMotor ? (isSmallMotor(group) ? SMALL_MOTOR_SHEET_TYPE : DEFAULT_MOTOR_TYPE) : (group.controlType === 'Cordless' ? CORDLESS_MOTOR : 'Manual'),
          motorCustomText: '',
          motorSide: '', // '' = Right (default, not written to export), 'Left' = the exception
          chainSide: '', // same idea for a Manual (chain) window: '' = Right (default), 'Left' = the exception
          // ✅ FIX: `!!group.solar` coerced away which panel/wire was
          // actually selected on the quote side, collapsing it to a plain
          // boolean before the supplier sheet - the supplier needs to know
          // WHICH panel to include, not just that one is needed. Keep the
          // real value (a panel name string, legacy `true`, or `false`).
          solar: group.solar || false,
          remoteGroup: null,
          noRemote: false,
          remoteChannel: null, // explicit channel number, assigned at the moment a group is set (see getNextRemoteChannel) - NOT derived from table position
          cassette: groupCassette.cassette,
          cassetteCustomText: groupCassette.cassetteCustomText,
          mount: DEFAULT_MOUNT,
          fabricNumber: singleFabric,
          comment: '', // free-text note per window (e.g. "Side-by-side") - exported to its own CSV/Excel column
          width: prefillMeasurements ? String(group.width ?? '') : '',
          height: prefillMeasurements ? String(group.height ?? '') : '',
          blindType,
          // Carried even while the room is still choosing between types, so it
          // is there if a honeycomb fabric is picked on the sheet.
          honeycombStyle: honeycombStyleOf(group),
          sourceQuoteId: quote.id,
          sourceQuoteName: quote.quoteName || '',
          sourceRoomId: room.id,
          sourceGroupIdx: groupIdx,
          // The size this window was quoted at - what its precise
          // measurement is checked against (findRoomSizeOutliers compares
          // it only with windows quoted at the same size). Never undefined.
          quotedWidth: String(group.width ?? '').trim(),
          quotedHeight: String(group.height ?? '').trim()
        });
      }
    });
  });

  // Motors sold with no blind: one row per motor, after the windows. A motor
  // with no location is listed as "Motor only".
  quoteMotorOnlyItems(quote).forEach((item, itemIdx) => {
    for (let i = 0; i < item.quantity; i++) {
      rows.push({
        ...createMotorOnlyRow({ clientName: quote.clientName || '', locationBase: item.location || MOTOR_ONLY_BLIND_TYPE, kind: item.kind }),
        id: `row-${Date.now()}-${rows.length}-${Math.random().toString(36).slice(2, 8)}`,
        sourceQuoteId: quote.id,
        sourceQuoteName: quote.quoteName || '',
        sourceMotorOnlyIdx: itemIdx
      });
    }
  });
  // Number every location across windows AND motors ("Living Room 1..3"),
  // so a motor named like a room never repeats a window's label - and across
  // rooms with the same name: two rooms both called "Bedroom" used to give the
  // supplier "Bedroom 1, Bedroom 2, Bedroom" while the invoice said Bedroom
  // 1-3 (2026-12-16). With unique room names this numbers exactly as before.
  {
    const totals = {};
    rows.forEach(r => { totals[r.locationBase] = (totals[r.locationBase] || 0) + 1; });
    const seen = {};
    rows.forEach(r => {
      seen[r.locationBase] = (seen[r.locationBase] || 0) + 1;
      r.locationIndex = seen[r.locationBase];
      r.totalInLocation = totals[r.locationBase];
    });
  }
  return rows;
}

/**
 * A motor-only row (no blind): same shape as a window row so every list,
 * remote tool and export keeps working, with the blind fields left blank.
 */
export function createMotorOnlyRow({ clientName = '', locationBase = MOTOR_ONLY_BLIND_TYPE, kind = DEFAULT_MOTOR_ONLY_KIND } = {}) {
  const k = isMotorOnlyKind(kind) ? kind : DEFAULT_MOTOR_ONLY_KIND;
  return {
    ...createBlankMeasurementRow({ clientName, locationBase }),
    motorOnly: k,
    motor: motorOnlySheetType(k),
    cassette: '',
    mount: '',
    blindType: MOTOR_ONLY_BLIND_TYPE
  };
}

// ---- Blank/manual row (Bulk Measurements only - no source quote) ----------

/**
 * Same row shape as expandQuoteIntoRows produces, but for a window with no
 * quote behind it at all - the "client wants measurements taken before a
 * quote exists" case. locationIndex/totalInLocation start at 1/1 and get
 * corrected immediately by recomputeLocationIndices once this row joins a
 * sheet (a lone new row is always "1 of 1" until siblings say otherwise).
 * sourceQuoteId/sourceRoomId/sourceGroupIdx are explicitly null, never
 * undefined, per this app's Firestore rule (undefined fields crash writes).
 */
export function createBlankMeasurementRow({ clientName = '', locationBase = '' } = {}) {
  return {
    id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    clientName,
    locationBase,
    locationIndex: 1,
    totalInLocation: 1,
    motor: 'Manual',
    motorCustomText: '',
    motorSide: '',
    chainSide: '',
    solar: false,
    remoteGroup: null,
    remoteChannel: null,
    noRemote: false,
    cassette: DEFAULT_CASSETTE,
    cassetteCustomText: '',
    mount: DEFAULT_MOUNT,
    fabricNumber: '',
    comment: '',
    width: '',
    height: '',
    blindType: 'Roller',
    honeycombStyle: '',
    sourceQuoteId: null,
    sourceQuoteName: '',
    sourceRoomId: null,
    sourceGroupIdx: null,
    quotedWidth: '',
    quotedHeight: ''
  };
}

// ---- Live location numbering (Bulk Measurements only) ---------------------

/**
 * Recomputes locationIndex/totalInLocation for every row, grouped by
 * locationBase (trimmed) in row order - so getLocationLabel stays correct
 * after a Location name is edited or a window is added/removed, without
 * ever having to touch getLocationLabel or the export pipeline that reads
 * it. Only called from the Bulk Measurements container; the original
 * feature never edits locationBase after creation, so its rows never need
 * this recomputed.
 */
export function recomputeLocationIndices(rows) {
  // Numbered per client: in a sheet combining two clients, both with a
  // "Living Room", each client's windows keep "Living Room 1, 2" instead of
  // the second client's becoming "Living Room 3, 4" after any edit
  // (2026-12-16). A sheet for one client numbers exactly as before.
  const keyOf = (r) => {
    const base = (r.locationBase || '').trim();
    return base ? `${(r.clientName || '').trim().toLowerCase()}\u0000${base}` : '';
  };
  const counts = {};
  rows.forEach(r => {
    const k = keyOf(r);
    if (k) counts[k] = (counts[k] || 0) + 1;
  });
  const seen = {};
  return rows.map((r, idx) => {
    const k = keyOf(r);
    // Not yet named - number by overall row position (1st row, 2nd row...)
    // rather than grouping all unnamed rows together. Grouping them would
    // make an unnamed row's number depend on how many OTHER unnamed rows
    // came before it, which can coincidentally match a real typed name
    // like "Window 1" for an entirely different row. Position-based
    // numbering can't collide that way.
    if (!k) return { ...r, locationIndex: idx + 1, totalInLocation: 1 };
    seen[k] = (seen[k] || 0) + 1;
    return { ...r, locationIndex: seen[k], totalInLocation: counts[k] };
  });
}

// ---- Fabric conflict check within a room -----------------------------------

/** Returns the list of room-scope keys (see roomScopeKey) that currently have
 * 2+ DIFFERENT fabric numbers among their rows (all non-empty). Used to warn
 * before accepting - 99.9% of the time a room should use exactly one fabric.
 * Callers must build the SAME roomScopeKey(row) to check membership (e.g.
 * findRoomsWithMixedFabric(rows).has(roomScopeKey(row)), not a bare
 * normalizeRoomKey(row.locationBase) - see roomScopeKey's own note on why
 * client/quote identity has to be part of the key). */
export function findRoomsWithMixedFabric(rows) {
  const byRoom = {};
  rows.forEach(row => {
    // Case doesn't make a different fabric (83003A = 83003a).
    const fabric = (row.fabricNumber || '').trim().toUpperCase();
    if (!fabric) return;
    const key = roomScopeKey(row);
    if (!byRoom[key]) byRoom[key] = new Set();
    byRoom[key].add(fabric);
  });
  return Object.entries(byRoom).filter(([, set]) => set.size > 1).map(([room]) => room);
}

export { normalizeRoomKey, roomScopeKey };

// ---- Completeness check (required before Copy/Download) -------------------

/** Returns a list of missing required fields for a single window row, e.g.
 * ['width', 'height', 'fabric']. Remote group is only required for motorized
 * windows. Used to hard-block Copy/Download until every window is filled in,
 * and to highlight exactly which windows and fields still need attention. */
export function getIncompleteFields(row) {
  const missing = [];
  // Always non-blank for a quote-derived row (the room name), so this only
  // ever fires for a manually-added Bulk Measurements window that hasn't
  // had its Location filled in yet.
  if (!(row.locationBase || '').trim()) missing.push('location');
  if (isMotorOnlyRow(row)) {
    // A motor sold with no blind: only its remote matters to the supplier.
    if (!row.remoteGroup && !row.noRemote) missing.push('remote group');
    return missing;
  }
  if (!row.width.trim()) missing.push('width');
  if (!row.height.trim()) missing.push('height');
  if (!row.fabricNumber.trim()) missing.push('fabric');
  if (isHoneycombRow(row) && isStyleUnavailable(row.fabricNumber, row)) missing.push(`a fabric that is made in ${honeycombStyleLabel(row)}`);
  // A motorized window needs EITHER a remote group OR an explicit "No remote"
  // (noRemote) - the second exists so a motor that genuinely has no remote
  // doesn't block the export forever waiting for a group it will never get.
  if (!isManualMotor(row.motor) && !row.remoteGroup && !row.noRemote) missing.push('remote group');
  if (needsBracketCount(row) && !parseBracketCount(row.extendedBrackets)) missing.push('number of extended brackets');
  return missing;
}

// ---- CSV export (opens directly in Excel; no new build dependency needed) -

function escapeCsv(val) {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Computes the export-ready field values for one row, shared by BOTH
 * sheetToCSV and the Excel export - a single source of truth so the two
 * export formats can never drift out of sync with each other (which is
 * exactly how the Solar column went missing from CSV in the first place:
 * the underlying data existed, but only one code path read it).
 */
export function buildRowExportFields(row, idx, remoteLabels) {
  const isMotor = !isManualMotor(row.motor);
  const isChainWand = CHAIN_WAND_OPTIONS.includes(row.motor);
  const variants = [];
  // Side is Right by default and only written when it's Left: the motor side
  // for a motorized window, the chain side for a Manual (chain) one. Each is
  // only read for its own kind of window, so a stale value left over from
  // before a Manual<->Motor switch can never leak into the export.
  if (isMotor && row.motorSide === 'Left') variants.push('Left side');
  if (!isMotor && row.chainSide === 'Left') variants.push('Left side');
  // row.solar now names the specific panel/wire (e.g. "AOK") instead of a
  // plain yes/no - the supplier needs to know which one to ship. A legacy
  // `true` (an older saved row from before this changed) just shows "Solar".
  if (row.solar) variants.push(typeof row.solar === 'string' ? `Solar - ${row.solar}` : 'Solar');
  // Owner (2026-11-26): the supplier file says "Motor", not "Smart" (column "Manual/Motor").
  const manualSmart = (isMotor ? 'Motor' : 'Manual') + (variants.length ? ' - ' + variants.join(' - ') : '');
  // A chain wand window is Manual, but the supplier still needs the wand colour,
  // so its full option text goes in the Motor-type column.
  // A 'Manual - Custom' window (e.g. custom chain length) shows its typed text
  // the same way: "Manual - chain 6ft".
  const motorType = isMotor
    ? (row.motor === 'Custom' ? row.motorCustomText : row.motor)
    : (isChainWand || row.motor === CORDLESS_MOTOR ? row.motor : row.motor === MANUAL_CUSTOM_MOTOR ? manualCustomText(row.motorCustomText) : '');
  const cassette = row.cassette === 'Custom' ? row.cassetteCustomText : row.cassette;
  if (isMotorOnlyRow(row)) {
    // No blind: the supplier gets the motor, its remote and "Motor only".
    return {
      sNo: idx + 1,
      clientName: row.clientName,
      location: getLocationLabel(row),
      comment: row.comment || '',
      manualSmart,
      motorType,
      remote: remoteLabels[row.id] || (row.noRemote ? 'No remote' : ''),
      cassette: '',
      mount: '',
      fabricNumber: '',
      width: '',
      height: '',
      blindType: MOTOR_ONLY_BLIND_TYPE,
      hasComment: !!(row.comment && row.comment.trim()),
      hasMotorVariant: variants.length > 0,
      hasNonDefaultMount: false,
      isMotorOnly: true
    };
  }
  return {
    sNo: idx + 1,
    clientName: row.clientName,
    location: getLocationLabel(row),
    comment: row.comment || '',
    manualSmart,
    motorType,
    // Explicit "No remote" so the supplier can tell "deliberately none" from a blank.
    remote: remoteLabels[row.id] || (isMotor && row.noRemote ? 'No remote' : ''),
    // A honeycomb has no S1 / V3 / S3 cassette. The row keeps its own value in
    // case the window goes back to a roller or zebra fabric.
    cassette: isHoneycombRow(row) ? '' : cassette,
    mount: mountDisplay(row),
    // Upper case for the supplier, whatever case it was typed in (an older
    // quote typed "83003l" sent "83003l").
    fabricNumber: String(row.fabricNumber || '').trim().toUpperCase(),
    width: row.width,
    height: row.height,
    // "Honeycomb - Day & Night": the type is always written out for the supplier.
    blindType: blindTypeWithStyle(row.blindType || '', row, { supplier: true }),
    // Flags for anything the export should visually highlight - kept here,
    // next to the values themselves, so the two stay consistent by
    // construction rather than by two people remembering the same rule.
    hasComment: !!(row.comment && row.comment.trim()),
    hasMotorVariant: variants.length > 0,
    hasNonDefaultMount: row.mount !== DEFAULT_MOUNT,
    hasHoneycombVariant: isHoneycombRow(row) && honeycombStyleOf(row) !== ''
  };
}

export function sheetToCSV(sheet, rows) {
  const remoteLabels = computeRemoteLabels(rows);
  // ✅ BUGFIX: header renamed 'Motor/Smart' -> 'Manual/Smart' and a Comment
  // column added, both to match the supplier's actual reference format exactly.
  const headers = ['S No', 'Client name', 'LOCATION', 'Comment', 'Manual/Motor', 'Motor-type', 'Remote', 'CASSETTE', 'MOUNT', 'FABRIC MODEL', 'Width (Inches)', 'Height (Inches)', 'Blind Type'];
  const lines = [headers.map(escapeCsv).join(',')];

  rows.forEach((row, idx) => {
    const f = buildRowExportFields(row, idx, remoteLabels);
    lines.push([
      f.sNo, f.clientName, f.location, f.comment, f.manualSmart, f.motorType,
      f.remote, f.cassette, f.mount, f.fabricNumber, f.width, f.height, f.blindType
    ].map(escapeCsv).join(','));
  });

  // ✅ NEW: Hub is one count for the whole order (a smart-home hub covers
  // many windows, it isn't per-window), so it's a single summary row after
  // every window - "HUB, 2" - not a column repeated on every row.
  const hubCount = (sheet?.hub || '').trim();
  if (hubCount) {
    lines.push(['', 'HUB', hubCount, '', '', '', '', '', '', '', '', '', ''].map(escapeCsv).join(','));
  }

  return lines.join('\n');
}

// ---- Combining several sheets into one supplier export ----------------------

/**
 * Lists every reason a sheet can't be exported yet, using exactly the same
 * rules the single-sheet Copy/Download gate applies (valid width/height
 * format, then every required field filled). Returns [] when it's ready.
 * Each entry: { label, issue } - label is the window's display name.
 */
export function collectSheetExportProblems(sheet) {
  const problems = [];
  (sheet.rows || []).forEach(r => {
    const w = validateMeasurementFormat(r.width);
    const h = validateMeasurementFormat(r.height);
    if (!w.valid || !h.valid) {
      problems.push({ label: getLocationLabel(r), issue: `invalid ${[!w.valid && 'width', !h.valid && 'height'].filter(Boolean).join(' / ')} format` });
      return;
    }
    const missing = getIncompleteFields(r);
    if (missing.length > 0) problems.push({ label: getLocationLabel(r), issue: `missing ${missing.join(', ')}` });
  });
  return problems;
}

/**
 * Merges several sheets into one flat list of rows (in the order the sheets
 * are given) plus one combined Hub value, ready for a single export.
 *
 * Remote groups are numbered per sheet (each starts at 1), but a physical
 * remote can't be shared between two different clients' orders - so a naive
 * merge would show "Remote 1#1" for two unrelated windows. Every sheet after
 * the first has its groups shifted past the highest group already used, so
 * each sheet's windows stay together on their own remote(s) and no two
 * sheets ever share a group number. Rows are copied, never mutated.
 *
 * Hub counts are free text per sheet: all-numeric values are summed ("2" +
 * "1" -> "3"); anything else is kept verbatim and joined, never guessed at.
 */
export function mergeSheetsForExport(sheets) {
  const rows = [];
  let groupOffset = 0;
  sheets.forEach(sheet => {
    let maxGroup = 0;
    (sheet.rows || []).forEach(r => {
      const hasGroup = typeof r.remoteGroup === 'number' && r.remoteGroup > 0;
      if (hasGroup) maxGroup = Math.max(maxGroup, r.remoteGroup);
      rows.push(hasGroup && groupOffset > 0 ? { ...r, remoteGroup: r.remoteGroup + groupOffset } : r);
    });
    groupOffset += maxGroup;
  });

  const hubs = sheets.map(s => (s.hub || '').trim()).filter(Boolean);
  const hub = hubs.length === 0
    ? ''
    : hubs.every(h => /^\d+$/.test(h))
      ? String(hubs.reduce((sum, h) => sum + parseInt(h, 10), 0))
      : hubs.join(' + ');

  return { rows, hub };
}
