// Roman blinds made from a roller fabric (2026-12-29, owner's request).
// Eight fabric series can be made as a Roller or as a Roman blind. A Roman one
// costs $4 more per sq m than the same fabric as a Roller, and has its own
// cassette names (cassette.js).
//
// Because the fabric number alone no longer says what the blind is, the choice
// is saved on the ROOM: blindTypes ['Roman'] + romanFabric true. Both are
// needed: the quote form of August 2026 let you tick "Roman" next to any
// fabric without changing the price, so an old quote can hold "Roman" with one
// of these fabrics and must keep the Roller price it was sent with.
// No imports, so pricing, the quote screens and the supplier sheet can all use
// it (see the isolation note in measurementUtils.js).

export const ROMAN = 'Roman';
export const ROMAN_SERIES = ['82072', '82161', '82182', '82146', '82144', '82136', '82179', '82180'];
/** Added to the fabric's Roller price, per sq m (manual, cordless and motor alike). */
export const ROMAN_EXTRA_PER_SQM = 4;

const splitFabrics = (text) => String(text || '').split(',').map(f => f.trim().toUpperCase()).filter(Boolean);
const SERIES_RE = new RegExp(`^(${ROMAN_SERIES.join('|')})([A-Z]\\d?)?$`);

export const isRomanSeries = (number) => SERIES_RE.test(String(number || '').trim().toUpperCase());
/** Every fabric typed can be made as a Roman, so there is a choice to make. */
export const canBeRoman = (fabricText) => {
  const all = splitFabrics(fabricText);
  return all.length > 0 && all.every(isRomanSeries);
};

/** What a room gets when a fabric is applied. make: 'Roman' or anything else (= the type found from the fabric). */
export const fabricRoomPatch = (fabricInput, detectedTypes, make) => (
  make === ROMAN && canBeRoman(fabricInput)
    ? { fabricInput, blindTypes: [ROMAN], romanFabric: true }
    : { fabricInput, blindTypes: detectedTypes, romanFabric: false }
);

const typesOf = (room) => (Array.isArray(room && room.blindTypes) ? room.blindTypes : []);

/** The room is a Roman blind made from one of these fabrics (priced +$4 per sq m). */
export const isRomanFabricRoom = (room) => (
  !!room && room.romanFabric === true && typesOf(room)[0] === ROMAN && canBeRoman(room.fabricInput)
);
/** The room can only be a Roman, so it uses the Roman cassettes. */
export const isRomanRoom = (room) => {
  if (splitFabrics(room && room.fabricInput).length > 0) return isRomanFabricRoom(room);
  return typesOf(room).length > 0 && typesOf(room).every(t => t === ROMAN);
};
export const isRomanRow = (row) => !!row && row.blindType === ROMAN;
/** The choice shown in the "Make this fabric as" box. */
export const makeOfRoom = (room) => (isRomanFabricRoom(room) ? ROMAN : 'Roller');

export const ROMAN_CHOICE_NEEDED = 'This fabric can be made as a Roller or a Roman.\n\nChoose one under "Make this fabric as" first.';
