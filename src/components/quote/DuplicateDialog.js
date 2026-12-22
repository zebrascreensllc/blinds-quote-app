import React, { useState } from 'react';
import { hasHandSetPrices } from '../../utils/duplicateQuote';

// "Duplicate" (2026-12-22): who is the new quote for? Another client (same
// plan house, only the client details differ) or the same client again.
// "Copy the same prices" keeps the original's prices; not ticked = new prices.
// Nothing is saved here - Continue opens the Quote Create form filled in.
const inputStyle = { width: '100%', padding: '12px', borderRadius: '8px', fontSize: '16px', background: '#1a1a1a', border: '1px solid #555', color: 'white', boxSizing: 'border-box' };
const labelStyle = { fontSize: '13px', color: '#bbb', display: 'block', margin: '12px 0 4px' };

export default function DuplicateDialog({ quote, onClose, onContinue }) {
  const [sameClient, setSameClient] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [location, setLocation] = useState('');
  const [copyPrices, setCopyPrices] = useState(false);
  const custom = hasHandSetPrices(quote);
  const [nameMissing, setNameMissing] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    if (sameClient) { onContinue(null, copyPrices); return; }
    if (!clientName.trim()) { setNameMissing(true); return; }
    onContinue({ clientName: clientName.trim(), clientPhone: clientPhone.trim(), location: location.trim() }, copyPrices);
  };

  const choice = (same, text) => (
    <button
      type="button"
      aria-pressed={sameClient === same}
      onClick={() => setSameClient(same)}
      style={{ flex: 1, padding: '12px 8px', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', background: sameClient === same ? '#0e7490' : '#1a1a1a', color: sameClient === same ? '#fff' : '#aaa', border: `1px solid ${sameClient === same ? '#0e7490' : '#555'}` }}
    >
      {text}
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Duplicate quote" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <form onSubmit={submit} noValidate style={{ background: '#2a2a2a', width: '100%', maxWidth: '520px', maxHeight: '92vh', overflowY: 'auto', borderRadius: '16px 16px 0 0', padding: '20px 16px calc(20px + env(safe-area-inset-bottom))', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <h3 style={{ color: '#fff', fontSize: '18px', margin: 0 }}>Duplicate quote</h3>
          <button type="button" aria-label="Close" onClick={onClose} style={{ fontSize: '22px', color: '#aaa', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 8px' }}>✕</button>
        </div>
        <p style={{ fontSize: '13px', color: '#bbb', margin: '0 0 14px' }}>
          Makes a new, separate quote with the same rooms, sizes, fabric, motors, solar and hub as {quote.clientName ? `${quote.clientName}'s quote` : 'this quote'}. The original does not change.
        </p>

        <div style={{ display: 'flex', gap: '8px' }}>
          {choice(false, 'Another client')}
          {choice(true, 'Same client')}
        </div>

        {sameClient ? (
          <p style={{ fontSize: '14px', color: '#ddd', margin: '14px 0 0', overflowWrap: 'anywhere' }}>
            {[quote.clientName, quote.clientPhone, quote.location].filter(Boolean).join(' · ')}
          </p>
        ) : (
          <>
            <label style={labelStyle} htmlFor="dup-name">New client name</label>
            <input id="dup-name" type="text" autoComplete="off" value={clientName} onChange={e => { setClientName(e.target.value); setNameMissing(false); }} style={{ ...inputStyle, borderColor: nameMissing ? '#f87171' : '#555' }} />
            {nameMissing && <p role="alert" style={{ color: '#f87171', fontSize: '13px', margin: '4px 0 0' }}>Enter the new client's name.</p>}
            <label style={labelStyle} htmlFor="dup-phone">Phone</label>
            <input id="dup-phone" type="tel" autoComplete="off" value={clientPhone} onChange={e => setClientPhone(e.target.value)} style={inputStyle} />
            <label style={labelStyle} htmlFor="dup-address">Address</label>
            <input id="dup-address" type="text" autoComplete="off" value={location} onChange={e => setLocation(e.target.value)} style={inputStyle} />
          </>
        )}

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', margin: '16px 0', padding: '12px', borderRadius: '8px', background: copyPrices ? '#1a3a2a' : '#1a1a1a', border: `1px solid ${copyPrices ? '#4ade80' : '#555'}`, cursor: 'pointer' }}>
          <input type="checkbox" checked={copyPrices} onChange={e => setCopyPrices(e.target.checked)} style={{ width: '22px', height: '22px', flexShrink: 0, margin: 0, cursor: 'pointer' }} />
          <span>
            <span style={{ display: 'block', color: '#fff', fontSize: '15px', fontWeight: 'bold' }}>Copy the same prices</span>
            <span style={{ display: 'block', color: !copyPrices && custom ? '#fbbf24' : '#bbb', fontSize: '13px', marginTop: '4px' }}>
              {copyPrices
                ? `Same prices as the original${custom ? ', including your custom prices and extra charges' : ''}.`
                : `Not ticked: new prices from your standard price list.${custom ? ' The custom prices and extra charges on this quote are left out.' : ''}`}
            </span>
          </span>
        </label>
        <button type="submit" style={{ width: '100%', padding: '14px', borderRadius: '8px', fontWeight: 'bold', fontSize: '16px', background: '#d4af37', color: '#000', border: 'none', cursor: 'pointer' }}>
          Continue
        </button>
        <p style={{ fontSize: '12px', color: '#999', textAlign: 'center', margin: '8px 0 0' }}>You can check and change everything before saving.</p>
      </form>
    </div>
  );
}
