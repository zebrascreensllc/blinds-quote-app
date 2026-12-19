// Run with: CI=true npx react-scripts test --watchAll=false src/utils/windowMountSide.test.js
// Per-window Mount + Motor/Chain side on the window card (2026-12-10).
// The card must write exactly what the bulk tools write, and the export must
// read it the same way, for every kind of window and for old saved rows.
import {
  createBlankMeasurementRow,
  CHAIN_WAND_OPTIONS,
  MANUAL_CUSTOM_MOTOR,
  EXTENDED_BRACKETS_MOUNT,
  MOUNT_OPTIONS,
  DEFAULT_MOUNT,
  sideFieldFor,
  windowSide,
  sidePatch,
  mountPatch,
  mountChoicesFor,
  windowMountSideNote,
  getIncompleteFields,
  buildRowExportFields,
  expandQuoteIntoRows
} from './measurementUtils';

const row = (extra) => ({
  ...createBlankMeasurementRow({ clientName: 'C', locationBase: 'Living' }),
  width: '35', height: '70', fabricNumber: 'Z1', ...extra
});
const apply = (r, patch) => ({ ...r, ...patch });
const exportCol = (r) => buildRowExportFields(r, 0, {}).manualSmart;

describe('side', () => {
  test('manual-type windows use chainSide, motors use motorSide', () => {
    ['Manual', MANUAL_CUSTOM_MOTOR, ...CHAIN_WAND_OPTIONS].forEach(m => expect(sideFieldFor({ motor: m })).toBe('chainSide'));
    ['motor-recharge', 'motor-Zigbee', 'motor-wire-zigbee', 'Small motor', 'Custom'].forEach(m => expect(sideFieldFor({ motor: m })).toBe('motorSide'));
  });

  test('Left on a manual window exports Manual - Left side; Right goes back to Manual', () => {
    let r = row({ motor: 'Manual' });
    expect(windowSide(r)).toBe('Right');
    r = apply(r, sidePatch(r, 'Left'));
    expect(r.chainSide).toBe('Left');
    expect(r.motorSide).toBe('');
    expect(exportCol(r)).toBe('Manual - Left side');
    r = apply(r, sidePatch(r, 'Right'));
    expect(r.chainSide).toBe('');
    expect(exportCol(r)).toBe('Manual');
  });

  test('Left on a motor window exports Motor - Left side and never touches chainSide', () => {
    let r = row({ motor: 'motor-Zigbee', remoteGroup: 1, remoteChannel: 1 });
    r = apply(r, sidePatch(r, 'Left'));
    expect(r.motorSide).toBe('Left');
    expect(r.chainSide).toBe('');
    expect(exportCol(r)).toBe('Motor - Left side');
    expect(windowSideNote(r)).toBe('Motor Left');
  });

  test('chain wand window: chain side Left', () => {
    let r = row({ motor: CHAIN_WAND_OPTIONS[0] });
    r = apply(r, sidePatch(r, 'Left'));
    expect(r.chainSide).toBe('Left');
    expect(exportCol(r)).toBe('Manual - Left side');
  });

  test('a stale side from the other kind of window is not shown as this window\'s side', () => {
    // e.g. was a motor with motorSide Left, then switched to Manual by an older build
    const r = row({ motor: 'Manual', motorSide: 'Left', chainSide: '' });
    expect(windowSide(r)).toBe('Right');
    expect(exportCol(r)).toBe('Manual');
  });

  test('old saved row with no side fields at all reads as Right', () => {
    const r = row({ motor: 'Manual' });
    delete r.chainSide; delete r.motorSide;
    expect(windowSide(r)).toBe('Right');
    expect(sidePatch(r, 'Left')).toEqual({ chainSide: 'Left' });
  });
});

const windowSideNote = windowMountSideNote;

describe('mount', () => {
  test('picking a mount writes it and clears any bracket count', () => {
    const r = row({ mount: EXTENDED_BRACKETS_MOUNT, extendedBrackets: 2 });
    expect(mountPatch(r, 'Outside - No deduction')).toEqual({ mount: 'Outside - No deduction', extendedBrackets: null });
    expect(buildRowExportFields(apply(r, mountPatch(r, 'Outside - No deduction')), 0, {}).mount).toBe('Outside - No deduction');
  });

  test('switching TO Extended Brackets starts with no count, so export is blocked until it is typed', () => {
    let r = row({ mount: 'Inside', extendedBrackets: null });
    r = apply(r, mountPatch(r, EXTENDED_BRACKETS_MOUNT));
    expect(r.extendedBrackets).toBe(null);
    expect(getIncompleteFields(r)).toContain('number of extended brackets');
    r = apply(r, { extendedBrackets: '3' }); // typed in the card
    expect(getIncompleteFields(r)).not.toContain('number of extended brackets');
    expect(buildRowExportFields(r, 0, {}).mount).toBe(`${EXTENDED_BRACKETS_MOUNT} - 3 extended brackets`);
  });

  test('re-picking Extended Brackets keeps the count already set', () => {
    const r = row({ mount: EXTENDED_BRACKETS_MOUNT, extendedBrackets: 2 });
    expect(mountPatch(r, EXTENDED_BRACKETS_MOUNT)).toEqual({ mount: EXTENDED_BRACKETS_MOUNT, extendedBrackets: 2 });
  });

  test('bad typed counts stay blocked', () => {
    ['0', '-1', '1.5', 'two', ''].forEach(v => {
      const r = row({ mount: EXTENDED_BRACKETS_MOUNT, extendedBrackets: v === '' ? null : v });
      expect(getIncompleteFields(r)).toContain('number of extended brackets');
    });
  });

  test('a custom mount from the bulk tool is kept in the dropdown list', () => {
    const r = row({ mount: 'Ceiling - 2in spacer' });
    expect(mountChoicesFor(r)).toEqual([...MOUNT_OPTIONS, 'Ceiling - 2in spacer']);
    expect(mountChoicesFor(row({ mount: 'Inside' }))).toBe(MOUNT_OPTIONS);
  });

  test('every standard mount round-trips to the export unchanged', () => {
    MOUNT_OPTIONS.filter(m => m !== EXTENDED_BRACKETS_MOUNT).forEach(m => {
      const r = apply(row({}), mountPatch(row({}), m));
      expect(buildRowExportFields(r, 0, {}).mount).toBe(m);
      expect(buildRowExportFields(r, 0, {}).hasNonDefaultMount).toBe(m !== DEFAULT_MOUNT);
    });
  });
});

describe('collapsed note', () => {
  test('empty when all default; lists only non-defaults', () => {
    expect(windowMountSideNote(row({ motor: 'Manual' }))).toBe('');
    expect(windowMountSideNote(row({ motor: 'Manual', chainSide: 'Left' }))).toBe('Chain Left');
    expect(windowMountSideNote(row({ motor: 'Manual', mount: 'Outside - No deduction', chainSide: 'Left' }))).toBe('Outside - No deduction · Chain Left');
    expect(windowMountSideNote(row({ mount: EXTENDED_BRACKETS_MOUNT, extendedBrackets: 2 }))).toBe(`${EXTENDED_BRACKETS_MOUNT} - 2 extended brackets`);
  });
  test('old row with no mount field reads as Inside (nothing shown)', () => {
    const r = row({});
    delete r.mount;
    expect(windowMountSideNote(r)).toBe('');
  });
});

describe('rows pulled from a quote (Pull Existing Quote)', () => {
  const quote = {
    id: 'q1', clientName: 'Ric', location: 'Plano',
    rooms: [{ id: 'r1', name: 'Bedroom', fabricInput: '', blindTypes: ['Zebra'], windowGroups: [
      { width: '35', height: '70', quantity: '1', controlType: 'Manual' },
      { width: '40', height: '60', quantity: '1', controlType: 'Motor' }
    ] }]
  };
  test('manual and motor windows each get their own side field and default mount', () => {
    const [manual, motor] = expandQuoteIntoRows(quote);
    expect(sideFieldFor(manual)).toBe('chainSide');
    expect(sideFieldFor(motor)).toBe('motorSide');
    expect(windowSide(manual)).toBe('Right');
    expect(windowMountSideNote(manual)).toBe('');
    const m2 = apply(motor, sidePatch(motor, 'Left'));
    expect(buildRowExportFields(m2, 0, {}).manualSmart).toBe('Motor - Left side');
    const man2 = apply(manual, mountPatch(manual, 'Outside - stand deduction'));
    expect(buildRowExportFields(man2, 0, {}).mount).toBe('Outside - stand deduction');
  });
});
