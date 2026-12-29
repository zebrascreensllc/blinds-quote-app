// Business & Pricing Constants
export const BUSINESS_NAME = 'Zebra Screens & Rollers';
export const SALES_TAX_RATE = 0.0825;

// Create pricing snapshot (captures current pricing)
export const getPricingSnapshot = () => ({
  PROFIT_PER_WINDOW: 60,
  MOTOR_COST_CLIENT: 80,
  MOTOR_COST_SUPPLIER: 50,
  // Small motor (2026-11-26): its own price line, see utils/smallMotor.js.
  SMALL_MOTOR_COST_CLIENT: 65,
  SMALL_MOTOR_COST_SUPPLIER: 50,
  // Motor on a Top to Bottom / Day & Night honeycomb, and what the supplier
  // charges for honeycomb motors (2026-12-24), see utils/honeycombMotor.js.
  HONEYCOMB_MOTOR_COST_CLIENT: 110,
  HONEYCOMB_MOTOR_SUPPLIER_COSTS: { mm26: 47.5, mm38: 41.35, dual: 55.4 },
  // Motor-only orders (2026-12-10): default price per motor sold without a
  // blind. Each item on a quote keeps its own (editable) price.
  MOTOR_ONLY_PRICES: { small: 65, zigbee: 85, cordless: 120 },
  // Supplier cost per motor-only item - ASSUMED, only used for profit figures.
  MOTOR_ONLY_SUPPLIER_COSTS: { small: 50, zigbee: 50, cordless: 50 },
  SOLAR_COST_CLIENT: 40,
  SOLAR_COST_SUPPLIER: 22,
  HUB_COST: 65,
  MISC_EXPENSE: 4.50,
  SHIPPING_COST: 42,
  REMOTE_6CH: 7,
  REMOTE_16CH: 10,
  SALES_TAX_RATE: 0.0825,
  WIDTH_SURCHARGES: {
    "36-40": 10,
    "41-55": 20,
    "56-70": 40,
    "71-88": 60
  },
  HEIGHT_SURCHARGE: 37,
  // New quotes estimate a no-fabric room from only its selected blind type(s);
  // snapshots without this flag (every quote saved before it existed) keep the
  // old all-fabrics range so their numbers never change. See calculateGroupCost.
  ESTIMATE_BY_BLIND_TYPE: true,
  // Cassette (2026-11-24): V3 / S3 PLUS add this per sq m to a window's cost.
  // Tall windows' standard S3 PLUS is only charged on quotes saved with
  // CHARGE_AUTO_S3_CASSETTE (so older quotes never change price).
  CASSETTE_UPGRADE_PER_SQM: 6,
  CHARGE_AUTO_S3_CASSETTE: true,
  // Roman (2026-12-29, utils/roman.js): the fabric's Roller price + this per
  // sq m. Quotes saved before it have no ROMAN_ESTIMATE_FROM_ROLLER and keep
  // their old no-fabric Roman estimate.
  ROMAN_EXTRA_PER_SQM: 4,
  ROMAN_ESTIMATE_FROM_ROLLER: true,
  CREATED_DATE: new Date().toISOString()
});

export const DEFAULT_HUB = { included: false, quantity: 1, price: 65 };

export const INITIAL_FORM_STATE = {
  clientName: '',
  clientPhone: '',
  location: '',
  date: new Date().toISOString().split('T')[0],
  hub: DEFAULT_HUB,
  motorOnlyItems: [],
  rooms: [{
    id: 1,
    name: '',
    fabricInput: '',
    blindTypes: ['Roller'],
    windowGroups: [{
      id: 1,
      quantity: 1,
      width: '',
      height: '',
      controlType: 'Manual'
    }]
  }]
};

export const INITIAL_TABLE_EDIT_VALUES = {
  perWindowPrices: {},
  motorCost: 80,
  taxRate: 0.0825
};
