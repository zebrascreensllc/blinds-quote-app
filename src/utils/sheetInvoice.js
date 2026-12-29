// "Save Sheet to Quote" (Supplier Measurements, owner's request
// 2026-12-14). The sheet usually has the FINAL sizes and fabric, but invoices
// are made from the quote, so the owner had to copy everything back into the
// quote by hand. This plans the whole thing without opening the quote form:
//   1. find the client's quote (resolveSheetQuote - every way a sheet is made)
//   2. build the next version from the sheet (buildRoomsFromSheet, the same
//      rooms "Generate Quote from this Sheet" puts in the form)
//   3. check and build it with the SAME rules as the form's Generate Quote
//      (utils/quoteSave.js)
//   4. keep the quoted price of every window that is still the same product
//      (owner: "I don't want ... changing prices"), unless asked to re-price
//   5. compare the invoice it would make with the newest version's invoice:
//      identical = no new version needed.
// Pure functions: App.js shows the confirm, saves, and opens the new version.

import { buildRoomsFromSheet, resolveSheetQuote } from './sheetToQuote';
import { prepareQuoteSave, buildQuoteData, sanitizeHub } from './quoteSave';
import { isRomanFabricRoom } from './roman';
import { isHoneycombRoom, honeycombStyleOf } from './honeycomb';
import { buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';

const BLANK_ROOM = () => ({
  id: 1, name: '', fabricInput: '', blindTypes: ['Roller'],
  windowGroups: [{ id: 1, quantity: '', width: '', height: '', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }]
});

/**
 * The quote form's data for a new version of `quote` built from a sheet:
 * client details, hub and other expenses from the quote; rooms and
 * motor-only items from the sheet. Shared by "Generate Quote from this
 * Sheet" (opens the form) and "Save Sheet to Quote" (saves it).
 */
export function sheetVersionFormData(quote, rooms, motorOnlyItems, today = new Date().toISOString().split('T')[0]) {
  return {
    clientName: quote.clientName || '',
    clientPhone: quote.clientPhone || '',
    // The quote's own address (not the sheet's address box).
    location: quote.location || '',
    date: quote.date || today,
    hub: sanitizeHub(quote.hub),
    motorOnlyItems,
    otherExpensesAmount: typeof quote.editedPrices?.otherExpenses?.amount === 'number' ? quote.editedPrices.otherExpenses.amount : 0,
    otherExpensesLabel: quote.editedPrices?.otherExpenses?.label || '',
    // A motors-only sheet still gets one empty room to type into (left out on save).
    rooms: rooms.length > 0 ? rooms : [BLANK_ROOM()]
  };
}

const norm = s => String(s ?? '').split(',').map(f => f.trim().toLowerCase()).filter(Boolean).sort().join(',');
const solarKey = v => (v ? String(v === true ? 'yes' : v) : '');

// Is the new window still the same product as the quoted one? (Only its
// size may differ.) Fabric, blind type, Motor/Manual, small motor, solar,
// cassette and the surcharge override must all be the same.
export function sameProduct(newRoom, newGroup, oldRoom, oldGroup) {
  if (!newRoom || !newGroup || !oldRoom || !oldGroup) return false;
  const fabric = norm(newRoom.fabricInput);
  if (fabric !== norm(oldRoom.fabricInput)) return false;
  // No exact fabric: the estimate depends on the blind types offered.
  if (!fabric && norm((newRoom.blindTypes || []).join(',')) !== norm((oldRoom.blindTypes || []).join(','))) return false;
  // The same fabric as a Roman instead of a Roller has another price.
  if (isRomanFabricRoom(newRoom) !== isRomanFabricRoom(oldRoom)) return false;
  // A honeycomb in another type (Standard / Top to Bottom / Day & Night) is
  // another product with its own price.
  if ((isHoneycombRoom(newRoom) || isHoneycombRoom(oldRoom)) && honeycombStyleOf(newGroup) !== honeycombStyleOf(oldGroup)) return false;
  return (newGroup.controlType || 'Manual') === (oldGroup.controlType || 'Manual')
    && (newGroup.motorSize || '') === (oldGroup.motorSize || '')
    && solarKey(newGroup.solar) === solarKey(oldGroup.solar)
    && (newGroup.cassette || '') === (oldGroup.cassette || '')
    && (newGroup.cassetteCustomText || '') === (oldGroup.cassetteCustomText || '')
    && (newGroup.surchargeOverride ?? null) === (oldGroup.surchargeOverride ?? null);
}

// Price per window on the invoice, by saved window key: a number, or
// { min, max } while it is still a range.
function quotedPrices(quote) {
  const out = {};
  buildInvoiceLineItems(quote).items.forEach(it => {
    if (!it.priceKey || it.motorOnly || out[it.priceKey] !== undefined) return;
    const max = typeof it.unitPriceMax === 'number' ? it.unitPriceMax : it.unitPrice;
    out[it.priceKey] = max !== it.unitPrice ? { min: it.unitPrice, max } : it.unitPrice;
  });
  return out;
}

const groupAt = (rooms, key) => {
  const cut = key.lastIndexOf('_');
  const id = key.slice(0, cut), idx = Number(key.slice(cut + 1));
  const room = (rooms || []).find(r => String(r.id) === id);
  return room ? { room, group: (room.windowGroups || [])[idx] } : null;
};

// What the invoice would show, for comparing two versions.
function invoiceFingerprint(quote) {
  const { items } = buildInvoiceLineItems(quote);
  const totals = computeInvoiceTotals(quote, items);
  return JSON.stringify({
    items: items.map(it => [it.locationLabel, String(it.width), String(it.height), it.motorSmart, !!it.smallMotor, !!it.motorOnly, it.blindType, it.fabric, solarKey(it.solar), it.cassette, it.unitPrice, it.unitPriceMax]),
    totals: [totals.grandTotal, totals.grandTotalMax]
  });
}

export function invoiceTotalsOf(quote) {
  const { items } = buildInvoiceLineItems(quote);
  const t = computeInvoiceTotals(quote, items);
  return { min: t.grandTotal, max: t.grandTotalMax, windows: items.filter(it => !it.motorOnly).length };
}

/**
 * Plans "Save Sheet to Quote".
 * deps: { detect(fabricInput) -> blindTypes, parse (parseUnits) }
 * options: { keepQuotedPrices = true, clearStaleRanges = false, now, id }
 * Returns one of:
 *   { status: 'noQuote', reason }      - no quote to build on ('none'|'multiple'|'missing')
 *   { status: 'empty' }                - nothing on the sheet
 *   { status: 'problems', problems, quote }  - sizes that can't be read
 *   { status: 'unchanged', quote, resolved } - the newest version already says the same
 *   { status: 'newVersion', quote, quoteData, before, after, kept, repriced, keptManual, added, unmeasured, staleRangeKeys, resolved }
 */
export function planSheetInvoice(sheet, quotes, deps, options = {}) {
  const { keepQuotedPrices = true } = options;
  const resolved = resolveSheetQuote(sheet, quotes, deps.parse);
  if (!resolved.quote) return { status: 'noQuote', reason: resolved.reason || 'none', resolved };
  const quote = resolved.quote;
  const { rooms, unmeasured, motorOnlyItems } = buildRoomsFromSheet(resolved.sheet, quote, deps.detect);
  if (rooms.length === 0 && motorOnlyItems.length === 0) return { status: 'empty', quote, resolved };
  const formData = sheetVersionFormData(quote, rooms, motorOnlyItems);
  const prepared = prepareQuoteSave(formData, quote);
  if (prepared.problems.length > 0) return { status: 'problems', problems: prepared.problems, quote, resolved };
  if (prepared.empty) return { status: 'empty', quote, resolved };

  // Keep the quoted price of every window that is still the same product.
  // A window that already had a manual price keeps it anyway (carried forward).
  const oldPrices = quotedPrices(quote);
  const lockedPrices = { ...prepared.savedPricesRemapped };
  let kept = 0;
  let keptManual = 0;
  const repriced = [];
  const coveredNewKeys = new Set();
  const usedOldKeys = new Set();
  // For the "Compared with vN" card on the new version: each window's size
  // and price on the quote it came from.
  const windows = {};
  Object.entries(prepared.keyTargets || {}).forEach(([oldKey, newKeys]) => {
    const old = groupAt(quote.rooms, oldKey);
    // Not a window of the saved quote (a room made from sheet-only rows):
    // counted below as a new window.
    if (!old || !old.group) return;
    newKeys.forEach(newKey => {
      coveredNewKeys.add(newKey);
      usedOldKeys.add(oldKey);
      const now = groupAt(prepared.rooms, newKey);
      const hadManual = prepared.savedPricesRemapped[newKey] !== undefined;
      const qty = parseInt(now?.group?.quantity) || 1;
      const record = (priceKept) => {
        windows[newKey] = {
          name: String(now?.room?.name || ''),
          oldName: String(old.room.name || ''),
          oldWidth: String(old.group.width ?? ''),
          oldHeight: String(old.group.height ?? ''),
          oldFabric: String(old.room.fabricInput || ''),
          oldRoman: isRomanFabricRoom(old.room),
          oldPrice: oldPrices[oldKey] !== undefined ? oldPrices[oldKey] : null,
          priceKept
        };
      };
      if (hadManual) { keptManual += qty; record('manual'); return; }
      if (keepQuotedPrices && old && now && sameProduct(now.room, now.group, old.room, old.group) && oldPrices[oldKey] !== undefined) {
        lockedPrices[newKey] = oldPrices[oldKey];
        kept += qty;
        record('quoted');
        return;
      }
      record(null);
      repriced.push({ key: newKey, name: now?.room?.name || '', qty });
    });
  });
  // Quote windows that are not on the sheet any more.
  const removed = [];
  (quote.rooms || []).forEach(room => (room.windowGroups || []).forEach((g, i) => {
    const key = `${room.id}_${i}`;
    if (usedOldKeys.has(key)) return;
    removed.push({ name: String(room.name || ''), width: String(g.width ?? ''), height: String(g.height ?? ''), qty: parseInt(g.quantity) || 1, price: oldPrices[key] !== undefined ? oldPrices[key] : null });
  }));
  const added = [];
  prepared.rooms.forEach(room => (room.windowGroups || []).forEach((g, i) => {
    const key = `${room.id}_${i}`;
    if (!coveredNewKeys.has(key)) added.push({ key, name: room.name || '', qty: parseInt(g.quantity) || 1 });
  }));

  const { quoteData: built } = buildQuoteData(formData, quote, quotes, { ...prepared, savedPricesRemapped: lockedPrices }, {
    clearStaleRanges: !!options.clearStaleRanges, now: options.now, id: options.id
  });
  const before = invoiceTotalsOf(quote);
  // What this version was made from, for the comparison card (read only by
  // SheetCompareCard; nothing prices from it). Replaces any older record.
  const quoteData = {
    ...built,
    fromSheet: {
      sheetId: String(sheet?.id || ''),
      previousQuoteId: quote.id,
      previousVersion: String(quote.version || ''),
      previousGrandMin: before.min,
      previousGrandMax: before.max,
      windows,
      removed
    }
  };

  if (invoiceFingerprint(quoteData) === invoiceFingerprint(quote)) {
    return { status: 'unchanged', quote, resolved };
  }
  return {
    status: 'newVersion',
    quote,
    quoteData,
    before,
    after: invoiceTotalsOf(quoteData),
    kept,
    keptManual,
    repriced,
    added,
    unmeasured,
    staleRangeKeys: prepared.staleRangeKeys,
    resolved
  };
}
