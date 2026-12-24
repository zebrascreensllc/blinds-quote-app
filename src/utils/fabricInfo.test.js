// "What is this fabric?" (2026-12-24, owner's request): shown while typing and
// asked before a honeycomb fabric is applied.
import { HONEYCOMB_FABRICS } from '../data/honeycombData';
import { describeFabrics, fabricLines, otherCellSizes, mixesCellSizes, honeycombConfirmMessage, CELL_TYPE_NOTE } from './fabricInfo';
import { honeycombCellSizes } from './honeycomb';

test('every honeycomb number has a size of 26, 38 or 45 mm, counted as in the supplier file', () => {
  const counts = {};
  HONEYCOMB_FABRICS.forEach(f => { const k = honeycombCellSizes(f.number).join('/'); counts[k] = (counts[k] || 0) + 1; });
  expect(counts).toEqual({ 26: 57, 38: 80, 45: 24, '38/45': 2 });
});

test('says what each fabric is, whatever the typing', () => {
  expect(fabricLines(' 93020a ,83073b, 93020A,')).toEqual(['93020A: Honeycomb, 26 mm Plain Semi-blackout', '83073B: Zebra']);
  expect(fabricLines('82086K')).toEqual(['82086K: Roller']);
  expect(fabricLines('nope')).toEqual(['NOPE: not in the fabric list']);
  expect(describeFabrics('93020Z')[0]).toMatchObject({ honeycomb: true, text: expect.stringContaining('size is unknown') });
  [undefined, null, '', ' , '].forEach(v => expect(describeFabrics(v)).toEqual([]));
});

test('different cell sizes', () => {
  expect(mixesCellSizes('93020A, 93042A')).toBe(true);
  expect(mixesCellSizes('93042A, 93043A')).toBe(false);
  expect(mixesCellSizes('93066A, 93042A')).toBe(false); // the 38 / 45 mm sheer fits both
  expect(mixesCellSizes('93066A, 93025A')).toBe(false);
  expect(mixesCellSizes('93066A, 93020A')).toBe(true);
  expect(mixesCellSizes('93020A, 82086K, 93020Z')).toBe(false);
  const others = [
    { name: 'Living', fabricText: '93042a' }, { name: 'Living', fabricText: '93042A' }, { name: '', fabricText: '93042A' },
    { name: 'Den', fabricText: '93021A' }, { name: 'Bath', fabricText: '82086K' }, { name: 'Hall', fabricText: '' }
  ];
  expect(otherCellSizes('93020A', others)).toEqual(['93042A (38 mm) in Living, another room']);
  expect(otherCellSizes('93043A', others)).toEqual(['93021A (26 mm) in Den']);
  expect(otherCellSizes('82086K', others)).toEqual([]);
  expect(otherCellSizes('93020A', undefined)).toEqual([]);
});

test('the question before applying: honeycomb only', () => {
  expect(honeycombConfirmMessage('82086K, 83003L', [], '1 room')).toBeNull();
  const plain = honeycombConfirmMessage('93020a', [{ name: 'Den', fabricText: '93021A' }], '2 rooms');
  expect(plain).toContain('93020A: Honeycomb, 26 mm Plain Semi-blackout');
  expect(plain).toContain(CELL_TYPE_NOTE);
  expect(plain).toContain('Apply to 2 rooms?');
  expect(plain).not.toContain('⚠️');
  expect(honeycombConfirmMessage('93020A', [{ name: 'Living', fabricText: '93042A' }], '1 room')).toContain('93042A (38 mm) in Living');
  expect(honeycombConfirmMessage('93020A,93042A', [], '1 room')).toContain('These fabrics have different cell sizes');
});
