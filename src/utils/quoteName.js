// The quote's name: "<client>-<address>-<blind type>-quote-vN".
//
// Saving changes on the quote screen ("Save All Changes") used to change only
// the "-vN" end, so a quote that was "Roller+Zebra" kept that name after the
// client chose Zebra (2026-12-14 test pass). The blind-type part is now
// worked out from the rooms being saved, the same way Quote Create / Edit
// name it (getQuoteNamePrefix; 'Motors' for a motor-only quote).
import { getQuoteNamePrefix } from './pricing';
import { PRICING_DATA } from '../data/pricingData';

export const quoteNamePrefixFor = (rooms) => (
  Array.isArray(rooms) && rooms.length > 0 ? getQuoteNamePrefix(rooms, PRICING_DATA) : 'Motors'
);

/**
 * Name for a new version of `quote` with `rooms`. Only a name in the app's own
 * shape (starting with this client and address) gets a new blind-type part;
 * any other name keeps its text and just gets the new "-vN" end.
 */
export function quoteNameForVersion(quote, rooms, newVersion) {
  const old = String((quote && quote.quoteName) || '');
  const base = `${(quote && quote.clientName) || ''}-${(quote && quote.location) || ''}-`;
  if (old.startsWith(base) && /^.+-quote-v\d+$/.test(old.slice(base.length))) {
    return `${base}${quoteNamePrefixFor(rooms)}-quote-${newVersion}`;
  }
  return /-v\d+$/.test(old) ? old.replace(/-v\d+$/, `-${newVersion}`) : `${old}-${newVersion}`;
}
