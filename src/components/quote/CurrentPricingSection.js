import React from 'react';
import { CONTROL_CHOICES, controlChoice, controlPatch } from '../../utils/smallMotor';
import { Trash2 } from 'lucide-react';
import { SALES_TAX_RATE } from '../../utils/constants';
import { formatPrice, formatMoney, isRangeOverride, formatPriceOverride, filterNumericText, normalizeSizeText, sizeTextProblem, taxPercentProblem } from '../../utils/formatters';
import { motorStepperInfo, savedGroupQty, hasBadQty } from '../../utils/quoteGroups';
import { canBeRoman, isRomanRoom, makeOfRoom } from '../../utils/roman';
import RomanSelect from '../RomanSelect';
import { CASSETTE_OPTIONS, ROMAN_CASSETTE_OPTIONS, quoteCassetteLabel, hasChosenCassette, CASSETTE_UPGRADE_PER_SQM } from '../../utils/cassette';
import { isHoneycombRoom, isOnlyHoneycombRoom, honeycombStyleOf, honeycombStyleLabel, isStyleUnavailable } from '../../utils/honeycomb';
import { HONEYCOMB_MOTOR_LABEL } from '../../utils/honeycombMotor';
import HoneycombTypeSelect from '../HoneycombTypeSelect';
import FabricInfo from '../FabricInfo';
import { calculateGroupQuote, getBlindTypeFromFabric, estimateBlindTypes } from '../../utils/pricing';
import MotorOnlyItemsEditor from './MotorOnlyItemsEditor';

// ✅ NEW: Solar went from a plain yes/no to naming which panel/wire was
// used - blank means "no solar", same falsy-check semantics every existing
// consumer already relies on. Local to this file, not imported from
// measurementUtils.js's own copy - same deliberate Quote/Supplier
// Measurements isolation the rest of this screen's option lists follow.
const SOLAR_PANEL_OPTIONS = ['AOK', 'G3 - Regular wire', 'G3 - 1meter wire'];

// Extracted from QuoteDetailScreen.js (was ~1440 lines - this section alone
// was ~550 of them) as a close relocation, not a rewrite: same variable
// names, same structure, only the closed-over values are now explicit props
// instead of direct closure access - same approach as the original
// App.js -> QuoteDetailScreen split. The room-card list, per-window
// Qty/Size/Type/Solar/Price editing, and the Total/Motor/Solar/Subtotal/
// Tax/Grand Total summary rows all still work exactly as before; only the
// file they live in changed.
export default function CurrentPricingSection({
  activeEditText,
  activeEditTextMax,
  editingTableField,
  effectiveMotorCost,
  effectiveRooms,
  effectiveSolarCost,
  effectiveOtherExpenses,
  effectiveOtherExpensesLabel,
  optionTotals,
  optionGrand,
  onChooseBlindType,
  expandedQuoteTable,
  findMatchingSizePriceKeys,
  grandMax,
  grandMin,
  groupEdits,
  motorCount,
  motorGrandTotal,
  smallMotorCount,
  smallMotorGrandTotal,
  effectiveSmallMotorCost,
  onMakeChange,
  honeycombMotorCount,
  honeycombMotorGrandTotal,
  effectiveHoneycombMotorCost,
  hubTotal,
  effectiveHub,
  onHubChange,
  effectiveMotorOnlyItems,
  motorOnlyGrandTotal,
  onMotorOnlyChange,
  onStepMotor,
  priceEditMode,
  selectedQuote,
  setActiveEditText,
  setActiveEditTextMax,
  setEditingTableField,
  setExpandedQuoteTable,
  setPriceEditMode,
  setTableEditValues,
  solarCount,
  solarGrandTotal,
  storedPricing,
  subtotalMax,
  subtotalMin,
  tableEditValues,
  taxMax,
  taxMin,
  totalMax,
  totalMin
}) {
  return (
          <div style={{ borderRadius: '8px', marginBottom: '32px', background: '#2a2a2a', border: '1px solid #444' }}>
            <button onClick={() => setExpandedQuoteTable(!expandedQuoteTable)} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: '12px 16px', marginBottom: expandedQuoteTable ? '0' : '0' }}>
              <p style={{ fontSize: '13px', fontWeight: 'bold', color: '#d4af37', marginBottom: '0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>💰 CURRENT PRICING</span>
                <span style={{ color: '#888', fontSize: '14px' }}>{expandedQuoteTable ? '▼' : '▶'}</span>
              </p>
            </button>
            {expandedQuoteTable && (
            <div style={{ marginBottom: '12px' }}>
              {effectiveRooms.map((room, roomIdx) => {
                const fabricNumbers = room.fabricInput.split(',').map(f => f.trim()).filter(f => f);

                // Determine blind type from ACTUAL FABRICS entered
                let actualBlindType = (room.blindTypes || ['Roller'])[0];
                if (fabricNumbers.length > 0) {
                  for (const fabricNum of fabricNumbers) {
                    const detectedType = getBlindTypeFromFabric(fabricNum);
                    if (detectedType) {
                      actualBlindType = detectedType;
                      break;
                    }
                  }
                }

                return room.windowGroups.map((group, groupIdx) => {
                  const q = calculateGroupQuote(group, fabricNumbers, estimateBlindTypes(room, fabricNumbers, actualBlindType), room.windowGroups.filter(w => w.controlType === 'Motor').length, storedPricing);
                  const motorType = controlChoice(group);
                  const quantity = parseInt(group.quantity) || 1;
                  const perWindowMin = q.baseMinQuote / quantity;

                  // Composite key (room + window group) so multiple window groups
                  // in the same room don't collide with each other's edited price
                  // group._key = this group's stable price key (its position in the SAVED quote,
                  // or a generated key for a group split off by the Motor stepper); prices and
                  // pending edits are filed under it.
                  const priceKey = group._key || `${room.id}_${groupIdx}`;
                  const fieldKey = `perWindow-${priceKey}`;

                  const groupEditForRow = groupEdits[priceKey] || {};
                  const isQtyEdited = groupEditForRow.quantity !== undefined;
                  const isSizeEdited = groupEditForRow.width !== undefined || groupEditForRow.height !== undefined;
                  const isTypeEdited = groupEditForRow.controlType !== undefined || groupEditForRow.motorSize !== undefined || groupEditForRow.solar !== undefined;
                  const qtyFieldKey = `qty-${priceKey}`;
                  const sizeFieldKey = `size-${priceKey}`;
                  const typeFieldKey = `type-${priceKey}`;
                  const cassetteFieldKey = `cassette-${priceKey}`;
                  const isEditingCassette = editingTableField === cassetteFieldKey;
                  const isCassetteEdited = groupEditForRow.cassette !== undefined || groupEditForRow.cassetteCustomText !== undefined;
                  const isEditingQty = editingTableField === qtyFieldKey;
                  const isEditingSize = editingTableField === sizeFieldKey;
                  const isEditingType = editingTableField === typeFieldKey;

                  // A key just cleared via "Bulk Assign Fabric" (stale Min/Max
                  // estimate replaced by a newly-assigned exact fabric) no
                  // longer counts as a saved override - the room card shows
                  // the fresh calculated price immediately, before saving.
                  const savedPrice = (tableEditValues.clearedPriceKeys || new Set()).has(priceKey) ? undefined : selectedQuote.editedPrices?.perWindowPrices?.[priceKey];
                  const hasSavedPrice = typeof savedPrice === 'number' || isRangeOverride(savedPrice);
                  const basePrice = hasSavedPrice ? savedPrice : perWindowMin;

                  const pendingPrice = tableEditValues.perWindowPrices[priceKey];
                  const hasPendingPrice = typeof pendingPrice === 'number' || isRangeOverride(pendingPrice);
                  const effectivePrice = hasPendingPrice ? pendingPrice : basePrice;
                  const isEdited = hasPendingPrice || hasSavedPrice;
                  const isEditingThis = editingTableField === fieldKey;

                  return (
                    <div key={`${roomIdx}-${groupIdx}`} style={{ background: '#1f1f1f', border: '1px solid #444', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px', paddingBottom: '8px', borderBottom: '1px solid #333' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fff', fontWeight: 'bold', fontSize: '13px' }}>
                          {room.name}
                          <button
                            onClick={() => {
                              // Only THIS window group goes - not the whole room. A room's
                              // last remaining group is the one case that removes the room
                              // itself (a room with no windows has nothing to quote).
                              const isLastGroup = room.windowGroups.length <= 1;
                              const sizeLabel = `${group.quantity || 1} x ${group.width || '?'} x ${group.height || '?'}`;
                              const msg = isLastGroup
                                ? `Delete "${room.name || 'this room'}" from this quote?\n\nThis is its only window group (${sizeLabel}), so the whole room is removed when you save changes.`
                                : `Delete just this window group (${sizeLabel}) from "${room.name || 'this room'}"?\n\nThe room's other window groups stay. It's removed when you save changes.`;
                              if (!window.confirm(msg)) return;
                              if (isLastGroup) {
                                setTableEditValues({
                                  ...tableEditValues,
                                  deletedRoomIds: new Set([...(tableEditValues.deletedRoomIds || new Set()), room.id])
                                });
                              } else {
                                setTableEditValues({
                                  ...tableEditValues,
                                  deletedGroupKeys: new Set([...(tableEditValues.deletedGroupKeys || new Set()), priceKey])
                                });
                              }
                            }}
                            title={room.windowGroups.length <= 1 ? 'Delete this room' : 'Delete this window group'}
                            style={{ padding: '2px', background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </span>
                        <span style={{ textAlign: 'right', fontWeight: 'bold', fontSize: '13px', color: isEdited ? '#ffcc00' : '#fff' }}>
                          {isEdited
                            ? (isRangeOverride(effectivePrice) ? formatPrice(effectivePrice.min * quantity, effectivePrice.max * quantity) : `$${formatMoney(effectivePrice * quantity)}`)
                            : (q.isRange ? formatPrice(q.baseMinQuote, q.baseMaxQuote) : `$${formatMoney(effectivePrice * quantity)}`)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '12px', marginBottom: '10px' }}>
                        <div>
                          <div style={{ fontSize: '10px', color: '#888', marginBottom: '3px', fontWeight: 'bold' }}>QTY</div>
                          <div style={{ color: isQtyEdited ? '#ffcc00' : '#ccc' }}>
                          {isEditingQty ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={activeEditText}
                                onChange={(e) => setActiveEditText(e.target.value.replace(/[^0-9]/g, ''))}
                                style={{ width: '36px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white', textAlign: 'center' }}
                                autoFocus
                              />
                              <button
                                onClick={() => {
                                  const parsed = parseInt(activeEditText, 10);
                                  if (activeEditText !== '' && !isNaN(parsed) && parsed > 0) {
                                    setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, quantity: String(parsed) } } });
                                  }
                                  setEditingTableField(null);
                                  setActiveEditText('');
                                }}
                                style={{ padding: '2px 4px', borderRadius: '2px', background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' }}
                              >
                                ✓
                              </button>
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              {group.quantity}
                              {/* Older quotes could save qty 0, blank or negative (counted as 1 window). */}
                              {hasBadQty(group) && <span title="Quantity isn't a whole number of 1 or more - counted as 1. Tap the pencil to fix." style={{ color: '#f87171', fontWeight: 'bold' }}>⚠️ fix</span>}
                              <button
                                onClick={() => { setEditingTableField(qtyFieldKey); setActiveEditText(String(group.quantity || '')); }}
                                style={{ padding: '1px 3px', borderRadius: '2px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '9px' }}
                              >
                                ✏️
                              </button>
                            </span>
                          )}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '10px', color: '#888', marginBottom: '3px', fontWeight: 'bold' }}>SIZE</div>
                          <div style={{ color: isSizeEdited ? '#ffcc00' : '#ccc' }}>
                          {isEditingSize ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <input
                                type="text"
                                placeholder="W"
                                value={activeEditText}
                                onChange={(e) => setActiveEditText(e.target.value)}
                                style={{ width: '38px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white', textAlign: 'center' }}
                                autoFocus
                              />
                              <span style={{ color: '#888' }}>x</span>
                              <input
                                type="text"
                                placeholder="H"
                                value={activeEditTextMax}
                                onChange={(e) => setActiveEditTextMax(e.target.value)}
                                style={{ width: '38px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white', textAlign: 'center' }}
                              />
                              <button
                                onClick={() => {
                                  const w = normalizeSizeText(activeEditText);
                                  const h = normalizeSizeText(activeEditTextMax);
                                  // Same check as the quote form: both sizes readable, in inches.
                                  const wp = sizeTextProblem(w);
                                  const hp = sizeTextProblem(h);
                                  if ((w || h) && (wp || hp)) {
                                    alert(`Please check the size:\n\n${wp ? `• Width ${wp === 'missing' ? 'is missing' : `"${activeEditText}" ${wp}`}\n` : ''}${hp ? `• Height ${hp === 'missing' ? 'is missing' : `"${activeEditTextMax}" ${hp}`}\n` : ''}\nUse inches, e.g. 35, 35 1/2 or 35.5.`);
                                    return;
                                  }
                                  if (w && h) {
                                    setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, width: w, height: h } } });
                                  }
                                  setEditingTableField(null);
                                  setActiveEditText('');
                                  setActiveEditTextMax('');
                                }}
                                style={{ padding: '2px 4px', borderRadius: '2px', background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' }}
                              >
                                ✓
                              </button>
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              {group.width}x{group.height}
                              <button
                                onClick={() => { setEditingTableField(sizeFieldKey); setActiveEditText(group.width || ''); setActiveEditTextMax(group.height || ''); }}
                                style={{ padding: '1px 3px', borderRadius: '2px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '9px' }}
                              >
                                ✏️
                              </button>
                            </span>
                          )}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: '10px', color: '#888', marginBottom: '3px', fontWeight: 'bold' }}>TYPE</div>
                          <div style={{ color: isTypeEdited ? '#ffcc00' : '#ccc' }}>
                          {isEditingType ? (
                            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                              <select
                                value={controlChoice(group)}
                                onChange={(e) => {
                                  // Small motor = Motor + motorSize 'Small' (utils/smallMotor.js).
                                  const patch = controlPatch(e.target.value);
                                  setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, ...patch } } });
                                }}
                                style={{ padding: '2px 4px', borderRadius: '4px', fontSize: '11px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                              >
                                {CONTROL_CHOICES.map(c => <option key={c} value={c}>{c}</option>)}
                              </select>
                              {group.controlType === 'Motor' && (
                                <select
                                  value={group.solar || ''}
                                  onChange={(e) => {
                                    setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, solar: e.target.value } } });
                                  }}
                                  style={{ padding: '2px 4px', borderRadius: '4px', fontSize: '10px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                                >
                                  <option value="">No Solar</option>
                                  {SOLAR_PANEL_OPTIONS.map(opt => <option key={opt} value={opt}>Solar - {opt}</option>)}
                                </select>
                              )}
                              <button
                                onClick={() => setEditingTableField(null)}
                                style={{ padding: '2px 6px', borderRadius: '2px', background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' }}
                              >
                                Done
                              </button>
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              {/* group.solar used to be a plain `true`/`false` - an older
                                  saved quote can still have the bare `true`, so only show
                                  the "(type)" parenthetical when it's an actual panel name. */}
                              {motorType}{group.solar ? `+Solar${typeof group.solar === 'string' ? ` (${group.solar})` : ''}` : ''}
                              <button
                                onClick={() => setEditingTableField(typeFieldKey)}
                                style={{ padding: '1px 3px', borderRadius: '2px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '9px' }}
                              >
                                ✏️
                              </button>
                            </span>
                          )}
                          </div>
                        </div>
                        {/* Roller or Roman: the whole room, pending like every other edit. */}
                        {canBeRoman(room.fabricInput) && (
                          <RomanSelect
                            value={makeOfRoom(room)}
                            onChange={(value) => { setEditingTableField(null); onMakeChange(room, value); }}
                            style={{ flexBasis: '100%', marginBottom: 0 }}
                          />
                        )}
                        {canBeRoman(room.fabricInput) && room.windowGroups.length > 1 && (
                          <span style={{ flexBasis: '100%', fontSize: '10px', color: '#888' }}>Changes every window size in {room.name || 'this room'}.</span>
                        )}
                        {(tableEditValues.fabricEdits || {})[room.id] && canBeRoman(room.fabricInput) && (hasSavedPrice || hasPendingPrice) && (
                          <span style={{ flexBasis: '100%', fontSize: '10px', color: '#fbbf24' }}>
                            This window's price was set by hand, so it stays as it is. Change the price if a Roman should cost more.
                          </span>
                        )}
                        {/* Honeycomb type: pending like every other edit on this card. */}
                        {isHoneycombRoom(room) && (
                          <HoneycombTypeSelect
                            value={honeycombStyleOf(group)}
                            onChange={(value) => setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, honeycombStyle: value } } })}
                            style={{ flexBasis: '100%', marginBottom: 0 }}
                          />
                        )}
                        {isHoneycombRoom(room) && <FabricInfo fabricText={room.fabricInput} style={{ flexBasis: '100%', marginBottom: 0, boxSizing: 'border-box' }} />}
                        {isHoneycombRoom(room) && fabricNumbers.some(f => isStyleUnavailable(f, group)) && (
                          <span style={{ flexBasis: '100%', fontSize: '11px', color: '#f87171' }}>
                            ⚠️ This fabric is not made in {honeycombStyleLabel(group)}. Change the type or the fabric.
                          </span>
                        )}
                        {groupEditForRow.honeycombStyle !== undefined && (hasSavedPrice || hasPendingPrice) && (
                          <span style={{ flexBasis: '100%', fontSize: '10px', color: '#fbbf24' }}>
                            This window's price was set by hand, so it stays as it is. Change the price if this type should cost more or less.
                          </span>
                        )}
                        {/* Cassette - same choices as Supplier Measurements; carried
                            onto the supplier sheet. Every change writes straight to the
                            pending edits (no separate confirm), so Save never drops it.
                            A honeycomb has no cassette. */}
                        {!isOnlyHoneycombRoom(room) && (
                        <div style={{ flexBasis: '100%' }}>
                          <div style={{ fontSize: '10px', color: '#888', marginBottom: '3px', fontWeight: 'bold' }}>CASSETTE</div>
                          <div style={{ color: isCassetteEdited ? '#ffcc00' : (hasChosenCassette(group) ? '#5eead4' : '#ccc') }}>
                          {isEditingCassette ? (
                            <span style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <select
                                value={hasChosenCassette(group) || group.cassette === 'Custom' ? group.cassette : ''}
                                onChange={(e) => {
                                  const value = e.target.value;
                                  setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, cassette: value, cassetteCustomText: value === 'Custom' ? (group.cassetteCustomText || '') : '' } } });
                                }}
                                style={{ width: '100%', padding: '4px', borderRadius: '4px', fontSize: '11px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                              >
                                <option value="">{isRomanRoom(room) ? 'Standard' : 'Standard (S1, or S3 PLUS over 90in)'}</option>
                                {/* An older quote can hold a cassette from the other list: keep showing it. */}
                                {hasChosenCassette(group) && !(isRomanRoom(room) ? ROMAN_CASSETTE_OPTIONS : CASSETTE_OPTIONS).includes(group.cassette) && <option value={group.cassette}>{group.cassette}</option>}
                                {(isRomanRoom(room) ? ROMAN_CASSETTE_OPTIONS : CASSETTE_OPTIONS).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                              {group.cassette === 'Custom' && (
                                <input
                                  type="text"
                                  placeholder="Describe cassette"
                                  value={group.cassetteCustomText || ''}
                                  onChange={(e) => {
                                    setTableEditValues({ ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [priceKey]: { ...groupEditForRow, cassette: 'Custom', cassetteCustomText: e.target.value } } });
                                  }}
                                  style={{ width: '100%', padding: '4px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white', boxSizing: 'border-box' }}
                                />
                              )}
                              <span style={{ fontSize: '10px', color: '#888' }}>
                                V3 and {isRomanRoom(room) ? 'S3' : 'S3 PLUS'} add ${typeof storedPricing?.CASSETTE_UPGRADE_PER_SQM === 'number' ? storedPricing.CASSETTE_UPGRADE_PER_SQM : CASSETTE_UPGRADE_PER_SQM} per sq m to this window's price. {isRomanRoom(room) ? 'Standard adds' : 'S1 and Custom add'} nothing.
                              </span>
                              {(hasSavedPrice || hasPendingPrice) && (
                                <span style={{ fontSize: '10px', color: '#fbbf24' }}>
                                  This window's price was set by hand, so it stays as it is. Change the price if the cassette should cost more.
                                </span>
                              )}
                              <button
                                onClick={() => setEditingTableField(null)}
                                style={{ alignSelf: 'flex-start', padding: '2px 6px', borderRadius: '2px', background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' }}
                              >
                                Done
                              </button>
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              {quoteCassetteLabel(group, isRomanRoom(room))}
                              <button
                                onClick={() => setEditingTableField(cassetteFieldKey)}
                                style={{ padding: '1px 3px', borderRadius: '2px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '9px' }}
                              >
                                ✏️
                              </button>
                            </span>
                          )}
                          </div>
                        </div>
                        )}
                      </div>
                      {onStepMotor && (() => {
                        const info = motorStepperInfo(room, group);
                        const btn = (disabled) => ({ width: '32px', height: '28px', borderRadius: '6px', border: 'none', background: disabled ? '#333' : '#d4af37', color: disabled ? '#666' : '#000', fontWeight: 'bold', fontSize: '16px', cursor: disabled ? 'default' : 'pointer' });
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px', padding: '6px 8px', background: '#2a2a2a', borderRadius: '6px' }}>
                            <span style={{ fontSize: '11px', color: '#aaa' }}>Motorized windows ({group.width || '?'}x{group.height || '?'})</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                              <button type="button" aria-label="One fewer motorized window" disabled={info.motor === 0} onClick={() => onStepMotor(room, group, 'remove')} style={btn(info.motor === 0)}>−</button>
                              <span style={{ color: '#ffaa00', fontWeight: 'bold', fontSize: '13px', minWidth: '52px', textAlign: 'center' }}>{info.motor} of {info.total}</span>
                              <button type="button" aria-label="One more motorized window" disabled={info.motor >= info.total} onClick={() => onStepMotor(room, group, 'add')} style={btn(info.motor >= info.total)}>+</button>
                            </span>
                          </div>
                        );
                      })()}
                      <div>
                        <div style={{ fontSize: '10px', color: '#888', marginBottom: '3px', fontWeight: 'bold' }}>PER WINDOW PRICE</div>
                        <div style={{ color: isEdited ? '#ffcc00' : '#d4af37', fontWeight: '600', fontSize: '12px' }}>
                          {isEditingThis ? (
                            <>
                              {/* ✅ Range-priced windows get a Fixed/Range toggle. Range mode
                                  shows two separate Min/Max boxes instead of one field with a
                                  typed hyphen - the mobile numeric keypad has no hyphen key at
                                  all, so a single combined field had no reliable way to enter one. */}
                              {q.isRange && (
                                <div style={{ display: 'flex', gap: '4px', marginBottom: '4px' }}>
                                  <button
                                    onClick={() => setPriceEditMode('fixed')}
                                    style={{ flex: 1, padding: '3px 6px', borderRadius: '3px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', background: priceEditMode === 'fixed' ? '#0e7490' : '#333', color: priceEditMode === 'fixed' ? '#fff' : '#999', border: 'none' }}
                                  >
                                    Fixed
                                  </button>
                                  <button
                                    onClick={() => setPriceEditMode('range')}
                                    style={{ flex: 1, padding: '3px 6px', borderRadius: '3px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', background: priceEditMode === 'range' ? '#0e7490' : '#333', color: priceEditMode === 'range' ? '#fff' : '#999', border: 'none' }}
                                  >
                                    Range
                                  </button>
                                </div>
                              )}
                              {q.isRange && priceEditMode === 'range' ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="Min"
                                    value={activeEditText}
                                    onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                                    style={{ width: '48px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                                    autoFocus
                                  />
                                  <span style={{ color: '#888' }}>–</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="Max"
                                    value={activeEditTextMax}
                                    onChange={(e) => setActiveEditTextMax(filterNumericText(e.target.value))}
                                    style={{ width: '48px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                                  />
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={activeEditText}
                                  onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                                  style={{ width: '55px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                                  autoFocus={!q.isRange}
                                />
                              )}
                              {q.isRange && (
                                <p style={{ fontSize: '10px', color: '#888', marginTop: '2px' }}>
                                  Estimated range: {formatPrice(q.baseMinQuote / quantity, q.baseMaxQuote / quantity)}
                                </p>
                              )}
                            </>
                          ) : (
                            <span>
                              {/* A genuine, not-yet-priced range shows as a range (e.g.
                                  "$100-$150"); once you set either a fixed price or your
                                  own custom range, it shows exactly what you set. */}
                              {isEdited ? formatPriceOverride(effectivePrice) : (
                                q.isRange
                                  ? formatPrice(q.baseMinQuote / quantity, q.baseMaxQuote / quantity)
                                  : `$${formatMoney(effectivePrice)}`
                              )}
                            </span>
                          )}
                          <button
                            onClick={() => {
                              if (isEditingThis) {
                                // ✅ Commit whatever was entered - Range mode reads BOTH boxes
                                // (each a plain, always-valid number - no parsing ambiguity),
                                // Fixed mode reads the one box as before.
                                let committedValue = null;
                                if (q.isRange && priceEditMode === 'range') {
                                  const min = parseFloat(activeEditText);
                                  const max = parseFloat(activeEditTextMax);
                                  if (!isNaN(min) && !isNaN(max) && min >= 0 && max >= 0) {
                                    committedValue = { min: Math.min(min, max), max: Math.max(min, max) };
                                  }
                                  // If either box is empty/invalid, leave unchanged - same as
                                  // the existing "invalid input, don't commit" pattern.
                                } else {
                                  const parsed = parseFloat(activeEditText);
                                  if (activeEditText !== '' && !isNaN(parsed) && parsed >= 0) {
                                    committedValue = parsed;
                                  }
                                }

                                if (committedValue !== null) {
                                  const updates = { [priceKey]: committedValue };
                                  // ✅ NEW: offer (never automatic) to apply the same price to
                                  // every other same-size window group in this quote, any
                                  // room. Opt-in via a confirm - a silent price change here is
                                  // exactly the kind of bug this app has been burned by before,
                                  // so nothing propagates without you seeing it happen.
                                  const matchingKeys = findMatchingSizePriceKeys(priceKey, group.width, group.height);
                                  if (matchingKeys.length > 0) {
                                    const priceLabel = isRangeOverride(committedValue) ? formatPriceOverride(committedValue) : `$${formatMoney(committedValue)}`;
                                    const proceed = window.confirm(`${matchingKeys.length} other ${group.width}x${group.height} window${matchingKeys.length > 1 ? 's' : ''} in this quote.\n\nApply ${priceLabel} to ${matchingKeys.length > 1 ? 'them' : 'it'} too?`);
                                    if (proceed) {
                                      matchingKeys.forEach(k => { updates[k] = committedValue; });
                                    }
                                  }
                                  setTableEditValues({...tableEditValues, perWindowPrices: {...tableEditValues.perWindowPrices, ...updates}});
                                }
                                setEditingTableField(null);
                                setActiveEditText('');
                                setActiveEditTextMax('');
                              } else {
                                // Start editing - seed the box(es) with current effective value.
                                // Already a custom range -> range mode, seeded with its min/max.
                                // A genuine unpriced range -> range mode, seeded with the estimate.
                                // A plain fixed price (or single-fabric window) -> fixed mode.
                                setEditingTableField(fieldKey);
                                if (isRangeOverride(effectivePrice)) {
                                  setPriceEditMode('range');
                                  setActiveEditText(formatMoney(effectivePrice.min));
                                  setActiveEditTextMax(formatMoney(effectivePrice.max));
                                } else if (q.isRange && !isEdited) {
                                  setPriceEditMode('range');
                                  setActiveEditText(formatMoney(q.baseMinQuote / quantity));
                                  setActiveEditTextMax(formatMoney(q.baseMaxQuote / quantity));
                                } else {
                                  setPriceEditMode('fixed');
                                  setActiveEditText(formatMoney(effectivePrice));
                                  setActiveEditTextMax('');
                                }
                              }
                            }}
                            style={{ marginLeft: '6px', padding: '2px 6px', borderRadius: '2px', background: isEditingThis ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                          >
                            {isEditingThis ? 'Done' : '✏️'}
                          </button>
                        </div>
                      </div>
                      {/* Undecided blind types: this window priced once per option
                          (only when it has no manual price - a manual price is the
                          same for every option, so there is nothing to compare). */}
                      {optionTotals?.perGroup?.[priceKey] && (
                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #444', display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: '12px' }}>
                          {optionTotals.perGroup[priceKey].map(o => (
                            <span key={o.type} style={{ color: '#9ca3af' }}>
                              {o.type} <span style={{ color: '#d4af37', fontWeight: 'bold' }}>{formatPrice(o.perMin, o.perMax)}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                });
              })}

              {/* A motors-only quote has no windows: skip the window total/count. */}
              {effectiveRooms.length > 0 && (<>
              <div style={{ background: '#1a3a3a', border: '1px solid #d4af37', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                <span style={{ color: '#fff' }}>TOTAL:</span>
                <span style={{ color: '#fff' }}>{formatPrice(totalMin, totalMax)}</span>
              </div>

              <div style={{ background: '#2a3a2a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#aaa' }}>TOTAL WINDOWS:</span>
                <span style={{ color: '#fff', fontWeight: 'bold' }}>{(() => {
                  let totalWins = 0;
                  effectiveRooms.forEach(room => {
                    room.windowGroups.forEach(group => {
                      totalWins += savedGroupQty(group); // same count the price uses
                    });
                  });
                  return totalWins;
                })()}</span>
              </div>
              </>)}

              {motorCount > 0 && (() => {
                const isEditingMotor = editingTableField === 'motorCost';
                const isMotorEdited = typeof tableEditValues.motorCost === 'number' || typeof selectedQuote.editedPrices?.motorCost === 'number';
                return (
                  <div style={{ background: '#3a2a2a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ color: '#aaa' }}>
                        Motor <span style={{ color: '#ffaa00', fontWeight: 'bold' }}>{motorCount}</span> cost total:
                        <span style={{ display: 'block', fontSize: '10px', color: '#777' }}>Change how many are motorized with the +/− on each window above.</span>
                    </span>
                        <button
                          onClick={() => {
                            if (isEditingMotor) {
                              const parsed = parseFloat(activeEditText);
                              if (activeEditText !== '' && !isNaN(parsed)) {
                                setTableEditValues({...tableEditValues, motorCost: parsed});
                              }
                              setEditingTableField(null);
                              setActiveEditText('');
                              setActiveEditTextMax('');
                              setPriceEditMode('fixed');
                            } else {
                              setEditingTableField('motorCost');
                              setActiveEditText(formatMoney(effectiveMotorCost));
                            }
                          }}
                          style={{ padding: '2px 6px', borderRadius: '3px', background: isEditingMotor ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                        >
                          {isEditingMotor ? 'Done' : '✏️'}
                        </button>
                    {isEditingMotor ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={activeEditText}
                        onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                        style={{ width: '55px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                        autoFocus
                      />
                    ) : (
                      <span style={{ color: isMotorEdited ? '#ffcc00' : '#fff', fontWeight: 'bold' }}>${formatMoney(motorGrandTotal)}</span>
                    )}
                  </div>
                );
              })()}

              {/* Motors with their own price: one line each, same editor. */}
              {[
                { field: 'smallMotorCost', name: 'Small motor', count: smallMotorCount, total: smallMotorGrandTotal, each: effectiveSmallMotorCost, hint: 'Set a window to Small motor with its TYPE ✏️.' },
                { field: 'honeycombMotorCost', name: HONEYCOMB_MOTOR_LABEL, count: honeycombMotorCount, total: honeycombMotorGrandTotal, each: effectiveHoneycombMotorCost, hint: 'Honeycomb windows, whichever motor is picked.' }
              ].filter(line => line.count > 0).map(({ field, name, count, total, each, hint }) => {
                const isEditingLine = editingTableField === field;
                const isLineEdited = typeof tableEditValues[field] === 'number' || typeof selectedQuote.editedPrices?.[field] === 'number';
                return (
                  <div key={field} style={{ background: '#3a2a2a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ color: '#aaa' }}>
                        {name} <span style={{ color: '#ffaa00', fontWeight: 'bold' }}>{count}</span> cost total:
                        <span style={{ display: 'block', fontSize: '10px', color: '#777' }}>${formatMoney(each)} each. {hint}</span>
                    </span>
                        <button
                          onClick={() => {
                            if (isEditingLine) {
                              const parsed = parseFloat(activeEditText);
                              if (activeEditText !== '' && !isNaN(parsed)) {
                                setTableEditValues({...tableEditValues, [field]: parsed});
                              }
                              setEditingTableField(null);
                              setActiveEditText('');
                              setActiveEditTextMax('');
                              setPriceEditMode('fixed');
                            } else {
                              setEditingTableField(field);
                              setActiveEditText(formatMoney(each));
                            }
                          }}
                          style={{ padding: '2px 6px', borderRadius: '3px', background: isEditingLine ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                        >
                          {isEditingLine ? 'Done' : '✏️'}
                        </button>
                    {isEditingLine ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${name} price each`}
                        value={activeEditText}
                        onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                        style={{ width: '55px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                        autoFocus
                      />
                    ) : (
                      <span style={{ color: isLineEdited ? '#ffcc00' : '#fff', fontWeight: 'bold' }}>${formatMoney(total)}</span>
                    )}
                  </div>
                );
              })}

              {solarCount > 0 && (() => {
                const isEditingSolar = editingTableField === 'solarCost';
                const isSolarEdited = typeof tableEditValues.solarCost === 'number' || typeof selectedQuote.editedPrices?.solarCost === 'number';
                return (
                  <div style={{ background: '#2a3a2a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ color: '#aaa' }}>
                        Solar <span style={{ color: '#ffaa00', fontWeight: 'bold' }}>{solarCount}</span> cost total:
                    </span>
                        <button
                          onClick={() => {
                            if (isEditingSolar) {
                              const parsed = parseFloat(activeEditText);
                              if (activeEditText !== '' && !isNaN(parsed)) {
                                setTableEditValues({...tableEditValues, solarCost: parsed});
                              }
                              setEditingTableField(null);
                              setActiveEditText('');
                              setActiveEditTextMax('');
                              setPriceEditMode('fixed');
                            } else {
                              setEditingTableField('solarCost');
                              setActiveEditText(formatMoney(effectiveSolarCost));
                            }
                          }}
                          style={{ padding: '2px 6px', borderRadius: '3px', background: isEditingSolar ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                        >
                          {isEditingSolar ? 'Done' : '✏️'}
                        </button>
                    {isEditingSolar ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={activeEditText}
                        onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                        style={{ width: '55px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                        autoFocus
                      />
                    ) : (
                      <span style={{ color: isSolarEdited ? '#ffcc00' : '#fff', fontWeight: 'bold' }}>${formatMoney(solarGrandTotal)}</span>
                    )}
                  </div>
                );
              })()}

              {/* Motors sold with no blind - pending until "Save All Changes". */}
              <MotorOnlyItemsEditor
                items={effectiveMotorOnlyItems}
                onChange={onMotorOnlyChange}
                pricing={storedPricing}
                edited={Array.isArray(tableEditValues.motorOnlyEdits)}
              />

              {/* Hub - a quote-level charge (not per-window). Editable here: quantity +/-,
                  price, remove, or add one - pending until "Save All Changes". */}
              {effectiveHub && effectiveHub.included && (
                <div style={{ background: '#3a2a3a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                    <span style={{ color: '#aaa' }}>Hub{(parseInt(effectiveHub.quantity) || 1) > 1 ? ` (${parseInt(effectiveHub.quantity) || 1})` : ''}:</span>
                    <span style={{ color: hubTotal === 0 ? '#4ade80' : (tableEditValues.hubEdits ? '#ffcc00' : '#fff'), fontWeight: 'bold' }}>
                      {hubTotal === 0 ? 'Complimentary' : `$${formatMoney(hubTotal)}`}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <button type="button" aria-label="One fewer hub" disabled={(parseInt(effectiveHub.quantity) || 1) <= 1} onClick={() => onHubChange({ quantity: Math.max(1, (parseInt(effectiveHub.quantity) || 1) - 1) })} style={{ width: '32px', height: '28px', borderRadius: '6px', border: 'none', background: (parseInt(effectiveHub.quantity) || 1) <= 1 ? '#333' : '#d4af37', color: (parseInt(effectiveHub.quantity) || 1) <= 1 ? '#666' : '#000', fontWeight: 'bold', fontSize: '16px' }}>−</button>
                      <span style={{ color: '#fff', fontWeight: 'bold', minWidth: '24px', textAlign: 'center' }}>{parseInt(effectiveHub.quantity) || 1}</span>
                      <button type="button" aria-label="One more hub" disabled={(parseInt(effectiveHub.quantity) || 1) >= 20} onClick={() => onHubChange({ quantity: Math.min(20, (parseInt(effectiveHub.quantity) || 1) + 1) })} style={{ width: '32px', height: '28px', borderRadius: '6px', border: 'none', background: '#d4af37', color: '#000', fontWeight: 'bold', fontSize: '16px' }}>+</button>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#aaa', fontSize: '12px' }}>
                      x $
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Hub price each"
                        value={effectiveHub.priceText !== undefined ? effectiveHub.priceText : formatMoney(typeof effectiveHub.price === 'number' ? effectiveHub.price : 0)}
                        onChange={(e) => {
                          const text = filterNumericText(e.target.value);
                          const parsed = parseFloat(text);
                          onHubChange({ priceText: text, price: (text !== '' && !isNaN(parsed) && parsed >= 0) ? parsed : 0 });
                        }}
                        style={{ width: '60px', padding: '3px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                      />
                      each
                    </span>
                    <button
                      type="button"
                      onClick={() => { if (window.confirm('Remove the hub from this quote?\n\nIt is removed when you save changes.')) onHubChange({ included: false }); }}
                      style={{ padding: '4px 8px', borderRadius: '6px', border: 'none', background: '#444', color: '#f87171', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      Remove hub
                    </button>
                  </div>
                </div>
              )}
              {effectiveHub && !effectiveHub.included && (
                <button
                  type="button"
                  onClick={() => onHubChange({ included: true, quantity: parseInt(effectiveHub.quantity) || 1, price: typeof effectiveHub.price === 'number' ? effectiveHub.price : 65, priceText: undefined })}
                  style={{ width: '100%', padding: '10px', marginBottom: '8px', borderRadius: '8px', border: '1px dashed #888', background: 'none', color: '#aaa', cursor: 'pointer', fontSize: '13px' }}
                >
                  + Add a hub to this quote
                </button>
              )}

              {(motorCount > 0 || smallMotorCount > 0 || honeycombMotorCount > 0 || solarCount > 0 || effectiveHub?.included || motorOnlyGrandTotal > 0) && (
                <div style={{ background: '#2a2a3a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                  <span style={{ color: '#ccc' }}>Subtotal (before tax):</span>
                  <span style={{ color: '#ccc' }}>{formatPrice(subtotalMin, subtotalMax)}</span>
                </div>
              )}

              <div style={{ background: '#1a3a3a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ color: '#aaa' }}>
                    Tax (
                    {editingTableField === 'tax' ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={activeEditText}
                        onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                        style={{ width: '45px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                        autoFocus
                      />
                    ) : (
                      <span>{(() => {
                        // Show effective tax rate (pending edit > saved edit > default), as a percentage
                        const pending = tableEditValues.taxRate;
                        const effective = typeof pending === 'number' ? pending
                          : (typeof selectedQuote.editedPrices?.taxRate === 'number' ? selectedQuote.editedPrices.taxRate : (storedPricing?.SALES_TAX_RATE || SALES_TAX_RATE));
                        return formatMoney(effective * 100);
                      })()}</span>
                    )}
                    %):
                </span>
                    <button
                      onClick={() => {
                        if (editingTableField === 'tax') {
                          // ✅ FIX #3: Commit whatever percentage was typed NOW
                          const parsed = parseFloat(activeEditText);
                          if (activeEditText !== '' && !isNaN(parsed)) {
                            const taxProblem = taxPercentProblem(parsed);
                            if (taxProblem) { alert(taxProblem); return; }
                            setTableEditValues({...tableEditValues, taxRate: parsed / 100});
                          }
                          setEditingTableField(null);
                          setActiveEditText('');
                          setActiveEditTextMax('');
                          setPriceEditMode('fixed');
                        } else {
                          // Start editing - seed text box with the CURRENT effective percentage
                          const pending = tableEditValues.taxRate;
                          const currentEffective = typeof pending === 'number' ? pending
                            : (typeof selectedQuote.editedPrices?.taxRate === 'number' ? selectedQuote.editedPrices.taxRate : (storedPricing?.SALES_TAX_RATE || SALES_TAX_RATE));
                          setEditingTableField('tax');
                          setActiveEditText(formatMoney(currentEffective * 100));
                        }
                      }}
                      style={{ marginLeft: '8px', padding: '2px 6px', borderRadius: '3px', background: editingTableField === 'tax' ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                    >
                      {editingTableField === 'tax' ? 'Done' : '✏️'}
                    </button>
                <span style={{ color: '#aaa' }}>{formatPrice(taxMin, taxMax)}</span>
              </div>

              {/* ✅ NEW: Other Expenses - a flat, untaxed, quote-level charge
                  (old blind removal, misc fees, etc). Defaults to $0/"Other
                  Expenses" and is always shown (not gated behind a count like
                  Motor/Solar) since it applies to any quote, not just
                  motorized/solar ones. Added to Grand Total AFTER tax - see
                  grandMin/grandMax in QuoteDetailScreen.js. */}
              {(() => {
                const isEditingOther = editingTableField === 'otherExpenses';
                const isOtherEdited = typeof tableEditValues.otherExpenses === 'number' || typeof selectedQuote.editedPrices?.otherExpenses?.amount === 'number';
                return (
                  <div style={{ background: '#3a3a2a', borderRadius: '8px', padding: '10px 12px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    {isEditingOther ? (
                      <input
                        type="text"
                        placeholder="Label (e.g. Old blind removal)"
                        value={activeEditTextMax}
                        onChange={(e) => setActiveEditTextMax(e.target.value)}
                        style={{ width: '160px', padding: '2px 4px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                      />
                    ) : (
                      <span style={{ color: '#aaa' }}>{effectiveOtherExpensesLabel}:</span>
                    )}
                    <button
                      onClick={() => {
                        if (isEditingOther) {
                          const parsed = parseFloat(activeEditText);
                          const updates = {};
                          if (activeEditText !== '' && !isNaN(parsed) && parsed >= 0) updates.otherExpenses = parsed;
                          if (activeEditTextMax.trim()) updates.otherExpensesLabel = activeEditTextMax.trim();
                          setTableEditValues({ ...tableEditValues, ...updates });
                          setEditingTableField(null);
                          setActiveEditText('');
                          setActiveEditTextMax('');
                        } else {
                          setEditingTableField('otherExpenses');
                          setActiveEditText(formatMoney(effectiveOtherExpenses));
                          setActiveEditTextMax(effectiveOtherExpensesLabel === 'Other Expenses' ? '' : effectiveOtherExpensesLabel);
                        }
                      }}
                      style={{ padding: '2px 6px', borderRadius: '3px', background: isEditingOther ? '#10b981' : '#666', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                    >
                      {isEditingOther ? 'Done' : '✏️'}
                    </button>
                    {isEditingOther ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={activeEditText}
                        onChange={(e) => setActiveEditText(filterNumericText(e.target.value))}
                        style={{ width: '55px', padding: '2px', borderRadius: '4px', fontSize: '12px', background: '#1a1a1a', border: '1px solid #d4af37', color: 'white' }}
                        autoFocus
                      />
                    ) : (
                      <span style={{ color: isOtherEdited ? '#ffcc00' : '#fff', fontWeight: 'bold' }}>${formatMoney(effectiveOtherExpenses)}</span>
                    )}
                  </div>
                );
              })()}

              <div style={{ background: '#2a5a2a', borderRadius: '8px', padding: '10px 12px', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#fff' }}>GRAND TOTAL:</span>
                <span style={{ color: '#fff' }}>{formatPrice(grandMin, grandMax)}</span>
              </div>

              {/* Undecided blind types: what the whole quote comes to if the client
                  picks each one (Grand Total above is the span of all options). */}
              {optionTotals && optionGrand && (
                <div style={{ marginTop: '12px', background: '#1f2a3a', border: '1px solid #4a6a8a', borderRadius: '8px', padding: '12px' }}>
                  <p style={{ color: '#7dd3fc', fontWeight: 'bold', fontSize: '13px', marginBottom: '4px' }}>Compare blind types</p>
                  <p style={{ color: '#9ca3af', fontSize: '11px', marginBottom: '10px' }}>Grand Total if the client picks:</p>
                  {optionTotals.types.map(t => (
                    <div key={t} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid #33445a' }}>
                      <span style={{ color: '#fff', fontSize: '14px' }}>
                        All <strong>{t}</strong> <span style={{ color: '#d4af37', fontWeight: 'bold', marginLeft: '6px' }}>{formatPrice(optionGrand[t].grandMin, optionGrand[t].grandMax)}</span>
                      </span>
                      <button
                        onClick={() => onChooseBlindType(t)}
                        style={{ padding: '8px 12px', borderRadius: '6px', background: '#0e7490', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '12px', cursor: 'pointer' }}
                      >
                        Client chose {t}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}
          </div>
  );
}
