import React from 'react';
import { HONEYCOMB_STYLES, honeycombFabricNames } from '../utils/honeycomb';

// In the bulk fabric tools: leave each window's honeycomb type as it is.
export const KEEP_STYLE = 'keep';

// "Honeycomb type" dropdown (Standard / Top to Bottom / Day & Night), shared by
// the quote form, the quote screen and Supplier Measurements.
// allowKeep adds "Don't change" for the bulk tools, so assigning a fabric never
// resets windows that already have a type. fabricText (optional) shows the
// supplier's name of the typed fabric under the dropdown.
export default function HoneycombTypeSelect({ value, onChange, allowKeep = false, fabricText = '', style }) {
  const names = honeycombFabricNames(fabricText);
  return (
    <div style={{ marginBottom: '10px', ...style }}>
      <label style={{ fontSize: '11px', color: '#f0abfc', display: 'block' }}>
        <span style={{ display: 'block', marginBottom: '4px' }}>Honeycomb type</span>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={{ width: '100%', padding: '10px', borderRadius: '6px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #8a4a7a', color: 'white', boxSizing: 'border-box', cursor: 'pointer' }}
        >
          {allowKeep && <option value={KEEP_STYLE}>Don't change (new windows: Standard)</option>}
          {HONEYCOMB_STYLES.map(s => <option key={s.label} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      {names && <p style={{ fontSize: '11px', color: '#888', margin: '4px 0 0' }}>{names}</p>}
    </div>
  );
}
