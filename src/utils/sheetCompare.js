// Rows for the "Compared with vN" card on a quote version saved from a
// measurement sheet (Save Sheet to Quote, 2026-12-15). Pure, no pricing:
// the screen passes each window's current price in.
//
// quote.fromSheet (written by planSheetInvoice) holds, per window key of
// that version, the window's size and price on the quote it came from.
// "Save All Changes" copies the record forward; a window is only shown when
// its key still exists AND its room name still matches, so a later edit that
// moves windows around can never pair a window with another one's old price.

import { sizeForDisplay } from './formatters';
import { isRomanFabricRoom } from './roman';

const str = v => String(v ?? '').trim();
const size = v => { try { return str(sizeForDisplay(str(v))) || str(v); } catch (e) { return str(v); } };

export function sheetCompareRows(fromSheet, rooms) {
  const windows = (fromSheet && typeof fromSheet.windows === 'object' && fromSheet.windows) || {};
  const rows = [];
  (rooms || []).forEach(room => (room.windowGroups || []).forEach((group, i) => {
    const key = group._key || `${room.id}_${i}`;
    const w = windows[key];
    if (!w || str(w.name) !== str(room.name)) return;
    const oldSize = `${size(w.oldWidth)} x ${size(w.oldHeight)}`;
    const newSize = `${size(group.width)} x ${size(group.height)}`;
    rows.push({
      key,
      name: str(room.name) || 'Window',
      qty: parseInt(group.quantity) || 1,
      oldSize,
      newSize,
      sizeChanged: oldSize.replace(/\s/g, '') !== newSize.replace(/\s/g, ''),
      fabricChanged: str(w.oldFabric).toUpperCase() !== str(room.fabricInput).toUpperCase()
        // The same fabric as a Roman instead of a Roller (or back).
        || (typeof w.oldRoman === 'boolean' && w.oldRoman !== isRomanFabricRoom(room)),
      oldPrice: w.oldPrice === undefined ? null : w.oldPrice,
      priceKept: w.priceKept || null
    });
  }));
  return rows;
}

export function hasSheetCompare(quote) {
  return !!(quote && quote.fromSheet && quote.fromSheet.windows && Object.keys(quote.fromSheet.windows).length > 0);
}
