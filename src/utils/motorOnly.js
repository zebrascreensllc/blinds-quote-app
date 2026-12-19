// ============================================================================
// Motor-only orders (owner's request, 2026-12-10): selling motors with NO
// blinds - e.g. motorizing a client's existing blinds. Three kinds, each with
// a default client price the owner can change per item:
//   Small motor        $65  (client paperwork: "Motor with remote")
//   Zigbee motor       $85  (client paperwork: "Smart motor")
//   Motor + cordless  $120
//
// Quote: `quote.motorOnlyItems` = [{ id, kind, quantity, price, location }].
// Each item keeps its OWN price (set when it was added, editable on the quote
// form and on the quote screen), so changing a default later never changes a
// saved quote. Quotes saved before this have no motorOnlyItems = nothing
// changes for them. The total (qty x price) is a quote-level charge like the
// hub: added to the taxable subtotal, never part of the per-window math, and
// never counted in the "Motor N cost total" lines (those are motors ON blinds).
//
// Supplier sheet: one row per motor, `row.motorOnly = kind`, `row.motor` = the
// supplier's motor type. No width/height/fabric/cassette/mount needed; it still
// needs a remote group (or "No remote") like any motor.
//
// No imports at all, so pricing, the quote screens, the invoice AND
// measurementUtils (which must stay independent of pricing) can share it.
// ============================================================================

export const MOTOR_ONLY_KINDS = [
  { kind: 'small', label: 'Small motor', clientLabel: 'Motor with remote', sheetType: 'Small motor', defaultPrice: 65 },
  { kind: 'zigbee', label: 'Zigbee motor', clientLabel: 'Smart motor', sheetType: 'motor-Zigbee', defaultPrice: 85 },
  { kind: 'cordless', label: 'Motor + cordless', clientLabel: 'Motor + cordless', sheetType: 'Motor + cordless', defaultPrice: 120 }
];
export const DEFAULT_MOTOR_ONLY_KIND = 'zigbee';
// What the supplier sheet / invoice call these rows in their Blind Type column.
export const MOTOR_ONLY_BLIND_TYPE = 'Motor only';
// Default prices, also stored in each new quote's pricing snapshot.
export const DEFAULT_MOTOR_ONLY_PRICES = Object.fromEntries(MOTOR_ONLY_KINDS.map(k => [k.kind, k.defaultPrice]));

export const motorOnlyKindInfo = (kind) => MOTOR_ONLY_KINDS.find(k => k.kind === kind) || null;
export const isMotorOnlyKind = (kind) => !!motorOnlyKindInfo(kind);
export const motorOnlyLabel = (kind) => (motorOnlyKindInfo(kind) || {}).label || 'Motor';
export const motorOnlyClientLabel = (kind) => (motorOnlyKindInfo(kind) || {}).clientLabel || 'Motor';
export const motorOnlySheetType = (kind) => (motorOnlyKindInfo(kind) || {}).sheetType || 'motor-Zigbee';

/** Supplier sheet motor type -> kind (anything unknown reads as Zigbee, the default motor). */
export const motorOnlyKindFromSheetType = (motor) => (MOTOR_ONLY_KINDS.find(k => k.sheetType === motor) || {}).kind || DEFAULT_MOTOR_ONLY_KIND;

/** Default price for a kind: the quote's pricing snapshot if it has one, else the built-in default. */
export const motorOnlyDefaultPrice = (kind, pricing) => {
  const fromSnapshot = pricing && pricing.MOTOR_ONLY_PRICES && pricing.MOTOR_ONLY_PRICES[kind];
  if (typeof fromSnapshot === 'number' && Number.isFinite(fromSnapshot) && fromSnapshot >= 0) return fromSnapshot;
  return (motorOnlyKindInfo(kind) || motorOnlyKindInfo(DEFAULT_MOTOR_ONLY_KIND)).defaultPrice;
};

// Supplier cost per motor, for profit numbers only (never a client price).
// ASSUMED $50 each (the app's regular/small motor cost) until the owner gives
// the real figures.
export const DEFAULT_MOTOR_ONLY_SUPPLIER_COST = 50;
export const motorOnlySupplierCost = (kind, pricing) => {
  const v = pricing && pricing.MOTOR_ONLY_SUPPLIER_COSTS && pricing.MOTOR_ONLY_SUPPLIER_COSTS[kind];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : DEFAULT_MOTOR_ONLY_SUPPLIER_COST;
};

const newId = () => `mo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const newMotorOnlyItem = (kind = DEFAULT_MOTOR_ONLY_KIND, pricing = null) => {
  const k = isMotorOnlyKind(kind) ? kind : DEFAULT_MOTOR_ONLY_KIND;
  return { id: newId(), kind: k, quantity: 1, price: motorOnlyDefaultPrice(k, pricing), location: '' };
};

/** Whole number 1+ (blank, 0 or unreadable = 1, same rule as window quantities). */
export const motorOnlyQty = (item) => {
  const n = parseInt(item && item.quantity, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
};

/** Price as a number 0+ (a box left blank while typing counts as 0). */
export const motorOnlyPrice = (item) => {
  const p = typeof (item && item.price) === 'number' ? item.price : parseFloat(item && item.price);
  return Number.isFinite(p) && p >= 0 ? p : 0;
};

/**
 * The saved shape: a clean array (never undefined - Firestore rejects it),
 * known kinds only, quantity a whole number 1+, price a number 0+, location
 * trimmed text. Anything that isn't an array (older quotes) = [].
 */
export const sanitizeMotorOnlyItems = (items) => (Array.isArray(items) ? items : [])
  .filter(it => it && typeof it === 'object' && isMotorOnlyKind(it.kind))
  .map(it => ({
    id: typeof it.id === 'string' && it.id ? it.id : newId(),
    kind: it.kind,
    quantity: motorOnlyQty(it),
    price: motorOnlyPrice(it),
    location: String(it.location ?? '').trim()
  }));

export const motorOnlyCount = (items) => sanitizeMotorOnlyItems(items).reduce((n, it) => n + it.quantity, 0);
export const motorOnlyTotal = (items) => sanitizeMotorOnlyItems(items).reduce((sum, it) => sum + it.quantity * it.price, 0);
/** A quote's motor-only items (older quotes: none). */
export const quoteMotorOnlyItems = (quote) => sanitizeMotorOnlyItems(quote && quote.motorOnlyItems);
export const quoteMotorOnlyTotal = (quote) => motorOnlyTotal(quote && quote.motorOnlyItems);
export const motorOnlySupplierTotal = (items, pricing) => sanitizeMotorOnlyItems(items).reduce((sum, it) => sum + it.quantity * motorOnlySupplierCost(it.kind, pricing), 0);

/** One-line description, e.g. "Zigbee motor x2 (Living room) @ $85.00". */
export const motorOnlyItemText = (item, money = (n) => n.toFixed(2)) => {
  const it = sanitizeMotorOnlyItems([item])[0];
  if (!it) return '';
  return `${motorOnlyLabel(it.kind)} x${it.quantity}${it.location ? ` (${it.location})` : ''} @ $${money(it.price)}`;
};

/**
 * Supplier sheet rows -> quote items (Generate Quote from this Sheet).
 * One item per kind + location, quantity = how many rows. The price comes
 * from the matching item on the quote the sheet came from (same kind and
 * location, else same kind), else the default - so a price the owner set
 * is never lost on the way through the sheet.
 */
export const motorOnlyItemsFromRows = (rows, priceSourceItems = [], pricing = null) => {
  const src = sanitizeMotorOnlyItems(priceSourceItems);
  const out = [];
  (rows || []).filter(r => r && r.motorOnly).forEach(row => {
    const kind = isMotorOnlyKind(row.motorOnly) ? row.motorOnly : motorOnlyKindFromSheetType(row.motor);
    // The sheet's stand-in name for a motor with no location reads as none.
    const rawLocation = String(row.locationBase ?? '').trim();
    const location = rawLocation.toLowerCase() === MOTOR_ONLY_BLIND_TYPE.toLowerCase() ? '' : rawLocation;
    const same = out.find(it => it.kind === kind && it.location.toLowerCase() === location.toLowerCase());
    if (same) { same.quantity += 1; return; }
    const match = src.find(it => it.kind === kind && it.location.toLowerCase() === location.toLowerCase()) || src.find(it => it.kind === kind);
    out.push({ id: newId(), kind, quantity: 1, price: match ? match.price : motorOnlyDefaultPrice(kind, pricing), location });
  });
  return out;
};
