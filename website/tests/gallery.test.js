const test = require('node:test');
const assert = require('node:assert');
const G = require('../js/gallery-data.js');

const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const doc = (id, f) => ({ name: `projects/p/databases/(default)/documents/users/u/sitePhotos/${id}`, fields: f });
const s = v => ({ stringValue: v });
const i = v => ({ integerValue: String(v) });

test('urls: newest first, paged, owner-scoped, encoded', () => {
  const cfg = { firestoreBase: 'https://firestore.googleapis.com/v1/', projectId: 'proj', apiKey: 'k', ownerUid: 'u/1' };
  const u = G.listUrl(cfg, 'tok', 24);
  assert.ok(u.startsWith('https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents/users/u%2F1/sitePhotos?'));
  assert.ok(u.includes('pageSize=24') && u.includes('orderBy=createdAt%20desc') && u.includes('key=k') && u.includes('pageToken=tok'));
  assert.strictEqual(G.fullUrl(cfg, 'sp 1'), 'https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents/users/u%2F1/sitePhotoFull/sp%201?key=k');
});

test('parsing: sorts newest first, skips broken, hidden or unsafe entries', () => {
  const list = G.parsePhotoList({ documents: [
    doc('a', { id: s('a'), thumb: s(IMG), blindType: s('zebra'), caption: s('Living room'), createdAt: i(100) }),
    doc('b', { id: s('b'), thumb: s(IMG), blindType: s('roman'), createdAt: i(300) }),
    doc('c', { id: s('c'), thumb: s('javascript:alert(1)'), blindType: s('zebra'), createdAt: i(400) }),
    doc('d', { id: s('d'), thumb: s('https://evil.example/x.jpg'), createdAt: i(500) }),
    doc('e', { id: s('e'), thumb: s(IMG), blindType: s('mystery'), createdAt: i(200) }),
    doc('f', { id: s('f'), thumb: s(IMG), hidden: { booleanValue: true }, createdAt: i(600) }),
    doc('g', { thumb: s(IMG), blindType: s('bamboo') }),
    { fields: null }, null
  ] });
  assert.deepStrictEqual(list.map(p => p.id), ['b', 'e', 'a', 'g']);
  assert.strictEqual(list.find(p => p.id === 'e').blindType, 'other');
  assert.strictEqual(list.find(p => p.id === 'g').createdAt, 0);
  assert.strictEqual(list.find(p => p.id === 'a').caption, 'Living room');
  assert.deepStrictEqual(G.parsePhotoList({}), []);
  assert.deepStrictEqual(G.parsePhotoList(null), []);
});

test('filters only list types that have photos, in standard order', () => {
  const t = G.typesPresent([{ blindType: 'roman' }, { blindType: 'zebra' }, { blindType: 'roman' }]);
  assert.deepStrictEqual(t.map(x => x.id), ['zebra', 'roman']);
});

test('full picture', () => {
  assert.strictEqual(G.parseFullPhoto({ fields: { image: s(IMG) } }), IMG);
  assert.strictEqual(G.parseFullPhoto({ fields: { image: s('data:text/html;base64,PHNjcmlwdD4=') } }), null);
  assert.strictEqual(G.parseFullPhoto({}), null);
});

test('same type ids as the app', () => {
  const fs = require('fs');
  const app = fs.readFileSync(require('path').join(__dirname, '../../src/utils/sitePhotos.js'), 'utf8');
  const ids = [...app.matchAll(/\{ id: '([a-z]+)', label/g)].map(m => m[1]);
  assert.deepStrictEqual(ids, G.BLIND_TYPES.map(t => t.id));
});
