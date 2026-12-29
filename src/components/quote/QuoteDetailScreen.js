import React, { useState } from 'react';
import { PRICING_DATA } from '../../data/pricingData';
import { BUSINESS_NAME, SALES_TAX_RATE, DEFAULT_HUB, getPricingSnapshot } from '../../utils/constants';
import { formatMoney, formatPrice, isRangeOverride, parseUnits, normalizeSizeText, sizeTextProblem, sizeForDisplay, taxPercentProblem } from '../../utils/formatters';
import { quoteNameForVersion } from '../../utils/quoteName';
import { hasChosenCassette, quoteCassetteLabel, cassetteUpgradePerSqm } from '../../utils/cassette';
import { HONEYCOMB, hasHoneycombFabric, honeycombRoomProblems, isHoneycombRoom, isOnlyHoneycombRoom, honeycombStyleLabel } from '../../utils/honeycomb';
import HoneycombTypeSelect, { KEEP_STYLE } from '../HoneycombTypeSelect';
import FabricInfo from '../FabricInfo';
import RomanSelect from '../RomanSelect';
import { canBeRoman, fabricRoomPatch, isRomanFabricRoom, isRomanRoom, makeOfRoom, ROMAN_CHOICE_NEEDED } from '../../utils/roman';
import { fabricLines, honeycombConfirmMessage } from '../../utils/fabricInfo';
import { isFabricValid, calculateGroupQuote, estimateBlindTypes, estimateOptionTotals, optionGrandTotals, isOptionRoom, computeQuoteFinancials, getBlindTypeFromFabric, autoDetectBlindTypes, getHubTotal, motorizedWindowsInRoom, findDiscontinuedFabrics, findClosestFabricMatch } from '../../utils/pricing';
import { controlChoice, smallMotorClientCost } from '../../utils/smallMotor';
import { motorKind, motorSupplierCost, honeycombMotorClientCost, HONEYCOMB_MOTOR_LABEL } from '../../utils/honeycombMotor';
import { sanitizeMotorOnlyItems, motorOnlyTotal, motorOnlyLabel, motorOnlySupplierTotal } from '../../utils/motorOnly';
import { pruneRooms, remapPriceKeys, buildEffectiveRooms, stepMotor } from '../../utils/quoteGroups';
import { nextVersionInLineage } from '../../utils/quoteLineage';
import { hasPendingTableEdits, UNSAVED_LEAVE_MESSAGE } from '../../utils/pendingEdits';
import CurrentPricingSection from './CurrentPricingSection';
import PricingDetailsSection from './PricingDetailsSection';
import QuoteActionButtons from './QuoteActionButtons';
import SheetCompareCard from './SheetCompareCard';
import { hasSheetCompare } from '../../utils/sheetCompare';

const BLIND_TYPES = ['Roller', 'Zebra', 'Roman', 'Bamboo (Roller)', 'Bamboo (Roman)', HONEYCOMB];

// Parses a version string safely - handles corrupted/missing versions.
// Module-level (not defined inside the Save handler) so the render-time
// "a newer version exists elsewhere" banner below can use the exact same
// logic as the Save-time conflict guard, instead of two copies drifting.
const parseVersion = (version) => {
  if (typeof version === 'string') {
    const num = parseInt(version.replace(/[^0-9]/g, ''));
    return isNaN(num) ? 1 : num;
  }
  return parseInt(version) || 1;
};

// Same checkbox-list pattern as BulkQuoteFormScreen.js's RowChecklist -
// duplicated locally (not imported) so this quote-view tool stays isolated
// from the Bulk Quote Create screen, same isolation reasoning as Bulk
// Measurements vs. Supplier Measurements elsewhere in this app.
function FabricRoomChecklist({ items, selectedIds, toggleInSet, setSelectedIds }) {
  if (items.length === 0) {
    return <p style={{ color: '#888', fontSize: '12px' }}>No rooms on this quote.</p>;
  }
  return (
    <>
      <div style={{ display: 'flex', gap: '16px', marginBottom: '8px' }}>
        <button onClick={() => setSelectedIds(new Set(items.map(i => i.key)))} style={{ fontSize: '12px', color: '#7dd3fc', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Select All</button>
        <button onClick={() => setSelectedIds(new Set())} style={{ fontSize: '12px', color: '#888', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Clear</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto', marginBottom: '10px', border: '1px solid #333', borderRadius: '6px', padding: '6px' }}>
        {items.map(item => {
          const checked = selectedIds.has(item.key);
          return (
            <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px', borderRadius: '4px', background: checked ? 'rgba(255,255,255,0.08)' : 'transparent', cursor: 'pointer' }}>
              <input type="checkbox" checked={checked} onChange={() => toggleInSet(item.key, selectedIds, setSelectedIds)} style={{ width: '16px', height: '16px', cursor: 'pointer', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', color: checked ? '#7dd3fc' : '#ccc' }}>
                {item.room.name || `Room ${item.idx + 1}`}
                <span style={{ color: '#666' }}>{item.room.fabricInput.trim() ? ` — ${canBeRoman(item.room.fabricInput) ? `${item.room.fabricInput}: ${makeOfRoom(item.room)}` : fabricLines(item.room.fabricInput).join('; ')}` : ` — ${(item.room.blindTypes || ['Roller']).join(', ')} (no fabric set)`}</span>
              </span>
            </label>
          );
        })}
      </div>
    </>
  );
}

// Quote Detail / Pricing Table - relocated from App.js's renderQuoteDetail
// with no logic changes. This is the highest-risk extraction in the split
// (pricing math, per-window/motor/solar/tax editing, copy text, pricing
// comparison), so it's a close relocation rather than a rewrite: same
// variable names, same structure, only the closed-over values are now
// explicit props instead of direct closure access.
export default function QuoteDetailScreen({
  activeEditText,
  activeEditTextMax,
  copiedId,
  editingTableField,
  expandedPricingComparison,
  expandedPricingDetails,
  expandedQuoteTable,
  archiveQuoteLineage,
  duplicateQuote,
  loadQuoteForEdit,
  pendingSyncQuoteIds,
  priceEditMode,
  quotes,
  safeDeleteQuotes,
  selectedQuote,
  setActiveEditText,
  setActiveEditTextMax,
  setCopiedId,
  setEditingTableField,
  setExpandedPricingComparison,
  setExpandedPricingDetails,
  setExpandedQuoteTable,
  setPriceEditMode,
  setSelectedQuote,
  setTableEditValues,
  syncFailureMessage,
  tableEditValues,
  uid,
  updateQuotes
}) {
  // ✅ NEW: local UI-only state for the Bulk Assign Fabric tool below -
  // same pattern as BulkQuoteFormScreen.js's own bulk tools, kept local
  // since it never needs to persist between renders or travel to App.js.
  const [showFabricTool, setShowFabricTool] = useState(false);
  const [fabricSelectedRoomIds, setFabricSelectedRoomIds] = useState(new Set());
  const [bulkFabricInput, setBulkFabricInput] = useState('');
  const [bulkFabricMode, setBulkFabricMode] = useState('fabric');
  const [bulkFabricBlindTypes, setBulkFabricBlindTypes] = useState([]);
  // Roller or Roman, for the fabrics that can be made as both ('' = not chosen yet).
  const [bulkMake, setBulkMake] = useState('');
  // Honeycomb type applied together with a honeycomb fabric / blind type.
  const [bulkHoneycombStyle, setBulkHoneycombStyle] = useState(KEEP_STYLE);
  const bulkIsHoneycomb = bulkFabricMode === 'fabric' ? hasHoneycombFabric(bulkFabricInput) : bulkFabricBlindTypes.includes(HONEYCOMB);
  // ✅ FIX: same class of bug as App.js's generateQuote() - "Save All
  // Changes & Create New Version" had no guard against repeated clicks
  // during a slow save, which could create multiple duplicate versions from
  // one intended save (the same real incident that produced 22 duplicate
  // quote versions elsewhere). Blocks re-entry and shows "Saving..." so a
  // click is acknowledged immediately regardless of network speed.
  const [isSavingVersion, setIsSavingVersion] = useState(false);

  if (!selectedQuote) return null;

  try {
    const rooms = selectedQuote.rooms;
    const storedPricing = selectedQuote.pricing || null; // Use stored pricing or null (fallback to defaults)

    // ✅ NEW: "a newer version exists elsewhere" - computed at render time
    // (not just inside Save All Changes' click handler) so it shows up the
    // moment you open a version that's already stale, before you've typed
    // anything, and updates live if `quotes` changes while this screen is
    // still open (e.g. another device saves a newer version right now -
    // `quotes` is the same live Firestore-listener prop everywhere else in
    // this app reads it from). Root cause this addresses: two devices
    // editing the same quote at once doesn't fail the later save - it
    // silently creates a version from stale data, which looked exactly
    // like "my edit didn't save" in a real report.
    const viewingVersionNumber = parseVersion(selectedQuote.version);
    const quoteLineageId = selectedQuote.lineageId || selectedQuote.id;
    let newestVersionElsewhere = viewingVersionNumber;
    let newestVersionElsewhereQuote = null;
    quotes.forEach(q => {
      // ✅ FIX: a version moved to Trash (or archived) must not count as "a
      // newer version exists elsewhere" - it caused a real, confusing
      // incident where deleting v4-v6 and then editing/saving v3 still
      // warned "v4 already exists", because this loop counted the trashed
      // v4 as the newest active version even though it was gone from every
      // list the user could actually see.
      if (q.trashedAt || q.archived) return;
      if ((q.lineageId || q.id) !== quoteLineageId) return;
      const v = parseVersion(q.version);
      if (v > newestVersionElsewhere) { newestVersionElsewhere = v; newestVersionElsewhereQuote = q; }
    });
    const isViewingStaleVersion = newestVersionElsewhereQuote !== null;

    // ✅ NEW: pending structural edits (Qty/Width/Height/Type/Solar per
    // window group, and whole-room deletions) - same "pending until Save"
    // shape as perWindowPrices/motorCost/etc. above, never written to the
    // saved quote until "Save All Changes & Create New Version".
    const groupEdits = tableEditValues.groupEdits || {};

    // ✅ NEW: merges those pending edits onto the saved quote's rooms,
    // computed ONCE here and used for BOTH the totals below and the table
    // rows - same single-source-of-truth reasoning as motorGrandTotal/
    // solarGrandTotal, so the header totals and the table can never show
    // different numbers for the same pending edit. Group INDEX POSITIONS
    // never change (edits patch fields in place, deletions only ever
    // remove a whole ROOM by id) - priceKey (`${room.id}_${groupIdx}`)
    // stays valid across a save exactly like it does today.
    // One shared builder (utils/quoteGroups.js) for what the screen shows AND what
    // Save writes. Every group carries a stable `_key` (its price key): the saved
    // position for existing groups, a generated key for groups split off by the
    // Motor stepper - so prices stay attached while groups are removed/added.
    const effectiveRooms = buildEffectiveRooms(rooms, tableEditValues);

    // ✅ NEW: finds every OTHER window group in this quote (any room) whose
    // width x height numerically matches, for the "apply this price to
    // same-size windows too?" prompt below. Numeric comparison (via
    // parseUnits) rather than string equality, so "35" and "35.0" or "3'
    // 6"" match sensibly the way this app parses measurements everywhere
    // else. Uses effectiveRooms so a pending size edit is reflected too.
    const findMatchingSizePriceKeys = (excludeKey, width, height) => {
      const targetW = parseUnits(width);
      const targetH = parseUnits(height);
      if (!targetW || !targetH) return [];
      const matches = [];
      effectiveRooms.forEach(r => {
        r.windowGroups.forEach((g, idx) => {
          const key = g._key || `${r.id}_${idx}`;
          if (key === excludeKey) return;
          if (parseUnits(g.width) === targetW && parseUnits(g.height) === targetH) {
            matches.push(key);
          }
        });
      });
      return matches;
    };

    // ✅ NEW: Bulk Assign Fabric tool (mirrors BulkQuoteFormScreen.js's
    // room-level fabric bulk-assign). Applying here does NOT touch
    // Firestore directly - it stages the change into
    // tableEditValues.fabricEdits, same "pending until Save All Changes"
    // model as every other edit in this screen, so a price-integrity
    // mistake here is never silent or automatic.
    const fabricRoomItems = effectiveRooms.map((room, idx) => ({ key: room.id, room, idx }));
    const toggleFabricRoomId = (key, currentSet, setter) => {
      const s = new Set(currentSet);
      if (s.has(key)) s.delete(key); else s.add(key);
      setter(s);
    };
    const applyBulkFabricEdit = () => {
      if (fabricSelectedRoomIds.size === 0) { alert('Select at least one room first.'); return; }

      let edit;
      let appliedLabel;
      const newClearedPriceKeys = new Set(tableEditValues.clearedPriceKeys || []);
      if (bulkFabricMode === 'fabric') {
        // Supplier fabric numbers are upper case ("83003l" -> "83003L").
        const fabricValue = bulkFabricInput.trim().toUpperCase();
        if (!fabricValue) { alert('Enter a fabric number first.'); return; }
        // ✅ NEW: hard block, not a warning - out of stock, no more orders.
        const discontinued = findDiscontinuedFabrics(fabricValue);
        if (discontinued.length > 0) {
          alert(`${discontinued.join(', ')} ${discontinued.length > 1 ? 'are' : 'is'} out of stock - no longer available to order. Please choose a different fabric.`);
          return;
        }
        // ✅ NEW: catch a typo at the moment it's applied, not just after the
        // fact on the (already-saved) invalid-fabric banner below - most
        // "not in the system" hits are one mistyped character, not a
        // genuinely new fabric. Soft warning only (same as the existing
        // invalid-fabric banner) since a real new number IS possible.
        const typoWarnings = fabricValue.split(',').map(f => f.trim()).filter(f => f)
          .filter(f => !isFabricValid(f)).map(f => ({ fabric: f, suggestion: findClosestFabricMatch(f) })).filter(w => w.suggestion);
        if (typoWarnings.length > 0) {
          const lines = typoWarnings.map(w => `"${w.fabric}" - did you mean "${w.suggestion}"?`).join('\n');
          if (!window.confirm(`This doesn't look like a real catalog fabric:\n\n${lines}\n\nApply "${fabricValue}" anyway?`)) return;
        }
        if (canBeRoman(fabricValue) && !bulkMake) { alert(ROMAN_CHOICE_NEEDED); return; }
        edit = fabricRoomPatch(fabricValue, autoDetectBlindTypes(fabricValue), bulkMake);
        appliedLabel = canBeRoman(fabricValue) ? `fabric ${fabricValue} as ${bulkMake}` : `fabric ${fabricLines(fabricValue).join(', ')}`;

        // ✅ NEW: a manually-typed price ESTIMATE (a Min-Max range, set back
        // when there was no exact fabric yet) goes stale the moment a real
        // fabric is assigned - it was only ever a placeholder for "we don't
        // know the exact price yet." Never drop it silently (same rule as
        // every other price change in this screen) - ask first, and only
        // for RANGE overrides; a deliberate FIXED custom price is left
        // alone since that's an intentional quote, not a placeholder.
        const staleRangeKeys = [];
        fabricSelectedRoomIds.forEach(roomId => {
          const room = effectiveRooms.find(r => r.id === roomId);
          if (!room) return;
          room.windowGroups.forEach((group, groupIdx) => {
            const priceKey = group._key || `${roomId}_${groupIdx}`;
            const pending = tableEditValues.perWindowPrices[priceKey];
            const saved = selectedQuote.editedPrices?.perWindowPrices?.[priceKey];
            const effective = (typeof pending === 'number' || isRangeOverride(pending)) ? pending : saved;
            if (isRangeOverride(effective)) staleRangeKeys.push(priceKey);
          });
        });
        if (staleRangeKeys.length > 0) {
          const plural = staleRangeKeys.length > 1;
          const clearThem = window.confirm(`${staleRangeKeys.length} window${plural ? 's' : ''} in the selected room(s) still ${plural ? 'have' : 'has a'} manually-set price ESTIMATE${plural ? 's' : ''} (a range) from before this fabric was chosen.\n\nClear ${plural ? 'those estimates' : 'that estimate'} now so the new version shows exact pricing from "${fabricValue}" instead of the old range?\n\nCancel keeps the old estimate exactly as it is.`);
          if (clearThem) staleRangeKeys.forEach(k => newClearedPriceKeys.add(k));
        }
      } else {
        if (bulkFabricBlindTypes.length === 0) { alert('Select at least one blind type first.'); return; }
        edit = { fabricInput: '', blindTypes: [...bulkFabricBlindTypes] };
        appliedLabel = `blind type "${bulkFabricBlindTypes.join(', ')}" (Min/Max estimate, no exact fabric)`;
      }

      const newFabricEdits = { ...(tableEditValues.fabricEdits || {}) };
      fabricSelectedRoomIds.forEach(roomId => { newFabricEdits[roomId] = edit; });

      // The chosen honeycomb type goes on every window of the selected rooms.
      const newGroupEdits = { ...(tableEditValues.groupEdits || {}) };
      if (bulkIsHoneycomb && bulkHoneycombStyle !== KEEP_STYLE) {
        effectiveRooms.filter(r => fabricSelectedRoomIds.has(r.id)).forEach(r => r.windowGroups.forEach(g => {
          newGroupEdits[g._key] = { ...(newGroupEdits[g._key] || {}), honeycombStyle: bulkHoneycombStyle };
        }));
      }
      const notMade = honeycombRoomProblems(buildEffectiveRooms(rooms, { ...tableEditValues, fabricEdits: newFabricEdits, groupEdits: newGroupEdits })
        .filter(r => fabricSelectedRoomIds.has(r.id)));
      if (notMade.length > 0) {
        alert(`The supplier doesn't make this:\n\n${notMade.map(p => `• ${p}`).join('\n')}\n\nChoose another fabric or honeycomb type.`);
        return;
      }

      const count = fabricSelectedRoomIds.size;
      if (bulkFabricMode === 'fabric') {
        const others = effectiveRooms.filter(r => !fabricSelectedRoomIds.has(r.id)).map(r => ({ name: r.name, fabricText: r.fabricInput }));
        const question = honeycombConfirmMessage(bulkFabricInput, others, `${count} room${count > 1 ? 's' : ''}`);
        if (question && !window.confirm(question)) return;
      }
      setTableEditValues({ ...tableEditValues, fabricEdits: newFabricEdits, groupEdits: newGroupEdits, clearedPriceKeys: newClearedPriceKeys });
      setBulkFabricInput('');
      setBulkFabricBlindTypes([]);
      setBulkHoneycombStyle(KEEP_STYLE);
      setBulkMake('');
      setFabricSelectedRoomIds(new Set());
      alert(`Applied ${appliedLabel} to ${count} room${count > 1 ? 's' : ''}. Click "Save All Changes" below to create a new version with this fabric.`);
    };

    // The manual price in effect for a window (pending edit, else saved), or
    // null. ✅ NEW: a key just cleared via "Bulk Assign Fabric" (stale Min/Max
    // estimate replaced by a newly-assigned exact fabric) no longer counts as a
    // saved override, so totals immediately reflect the fresh calculated price.
    // One copy, shared by the totals below and the per-blind-type options.
    const getOverridePrice = (priceKey) => {
      const pendingPrice = tableEditValues.perWindowPrices[priceKey];
      const savedPrice = (tableEditValues.clearedPriceKeys || new Set()).has(priceKey) ? undefined : selectedQuote.editedPrices?.perWindowPrices?.[priceKey];
      return (typeof pendingPrice === 'number' || isRangeOverride(pendingPrice)) ? pendingPrice
        : ((typeof savedPrice === 'number' || isRangeOverride(savedPrice)) ? savedPrice : null);
    };

    let totalMin = 0, totalMax = 0;
    // Per window: the set price (or null) and the price from its size, for
    // the "Old vs new" card (SheetCompareCard).
    const pricesByKey = {};
    // ✅ NEW: Supplier-side cost breakdown for the Pricing Comparison section.
    // Computed from the physical specs of each window (fabric, size, motor, solar) -
    // NOT from any price override, since what you charge the client doesn't change
    // what the supplier actually costs you.
    let overallFabricCost = 0, overallShippingCost = 0, overallMotorSupplierCost = 0, overallSolarSupplierCost = 0;

    // ✅ BUGFIX: Motor cost edits updated the "Motor total" row but never reached
    // Grand Total or Profit - same class of bug as the per-window price issue.
    // Computed ONCE here (single source of truth) and reused everywhere below,
    // so the displayed motor total and Grand Total can never drift apart again.
    const defaultMotorCostClient = storedPricing?.MOTOR_COST_CLIENT || 80;
    const effectiveMotorCost = (() => {
      const pending = tableEditValues.motorCost;
      if (typeof pending === 'number') return pending;
      const saved = selectedQuote.editedPrices?.motorCost;
      if (typeof saved === 'number') return saved;
      return defaultMotorCostClient;
    })();
    // Small motor: its own line and price ($65 unless edited), same pending > saved > default order.
    const effectiveSmallMotorCost = typeof tableEditValues.smallMotorCost === 'number'
      ? tableEditValues.smallMotorCost
      : smallMotorClientCost(storedPricing, selectedQuote.editedPrices);
    // Motor on a Top to Bottom / Day & Night honeycomb: its own line too ($110 unless edited).
    const effectiveHoneycombMotorCost = typeof tableEditValues.honeycombMotorCost === 'number'
      ? tableEditValues.honeycombMotorCost
      : honeycombMotorClientCost(storedPricing, selectedQuote.editedPrices);
    const defaultSolarCostClient = storedPricing?.SOLAR_COST_CLIENT || 40;
    const effectiveSolarCost = (() => {
      const pending = tableEditValues.solarCost;
      if (typeof pending === 'number') return pending;
      const saved = selectedQuote.editedPrices?.solarCost;
      if (typeof saved === 'number') return saved;
      return defaultSolarCostClient;
    })();
    // ✅ NEW: Other Expenses - a flat, quote-level, NOT-per-window charge
    // (e.g. old blind removal, a one-off misc fee) some clients get billed
    // that regular window pricing has no line for. Defaults to $0/"Other
    // Expenses" and is always editable, same pending-edit > saved-edit >
    // default pattern as Motor/Solar cost above. Deliberately added to
    // Grand Total AFTER tax (see subtotalMin/grandMin below) - it's a
    // pass-through charge, not taxable revenue.
    const effectiveOtherExpenses = (() => {
      const pending = tableEditValues.otherExpenses;
      if (typeof pending === 'number') return pending;
      const saved = selectedQuote.editedPrices?.otherExpenses?.amount;
      if (typeof saved === 'number') return saved;
      return 0;
    })();
    const effectiveOtherExpensesLabel = (() => {
      const pending = tableEditValues.otherExpensesLabel;
      if (typeof pending === 'string' && pending.trim()) return pending.trim();
      const saved = selectedQuote.editedPrices?.otherExpenses?.label;
      if (typeof saved === 'string' && saved.trim()) return saved.trim();
      return 'Other Expenses';
    })();

    // ✅ BUGFIX (major): Motor/Solar cost totals were shown as their own rows
    // but NEVER actually added into Tax or Grand Total - those rows were
    // purely informational displays floating separately from the real math.
    // Motor and Solar are now genuinely additive line items: computed ONCE
    // here as motorCount/solarCount (single source of truth, also reused by
    // the breakdown rows below so they can never disagree), multiplied by
    // the effective per-unit rate, and added directly into the taxable base
    // and Grand Total. No more delta-tracking needed - the full amount is
    // simply added once, cleanly.
    let motorCount = 0;
    let smallMotorCount = 0;
    let honeycombMotorCount = 0;
    let solarCount = 0;
    effectiveRooms.forEach(room => {
      room.windowGroups.forEach(group => {
        const qty = parseInt(group.quantity) || 0;
        const kind = motorKind(room, group);
        if (kind === 'honeycomb') honeycombMotorCount += qty;
        else if (kind === 'small') smallMotorCount += qty;
        else if (kind === 'regular') motorCount += qty;
        if (group.solar) solarCount += qty;
      });
    });
    const motorGrandTotal = motorCount * effectiveMotorCost;
    const smallMotorGrandTotal = smallMotorCount * effectiveSmallMotorCost;
    const honeycombMotorGrandTotal = honeycombMotorCount * effectiveHoneycombMotorCost;
    const solarGrandTotal = solarCount * effectiveSolarCost;

    // Check for invalid fabrics
    const invalidFabrics = [];
    // ✅ NEW: separate from "invalid" - these fabrics ARE real catalog
    // entries (isFabricValid returns true), just out of stock. Surfaces on
    // an already-saved quote too, not just at the moment of applying one -
    // a quote saved before a fabric was discontinued would otherwise show
    // no warning at all when reopened.
    const discontinuedFabricsFound = [];
    effectiveRooms.forEach((room, roomIndex) => {
      const fabricNumbers = room.fabricInput.split(',').map(f => f.trim()).filter(f => f);
      const fabricData = storedPricing?.PRICING_DATA || PRICING_DATA;

      fabricNumbers.forEach(fabricNum => {
        if (!isFabricValid(fabricNum, fabricData)) {
          // ✅ NEW: suggest the closest real catalog number, if one is close
          // enough to plausibly be a typo (see findClosestFabricMatch) -
          // most "invalid fabric" hits are a mistyped digit/letter in an
          // otherwise-real number, not a genuinely new one.
          invalidFabrics.push({ fabric: fabricNum, room: room.name || `Room ${roomIndex + 1}`, suggestion: findClosestFabricMatch(fabricNum, fabricData) });
        }
      });
      findDiscontinuedFabrics(room.fabricInput).forEach(fabricNum => {
        discontinuedFabricsFound.push({ fabric: fabricNum, room: room.name || `Room ${roomIndex + 1}` });
      });
    });

    effectiveRooms.forEach(room => {
      const fabricNumbers = room.fabricInput.split(',').map(f => f.trim()).filter(f => f);
      const fabricData = storedPricing?.PRICING_DATA || PRICING_DATA;

      // Determine blind type from ACTUAL FABRICS entered, not from selected checkbox
      let actualBlindType = (room.blindTypes || ['Roller'])[0]; // Fallback to selected

      if (fabricNumbers.length > 0) {
        // Get blind type from first valid fabric
        for (const fabricNum of fabricNumbers) {
          const detectedType = getBlindTypeFromFabric(fabricNum, fabricData);
          if (detectedType) {
            actualBlindType = detectedType;
            break; // Use first valid fabric's type
          }
        }
      }

      room.windowGroups.forEach((group, groupIdx) => {
        const motorizedCount = motorizedWindowsInRoom(room);
        const q = calculateGroupQuote(group, fabricNumbers, estimateBlindTypes(room, fabricNumbers, actualBlindType), motorizedCount, storedPricing);

        // Safety check for NaN
        if (isNaN(q.minQuote) || isNaN(q.maxQuote)) {
          console.error('NaN detected in quote calculation:', { group, q });
          return;
        }

        // ✅ NEW: Supplier cost breakdown (fabric/shipping/motor/solar), independent
        // of any price override - this reflects actual physical cost, not what's charged.
        const quantityForCost = parseInt(group.quantity) || 1;
        const avgGroupCost = (q.minCost + q.maxCost) / 2;
        const shippingForGroup = (storedPricing?.SHIPPING_COST ?? 42) * quantityForCost;
        overallShippingCost += shippingForGroup;
        overallFabricCost += (avgGroupCost - shippingForGroup); // fabric price + wrap + misc
        if (group.controlType === 'Motor') {
          const remoteType = motorizedCount > 6 ? (storedPricing?.REMOTE_16CH ?? 10) : (storedPricing?.REMOTE_6CH ?? 7);
          overallMotorSupplierCost += (motorSupplierCost(room, group, storedPricing) + (remoteType / motorizedCount)) * quantityForCost;
        }
        if (group.solar) {
          overallSolarSupplierCost += (storedPricing?.SOLAR_COST_SUPPLIER ?? 22) * quantityForCost;
        }

        // ✅ BUGFIX: Grand Total / Tax / Profit previously always used the raw
        // calculated price and ignored any edited per-window price, so a saved
        // edit changed the per-window row but not the totals. Now: if this
        // window group has an edited price (pending or already saved), the
        // totals use that instead.
        const priceKey = group._key || `${room.id}_${groupIdx}`;
        const overridePrice = getOverridePrice(priceKey);
        {
          const perQty = parseInt(group.quantity) || 1;
          pricesByKey[priceKey] = { override: overridePrice, computedMin: q.baseMinQuote / perQty, computedMax: q.baseMaxQuote / perQty };
        }

        if (overridePrice !== null) {
          const quantity = parseInt(group.quantity) || 1;
          if (isRangeOverride(overridePrice)) {
            // ✅ NEW: a custom range override (e.g. "125-140") contributes its
            // own min/max separately, instead of collapsing to one point.
            totalMin += overridePrice.min * quantity;
            totalMax += overridePrice.max * quantity;
          } else {
            const overrideTotal = overridePrice * quantity;
            totalMin += overrideTotal;
            totalMax += overrideTotal;
          }
        } else {
          // ✅ BUGFIX: use baseMinQuote/baseMaxQuote (window/fabric cost only -
          // the same number shown in the "Per Window" column) instead of
          // minQuote/maxQuote, which had a NET motor/solar margin baked in.
          // Motor and Solar are now added exactly once, globally, via
          // motorGrandTotal/solarGrandTotal below - using minQuote here too
          // would double-count them for every non-overridden motorized or
          // solar window.
          totalMin += q.baseMinQuote;
          totalMax += q.baseMaxQuote;
        }
      });
    });

    // Motor-only items (motors sold with no blind) - a quote-level charge
    // like the hub, taxed. Editable here; pending until Save. Their (assumed)
    // supplier cost joins the motor bucket.
    const effectiveMotorOnlyItems = Array.isArray(tableEditValues.motorOnlyEdits) ? tableEditValues.motorOnlyEdits : sanitizeMotorOnlyItems(selectedQuote.motorOnlyItems);
    const motorOnlyGrandTotal = motorOnlyTotal(effectiveMotorOnlyItems);
    overallMotorSupplierCost += motorOnlySupplierTotal(effectiveMotorOnlyItems, storedPricing);

    // ✅ NEW: Overall expected supplier-side cost = sum of the 4 buckets above (no profit).
    const overallSupplierCost = overallFabricCost + overallShippingCost + overallMotorSupplierCost + overallSolarSupplierCost;
    // ✅ BUGFIX: profit must be measured against the FULL revenue (window +
    // motor + solar, all client-facing amounts) - previously used totalMin
    // alone, which understated revenue by the entire motor/solar amount and
    // therefore understated profit too.
    const pricingComparisonProfit = (totalMin + motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + solarGrandTotal + motorOnlyGrandTotal) - overallSupplierCost;

    // ✅ FIX: "Effective" tax rate - checks pending edit FIRST, then saved edit, then default
    // Works whether actively editing, just clicked Done, or viewing a saved version
    const taxRate = (() => {
      const pending = tableEditValues.taxRate;
      if (typeof pending === 'number') return pending;          // Pending edit (typed a value)
      if (pending === '') return 0;                              // Pending edit (cleared to empty)
      const saved = selectedQuote.editedPrices?.taxRate;
      if (typeof saved === 'number') return saved;                // Previously saved edit
      return storedPricing?.SALES_TAX_RATE || SALES_TAX_RATE;    // Default
    })();
    // ✅ NEW: Hub is a quote-level charge (not per-window like Motor/Solar,
    // see getHubTotal) - taxed and added into Grand Total the same way.
    // Hub can be edited here (quantity, price, remove/add) - pending until Save like
    // everything else; `effectiveHub` is what the totals, text and row all use.
    const effectiveHub = tableEditValues.hubEdits || (selectedQuote.hub && typeof selectedQuote.hub === 'object' ? selectedQuote.hub : { ...DEFAULT_HUB, included: false });
    const hubTotal = getHubTotal({ hub: effectiveHub });

    // ✅ BUGFIX (the main issue reported): Motor and Solar totals were never
    // actually added into the taxable base or Grand Total before - they were
    // just informational rows sitting next to numbers that didn't include them.
    // Tax now applies to Window + Motor + Solar + Hub together, and Grand
    // Total reflects that same combined amount, not just the window cost.
    const subtotalMin = totalMin + motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + solarGrandTotal + hubTotal + motorOnlyGrandTotal;
    const subtotalMax = totalMax + motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + solarGrandTotal + hubTotal + motorOnlyGrandTotal;
    const taxMin = subtotalMin * taxRate;
    const taxMax = subtotalMax * taxRate;
    // ✅ NEW: Other Expenses added after tax, not before - it's not taxable
    // revenue (see effectiveOtherExpenses above), so it must never flow
    // through subtotalMin/Max (the taxable base) the way Motor/Solar/Hub do.
    const grandMin = subtotalMin + taxMin + effectiveOtherExpenses;
    const grandMax = subtotalMax + taxMax + effectiveOtherExpenses;

    // ✅ NEW: undecided blind types (e.g. Roller + Zebra, no fabric yet) are priced
    // once per option so the client can compare; null when nothing to compare.
    const optionTotals = estimateOptionTotals(effectiveRooms, getOverridePrice, storedPricing);
    const optionGrand = optionTotals
      ? optionGrandTotals(optionTotals, { motorGrandTotal, smallMotorGrandTotal, honeycombMotorGrandTotal, motorPrices: { regular: effectiveMotorCost, small: effectiveSmallMotorCost, honeycomb: effectiveHoneycombMotorCost }, solarGrandTotal, hubTotal, motorOnlyTotal: motorOnlyGrandTotal, taxRate, otherExpenses: effectiveOtherExpenses })
      : null;

    // "Client chose X": stages X on every room that still offers it (rooms with
    // other options are left alone). Goes through the same pending-edit +
    // "Save All Changes" path as Bulk Assign Fabric, so nothing is saved until
    // you save, the new version/conflict checks all apply, and the collapsed
    // quote totals exactly what this option showed.
    // ✅ NEW: opt-in upgrade for quotes saved before price estimates followed the
    // blind type. Those quotes keep their old numbers on purpose (a quote that may
    // already have been sent must never change price just by being reopened), so
    // this is the owner's explicit choice: it saves a NEW version with the
    // corrected estimate and leaves the version being viewed exactly as it was.
    // Only offered when it can matter: some room has no exact fabric yet.
    const hasNoFabricRoom = (selectedQuote.rooms || []).some(r => !(r.fabricInput || '').split(',').some(f => f.trim()));
    const canUpgradeEstimate = storedPricing?.ESTIMATE_BY_BLIND_TYPE !== true && hasNoFabricRoom;
    const hasPendingEdits = hasPendingTableEdits(tableEditValues);
    // Also counts a price still being typed (not yet confirmed with Done).
    const hasUnsavedChanges = hasPendingEdits || (!!editingTableField && activeEditText !== '');
    // Leaving the screen (✕, Edit, Duplicate, Archive, Delete) used to drop
    // unsaved changes silently (2026-11-25 health check). Ask first.
    const confirmLeave = (action) => !hasUnsavedChanges || window.confirm(UNSAVED_LEAVE_MESSAGE(action));
    const upgradeEstimate = async () => {
      if (isSavingVersion) return;
      if (hasPendingEdits) {
        alert('You have unsaved changes on this quote. Tap "Save All Changes" first (or reload to discard them), then update the estimate.');
        return;
      }
      // Complete snapshot (never a bare {flag}): constants from this quote's own
      // snapshot win, defaults fill any gap in a very old quote.
      const upgradedPricing = { ...getPricingSnapshot(), ...(selectedQuote.pricing || {}), ESTIMATE_BY_BLIND_TYPE: true, CHARGE_AUTO_S3_CASSETTE: selectedQuote.pricing?.CHARGE_AUTO_S3_CASSETTE === true };
      const before = computeQuoteFinancials(selectedQuote);
      const after = computeQuoteFinancials({ ...selectedQuote, pricing: upgradedPricing });
      const sameNow = Math.abs(before.revenueSubtotal - after.revenueSubtotal) < 0.005 && Math.abs(before.revenueSubtotalMax - after.revenueSubtotalMax) < 0.005;
      // Next number in this quote's whole history (never a duplicate when
      // saving from an older version, or after the client's name was corrected).
      const newVersionString = `v${Math.max(parseVersion(selectedQuote.version) + 1, nextVersionInLineage(quotes, quoteLineageId))}`;
      const stale = isViewingStaleVersion
        ? `\n\nNote: a newer version (v${newestVersionElsewhere}) of this quote already exists - this makes ${newVersionString} from THIS older data.`
        : '';
      if (!window.confirm(`Update the estimate to follow each room's blind type?\n\nSubtotal before tax:\n  now:    ${formatPrice(before.revenueSubtotal, before.revenueSubtotalMax)}\n  after:  ${formatPrice(after.revenueSubtotal, after.revenueSubtotalMax)}${sameNow ? '  (no change in price)' : ''}\n\nThis saves a NEW version (${newVersionString}). The version you're viewing stays exactly as it is.${stale}`)) return;

      const oldQuoteName = selectedQuote.quoteName || '';
      const newQuoteName = /-v\d+$/.test(oldQuoteName) ? oldQuoteName.replace(/-v\d+$/, `-${newVersionString}`) : `${oldQuoteName}-${newVersionString}`;
      const newQuote = {
        ...selectedQuote,
        id: `${selectedQuote.id}-${newVersionString}-${Date.now()}`,
        quoteName: newQuoteName,
        version: newVersionString,
        pricing: upgradedPricing,
        updatedDate: new Date().toISOString()
      };
      setIsSavingVersion(true);
      try {
        const result = await updateQuotes([...quotes, newQuote]);
        setSelectedQuote(newQuote);
        alert(result.success ? `✅ ${newVersionString} created with the updated estimate. The previous version is unchanged.` : syncFailureMessage(result.errors));
      } finally {
        setIsSavingVersion(false);
      }
    };

    // "Mark as Ordered": the client said yes. Stored on this version as
    // orderedAt; Statistics counts the whole quote (lineage) as an order.
    const toggleOrdered = async () => {
      if (isSavingVersion) return; // shares the save guard with Save All Changes
      const undo = !!selectedQuote.orderedAt;
      if (undo && !window.confirm('Mark this quote as NOT ordered?')) return;
      const updated = { ...selectedQuote, orderedAt: undo ? null : new Date().toISOString() };
      setIsSavingVersion(true);
      try {
        const result = await updateQuotes(quotes.map(q => (q.id === selectedQuote.id ? updated : q)));
        if (!result.success) { alert(syncFailureMessage(result.errors)); return; }
        setSelectedQuote(updated);
      } finally {
        setIsSavingVersion(false);
      }
    };

    // Motor stepper on a window card: moves ONE window of that size between Manual and
    // Motor (splitting/merging groups - see stepMotor). Pending until Save.
    const onStepMotor = (room, group, direction) => {
      const changes = stepMotor(room, group, direction, tableEditValues, getOverridePrice, Date.now().toString(36) + Math.random().toString(36).slice(2, 5));
      if (changes) setTableEditValues({ ...tableEditValues, ...changes });
    };

    // Hub: quantity / price / remove / add (pending until Save).
    const onHubChange = (patch) => setTableEditValues({ ...tableEditValues, hubEdits: { ...effectiveHub, ...patch } });
    // Motor-only items: the whole edited list (add / remove / qty / price / type / location).
    const onMotorOnlyChange = (items) => setTableEditValues({ ...tableEditValues, motorOnlyEdits: items });

    // Roller <-> Roman for a room whose fabric can be made as both (pending until Save).
    const onMakeChange = (room, make) => setTableEditValues({
      ...tableEditValues,
      fabricEdits: { ...(tableEditValues.fabricEdits || {}), [room.id]: fabricRoomPatch(room.fabricInput, autoDetectBlindTypes(room.fabricInput), make) }
    });

    const chooseBlindType = (type) => {
      const targets = effectiveRooms.filter(r => isOptionRoom(r) && r.blindTypes.includes(type));
      if (targets.length === 0) return;
      const names = targets.map(r => r.name || `Room ${r.id}`).join(', ');
      if (!window.confirm(`Client chose ${type}?\n\nThis sets ${type} for: ${names}.\nNothing is saved yet - tap "Save All Changes" below to create the new version with just ${type}.`)) return;
      const newFabricEdits = { ...(tableEditValues.fabricEdits || {}) };
      targets.forEach(r => { newFabricEdits[r.id] = { fabricInput: '', blindTypes: [type] }; });
      setTableEditValues({ ...tableEditValues, fabricEdits: newFabricEdits });
    };

    const copyText = (() => {
      let text = `QUOTE - ${BUSINESS_NAME}\n\nClient: ${selectedQuote.clientName}\nPhone: ${selectedQuote.clientPhone}\nLocation: ${selectedQuote.location}\nDate: ${selectedQuote.date}\n\n`;

      let totalWindows = 0;

      text += `ROOMS:\n`;
      effectiveRooms.forEach(room => {
        // ✅ BUGFIX (2 issues):
        // 1. Only group.controlType was used to build the label, so a
        //    Motor+Solar group showed as just "Motor" - solar was silently dropped.
        // 2. All window groups in a room were merged into ONE line (summed
        //    quantity, a merged set of control types), so a room with two
        //    differently-configured groups (different size and/or Motor vs
        //    Motor+Solar) collapsed into a single misleading line showing
        //    only one of the sizes.
        // Now: each group gets its own correct "Motor+Solar"-style label, and
        // rooms with more than one group get one line PER group (with size,
        // so they're distinguishable) instead of being merged together.
        // Every line carries its size (a one-size room used to leave it out,
        // so the client's copy didn't say which windows were meant).
        room.windowGroups.forEach(group => {
          const qty = parseInt(group.quantity) || 1;
          totalWindows += qty;
          const controlLabel = controlChoice(group) + (group.solar ? `+Solar${typeof group.solar === 'string' ? ` (${group.solar})` : ''}` : '');
          // Written the usual way for the client ("69 1/2", not a sheet's "69 8/16").
          const size = `${sizeForDisplay(group.width)}x${sizeForDisplay(group.height)}`;
          // Cassette when one was chosen, or when the standard one costs extra
          // (S3 PLUS on a tall window) - a plain S1 isn't worth a line.
          const honeycombNote = isHoneycombRoom(room) ? `, Honeycomb: ${honeycombStyleLabel(group)}` : '';
          const cassetteNote = !isOnlyHoneycombRoom(room) && (hasChosenCassette(group) || (!isRomanRoom(room) && cassetteUpgradePerSqm(group, storedPricing) > 0)) ? `, Cassette: ${quoteCassetteLabel(group, isRomanRoom(room))}` : '';
          text += `${room.name} (${qty} window${qty === 1 ? '' : 's'}, ${size}) - ${controlLabel}${isRomanFabricRoom(room) ? ', Roman' : ''}${honeycombNote}${cassetteNote}\n`;
        });
      });

      if (effectiveRooms.length > 0) text += `\nTOTAL WINDOWS: ${totalWindows}\n`;
      // Motors sold with no blind.
      const moItems = sanitizeMotorOnlyItems(effectiveMotorOnlyItems);
      if (moItems.length > 0) {
        text += `\nMOTORS ONLY (no blinds):\n`;
        moItems.forEach(it => { text += `${motorOnlyLabel(it.kind)}${it.location ? ` - ${it.location}` : ''}: ${it.quantity} x $${formatMoney(it.price)} = $${formatMoney(it.quantity * it.price)}\n`; });
      }
      text += `\n`;

      // Format price - show single if min === max
      const formatTextPrice = (min, max) => {
        const minR = Math.round(min);
        const maxR = Math.round(max);
        return minR === maxR ? `$${minR}` : `$${minR}-$${maxR}`;
      };

      if (effectiveRooms.length > 0) text += `OVERALL QUOTE: ${formatTextPrice(totalMin, totalMax)}\n`;
      // ✅ FIX: Motor/Solar cost totals were shown on screen but never made it
      // into the copied text, so a copied quote silently understated the
      // Grand Total's components - same class of bug as the on-screen totals
      // once had before motorGrandTotal/solarGrandTotal became the single
      // source of truth. Reuse those same values here.
      if (motorCount > 0) {
        text += `Motor ${motorCount} cost total: $${formatMoney(motorGrandTotal)}\n`;
      }
      if (smallMotorCount > 0) {
        text += `Small motor ${smallMotorCount} cost total: $${formatMoney(smallMotorGrandTotal)}\n`;
      }
      if (honeycombMotorCount > 0) {
        text += `${HONEYCOMB_MOTOR_LABEL} ${honeycombMotorCount} cost total: $${formatMoney(honeycombMotorGrandTotal)}\n`;
      }
      if (solarCount > 0) {
        text += `Solar ${solarCount} cost total: $${formatMoney(solarGrandTotal)}\n`;
      }
      if (motorOnlyGrandTotal > 0) {
        text += `Motors only total: $${formatMoney(motorOnlyGrandTotal)}\n`;
      }
      if (hubTotal > 0 || effectiveHub.included) {
        text += `Hub${effectiveHub.quantity > 1 ? ` (${effectiveHub.quantity})` : ''}: ${hubTotal === 0 ? 'Complimentary' : `$${formatMoney(hubTotal)}`}\n`;
      }
      if (motorCount > 0 || smallMotorCount > 0 || honeycombMotorCount > 0 || solarCount > 0 || effectiveHub.included || motorOnlyGrandTotal > 0) {
        text += `Subtotal (before tax): ${formatTextPrice(subtotalMin, subtotalMax)}\n`;
      }
      text += `Sales Tax (${formatMoney(taxRate * 100)}%): ${formatTextPrice(taxMin, taxMax)}\n`;
      if (effectiveOtherExpenses > 0) {
        text += `${effectiveOtherExpensesLabel}: $${formatMoney(effectiveOtherExpenses)}\n`;
      }
      text += `GRAND TOTAL: ${formatTextPrice(grandMin, grandMax)}`;
      if (optionGrand) {
        text += `\n\nOPTIONS (final price depends on the blind type you choose):`;
        optionTotals.types.forEach(t => {
          text += `\n${t}: ${formatTextPrice(optionGrand[t].grandMin, optionGrand[t].grandMax)}`;
        });
      }

      return text;
    })();

    return (
      <div style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)', minHeight: '100vh', padding: '32px 16px' }}>
        <div style={{ maxWidth: '600px', margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '32px' }}>
            <div>
              <h3 style={{ fontSize: '28px', fontWeight: 'bold', color: '#fff', marginBottom: '4px' }}>{selectedQuote.quoteName}</h3>
              {/* ✅ NEW: "Synced"/"Pending sync" - whether THIS version's last
                  write has actually been acknowledged by Firestore's servers,
                  not just queued locally. updateQuotes resolving "success" only
                  means the write reached the local offline cache (that's what
                  makes editing work with zero signal) - this is the one place
                  that shows whether it's ACTUALLY reached the cloud yet, which
                  matters most exactly when signal is weak. */}
              {pendingSyncQuoteIds?.has(selectedQuote.id) ? (
                <p style={{ fontSize: '11px', color: '#f0d78c', margin: 0, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>🟡</span> Pending sync - saved on this device, still reaching the cloud
                </p>
              ) : (
                <p style={{ fontSize: '11px', color: '#4ade80', margin: 0, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>✅</span> Synced
                </p>
              )}
            </div>
            <button onClick={() => { if (confirmLeave('close this quote')) setSelectedQuote(null); }} style={{ fontSize: '24px', color: '#aaa', background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
          </div>

          {/* ✅ NEW: live "a newer version exists elsewhere" banner - shows the
              moment you open a stale version (before typing anything), and
              updates on its own if another device saves a newer one while
              this screen stays open, since `quotes` is the same live
              Firestore-listener data every other screen reads from. */}
          {isViewingStaleVersion && (
            <div style={{ borderRadius: '8px', marginBottom: '24px', background: '#3a3a1a', border: '2px solid #d4af37', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <p style={{ fontSize: '12px', color: '#f0d78c', margin: 0 }}>
                <strong>⚠️ You're viewing v{viewingVersionNumber}, but v{newestVersionElsewhere} of this quote already exists</strong> - probably saved from another device or tab. Editing here risks overwriting it.
              </p>
              <button
                onClick={() => setSelectedQuote(newestVersionElsewhereQuote)}
                style={{ padding: '8px 14px', borderRadius: '6px', background: '#d4af37', color: '#000', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px', whiteSpace: 'nowrap' }}
              >
                View v{newestVersionElsewhere} instead
              </button>
            </div>
          )}

          {/* Invalid Fabrics Warning */}
          {invalidFabrics.length > 0 && (
            <div style={{ borderRadius: '8px', marginBottom: '24px', background: '#3a2a2a', border: '2px solid #ff6b6b', padding: '16px' }}>
              <p style={{ fontSize: '12px', fontWeight: 'bold', color: '#ff6b6b', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '16px' }}>⚠️</span>
                INVALID/NEW FABRICS DETECTED
              </p>
              <p style={{ fontSize: '11px', color: '#ffaaaa', marginBottom: '8px', fontStyle: 'italic' }}>
                The following fabrics are not in the system. Quote is using HIGHEST PRICE as fallback:
              </p>
              <div style={{ background: '#2a1a1a', padding: '8px 12px', borderRadius: '4px', borderLeft: '3px solid #ff6b6b' }}>
                {invalidFabrics.map((item, idx) => (
                  <p key={idx} style={{ fontSize: '11px', color: '#ffdddd', margin: '4px 0' }}>
                    • <strong>{item.fabric}</strong> ({item.room}){item.suggestion && <span style={{ color: '#ffcc66' }}> — did you mean <strong>{item.suggestion}</strong>?</span>}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* ✅ NEW: Discontinued Fabrics Warning - separate from invalid,
              these are real catalog fabrics that are just out of stock. */}
          {discontinuedFabricsFound.length > 0 && (
            <div style={{ borderRadius: '8px', marginBottom: '24px', background: '#3a2a1a', border: '2px solid #f59e0b', padding: '16px' }}>
              <p style={{ fontSize: '12px', fontWeight: 'bold', color: '#f59e0b', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '16px' }}>⚠️</span>
                OUT-OF-STOCK FABRICS ON THIS QUOTE
              </p>
              <p style={{ fontSize: '11px', color: '#fcd9a0', marginBottom: '8px', fontStyle: 'italic' }}>
                These fabrics are no longer available to order - if this job hasn't shipped yet, confirm a replacement with the client before ordering:
              </p>
              <div style={{ background: '#2a1a0a', padding: '8px 12px', borderRadius: '4px', borderLeft: '3px solid #f59e0b' }}>
                {discontinuedFabricsFound.map((item, idx) => (
                  <p key={idx} style={{ fontSize: '11px', color: '#fde3b8', margin: '4px 0' }}>
                    • <strong>{item.fabric}</strong> ({item.room})
                  </p>
                ))}
              </div>
            </div>
          )}

          {hasSheetCompare(selectedQuote) && (
            <SheetCompareCard
              quote={selectedQuote}
              effectiveRooms={effectiveRooms}
              pricesByKey={pricesByKey}
              grandMin={grandMin}
              grandMax={grandMax}
              tableEditValues={tableEditValues}
              setTableEditValues={setTableEditValues}
            />
          )}

          <PricingDetailsSection
            storedPricing={storedPricing}
            expandedPricingDetails={expandedPricingDetails}
            setExpandedPricingDetails={setExpandedPricingDetails}
            selectedQuote={selectedQuote}
            expandedPricingComparison={expandedPricingComparison}
            setExpandedPricingComparison={setExpandedPricingComparison}
            overallFabricCost={overallFabricCost}
            overallShippingCost={overallShippingCost}
            overallMotorSupplierCost={overallMotorSupplierCost}
            overallSolarSupplierCost={overallSolarSupplierCost}
            overallSupplierCost={overallSupplierCost}
            pricingComparisonProfit={pricingComparisonProfit}
          />

          {canUpgradeEstimate && (
            <div style={{ marginBottom: '16px', padding: '12px', background: '#2a2a1a', border: '1px solid #8a7a4a', borderRadius: '8px' }}>
              <p style={{ color: '#fbbf24', fontWeight: 'bold', fontSize: '13px', marginBottom: '4px' }}>Older price estimate</p>
              <p style={{ color: '#ccc', fontSize: '12px', marginBottom: '10px' }}>
                This quote was made before estimates followed the blind type (Roller, Zebra...), so rooms with no fabric yet are priced across all fabrics. Prices here stay as they are unless you update.
              </p>
              <button
                onClick={upgradeEstimate}
                disabled={isSavingVersion}
                style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#a16207', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: isSavingVersion ? 'default' : 'pointer', opacity: isSavingVersion ? 0.6 : 1 }}
              >
                {isSavingVersion ? 'Saving...' : 'Update estimate (saves a new version)'}
              </button>
            </div>
          )}

          <CurrentPricingSection
            activeEditText={activeEditText}
            activeEditTextMax={activeEditTextMax}
            editingTableField={editingTableField}
            effectiveMotorCost={effectiveMotorCost}
            effectiveRooms={effectiveRooms}
            effectiveSolarCost={effectiveSolarCost}
            effectiveOtherExpenses={effectiveOtherExpenses}
            optionTotals={optionTotals}
            optionGrand={optionGrand}
            onChooseBlindType={chooseBlindType}
            effectiveOtherExpensesLabel={effectiveOtherExpensesLabel}
            expandedQuoteTable={expandedQuoteTable}
            findMatchingSizePriceKeys={findMatchingSizePriceKeys}
            grandMax={grandMax}
            grandMin={grandMin}
            groupEdits={groupEdits}
            motorCount={motorCount}
            motorGrandTotal={motorGrandTotal}
            smallMotorCount={smallMotorCount}
            smallMotorGrandTotal={smallMotorGrandTotal}
            effectiveSmallMotorCost={effectiveSmallMotorCost}
            onMakeChange={onMakeChange}
            honeycombMotorCount={honeycombMotorCount}
            honeycombMotorGrandTotal={honeycombMotorGrandTotal}
            effectiveHoneycombMotorCost={effectiveHoneycombMotorCost}
            hubTotal={hubTotal}
            effectiveHub={effectiveHub}
            onHubChange={onHubChange}
            effectiveMotorOnlyItems={effectiveMotorOnlyItems}
            motorOnlyGrandTotal={motorOnlyGrandTotal}
            onMotorOnlyChange={onMotorOnlyChange}
            onStepMotor={onStepMotor}
            priceEditMode={priceEditMode}
            selectedQuote={selectedQuote}
            setActiveEditText={setActiveEditText}
            setActiveEditTextMax={setActiveEditTextMax}
            setEditingTableField={setEditingTableField}
            setExpandedQuoteTable={setExpandedQuoteTable}
            setPriceEditMode={setPriceEditMode}
            setTableEditValues={setTableEditValues}
            solarCount={solarCount}
            solarGrandTotal={solarGrandTotal}
            storedPricing={storedPricing}
            subtotalMax={subtotalMax}
            subtotalMin={subtotalMin}
            tableEditValues={tableEditValues}
            taxMax={taxMax}
            taxMin={taxMin}
            totalMax={totalMax}
            totalMin={totalMin}
          />

          {/* ✅ NEW: Bulk Assign Fabric - same tool as Bulk Quote Create's,
              scoped to this quote's own rooms. Applying stages the change
              into tableEditValues.fabricEdits (pending until "Save All
              Changes" below creates a new version) - never writes straight
              to the saved quote. */}
          <div style={{ background: '#1a2a3a', border: '1px solid #4a6a8a', borderRadius: '8px', marginBottom: '24px', overflow: 'hidden' }}>
            <button onClick={() => setShowFabricTool(!showFabricTool)} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: '#7dd3fc', fontWeight: 'bold', fontSize: '13px' }}>🧵 BULK ASSIGN FABRIC</span>
              <span style={{ color: '#888', fontSize: '14px' }}>{showFabricTool ? '▼' : '▶'}</span>
            </button>
            {showFabricTool && (
              <div style={{ padding: '0 16px 16px 16px' }}>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <button
                    onClick={() => setBulkFabricMode('fabric')}
                    style={{ flex: 1, padding: '10px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', background: bulkFabricMode === 'fabric' ? '#0e7490' : '#0a0a0a', color: bulkFabricMode === 'fabric' ? '#fff' : '#888', border: bulkFabricMode === 'fabric' ? '1px solid #0e7490' : '1px solid #444' }}
                  >
                    Fabric Number
                  </button>
                  <button
                    onClick={() => setBulkFabricMode('blindType')}
                    style={{ flex: 1, padding: '10px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', background: bulkFabricMode === 'blindType' ? '#0e7490' : '#0a0a0a', color: bulkFabricMode === 'blindType' ? '#fff' : '#888', border: bulkFabricMode === 'blindType' ? '1px solid #0e7490' : '1px solid #444' }}
                  >
                    Blind Type (no fabric yet)
                  </button>
                </div>

                {bulkFabricMode === 'fabric' ? (
                  <input type="text" placeholder="e.g., 82086K, 82067E" value={bulkFabricInput} onChange={(e) => setBulkFabricInput(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '6px', fontSize: '13px', background: '#1a1a1a', border: '1px solid #444', color: 'white', boxSizing: 'border-box', marginBottom: '10px' }} />
                ) : (
                  <div style={{ marginBottom: '10px' }}>
                    <p style={{ fontSize: '12px', color: '#aaa', marginBottom: '8px' }}>For a Min/Max price range instead of an exact price - select one or more:</p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      {BLIND_TYPES.map(type => {
                        const checked = bulkFabricBlindTypes.includes(type);
                        return (
                          <label key={type} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px', borderRadius: '6px', background: checked ? '#1a3a4a' : '#0a0a0a', border: checked ? '1px solid #4ade80' : '1px solid #444', cursor: 'pointer', fontSize: '13px', color: checked ? '#4ade80' : '#ccc' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setBulkFabricBlindTypes([...new Set([...bulkFabricBlindTypes, type])]);
                                } else {
                                  setBulkFabricBlindTypes(bulkFabricBlindTypes.filter(t => t !== type));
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

                {bulkFabricMode === 'fabric' && <FabricInfo fabricText={bulkFabricInput} whileTyping />}
                {bulkFabricMode === 'fabric' && canBeRoman(bulkFabricInput) && <RomanSelect askFirst value={bulkMake} onChange={setBulkMake} />}
                {bulkIsHoneycomb && (
                  <HoneycombTypeSelect allowKeep value={bulkHoneycombStyle} onChange={setBulkHoneycombStyle} />
                )}

                <FabricRoomChecklist
                  items={fabricRoomItems}
                  selectedIds={fabricSelectedRoomIds}
                  toggleInSet={toggleFabricRoomId}
                  setSelectedIds={setFabricSelectedRoomIds}
                />
                <button onClick={applyBulkFabricEdit} style={{ width: '100%', padding: '10px', borderRadius: '6px', background: '#0e7490', color: '#fff', border: 'none', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}>
                  Apply to {fabricSelectedRoomIds.size} Selected
                </button>
              </div>
            )}
          </div>

          {/* ✅ FIXED: Save All Changes Button - Show if ANY values differ from "not edited" defaults, OR you're actively typing a not-yet-committed edit */}
          {hasUnsavedChanges && (
            <>
              {/* Visual indicator of pending changes */}
              <div style={{ padding: '12px', marginBottom: '12px', background: '#2a3a1a', border: '2px solid #4ade80', borderRadius: '6px', textAlign: 'center' }}>
                <p style={{ color: '#4ade80', fontWeight: 'bold', margin: '0' }}>
                  ⚡ You have pending changes ({[Object.keys(tableEditValues.perWindowPrices).length > 0 ? Object.keys(tableEditValues.perWindowPrices).length + ' prices' : '', tableEditValues.motorCost !== null ? ', motor cost' : '', tableEditValues.smallMotorCost != null ? ', small motor cost' : '', tableEditValues.honeycombMotorCost != null ? ', honeycomb motor cost' : '', tableEditValues.solarCost !== null ? ', solar cost' : '', tableEditValues.taxRate !== null ? ', tax rate' : '', (tableEditValues.otherExpenses !== null || tableEditValues.otherExpensesLabel !== null) ? ', other expenses' : '', Object.keys(tableEditValues.groupEdits || {}).length > 0 ? `, ${Object.keys(tableEditValues.groupEdits).length} window edit${Object.keys(tableEditValues.groupEdits).length > 1 ? 's' : ''}` : '', (tableEditValues.deletedRoomIds || new Set()).size > 0 ? `, ${(tableEditValues.deletedRoomIds || new Set()).size} room(s) removed` : '', (tableEditValues.deletedGroupKeys || new Set()).size > 0 ? `, ${(tableEditValues.deletedGroupKeys || new Set()).size} window group(s) removed` : '', Object.keys(tableEditValues.fabricEdits || {}).length > 0 ? `, ${Object.keys(tableEditValues.fabricEdits).length} room fabric${Object.keys(tableEditValues.fabricEdits).length > 1 ? 's' : ''}` : '', tableEditValues.hubEdits ? ', hub' : '', Array.isArray(tableEditValues.motorOnlyEdits) ? ', motor-only items' : ''].join('').replace(/^, /, '')}{editingTableField && activeEditText !== '' ? ' (still typing...)' : ''})
                </p>
              </div>

            <button
              disabled={isSavingVersion}
              onClick={async () => {
                if (isSavingVersion) return;
                setIsSavingVersion(true);
                try {
                // ✅ BUGFIX: if you're still typing in an input (e.g. edited Motor Cost
                // but clicked "Save All Changes" instead of that field's own "Done"
                // button first), the typed value never made it into tableEditValues and
                // was silently dropped - the new version saved with the OLD motor cost,
                // which is exactly what looked like "motor cost missing" after saving.
                // Auto-commit whatever's currently open before saving, so nothing is lost.
                let effectiveTableEditValues = tableEditValues;
                if (editingTableField && editingTableField.startsWith('perWindow-') && priceEditMode === 'range' && activeEditText !== '' && activeEditTextMax !== '') {
                  const min = parseFloat(activeEditText);
                  const max = parseFloat(activeEditTextMax);
                  if (!isNaN(min) && !isNaN(max) && min >= 0 && max >= 0) {
                    const key = editingTableField.replace('perWindow-', '');
                    effectiveTableEditValues = { ...tableEditValues, perWindowPrices: { ...tableEditValues.perWindowPrices, [key]: { min: Math.min(min, max), max: Math.max(min, max) } } };
                  }
                // ✅ NEW: same auto-commit safety net, extended to the Qty and
                // Size edit boxes - clicking "Save All Changes" instead of that
                // row's own checkmark first must not silently drop what was typed.
                } else if (editingTableField && editingTableField.startsWith('qty-') && activeEditText !== '') {
                  const parsed = parseInt(activeEditText, 10);
                  if (!isNaN(parsed) && parsed > 0) {
                    const key = editingTableField.replace('qty-', '');
                    const existing = (tableEditValues.groupEdits || {})[key] || {};
                    effectiveTableEditValues = { ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [key]: { ...existing, quantity: String(parsed) } } };
                  }
                } else if (editingTableField && editingTableField.startsWith('size-') && activeEditText.trim() !== '' && activeEditTextMax.trim() !== '') {
                  const key = editingTableField.replace('size-', '');
                  const existing = (tableEditValues.groupEdits || {})[key] || {};
                  const w = normalizeSizeText(activeEditText);
                  const h = normalizeSizeText(activeEditTextMax);
                  if (sizeTextProblem(w) || sizeTextProblem(h)) {
                    alert(`The size you're typing (${activeEditText} x ${activeEditTextMax}) can't be read. Fix it or tap its ✓ first, then Save. Use inches, e.g. 35, 35 1/2 or 35.5.`);
                    return;
                  }
                  effectiveTableEditValues = { ...tableEditValues, groupEdits: { ...(tableEditValues.groupEdits || {}), [key]: { ...existing, width: w, height: h } } };
                // ✅ FIX: this whole block exists BECAUSE Motor/Solar/Tax edits
                // once got silently dropped this exact way - "Other Expenses"
                // (added after this safety net was written) was missed and had
                // the identical hole: type an amount/label, click "Save All
                // Changes" directly instead of that row's own "Done" first, and
                // it never made it into tableEditValues at all. Handled as its
                // own case (not the shared `!isNaN(parsed)` block below) since
                // it needs to independently commit an amount AND/OR a label -
                // either box can be the only one that changed.
                } else if (editingTableField === 'otherExpenses') {
                  const parsedOther = parseFloat(activeEditText);
                  const updates = {};
                  if (activeEditText !== '' && !isNaN(parsedOther) && parsedOther >= 0) updates.otherExpenses = parsedOther;
                  if (activeEditTextMax.trim()) updates.otherExpensesLabel = activeEditTextMax.trim();
                  if (Object.keys(updates).length > 0) effectiveTableEditValues = { ...tableEditValues, ...updates };
                } else if (editingTableField && activeEditText !== '') {
                  const parsed = parseFloat(activeEditText);
                  if (!isNaN(parsed)) {
                    if (editingTableField === 'motorCost') {
                      effectiveTableEditValues = { ...tableEditValues, motorCost: parsed };
                    } else if (editingTableField === 'smallMotorCost') {
                      effectiveTableEditValues = { ...tableEditValues, smallMotorCost: parsed };
                    } else if (editingTableField === 'honeycombMotorCost') {
                      effectiveTableEditValues = { ...tableEditValues, honeycombMotorCost: parsed };
                    } else if (editingTableField === 'solarCost') {
                      effectiveTableEditValues = { ...tableEditValues, solarCost: parsed };
                    } else if (editingTableField === 'tax') {
                      const taxProblem = taxPercentProblem(parsed);
                      if (taxProblem) { alert(`${taxProblem} Nothing was saved.`); return; }
                      effectiveTableEditValues = { ...tableEditValues, taxRate: parsed / 100 };
                    } else if (editingTableField.startsWith('perWindow-') && parsed >= 0) {
                      const key = editingTableField.replace('perWindow-', '');
                      effectiveTableEditValues = { ...tableEditValues, perWindowPrices: { ...tableEditValues.perWindowPrices, [key]: parsed } };
                    }
                  }
                }

                // ✅ NEW: bakes any pending Qty/Width/Height/Type/Solar edits and
                // room deletions into the rooms this new version actually saves -
                // same merge logic as effectiveRooms above, recomputed here from
                // effectiveTableEditValues so an edit still sitting in the input
                // box (just auto-committed above) is included too.
                // Same builder the screen uses (pending edits, deleted rooms/groups,
                // groups split by the Motor stepper). pruneRooms then strips the
                // temporary tags and returns keyMap: each survivor's price moves with
                // its window to its new position - without it, deleting/adding a group
                // would hand a price to a different window.
                const pruned = pruneRooms(buildEffectiveRooms(rooms, effectiveTableEditValues), () => false);
                const roomsToSave = pruned.rooms;
                const motorOnlyToSave = sanitizeMotorOnlyItems(Array.isArray(effectiveTableEditValues.motorOnlyEdits) ? effectiveTableEditValues.motorOnlyEdits : selectedQuote.motorOnlyItems);
                if (roomsToSave.length === 0 && motorOnlyToSave.length === 0) {
                  alert('A quote needs at least one window or one motor-only item. Undo a delete (reload this quote) or keep at least one.');
                  return;
                }

                const notMade = honeycombRoomProblems(roomsToSave);
                if (notMade.length > 0) {
                  alert(`Nothing saved yet. The supplier doesn't make this:\n\n${notMade.map(p => `• ${p}`).join('\n')}\n\nChange the fabric or the honeycomb type, then save again.`);
                  return;
                }

                const versionNumber = parseVersion(selectedQuote.version);
                // Next number in this quote's whole history: saving from an older
                // v3 while v6 exists makes v7 (it used to make a second v4).
                const newVersionNumber = Math.max(versionNumber + 1, nextVersionInLineage(quotes, quoteLineageId));
                const newVersionString = `v${newVersionNumber}`;

                // ✅ Multi-device conflict guard - reuses the same live check
                // the banner up top already shows, so the warning here always
                // matches what you'd have already seen on screen.
                if (isViewingStaleVersion) {
                  const proceed = window.confirm(`A newer version (v${newestVersionElsewhere}) of this quote already exists - probably saved from another device or browser tab while you were editing this v${versionNumber}.\n\nSaving now will create v${newVersionNumber} from THIS older data, which could lose whatever changed in v${newestVersionElsewhere}.\n\nRecommended: close this without saving, reopen the quote to get the latest version, then redo your edit there.\n\nSave anyway from this older version?`);
                  if (!proceed) return;
                }

                // ✅ FIX #1 (continued): Update quoteName string too - it has the OLD version baked in!
                // e.g. "John-Dallas-Roller-quote-v1" -> "John-Dallas-Roller-quote-v2"
                // The blind-type part follows the rooms being saved (e.g.
                // "Roller+Zebra" -> "Zebra" after "Client chose Zebra").
                const newQuoteName = quoteNameForVersion(selectedQuote, roomsToSave, newVersionString);

                // ✅ FIX #3: Generate unique ID for new version
                const uniqueId = `${selectedQuote.id}-${newVersionString}-${Date.now()}`;

                // ✅ IMPORTANT: Merge with previously saved edits, don't overwrite them!
                // If a prior version already had per-window prices edited, and this save
                // only touches motor cost, we must not lose those earlier per-window edits.
                // ✅ NEW: except keys explicitly cleared just now via "Bulk Assign Fabric"
                // (a stale Min/Max estimate replaced by a newly-assigned exact fabric) -
                // those are deliberately dropped instead of carried forward, so the new
                // version shows the freshly-calculated price instead of the old estimate.
                const clearedPriceKeysNow = effectiveTableEditValues.clearedPriceKeys || new Set();
                const carriedForwardPrices = Object.fromEntries(
                  Object.entries(selectedQuote.editedPrices?.perWindowPrices || {}).filter(([k]) => !clearedPriceKeysNow.has(k))
                );
                const mergedEditedPrices = {
                  perWindowPrices: remapPriceKeys({
                    ...carriedForwardPrices,
                    ...Object.fromEntries(Object.entries(effectiveTableEditValues.perWindowPrices).filter(([, v]) => typeof v === 'number' || isRangeOverride(v)))
                  }, pruned.keyMap),
                  motorCost: typeof effectiveTableEditValues.motorCost === 'number' ? effectiveTableEditValues.motorCost : selectedQuote.editedPrices?.motorCost,
                  smallMotorCost: typeof effectiveTableEditValues.smallMotorCost === 'number' ? effectiveTableEditValues.smallMotorCost : selectedQuote.editedPrices?.smallMotorCost,
                  honeycombMotorCost: typeof effectiveTableEditValues.honeycombMotorCost === 'number' ? effectiveTableEditValues.honeycombMotorCost : selectedQuote.editedPrices?.honeycombMotorCost,
                  solarCost: typeof effectiveTableEditValues.solarCost === 'number' ? effectiveTableEditValues.solarCost : selectedQuote.editedPrices?.solarCost,
                  taxRate: typeof effectiveTableEditValues.taxRate === 'number' ? effectiveTableEditValues.taxRate : selectedQuote.editedPrices?.taxRate,
                  // ✅ NEW: Other Expenses - same carry-forward pattern as
                  // Motor/Solar/Tax above (pending edit from THIS save, else
                  // whatever was already saved on the previous version).
                  otherExpenses: {
                    amount: typeof effectiveTableEditValues.otherExpenses === 'number' ? effectiveTableEditValues.otherExpenses : selectedQuote.editedPrices?.otherExpenses?.amount,
                    label: (typeof effectiveTableEditValues.otherExpensesLabel === 'string' && effectiveTableEditValues.otherExpensesLabel.trim()) ? effectiveTableEditValues.otherExpensesLabel.trim() : selectedQuote.editedPrices?.otherExpenses?.label
                  }
                };

                // Create new version with merged edited prices and any pending
                // structural edits (Qty/Width/Height/Type/Solar/room deletions) baked in
                const newQuote = {
                  ...selectedQuote,
                  id: uniqueId,
                  quoteName: newQuoteName,
                  version: newVersionString,
                  updatedDate: new Date().toISOString(),
                  rooms: roomsToSave,
                  ...(effectiveTableEditValues.hubEdits ? { hub: { included: !!effectiveTableEditValues.hubEdits.included, quantity: parseInt(effectiveTableEditValues.hubEdits.quantity) || 1, price: typeof effectiveTableEditValues.hubEdits.price === 'number' ? effectiveTableEditValues.hubEdits.price : 0 } } : {}),
                  motorOnlyItems: motorOnlyToSave,
                  editedPrices: mergedEditedPrices,
                  hasEditedPrices: true
                };

                // Save as new version to quotes array
                const updatedQuotes = [...quotes, newQuote];
                const syncResult = await updateQuotes(updatedQuotes);

                setSelectedQuote(newQuote);

                // Clear editing mode
                setEditingTableField(null);

                // Reset edit values for next time
                setTableEditValues({ perWindowPrices: {}, motorCost: null, smallMotorCost: null, honeycombMotorCost: null, solarCost: null, taxRate: null, otherExpenses: null, otherExpensesLabel: null, groupEdits: {}, deletedRoomIds: new Set(), deletedGroupKeys: new Set(), addedGroups: {}, hubEdits: null, motorOnlyEdits: null, fabricEdits: {}, clearedPriceKeys: new Set() });
                setActiveEditText('');
                setActiveEditTextMax('');
                setPriceEditMode('fixed');

                // Show success with correct version number
                alert(syncResult.success ? `✅ Success! New version ${newVersionString} created with your edited prices` : syncFailureMessage(syncResult.errors));
                } finally {
                  setIsSavingVersion(false);
                }
              }}
              style={{ width: '100%', padding: '14px', marginBottom: '24px', borderRadius: '8px', background: '#4ade80', color: '#000', border: 'none', cursor: isSavingVersion ? 'default' : 'pointer', fontWeight: 'bold', fontSize: '16px', opacity: isSavingVersion ? 0.6 : 1 }}
            >
              {isSavingVersion ? 'Saving...' : '💾 Save All Changes & Create New Version'}
            </button>
            </>
          )}

          <QuoteActionButtons
            archiveQuoteLineage={archiveQuoteLineage}
            copiedId={copiedId}
            copyText={copyText}
            duplicateQuote={duplicateQuote}
            grandMin={grandMin}
            loadQuoteForEdit={loadQuoteForEdit}
            safeDeleteQuotes={safeDeleteQuotes}
            selectedQuote={selectedQuote}
            setCopiedId={setCopiedId}
            setSelectedQuote={setSelectedQuote}
            toggleOrdered={toggleOrdered}
            quotes={quotes}
            uid={uid}
            hasUnsavedChanges={hasUnsavedChanges}
            confirmLeave={confirmLeave}
          />
        </div>
      </div>
    );
  } catch (error) {
    console.error('Error rendering quote detail:', error);
    return (
      <div style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)', minHeight: '100vh', padding: '32px 16px' }}>
        <div style={{ maxWidth: '600px', margin: '0 auto' }}>
          <button onClick={() => setSelectedQuote(null)} style={{ marginBottom: '24px', padding: '8px 16px', borderRadius: '8px', background: '#b91c1c', color: '#fff', border: 'none', cursor: 'pointer' }}>← Back</button>
          <div style={{ background: '#2a1a1a', border: '1px solid #8b4444', borderRadius: '8px', padding: '24px', color: '#ff6666' }}>
            <p style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '12px' }}>⚠️ Error Loading Quote</p>
            <p style={{ fontSize: '12px', color: '#aaa', marginBottom: '16px' }}>{error.message}</p>
            <p style={{ fontSize: '12px', color: '#666' }}>This may be an old quote format. Try creating a new quote or editing this one.</p>
          </div>
        </div>
      </div>
    );
  }
}
