import React from 'react';
import { Trash2 } from 'lucide-react';
import {
  MOTOR_ONLY_KINDS, DEFAULT_MOTOR_ONLY_KIND, newMotorOnlyItem, motorOnlyDefaultPrice,
  motorOnlyQty, motorOnlyPrice, motorOnlyTotal
} from '../../utils/motorOnly';

// Motor-only items (motors sold with NO blind), shared by the quote form and
// the quote screen so both edit them the same way. `items` may hold a price
// still being typed (priceText) or a blank quantity; utils/motorOnly.js
// sanitizeMotorOnlyItems cleans that up before anything is saved.
//   onChange(newItems) - the whole list
//   pricing            - the quote's pricing snapshot (default prices), optional
//   edited             - highlight the total as a pending change (quote screen)

const inputStyle = { width: '100%', padding: '8px', borderRadius: '6px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #444', color: 'white', boxSizing: 'border-box' };
const labelStyle = { fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' };
const stepBtn = (disabled) => ({ width: '34px', height: '32px', borderRadius: '6px', border: 'none', background: disabled ? '#333' : '#d4af37', color: disabled ? '#666' : '#000', fontWeight: 'bold', fontSize: '16px', cursor: disabled ? 'default' : 'pointer' });
const money = (n) => (Math.round(n * 100) / 100).toFixed(2);
const MAX_QTY = 99;

export default function MotorOnlyItemsEditor({ items, onChange, pricing = null, edited = false }) {
  const list = Array.isArray(items) ? items : [];
  const update = (id, patch) => onChange(list.map(it => (it.id === id ? { ...it, ...patch } : it)));
  const total = motorOnlyTotal(list);

  return (
    <div style={{ background: '#1a2a3a', border: '1px solid #3a6a9a', borderRadius: '8px', padding: '12px', marginBottom: '16px' }}>
      <p style={{ color: '#93c5fd', fontWeight: 'bold', fontSize: '13px', margin: '0 0 4px' }}>⚙️ Motors only (no blinds)</p>
      <p style={{ color: '#888', fontSize: '11px', margin: '0 0 10px' }}>
        For motors sold on their own, e.g. to motorize the client's existing blinds. Each line has its own price - change it if needed.
        <br />Default prices: {MOTOR_ONLY_KINDS.map(k => `${k.label} $${motorOnlyDefaultPrice(k.kind, pricing)}`).join(' · ')}
      </p>

      {list.map((it) => {
        const qty = motorOnlyQty(it);
        const price = motorOnlyPrice(it);
        return (
          <div key={it.id} data-testid="motor-only-item" style={{ background: '#242424', border: '1px solid #444', borderRadius: '8px', padding: '10px', marginBottom: '8px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
              <div>
                <label style={labelStyle}>Motor</label>
                <select
                  aria-label="Motor-only type"
                  value={it.kind}
                  // A new type starts at that type's default price.
                  onChange={(e) => update(it.id, { kind: e.target.value, price: motorOnlyDefaultPrice(e.target.value, pricing), priceText: undefined })}
                  style={{ ...inputStyle, cursor: 'pointer' }}
                >
                  {MOTOR_ONLY_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Location (optional)</label>
                <input
                  type="text"
                  aria-label="Motor-only location"
                  placeholder="e.g. Living room"
                  value={it.location || ''}
                  onChange={(e) => update(it.id, { location: e.target.value })}
                  style={inputStyle}
                />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <button type="button" aria-label="One fewer motor" disabled={qty <= 1} onClick={() => update(it.id, { quantity: Math.max(1, qty - 1) })} style={stepBtn(qty <= 1)}>−</button>
                <span style={{ color: '#fff', fontWeight: 'bold', minWidth: '22px', textAlign: 'center' }}>{qty}</span>
                <button type="button" aria-label="One more motor" disabled={qty >= MAX_QTY} onClick={() => update(it.id, { quantity: Math.min(MAX_QTY, qty + 1) })} style={stepBtn(qty >= MAX_QTY)}>+</button>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#aaa', fontSize: '12px' }}>
                x $
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Motor-only price each"
                  value={it.priceText !== undefined ? it.priceText : money(price)}
                  onChange={(e) => {
                    // Digits and one dot only; a blank box counts as $0 until typed.
                    const text = e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                    const parsed = parseFloat(text);
                    update(it.id, { priceText: text, price: text !== '' && !isNaN(parsed) && parsed >= 0 ? parsed : 0 });
                  }}
                  onBlur={() => update(it.id, { priceText: undefined })}
                  style={{ width: '64px', padding: '4px', borderRadius: '4px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                />
                each
              </span>
              <span style={{ color: '#fff', fontWeight: 'bold', fontSize: '13px' }}>${money(qty * price)}</span>
              <button
                type="button"
                aria-label="Remove this motor line"
                onClick={() => { if (window.confirm('Remove this motor line?')) onChange(list.filter(x => x.id !== it.id)); }}
                style={{ padding: '6px', background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => onChange([...list, newMotorOnlyItem(DEFAULT_MOTOR_ONLY_KIND, pricing)])}
        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px dashed #6a9aca', background: 'none', color: '#93c5fd', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
      >
        + Add motor only (no blind)
      </button>
      {list.length > 0 && (
        <p style={{ color: edited ? '#ffcc00' : '#ccc', fontSize: '12px', margin: '8px 0 0', textAlign: 'right' }}>
          Motors only total: <span style={{ fontWeight: 'bold' }}>${money(total)}</span> (sales tax applies)
        </p>
      )}
    </div>
  );
}
