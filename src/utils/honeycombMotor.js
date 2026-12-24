// Motors on honeycomb blinds (owner, 2026-12-24).
//
// CLIENT price: a motor on a Top to Bottom or Day & Night honeycomb is $110,
// whichever motor is picked (these need the supplier's dual motor). A Standard
// honeycomb pays the usual motor prices ($80, small motor $65). The $110 motors
// get their own line and an editable price (editedPrices.honeycombMotorCost),
// the same way small motors do, and are NOT counted in the other motor lines.
//
// SUPPLIER cost (profit figures only), as the owner gave it: 26 mm $47.50,
// 38 mm $41.35, dual motor $55.40. 45 mm uses the 38 mm motor (the supplier's
// list gives them the same motor system). The dual price was given for 38 mm;
// it is also used for the other sizes. With no fabric chosen yet the size is
// unknown, so the dearer single motor is used.
//
// "room" here only needs { blindTypes, fabricInput }.
import { isHoneycombRoom, honeycombStyleOf, honeycombCellSizes } from './honeycomb';
import { isSmallMotor, smallMotorSupplierCost } from './smallMotor';

export const HONEYCOMB_MOTOR_LABEL = 'Motor (Top to Bottom / Day & Night)';
export const DEFAULT_HONEYCOMB_MOTOR_COST_CLIENT = 110;
export const DEFAULT_HONEYCOMB_MOTOR_SUPPLIER_COSTS = { mm26: 47.5, mm38: 41.35, dual: 55.4 };

/**
 * A motorized Top to Bottom / Day & Night honeycomb window. A room still
 * choosing between honeycomb and another type counts as honeycomb (the higher
 * price); estimateOptionTotals takes the difference off the other types.
 */
export const isHoneycombMotor = (room, group) => (
  !!group && group.controlType === 'Motor' && isHoneycombRoom(room) && honeycombStyleOf(group) !== ''
);

/** Which motor price line a window is on: 'honeycomb' | 'small' | 'regular', or null when it has no motor. */
export const motorKind = (room, group) => {
  if (!group || group.controlType !== 'Motor') return null;
  if (isHoneycombMotor(room, group)) return 'honeycomb';
  return isSmallMotor(group) ? 'small' : 'regular';
};

/** Client price each: the quote's edited price, else its pricing snapshot, else $110. */
export const honeycombMotorClientCost = (pricing, editedPrices) => {
  if (editedPrices && typeof editedPrices.honeycombMotorCost === 'number') return editedPrices.honeycombMotorCost;
  return typeof pricing?.HONEYCOMB_MOTOR_COST_CLIENT === 'number' ? pricing.HONEYCOMB_MOTOR_COST_CLIENT : DEFAULT_HONEYCOMB_MOTOR_COST_CLIENT;
};

/** What the motor on this window costs from the supplier (any blind type, no remote). */
export const motorSupplierCost = (room, group, pricing) => {
  if (isHoneycombRoom(room)) {
    const costs = { ...DEFAULT_HONEYCOMB_MOTOR_SUPPLIER_COSTS, ...(pricing?.HONEYCOMB_MOTOR_SUPPLIER_COSTS || {}) };
    if (honeycombStyleOf(group) !== '') return costs.dual;
    const sizes = String(room.fabricInput || '').split(',').flatMap(f => honeycombCellSizes(f));
    return sizes.length > 0 && !sizes.includes('26') ? costs.mm38 : costs.mm26;
  }
  return isSmallMotor(group) ? smallMotorSupplierCost(pricing) : (pricing?.MOTOR_COST_SUPPLIER ?? 50);
};
