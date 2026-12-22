// "Duplicate" on the quote screen: a brand new, separate quote (own v1) that
// starts from an existing quote's windows. Two ways (2026-12-22, owner's
// request - a neighbour with the same plan house wants the same blinds):
//   - for another client: name, phone and address are the ones typed in the
//     Duplicate box; nothing of the first client's details is copied.
//   - for the same client: the details are copied, as Duplicate always did.
// Only the fields listed in duplicateFormData are copied, so ordered dates and
// "made from a sheet" notes never follow; hand-set prices only when asked.

import { DEFAULT_HUB } from './constants';
import { sanitizeHub } from './quoteSave';
import { sanitizeMotorOnlyItems, newMotorOnlyItem, motorOnlyDefaultPrice } from './motorOnly';

// Normalizes a quote's rooms into the shape the form expects, filling in
// any fields missing from older/incomplete data. Shared by Edit (App.js
// loadQuoteForEdit) and Duplicate so the two can never drift into handling
// old data differently.
export const sanitizeQuoteRooms = (rooms) => {
  const sanitized = (rooms || []).map(room => ({
    ...room,
    id: room.id || 1,
    name: room.name || '',
    fabricInput: room.fabricInput || '',
    blindTypes: Array.isArray(room.blindTypes) ? [...room.blindTypes] : ['Roller'],
    windowGroups: (room.windowGroups || []).map(g => ({
      ...g,
      id: g.id || 1,
      quantity: g.quantity || '',
      width: g.width || '',
      height: g.height || '',
      controlType: g.controlType || 'Manual',
      // Small motor (2026-11-26); older quotes have none = regular motor.
      motorSize: g.motorSize || '',
      solar: g.solar || false,
      mount: g.mount || 'Inside',
      surchargeOverride: g.surchargeOverride !== undefined ? g.surchargeOverride : null,
      // Quotes saved before the cassette option have none: '' = Standard.
      cassette: g.cassette || '',
      cassetteCustomText: g.cassetteCustomText || ''
    }))
  }));
  return sanitized.length > 0 ? sanitized : [{
    id: 1,
    name: '',
    fabricInput: '',
    blindTypes: ['Roller'],
    windowGroups: [{
      id: 1,
      quantity: '',
      width: '',
      height: '',
      controlType: 'Manual',
      solar: false,
      mount: 'Inside',
      surchargeOverride: null,
      cassette: '',
      cassetteCustomText: ''
    }]
  }];
};

/**
 * The Quote Create form for a duplicate of `quote`.
 * client: { clientName, clientPhone, location } for another client (anything
 * left out is blank, never the first client's), or null for the same client.
 * copyPrices (2026-12-22, owner's request):
 *   false - new prices: today's standard prices, nothing set by hand.
 *   true  - the same prices: the original's pricing rules, hand-set prices and
 *           extra charge come along in `copyPricesFrom` (read by quoteSave.js,
 *           never saved on the quote itself), so the total is the same.
 */
export function duplicateFormData(quote, client, { copyPrices = false, today = new Date().toISOString().split('T')[0] } = {}) {
  const from = client || quote;
  const hub = sanitizeHub(quote.hub);
  const other = quote.editedPrices?.otherExpenses;
  const rooms = sanitizeQuoteRooms(quote.rooms);
  return {
    clientName: from.clientName || '',
    clientPhone: from.clientPhone || '',
    location: from.location || '',
    date: today,
    hub: { ...hub, price: copyPrices ? hub.price : DEFAULT_HUB.price },
    // A motor-only order is part of the job itself (like its windows), so
    // a duplicate keeps it - with fresh ids.
    motorOnlyItems: sanitizeMotorOnlyItems(quote.motorOnlyItems).map(it => ({ ...it, id: newMotorOnlyItem(it.kind).id, price: copyPrices ? it.price : motorOnlyDefaultPrice(it.kind) })),
    otherExpensesAmount: copyPrices && typeof other?.amount === 'number' ? other.amount : 0,
    otherExpensesLabel: (copyPrices && other?.label) || '',
    // With the same prices, each window is tagged with its place in the
    // original so a saved price follows its window (same as Edit).
    rooms: rooms.map(r => ({
      ...r,
      windowGroups: r.windowGroups.map((g, i) => (copyPrices ? { ...g, _origIdx: i } : { ...g, surchargeOverride: null }))
    })),
    ...(copyPrices ? {
      copyPricesFrom: JSON.parse(JSON.stringify({
        clientName: quote.clientName || '',
        rooms: quote.rooms || [],
        editedPrices: quote.editedPrices || {},
        pricing: quote.pricing || {}
      }))
    } : {})
  };
}

/** True when the quote has prices or charges set by hand (not the standard ones). */
export function hasHandSetPrices(quote) {
  const p = (quote && quote.editedPrices) || {};
  const hub = sanitizeHub(quote && quote.hub);
  return Object.values(p.perWindowPrices || {}).some(v => v != null)
    || ['motorCost', 'smallMotorCost', 'solarCost', 'taxRate'].some(k => p[k] != null)
    || !!(p.otherExpenses && p.otherExpenses.amount > 0)
    || (hub.included && hub.price !== DEFAULT_HUB.price)
    || sanitizeMotorOnlyItems(quote && quote.motorOnlyItems).some(it => it.price !== motorOnlyDefaultPrice(it.kind))
    || ((quote && quote.rooms) || []).some(r => (r.windowGroups || []).some(g => typeof g.surchargeOverride === 'number'));
}
