// What "Generate Quote" saves, as pure functions (no React, no Firestore), so
// that every way of saving a quote version goes through ONE set of rules:
//   - the Quote Create / Edit form (App.js generateQuote)
//   - "Save Sheet to Quote" (Supplier Measurements, 2026-12-14),
//     which saves the sheet's measurements as the next version WITHOUT
//     opening the form, then opens the invoice.
// Rules kept here (see CLAUDE.md case study): blank groups dropped and prices
// re-keyed (pruneRooms/remapPriceKeysMulti), editedPrices carried forward,
// stale range estimates found, version number from the lineage, older quotes
// keep their pricing flags (ESTIMATE_BY_BLIND_TYPE / CHARGE_AUTO_S3_CASSETTE).

import { DEFAULT_HUB, getPricingSnapshot } from './constants';
import { getQuoteNamePrefix } from './pricing';
import { getNextVersionNumber } from './quoteLineage';
import { isRangeOverride, normalizeSizeText, sizeTextProblem } from './formatters';
import { pruneRooms, remapPriceKeysMulti, isBlankGroup, quoteRoomProblems, normalizeQuoteRooms } from './quoteGroups';
import { sanitizeMotorOnlyItems } from './motorOnly';
import { PRICING_DATA } from '../data/pricingData';

// Other Expenses is a charge, never a credit: a "-75" typed in the form used to
// be saved and quietly LOWER the Grand Total, while the invoice hid the line
// (it only prints amounts above 0), so its numbers didn't add up (2026-12-16).
export const cleanOtherExpenses = (amount) => {
  const n = typeof amount === 'number' ? amount : parseFloat(amount);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// Older quotes saved before the hub field get the default hub.
export const sanitizeHub = (hub) => (hub && typeof hub === 'object'
  ? { included: !!hub.included, quantity: parseInt(hub.quantity) || 1, price: typeof hub.price === 'number' ? hub.price : DEFAULT_HUB.price }
  : DEFAULT_HUB);

/**
 * Checks the form and works out the rooms that would be saved.
 * Returns { problems } (non-empty = don't save; list for the owner), or
 * { problems: [], empty: true } when nothing is left to save, or
 * { problems: [], rooms, motorOnlyItems, savedPricesRemapped, staleRangeKeys, keyTargets }
 * (keyTargets: saved window key -> the new keys it became).
 */
export function prepareQuoteSave(formData, editingQuote) {
  // Where saved prices come from: the quote being edited, or the quote this
  // one was duplicated from with "Copy the same prices" (duplicateQuote.js).
  const priceSource = editingQuote || formData.copyPricesFrom || null;
  // On Edit, a size nobody touched keeps its exact saved text, so an older
  // quote's price never shifts on its own.
  const savedRoomsById = new Map(((priceSource && priceSource.rooms) || []).map(r => [r.id, r]));
  const keepSavedText = (room, group, field) => {
    if (!priceSource || typeof group._origIdx !== 'number') return undefined;
    const savedGroup = savedRoomsById.get(room.id)?.windowGroups?.[group._origIdx];
    return savedGroup ? savedGroup[field] : undefined;
  };
  const checkSize = (room, group, field) => {
    const saved = keepSavedText(room, group, field);
    if (saved !== undefined && String(saved) === String(group[field] ?? '') && String(saved).trim()) return null;
    return sizeTextProblem(group[field]);
  };
  const formRooms = formData.rooms || [];
  const roomsToCheck = formRooms.map(r => ({ ...r, windowGroups: (r.windowGroups || []).filter(g => !isBlankGroup(g)) }));
  const problems = [];
  roomsToCheck.forEach(r => {
    problems.push(...quoteRoomProblems([r], () => null));
    const roomName = String(r.name || '').trim() || 'A room';
    r.windowGroups.forEach((g, gi) => {
      const where = r.windowGroups.length > 1 ? `${roomName}, size ${gi + 1}` : roomName;
      ['width', 'height'].forEach(field => {
        const pr = checkSize(r, g, field);
        if (pr) problems.push(`${where}: ${field} ${pr === 'missing' ? 'is missing' : `"${g[field]}" ${pr}`}`);
      });
    });
  });
  if (problems.length > 0) return { problems };

  const pruned = pruneRooms(normalizeQuoteRooms(formRooms, normalizeSizeText, keepSavedText), (room, group) => isBlankGroup(group), { onlyTagged: !!priceSource });
  const motorOnlyItems = sanitizeMotorOnlyItems(formData.motorOnlyItems);
  if (pruned.rooms.length === 0 && motorOnlyItems.length === 0) return { problems: [], empty: true };
  // Multi: one saved group may have been split into several (a sheet makes
  // one room per window) - every piece keeps the window's price.
  const savedPricesRemapped = priceSource ? remapPriceKeysMulti(priceSource.editedPrices?.perWindowPrices, pruned.keyTargets) : {};

  // A Min-Max ESTIMATE saved before a room had an exact fabric is a
  // placeholder; once a fabric is set the caller asks whether to clear it.
  const staleRangeKeys = [];
  if (priceSource) {
    pruned.rooms.forEach(room => {
      const hasExactFabric = (room.fabricInput || '').split(',').some(f => f.trim());
      if (!hasExactFabric) return;
      (room.windowGroups || []).forEach((group, groupIdx) => {
        const priceKey = `${room.id}_${groupIdx}`;
        if (isRangeOverride(savedPricesRemapped[priceKey])) staleRangeKeys.push(priceKey);
      });
    });
  }
  return { problems: [], rooms: pruned.rooms, motorOnlyItems, savedPricesRemapped, staleRangeKeys, keyTargets: pruned.keyTargets };
}

/**
 * The quote document to save. prepared = prepareQuoteSave's result.
 * options: { clearStaleRanges, id, now (ISO string), pricingSnapshot }
 */
export function buildQuoteData(rawFormData, editingQuote, quotes, prepared, options = {}) {
  const { clearStaleRanges = false } = options;
  // The phone's keyboard often adds a space after a picked word ("Anita "):
  // that saved a different client name, so the next quote for "Anita" started
  // again at v1 and History showed two clients (2026-12-16). Trim them.
  const trimText = v => (typeof v === 'string' ? v.trim() : v);
  const formData = { ...rawFormData, clientName: trimText(rawFormData.clientName), clientPhone: trimText(rawFormData.clientPhone), location: trimText(rawFormData.location) };
  const now = options.now || new Date().toISOString();
  const id = options.id || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const pricingSnapshot = options.pricingSnapshot || getPricingSnapshot();
  const cleanRooms = prepared.rooms;
  const quoteNamePrefix = cleanRooms.length > 0 ? getQuoteNamePrefix(cleanRooms, PRICING_DATA) : 'Motors';
  // An edit continues its OWN quote's version chain (lineageId), not the name.
  const editingLineageId = editingQuote ? (editingQuote.lineageId || editingQuote.id) : null;
  const newVersion = `v${getNextVersionNumber(formData.clientName, formData.location, quotes, editingLineageId)}`;
  const quoteName = `${formData.clientName}-${formData.location}-${quoteNamePrefix}-quote-${newVersion}`;
  // Other Expenses is two flat form fields; only editedPrices.otherExpenses is saved.
  const { otherExpensesAmount, otherExpensesLabel, copyPricesFrom, ...restFormData } = formData;
  // Duplicate with "Copy the same prices": a new quote (own lineage, v1) that
  // prices exactly like the one it came from - its pricing rules and hand-set
  // prices. Ignored on Edit.
  const copied = editingQuote ? null : (copyPricesFrom || null);
  const priceSource = editingQuote || copied;
  const staleRangeKeys = prepared.staleRangeKeys || [];

  const quoteData = {
    ...restFormData,
    rooms: cleanRooms,
    hub: sanitizeHub(restFormData.hub),
    motorOnlyItems: prepared.motorOnlyItems,
    // Identity fields come AFTER the spread so they can never be clobbered.
    // Every version gets its own id; lineageId links the versions.
    id,
    lineageId: editingQuote ? (editingQuote.lineageId || editingQuote.id) : id,
    quoteName,
    version: newVersion,
    // An older quote keeps its old estimate / cassette rules in new versions,
    // so a quote that may already have been sent never re-prices on its own.
    pricing: {
      ...pricingSnapshot,
      ...(copied ? { ...(copied.pricing || {}), CREATED_DATE: pricingSnapshot.CREATED_DATE } : {}),
      ...((priceSource && priceSource.pricing?.ESTIMATE_BY_BLIND_TYPE !== true) ? { ESTIMATE_BY_BLIND_TYPE: false } : {}),
      ...((priceSource && priceSource.pricing?.CHARGE_AUTO_S3_CASSETTE !== true) ? { CHARGE_AUTO_S3_CASSETTE: false } : {})
    },
    createdDate: editingQuote ? editingQuote.createdDate : now,
    updatedDate: now,
    status: 'quote',
    // Every manual price (motor/solar/tax, per-window, small motor) carries
    // forward; per-window prices follow their window to its new position.
    editedPrices: {
      ...(priceSource ? priceSource.editedPrices : {}),
      ...(priceSource ? {
        perWindowPrices: Object.fromEntries(
          Object.entries(prepared.savedPricesRemapped || {}).filter(([k]) => !(clearStaleRanges && staleRangeKeys.includes(k)))
        )
      } : {}),
      otherExpenses: { amount: cleanOtherExpenses(otherExpensesAmount), label: (otherExpensesLabel || '').trim() || undefined }
    }
  };
  return { quoteData, quoteNamePrefix, newVersion };
}
