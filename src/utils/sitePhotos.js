// "Our Work" photos for the public website (website/ folder).
//
// Each photo is TWO Firestore documents, both under users/{uid}/:
//   sitePhotos/{id}    - small preview + details. The website lists these.
//   sitePhotoFull/{id} - the full-size picture, loaded only when a visitor
//                        opens one photo (so the website stays fast on phones).
// Same "photo as a JPEG data URL inside a document" approach as the Order
// Analysis invoice photo (utils/imageUtils.js) - no Firebase Storage needed,
// and it works offline like every other write in this app.
//
// These two collections (and only these) are publicly readable - see
// firestore.rules. Nothing else in users/{uid} is.
//
// Keep SITE_PHOTO_TYPES ids in step with website/js/gallery-data.js.

export const SITE_PHOTO_TYPES = [
  { id: 'zebra', label: 'Zebra' },
  { id: 'roller', label: 'Roller' },
  { id: 'roman', label: 'Roman' },
  { id: 'honeycomb', label: 'Honeycomb' },
  { id: 'bamboo', label: 'Bamboo' },
  { id: 'curtains', label: 'Curtains' },
  { id: 'motorized', label: 'Motorized' },
  { id: 'other', label: 'Other' }
];

export const SITE_PHOTO_COLLECTION = 'sitePhotos';
export const SITE_PHOTO_FULL_COLLECTION = 'sitePhotoFull';
export const CAPTION_MAX = 120;

// Picture sizes. The full picture must stay well under Firestore's 1 MB
// per-document limit; the preview is what every visitor downloads for the
// grid, so it is kept small.
export const FULL_PHOTO = { maxDimension: 1600, maxLength: 880 * 1024, startQuality: 0.82 };
export const THUMB_PHOTO = { maxDimension: 560, maxLength: 110 * 1024, startQuality: 0.74 };

const TYPE_IDS = new Set(SITE_PHOTO_TYPES.map(t => t.id));

export function isSitePhotoType(id) {
  return TYPE_IDS.has(id);
}

export function sitePhotoTypeLabel(id) {
  const t = SITE_PHOTO_TYPES.find(x => x.id === id);
  return t ? t.label : 'Other';
}

export function cleanCaption(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, CAPTION_MAX);
}

export function makeSitePhotoId(now = Date.now(), rand = Math.random) {
  return `sp_${now.toString(36)}_${Math.floor(rand() * 1e9).toString(36)}`;
}

// Identifies "the same file picked again" (same name, size and date).
export function sourceKeyForFile(file) {
  if (!file) return '';
  return [file.name || '', file.size || 0, file.lastModified || 0].join('|');
}

function isJpegDataUrl(s) {
  return typeof s === 'string' && s.startsWith('data:image/');
}

// Builds the two documents for one new photo. Throws on bad input so a
// broken photo is never half-saved.
export function buildSitePhotoDocs({ id, blindType, caption, thumb, image, sourceKey, now = Date.now() }) {
  if (!id) throw new Error('A photo needs an id.');
  if (!isSitePhotoType(blindType)) throw new Error('Please choose what kind of blinds are in the photo.');
  if (!isJpegDataUrl(thumb) || !isJpegDataUrl(image)) throw new Error('This photo could not be read.');
  const meta = {
    id,
    blindType,
    caption: cleanCaption(caption),
    thumb,
    createdAt: now,
    sourceKey: sourceKey || ''
  };
  const full = { id, image };
  return { meta, full };
}

// The only fields the owner can change after adding a photo.
export function editSitePhoto(meta, { blindType, caption, showFirst, now = Date.now() }) {
  const next = { ...meta };
  if (blindType !== undefined) {
    if (!isSitePhotoType(blindType)) throw new Error('Please choose what kind of blinds are in the photo.');
    next.blindType = blindType;
  }
  if (caption !== undefined) next.caption = cleanCaption(caption);
  if (showFirst) next.createdAt = now;
  return next;
}

// Newest first - the same order the website uses.
export function sortSitePhotos(photos) {
  return [...(photos || [])].filter(p => p && p.id).sort((a, b) => {
    const d = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    if (d) return d;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function findDuplicateSource(photos, sourceKey) {
  if (!sourceKey) return null;
  return (photos || []).find(p => p && p.sourceKey === sourceKey) || null;
}
