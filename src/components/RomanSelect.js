import React from 'react';
import { ROMAN, ROMAN_EXTRA_PER_SQM } from '../utils/roman';

// "Make this fabric as: Roller / Roman", shown only for the fabrics that come
// in both. askFirst (bulk tools) starts empty, so the owner always picks one:
// a wrong guess would change the price and what the supplier makes.
export default function RomanSelect({ value, onChange, askFirst = false, style }) {
  return (
    <div style={{ marginBottom: '10px', ...style }}>
      <label style={{ fontSize: '11px', color: '#fdba74', display: 'block' }}>
        <span style={{ display: 'block', marginBottom: '4px' }}>Make this fabric as</span>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={{ width: '100%', padding: '10px', borderRadius: '6px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #9a6a3a', color: 'white', boxSizing: 'border-box', cursor: 'pointer' }}
        >
          {askFirst && <option value="">Choose Roller or Roman</option>}
          <option value="Roller">Roller</option>
          <option value={ROMAN}>Roman (+${ROMAN_EXTRA_PER_SQM} per sq m)</option>
        </select>
      </label>
    </div>
  );
}
