import React from 'react';
import { describeFabrics, mixesCellSizes, CELL_TYPE_NOTE } from '../utils/fabricInfo';

// Says what each fabric number is ("93020A: Honeycomb, 26 mm Plain
// Semi-blackout"), under a fabric box while typing and on each honeycomb
// window. whileTyping also covers the other blind types, and stays quiet about
// a number that isn't in the list yet because it may be half typed.
export default function FabricInfo({ fabricText, whileTyping = false, style }) {
  const items = describeFabrics(fabricText).filter(f => f.honeycomb || (whileTyping && f.text !== 'not in the fabric list'));
  if (items.length === 0) return null;
  const hasHoneycomb = items.some(f => f.honeycomb);
  return (
    <div style={{ padding: '8px 10px', marginBottom: '10px', borderRadius: '6px', background: '#1a1a1a', border: `1px solid ${hasHoneycomb ? '#8a4a7a' : '#444'}`, fontSize: '12px', color: '#eee', ...style }}>
      {items.map(f => <div key={f.number}><strong style={{ color: hasHoneycomb ? '#f0abfc' : '#7dd3fc' }}>{f.number}</strong>: {f.text}</div>)}
      {mixesCellSizes(fabricText) && <div style={{ color: '#fbbf24', marginTop: '4px' }}>⚠️ These fabrics have different cell sizes.</div>}
      {hasHoneycomb && whileTyping && <div style={{ color: '#aaa', fontSize: '11px', marginTop: '4px' }}>{CELL_TYPE_NOTE}</div>}
    </div>
  );
}
