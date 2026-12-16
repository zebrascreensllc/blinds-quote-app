import React, { useState } from 'react';
import { formatMoney } from '../../utils/formatters';
import { sheetCompareRows } from '../../utils/sheetCompare';

// "Compared with vN" (owner's request, 2026-12-15): on a quote version saved
// from a measurement sheet, each window's old size and price next to the new
// ones, so the owner can compare and change prices before making the invoice
// or quote PDF. Every change here is a normal pending edit: nothing is saved
// until "Save All Changes".
//   - "Use $X (exact size)" clears the window's set price, so it is priced
//     from its measured size (same as Bulk Assign Fabric clearing a price).
//   - "Keep quoted $Y" undoes that before saving.
// Typing any other price uses the window's own price pencil below.

const isRange = v => v !== null && typeof v === 'object' && typeof v.min === 'number' && typeof v.max === 'number';
const money = (min, max) => (typeof max === 'number' && Math.abs(max - min) >= 0.005
  ? `$${formatMoney(min)}-$${formatMoney(max)}` : `$${formatMoney(min)}`);
const priceText = v => (v === null || v === undefined ? '-' : (isRange(v) ? money(v.min, v.max) : money(v)));

export default function SheetCompareCard({ quote, effectiveRooms, pricesByKey, grandMin, grandMax, tableEditValues, setTableEditValues }) {
  const [open, setOpen] = useState(true);
  const fromSheet = quote.fromSheet || {};
  const rows = sheetCompareRows(fromSheet, effectiveRooms);
  if (rows.length === 0) return null;
  const cleared = tableEditValues.clearedPriceKeys || new Set();
  const savedPrices = quote.editedPrices?.perWindowPrices || {};

  const setCleared = (keys, clear) => {
    const nextCleared = new Set(cleared);
    const nextPending = { ...tableEditValues.perWindowPrices };
    keys.forEach(k => {
      if (clear) { nextCleared.add(k); delete nextPending[k]; } else nextCleared.delete(k);
    });
    setTableEditValues({ ...tableEditValues, clearedPriceKeys: nextCleared, perWindowPrices: nextPending });
  };

  const view = rows.map(r => {
    const p = pricesByKey[r.key] || {};
    const now = p.override !== null && p.override !== undefined ? p.override : { min: p.computedMin, max: p.computedMax };
    const nowText = isRange(now) ? money(now.min, now.max) : money(now);
    const exactText = typeof p.computedMin === 'number' ? money(p.computedMin, p.computedMax) : null;
    const hasSaved = savedPrices[r.key] !== undefined;
    const isCleared = cleared.has(r.key);
    const pendingTyped = tableEditValues.perWindowPrices?.[r.key] !== undefined;
    return { ...r, nowText, exactText, canUseExact: hasSaved && !isCleared && !pendingTyped && exactText && exactText !== nowText, isCleared, hasSaved };
  });
  const useAllKeys = view.filter(v => v.canUseExact && v.priceKept === 'quoted').map(v => v.key);
  const removed = Array.isArray(fromSheet.removed) ? fromSheet.removed : [];
  const prevMin = fromSheet.previousGrandMin, prevMax = fromSheet.previousGrandMax;

  const btn = { padding: '6px 10px', borderRadius: '6px', border: '1px solid #0e7490', background: 'transparent', color: '#67e8f9', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', marginTop: '6px' };

  return (
    <div style={{ marginBottom: '16px', padding: '12px', background: '#16262a', border: '1px solid #0e7490', borderRadius: '8px' }}>
      <button onClick={() => setOpen(!open)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
        <span style={{ color: '#67e8f9', fontWeight: 'bold', fontSize: '14px', textAlign: 'left' }}>📏 Old vs new (from the measurement sheet)</span>
        <span style={{ color: '#67e8f9' }}>{open ? '▼' : '▶'}</span>
      </button>
      {open && (
        <div style={{ marginTop: '10px' }}>
          <p style={{ color: '#ccc', fontSize: '12px', marginBottom: '10px' }}>
            Compared with {fromSheet.previousVersion || 'the earlier version'}. Change any price here or with ✏️ on the window below, tap Save All Changes, then make the invoice or quote PDF.
          </p>
          {typeof prevMin === 'number' && (
            <p style={{ color: '#fff', fontSize: '13px', marginBottom: '10px' }}>
              Grand total: <b>{money(prevMin, prevMax)}</b> → <b>{money(grandMin, grandMax)}</b>
            </p>
          )}
          {view.map(v => (
            <div key={v.key} style={{ padding: '8px 0', borderTop: '1px solid #24404a' }}>
              <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '13px', margin: 0 }}>{v.name}{v.qty > 1 ? ` (x${v.qty})` : ''}</p>
              <p style={{ color: v.sizeChanged ? '#fbbf24' : '#aaa', fontSize: '12px', margin: '2px 0' }}>
                Size: {v.oldSize} → {v.newSize}{v.fabricChanged ? ' · fabric changed' : ''}
              </p>
              <p style={{ color: '#ddd', fontSize: '12px', margin: '2px 0' }}>
                Price: {priceText(v.oldPrice)} → <b>{v.nowText}</b>
                {v.priceKept === 'quoted' && !v.isCleared ? ' (quoted price kept)' : ''}
                {v.priceKept === 'manual' && !v.isCleared ? ' (your price kept)' : ''}
                {v.isCleared ? ' (exact size, not saved yet)' : ''}
              </p>
              {v.canUseExact && (
                <button style={btn} onClick={() => setCleared([v.key], true)}>Use {v.exactText} (exact size)</button>
              )}
              {v.isCleared && v.hasSaved && (
                <button style={btn} onClick={() => setCleared([v.key], false)}>Keep {priceText(savedPrices[v.key])}</button>
              )}
            </div>
          ))}
          {removed.length > 0 && (
            <div style={{ paddingTop: '8px', borderTop: '1px solid #24404a' }}>
              <p style={{ color: '#f87171', fontSize: '12px', margin: 0 }}>
                Not on the sheet (left off this version): {removed.map(r => `${r.name || 'Window'} ${r.width} x ${r.height}${r.qty > 1 ? ` x${r.qty}` : ''}`).join(', ')}
              </p>
            </div>
          )}
          {useAllKeys.length > 1 && (
            <button style={{ ...btn, width: '100%', marginTop: '10px', padding: '10px' }} onClick={() => setCleared(useAllKeys, true)}>
              Use exact-size prices for all {useAllKeys.length} kept prices
            </button>
          )}
        </div>
      )}
    </div>
  );
}
