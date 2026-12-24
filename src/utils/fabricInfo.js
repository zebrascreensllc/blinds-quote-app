// What a typed fabric number actually is, in words, so the owner can check it
// before it goes on a window (2026-12-24, owner's request: honeycomb fabrics
// come in different cell sizes, and one can't stand in for another).
// Everything comes from the price lists; nothing is guessed.
import { getBlindTypeFromFabric } from './pricing';
import { HONEYCOMB, findHoneycombFabric, looksLikeHoneycombFabric, honeycombCellSizes } from './honeycomb';

const splitFabrics = (text) => [...new Set(String(text || '').split(',').map(f => f.trim().toUpperCase()).filter(Boolean))];

// The supplier's 2027 list has no single / dual cell column.
export const CELL_TYPE_NOTE = "Single or dual cell: not in the supplier's list, please ask them.";

/** One entry per typed number: { number, honeycomb, text: "Honeycomb, 26 mm Blackout" | "Zebra" | "not in the fabric list" }. */
export function describeFabrics(fabricText) {
  return splitFabrics(fabricText).map(number => {
    const fabric = findHoneycombFabric(number);
    if (fabric) return { number, honeycomb: true, text: `${HONEYCOMB}, ${fabric.name}` };
    if (looksLikeHoneycombFabric(number)) return { number, honeycomb: true, text: `${HONEYCOMB}, but this number is not in the supplier's list, so its size is unknown` };
    return { number, honeycomb: false, text: getBlindTypeFromFabric(number) || 'not in the fabric list' };
  });
}

export const fabricLines = (fabricText) => describeFabrics(fabricText).map(f => `${f.number}: ${f.text}`);

/**
 * Honeycomb fabrics whose cell size can't match a honeycomb fabric in
 * `fabricText`. others: [{ name, fabricText }] - the rest of the same job.
 * One line per fabric: "93042A (38 mm) in Living".
 */
export function otherCellSizes(fabricText, others) {
  const typed = splitFabrics(fabricText).map(honeycombCellSizes).filter(s => s.length > 0);
  if (typed.length === 0) return [];
  const differs = (sizes) => sizes.length > 0 && typed.some(t => !t.some(s => sizes.includes(s)));
  const lines = new Map();
  (others || []).forEach(o => splitFabrics(o.fabricText).forEach(number => {
    const sizes = honeycombCellSizes(number);
    if (!differs(sizes)) return;
    const key = `${number} (${sizes.join(' / ')} mm)`;
    lines.set(key, [...new Set([...(lines.get(key) || []), String(o.name || '').trim() || 'another room'])]);
  }));
  return [...lines].map(([key, names]) => `${key} in ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}`);
}

/** The typed text itself mixes cell sizes ("93020A, 93042A"). */
export const mixesCellSizes = (fabricText) => {
  const all = splitFabrics(fabricText).map(honeycombCellSizes).filter(s => s.length > 0);
  return all.some(a => all.some(b => !a.some(s => b.includes(s))));
};

/**
 * The question asked before a honeycomb fabric is applied, or null when the
 * text has no honeycomb fabric (nothing extra is asked for the other blinds).
 */
export function honeycombConfirmMessage(fabricText, others, targetText) {
  if (!describeFabrics(fabricText).some(f => f.honeycomb)) return null;
  const parts = ['Please check the fabric:', fabricLines(fabricText).join('\n'), CELL_TYPE_NOTE];
  if (mixesCellSizes(fabricText)) parts.push('⚠️ These fabrics have different cell sizes.');
  const different = otherCellSizes(fabricText, others);
  if (different.length > 0) parts.push(`⚠️ Different cell size from other windows in this job:\n${different.join('\n')}`);
  parts.push(`Apply to ${targetText}?`);
  return parts.join('\n\n');
}
