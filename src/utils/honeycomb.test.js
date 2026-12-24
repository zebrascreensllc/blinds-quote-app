/** @jest-environment node */
// Honeycomb blinds (2026-12-24): price list, Standard / Top to Bottom /
// Day & Night, and every path a window takes (quote, sheet, invoice, export).
import { HONEYCOMB_FABRICS } from '../data/honeycombData';
import { PRICING_DATA } from '../data/pricingData';
import {
  HONEYCOMB, honeycombStyleOf, blindTypeWithStyle, isStyleUnavailable, honeycombRoomProblems,
  looksLikeHoneycombFabric, hasHoneycombFabric, honeycombBlindCost
} from './honeycomb';
import {
  autoDetectBlindTypes, calculateGroupCost, calculateGroupQuote, estimateBlindTypes, estimateOptionTotals,
  getBlindTypeFromFabric, getMaxPriceForBlindType, getQuoteNamePrefix, isFabricValid, computeQuoteFinancials
} from './pricing';
import { getPricingSnapshot } from './constants';
import { parseUnits } from './formatters';
import { buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';
import { expandQuoteIntoRows, createBlankMeasurementRow, buildRowExportFields, sheetToCSV, getIncompleteFields } from './measurementUtils';
import { sheetToExcelBuffer } from './xlsxExport';
import { buildRoomsFromSheet } from './sheetToQuote';
import { planSheetInvoice } from './sheetInvoice';
import { prepareQuoteSave, buildQuoteData } from './quoteSave';
import { buildEffectiveRooms, stepMotor } from './quoteGroups';
import { duplicateFormData, sanitizeQuoteRooms } from './duplicateQuote';
import ExcelJS from 'exceljs';

const group = (over = {}) => ({ id: 1, quantity: '1', width: '40', height: '60', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '', ...over });
const room = (over = {}) => ({ id: 1, name: 'Bedroom', fabricInput: '93020A', blindTypes: [HONEYCOMB], windowGroups: [group()], ...over });
const quote = (rooms, over = {}) => ({ id: 'q1', lineageId: 'q1', clientName: 'Anita', clientPhone: '1', location: 'Frisco', version: 'v1', quoteName: 'Anita-Frisco-Honeycomb-quote-v1', rooms, hub: { included: false, quantity: 1, price: 65 }, motorOnlyItems: [], editedPrices: { perWindowPrices: {} }, pricing: getPricingSnapshot(), ...over });
const styles = ['', 'TopDown', 'DayNight'];
const area = (40 * 60) / 1550;
const detect = f => autoDetectBlindTypes(f, PRICING_DATA);
const deps = { detect, parse: parseUnits };

describe('price list', () => {
  test('all 35 fabrics / 163 numbers, none shared with another blind type', () => {
    expect(new Set(HONEYCOMB_FABRICS.map(f => f.name + f.manual)).size).toBe(35);
    expect(new Set(HONEYCOMB_FABRICS.map(f => f.number)).size).toBe(163);
    Object.keys(PRICING_DATA).filter(t => t !== HONEYCOMB).forEach(t => PRICING_DATA[t].forEach(f => expect(looksLikeHoneycombFabric(f.number)).toBe(false)));
  });
  test('first, last and dearest rows match the supplier file', () => {
    const f = n => { const x = HONEYCOMB_FABRICS.find(y => y.number === n); return [x.manual, x.topDown, x.dayNight]; };
    expect(f('93020A')).toEqual([19.85, 27.92, 39.46]);
    expect(f('93065C')).toEqual([33.77, 43.54, 55.62]);
    expect(f('93045E')).toEqual([40.92, 50.69, 62.77]);
    expect(f('93066C')).toEqual([37.46, 47.23, null]);
  });
  test('numbers are recognised in any case, also with an old saved price list', () => {
    const { Honeycomb, ...old } = PRICING_DATA;
    ['93020A', '93020a'].forEach(n => { expect(isFabricValid(n)).toBe(true); expect(getBlindTypeFromFabric(n)).toBe(HONEYCOMB); expect(isFabricValid(n, old)).toBe(true); expect(getBlindTypeFromFabric(n, old)).toBe(HONEYCOMB); });
    expect(detect('93020a, 93021B')).toEqual([HONEYCOMB]);
    expect(detect('93099Z')).toEqual([HONEYCOMB]);
    expect(detect('82086K')).toEqual(['Roller']);
    expect(hasHoneycombFabric('82086K')).toBe(false);
    expect(getQuoteNamePrefix([room()])).toBe('Honeycomb');
  });
});

describe('price per type', () => {
  test.each([['', 19.85], ['TopDown', 27.92], ['DayNight', 39.46]])('type "%s"', (honeycombStyle, price) => {
    ['Manual', 'Cordless', 'Motor'].forEach(controlType => {
      const q = calculateGroupQuote(group({ honeycombStyle, controlType }), ['93020A'], [HONEYCOMB], 1, getPricingSnapshot());
      // + misc 4.50 + freight 42 + profit 60 + width surcharge 10
      expect(q.baseMinQuote).toBeCloseTo(area * price + 116.5, 6);
      expect(q.isRange).toBe(false);
    });
  });
  test('minimum 1.0 sq m, 30% on blinds wider than 1.8 x height, quantity', () => {
    expect(honeycombBlindCost(20, 30, 20)).toBeCloseTo(20, 9);
    expect(honeycombBlindCost(72, 40, 20)).toBeCloseTo((72 * 40 / 1550) * 20, 9);
    expect(honeycombBlindCost(73, 40, 20)).toBeCloseTo((73 * 40 / 1550) * 26, 9);
    const one = calculateGroupCost(group(), ['93020A'], [HONEYCOMB], getPricingSnapshot()).minCost;
    expect(calculateGroupCost(group({ quantity: '3' }), ['93020A'], [HONEYCOMB], getPricingSnapshot()).minCost).toBeCloseTo(one * 3, 9);
  });
  test('a cassette never adds to a honeycomb (chosen, or automatic on a tall window)', () => {
    const p = getPricingSnapshot();
    const tall = group({ height: '95' });
    const v3 = { ...tall, cassette: 'Fabric Wrapped (V3) and Type C Fabric wrapped' };
    expect(calculateGroupCost(tall, ['93020A'], [HONEYCOMB], p).minCost).toBeCloseTo((40 * 95 / 1550) * 19.85 + 46.5, 9);
    expect(calculateGroupCost(v3, ['93020A'], [HONEYCOMB], p)).toEqual(calculateGroupCost(tall, ['93020A'], [HONEYCOMB], p));
  });
  test('no fabric yet: the range is that type only, on new and old-rule quotes', () => {
    [true, false].forEach(ESTIMATE_BY_BLIND_TYPE => {
      const p = { ...getPricingSnapshot(), ESTIMATE_BY_BLIND_TYPE };
      const c = calculateGroupCost(group({ honeycombStyle: 'DayNight' }), [], [HONEYCOMB], p);
      expect([c.minCost, c.maxCost]).toEqual([area * 39.46 + 46.5, area * 62.77 + 46.5]);
    });
  });
  test('unknown honeycomb number: the dearest price of the type, never a roller price', () => {
    expect(calculateGroupCost(group({ honeycombStyle: 'TopDown' }), ['93099Z'], [HONEYCOMB], getPricingSnapshot()).minCost).toBeCloseTo(area * 50.69 + 46.5, 9);
  });
  test('two fabrics in one room, both orders, keep their own prices', () => {
    ['93020A, 82086K', '82086K, 93020A'].forEach(fabricInput => {
      const r = room({ fabricInput, blindTypes: detect(fabricInput) });
      const c = calculateGroupCost(group(), fabricInput.split(', '), estimateBlindTypes(r, fabricInput.split(', '), detect(fabricInput)[0]), getPricingSnapshot());
      expect(c.minCost).toBeCloseTo(area * 14.91 + 46.5 + area * 2, 9);
      expect(c.maxCost).toBeCloseTo(area * 19.85 + 46.5, 9);
    });
  });
  test('Roller vs Honeycomb options: choosing one gives exactly that option', () => {
    const r = room({ fabricInput: '', blindTypes: ['Roller', HONEYCOMB], windowGroups: [group({ honeycombStyle: 'TopDown' })] });
    const o = estimateOptionTotals([r], null, getPricingSnapshot());
    ['Roller', HONEYCOMB].forEach(t => {
      const f = computeQuoteFinancials(quote([{ ...r, blindTypes: [t] }]));
      expect(o.byType[t].windowMin).toBeCloseTo(f.revenueSubtotal, 9);
      expect(o.byType[t].windowMax).toBeCloseTo(f.revenueSubtotalMax, 9);
    });
  });
});

describe('other blinds and older quotes are untouched', () => {
  test('honeycomb prices never reach another type', () => {
    expect(getMaxPriceForBlindType('Roller', false)).toBeLessThan(40);
    const p = { ...getPricingSnapshot(), ESTIMATE_BY_BLIND_TYPE: false };
    const { Honeycomb, ...before } = PRICING_DATA;
    [[], ['82086K'], ['NOPE1']].forEach(f => expect(calculateGroupCost(group(), f, 'Roller', p)).toEqual(calculateGroupCost(group(), f, 'Roller', { ...p, PRICING_DATA: before })));
  });
  test('an older quote with a 93xxx number typed in a Roller room keeps its price', () => {
    const old = room({ blindTypes: ['Roller'] });
    const as = estimateBlindTypes(old, ['93020A'], getBlindTypeFromFabric('93020A'));
    expect(as).toBe('Roller');
    expect(calculateGroupCost(group(), ['93020A'], as, getPricingSnapshot())).toEqual(calculateGroupCost(group(), ['NOPE1'], 'Roller', getPricingSnapshot()));
  });
  test('a type left over on a window that is no longer honeycomb changes nothing', () => {
    const p = getPricingSnapshot();
    expect(calculateGroupCost(group({ honeycombStyle: 'DayNight' }), ['82086K'], 'Roller', p)).toEqual(calculateGroupCost(group(), ['82086K'], 'Roller', p));
    expect(blindTypeWithStyle('Roller', { honeycombStyle: 'DayNight' }, { supplier: true })).toBe('Roller');
  });
});

describe('fabrics not made in a type', () => {
  test('sheers: Standard only (linen-look sheer also Top to Bottom)', () => {
    expect(styles.map(s => isStyleUnavailable('93020H', { honeycombStyle: s }))).toEqual([false, true, true]);
    expect(styles.map(s => isStyleUnavailable('93066c', { honeycombStyle: s }))).toEqual([false, false, true]);
    expect(styles.map(s => isStyleUnavailable('93020A', { honeycombStyle: s }))).toEqual([false, false, false]);
  });
  test('blocked when the quote is saved and when the sheet is exported', () => {
    const bad = room({ fabricInput: '93020H', windowGroups: [group({ honeycombStyle: 'DayNight' })] });
    expect(honeycombRoomProblems([bad])).toHaveLength(1);
    expect(prepareQuoteSave({ rooms: [bad], motorOnlyItems: [] }, null).problems).toEqual([expect.stringContaining('93020H (26 mm Plain Sheer) is not made in Day & Night')]);
    expect(prepareQuoteSave({ rooms: [room()], motorOnlyItems: [] }, null).problems).toEqual([]);
    const [row] = expandQuoteIntoRows(quote([bad]), { prefillMeasurements: true });
    expect(getIncompleteFields(row)).toEqual(['a fabric that is made in Day & Night']);
  });
});

describe('quote -> supplier sheet -> quote -> invoice', () => {
  const q = quote([room({ windowGroups: styles.map((honeycombStyle, i) => group({ id: i + 1, honeycombStyle })) })]);
  test('supplier file: type written out, no cassette, highlighted', async () => {
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true });
    const f = rows.map((r, i) => buildRowExportFields(r, i, {}));
    expect(f.map(x => x.blindType)).toEqual(['Honeycomb - Standard', 'Honeycomb - Top Down Bottom Up', 'Honeycomb - Day & Night']);
    expect(f.map(x => x.cassette)).toEqual(['', '', '']);
    expect(sheetToCSV({}, rows)).toContain('Honeycomb - Top Down Bottom Up');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await sheetToExcelBuffer({ address: 'x' }, rows));
    const ws = wb.worksheets[0];
    expect(ws.getCell('M4').value).toBe('Honeycomb - Day & Night');
    expect([2, 3, 4].map(n => !!ws.getCell(`M${n}`).fill?.fgColor)).toEqual([false, true, true]);
  });
  test('saving the sheet back keeps the type and price; nothing new = no new version', () => {
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true });
    const { rooms } = buildRoomsFromSheet({ rows }, q, detect);
    expect(rooms.map(r => r.windowGroups[0].honeycombStyle)).toEqual(styles);
    // A sheet saved without the field keeps the quote's type.
    const older = rows.map(({ honeycombStyle, ...r }) => r);
    expect(buildRoomsFromSheet({ rows: older }, q, detect).rooms.map(r => r.windowGroups[0].honeycombStyle)).toEqual(styles);
    expect(planSheetInvoice({ id: 's', rows }, [q], deps).status).toBe('unchanged');
    const sized = planSheetInvoice({ id: 's', rows: rows.map(r => ({ ...r, width: '41' })) }, [q], deps);
    expect(sized.kept).toBe(3);
    expect(sized.after.min).toBeCloseTo(sized.before.min, 6);
  });
  test('changing only the type on the sheet prices just that window again', () => {
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true });
    rows[0].honeycombStyle = 'DayNight';
    const plan = planSheetInvoice({ id: 's', rows }, [q], deps);
    expect(plan.repriced).toHaveLength(1);
    expect(plan.kept).toBe(2);
    expect(plan.after.min - plan.before.min).toBeCloseTo(area * (39.46 - 19.85) * 1.0825, 6);
  });
  test('Start blank sheet: matched to the client quote by type, and with no quote at all', () => {
    const blank = styles.slice().reverse().map((honeycombStyle, i) => ({ ...createBlankMeasurementRow({ clientName: 'Anita', locationBase: 'Bedroom' }), id: `b${i}`, locationIndex: i + 1, totalInLocation: 3, width: '40', height: '60', fabricNumber: '93020A', blindType: HONEYCOMB, honeycombStyle }));
    const plan = planSheetInvoice({ id: 's', clientNames: ['Anita'], address: 'frisco', rows: blank }, [q], deps);
    expect(plan.kept || plan.status).toBe(plan.status === 'unchanged' ? 'unchanged' : 3);
    const { rooms } = buildRoomsFromSheet({ rows: blank }, null, detect);
    expect(rooms.map(r => [r.blindTypes[0], r.windowGroups[0].honeycombStyle])).toEqual([[HONEYCOMB, 'DayNight'], [HONEYCOMB, 'TopDown'], [HONEYCOMB, '']]);
  });
  test('a room still choosing carries the type to the sheet for when honeycomb is picked', () => {
    const [row] = expandQuoteIntoRows(quote([room({ fabricInput: '', blindTypes: ['Roller', HONEYCOMB], windowGroups: [group({ honeycombStyle: 'TopDown' })] })]));
    expect([row.blindType, row.honeycombStyle]).toEqual(['Roller', 'TopDown']);
    expect(buildRowExportFields(row, 0, {}).cassette).not.toBe('');
  });
  test('invoice: type in the Blind Type column, no cassette, totals equal the quote', () => {
    const { items } = buildInvoiceLineItems(q);
    expect(items.map(i => i.blindType)).toEqual(['Honeycomb', 'Honeycomb - Top to Bottom', 'Honeycomb - Day & Night']);
    expect(items.map(i => i.cassette)).toEqual(['', '', '']);
    expect(computeInvoiceTotals(q, items).grandTotal).toBeCloseTo(computeQuoteFinancials(q).revenueSubtotal * 1.0825, 6);
  });
});

describe('edit, duplicate, motor stepper', () => {
  const q = quote([room({ windowGroups: [group({ quantity: '2', honeycombStyle: 'DayNight' })] })]);
  test('Edit and Duplicate keep the type; a quote without the field is Standard', () => {
    const form = { ...duplicateFormData(q, null), rooms: sanitizeQuoteRooms(q.rooms) };
    expect(form.rooms[0].windowGroups[0].honeycombStyle).toBe('DayNight');
    const { quoteData } = buildQuoteData(form, q, [q], prepareQuoteSave(form, q));
    expect(quoteData.rooms[0].windowGroups[0].honeycombStyle).toBe('DayNight');
    expect(quoteData.version).toBe('v2');
    expect(honeycombStyleOf({})).toBe('');
    expect(honeycombStyleOf({ honeycombStyle: 'junk' })).toBe('');
  });
  test('the motor stepper keeps the type and never merges two types', () => {
    const rooms = [{ ...q.rooms[0], windowGroups: [group({ quantity: '2', honeycombStyle: 'DayNight' }), group({ id: 2, controlType: 'Motor' })] }];
    const [r] = buildEffectiveRooms(rooms, {});
    const change = stepMotor(r, r.windowGroups[0], 'add', {}, null, 'x');
    const [after] = buildEffectiveRooms(rooms, change);
    expect(after.windowGroups.map(g => [g.controlType, g.quantity, g.honeycombStyle || ''])).toEqual([['Manual', '1', 'DayNight'], ['Motor', '1', 'DayNight'], ['Motor', '1', '']]);
  });
});
