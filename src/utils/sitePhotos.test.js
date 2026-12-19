import {
  SITE_PHOTO_TYPES, buildSitePhotoDocs, editSitePhoto, sortSitePhotos, cleanCaption,
  makeSitePhotoId, sourceKeyForFile, findDuplicateSource, sitePhotoTypeLabel, CAPTION_MAX,
  FULL_PHOTO, THUMB_PHOTO
} from './sitePhotos';

const IMG = 'data:image/jpeg;base64,AAAA';

describe('website photos', () => {
  test('a new photo becomes a small listed doc + a separate full picture doc', () => {
    const { meta, full } = buildSitePhotoDocs({ id: 'sp_1', blindType: 'zebra', caption: '  Living   room ', thumb: IMG, image: IMG + 'BB', sourceKey: 'a|1|2', now: 50 });
    expect(meta).toEqual({ id: 'sp_1', blindType: 'zebra', caption: 'Living room', thumb: IMG, createdAt: 50, sourceKey: 'a|1|2' });
    expect(full).toEqual({ id: 'sp_1', image: IMG + 'BB' });
    expect(meta.image).toBeUndefined(); // the website list never downloads full pictures
    expect(Object.values(meta).some(v => v === undefined)).toBe(false); // Firestore rejects undefined
  });

  test('refuses to half-save a broken photo', () => {
    expect(() => buildSitePhotoDocs({ id: 'x', blindType: '', thumb: IMG, image: IMG })).toThrow(/choose/);
    expect(() => buildSitePhotoDocs({ id: 'x', blindType: 'shutters', thumb: IMG, image: IMG })).toThrow(/choose/);
    expect(() => buildSitePhotoDocs({ id: 'x', blindType: 'roller', thumb: '', image: IMG })).toThrow(/read/);
    expect(() => buildSitePhotoDocs({ id: 'x', blindType: 'roller', thumb: IMG, image: 'https://x/y.jpg' })).toThrow(/read/);
    expect(() => buildSitePhotoDocs({ blindType: 'roller', thumb: IMG, image: IMG })).toThrow(/id/);
    const ok = buildSitePhotoDocs({ id: 'x', blindType: 'roller', thumb: IMG, image: IMG });
    expect(ok.meta.caption).toBe('');
    expect(ok.meta.sourceKey).toBe('');
  });

  test('edit changes only type/caption; "show first" moves it to the front', () => {
    const p = { id: 'a', blindType: 'zebra', caption: 'Old', thumb: IMG, createdAt: 10, sourceKey: 'k' };
    expect(editSitePhoto(p, { blindType: 'roman', caption: ' New ' })).toEqual({ ...p, blindType: 'roman', caption: 'New' });
    expect(editSitePhoto(p, { showFirst: true, now: 999 }).createdAt).toBe(999);
    expect(() => editSitePhoto(p, { blindType: 'nope' })).toThrow();
    expect(p.blindType).toBe('zebra'); // original not changed
  });

  test('newest first, stable, ignores junk', () => {
    const out = sortSitePhotos([{ id: 'b', createdAt: 5 }, null, { id: 'a', createdAt: 5 }, { id: 'c', createdAt: 9 }, { id: 'd' }, {}]);
    expect(out.map(p => p.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(sortSitePhotos(undefined)).toEqual([]);
  });

  test('captions are tidy and capped', () => {
    expect(cleanCaption(null)).toBe('');
    expect(cleanCaption('a\n\tb')).toBe('a b');
    expect(cleanCaption('x'.repeat(500))).toHaveLength(CAPTION_MAX);
  });

  test('same file picked twice is spotted; different files are not', () => {
    const f = { name: 'IMG_1.jpg', size: 2000, lastModified: 7 };
    const key = sourceKeyForFile(f);
    expect(findDuplicateSource([{ id: 'a', sourceKey: key }], key)).toBeTruthy();
    expect(findDuplicateSource([{ id: 'a', sourceKey: key }], sourceKeyForFile({ ...f, size: 2001 }))).toBeNull();
    expect(findDuplicateSource([{ id: 'a', sourceKey: '' }], '')).toBeNull();
    expect(sourceKeyForFile(null)).toBe('');
  });

  test('ids are unique and safe for a URL', () => {
    const ids = new Set(Array.from({ length: 500 }, (_, i) => makeSitePhotoId(1000 + (i % 3))));
    expect(ids.size).toBeGreaterThan(495);
    ids.forEach(id => expect(id).toMatch(/^sp_[a-z0-9]+_[a-z0-9]+$/));
  });

  test('labels and size limits', () => {
    expect(sitePhotoTypeLabel('honeycomb')).toBe('Honeycomb');
    expect(sitePhotoTypeLabel('zzz')).toBe('Other');
    expect(SITE_PHOTO_TYPES.map(t => t.id)).toContain('curtains');
    expect(FULL_PHOTO.maxLength).toBeLessThan(1000 * 1024); // Firestore 1 MB per document
    expect(THUMB_PHOTO.maxLength).toBeLessThan(FULL_PHOTO.maxLength);
  });
});
