import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Trash2, X } from 'lucide-react';
import { compressImageToDataUrl } from '../utils/imageUtils';
import {
  SITE_PHOTO_TYPES, CAPTION_MAX, FULL_PHOTO, THUMB_PHOTO,
  buildSitePhotoDocs, editSitePhoto, sortSitePhotos, sitePhotoTypeLabel,
  makeSitePhotoId, sourceKeyForFile, findDuplicateSource
} from '../utils/sitePhotos';
import { subscribeToSitePhotos, addSitePhotoRemote, updateSitePhotoRemote, deleteSitePhotoRemote } from '../services/sitePhotoSync';

// "Website Photos": the owner adds pictures of finished jobs from the phone,
// and they appear in the website's "Our Work" section. Photos can be added
// right after a job or any time later; with no signal they are kept on the
// phone and go up when signal returns (same offline cache as quotes).
//
// photos state is only ever set by the Firestore listener (same rule as
// quotes/sheets) - every change goes through sitePhotoSync.

const gold = '#d4af37';
const card = { background: '#2a2a2a', border: '1px solid #3a3a3a', borderRadius: '12px', padding: '16px', marginBottom: '16px' };
const label = { display: 'block', color: '#ccc', fontSize: '14px', fontWeight: 600, marginBottom: '8px' };
const input = { width: '100%', padding: '12px', borderRadius: '8px', fontSize: '16px', background: '#1a1a1a', border: '1px solid #555', color: '#fff', boxSizing: 'border-box' };
const chip = (on) => ({ padding: '9px 14px', borderRadius: '999px', fontSize: '14px', cursor: 'pointer', border: `1px solid ${on ? gold : '#555'}`, background: on ? gold : '#1a1a1a', color: on ? '#000' : '#ddd', fontWeight: on ? 700 : 500 });
const btn = (bg, color = '#000') => ({ padding: '14px 16px', borderRadius: '10px', border: 'none', background: bg, color, fontSize: '16px', fontWeight: 700, cursor: 'pointer', width: '100%' });

export default function WebsitePhotos({ uid, onBack }) {
  const [photos, setPhotos] = useState([]);
  const [pendingIds, setPendingIds] = useState(new Set());
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [blindType, setBlindType] = useState('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(null); // { done, total }
  const [result, setResult] = useState(null);       // { added, queued, errors: [] }
  const [typeHint, setTypeHint] = useState(false);

  const [editing, setEditing] = useState(null);     // photo being edited
  const [editType, setEditType] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileRef = useRef(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!uid) return undefined;
    const unsubscribe = subscribeToSitePhotos(
      uid,
      (items, pending) => {
        setPhotos(sortSitePhotos(items));
        setPendingIds(pending || new Set());
        setHasLoaded(true);
        setLoadError(null);
      },
      (error) => {
        setHasLoaded(true);
        setLoadError(error?.message || 'Could not load your website photos.');
      }
    );
    return () => unsubscribe();
  }, [uid]);

  // Leaving while photos are still being prepared would lose the rest.
  useEffect(() => {
    if (!uploading) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  const handleBack = () => {
    if (uploading && !window.confirm('Photos are still being added. Leave anyway? The rest will not be added.')) return;
    onBack();
  };

  const openPicker = () => {
    if (!blindType) { setTypeHint(true); return; }
    setTypeHint(false);
    if (fileRef.current) fileRef.current.click();
  };

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || busyRef.current) return;
    if (!blindType) { setTypeHint(true); return; }

    // Same photo picked again?
    const dupes = files.filter(f => findDuplicateSource(photos, sourceKeyForFile(f)));
    let toAdd = files;
    if (dupes.length) {
      const keep = window.confirm(
        dupes.length === files.length
          ? (files.length === 1 ? 'This photo is already on your website. Add it again?' : 'These photos are already on your website. Add them again?')
          : `${dupes.length} of these ${files.length} photos are already on your website. Add those again too?\n\nOK = add all, Cancel = skip the ones already added`
      );
      if (!keep) toAdd = files.filter(f => !dupes.includes(f));
      if (!toAdd.length) return;
    }

    busyRef.current = true;
    setResult(null);
    const typeAtStart = blindType;
    const captionAtStart = caption;
    const errors = [];
    let added = 0;
    let queued = false;
    setUploading({ done: 0, total: toAdd.length });
    // Keeps the picked order on the website (first picked shown first). Taken
    // once, before the loop: shrinking each photo takes time, so Date.now()
    // inside the loop would put later photos in front.
    const batchStart = Date.now();
    for (let i = 0; i < toAdd.length; i++) {
      const file = toAdd[i];
      const name = file.name || `Photo ${i + 1}`;
      try {
        if (file.type && !file.type.startsWith('image/')) throw new Error('This is not a photo.');
        const image = await compressImageToDataUrl(file, { ...FULL_PHOTO, tooLargeMessage: 'This photo is too large even after shrinking it.' });
        const thumb = await compressImageToDataUrl(file, { ...THUMB_PHOTO, tooLargeMessage: 'This photo is too large even after shrinking it.' });
        const createdAt = batchStart + (toAdd.length - i);
        const docs = buildSitePhotoDocs({
          id: makeSitePhotoId(createdAt), blindType: typeAtStart, caption: captionAtStart,
          thumb, image, sourceKey: sourceKeyForFile(file), now: createdAt
        });
        const res = await addSitePhotoRemote(uid, docs);
        if (res && res.queued) queued = true;
        added += 1;
      } catch (err) {
        errors.push(`${name}: ${err?.message || 'could not be added.'}`);
      }
      setUploading({ done: i + 1, total: toAdd.length });
    }
    setUploading(null);
    busyRef.current = false;
    setResult({ added, queued, errors });
    if (added) setCaption('');
  };

  const startEdit = (p) => {
    setEditing(p);
    setEditType(p.blindType);
    setEditCaption(p.caption || '');
  };

  const saveEdit = async ({ showFirst = false } = {}) => {
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    try {
      const next = editSitePhoto(editing, { blindType: editType, caption: editCaption, showFirst });
      await updateSitePhotoRemote(uid, next);
      setEditing(null);
    } catch (err) {
      window.alert(`Could not save: ${err?.message || 'please try again.'}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const removePhoto = async () => {
    if (!editing || savingEdit) return;
    if (!window.confirm('Remove this photo from your website? This cannot be undone.')) return;
    setSavingEdit(true);
    try {
      await deleteSitePhotoRemote(uid, editing.id);
      setEditing(null);
    } catch (err) {
      window.alert(`Could not remove the photo: ${err?.message || 'please try again.'} It is still on your website.`);
    } finally {
      setSavingEdit(false);
    }
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      window.prompt('Copy your Website ID:', uid);
    }
  };

  return (
    <div style={{ background: '#1a1a1a', minHeight: '100vh', padding: '16px', color: '#fff' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
          <button onClick={handleBack} aria-label="Back" style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: '8px' }}><ArrowLeft size={24} /></button>
          <div>
            <h1 style={{ fontSize: '22px', margin: 0 }}>Website Photos</h1>
            <p style={{ color: '#999', fontSize: '13px', margin: '2px 0 0' }}>Shown in &ldquo;Our Work&rdquo; on your website</p>
          </div>
        </div>

        <div style={card}>
          <h2 style={{ fontSize: '17px', margin: '0 0 4px' }}>Add photos of a finished job</h2>
          <p style={{ color: '#aaa', fontSize: '13px', margin: '0 0 14px' }}>Add them now or any time later. Avoid photos that show people, house numbers or anything private.</p>

          <span style={label}>1. What is in these photos?</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: typeHint ? '6px' : '16px' }}>
            {SITE_PHOTO_TYPES.map(t => (
              <button key={t.id} type="button" onClick={() => { setBlindType(t.id); setTypeHint(false); }} style={chip(blindType === t.id)} aria-pressed={blindType === t.id}>{t.label}</button>
            ))}
          </div>
          {typeHint && <p style={{ color: '#ff8a80', fontSize: '13px', margin: '0 0 14px' }}>Choose one first, so visitors can filter your photos.</p>}

          <label style={label} htmlFor="sp-caption">2. Short note <span style={{ color: '#888', fontWeight: 400 }}>(optional)</span></label>
          <input id="sp-caption" style={{ ...input, marginBottom: '16px' }} value={caption} maxLength={CAPTION_MAX} onChange={e => setCaption(e.target.value)} placeholder="e.g. Motorized zebra blinds, Flower Mound" />

          <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display: 'none' }} />
          <button type="button" onClick={openPicker} disabled={!!uploading} style={{ ...btn(uploading ? '#666' : gold), display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: uploading ? 'wait' : 'pointer' }}>
            <Camera size={20} />
            {uploading ? `Adding photo ${Math.min(uploading.done + 1, uploading.total)} of ${uploading.total}...` : '3. Choose photos'}
          </button>

          {result && (
            <div role="status" style={{ marginTop: '12px', fontSize: '14px' }}>
              {result.added > 0 && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#1f3326', color: '#a5d6a7', marginBottom: '6px' }}>
                  {result.added === 1 ? '1 photo added' : `${result.added} photos added`}
                  {result.queued ? ' - saved on this phone; it will appear on the website once you have signal.' : ' to your website.'}
                </div>
              )}
              {result.errors.length > 0 && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#3a2323', color: '#ffb4ab' }}>
                  {result.errors.map((er, i) => <div key={i}>Not added - {er}</div>)}
                </div>
              )}
            </div>
          )}
        </div>

        <h2 style={{ fontSize: '17px', margin: '24px 0 10px' }}>
          On your website {hasLoaded && !loadError ? `(${photos.length})` : ''}
        </h2>
        {!hasLoaded && <p style={{ color: '#999' }}>Loading your photos...</p>}
        {loadError && <p style={{ color: '#ff8a80' }}>Could not load your photos: {loadError}</p>}
        {hasLoaded && !loadError && photos.length === 0 && (
          <p style={{ color: '#999', fontSize: '14px' }}>No photos yet. Until you add some, the website simply hides the &ldquo;Our Work&rdquo; section.</p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
          {photos.map(p => (
            <button key={p.id} type="button" onClick={() => startEdit(p)} style={{ position: 'relative', padding: 0, border: '1px solid #3a3a3a', borderRadius: '10px', overflow: 'hidden', background: '#2a2a2a', cursor: 'pointer', textAlign: 'left' }}>
              <img src={p.thumb} alt={p.caption || sitePhotoTypeLabel(p.blindType)} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' }} />
              <div style={{ padding: '6px 8px', fontSize: '12px' }}>
                <div style={{ color: gold, fontWeight: 700 }}>{sitePhotoTypeLabel(p.blindType)}</div>
                {p.caption && <div style={{ color: '#bbb', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.caption}</div>}
              </div>
              {pendingIds.has(p.id) && (
                <span style={{ position: 'absolute', top: '6px', left: '6px', background: 'rgba(0,0,0,.75)', color: '#ffd54f', fontSize: '11px', padding: '3px 7px', borderRadius: '999px' }}>Waiting for signal</span>
              )}
            </button>
          ))}
        </div>

        <details style={{ ...card, marginTop: '28px' }}>
          <summary style={{ cursor: 'pointer', color: '#ccc', fontSize: '14px', fontWeight: 600 }}>Website setup (needed once)</summary>
          <p style={{ color: '#aaa', fontSize: '13px', margin: '12px 0 8px' }}>Your Website ID connects these photos to your website. Send it to Claude once when setting the website up.</p>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <code style={{ flex: 1, background: '#1a1a1a', padding: '10px', borderRadius: '8px', fontSize: '13px', wordBreak: 'break-all', color: '#eee' }}>{uid}</code>
            <button type="button" onClick={copyId} style={{ padding: '10px 14px', borderRadius: '8px', border: `1px solid ${gold}`, background: 'transparent', color: gold, cursor: 'pointer', fontWeight: 600 }}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </details>
      </div>

      {editing && (
        <div role="dialog" aria-modal="true" aria-label="Edit photo" onClick={e => { if (e.target === e.currentTarget && !savingEdit) setEditing(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.75)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#222', width: '100%', maxWidth: '640px', maxHeight: '92vh', overflowY: 'auto', borderRadius: '16px 16px 0 0', padding: '16px 16px calc(16px + env(safe-area-inset-bottom))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h2 style={{ fontSize: '17px', margin: 0 }}>Edit photo</h2>
              <button type="button" onClick={() => !savingEdit && setEditing(null)} aria-label="Close" style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: '6px' }}><X size={22} /></button>
            </div>
            <img src={editing.thumb} alt="" style={{ width: '100%', maxHeight: '38vh', objectFit: 'contain', borderRadius: '10px', background: '#111', marginBottom: '14px' }} />
            <span style={label}>What is in this photo?</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
              {SITE_PHOTO_TYPES.map(t => (
                <button key={t.id} type="button" onClick={() => setEditType(t.id)} style={chip(editType === t.id)} aria-pressed={editType === t.id}>{t.label}</button>
              ))}
            </div>
            <label style={label} htmlFor="sp-edit-caption">Short note</label>
            <input id="sp-edit-caption" style={{ ...input, marginBottom: '16px' }} value={editCaption} maxLength={CAPTION_MAX} onChange={e => setEditCaption(e.target.value)} placeholder="Optional" />
            <div style={{ display: 'grid', gap: '10px' }}>
              <button type="button" disabled={savingEdit} onClick={() => saveEdit()} style={btn(gold)}>{savingEdit ? 'Saving...' : 'Save'}</button>
              <button type="button" disabled={savingEdit} onClick={() => saveEdit({ showFirst: true })} style={btn('#3a3a3a', '#fff')}>Save and show this photo first</button>
              <button type="button" disabled={savingEdit} onClick={removePhoto} style={{ ...btn('transparent', '#ff8a80'), border: '1px solid #ff8a80', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}><Trash2 size={18} /> Remove from website</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
