import React, { useState } from 'react';
import { CONTROL_CHOICES, SMALL_MOTOR_LABEL, DEFAULT_SMALL_MOTOR_COST_CLIENT, controlChoice, controlPatch } from '../../utils/smallMotor';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { isBlankGroup } from '../../utils/quoteGroups';
import MotorOnlyItemsEditor from './MotorOnlyItemsEditor';
import { motorOnlyCount, motorOnlyLabel, motorOnlyQty, motorOnlyPrice } from '../../utils/motorOnly';
// The exact cassette names the supplier sheet uses, so a cassette picked here
// lands on the sheet unchanged (one list, so the two can't drift apart).
import { CASSETTE_OPTIONS, ROMAN_CASSETTE_OPTIONS, cassetteFits, cassetteForBlind, quoteCassetteLabel } from '../../utils/cassette';
import { canBeRoman, fabricRoomPatch, isRomanFabricRoom, isRomanRoom, makeOfRoom, ROMAN_CHOICE_NEEDED } from '../../utils/roman';
import RomanSelect from '../RomanSelect';
import { HONEYCOMB, hasHoneycombFabric, honeycombRoomProblems, honeycombStyleOf, isHoneycombRoom, isOnlyHoneycombRoom, honeycombStyleLabel, honeycombFabricNames } from '../../utils/honeycomb';
import HoneycombTypeSelect, { KEEP_STYLE } from '../HoneycombTypeSelect';
import FabricInfo from '../FabricInfo';
import { fabricLines, honeycombConfirmMessage } from '../../utils/fabricInfo';
import { autoDetectBlindTypes, getHeightSurcharge, getWidthSurcharge, findDiscontinuedFabrics, isFabricValid, findClosestFabricMatch } from '../../utils/pricing';

const BLIND_TYPES = ['Roller', 'Zebra', 'Roman', 'Bamboo (Roller)', 'Bamboo (Roman)', HONEYCOMB];

// ✅ NEW: Solar used to be a plain yes/no - now it names which panel/wire
// was actually used, since the supplier needs to know which one to ship.
// A blank string means "no solar" (same falsy-check semantics every
// existing consumer already uses - group.solar / row.solar - continue to
// work unchanged, they just now hold a specific label instead of `true`
// when solar is present). Local to this file, not imported from
// measurementUtils.js's own copy - same deliberate Quote/Supplier
// Measurements isolation every other shared-looking option list here
// already follows (BLIND_TYPES, the Motor <select> options).
const SOLAR_PANEL_OPTIONS = ['AOK', 'G3 - Regular wire', 'G3 - 1meter wire'];

const inputStyle = { width: '100%', padding: '10px', borderRadius: '6px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #444', color: 'white', boxSizing: 'border-box' };
const selectStyle = { ...inputStyle, cursor: 'pointer' };
const labelStyle = { fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' };
const cellStyle = { padding: '6px', fontSize: '12px', color: '#ccc', borderBottom: '1px solid #333', verticalAlign: 'top' };
const headerCellStyle = { padding: '8px 6px', fontSize: '11px', fontWeight: 'bold', color: '#fff', textAlign: 'left', borderBottom: '1px solid #444', whiteSpace: 'nowrap' };

// Generic bulk-tool checklist, same shared pattern as BulkEditorScreen.js
// (Bulk Measurements) - reused here since the interaction is identical,
// just over rooms or window groups instead of measurement rows.
function RowChecklist({ items, selectedIds, toggleInSet, setSelectedIds, renderLabel, accentColor }) {
  if (items.length === 0) {
    return <p style={{ color: '#888', fontSize: '12px' }}>Nothing to select yet.</p>;
  }
  return (
    <>
      <div style={{ display: 'flex', gap: '16px', marginBottom: '8px' }}>
        <button onClick={() => setSelectedIds(new Set(items.map(i => i.key)))} style={{ fontSize: '12px', color: accentColor, background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Select All</button>
        <button onClick={() => setSelectedIds(new Set())} style={{ fontSize: '12px', color: '#888', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Clear</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto', marginBottom: '10px', border: '1px solid #333', borderRadius: '6px', padding: '6px' }}>
        {items.map(item => {
          const checked = selectedIds.has(item.key);
          return (
            <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px', borderRadius: '4px', background: checked ? 'rgba(255,255,255,0.08)' : 'transparent', cursor: 'pointer' }}>
              <input type="checkbox" checked={checked} onChange={() => toggleInSet(item.key, selectedIds, setSelectedIds)} style={{ width: '16px', height: '16px', cursor: 'pointer', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', color: checked ? accentColor : '#ccc' }}>{renderLabel(item)}</span>
            </label>
          );
        })}
      </div>
    </>
  );
}

function BulkToolPanel({ title, icon, bg, border, accentColor, isOpen, onToggle, children }) {
  return (
    <div style={{ background: bg, border: `1px solid ${border}`, borderRadius: '8px', marginBottom: '16px', overflow: 'hidden' }}>
      <button onClick={onToggle} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ color: accentColor, fontWeight: 'bold', fontSize: '13px' }}>{icon} {title}</span>
        <span style={{ color: '#888', fontSize: '14px' }}>{isOpen ? '▼' : '▶'}</span>
      </button>
      {isOpen && <div style={{ padding: '0 16px 16px 16px' }}>{children}</div>}
    </div>
  );
}

// A bulk-first alternative to QuoteFormScreen.js for creating a NEW quote,
// trialed alongside it. Deliberately reuses App.js's real formData/
// generateQuote UNCHANGED - a quote made here is byte-identical in shape to
// one made through the regular form, uses the exact same pricing engine,
// and lands in the exact same Firestore collection - it shows up in Quote
// History, Statistics, Order Analysis exactly like any other quote, with no
// extra code needed anywhere else. Only the entry UX differs: rooms only
// take Qty/Width/Height directly, everything else (fabric/motor/solar) is
// bulk-assigned in one pass instead of per-room/per-window-group, same
// "why is this so repetitive" fix as Bulk Measurements.
export default function BulkQuoteFormScreen({ formData, setFormData, generateQuote, isGeneratingQuote, resetForm, editingQuote, setEditingQuote, setCurrentView }) {
  // Fabric applies at the ROOM level (matches the existing data model -
  // room.fabricInput, not per window group). Motor and Solar apply at the
  // WINDOW GROUP level, keyed the same way the rest of the app keys window
  // groups (`${room.id}_${groupIndex}`), since group ids are only unique
  // within their own room.
  const [fabricSelectedRoomIds, setFabricSelectedRoomIds] = useState(new Set());
  const [motorSelectedKeys, setMotorSelectedKeys] = useState(new Set());
  const [solarSelectedKeys, setSolarSelectedKeys] = useState(new Set());
  const [cassetteSelectedKeys, setCassetteSelectedKeys] = useState(new Set());
  // '' = Standard (S1, or S3 PLUS over 90in) - the default every window has.
  const [bulkCassetteValue, setBulkCassetteValue] = useState('');
  const [bulkCassetteCustomText, setBulkCassetteCustomText] = useState('');
  const [showCassetteTool, setShowCassetteTool] = useState(false);

  const [bulkFabricInput, setBulkFabricInput] = useState('');
  // 'fabric' = exact fabric number, 'blindType' = client hasn't picked a
  // fabric yet, so pricing falls back to a Min/Max range for the selected
  // type(s) - same two modes as the regular Quote Generator's bulk tool.
  const [bulkMode, setBulkMode] = useState('fabric');
  const [bulkBlindTypes, setBulkBlindTypes] = useState([]);
  // Honeycomb type applied together with a honeycomb fabric / blind type.
  const [bulkHoneycombStyle, setBulkHoneycombStyle] = useState(KEEP_STYLE);
  const bulkIsHoneycomb = bulkMode === 'fabric' ? hasHoneycombFabric(bulkFabricInput) : bulkBlindTypes.includes(HONEYCOMB);
  // Roller or Roman, for the fabrics that can be made as both ('' = not chosen yet).
  const [bulkMake, setBulkMake] = useState('');
  const [bulkMotorValue, setBulkMotorValue] = useState('Motor');
  const [bulkSolarValue, setBulkSolarValue] = useState('');

  const [showFabricTool, setShowFabricTool] = useState(false);
  const [showMotorTool, setShowMotorTool] = useState(false);
  const [showSolarTool, setShowSolarTool] = useState(false);

  // ✅ NEW: parity with the original Quote Generator's per-window-group
  // Surcharge Override - collapsed by default, same as there. Keyed
  // `${room.id}_${groupIndex}` like the rest of this screen's per-group state.
  const [expandedSurchargeOverride, setExpandedSurchargeOverride] = useState(new Set());

  // ✅ FIX: accordion for Rooms, same pattern Supplier Measurements already
  // has for its windows (one card open at a time, "Next" advances and
  // collapses the current one to a one-line summary) - this screen never
  // had it, so every room stayed fully expanded and stacked the page taller
  // with each one added. Starts on the first room since this component
  // remounts fresh every time Quote Create is opened (currentView switch,
  // not a toggle), so there's no stale state to worry about across sessions.
  const [expandedRoomId, setExpandedRoomId] = useState(formData.rooms[0]?.id ?? null);

  const toggleInSet = (key, currentSet, setter) => {
    const s = new Set(currentSet);
    if (s.has(key)) s.delete(key); else s.add(key);
    setter(s);
  };

  // ---- Room / window group structure (Qty/Width/Height only) ----
  const addRoom = () => {
    const newRoomId = Math.max(...formData.rooms.map(r => r.id), 0) + 1;
    setFormData({
      ...formData,
      rooms: [...formData.rooms, {
        id: newRoomId, name: '', fabricInput: '', blindTypes: ['Roller'],
        windowGroups: [{ id: 1, quantity: '', width: '', height: '', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }]
      }]
    });
    // Same "newly added item auto-expands" convention Supplier Measurements
    // already uses for addWindowRow.
    setExpandedRoomId(newRoomId);
  };

  const deleteRoom = (roomIndex) => {
    const newRooms = [...formData.rooms];
    const [removed] = newRooms.splice(roomIndex, 1);
    setFormData({ ...formData, rooms: newRooms });
    if (expandedRoomId === removed.id) setExpandedRoomId(null);
  };

  const updateRoomName = (roomIndex, name) => {
    const newRooms = [...formData.rooms];
    newRooms[roomIndex].name = name;
    setFormData({ ...formData, rooms: newRooms });
  };

  const addWindowGroup = (roomIndex) => {
    const newRooms = [...formData.rooms];
    const group = newRooms[roomIndex].windowGroups;
    const newId = Math.max(...group.map(w => w.id), 0) + 1;
    group.push({ id: newId, quantity: '', width: '', height: '', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' });
    setFormData({ ...formData, rooms: newRooms });
  };

  const deleteWindowGroup = (roomIndex, groupIndex) => {
    const newRooms = [...formData.rooms];
    newRooms[roomIndex].windowGroups.splice(groupIndex, 1);
    setFormData({ ...formData, rooms: newRooms });
  };

  const updateWindowGroupField = (roomIndex, groupIndex, field, value) => {
    const newRooms = [...formData.rooms];
    newRooms[roomIndex].windowGroups[groupIndex][field] = value;
    setFormData({ ...formData, rooms: newRooms });
  };

  // ---- Bulk assign fabric (room-level, matches the existing data model) ----
  const roomItems = formData.rooms.map((room, idx) => ({ key: room.id, room, idx }));

  // Roman and the other blinds have different cassettes, so a room that changes
  // gets the matching ones (utils/cassette.js).
  const withCassettes = (room) => ({ ...room, windowGroups: room.windowGroups.map(g => ({ ...g, ...cassetteForBlind(g, isRomanRoom(room)) })) });
  const updateRoomMake = (roomIndex, make) => setFormData({
    ...formData,
    rooms: formData.rooms.map((room, i) => (i === roomIndex ? withCassettes({ ...room, ...fabricRoomPatch(room.fabricInput, autoDetectBlindTypes(room.fabricInput), make) }) : room))
  });

  const applyBulkFabric = () => {
    if (fabricSelectedRoomIds.size === 0) { alert('Select at least one room first.'); return; }

    let newRooms;
    let appliedLabel;
    // The chosen honeycomb type goes on every window of the selected rooms.
    const withStyle = (room) => (bulkIsHoneycomb && bulkHoneycombStyle !== KEEP_STYLE
      ? { ...room, windowGroups: room.windowGroups.map(g => ({ ...g, honeycombStyle: bulkHoneycombStyle })) }
      : room);

    if (bulkMode === 'fabric') {
      // Supplier fabric numbers are upper case ("83003l" -> "83003L").
      const fabricValue = bulkFabricInput.trim().toUpperCase();
      if (!fabricValue) { alert('Enter a fabric number first.'); return; }
      // ✅ NEW: hard block, not a warning - these are out of stock with no
      // more orders being accepted, unlike an unrecognized-fabric typo.
      const discontinued = findDiscontinuedFabrics(fabricValue);
      if (discontinued.length > 0) {
        alert(`${discontinued.join(', ')} ${discontinued.length > 1 ? 'are' : 'is'} out of stock - no longer available to order. Please choose a different fabric.`);
        return;
      }
      // ✅ NEW: catch a typo'd fabric number at the moment it's entered,
      // before it's ever saved into the quote - previously this only
      // surfaced later, reactively, on the Quote Detail screen's own
      // invalid-fabric banner. Soft warning only, same reasoning as that
      // banner: a genuinely new fabric not yet in the catalog is possible.
      const typoWarnings = fabricValue.split(',').map(f => f.trim()).filter(f => f)
        .filter(f => !isFabricValid(f)).map(f => ({ fabric: f, suggestion: findClosestFabricMatch(f) })).filter(w => w.suggestion);
      if (typoWarnings.length > 0) {
        const lines = typoWarnings.map(w => `"${w.fabric}" - did you mean "${w.suggestion}"?`).join('\n');
        if (!window.confirm(`This doesn't look like a real catalog fabric:\n\n${lines}\n\nApply "${fabricValue}" anyway?`)) return;
      }
      if (canBeRoman(fabricValue) && !bulkMake) { alert(ROMAN_CHOICE_NEEDED); return; }
      const detectedTypes = autoDetectBlindTypes(fabricValue);
      newRooms = formData.rooms.map(room =>
        fabricSelectedRoomIds.has(room.id) ? withCassettes(withStyle({ ...room, ...fabricRoomPatch(fabricValue, detectedTypes, bulkMake) })) : room
      );
      appliedLabel = canBeRoman(fabricValue) ? `fabric ${fabricValue} as ${bulkMake}` : `fabric ${fabricLines(fabricValue).join(', ')}`;
    } else {
      if (bulkBlindTypes.length === 0) { alert('Select at least one blind type first.'); return; }
      // Blind-type-only: leave fabricInput blank so pricing uses a Min/Max
      // range for these types instead of one exact fabric price - same
      // fallback behavior as the regular Quote Generator's bulk tool.
      newRooms = formData.rooms.map(room =>
        fabricSelectedRoomIds.has(room.id) ? withCassettes(withStyle({ ...room, fabricInput: '', blindTypes: [...bulkBlindTypes], romanFabric: false })) : room
      );
      appliedLabel = `blind type "${bulkBlindTypes.join(', ')}" (Min/Max estimate, no exact fabric)`;
    }

    const notMade = honeycombRoomProblems(newRooms.filter(r => fabricSelectedRoomIds.has(r.id)));
    if (notMade.length > 0) {
      alert(`The supplier doesn't make this:\n\n${notMade.map(p => `• ${p}`).join('\n')}\n\nChoose another fabric or honeycomb type.`);
      return;
    }

    const count = fabricSelectedRoomIds.size;
    if (bulkMode === 'fabric') {
      const others = formData.rooms.filter(r => !fabricSelectedRoomIds.has(r.id)).map(r => ({ name: r.name, fabricText: r.fabricInput }));
      const question = honeycombConfirmMessage(bulkFabricInput, others, `${count} room${count > 1 ? 's' : ''}`);
      if (question && !window.confirm(question)) return;
    }
    setFormData({ ...formData, rooms: newRooms });
    setBulkFabricInput('');
    setBulkBlindTypes([]);
    setBulkHoneycombStyle(KEEP_STYLE);
    setBulkMake('');
    setFabricSelectedRoomIds(new Set());
    alert(`Applied ${appliedLabel} to ${count} room${count > 1 ? 's' : ''}.`);
  };

  // ---- Bulk assign motor / solar (window-group-level) ----
  const allGroupItems = [];
  formData.rooms.forEach(room => {
    room.windowGroups.forEach((group, groupIndex) => {
      allGroupItems.push({ key: `${room.id}_${groupIndex}`, room, group, groupIndex });
    });
  });
  // Honeycomb blinds have no S1 / V3 / S3 cassette.
  const cassetteGroupItems = allGroupItems.filter(i => !isOnlyHoneycombRoom(i.room));
  const motorGroupItems = allGroupItems.filter(i => i.group.controlType === 'Motor');
  // Empty groups are dropped when the quote is generated (see generateQuote).
  const blankGroupCount = allGroupItems.filter(i => isBlankGroup(i.group)).length;

  const applyBulkMotor = () => {
    if (motorSelectedKeys.size === 0) { alert('Select at least one window group first.'); return; }
    const newRooms = formData.rooms.map(room => ({
      ...room,
      windowGroups: room.windowGroups.map((group, groupIndex) => {
        const key = `${room.id}_${groupIndex}`;
        if (!motorSelectedKeys.has(key)) return group;
        // controlPatch: 'Small motor' = Motor + motorSize 'Small'; anything that
        // isn't a motor also drops Solar (same rule as everywhere else).
        const patch = controlPatch(bulkMotorValue);
        return { ...group, ...patch };
      })
    }));
    setFormData({ ...formData, rooms: newRooms });
    const count = motorSelectedKeys.size;
    setMotorSelectedKeys(new Set());
    alert(`Set ${count} window group${count > 1 ? 's' : ''} to "${bulkMotorValue}".`);
  };

  const applyBulkSolar = () => {
    if (solarSelectedKeys.size === 0) { alert('Select at least one motorized window group first.'); return; }
    const newRooms = formData.rooms.map(room => ({
      ...room,
      windowGroups: room.windowGroups.map((group, groupIndex) => {
        const key = `${room.id}_${groupIndex}`;
        if (!solarSelectedKeys.has(key)) return group;
        return { ...group, solar: bulkSolarValue };
      })
    }));
    setFormData({ ...formData, rooms: newRooms });
    const count = solarSelectedKeys.size;
    setSolarSelectedKeys(new Set());
    alert(`Set Solar = ${bulkSolarValue || 'No'} for ${count} window group${count > 1 ? 's' : ''}.`);
  };

  // ---- Bulk assign cassette (window-group-level, like the supplier sheet) ----
  const applyBulkCassette = () => {
    if (cassetteSelectedKeys.size === 0) { alert('Select at least one window group first.'); return; }
    const customText = bulkCassetteCustomText.trim();
    if (bulkCassetteValue === 'Custom' && !customText) { alert('Describe the custom cassette first.'); return; }
    const wrong = cassetteGroupItems.filter(i => cassetteSelectedKeys.has(i.key) && !cassetteFits(bulkCassetteValue, isRomanRoom(i.room)));
    if (wrong.length > 0) {
      alert(`This cassette is ${ROMAN_CASSETTE_OPTIONS.includes(bulkCassetteValue) ? 'only for Roman blinds' : 'not for Roman blinds'}. Untick: ${[...new Set(wrong.map(i => i.room.name || 'Room'))].join(', ')}.`);
      return;
    }
    const newRooms = formData.rooms.map(room => ({
      ...room,
      windowGroups: room.windowGroups.map((group, groupIndex) => {
        if (!cassetteSelectedKeys.has(`${room.id}_${groupIndex}`)) return group;
        return { ...group, cassette: bulkCassetteValue, cassetteCustomText: bulkCassetteValue === 'Custom' ? customText : '' };
      })
    }));
    setFormData({ ...formData, rooms: newRooms });
    const count = cassetteSelectedKeys.size;
    setCassetteSelectedKeys(new Set());
    alert(`Set cassette for ${count} window group${count > 1 ? 's' : ''}.`);
  };

  return (
    <div style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)', minHeight: '100vh', paddingBottom: '48px', padding: '32px 16px' }}>
      <div style={{ maxWidth: '700px', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '32px' }}>
          <button onClick={() => { setCurrentView('menu'); resetForm(); setEditingQuote(null); }} style={{ padding: '8px', borderRadius: '8px', background: 'rgba(100,100,100,0.3)', border: 'none', cursor: 'pointer' }}>
            <ArrowLeft size={24} color="#aaa" />
          </button>
          <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: '#fff', fontFamily: 'Georgia, serif' }}>{editingQuote ? 'Edit Quote' : 'Quote Create'}</h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '32px' }}>
          <input type="text" placeholder="Client Name" value={formData.clientName} onChange={(e) => setFormData({ ...formData, clientName: e.target.value })} style={{ ...inputStyle, fontSize: '16px', padding: '12px' }} />
          <input type="tel" placeholder="Client Phone" value={formData.clientPhone} onChange={(e) => setFormData({ ...formData, clientPhone: e.target.value })} style={{ ...inputStyle, fontSize: '16px', padding: '12px' }} />
          <input type="text" placeholder="Client Address" value={formData.location} onChange={(e) => setFormData({ ...formData, location: e.target.value })} style={{ ...inputStyle, fontSize: '16px', padding: '12px' }} />
          <input type="date" value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} style={{ ...inputStyle, fontSize: '16px', padding: '12px' }} />
        </div>

        {/* 4. Rooms - name + Qty/Width/Height only. Accordion, same pattern
            as Supplier Measurements: only the current room's card is open,
            with a "Next Room" button advancing to the next one - finished
            rooms collapse to a one-line summary instead of staying
            expanded and pushing everything else down the page. */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Rooms</p>
        {formData.rooms.map((room, roomIndex) => {
          const isExpanded = expandedRoomId === room.id;
          const isLastRoom = roomIndex === formData.rooms.length - 1;
          const totalQty = room.windowGroups.reduce((sum, g) => sum + (parseInt(g.quantity) || 0), 0);
          const sizes = [...new Set(room.windowGroups.filter(g => g.width && g.height).map(g => `${g.width}x${g.height}`))].join(', ');
          const summaryText = totalQty > 0
            ? `${totalQty} window${totalQty > 1 ? 's' : ''}${sizes ? ` • ${sizes}` : ''}`
            : 'No windows yet';

          return (
          <div key={room.id} style={{ background: '#2a2a2a', border: '1px solid #444', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: isExpanded ? '12px' : '0' }}>
              {isExpanded ? (
                <input type="text" placeholder="Room Name" value={room.name} onChange={(e) => updateRoomName(roomIndex, e.target.value)} style={{ ...inputStyle, fontWeight: 'bold', flex: 1 }} />
              ) : (
                // Name on top, the window summary on its own line below. They
                // used to share one row with the summary set to never wrap, so
                // a room with several sizes pushed its own name off the card
                // (blank name, "Liv...").
                <div onClick={() => setExpandedRoomId(room.id)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                  <div style={{ fontWeight: 'bold', fontSize: '14px', color: room.name.trim() ? '#d4af37' : '#888', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {room.name.trim() || `Room ${roomIndex + 1}`}
                  </div>
                  <div style={{ fontSize: '12px', color: '#888', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summaryText}</div>
                </div>
              )}
              <button onClick={() => deleteRoom(roomIndex)} title="Delete this room" style={{ padding: '10px', borderRadius: '6px', background: '#b91c1c', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}>
                <Trash2 size={16} />
              </button>
              <button
                onClick={() => setExpandedRoomId(isExpanded ? null : room.id)}
                style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: '4px', flexShrink: 0 }}
              >
                <span style={{ color: '#888', fontSize: '14px' }}>{isExpanded ? '▼' : '▶'}</span>
              </button>
            </div>

            {isExpanded && (
            <>
            {canBeRoman(room.fabricInput) && <RomanSelect value={makeOfRoom(room)} onChange={(v) => updateRoomMake(roomIndex, v)} />}
            {room.windowGroups.map((group, groupIndex) => {
              // ✅ NEW: parity with the original Quote Generator's per-window-
              // group Surcharge Override - same collapsed-by-default panel,
              // same key shape, same auto-calc preview + Reset to Auto.
              const surchargeKey = `${room.id}_${groupIndex}`;
              const isSurchargeExpanded = expandedSurchargeOverride.has(surchargeKey);
              const toggleSurchargeSection = () => {
                const s = new Set(expandedSurchargeOverride);
                if (s.has(surchargeKey)) s.delete(surchargeKey); else s.add(surchargeKey);
                setExpandedSurchargeOverride(s);
              };
              return (
                <div key={group.id} style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '8px', alignItems: 'start', marginBottom: '6px' }}>
                    <div>
                      {groupIndex === 0 && <label style={labelStyle}>Qty</label>}
                      <input type="number" placeholder="Qty" value={group.quantity} onChange={(e) => updateWindowGroupField(roomIndex, groupIndex, 'quantity', e.target.value)} style={inputStyle} />
                    </div>
                    <div>
                      {groupIndex === 0 && <label style={labelStyle}>Width</label>}
                      <input type="text" placeholder="Width" value={group.width} onChange={(e) => updateWindowGroupField(roomIndex, groupIndex, 'width', e.target.value)} style={inputStyle} />
                    </div>
                    <div>
                      {groupIndex === 0 && <label style={labelStyle}>Height</label>}
                      <input type="text" placeholder="Height" value={group.height} onChange={(e) => updateWindowGroupField(roomIndex, groupIndex, 'height', e.target.value)} style={inputStyle} />
                    </div>
                    <div>
                      {groupIndex === 0 && <label style={labelStyle}>&nbsp;</label>}
                      <button onClick={() => deleteWindowGroup(roomIndex, groupIndex)} style={{ padding: '10px', borderRadius: '6px', background: '#444', border: 'none', color: '#f87171', cursor: 'pointer' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {isHoneycombRoom(room) && (
                    <HoneycombTypeSelect value={honeycombStyleOf(group)} onChange={(v) => updateWindowGroupField(roomIndex, groupIndex, 'honeycombStyle', v)} style={{ marginBottom: '6px' }} />
                  )}
                  <div style={{ borderRadius: '6px', border: '1px solid #4a6a4a', overflow: 'hidden' }}>
                    <button onClick={toggleSurchargeSection} style={{ width: '100%', textAlign: 'left', background: '#2a3a2a', border: 'none', cursor: 'pointer', padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#aaa' }}>Surcharge Override (Optional){typeof group.surchargeOverride === 'number' && ` — Overridden: $${group.surchargeOverride.toFixed(0)}`}</span>
                      <span style={{ color: '#888', fontSize: '12px' }}>{isSurchargeExpanded ? '▼' : '▶'}</span>
                    </button>
                    {isSurchargeExpanded && (
                      <div style={{ padding: '8px', background: '#2a3a2a' }}>
                        <p style={{ fontSize: '12px', color: '#888', marginBottom: '8px' }}>
                          Auto: ${(() => {
                            try {
                              const widthVal = (group.width || '').trim();
                              const heightVal = (group.height || '').trim();
                              const w = widthVal ? getWidthSurcharge(widthVal) : 0;
                              const h = heightVal ? getHeightSurcharge(heightVal) : 0;
                              const total = w + h;
                              return isNaN(total) ? '0' : total.toFixed(0);
                            } catch (e) {
                              console.error('Surcharge calc error:', e);
                              return '0';
                            }
                          })()} {typeof group.surchargeOverride === 'number' && `→ Overridden: $${group.surchargeOverride.toFixed(0)}`}
                        </p>
                        <input
                          type="number"
                          placeholder="Leave blank to use auto-calculated"
                          value={typeof group.surchargeOverride === 'number' ? group.surchargeOverride : ''}
                          onChange={(e) => updateWindowGroupField(roomIndex, groupIndex, 'surchargeOverride', e.target.value === '' ? null : parseFloat(e.target.value) || 0)}
                          style={{ width: '100%', padding: '6px', borderRadius: '4px', fontSize: '12px', background: '#0a0a0a', border: '1px solid #555', color: 'white', marginBottom: '6px', boxSizing: 'border-box' }}
                        />
                        <button onClick={() => updateWindowGroupField(roomIndex, groupIndex, 'surchargeOverride', null)} style={{ fontSize: '10px', padding: '4px 8px', background: 'transparent', color: '#888', border: '1px solid #555', borderRadius: '4px', cursor: 'pointer' }}>Reset to Auto</button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <button onClick={() => addWindowGroup(roomIndex)} style={{ width: '100%', padding: '10px', marginTop: '4px', borderRadius: '6px', color: '#888', fontWeight: 'bold', fontSize: '13px', background: 'transparent', border: '2px dashed #555', cursor: 'pointer' }}>
              + Add Window Group
            </button>

            {!isLastRoom ? (
              <button
                onClick={() => setExpandedRoomId(formData.rooms[roomIndex + 1].id)}
                style={{ width: '100%', padding: '10px', marginTop: '10px', borderRadius: '6px', background: '#4ade80', color: '#000', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}
              >
                Next Room →
              </button>
            ) : (
              <button
                onClick={() => setExpandedRoomId(null)}
                style={{ width: '100%', padding: '10px', marginTop: '10px', borderRadius: '6px', background: '#333', color: '#ccc', border: '1px solid #555', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}
              >
                ✓ Last Room - Done
              </button>
            )}
            </>
            )}
          </div>
          );
        })}
        <button onClick={addRoom} style={{ width: '100%', padding: '14px', borderRadius: '8px', color: '#888', fontWeight: 'bold', fontSize: '15px', background: 'transparent', border: '2px dashed #666', cursor: 'pointer', marginBottom: '24px' }}>
          + Add Room
        </button>

        {/* 5. Bulk Assign Fabric */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Bulk Assign Fabric</p>
        <BulkToolPanel title="Bulk Assign Fabric" icon="🧵" bg="#1a2a3a" border="#4a6a8a" accentColor="#7dd3fc" isOpen={showFabricTool} onToggle={() => setShowFabricTool(!showFabricTool)}>
          {/* Mode toggle: exact fabric vs. blind-type-only estimate - same
              two modes as the regular Quote Generator's bulk tool. */}
          <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
            <button
              onClick={() => setBulkMode('fabric')}
              style={{ flex: 1, padding: '10px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', background: bulkMode === 'fabric' ? '#0e7490' : '#0a0a0a', color: bulkMode === 'fabric' ? '#fff' : '#888', border: bulkMode === 'fabric' ? '1px solid #0e7490' : '1px solid #444' }}
            >
              Fabric Number
            </button>
            <button
              onClick={() => setBulkMode('blindType')}
              style={{ flex: 1, padding: '10px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', background: bulkMode === 'blindType' ? '#0e7490' : '#0a0a0a', color: bulkMode === 'blindType' ? '#fff' : '#888', border: bulkMode === 'blindType' ? '1px solid #0e7490' : '1px solid #444' }}
            >
              Blind Type (no fabric yet)
            </button>
          </div>

          {bulkMode === 'fabric' ? (
            <input type="text" placeholder="e.g., 82086K, 82067E" value={bulkFabricInput} onChange={(e) => setBulkFabricInput(e.target.value)} style={{ ...inputStyle, marginBottom: '10px' }} />
          ) : (
            <div style={{ marginBottom: '10px' }}>
              <p style={{ fontSize: '12px', color: '#aaa', marginBottom: '8px' }}>For a Min/Max price range instead of an exact price - select one or more:</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {BLIND_TYPES.map(type => {
                  const checked = bulkBlindTypes.includes(type);
                  return (
                    <label key={type} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px', borderRadius: '6px', background: checked ? '#1a3a4a' : '#0a0a0a', border: checked ? '1px solid #4ade80' : '1px solid #444', cursor: 'pointer', fontSize: '13px', color: checked ? '#4ade80' : '#ccc' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setBulkBlindTypes([...new Set([...bulkBlindTypes, type])]);
                          } else {
                            setBulkBlindTypes(bulkBlindTypes.filter(t => t !== type));
                          }
                        }}
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                      />
                      {type}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {bulkMode === 'fabric' && <FabricInfo fabricText={bulkFabricInput} whileTyping />}
          {bulkMode === 'fabric' && canBeRoman(bulkFabricInput) && <RomanSelect askFirst value={bulkMake} onChange={setBulkMake} />}
          {bulkIsHoneycomb && (
            <HoneycombTypeSelect allowKeep value={bulkHoneycombStyle} onChange={setBulkHoneycombStyle} />
          )}

          <RowChecklist
            items={roomItems}
            selectedIds={fabricSelectedRoomIds}
            toggleInSet={toggleInSet}
            setSelectedIds={setFabricSelectedRoomIds}
            accentColor="#7dd3fc"
            renderLabel={(item) => (
              <>{item.room.name || `Room ${item.idx + 1}`}<span style={{ color: '#666' }}>{item.room.fabricInput.trim() ? ` — ${canBeRoman(item.room.fabricInput) ? `${item.room.fabricInput}: ${makeOfRoom(item.room)}` : fabricLines(item.room.fabricInput).join('; ')}` : ` — ${(item.room.blindTypes || ['Roller']).join(', ')} (no fabric set)`}</span></>
            )}
          />
          <button onClick={applyBulkFabric} style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#0e7490', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}>
            Apply to {fabricSelectedRoomIds.size} Selected
          </button>
        </BulkToolPanel>

        {/* 6. Bulk Assign Motor */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Bulk Assign Motor</p>
        <BulkToolPanel title="Bulk Assign Motor" icon="⚙️" bg="#2a2a1a" border="#8a7a4a" accentColor="#fbbf24" isOpen={showMotorTool} onToggle={() => setShowMotorTool(!showMotorTool)}>
          <label style={labelStyle}>Set Type to</label>
          <select value={bulkMotorValue} onChange={(e) => setBulkMotorValue(e.target.value)} style={{ ...selectStyle, marginBottom: '10px' }}>
            {CONTROL_CHOICES.map(c => <option key={c} value={c}>{c === SMALL_MOTOR_LABEL ? `${c} ($${DEFAULT_SMALL_MOTOR_COST_CLIENT} motor)` : c}</option>)}
          </select>
          <RowChecklist
            items={allGroupItems}
            selectedIds={motorSelectedKeys}
            toggleInSet={toggleInSet}
            setSelectedIds={setMotorSelectedKeys}
            accentColor="#fbbf24"
            renderLabel={(item) => (
              <>{item.room.name || 'Room'} ({item.group.width || '?'}x{item.group.height || '?'})<span style={{ color: '#666' }}> — currently {controlChoice(item.group)}</span></>
            )}
          />
          <button onClick={applyBulkMotor} style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#a16207', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}>
            Apply to {motorSelectedKeys.size} Selected
          </button>
        </BulkToolPanel>

        {/* 7. Bulk Assign Solar */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Bulk Assign Solar</p>
        <BulkToolPanel title="Bulk Assign Solar (motorized windows only)" icon="☀️" bg="#2a2a1a" border="#8a8a4a" accentColor="#fde047" isOpen={showSolarTool} onToggle={() => setShowSolarTool(!showSolarTool)}>
          <label style={labelStyle}>Set Solar to</label>
          <select value={bulkSolarValue} onChange={(e) => setBulkSolarValue(e.target.value)} style={{ ...selectStyle, marginBottom: '10px' }}>
            <option value="">No</option>
            {SOLAR_PANEL_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
          </select>
          {motorGroupItems.length === 0 ? (
            <p style={{ color: '#888', fontSize: '12px' }}>No motorized window groups yet - assign Motor above first.</p>
          ) : (
            <RowChecklist
              items={motorGroupItems}
              selectedIds={solarSelectedKeys}
              toggleInSet={toggleInSet}
              setSelectedIds={setSolarSelectedKeys}
              accentColor="#fde047"
              renderLabel={(item) => (
                <>{item.room.name || 'Room'} ({item.group.width || '?'}x{item.group.height || '?'})<span style={{ color: '#666' }}> — Solar currently {item.group.solar || 'No'}</span></>
              )}
            />
          )}
          <button onClick={applyBulkSolar} disabled={motorGroupItems.length === 0} style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#a16207', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: motorGroupItems.length === 0 ? 'default' : 'pointer', opacity: motorGroupItems.length === 0 ? 0.5 : 1 }}>
            Apply to {solarSelectedKeys.size} Selected
          </button>
        </BulkToolPanel>

        {/* Cassette - same choices as Supplier Measurements. Standard = S1,
            or S3 PLUS for windows over 90in tall (what the sheet always
            defaulted to). A choice here carries onto the supplier sheet. */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Cassette</p>
        <BulkToolPanel title="Bulk Assign Cassette" icon="🧱" bg="#1a2a2a" border="#4a8a7a" accentColor="#5eead4" isOpen={showCassetteTool} onToggle={() => setShowCassetteTool(!showCassetteTool)}>
          <label style={labelStyle}>Set Cassette to</label>
          <select value={bulkCassetteValue} onChange={(e) => setBulkCassetteValue(e.target.value)} style={{ ...selectStyle, marginBottom: '10px' }}>
            <option value="">Standard (S1, or S3 PLUS over 90in)</option>
            <optgroup label="Roller, Zebra, Bamboo">
              {CASSETTE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </optgroup>
            <optgroup label="Roman">
              {ROMAN_CASSETTE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </optgroup>
          </select>
          {bulkCassetteValue === 'Custom' && (
            <input
              type="text"
              placeholder="Describe cassette"
              value={bulkCassetteCustomText}
              onChange={(e) => setBulkCassetteCustomText(e.target.value)}
              style={{ ...inputStyle, marginBottom: '10px' }}
            />
          )}
          <RowChecklist
            items={cassetteGroupItems}
            selectedIds={cassetteSelectedKeys}
            toggleInSet={toggleInSet}
            setSelectedIds={setCassetteSelectedKeys}
            accentColor="#5eead4"
            renderLabel={(item) => (
              <>{item.room.name || 'Room'} ({item.group.width || '?'}x{item.group.height || '?'})<span style={{ color: '#666' }}> — currently {quoteCassetteLabel(item.group, isRomanRoom(item.room))}</span></>
            )}
          />
          <button onClick={applyBulkCassette} style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#0f766e', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}>
            Apply to {cassetteSelectedKeys.size} Selected
          </button>
        </BulkToolPanel>

        {/* Motors sold with NO blind (owner's request, 2026-12-10) - a quote
            can be only this, with no windows at all. */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Motors only</p>
        <MotorOnlyItemsEditor
          items={formData.motorOnlyItems || []}
          onChange={(items) => setFormData({ ...formData, motorOnlyItems: items })}
        />

        {/* ✅ NEW: Hub - a smart-home hub covers many motorized windows (not
            per-window like Motor/Solar), so this only shows once there's at
            least one motorized window, and is a single quote-level charge
            rather than a per-window bulk-assign tool. Quantity auto-suggests
            1 per 20 motors when first turned on (large jobs need a 2nd hub),
            editable afterward. A price of $0 means complimentary - shown
            everywhere downstream as "Complimentary" rather than "$0". */}
        {(motorGroupItems.length > 0 || motorOnlyCount(formData.motorOnlyItems) > 0) && (() => {
          const hub = formData.hub || { included: false, quantity: 1, price: 65 };
          // Motors sold on their own need the hub just the same.
          const motorWindowCount = motorGroupItems.reduce((sum, i) => sum + (parseInt(i.group.quantity) || 0), 0) + motorOnlyCount(formData.motorOnlyItems);
          const suggestedQty = Math.max(1, Math.ceil(motorWindowCount / 20));
          return (
            <>
              <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Hub</p>
              <div style={{ background: '#2a1a2a', border: '1px solid #8a4a7a', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', marginBottom: hub.included ? '12px' : 0 }}>
                  <input
                    type="checkbox"
                    checked={hub.included}
                    onChange={(e) => {
                      const included = e.target.checked;
                      setFormData({ ...formData, hub: { ...hub, included, quantity: included && hub.quantity === 1 ? suggestedQty : hub.quantity } });
                    }}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <span style={{ color: '#f0abfc', fontWeight: 'bold', fontSize: '13px' }}>Include Hub ({motorWindowCount} motorized window{motorWindowCount === 1 ? '' : 's'})</span>
                </label>
                {hub.included && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={labelStyle}>Quantity</label>
                      <input
                        type="number"
                        min="1"
                        value={hub.quantity}
                        // The box may be empty while typing: forcing 1 back in on
                        // every keystroke turned "delete, then type 2" into 12
                        // hubs. Blank becomes 1 on blur and when the quote is saved.
                        onChange={(e) => setFormData({ ...formData, hub: { ...hub, quantity: e.target.value === '' ? '' : (parseInt(e.target.value) || 1) } })}
                        onBlur={() => { if (!(parseInt(hub.quantity) >= 1)) setFormData({ ...formData, hub: { ...hub, quantity: 1 } }); }}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Price per Hub</label>
                      <input
                        type="number"
                        min="0"
                        value={hub.price}
                        onChange={(e) => setFormData({ ...formData, hub: { ...hub, price: e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0) } })}
                        style={inputStyle}
                      />
                      <p style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>{hub.price === 0 ? 'Complimentary (not charged)' : `Total: $${((parseInt(hub.quantity) || 1) * hub.price).toFixed(2)}`}</p>
                    </div>
                  </div>
                )}
              </div>
            </>
          );
        })()}

        {/* ✅ NEW: Other Expenses - a flat, untaxed, quote-level charge (old
            blind removal, misc fees, etc), settable right here at creation
            time instead of only after the fact from the saved quote's
            pricing screen. Always shown (not gated like Hub/Motor/Solar)
            since it can apply to any quote. Defaults to $0/"Other Expenses" -
            generateQuote() merges these two fields into
            editedPrices.otherExpenses when the quote is actually saved. */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px' }}>Other Expenses</p>
        <div style={{ background: '#3a3a2a', border: '1px solid #8a8a4a', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={labelStyle}>Description</label>
              <input
                type="text"
                placeholder="e.g. Old blind removal"
                value={formData.otherExpensesLabel || ''}
                onChange={(e) => setFormData({ ...formData, otherExpensesLabel: e.target.value })}
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Amount</label>
              <input
                type="number"
                min="0"
                value={formData.otherExpensesAmount || 0}
                onChange={(e) => setFormData({ ...formData, otherExpensesAmount: e.target.value === '' ? 0 : Math.max(0, parseFloat(e.target.value) || 0) })}
                style={inputStyle}
              />
            </div>
          </div>
          <p style={{ fontSize: '11px', color: '#888', marginTop: '8px' }}>Added to Grand Total, not taxed. Leave at $0 if none.</p>
        </div>

        {/* 8. Review table */}
        <p style={{ color: '#fff', fontWeight: 'bold', fontSize: '14px', marginBottom: '8px', marginTop: '8px' }}>Review</p>
        <div style={{ overflowX: 'auto', marginBottom: '24px', border: '1px solid #444', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ background: '#1a1a1a' }}>
              <tr>
                <th style={headerCellStyle}>Room</th>
                <th style={headerCellStyle}>Qty</th>
                <th style={headerCellStyle}>Size</th>
                <th style={headerCellStyle}>Fabric</th>
                <th style={headerCellStyle}>Type</th>
                <th style={headerCellStyle}>Solar</th>
                <th style={headerCellStyle}>Cassette</th>
              </tr>
            </thead>
            <tbody>
              {allGroupItems.map(item => (
                <tr key={item.key}>
                  <td style={{ ...cellStyle, color: '#d4af37', fontWeight: 'bold' }}>{item.room.name || 'Unnamed'}</td>
                  <td style={cellStyle}>{item.group.quantity || '—'}</td>
                  <td style={cellStyle}>{item.group.width || '?'} x {item.group.height || '?'}</td>
                  <td style={cellStyle}>
                    {item.room.fabricInput || `${(item.room.blindTypes || ['Roller']).join(', ')} (no fabric)`}
                    {isRomanFabricRoom(item.room) && <div style={{ color: '#fdba74', fontSize: '11px' }}>Roman</div>}
                    {isHoneycombRoom(item.room) && <div style={{ color: '#f0abfc', fontSize: '11px' }}>{`Honeycomb - ${honeycombStyleLabel(item.group)}`}{honeycombFabricNames(item.room.fabricInput) && <div>{honeycombFabricNames(item.room.fabricInput)}</div>}</div>}
                  </td>
                  <td style={cellStyle}>{controlChoice(item.group)}</td>
                  <td style={cellStyle}>{item.group.solar || 'No'}</td>
                  <td style={cellStyle}>{isOnlyHoneycombRoom(item.room) ? '—' : quoteCassetteLabel(item.group, isRomanRoom(item.room))}</td>
                </tr>
              ))}
              {(formData.motorOnlyItems || []).map(it => (
                <tr key={it.id}>
                  <td style={{ ...cellStyle, color: '#93c5fd', fontWeight: 'bold' }}>{(it.location || '').trim() || 'Motor only'}</td>
                  <td style={cellStyle}>{motorOnlyQty(it)}</td>
                  <td style={cellStyle}>—</td>
                  <td style={cellStyle}>No blind</td>
                  <td style={cellStyle}>{motorOnlyLabel(it.kind)} @ ${motorOnlyPrice(it).toFixed(2)}</td>
                  <td style={cellStyle}>—</td>
                  <td style={cellStyle}>—</td>
                </tr>
              ))}
              {allGroupItems.length === 0 && !(formData.motorOnlyItems || []).length && (
                <tr><td style={cellStyle} colSpan={7}>No window groups yet - add a room above.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 9. Generate Quote - same function the regular Quote Generator uses,
            unchanged: same pricing engine, same quote object shape, same
            Firestore write. ✅ FIX: disabled + relabeled while a save is in
            flight - previously this button gave no feedback at all while
            waiting on Firestore, so a slow/stalled save got clicked
            repeatedly (a real incident: 22 duplicate versions from one
            intended save). Now a click is visibly acknowledged immediately
            and further clicks are ignored until this one finishes. */}
        {blankGroupCount > 0 && (blankGroupCount < allGroupItems.length || (formData.motorOnlyItems || []).length > 0) && (
          <p style={{ fontSize: '12px', color: '#fbbf24', margin: '0 0 8px' }}>
            {blankGroupCount} window group{blankGroupCount > 1 ? 's have' : ' has'} no width or height and will be left out of the quote (a room with nothing in it is left out too).
          </p>
        )}
        <button
          onClick={generateQuote}
          disabled={isGeneratingQuote}
          style={{ width: '100%', padding: '16px', borderRadius: '8px', fontWeight: 'bold', fontSize: '16px', background: '#d4af37', color: '#000', border: 'none', cursor: isGeneratingQuote ? 'default' : 'pointer', opacity: isGeneratingQuote ? 0.6 : 1 }}
        >
          {isGeneratingQuote ? 'Creating...' : (editingQuote ? 'Save as New Version' : 'Generate Quote')}
        </button>
      </div>
    </div>
  );
}
