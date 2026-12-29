import { PRICING_DATA } from '../data/pricingData';
import { cassetteUpgradePerSqm, hasChosenCassette } from './cassette';
import { parseUnits } from './formatters';
import { HONEYCOMB, findHoneycombFabric, looksLikeHoneycombFabric, honeycombPrice, honeycombPrices, honeycombBlindCost } from './honeycomb';
import { ROMAN, ROMAN_EXTRA_PER_SQM, isRomanSeries, isRomanFabricRoom } from './roman';
import { smallMotorClientCost } from './smallMotor';
import { motorKind, motorSupplierCost, honeycombMotorClientCost } from './honeycombMotor';
import { quoteMotorOnlyTotal, motorOnlySupplierTotal } from './motorOnly';

// Width surcharge based on inches
export const getWidthSurcharge = (width, pricing = null) => {
  const p = pricing || { WIDTH_SURCHARGES: { "36-40": 10, "41-55": 20, "56-70": 40, "71-88": 60 } };
  const w = parseUnits(width);
  if (w > 35 && w <= 40) return p.WIDTH_SURCHARGES["36-40"];
  if (w > 40 && w <= 55) return p.WIDTH_SURCHARGES["41-55"];
  if (w > 55 && w <= 70) return p.WIDTH_SURCHARGES["56-70"];
  if (w > 70 && w <= 88) return p.WIDTH_SURCHARGES["71-88"];
  if (w > 88) return 75;
  return 0;
};

// Height surcharge based on inches
export const getHeightSurcharge = (height, pricing = null) => {
  const p = pricing || { HEIGHT_SURCHARGE: 37 };
  const h = parseUnits(height);
  if (h > 90) return p.HEIGHT_SURCHARGE;
  return 0;
};

// ✅ NEW: fabrics that still exist in PRICING_DATA (isFabricValid returns
// true for them - they're real catalog entries) but are out of stock with
// no more orders being taken. Distinct from "invalid" - an invalid fabric
// might be a typo (soft warning, still allowed), a discontinued one is a
// hard block regardless of spelling.
export const DISCONTINUED_FABRICS = ['82032D', '82032E'];

/** Given a comma-separated fabric input (room.fabricInput's own format),
 * returns which of the entered numbers are discontinued - empty array if
 * none. Case-insensitive, same as isFabricValid. */
export const findDiscontinuedFabrics = (fabricInput) => {
  const numbers = (fabricInput || '').split(',').map(f => f.trim().toUpperCase()).filter(f => f);
  return numbers.filter(n => DISCONTINUED_FABRICS.includes(n));
};

// Check if fabric is valid
export const isFabricValid = (fabricNum, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const searchNum = (fabricNum || '').toUpperCase();

  for (const type of Object.keys(data)) {
    const fabric = data[type].find(f => (f.number || '').toUpperCase() === searchNum);
    if (fabric) return true;
  }
  // A price list saved on a quote before honeycomb existed doesn't have it.
  return !!findHoneycombFabric(searchNum);
};

// Plain edit-distance between two strings - used only by
// findClosestFabricMatch below, kept local since nothing else needs it.
const levenshteinDistance = (a, b) => {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
};

/** Suggests the closest real catalog fabric number for an unrecognized
 * input - e.g. "82096K" (typo) -> "82086K" (real). Returns null if the
 * input is already valid, blank, or nothing in the catalog is close
 * enough. The distance budget is deliberately tight (at most 2 edits, and
 * never more than a third of the input's own length) so a genuinely new
 * fabric number that just isn't in the catalog yet never gets a wild,
 * misleading guess - this only catches near-misses, not "closest of
 * whatever exists" for something totally different. */
export const findClosestFabricMatch = (fabricNum, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const searchNum = (fabricNum || '').trim().toUpperCase();
  if (!searchNum || isFabricValid(searchNum, data)) return null;

  let best = null;
  let bestDistance = Infinity;
  Object.keys(data).forEach(type => {
    (data[type] || []).forEach(fabric => {
      const candidate = (fabric.number || '').toUpperCase();
      if (!candidate) return;
      const distance = levenshteinDistance(searchNum, candidate);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    });
  });

  const maxAllowed = Math.min(2, Math.floor(searchNum.length / 3));
  return best && bestDistance <= maxAllowed ? best : null;
};

// Get price for specific fabric
export const getFabricPrice = (fabricNum, blindType, cordless, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const searchNum = (fabricNum || '').toUpperCase();
  
  for (const type of Object.keys(data)) {
    if (type === HONEYCOMB) continue; // priced by honeycombPrice (needs the window's type)
    const fabric = data[type].find(f => (f.number || '').toUpperCase() === searchNum);
    if (fabric) {
      if (type === 'Bamboo') {
        if (blindType === 'Bamboo (Roller)' && fabric.roller_manual) {
          return fabric.roller_manual;
        } else if (blindType === 'Bamboo (Roman)' && fabric.roman_manual) {
          return fabric.roman_manual;
        }
      } else {
        return cordless ? fabric.cordless : fabric.manual;
      }
    }
  }
  return 0;
};

// Get max price for blind type
export const getMaxPriceForBlindType = (blindType, cordless, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  let maxPrice = 0;
  
  Object.keys(data).forEach(type => {
    // Honeycomb never sets the fallback price of a roller, zebra... blind.
    if (type !== HONEYCOMB && Array.isArray(data[type])) {
      data[type].forEach(fabric => {
        if (type === 'Bamboo') {
          if (blindType === 'Bamboo (Roller)' && fabric.roller_manual) {
            maxPrice = Math.max(maxPrice, fabric.roller_manual);
          } else if (blindType === 'Bamboo (Roman)' && fabric.roman_manual) {
            maxPrice = Math.max(maxPrice, fabric.roman_manual);
          }
        } else {
          const price = cordless ? fabric.cordless : fabric.manual;
          if (price) maxPrice = Math.max(maxPrice, price);
        }
      });
    }
  });
  
  return maxPrice > 0 ? maxPrice : 20.38;
};

// Calculate cost for a window group
// When a room has NO exact fabric yet, its price is an estimate range. The
// callers hand over the room's selected blind types (e.g. ['Roller','Zebra']),
// which only quotes saved with ESTIMATE_BY_BLIND_TYPE use (see
// calculateGroupCost). Once a fabric is set, the single detected type is passed
// as before.
//
// Honeycomb (2026-12-24) is only priced as a honeycomb when the ROOM is one
// (its blindTypes, set whenever a fabric or type is applied). A quote saved
// before honeycomb was in the app that has a 93xxx number typed in it is still a
// "Roller" room, so it keeps the price it was saved with.
//
// A Roman made from a roller fabric (utils/roman.js) is passed on as
// ROMAN_FROM_ROLLER, never as plain 'Roman': an old quote can have 'Roman' next
// to a fabric that was priced as a Roller.
const ROMAN_FROM_ROLLER = 'Roman (roller fabric)';

export const estimateBlindTypes = (room, fabricNumbers, actualBlindType) => {
  const roomTypes = Array.isArray(room?.blindTypes) ? room.blindTypes : [];
  if (fabricNumbers.length === 0) return roomTypes.length > 0 ? roomTypes : actualBlindType;
  if (isRomanFabricRoom(room)) return ROMAN_FROM_ROLLER;
  if (roomTypes.includes(HONEYCOMB)) return [...new Set([actualBlindType, ...roomTypes])];
  return actualBlindType === HONEYCOMB ? (roomTypes[0] || 'Roller') : actualBlindType;
};

// Every fabric price for one selected blind type (manual or cordless; Bamboo
// has separate roller/roman columns). Unknown type -> [].
// romanPrice (new quotes): a Roman estimate spans the fabrics that can be made
// as a Roman, at their real Roman price. Without it (quotes saved before
// 2026-12-29) it reads the old Roman list, so their estimate never changes.
const pricesForBlindType = (fabricData, blindType, cordless, romanPrice = null) => {
  const out = [];
  if (blindType === ROMAN && romanPrice) {
    return pricesForBlindType({ Roller: (fabricData.Roller || []).filter(f => isRomanSeries(f.number)) }, 'Roller', cordless).map(romanPrice);
  }
  if (blindType === 'Bamboo (Roller)' || blindType === 'Bamboo (Roman)') {
    const key = blindType === 'Bamboo (Roller)' ? 'roller_manual' : 'roman_manual';
    (fabricData.Bamboo || []).forEach(f => { if (f[key]) out.push(f[key]); });
  } else if (Array.isArray(fabricData[blindType])) {
    fabricData[blindType].forEach(f => {
      const price = cordless ? f.cordless : f.manual;
      if (price) out.push(price);
    });
  }
  return out;
};

// Cost of a window that is a honeycomb, or is choosing between honeycomb and
// another type. A honeycomb has its own price list, minimum area and wide-blind
// rule (utils/honeycomb.js) and no cassette or fabric wrap; freight and misc
// are the same as every other blind.
const honeycombGroupCost = (group, fabricNumbers, blindTypes, { fabricData, cordless, width, height, quantity, perWindow, otherCost, romanPrice }) => {
  const honeyCost = price => (honeycombBlindCost(width, height, price) + perWindow) * quantity;
  const costs = [];
  if (fabricNumbers.length === 0) {
    blindTypes.forEach(bt => {
      if (bt === HONEYCOMB) honeycombPrices(group).forEach(p => costs.push(honeyCost(p)));
      else pricesForBlindType(fabricData, bt, cordless, romanPrice).forEach(p => costs.push(otherCost(p)));
    });
    return { minCost: Math.min(...costs), maxCost: Math.max(...costs), isRange: true };
  }
  const otherType = blindTypes.find(bt => bt !== HONEYCOMB);
  fabricNumbers.forEach(num => {
    // An unknown number is a honeycomb unless the room also has another type.
    if (looksLikeHoneycombFabric(num) || !otherType) costs.push(honeyCost(honeycombPrice(num, group)));
    else costs.push(otherCost(getFabricPrice(num, otherType, cordless, fabricData) || getMaxPriceForBlindType(otherType, cordless, fabricData)));
  });
  return { minCost: Math.min(...costs), maxCost: Math.max(...costs), isRange: costs.length > 1 };
};

export const calculateGroupCost = (group, fabricNumbers, blindTypeArg, pricing = null) => {
  const p = pricing || {};
  // blindTypeArg is a string, or (no-fabric rooms) the array of selected types.
  const selectedBlindTypes = Array.isArray(blindTypeArg) ? blindTypeArg : [blindTypeArg];
  const blindType = selectedBlindTypes[0];
  const fabricData = p.PRICING_DATA || PRICING_DATA;
  const miscExpense = typeof p.MISC_EXPENSE === 'number' ? p.MISC_EXPENSE : 4.50;
  const shippingCost = typeof p.SHIPPING_COST === 'number' ? p.SHIPPING_COST : 42;
  const fabricWrapCost = 2;
  
  const width = parseUnits(group.width);
  const height = parseUnits(group.height);
  const quantity = parseInt(group.quantity) || 1;
  const cordless = group.controlType === 'Cordless';
  
  const area = Math.max(1.5, (width * height) / 1550);
  // V3 / S3 PLUS cassettes cost the supplier extra per sq m (cassette.js).
  // Folded in here so every cost formula below - and everything built on
  // calculateGroupCost (totals, supplier cost, options, statistics) - gets it.
  const fabricWrapTotal = area * fabricWrapCost + area * cassetteUpgradePerSqm(group, p);
  
  // Roman: the roller price + $4 per sq m. A Roman's Standard cassette costs
  // nothing at any height, so the tall window's S3 PLUS charge comes off again.
  const romanExtra = (typeof p.ROMAN_EXTRA_PER_SQM === 'number' ? p.ROMAN_EXTRA_PER_SQM : ROMAN_EXTRA_PER_SQM)
    - (hasChosenCassette(group) ? 0 : cassetteUpgradePerSqm(group, p));
  const romanPrice = rollerPrice => rollerPrice + romanExtra;
  const romanEstimate = p.ROMAN_ESTIMATE_FROM_ROLLER === true ? romanPrice : null;

  if (selectedBlindTypes.includes(HONEYCOMB)) {
    return honeycombGroupCost(group, fabricNumbers, selectedBlindTypes, {
      fabricData, cordless, width, height, quantity,
      perWindow: miscExpense + shippingCost,
      romanPrice: romanEstimate,
      otherCost: price => (area * price + miscExpense + shippingCost + fabricWrapTotal) * quantity
    });
  }

  if (fabricNumbers.length === 0) {
    // ✅ FIX: with no exact fabric the estimate used to span EVERY fabric
    // category (Roller + Zebra + Roman + Bamboo), so ticking "Roller" or "Zebra"
    // changed nothing - both gave the identical range. Quotes saved with
    // ESTIMATE_BY_BLIND_TYPE now span only the selected blind type(s). Quotes
    // saved before that flag existed keep the old range exactly, so a quote that
    // may already have been sent never changes price when it is reopened.
    let allPrices = [];
    if (p.ESTIMATE_BY_BLIND_TYPE === true) {
      selectedBlindTypes.forEach(bt => { allPrices = allPrices.concat(pricesForBlindType(fabricData, bt, cordless, romanEstimate)); });
    }
    if (allPrices.length === 0) Object.keys(fabricData).forEach(type => {
      if (type !== HONEYCOMB && Array.isArray(fabricData[type])) {
        fabricData[type].forEach(fabric => {
          if (type === 'Bamboo') {
            if (blindType === 'Bamboo (Roller)' && fabric.roller_manual) {
              allPrices.push(fabric.roller_manual);
            } else if (blindType === 'Bamboo (Roman)' && fabric.roman_manual) {
              allPrices.push(fabric.roman_manual);
            }
          } else {
            const price = cordless ? fabric.cordless : fabric.manual;
            if (price) allPrices.push(price);
          }
        });
      }
    });
    
    if (allPrices.length === 0) {
      return {
        minCost: (area * 14.92 + miscExpense + shippingCost + fabricWrapTotal) * quantity,
        maxCost: (area * 20.38 + miscExpense + shippingCost + fabricWrapTotal) * quantity,
        isRange: true
      };
    }
    
    const minPrice = Math.min(...allPrices);
    const maxPrice = Math.max(...allPrices);
    
    return {
      minCost: (area * minPrice + miscExpense + shippingCost + fabricWrapTotal) * quantity,
      maxCost: (area * maxPrice + miscExpense + shippingCost + fabricWrapTotal) * quantity,
      isRange: true
    };
  } else {
    const maxPrice = getMaxPriceForBlindType(blindType, cordless, fabricData);
    
    const costs = fabricNumbers.map(fabricNum => {
      const price = getFabricPrice(fabricNum, blindType, cordless, fabricData);
      const listPrice = price > 0 ? price : maxPrice;
      const effectivePrice = blindType === ROMAN_FROM_ROLLER ? romanPrice(listPrice) : listPrice;
      return (area * effectivePrice + miscExpense + shippingCost + fabricWrapTotal) * quantity;
    }).filter(c => c !== null);
    
    if (costs.length === 0) {
      return {
        minCost: (area * maxPrice + miscExpense + shippingCost + fabricWrapTotal) * quantity,
        maxCost: (area * maxPrice + miscExpense + shippingCost + fabricWrapTotal) * quantity,
        isRange: false
      };
    }
    
    return {
      minCost: Math.min(...costs),
      maxCost: Math.max(...costs),
      isRange: costs.length > 1
    };
  }
};

// Calculate quote for a window group
export const calculateGroupQuote = (group, fabricNumbers, blindType, totalMotorizedInRoom, pricing = null) => {
  const p = pricing || {
    PROFIT_PER_WINDOW: 60,
    MOTOR_COST_CLIENT: 80,
    MOTOR_COST_SUPPLIER: 50,
    SOLAR_COST_CLIENT: 40,
    SOLAR_COST_SUPPLIER: 22,
    REMOTE_6CH: 7,
    REMOTE_16CH: 10,
    MISC_EXPENSE: 4.50,
    SHIPPING_COST: 42,
    // ✅ BUGFIX: these two were missing. getWidthSurcharge/getHeightSurcharge
    // each have their own independent default fallback for these values, but
    // that fallback only triggers when the pricing argument passed to THEM is
    // itself null/undefined. Since this object is truthy and gets passed
    // straight through as that argument, their fallbacks never ran - so any
    // quote with no pricing snapshot (pricing=null, e.g. legacy quotes from
    // before that feature existed) crashed the moment a window's width
    // exceeded 35in, which is nearly every real quote. Values here match
    // getWidthSurcharge/getHeightSurcharge's own fallbacks exactly.
    WIDTH_SURCHARGES: { "36-40": 10, "41-55": 20, "56-70": 40, "71-88": 60 },
    HEIGHT_SURCHARGE: 37,
    PRICING_DATA: PRICING_DATA
  };
  
  const cost = calculateGroupCost(group, fabricNumbers, blindType, p);
  const quantity = parseInt(group.quantity) || 1;
  let profitPerWindow = p.PROFIT_PER_WINDOW;
  
  const widthSurcharge = getWidthSurcharge(group.width, p);
  const heightSurcharge = getHeightSurcharge(group.height, p);
  const calculatedSurcharge = widthSurcharge + heightSurcharge;
  // ✅ BUGFIX: was `group.surchargeOverride !== null`, which treats `undefined`
  // as "yes there's an override" (undefined !== null is true in JS!) and then
  // uses `undefined` as the surcharge value - cascading to NaN, silently
  // reduced to $0 for that window by the isNaN safety net below. Reachable
  // for any quote saved before surchargeOverride existed as a field, or any
  // group object missing the key. loadQuoteForEdit already defensively
  // normalizes this when editing, but viewing a quote reads rooms directly
  // and skips that normalization - so the fix belongs here, at the source.
  const surchargePerWindow = typeof group.surchargeOverride === 'number' ? group.surchargeOverride : calculatedSurcharge;
  
  if (group.controlType === 'Motor') {
    const remoteType = totalMotorizedInRoom > 6 ? p.REMOTE_16CH : p.REMOTE_6CH;
    // Small motors and honeycomb motors have their own client price and supplier
    // cost (utils/smallMotor.js, utils/honeycombMotor.js).
    const motorRoom = { blindTypes: [].concat(blindType), fabricInput: fabricNumbers.join(',') };
    const motorClientCost = {
      honeycomb: honeycombMotorClientCost(p, null), small: smallMotorClientCost(p, null), regular: p.MOTOR_COST_CLIENT
    }[motorKind(motorRoom, group)];
    const motorMargin = motorClientCost - motorSupplierCost(motorRoom, group, p);
    profitPerWindow += motorMargin - (remoteType / totalMotorizedInRoom);
  }
  
  if (group.solar) {
    profitPerWindow += p.SOLAR_COST_CLIENT - p.SOLAR_COST_SUPPLIER;
  }
  
  // ✅ BUGFIX: baseProfitPerWindow previously included solar markup, so the
  // per-window price shown in the table had solar baked in with no way to
  // edit it separately - editing a window's price silently swallowed the
  // solar amount too. Motor was already excluded from baseProfitPerWindow
  // for exactly this reason; solar now gets the same treatment. Grand Total
  // (which uses profitPerWindow, not baseProfitPerWindow) is unaffected -
  // solar is still fully counted there, just via its own line instead of
  // being hidden inside the per-window number.
  let baseProfitPerWindow = p.PROFIT_PER_WINDOW;
  const baseMinQuote = cost.minCost + (baseProfitPerWindow * quantity) + (surchargePerWindow * quantity);
  const baseMaxQuote = cost.maxCost + (baseProfitPerWindow * quantity) + (surchargePerWindow * quantity);
  const safeBaseMinQuote = isNaN(baseMinQuote) ? 0 : baseMinQuote;
  const safeBaseMaxQuote = isNaN(baseMaxQuote) ? 0 : baseMaxQuote;
  
  const minQuote = cost.minCost + (profitPerWindow * quantity) + (surchargePerWindow * quantity);
  const maxQuote = cost.maxCost + (profitPerWindow * quantity) + (surchargePerWindow * quantity);
  
  const safeMinQuote = isNaN(minQuote) ? 0 : minQuote;
  const safeMaxQuote = isNaN(maxQuote) ? 0 : maxQuote;
  
  return {
    minQuote: safeMinQuote,
    maxQuote: safeMaxQuote,
    minCost: isNaN(cost.minCost) ? 0 : cost.minCost,
    maxCost: isNaN(cost.maxCost) ? 0 : cost.maxCost,
    profit: isNaN((profitPerWindow + surchargePerWindow) * quantity) ? 0 : (profitPerWindow + surchargePerWindow) * quantity,
    isRange: cost.isRange,
    widthSurcharge: widthSurcharge,
    heightSurcharge: heightSurcharge,
    calculatedSurcharge: calculatedSurcharge,
    actualSurcharge: surchargePerWindow,
    isOverridden: typeof group.surchargeOverride === 'number',
    baseMinQuote: safeBaseMinQuote,
    baseMaxQuote: safeBaseMaxQuote
  };
};

// Determine blind type from fabric
export const getBlindTypeFromFabric = (fabricNum, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const searchNum = (fabricNum || '').toUpperCase();
  
  for (const type of Object.keys(data)) {
    const fabric = data[type].find(f => (f.number || '').toUpperCase() === searchNum);
    if (fabric) return type;
  }
  return findHoneycombFabric(searchNum) ? HONEYCOMB : null;
};

// Get blind types from fabrics
export const getBlindTypesFromFabrics = (rooms, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const blindTypesSet = new Set();
  
  rooms.forEach(room => {
    if (isRomanFabricRoom(room)) { blindTypesSet.add(ROMAN); return; }
    const fabricNumbers = room.fabricInput.split(',').map(f => f.trim()).filter(f => f);
    fabricNumbers.forEach(fabricNum => {
      const blindType = getBlindTypeFromFabric(fabricNum, data);
      if (blindType) {
        blindTypesSet.add(blindType);
      }
    });
  });
  
  return Array.from(blindTypesSet);
};

// Get quote name prefix
export const getQuoteNamePrefix = (rooms, fabricData = null) => {
  const fabricBlindTypes = getBlindTypesFromFabrics(rooms, fabricData);
  
  if (fabricBlindTypes.length === 0) {
    // No exact fabric yet: name the quote after every blind type still on the
    // table (e.g. "Roller+Zebra"), not just the first - a quote still deciding
    // between two types shouldn't be labelled as if it were only one.
    const offered = [];
    rooms.forEach(r => (r.blindTypes || []).forEach(t => { if (!offered.includes(t)) offered.push(t); }));
    return offered.length > 0 ? offered.join('+') : 'Roller';
  } else if (fabricBlindTypes.length === 1) {
    return fabricBlindTypes[0];
  } else {
    return 'multiple-fabric';
  }
};

// Auto-detect blind types from fabric input
export const autoDetectBlindTypes = (fabricInput, fabricData = null) => {
  const data = fabricData || PRICING_DATA;
  const fabricNumbers = fabricInput.split(',').map(f => f.trim()).filter(f => f);
  const detectedTypes = new Set();
  
  fabricNumbers.forEach(fabricNum => {
    const blindType = getBlindTypeFromFabric(fabricNum, data);
    if (blindType) {
      detectedTypes.add(blindType);
    } else if (looksLikeHoneycombFabric(fabricNum)) {
      detectedTypes.add(HONEYCOMB); // a 93xxx number not on the list yet
    }
  });
  
  return detectedTypes.size > 0 ? Array.from(detectedTypes) : ['Roller'];
};

// ✅ NEW (Order Analysis): reusable, non-JSX version of the same supplier-cost-
// breakdown + profit math already used inline in App.js's Pricing Comparison
// panel (renderQuoteDetail) - same formulas, same field names, kept in sync
// deliberately so the two can never drift apart. Remote cost is split out
// from Motor here (the Pricing Comparison panel bundles them into one
// "Motor Cost" figure) since Order Analysis tracks them as separate line
// items to compare against the supplier's actual invoice.
// ✅ NEW: Hub is a quote-level charge (one smart-home hub can cover many
// motorized windows, unlike Motor/Solar which are per-window) - not part of
// calculateGroupQuote's per-window math at all. quantity*price, or 0 if Hub
// isn't included on this quote. A price of exactly 0 means "complimentary"
// (included but not charged) - callers that display this should check for
// that explicitly rather than just hiding a $0 row.
// How many motorized WINDOWS a room has (a group of 3 counts 3). One remote
// per room is shared by them. This used to count window GROUPS, so a room with
// one group of 6 motorized windows was costed 6 remotes in the internal
// profit figures (Pricing Comparison, Statistics, Order Analysis) - 2026-12-16.
// Client prices never used it (they exclude motor/remote).
export const motorizedWindowsInRoom = (room) => (room?.windowGroups || [])
  .filter(w => w.controlType === 'Motor')
  .reduce((n, w) => n + (parseInt(w.quantity) || 1), 0);

export const getHubTotal = (quote) => {
  const hub = quote?.hub;
  if (!hub || !hub.included) return 0;
  const qty = parseInt(hub.quantity) || 1;
  const price = typeof hub.price === 'number' ? hub.price : 0;
  return qty * price;
};

export const computeQuoteFinancials = (quote) => {
  const rooms = quote.rooms || [];
  const storedPricing = quote.pricing || null;
  const fabricData = storedPricing?.PRICING_DATA || PRICING_DATA;
  const isRangeOverride = (v) => v !== null && typeof v === 'object' && typeof v.min === 'number' && typeof v.max === 'number';

  let totalMin = 0, totalMax = 0;
  let fabricCost = 0, shippingCost = 0, motorSupplierTotal = 0, remoteSupplierCost = 0, solarSupplierCost = 0;
  let motorCount = 0, smallMotorCount = 0, honeycombMotorCount = 0, solarCount = 0;

  rooms.forEach(room => {
    const fabricNumbers = (room.fabricInput || '').split(',').map(f => f.trim()).filter(f => f);
    let actualBlindType = (room.blindTypes || ['Roller'])[0];
    if (fabricNumbers.length > 0) {
      for (const fabricNum of fabricNumbers) {
        const detectedType = getBlindTypeFromFabric(fabricNum, fabricData);
        if (detectedType) { actualBlindType = detectedType; break; }
      }
    }

    const motorizedCount = motorizedWindowsInRoom(room);

    room.windowGroups.forEach((group, groupIdx) => {
      const qty = parseInt(group.quantity) || 0;
      const kind = motorKind(room, group);
      if (kind === 'honeycomb') honeycombMotorCount += qty;
      else if (kind === 'small') smallMotorCount += qty;
      else if (kind === 'regular') motorCount += qty;
      if (group.solar) solarCount += qty;

      const q = calculateGroupQuote(group, fabricNumbers, estimateBlindTypes(room, fabricNumbers, actualBlindType), motorizedCount, storedPricing);
      if (isNaN(q.minQuote) || isNaN(q.maxQuote)) return;

      const quantityForCost = parseInt(group.quantity) || 1;
      const avgGroupCost = (q.minCost + q.maxCost) / 2;
      const shippingForGroup = (storedPricing?.SHIPPING_COST ?? 42) * quantityForCost;
      shippingCost += shippingForGroup;
      fabricCost += (avgGroupCost - shippingForGroup);
      if (group.controlType === 'Motor') {
        const remoteType = motorizedCount > 6 ? (storedPricing?.REMOTE_16CH ?? 10) : (storedPricing?.REMOTE_6CH ?? 7);
        motorSupplierTotal += motorSupplierCost(room, group, storedPricing) * quantityForCost;
        remoteSupplierCost += (remoteType / motorizedCount) * quantityForCost;
      }
      if (group.solar) {
        solarSupplierCost += (storedPricing?.SOLAR_COST_SUPPLIER ?? 22) * quantityForCost;
      }

      const priceKey = `${room.id}_${groupIdx}`;
      const savedPrice = quote.editedPrices?.perWindowPrices?.[priceKey];
      const quantity = parseInt(group.quantity) || 1;
      if (typeof savedPrice === 'number' || isRangeOverride(savedPrice)) {
        if (isRangeOverride(savedPrice)) {
          totalMin += savedPrice.min * quantity;
          totalMax += savedPrice.max * quantity;
        } else {
          const overrideTotal = savedPrice * quantity;
          totalMin += overrideTotal;
          totalMax += overrideTotal;
        }
      } else {
        totalMin += q.baseMinQuote;
        totalMax += q.baseMaxQuote;
      }
    });
  });

  const defaultMotorCostClient = storedPricing?.MOTOR_COST_CLIENT || 80;
  const effectiveMotorCost = typeof quote.editedPrices?.motorCost === 'number' ? quote.editedPrices.motorCost : defaultMotorCostClient;
  const defaultSolarCostClient = storedPricing?.SOLAR_COST_CLIENT || 40;
  const effectiveSolarCost = typeof quote.editedPrices?.solarCost === 'number' ? quote.editedPrices.solarCost : defaultSolarCostClient;
  // Regular, small and honeycomb (dual) motors are separate lines, each at its own price.
  const motorGrandTotal = motorCount * effectiveMotorCost + smallMotorCount * smallMotorClientCost(storedPricing, quote.editedPrices)
    + honeycombMotorCount * honeycombMotorClientCost(storedPricing, quote.editedPrices);
  const solarGrandTotal = solarCount * effectiveSolarCost;
  // Hub has no known supplier-cost figure (unlike Motor/Solar), so it's only
  // added to revenue/profit, never to appGeneratedCosts - fabricating a
  // supplier cost would be worse than omitting one.
  const hubTotal = getHubTotal(quote);
  // Motor-only items (no blinds): charged qty x price; their supplier cost
  // (assumed, see motorOnly.js) goes in with the other motor costs.
  const motorOnlyTotal = quoteMotorOnlyTotal(quote);
  motorSupplierTotal += motorOnlySupplierTotal(quote.motorOnlyItems, storedPricing);

  const appGeneratedCosts = {
    fabric: fabricCost,
    shipping: shippingCost,
    motor: motorSupplierTotal,
    remote: remoteSupplierCost,
    solar: solarSupplierCost,
    total: fabricCost + shippingCost + motorSupplierTotal + remoteSupplierCost + solarSupplierCost
  };

  return {
    appGeneratedCosts,
    // Revenue actually charged to the client (window + motor + solar + hub,
    // no tax) - uses the MIN side of any still-ranged pricing, matching how
    // the rest of the app treats an un-resolved range as its conservative
    // low end.
    revenueSubtotal: totalMin + motorGrandTotal + solarGrandTotal + hubTotal + motorOnlyTotal,
    revenueSubtotalMax: totalMax + motorGrandTotal + solarGrandTotal + hubTotal + motorOnlyTotal,
    appEstimatedProfit: (totalMin + motorGrandTotal + solarGrandTotal + hubTotal + motorOnlyTotal) - appGeneratedCosts.total,
    motorCount,
    smallMotorCount,
    honeycombMotorCount,
    solarCount,
    hubTotal,
    motorOnlyTotal
  };
};

// Get next version number
// ✅ DEFENSIVE: quotes defaults to [] so a missing argument can never crash quote creation.
// Also parses versions safely (strips any non-digits) and ignores unparseable ones.
// getNextVersion moved to utils/quoteLineage.js (getNextVersionNumber): the
// next version follows the quote's lineage, not just its client name.

// ---- "Roller vs Zebra" options: per-blind-type pricing for undecided rooms ----

const isRangeOverrideValue = (v) => v !== null && typeof v === 'object' && typeof v.min === 'number' && typeof v.max === 'number';

/**
 * A room is an "option room" when the client hasn't picked a fabric yet AND
 * more than one blind type is still on the table (e.g. Roller + Zebra).
 */
export const isOptionRoom = (room) => {
  const hasFabric = (room.fabricInput || '').split(',').some(f => f.trim());
  return !hasFabric && Array.isArray(room.blindTypes) && new Set(room.blindTypes).size > 1;
};

/**
 * For quotes with undecided blind types, prices the SAME windows once per
 * option so the client can compare (all Roller vs all Zebra) before choosing.
 * Only quotes saved with ESTIMATE_BY_BLIND_TYPE take part - older quotes'
 * estimates ignore the blind type, so a per-type comparison would contradict
 * the numbers they already show. Returns null when there is nothing to compare.
 *
 * Mirrors the quote screen's totals exactly: a manual per-window price
 * (getOverride(priceKey) -> number | {min,max} | null) applies whatever the type
 * (so it adds no difference between options); otherwise the window uses
 * baseMinQuote/baseMaxQuote for that type. Rooms that offer the type use it;
 * every other room (single type, or exact fabric) is priced as normal in all
 * options - which is also what "client chose X" leaves behind.
 *
 * Motor/solar/hub/tax/other expenses are the same for every option - see
 * optionGrandTotals - with one exception: a motor on a Top to Bottom / Day &
 * Night honeycomb costs more than on any other blind. The quote's motor lines
 * charge an undecided window as honeycomb, so byType[t].notHoneycombMotors
 * counts the windows that would go back to the usual motor under option t.
 */
export const estimateOptionTotals = (rooms, getOverride, storedPricing) => {
  if (!storedPricing || storedPricing.ESTIMATE_BY_BLIND_TYPE !== true) return null;
  const fabricData = storedPricing.PRICING_DATA || PRICING_DATA;
  const optionRooms = (rooms || []).filter(isOptionRoom);
  if (optionRooms.length === 0) return null;

  const types = [];
  optionRooms.forEach(r => r.blindTypes.forEach(t => { if (!types.includes(t)) types.push(t); }));

  const byType = {};
  const perGroup = {};
  types.forEach(t => { byType[t] = { windowMin: 0, windowMax: 0 }; });

  rooms.forEach(room => {
    const fabricNumbers = (room.fabricInput || '').split(',').map(f => f.trim()).filter(f => f);
    let actualBlindType = (room.blindTypes || ['Roller'])[0];
    for (const fabricNum of fabricNumbers) {
      const detected = getBlindTypeFromFabric(fabricNum, fabricData);
      if (detected) { actualBlindType = detected; break; }
    }
    const motorizedCount = motorizedWindowsInRoom(room);
    const roomIsOption = isOptionRoom(room);

    room.windowGroups.forEach((group, groupIdx) => {
      // _key: stable price key set by the quote screen while edits are pending (saved
      // quotes have no tag, so the position is used).
      const priceKey = group._key || `${room.id}_${groupIdx}`;
      const quantity = parseInt(group.quantity) || 1;
      const override = getOverride ? getOverride(priceKey) : null;
      const hasOverride = typeof override === 'number' || isRangeOverrideValue(override);

      const windowFor = (blindTypeArg) => {
        if (hasOverride) {
          return isRangeOverrideValue(override)
            ? { min: override.min * quantity, max: override.max * quantity }
            : { min: override * quantity, max: override * quantity };
        }
        const q = calculateGroupQuote(group, fabricNumbers, blindTypeArg, motorizedCount, storedPricing);
        return { min: q.baseMinQuote, max: q.baseMaxQuote };
      };

      types.forEach(t => {
        const w = roomIsOption && room.blindTypes.includes(t)
          ? windowFor([t])
          : windowFor(estimateBlindTypes(room, fabricNumbers, actualBlindType));
        if (roomIsOption && room.blindTypes.includes(t) && t !== HONEYCOMB && motorKind(room, group) === 'honeycomb') {
          const back = byType[t].notHoneycombMotors = byType[t].notHoneycombMotors || { regular: 0, small: 0 };
          back[motorKind({ blindTypes: [t] }, group)] += parseInt(group.quantity) || 0;
        }
        byType[t].windowMin += w.min;
        byType[t].windowMax += w.max;
        if (roomIsOption && room.blindTypes.includes(t) && !hasOverride) {
          (perGroup[priceKey] = perGroup[priceKey] || []).push({ type: t, perMin: w.min / quantity, perMax: w.max / quantity });
        }
      });
    });
  });

  return { types, byType, perGroup, optionRoomIds: optionRooms.map(r => r.id) };
};

/**
 * Adds the parts that are identical for every option (motor, solar, hub, tax,
 * other expenses) onto each option's window total, in the same order the quote
 * screen does: tax applies to windows + motor + solar + hub; other expenses go
 * on after tax. motorPrices ({ regular, small, honeycomb }, each) is needed for
 * the honeycomb motor difference described above.
 */
export const optionGrandTotals = (options, { motorGrandTotal = 0, smallMotorGrandTotal = 0, honeycombMotorGrandTotal = 0, motorPrices = null, solarGrandTotal = 0, hubTotal = 0, motorOnlyTotal = 0, taxRate = 0, otherExpenses = 0 }) => {
  const out = {};
  options.types.forEach(t => {
    const back = options.byType[t].notHoneycombMotors;
    const motorDifference = back && motorPrices
      ? back.regular * (motorPrices.regular - motorPrices.honeycomb) + back.small * (motorPrices.small - motorPrices.honeycomb)
      : 0;
    const addOns = motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + motorDifference + solarGrandTotal + hubTotal + motorOnlyTotal;
    const subtotalMin = options.byType[t].windowMin + addOns;
    const subtotalMax = options.byType[t].windowMax + addOns;
    out[t] = {
      subtotalMin, subtotalMax,
      grandMin: subtotalMin * (1 + taxRate) + otherExpenses,
      grandMax: subtotalMax * (1 + taxRate) + otherExpenses
    };
  });
  return out;
};
