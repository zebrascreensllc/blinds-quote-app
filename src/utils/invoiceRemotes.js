// Remotes on the client's invoice / quote (owner's request, 2026-12-10):
// "mention how many remotes we are giving and the channel assignment, so the
// client won't question back how many remotes they are getting".
//
// Plain data in, plain data out (no imports), so invoiceExport stays
// isolated from measurement code. Two sources, never mixed:
// - The measurement sheet (the remote group + channel the owner set in Bulk
//   Measurements, passed in as sheetRemotes from invoiceMotorTypes). Used
//   whenever the sheet gives a remote (or "No remote") for at least one of
//   this quote's motorized windows - it is what the supplier programs.
// - Otherwise the quote's own assumption, the one its price is built on:
//   one remote per room with motors (pricing.js charges a remote per room),
//   channels 1, 2, 3... in invoice order, a new remote after 16 channels.

export const MAX_INVOICE_REMOTE_CHANNELS = 16;

const isMotorItem = (it) => it && it.motorSmart === 'Smart';

/** "Remote 1 - Ch 3", "Remote 2" (no channel), "No remote", or ''. */
export function remoteText(r) {
  if (!r) return '';
  if (r.none) return 'No remote';
  return r.channel ? `Remote ${r.group} - Ch ${r.channel}` : `Remote ${r.group}`;
}

/**
 * items: invoice line items (each with motorSmart, roomId, priceKey,
 * windowIdx). sheetRemotes: { [priceKey]: [remote per window] } or null.
 * Returns { perItem: [remote|null per item], count, source } where count is
 * how many physical remotes the client gets and source is 'sheet', 'quote'
 * or 'none' (no motorized windows).
 */
export function invoiceRemotes(items, sheetRemotes) {
  const list = Array.isArray(items) ? items : [];
  const perItem = list.map(() => null);
  const motorIdx = list.map((it, i) => (isMotorItem(it) ? i : -1)).filter(i => i >= 0);
  if (motorIdx.length === 0) return { perItem, count: 0, source: 'none' };

  const fromSheet = (it) => {
    const arr = sheetRemotes && it && Array.isArray(sheetRemotes[it.priceKey]) ? sheetRemotes[it.priceKey] : null;
    const r = arr ? arr[it.windowIdx] : null;
    return r && (r.none || (Number.isFinite(r.group) && r.group > 0)) ? r : null;
  };
  if (motorIdx.some(i => fromSheet(list[i]))) {
    const groups = new Set();
    motorIdx.forEach(i => {
      const r = fromSheet(list[i]);
      perItem[i] = r;
      if (r && !r.none) groups.add(r.group);
    });
    return { perItem, count: groups.size, source: 'sheet' };
  }

  // No remotes in a sheet: one remote per room, as the price assumes.
  let next = 0;
  const current = {};
  motorIdx.forEach(i => {
    const roomKey = String(list[i].roomId ?? list[i].location ?? '');
    let c = current[roomKey];
    if (!c || c.channel >= MAX_INVOICE_REMOTE_CHANNELS) {
      next += 1;
      c = { group: next, channel: 0 };
      current[roomKey] = c;
    }
    c.channel += 1;
    perItem[i] = { group: c.group, channel: c.channel };
  });
  return { perItem, count: next, source: 'quote' };
}
