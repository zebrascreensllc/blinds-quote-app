/*
 * Reads the "Our Work" photos the owner adds in the blinds app. The app saves
 * them in Firestore (users/{ownerUid}/sitePhotos = small preview + details,
 * users/{ownerUid}/sitePhotoFull = the full-size picture). The website only
 * READS them, through Firestore's public REST API - no login, no SDK.
 * No page/DOM code here, so it can be tested in Node.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZSGallery = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // Same ids/labels as src/utils/sitePhotos.js in the app.
  var BLIND_TYPES = [
    { id: 'zebra', label: 'Zebra' },
    { id: 'roller', label: 'Roller' },
    { id: 'roman', label: 'Roman' },
    { id: 'honeycomb', label: 'Honeycomb' },
    { id: 'bamboo', label: 'Bamboo' },
    { id: 'curtains', label: 'Curtains' },
    { id: 'motorized', label: 'Motorized' },
    { id: 'other', label: 'Other' }
  ];
  var LABELS = {};
  BLIND_TYPES.forEach(function (t) { LABELS[t.id] = t.label; });

  function enc(s) { return encodeURIComponent(String(s)); }

  function basePath(cfg) {
    return cfg.firestoreBase.replace(/\/+$/, '') + '/projects/' + enc(cfg.projectId) +
      '/databases/(default)/documents/users/' + enc(cfg.ownerUid);
  }

  // Newest first, one page at a time (each preview is ~50-100 KB, so the
  // website never downloads every photo up front).
  function listUrl(cfg, pageToken, pageSize) {
    var url = basePath(cfg) + '/sitePhotos?pageSize=' + (pageSize || 24) + '&orderBy=' + enc('createdAt desc');
    if (cfg.apiKey) url += '&key=' + enc(cfg.apiKey);
    if (pageToken) url += '&pageToken=' + enc(pageToken);
    return url;
  }

  function fullUrl(cfg, id) {
    var url = basePath(cfg) + '/sitePhotoFull/' + enc(id);
    if (cfg.apiKey) url += '?key=' + enc(cfg.apiKey);
    return url;
  }

  // Firestore REST wraps every value: { stringValue: 'x' } / { integerValue: '5' } ...
  function val(field) {
    if (!field || typeof field !== 'object') return null;
    if ('stringValue' in field) return field.stringValue;
    if ('integerValue' in field) return Number(field.integerValue);
    if ('doubleValue' in field) return Number(field.doubleValue);
    if ('booleanValue' in field) return !!field.booleanValue;
    if ('timestampValue' in field) return Date.parse(field.timestampValue);
    return null;
  }

  // Only ever put real picture data on the page.
  function isImageData(s) {
    return typeof s === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
  }

  function parsePhotoList(json) {
    var docs = (json && Array.isArray(json.documents)) ? json.documents : [];
    var photos = [];
    docs.forEach(function (doc) {
      var f = (doc && doc.fields) || {};
      var thumb = val(f.thumb);
      if (!isImageData(thumb)) return;
      if (val(f.hidden) === true) return;
      var id = val(f.id) || String(doc.name || '').split('/').pop();
      if (!id) return;
      var type = val(f.blindType);
      var created = val(f.createdAt);
      photos.push({
        id: String(id),
        blindType: LABELS[type] ? type : 'other',
        caption: typeof val(f.caption) === 'string' ? val(f.caption).slice(0, 140) : '',
        thumb: thumb,
        createdAt: typeof created === 'number' && !isNaN(created) ? created : 0
      });
    });
    photos.sort(function (a, b) { return b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1); });
    return photos;
  }

  function parseFullPhoto(json) {
    var img = val(json && json.fields && json.fields.image);
    return isImageData(img) ? img : null;
  }

  // Which filter buttons to show: only types that have at least one photo,
  // in the standard order.
  function typesPresent(photos) {
    return BLIND_TYPES.filter(function (t) {
      return photos.some(function (p) { return p.blindType === t.id; });
    });
  }

  return {
    BLIND_TYPES: BLIND_TYPES,
    LABELS: LABELS,
    listUrl: listUrl,
    fullUrl: fullUrl,
    parsePhotoList: parsePhotoList,
    parseFullPhoto: parseFullPhoto,
    typesPresent: typesPresent,
    isImageData: isImageData
  };
});
