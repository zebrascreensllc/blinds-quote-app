import React, { useState, useEffect, useRef } from 'react';

import { PRICING_DATA } from './data/pricingData';
import { getPricingSnapshot, DEFAULT_HUB } from './utils/constants';
import { getQuoteNamePrefix, autoDetectBlindTypes } from './utils/pricing';
import { getNextVersionNumber, findRestartedVersionChains } from './utils/quoteLineage';
import { isRangeOverride, normalizeSizeText, sizeTextProblem } from './utils/formatters';
import { pruneRooms, remapPriceKeysMulti, isBlankGroup, quoteRoomProblems, normalizeQuoteRooms } from './utils/quoteGroups';
import { buildRoomsFromSheet, resolveSheetQuote } from './utils/sheetToQuote';
import { sanitizeMotorOnlyItems, newMotorOnlyItem } from './utils/motorOnly';
import { parseUnits } from './utils/formatters';

// ✅ NEW (Phase 2): Supplier Measurements - fully isolated feature, own files,
// own storage key. Only reads the `quotes` array (never writes it) to build
// sheets from - never touches quote pricing/calculation state.
import BulkMeasurements from './components/BulkMeasurements';
import OrderAnalysis from './components/OrderAnalysis';
import MenuScreen from './components/quote/MenuScreen';
import HistoryScreen from './components/quote/HistoryScreen';
import StatisticsScreen from './components/quote/StatisticsScreen';
import BulkQuoteFormScreen from './components/quote/BulkQuoteFormScreen';
import QuoteDetailScreen from './components/quote/QuoteDetailScreen';
import { subscribeToQuotes, saveQuoteRemote, deleteQuoteRemote } from './services/quoteSync';
import { makeUndoSnapshot, applyUndo } from './utils/undo';
import { hasPendingTableEdits } from './utils/pendingEdits';

export default function BlindsQuoteApp({ uid, onLogout }) {
  const [currentView, setCurrentView] = useState('menu');
  const [quotes, setQuotes] = useState([]);
  // ✅ SAFETY: guards against overwriting stored quotes before the initial load finishes
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  // ✅ NEW: quote ids whose latest write hasn't been acknowledged by
  // Firestore's servers yet - see the sync effect below for why this
  // matters for a business that's often on weak/no signal.
  const [pendingSyncQuoteIds, setPendingSyncQuoteIds] = useState(new Set());
  // ✅ SAFETY: holds a snapshot so the most recent delete can be undone
  const [undoBuffer, setUndoBuffer] = useState(null);
  const [selectedQuote, setSelectedQuote] = useState(null);
  const [expandedPricingDetails, setExpandedPricingDetails] = useState(false);
  const [expandedQuoteTable, setExpandedQuoteTable] = useState(true);
  const [expandedPricingComparison, setExpandedPricingComparison] = useState(true);
  const [copiedId, setCopiedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedClients, setExpandedClients] = useState({});
  const [selectedVersions, setSelectedVersions] = useState(new Set());
  const [editingQuote, setEditingQuote] = useState(null);
  // ✅ FIX: "Generate Quote" had no guard against repeated clicks - a real
  // incident where a slow/stalled Firestore write with no loading feedback
  // led to the button being clicked repeatedly over 2-3 minutes, creating 22
  // separate quote versions from one intended save. Blocks re-entry while a
  // save from THIS button is already in flight, and lets BulkQuoteFormScreen
  // show "Creating..." so a click is visibly acknowledged immediately,
  // regardless of how long the actual network round-trip takes.
  const [isGeneratingQuote, setIsGeneratingQuote] = useState(false);
  // ✅ NEW: Edit pricing table fields
  const [editingTableField, setEditingTableField] = useState(null);
  // ✅ FIX: Use null as sentinel for "not edited this session" (distinct from 0 or any real value)
  // activeEditText = the RAW TEXT currently in whichever input is open (text input, not number input - avoids mobile keyboard bugs)
  const [tableEditValues, setTableEditValues] = useState({ perWindowPrices: {}, motorCost: null, smallMotorCost: null, solarCost: null, taxRate: null, otherExpenses: null, otherExpensesLabel: null, groupEdits: {}, deletedRoomIds: new Set(), deletedGroupKeys: new Set(), addedGroups: {}, hubEdits: null, motorOnlyEdits: null, fabricEdits: {}, clearedPriceKeys: new Set() });
  const [activeEditText, setActiveEditText] = useState('');
  // ✅ NEW: for range-priced windows, editing uses two separate Min/Max boxes
  // instead of one text field with a typed hyphen - simpler and fully
  // reliable regardless of what keyboard the phone shows.
  const [activeEditTextMax, setActiveEditTextMax] = useState('');
  const [priceEditMode, setPriceEditMode] = useState('fixed'); // 'fixed' | 'range'
  // (Profit Details section merged into PRICING COMPARISON above - uses expandedPricingComparison)

  const [formData, setFormData] = useState({
    clientName: '',
    clientPhone: '',
    location: '',
    date: new Date().toISOString().split('T')[0],
    hub: DEFAULT_HUB,
    // ✅ NEW: Other Expenses is now settable at creation time too, not just
    // after the fact from the saved quote's pricing screen - see
    // generateQuote() below for how this flows into editedPrices.otherExpenses.
    otherExpensesAmount: 0,
    otherExpensesLabel: '',
    rooms: [{
      id: 1,
      name: '',
      fabricInput: '',
      blindTypes: ['Roller'],
      windowGroups: [{
        id: 1,
        quantity: '',
        width: '',
        height: '',
        controlType: 'Manual',
        solar: false,
        mount: 'Inside',
        surchargeOverride: null,
        cassette: '',
        cassetteCustomText: ''
      }]
    }]
  });

  // ✅ NEW: draft auto-save. Unlike quotes (Firestore, offline-persisted,
  // survives an app kill mid-write) and Bulk Measurements/Order Analysis
  // (every field writes straight to Firestore too), formData for an
  // in-progress Quote Create/Edit lives ONLY in this React state until
  // "Generate Quote" is actually clicked - a phone screen timing out, the
  // browser reclaiming a backgrounded tab, or the app being force-closed
  // mid-conversation loses everything typed so far with no way back. This
  // mirrors it into localStorage (this device only - it never touches
  // Firestore, so it can never create a phantom quote) so it can be
  // offered back the next time the app opens.
  const draftKey = `blindsQuoteDraft_${uid}`;
  // ✅ FIX (2026-11-25): opening Edit (or Duplicate) and leaving without
  // changing anything used to save a "draft", so the next app open asked
  // "Found an unsaved quote draft... Resume it?" for nothing. The form as it
  // was loaded is kept here; a draft is only kept once it differs.
  const draftBaselineRef = useRef(null);
  const loadIntoForm = (data) => {
    draftBaselineRef.current = JSON.stringify(data);
    setFormData(data);
  };

  const hasDraftContent = (data) => {
    if (!data) return false;
    if (data.clientName?.trim() || data.clientPhone?.trim() || data.location?.trim()) return true;
    if (Array.isArray(data.motorOnlyItems) && data.motorOnlyItems.length > 0) return true;
    return (data.rooms || []).some(room =>
      room.name?.trim() || room.fabricInput?.trim() ||
      room.windowGroups?.some(g => (g.quantity && String(g.quantity).trim()) || g.width?.trim() || g.height?.trim())
    );
  };

  // Restore-on-load - runs once when uid becomes available (app open/login),
  // not on every render, so this can't re-prompt mid-session.
  useEffect(() => {
    if (!uid) return;
    try {
      const saved = localStorage.getItem(draftKey);
      if (!saved) return;
      const draft = JSON.parse(saved);
      if (!hasDraftContent(draft.formData)) {
        localStorage.removeItem(draftKey);
        return;
      }
      const name = draft.formData.clientName?.trim() || 'an unnamed client';
      const when = new Date(draft.savedAt).toLocaleString();
      const prompt = draft.editingQuoteId
        ? `Found unsaved changes to ${name}'s quote from ${when} - the app closed before they were saved.\n\nResume editing?`
        : `Found an unsaved quote draft for ${name} from ${when} - looks like the app closed before it was generated.\n\nResume it?`;
      if (window.confirm(prompt)) {
        draftBaselineRef.current = null;
        setFormData(draft.formData);
        if (draft.editingQuoteId) {
          // The quote list may not have loaded yet - re-resolved once it
          // has, in the separate effect below.
          setPendingEditingQuoteId(draft.editingQuoteId);
        }
        setCurrentView('bulkQuote');
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch (e) {
      console.error('Could not read saved draft:', e);
      localStorage.removeItem(draftKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const [pendingEditingQuoteId, setPendingEditingQuoteId] = useState(null);
  useEffect(() => {
    if (!pendingEditingQuoteId || quotes.length === 0) return;
    const match = quotes.find(q => q.id === pendingEditingQuoteId);
    if (match) setEditingQuote(match);
    setPendingEditingQuoteId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEditingQuoteId, quotes]);

  // Mirror formData to localStorage on every change (debounced) - lightweight
  // and synchronous, so this never needs its own success/failure handling
  // the way a network write would.
  useEffect(() => {
    if (!uid) return;
    const timeout = setTimeout(() => {
      const unchanged = draftBaselineRef.current !== null && JSON.stringify(formData) === draftBaselineRef.current;
      if (hasDraftContent(formData) && !unchanged) {
        try {
          localStorage.setItem(draftKey, JSON.stringify({ formData, editingQuoteId: editingQuote?.id || null, savedAt: new Date().toISOString() }));
        } catch (e) {
          console.error('Could not save draft:', e);
        }
      } else {
        localStorage.removeItem(draftKey);
      }
    }, 500);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, uid, editingQuote]);

  // ✅ CLOUD SYNC: quotes now come from Firestore in real time, not localStorage.
  // This ONE listener replaces the old load-on-mount + save-on-change +
  // rolling-backup effects entirely - Firestore's own durability and offline
  // cache take over that role. Fires immediately with whatever's cached
  // locally (works with zero signal), then again every time anything
  // changes - on THIS device or any other device signed into this account.
  useEffect(() => {
    if (!uid) return;
    const unsubscribe = subscribeToQuotes(
      uid,
      (remoteQuotes, pendingWriteIds) => {
        setQuotes(remoteQuotes);
        // ✅ NEW: which quotes have a write still sitting in the local
        // offline cache, not yet acknowledged by Firestore's servers - the
        // basis for the "Synced"/"Pending sync" indicator on Quote Detail.
        // Matters most exactly when this business needs it most: on-site
        // with weak/no signal, `updateQuotes` still resolves "success"
        // immediately (that's what makes offline editing work at all), but
        // success only means "queued locally," not "actually reached the
        // cloud yet."
        if (pendingWriteIds) setPendingSyncQuoteIds(pendingWriteIds);
        setHasLoaded(true);
        setLoadError(null);
      },
      (error) => {
        console.error('Quote sync error:', error);
        setHasLoaded(true);
        // ✅ NEW: distinct from "genuinely zero quotes" - a persistent
        // permission or connectivity problem would otherwise be silently
        // indistinguishable from an empty account, which is exactly the
        // kind of misleading state that caused real alarm last time.
        setLoadError(error?.message || 'Could not load your quotes.');
      }
    );
    return () => unsubscribe();
  }, [uid]);

  // ✅ ONE-TIME MIGRATION: if this device has quotes sitting in the OLD
  // localStorage record from before cloud sync existed, offer to upload them
  // rather than silently leaving them behind. Scoped per-uid so switching
  // accounts on the same device re-checks cleanly.
  const [migrationQuotes, setMigrationQuotes] = useState(null); // null = nothing pending; array = pending upload
  const [migrationBusy, setMigrationBusy] = useState(false);
  useEffect(() => {
    if (!uid) return;
    if (localStorage.getItem(`migratedToFirebase_${uid}`)) return;
    try {
      const saved = localStorage.getItem('blindsQuotes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMigrationQuotes(parsed);
        }
      }
    } catch (e) {
      console.error('Could not read old local quotes for migration:', e);
    }
  }, [uid]);

  const runMigration = async () => {
    if (!migrationQuotes) return;
    setMigrationBusy(true);
    // ✅ Each quote is now attempted independently - one problematic quote
    // can no longer silently block every other quote from uploading (the
    // previous version aborted the entire loop on the first failure).
    const failures = [];
    for (const q of migrationQuotes) {
      try {
        // waitForServer: this loop then marks the old local data as migrated,
        // so it must know the server really has every quote.
        await saveQuoteRemote(uid, q, { waitForServer: true });
      } catch (e) {
        console.error(`Migration failed for quote "${q.quoteName || q.id}":`, e);
        failures.push({ name: q.quoteName || q.clientName || q.id, message: e?.message || String(e) });
      }
    }
    setMigrationBusy(false);

    const succeeded = migrationQuotes.length - failures.length;
    if (failures.length === 0) {
      localStorage.setItem(`migratedToFirebase_${uid}`, 'true');
      setMigrationQuotes(null);
      alert(`✅ Uploaded all ${succeeded} quote${succeeded > 1 ? 's' : ''} to your account.`);
    } else {
      // ✅ Shows the REAL error instead of a generic "check your connection"
      // message, so the exact cause is visible instead of guessed at.
      const preview = failures.slice(0, 3).map(f => `• ${f.name}: ${f.message}`).join('\n');
      const more = failures.length > 3 ? `\n...and ${failures.length - 3} more` : '';
      alert(`Uploaded ${succeeded} of ${migrationQuotes.length} quotes.\n\n${failures.length} failed:\n${preview}${more}\n\nYour local copy is untouched either way - use the backup buttons above to be extra safe, then try again.`);
      // Only the successfully-uploaded ones shouldn't be re-sent on retry -
      // for now, leaving the full set queued keeps this simple and safe
      // (re-uploading an already-succeeded quote just overwrites it with the
      // same data, which is harmless).
    }
  };

  const skipMigration = () => {
    localStorage.setItem(`migratedToFirebase_${uid}`, 'true');
    setMigrationQuotes(null);
  };

  // ✅ SAFETY: backup buttons that live directly ON the migration screen,
  // reading straight from migrationQuotes (the OLD local data) - NOT from
  // `quotes` state, which is driven by the Firestore listener and is empty
  // until migration succeeds. This gives an off-device copy of the at-risk
  // data BEFORE touching anything, regardless of whether the upload works.
  const downloadMigrationBackup = () => {
    try {
      const payload = {
        app: 'Zebra Screens & Rollers - Blinds Quote App',
        exportedAt: new Date().toISOString(),
        quoteCount: migrationQuotes.length,
        quotes: migrationQuotes
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zebra-quotes-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('Migration backup download failed:', e);
      alert('Could not download. Try "Copy Backup" instead.');
    }
  };

  const copyMigrationBackup = async () => {
    try {
      const payload = {
        app: 'Zebra Screens & Rollers - Blinds Quote App',
        exportedAt: new Date().toISOString(),
        quoteCount: migrationQuotes.length,
        quotes: migrationQuotes
      };
      await navigator.clipboard.writeText(JSON.stringify(payload));
      alert(`✅ Backup for ${migrationQuotes.length} quotes copied. Paste into Notes or email it to yourself now, before doing anything else.`);
    } catch (e) {
      console.error('Migration backup copy failed:', e);
      alert('Could not copy. Try "Download Backup" instead.');
    }
  };

  // ✅ Diffing write-through wrapper - a drop-in replacement for the old
  // `setQuotes(newArray)` calls used throughout this file. Every existing
  // call site below keeps its EXACT same logic for building the new array;
  // only the function name changes (now awaited, since it reports success).
  // Internally, this figures out which quotes were added/changed/removed and
  // pushes exactly those writes or deletes to Firestore. `quotes` state
  // itself is only ever updated by the listener above - one source of truth,
  // no risk of local state drifting from what's actually saved.
  //
  // ✅ BUGFIX: previously, a failed write was only logged to the browser
  // console while the calling code immediately showed a "✅ success" alert
  // regardless - the exact same silent-failure shape that caused the
  // migration incident. Now returns { success, errors } so every call site
  // can tell the user the truth about whether it actually saved.
  const updateQuotes = async (newQuotesOrUpdater) => {
    const newQuotes = typeof newQuotesOrUpdater === 'function' ? newQuotesOrUpdater(quotes) : newQuotesOrUpdater;
    const oldById = new Map(quotes.map(q => [q.id, q]));
    const newIds = new Set(newQuotes.map(q => q.id));
    const errors = [];
    let queued = 0;
    const noteQueued = (r) => { if (r && r.queued) queued += 1; };

    const writes = newQuotes
      .filter(q => {
        const old = oldById.get(q.id);
        return !old || JSON.stringify(old) !== JSON.stringify(q);
      })
      .map(q => saveQuoteRemote(uid, q).then(noteQueued).catch(err => {
        console.error('Failed to save quote', q.id, err);
        errors.push({ name: q.quoteName || q.clientName || q.id, message: err?.message || String(err) });
      }));

    const deletes = [];
    oldById.forEach((q, id) => {
      if (!newIds.has(id)) {
        deletes.push(deleteQuoteRemote(uid, id).then(noteQueued).catch(err => {
          console.error('Failed to delete quote', id, err);
          errors.push({ name: q.quoteName || q.clientName || id, message: err?.message || String(err) });
        }));
      }
    });

    await Promise.all([...writes, ...deletes]);
    // queued > 0: saved on this phone, waiting for signal to upload.
    return { success: errors.length === 0, errors, queued };
  };

  // Builds the user-facing warning text for a partial/failed sync, reused by
  // every checkpoint below instead of duplicating this message six times.
  const syncFailureMessage = (errors) => {
    const preview = errors.slice(0, 3).map(e => `• ${e.name}: ${e.message}`).join('\n');
    const more = errors.length > 3 ? `\n...and ${errors.length - 3} more` : '';
    return `⚠️ Saved on this device, but ${errors.length} item${errors.length > 1 ? 's' : ''} failed to reach the cloud:\n\n${preview}${more}\n\nIt will keep retrying in the background. If this persists, check your connection - your local copy is safe either way.`;
  };

  const offlineNote = (result) => (result && result.queued
    ? '\n\n📶 No signal right now - saved on this phone. It uploads by itself when you are back online.'
    : '');

  // ✅ SAFETY: snapshot current state so the last delete can be undone
  // Holds only the quotes the action touched (see utils/undo.js), so Undo can
  // never wipe out quotes created or changed after the delete/import.
  const snapshotForUndo = (label, affectedIds) => {
    setUndoBuffer(makeUndoSnapshot(quotes, affectedIds, label));
  };

  // ✅ SAFETY: one funnel for ALL deletions. Warns clearly, names what will be
  // lost, requires a second confirmation if it would remove every version for
  // a client, and always stores an undo snapshot first.
  //
  // ✅ REAL 7-DAY TRASH: this used to hard-delete immediately (survivors were
  // written straight back, which drops the removed docs from Firestore via
  // updateQuotes' diffing) - the ONLY safety net was the single-slot,
  // in-memory undoBuffer below, which is lost on reload or on another
  // device. That directly contradicted this app's own UI text ("the app
  // also keeps 7 days of automatic backups"), which was never actually
  // backed by any code. Now a delete just sets trashedAt on the quote - it
  // stays in Firestore, filtered out of History/Statistics/Order Analysis
  // (see their `!q.trashedAt` filters), restorable from the Trash screen on
  // any device, and only genuinely removed once the 7-day sweep below finds
  // it past its expiry.
  const safeDeleteQuotes = (idsToDelete, description) => {
    const ids = new Set(idsToDelete);
    const doomed = quotes.filter(q => ids.has(q.id));
    if (doomed.length === 0) return false;

    const survivors = quotes.filter(q => !ids.has(q.id));

    // Which client folders would be emptied completely?
    const clientKey = q => `${q.clientName} - ${q.location}`;
    const doomedClients = [...new Set(doomed.map(clientKey))];
    const survivingClients = new Set(survivors.map(clientKey));
    const clientsBeingWiped = doomedClients.filter(c => !survivingClients.has(c));

    const nameList = doomed.map(q => `  • ${q.quoteName || q.version}`).join('\n');
    const message = `Delete ${doomed.length} quote${doomed.length > 1 ? 's' : ''}?\n\n${nameList}\n\nMoves to Trash for 7 days (restorable from any device), then permanently deleted.`;

    if (!window.confirm(message)) return false;

    // Second, louder confirmation when an entire client would disappear
    if (clientsBeingWiped.length > 0) {
      const warning =
        `⚠️ THIS REMOVES ENTIRE CLIENT${clientsBeingWiped.length > 1 ? 'S' : ''} FROM YOUR ACTIVE LIST\n\n` +
        clientsBeingWiped.map(c => `  • ${c}`).join('\n') +
        `\n\nNo active versions will remain for ${clientsBeingWiped.length > 1 ? 'these clients' : 'this client'} - ` +
        `they'll sit in Trash for 7 days if you change your mind.\n\n` +
        `Are you sure?`;
      if (!window.confirm(warning)) return false;
    }

    snapshotForUndo(description || `Deleted ${doomed.length} quote(s)`, doomed.map(q => q.id));
    const trashedAt = new Date().toISOString();
    // .then() here (not await) deliberately keeps this function's return
    // value synchronous, since the buttons calling this rely on getting
    // true/false immediately to know whether to clear selection/close the
    // view. The cloud-sync outcome is still reported - just slightly after.
    updateQuotes(quotes.map(q => (ids.has(q.id) ? { ...q, trashedAt } : q))).then(result => {
      if (!result.success) alert(syncFailureMessage(result.errors));
    });
    return true;
  };

  // ✅ NEW: bring a trashed quote back - just clears trashedAt, nothing else
  // about the quote changes. Omits the key entirely (not setting it to
  // undefined) so this stays Firestore-safe.
  const restoreQuotes = (idsToRestore) => {
    const ids = new Set(idsToRestore);
    // ✅ FIX: this was the only Trash/Archive-style action with no failure
    // feedback at all - if the sync failed (offline, permission error), the
    // button just silently did nothing, same failure class as every other
    // "checkpoint operation with no success check" bug this app has hit.
    // Every sibling action here (safeDeleteQuotes, undoLastDelete,
    // archiveQuoteLineage) already reports a failed sync; this now matches.
    // ✅ FIX: only ever cleared trashedAt - if this quote had ALSO picked up
    // `archived: true` (e.g. from archiveQuoteLineage sweeping it in while it
    // was already trashed, before that function excluded trashed versions),
    // "Restore" would silently leave it hidden under Archived instead of
    // back in the active list, with nothing on screen explaining why a just-
    // restored quote still isn't visible. Restoring should unambiguously
    // mean "back to active," so clear both flags here regardless of how it
    // ended up in this state.
    return updateQuotes(quotes.map(q => {
      if (!ids.has(q.id)) return q;
      const { trashedAt, archived, ...rest } = q;
      return rest;
    })).then(result => {
      if (!result.success) alert(syncFailureMessage(result.errors));
      return result;
    });
  };

  // ✅ NEW: skip the wait - immediately, permanently deletes (used by both
  // "Delete Forever Now" in the Trash screen and the 7-day sweep below).
  // This is the only path that actually removes a quote from Firestore.
  const permanentlyDeleteQuotes = (idsToDelete) => {
    const ids = new Set(idsToDelete);
    // ✅ FIX: this was the one destructive, no-undo action in the whole
    // Trash/Archive family with zero success feedback anywhere - its "Delete
    // Forever" button in HistoryScreen.js fires this and shows nothing
    // whether it worked or not. If the write fails (offline, permission
    // error), the quote can still be sitting in Firestore with no on-screen
    // sign the "permanent" delete didn't actually happen. Same
    // syncFailureMessage pattern every sibling action here already uses.
    return updateQuotes(quotes.filter(q => !ids.has(q.id))).then(result => {
      if (!result.success) alert(syncFailureMessage(result.errors));
      return result;
    });
  };

  // ✅ NEW: 7-day sweep - since there's no server/cron for a client-only app,
  // this runs opportunistically whenever quotes load or change, so the
  // actual deletion happens "next time the app is open after 7 days have
  // passed," not at the exact instant. Silent (no alert) since this is
  // background cleanup, not a user-initiated action.
  useEffect(() => {
    if (!hasLoaded || quotes.length === 0) return;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const expiredIds = quotes
      .filter(q => q.trashedAt && (now - new Date(q.trashedAt).getTime()) > sevenDaysMs)
      .map(q => q.id);
    if (expiredIds.length === 0) return;
    permanentlyDeleteQuotes(expiredIds).catch(err => console.error('Trash sweep failed:', err));
    // Deliberately only reacts to quotes/hasLoaded - permanentlyDeleteQuotes
    // is recreated every render (not memoized, matching this file's other
    // handlers), but always closes over the current `quotes`, so omitting
    // it here just avoids re-running this sweep on every unrelated render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, hasLoaded]);

  // ✅ REPAIR (2026-11-14): before this fix, correcting a client's name on an
  // edit (Harshita v7 -> Harshitha) restarted the version count at v1. Once
  // the quotes load, any such restarted chain is renumbered to continue its
  // own history (that v1 becomes v8). Only the version label changes - never
  // prices, rooms or dates. Runs by itself and is a no-op once fixed, so it
  // is safe on several devices at once (they all compute the same result).
  const versionRepairRunning = useRef(false);
  useEffect(() => {
    if (!hasLoaded || quotes.length === 0 || versionRepairRunning.current) return;
    const repaired = findRestartedVersionChains(quotes);
    if (repaired.length === 0) return;
    versionRepairRunning.current = true;
    const byId = new Map(repaired.map(q => [q.id, q]));
    updateQuotes(quotes.map(q => byId.get(q.id) || q))
      .then(result => { if (!result.success) console.error('Version repair failed:', result.errors); })
      .catch(err => console.error('Version repair failed:', err))
      .finally(() => { versionRepairRunning.current = false; });
    // Same reasoning as the Trash sweep above: only reacts to quotes/hasLoaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, hasLoaded]);

  // ✅ SAFETY: restore the pre-delete snapshot
  const undoLastDelete = () => {
    if (!undoBuffer) return;
    const label = undoBuffer.label || 'last delete';
    updateQuotes(applyUndo(quotes, undoBuffer)).then(result => {
      alert(result.success ? `✅ Undone: ${label}. Nothing else was changed.` : syncFailureMessage(result.errors));
    });
    setUndoBuffer(null);
  };

  // ✅ NEW: archive every version of a quote lineage - hides it from
  // History/Statistics/Order Analysis without deleting it (no expiry,
  // unlike Trash). Applies to the WHOLE lineage rather than just the one
  // version being viewed, since leaving some versions archived and others
  // not would still show the client in the active list.
  const archiveQuoteLineage = (quote) => {
    const lineageId = quote.lineageId || quote.id;
    // ✅ FIX: same bug class as the stale-version-warning fix - a version
    // already in Trash is already hidden from the active list, so counting
    // it here overstates "will be hidden", and worse, stamping `archived:
    // true` onto it means that if it's later restored from Trash (which only
    // clears trashedAt, not archived - see restoreQuotes below), it comes
    // back still invisible with no indication why. Skip trashed versions
    // entirely; only touch ones actually active or already archived.
    const versionsInLineage = quotes.filter(q => (q.lineageId || q.id) === lineageId && !q.trashedAt);
    const versionCount = versionsInLineage.length;
    if (!window.confirm(`Archive "${quote.quoteName || quote.clientName}"?\n\nAll ${versionCount} version(s) will be hidden from your active list and Statistics - never deleted. Unarchive anytime from History > Archived.`)) return;
    const idsToArchive = new Set(versionsInLineage.map(q => q.id));
    updateQuotes(quotes.map(q => (idsToArchive.has(q.id) ? { ...q, archived: true } : q))).then(result => {
      if (!result.success) alert(syncFailureMessage(result.errors));
    });
    setSelectedQuote(null);
    setCurrentView('history');
  };

  const unarchiveQuoteLineage = (quote) => {
    const lineageId = quote.lineageId || quote.id;
    // ✅ FIX: same gap as restoreQuotes above - had no failure feedback at
    // all, unlike its sibling archiveQuoteLineage. Matched to it now.
    return updateQuotes(quotes.map(q => ((q.lineageId || q.id) === lineageId ? { ...q, archived: false } : q))).then(result => {
      if (!result.success) alert(syncFailureMessage(result.errors));
      return result;
    });
  };

  // ✅ BACKUP: download every quote as a JSON file
  const exportBackup = () => {
    try {
      const payload = {
        app: 'Zebra Screens & Rollers - Blinds Quote App',
        exportedAt: new Date().toISOString(),
        quoteCount: quotes.length,
        quotes
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zebra-quotes-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('Export failed:', e);
      alert('Could not download the backup file. Try "Copy Backup" instead and paste it somewhere safe.');
    }
  };

  // ✅ BACKUP: copy backup text to clipboard (most reliable route on iPhone —
  // paste into Notes, Mail, or Messages to keep an off-device copy)
  const copyBackupToClipboard = async () => {
    try {
      const payload = {
        app: 'Zebra Screens & Rollers - Blinds Quote App',
        exportedAt: new Date().toISOString(),
        quoteCount: quotes.length,
        quotes
      };
      await navigator.clipboard.writeText(JSON.stringify(payload));
      alert(`✅ Backup for ${quotes.length} quotes copied. Paste it into Notes or email it to yourself now.`);
    } catch (e) {
      console.error('Clipboard copy failed:', e);
      alert('Could not copy to clipboard. Try "Download Backup" instead.');
    }
  };

  // ✅ BACKUP: restore from a backup file, merging rather than replacing
  const importBackup = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const incoming = Array.isArray(parsed) ? parsed : parsed.quotes;
        if (!Array.isArray(incoming)) {
          alert('That file does not look like a Zebra quotes backup.');
          return;
        }
        const existingIds = new Set(quotes.map(q => q.id));
        const newOnes = incoming.filter(q => q && q.id && !existingIds.has(q.id));
        if (newOnes.length === 0) {
          alert(`Backup read successfully, but all ${incoming.length} quotes are already on this device. Nothing to add.`);
          return;
        }
        if (!window.confirm(`Restore ${newOnes.length} quote(s) from this backup?\n\nExisting quotes will be kept — this only adds what is missing.`)) return;
        snapshotForUndo('Imported backup', newOnes.map(q => q.id));
        const result = await updateQuotes([...quotes, ...newOnes]);
        alert(result.success ? `✅ Restored ${newOnes.length} quote(s).` : syncFailureMessage(result.errors));
      } catch (err) {
        console.error('Import failed:', err);
        alert('Could not read that backup file. Make sure it is the .json file exported from this app.');
      }
    };
    reader.readAsText(file);
  };

  // Closing or reloading the page with unsaved quote-screen changes: let the
  // browser ask first (the in-app buttons ask with their own message).
  const quoteScreenUnsaved = !!selectedQuote && (hasPendingTableEdits(tableEditValues) || (!!editingTableField && activeEditText !== ''));
  useEffect(() => {
    if (!quoteScreenUnsaved) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; return ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [quoteScreenUnsaved]);

  // ✅ CRITICAL FIX: Reset editing state when viewing a different quote
  useEffect(() => {
    // Reset editing state whenever a different quote is selected
    setTableEditValues({ perWindowPrices: {}, motorCost: null, smallMotorCost: null, solarCost: null, taxRate: null, otherExpenses: null, otherExpensesLabel: null, groupEdits: {}, deletedRoomIds: new Set(), deletedGroupKeys: new Set(), addedGroups: {}, hubEdits: null, motorOnlyEdits: null, fabricEdits: {}, clearedPriceKeys: new Set() });
    setEditingTableField(null);
    setActiveEditText('');
    setActiveEditTextMax('');
    setPriceEditMode('fixed');
  }, [selectedQuote?.id]);

  const generateQuote = async () => {
    // ✅ FIX: block re-entry while a save from this exact button is already
    // in flight - see isGeneratingQuote declaration above for the incident
    // this addresses (22 duplicate versions from repeated clicks with no
    // feedback during a slow save).
    if (isGeneratingQuote) return;

    if (!formData.clientName || !formData.clientPhone) {
      alert('Please fill client name and phone');
      return;
    }

    // ✅ NEW: same gap as the Supplier Measurements "Start blank" sheet fix -
    // starting a brand new quote (not a new version - editingQuote is null)
    // for a client/location that already has an active quote previously
    // created a silent duplicate lineage with zero warning. A real risk on
    // a phone switching between jobs on-site. Case-insensitive match on
    // clientName + location, excluding trashed/archived so an old, no-
    // longer-relevant quote doesn't nag every time. Confirms, doesn't
    // block - a legitimate repeat/re-quote for the same client+location
    // does happen.
    if (!editingQuote) {
      const existingActive = quotes.find(q =>
        !q.trashedAt && !q.archived &&
        (q.clientName || '').trim().toLowerCase() === formData.clientName.trim().toLowerCase() &&
        (q.location || '').trim().toLowerCase() === (formData.location || '').trim().toLowerCase()
      );
      if (existingActive) {
        const proceed = window.confirm(`An active quote for "${existingActive.clientName} - ${existingActive.location}" already exists (${existingActive.quoteName || existingActive.version}).\n\nCreate a separate, new quote for this client anyway?`);
        if (!proceed) return;
      }
    }

    // ✅ FIX: a Min-Max price ESTIMATE saved while a room had no exact fabric
    // (only a blind type) is a placeholder, not a deliberate quote. Editing
    // the quote and assigning a real fabric used to carry that old range
    // forward untouched (editedPrices is copied wholesale below), so the new
    // version kept showing the stale range instead of pricing from the fabric
    // - the Bulk Assign Fabric tool on the detail screen already offered to
    // clear these, but this Edit-form path never did. Same ask-first rule as
    // there: never silently drop a manual price, and only RANGE overrides are
    // eligible (a fixed custom price is an intentional quote and is kept).
    // ✅ FIX: a window group with no width AND no height (added by mistake,
    // or left over after deciding to add a room instead) used to be saved and
    // PRICED as a phantom ~1.5 sq ft window (about $132-$144 extra). Such
    // groups - and any room left with nothing in it - are now dropped here.
    // pruneRooms also re-keys saved per-window prices, because they are filed
    // by position and dropping an earlier group would otherwise slide a price
    // onto the wrong window.
    // Check every window before saving: quantity a whole number of 1 or more
    // (blank = 1), width and height both present and readable. Sizes are
    // tidied (35-1/2 / 35½ -> 35 1/2); on Edit an untouched size keeps its
    // saved text so the older quote's price never shifts on its own.
    const savedRoomsById = new Map(((editingQuote && editingQuote.rooms) || []).map(r => [r.id, r]));
    const keepSavedText = (room, group, field) => {
      if (!editingQuote || typeof group._origIdx !== 'number') return undefined;
      const savedGroup = savedRoomsById.get(room.id)?.windowGroups?.[group._origIdx];
      return savedGroup ? savedGroup[field] : undefined;
    };
    const checkSize = (room, group, field) => {
      const saved = keepSavedText(room, group, field);
      if (saved !== undefined && String(saved) === String(group[field] ?? '') && String(saved).trim()) return null;
      return sizeTextProblem(group[field]);
    };
    const roomsToCheck = formData.rooms.map(r => ({ ...r, windowGroups: (r.windowGroups || []).filter(g => !isBlankGroup(g)) }));
    const problems = [];
    roomsToCheck.forEach(r => {
      const found = quoteRoomProblems([r], () => null);
      problems.push(...found);
      const roomName = String(r.name || '').trim() || 'A room';
      r.windowGroups.forEach((g, gi) => {
        const where = r.windowGroups.length > 1 ? `${roomName}, size ${gi + 1}` : roomName;
        ['width', 'height'].forEach(field => {
          const pr = checkSize(r, g, field);
          if (pr) problems.push(`${where}: ${field} ${pr === 'missing' ? 'is missing' : `"${g[field]}" ${pr}`}`);
        });
      });
    });
    if (problems.length > 0) {
      alert(`Please fix these before saving:\n\n${problems.slice(0, 8).map(p => `• ${p}`).join('\n')}${problems.length > 8 ? `\n...and ${problems.length - 8} more` : ''}\n\nSizes are in inches, e.g. 35, 35 1/2, 35.5 or 2'11".`);
      return;
    }
    const pruned = pruneRooms(normalizeQuoteRooms(formData.rooms, normalizeSizeText, keepSavedText), (room, group) => isBlankGroup(group));
    // Motor-only orders (no blinds) are a quote of their own: no window needed.
    const cleanMotorOnlyItems = sanitizeMotorOnlyItems(formData.motorOnlyItems);
    if (pruned.rooms.length === 0 && cleanMotorOnlyItems.length === 0) {
      alert('Please enter at least one window with a width and height, or add a motor-only item.');
      return;
    }
    const cleanRooms = pruned.rooms;
    // Multi: one saved group may have been split into several in the form (Generate
    // Quote from a measurement sheet) - every piece keeps the window's price.
    const savedPricesRemapped = editingQuote ? remapPriceKeysMulti(editingQuote.editedPrices?.perWindowPrices, pruned.keyTargets) : {};

    const staleRangeKeys = [];
    if (editingQuote) {
      const savedPrices = savedPricesRemapped;
      cleanRooms.forEach(room => {
        const hasExactFabric = (room.fabricInput || '').split(',').some(f => f.trim());
        if (!hasExactFabric) return;
        (room.windowGroups || []).forEach((group, groupIdx) => {
          const priceKey = `${room.id}_${groupIdx}`;
          if (isRangeOverride(savedPrices[priceKey])) staleRangeKeys.push(priceKey);
        });
      });
    }
    let clearStaleRanges = false;
    if (staleRangeKeys.length > 0) {
      const plural = staleRangeKeys.length > 1;
      clearStaleRanges = window.confirm(`${staleRangeKeys.length} window${plural ? 's' : ''} ${plural ? 'have' : 'has a'} manually-set price ESTIMATE${plural ? 's' : ''} (a range) from before a fabric was chosen.\n\nClear ${plural ? 'those estimates' : 'that estimate'} so the new version shows exact pricing from the fabric you picked instead of the old range?\n\nCancel keeps the old estimate exactly as it is.`);
    }

    setIsGeneratingQuote(true);
    try {
    // Determine quote name prefix based on ACTUAL FABRICS entered, not selected blind types
    const quoteNamePrefix = cleanRooms.length > 0 ? getQuoteNamePrefix(cleanRooms, PRICING_DATA) : 'Motors';
    
    // ✅ BUGFIX: `quotes` was missing here, which threw a TypeError and silently
    // broke quote creation entirely. Always pass the quotes array.
    // ✅ BUGFIX (2026-11-14): an edit continues its OWN quote's version chain
    // (by lineageId), not whatever the typed name + address happens to have -
    // correcting "Harshita" to "Harshitha" on v7 used to save v1, not v8.
    const editingLineageId = editingQuote ? (editingQuote.lineageId || editingQuote.id) : null;
    const newVersion = `v${getNextVersionNumber(formData.clientName, formData.location, quotes, editingLineageId)}`;
    
    // Create quote name based on fabrics
    const quoteName = `${formData.clientName}-${formData.location}-${quoteNamePrefix}-quote-${newVersion}`;
    
    // Capture pricing snapshot once for all quotes
    const pricingSnapshot = getPricingSnapshot();

    // Create a SINGLE quote (not multiple)
    // ✅ CRITICAL BUGFIX (data loss): previously a new version REUSED editingQuote.id,
    // so every version of a quote shared one ID. Because delete matches on ID,
    // deleting one version silently deleted EVERY version sharing that ID —
    // which is how a whole client folder disappeared. Every version now gets a
    // guaranteed-unique ID. `lineageId` preserves the "same quote" relationship
    // for grouping/history without ever being used to match deletions.
    const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    // ✅ NEW: Other Expenses is entered as two flat fields on formData (see
    // the form's own state above) purely for simple input binding - it's
    // never meant to live at the quote's top level. Pulled out here so the
    // spread below can't leave stray otherExpensesAmount/otherExpensesLabel
    // fields sitting next to editedPrices.otherExpenses, which is the only
    // place every other consumer (QuoteDetailScreen, invoiceExport, etc.)
    // actually reads it from.
    const { otherExpensesAmount, otherExpensesLabel, ...restFormData } = formData;

    const quoteData = {
      ...restFormData,
      rooms: cleanRooms,
      // The form lets the hub quantity box be empty while typing; never save it empty.
      hub: sanitizeHub(restFormData.hub),
      // Motor-only items (no blinds): always an array, each with its own price.
      motorOnlyItems: cleanMotorOnlyItems,
      // Identity fields come AFTER the spread so they can never be clobbered
      id: uniqueId,
      lineageId: editingQuote ? (editingQuote.lineageId || editingQuote.id) : uniqueId,
      quoteName: quoteName,
      version: newVersion,
      // Editing a quote saved before ESTIMATE_BY_BLIND_TYPE existed keeps its old
      // (all-fabrics) estimate in the new version, so a quote that may already
      // have been sent doesn't change price just because it was edited.
      // Same idea for the tall-window S3 PLUS cassette charge: an older quote
      // keeps not charging it (a cassette CHOSEN in the edit is still charged).
      pricing: {
        ...pricingSnapshot,
        ...((editingQuote && editingQuote.pricing?.ESTIMATE_BY_BLIND_TYPE !== true) ? { ESTIMATE_BY_BLIND_TYPE: false } : {}),
        ...((editingQuote && editingQuote.pricing?.CHARGE_AUTO_S3_CASSETTE !== true) ? { CHARGE_AUTO_S3_CASSETTE: false } : {})
      },
      createdDate: editingQuote ? editingQuote.createdDate : new Date().toISOString(),
      updatedDate: new Date().toISOString(),
      status: 'quote',
      // ✅ BUGFIX (major): quoteData never included editedPrices at all, so
      // editing a window's dimensions/motor/solar via the form and saving as
      // a new version silently wiped every manually-adjusted price - motor
      // cost, solar cost, tax rate, and every per-window override - back to
      // freshly recalculated defaults, identical to v1. Now carries the
      // previous version's adjustments forward unchanged.
      //
      // One tradeoff worth knowing: if you resize or otherwise change a
      // SPECIFIC window that already had its own manual price override, that
      // override carries forward as-is too - it won't automatically reflect
      // the new size. Worth a quick check on that one window after this kind
      // of edit; everything else carries forward correctly untouched.
      //
      // ✅ NEW: Other Expenses used to only be settable AFTER a quote existed
      // (via the pricing screen's own editor) - "Generate Quote from this
      // Sheet" and brand-new Quote Create had no way to set it at all. Now
      // merges in whatever this form's own Other Expenses fields hold,
      // preserving every OTHER carried-forward override (motor/solar/tax/
      // per-window prices) untouched.
      editedPrices: {
        ...(editingQuote ? editingQuote.editedPrices : {}),
        // Per-window prices follow their window to its (possibly new) position;
        // stale range estimates are removed too when confirmed above.
        ...(editingQuote ? {
          perWindowPrices: Object.fromEntries(
            Object.entries(savedPricesRemapped).filter(([k]) => !(clearStaleRanges && staleRangeKeys.includes(k)))
          )
        } : {}),
        otherExpenses: { amount: otherExpensesAmount || 0, label: (otherExpensesLabel || '').trim() || undefined }
      }
    };

    // Create new version without archiving - keep all versions visible
    const result = await updateQuotes([...quotes, quoteData]);
    if (!result.success) {
      // Firestore refused the write outright (it never reached the phone's
      // offline copy either). Stay on the form so nothing typed is lost -
      // resetting here used to throw the whole quote away.
      const reason = result.errors.slice(0, 2).map(e => e.message).join('\n');
      alert(`⚠️ This quote could not be saved, so the form is kept as it is.\n\n${reason}\n\nPlease try Generate again in a moment.`);
      return;
    }
    alert(editingQuote
      ? `✅ Quote updated successfully! New version created (${quoteNamePrefix}-${newVersion})${offlineNote(result)}`
      : `✅ Quote created successfully!\n\n${quoteNamePrefix.toUpperCase()}${offlineNote(result)}`);

    resetForm();
    setEditingQuote(null);
    // Open the quote just saved (it used to go back to the menu, so the next
    // step - checking prices, copying it to the client - meant finding it in
    // Pull Existing Quote first). Back from there goes to the quote list.
    // JSON round-trip: the same plain shape the real-time listener delivers.
    setSelectedQuote(JSON.parse(JSON.stringify(quoteData)));
    setCurrentView('history');
    } finally {
      setIsGeneratingQuote(false);
    }
  };

  const resetForm = () => {
    draftBaselineRef.current = null;
    setFormData({
      clientName: '',
      clientPhone: '',
      location: '',
      date: new Date().toISOString().split('T')[0],
      hub: DEFAULT_HUB,
      motorOnlyItems: [],
      otherExpensesAmount: 0,
      otherExpensesLabel: '',
      rooms: [{
        id: 1,
        name: '',
        fabricInput: '',
        blindTypes: ['Roller'],
        windowGroups: [{
          id: 1,
          quantity: '',
          width: '',
          height: '',
          controlType: 'Manual',
          solar: false,
          mount: 'Inside',
          surchargeOverride: null,
          cassette: '',
          cassetteCustomText: ''
        }]
      }]
    });
    // Whether this reset is a successful Generate, an explicit Cancel, or
    // starting a fresh blank quote, the draft this replaces is no longer
    // useful - clearing it here (one choke point) stops it from resurfacing
    // as a stale "resume?" prompt next time the app opens.
    try { localStorage.removeItem(`blindsQuoteDraft_${uid}`); } catch (e) { /* ignore */ }
  };

  // Normalizes a quote's rooms into the shape the form expects, filling in
  // any fields missing from older/incomplete data. Shared by loadQuoteForEdit
  // (editing this exact quote) and duplicateQuote (cloning it into a new one)
  // so the two can never drift into handling old data differently.
  const sanitizeQuoteRooms = (rooms) => {
    const sanitized = (rooms || []).map(room => ({
      ...room,
      id: room.id || 1,
      name: room.name || '',
      fabricInput: room.fabricInput || '',
      blindTypes: Array.isArray(room.blindTypes) ? room.blindTypes : ['Roller'],
      windowGroups: (room.windowGroups || []).map(g => ({
        ...g,
        id: g.id || 1,
        quantity: g.quantity || '',
        width: g.width || '',
        height: g.height || '',
        controlType: g.controlType || 'Manual',
        // Small motor (2026-11-26); older quotes have none = regular motor.
        motorSize: g.motorSize || '',
        solar: g.solar || false,
        mount: g.mount || 'Inside',
        surchargeOverride: g.surchargeOverride !== undefined ? g.surchargeOverride : null,
        // Quotes saved before the cassette option have none: '' = Standard.
        cassette: g.cassette || '',
        cassetteCustomText: g.cassetteCustomText || ''
      }))
    }));
    return sanitized.length > 0 ? sanitized : [{
      id: 1,
      name: '',
      fabricInput: '',
      blindTypes: ['Roller'],
      windowGroups: [{
        id: 1,
        quantity: '',
        width: '',
        height: '',
        controlType: 'Manual',
        solar: false,
        mount: 'Inside',
        surchargeOverride: null,
        cassette: '',
        cassetteCustomText: ''
      }]
    }];
  };

  // Normalizes hub - older quotes saved before this field existed just
  // won't have it at all, so this fills in the same default a brand new
  // quote starts with rather than leaving it undefined.
  const sanitizeHub = (hub) => (hub && typeof hub === 'object'
    ? { included: !!hub.included, quantity: parseInt(hub.quantity) || 1, price: typeof hub.price === 'number' ? hub.price : DEFAULT_HUB.price }
    : DEFAULT_HUB);

  const loadQuoteForEdit = (quote) => {
    try {
      loadIntoForm({
        clientName: quote.clientName || '',
        clientPhone: quote.clientPhone || '',
        location: quote.location || '',
        date: quote.date || new Date().toISOString().split('T')[0],
        hub: sanitizeHub(quote.hub),
        motorOnlyItems: sanitizeMotorOnlyItems(quote.motorOnlyItems),
        // ✅ NEW: prefill from whatever was already set (either at the
        // original creation, or edited later from the pricing screen) - see
        // generateQuote() for how this merges back into editedPrices.
        otherExpensesAmount: typeof quote.editedPrices?.otherExpenses?.amount === 'number' ? quote.editedPrices.otherExpenses.amount : 0,
        otherExpensesLabel: quote.editedPrices?.otherExpenses?.label || '',
        // Tag each group with its position in the SAVED quote so saved prices
        // can follow their window if groups are removed (see quoteGroups.js).
        rooms: sanitizeQuoteRooms(quote.rooms).map(r => ({ ...r, windowGroups: r.windowGroups.map((g, i) => ({ ...g, _origIdx: i })) }))
      });
      setEditingQuote(quote);
      // Edit goes through the bulk-first Quote Create form (same formData/
      // generateQuote underneath - generateQuote already branches on
      // editingQuote to create a new version instead of a new quote).
      setCurrentView('bulkQuote');
    } catch (error) {
      console.error('Error loading quote for edit:', error);
      alert('❌ Error loading quote. Please try again.');
    }
  };

  // ✅ NEW: clones an existing quote's client info + rooms into a fresh
  // Quote Create draft - a brand new quote (own lineageId, v1), not a new
  // version of the original. Handy for a repeat client or a similar job
  // instead of rebuilding the room/fabric setup from scratch. editingQuote
  // stays null so generateQuote treats this as a new quote, and the date
  // resets to today rather than carrying over the original's date.
  const duplicateQuote = (quote) => {
    try {
      loadIntoForm({
        clientName: quote.clientName || '',
        clientPhone: quote.clientPhone || '',
        location: quote.location || '',
        date: new Date().toISOString().split('T')[0],
        hub: sanitizeHub(quote.hub),
        // A motor-only order is part of the job itself (like its windows), so
        // a duplicate keeps it - with fresh ids.
        motorOnlyItems: sanitizeMotorOnlyItems(quote.motorOnlyItems).map(it => ({ ...it, id: newMotorOnlyItem(it.kind).id })),
        // Deliberately NOT carried forward - same reasoning as editedPrices
        // never carrying to a duplicate (see the doc comment above): a charge
        // specific to the original job (e.g. old blind removal) shouldn't
        // silently reappear on an unrelated new one.
        otherExpensesAmount: 0,
        otherExpensesLabel: '',
        rooms: sanitizeQuoteRooms(quote.rooms)
      });
      setEditingQuote(null);
      setCurrentView('bulkQuote');
    } catch (error) {
      console.error('Error duplicating quote:', error);
      alert('❌ Error duplicating quote. Please try again.');
    }
  };

  // "Generate Quote from this Sheet" (Supplier Measurements). Two cases, see
  // utils/sheetToQuote.js:
  //  - The sheet was pulled from ONE quote: open that quote in the Edit form
  //    (saves as its next version) with the sheet's real measurements in place
  //    of the rough sizes. Client name/phone/location, hub, other expenses and
  //    every saved price (motor/solar/tax, per-window prices) carry over - the
  //    owner reported having to retype these for a sheet pulled from a v6 quote.
  //  - Otherwise (Start blank, combined sheet, source quote deleted): a fresh
  //    Quote Create draft from the rows alone, as before.
  // The confirm lives here (not in the sheet screen) because only here are
  // the quotes available to say which case applies.
  const generateQuoteFromSheet = (sheet) => {
    try {
      const detect = (fabricInput) => autoDetectBlindTypes(fabricInput, PRICING_DATA);
      // Which existing quote this sheet becomes the next version of - one
      // function covers every way a sheet can be made (pulled, pulled from an
      // old/trashed version, started blank, combined). See sheetToQuote.js.
      const resolved = resolveSheetQuote(sheet, quotes, parseUnits);

      if (resolved.quote) {
        const quote = resolved.quote;
        const { rooms, unmeasured, extraRows, motorOnlyItems } = buildRoomsFromSheet(resolved.sheet, quote, detect);
        const label = quote.quoteName || `${quote.clientName} ${quote.version || ''}`.trim();
        const notes = [];
        if (quote.trashedAt) notes.push('Note: that quote is in Trash.');
        if (unmeasured > 0) notes.push(`${unmeasured} window${unmeasured === 1 ? ' has' : 's have'} no measurement yet and keep${unmeasured === 1 ? 's' : ''} the quote's size.`);
        // Motor-only rows aren't windows: they become the quote's motor-only items.
        const total = (sheet.rows || []).filter(r => !r.motorOnly).length;
        if (resolved.how === 'newer') notes.push(`This sheet was made from "${resolved.fromName}"; the newest version is used so later price changes are kept.`);
        if (typeof resolved.matched === 'number') {
          // Windows were lined up with the quote by room name and size.
          notes.push(`${resolved.matched} of ${total} window${total === 1 ? '' : 's'} matched a window on that quote by room name and size${resolved.matched < total ? ' - the rest are added as new rooms with no saved price' : ''}.`);
        } else if (extraRows > 0) {
          notes.push(`${extraRows} window${extraRows === 1 ? '' : 's'} added in this sheet will be added to the quote.`);
        }
        const message = (resolved.how === 'client' ? `This client already has a quote: "${label}".\n\n` : '') +
          `Make a new version of "${label}" using this sheet's measurements?\n\n` +
          `Client name, phone, address, hub, other expenses and your saved prices are copied from that quote. ` +
          `Window sizes, fabric, motor and solar${motorOnlyItems.length ? ', and the motor-only items,' : ''} come from this sheet.` +
          (notes.length ? `\n\n${notes.join('\n')}` : '') +
          `\n\nYou can review everything before saving.`;
        const useQuote = window.confirm(message);
        // Blank sheet: Cancel still lets them make a separate new quote below.
        if (!useQuote && resolved.how !== 'client') return;
        if (useQuote) {
          if (rooms.length === 0 && motorOnlyItems.length === 0) {
            alert('This sheet has no windows to put on a quote.');
            return;
          }
          setFormData({
            clientName: quote.clientName || '',
            clientPhone: quote.clientPhone || '',
            // The quote's own location (not the sheet's address box) - keeps the
            // quote's address; the new version number follows the quote's lineage.
            location: quote.location || '',
            date: quote.date || new Date().toISOString().split('T')[0],
            hub: sanitizeHub(quote.hub),
            motorOnlyItems,
            otherExpensesAmount: typeof quote.editedPrices?.otherExpenses?.amount === 'number' ? quote.editedPrices.otherExpenses.amount : 0,
            otherExpensesLabel: quote.editedPrices?.otherExpenses?.label || '',
            // A motors-only sheet still gets one empty room to type into (left out on save).
            rooms: rooms.length > 0 ? rooms : [{
              id: 1, name: '', fabricInput: '', blindTypes: ['Roller'],
              windowGroups: [{ id: 1, quantity: '', width: '', height: '', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }]
            }]
          });
          setEditingQuote(quote);
          setCurrentView('bulkQuote');
          return;
        }
      }

      const why = resolved.how === 'client'
        ? 'Make a separate NEW quote instead (not a new version)?\n\n'
        : resolved.reason === 'multiple'
        ? 'This sheet combines several quotes, so it can\'t be turned into one of them.\n\n'
        : resolved.reason === 'missing'
          ? 'The quote this sheet came from no longer exists.\n\n'
          : '';
      if (!window.confirm(`${why}Build a new quote from this sheet's windows (location, size, fabric, motor, solar, motor-only items)?\n\nYou'll still need to add the client's phone number and review pricing before generating the quote.`)) return;

      const { rooms, motorOnlyItems } = buildRoomsFromSheet(sheet, null, detect);
      setFormData({
        clientName: sheet.clientNames?.[0] || '',
        clientPhone: '',
        location: sheet.address || '',
        date: new Date().toISOString().split('T')[0],
        hub: DEFAULT_HUB,
        motorOnlyItems,
        otherExpensesAmount: 0,
        otherExpensesLabel: '',
        rooms: rooms.length > 0 ? rooms : [{
          id: 1, name: '', fabricInput: '', blindTypes: ['Roller'],
          windowGroups: [{ id: 1, quantity: '', width: '', height: '', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }]
        }]
      });
      setEditingQuote(null);
      setCurrentView('bulkQuote');
    } catch (error) {
      console.error('Error generating quote from sheet:', error);
      alert('❌ Could not build a quote from this sheet. Please try again.');
    }
  };

  // ✅ MIGRATION GATE: if quotes were found sitting in this device's old
  // localStorage record, offer to upload them before showing the normal app -
  // makes sure nothing from before cloud sync gets silently left behind.
  if (migrationQuotes) {
    return (
      <div style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px' }}>
        <div style={{ maxWidth: '400px', width: '100%', background: '#2a2a2a', border: '1px solid #d4af37', borderRadius: '12px', padding: '28px' }}>
          <h2 style={{ color: '#d4af37', fontSize: '18px', fontWeight: 'bold', marginBottom: '12px' }}>Found quotes on this device</h2>
          <p style={{ color: '#ccc', fontSize: '14px', marginBottom: '16px', lineHeight: '1.5' }}>
            This device has <strong>{migrationQuotes.length}</strong> quote{migrationQuotes.length > 1 ? 's' : ''} saved from before cloud sync. Upload {migrationQuotes.length > 1 ? 'them' : 'it'} to your account now so {migrationQuotes.length > 1 ? "they're" : "it's"} available on every device?
          </p>

          {/* ✅ SAFETY: an off-device copy, reachable right here, before anything
              else happens - regardless of whether the upload below works. */}
          <div style={{ padding: '10px', marginBottom: '16px', background: '#1a2a2a', border: '1px solid #2a5a5a', borderRadius: '8px' }}>
            <p style={{ color: '#7dd3fc', fontSize: '12px', fontWeight: 'bold', marginBottom: '8px' }}>🛟 Get a safety copy first (recommended)</p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={downloadMigrationBackup} style={{ flex: 1, padding: '10px', borderRadius: '6px', background: '#0e7490', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}>⬇️ Download</button>
              <button onClick={copyMigrationBackup} style={{ flex: 1, padding: '10px', borderRadius: '6px', background: '#0e7490', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}>📋 Copy</button>
            </div>
          </div>

          <button
            onClick={runMigration}
            disabled={migrationBusy}
            style={{ width: '100%', padding: '14px', borderRadius: '8px', background: '#4ade80', color: '#000', border: 'none', fontWeight: 'bold', fontSize: '15px', cursor: migrationBusy ? 'default' : 'pointer', opacity: migrationBusy ? 0.6 : 1, marginBottom: '10px' }}
          >
            {migrationBusy ? 'Uploading...' : `Upload ${migrationQuotes.length} Quote${migrationQuotes.length > 1 ? 's' : ''}`}
          </button>
          <button
            onClick={skipMigration}
            disabled={migrationBusy}
            style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'none', color: '#888', border: '1px solid #555', fontWeight: 'bold', fontSize: '14px', cursor: migrationBusy ? 'default' : 'pointer' }}
          >
            Skip (don't ask again on this device)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {currentView === 'menu' && (
        <MenuScreen onLogout={onLogout} quotes={quotes} resetForm={resetForm} setCurrentView={setCurrentView} setEditingQuote={setEditingQuote} />
      )}
      {currentView === 'bulkQuote' && (
        <BulkQuoteFormScreen
          formData={formData}
          setFormData={setFormData}
          generateQuote={generateQuote}
          isGeneratingQuote={isGeneratingQuote}
          resetForm={resetForm}
          editingQuote={editingQuote}
          setEditingQuote={setEditingQuote}
          setCurrentView={setCurrentView}
        />
      )}
      {currentView === 'history' && (
        selectedQuote ? (
          <QuoteDetailScreen
            activeEditText={activeEditText}
            activeEditTextMax={activeEditTextMax}
            copiedId={copiedId}
            editingTableField={editingTableField}
            expandedPricingComparison={expandedPricingComparison}
            expandedPricingDetails={expandedPricingDetails}
            expandedQuoteTable={expandedQuoteTable}
            archiveQuoteLineage={archiveQuoteLineage}
            duplicateQuote={duplicateQuote}
            loadQuoteForEdit={loadQuoteForEdit}
            pendingSyncQuoteIds={pendingSyncQuoteIds}
            priceEditMode={priceEditMode}
            quotes={quotes}
            uid={uid}
            safeDeleteQuotes={safeDeleteQuotes}
            selectedQuote={selectedQuote}
            setActiveEditText={setActiveEditText}
            setActiveEditTextMax={setActiveEditTextMax}
            setCopiedId={setCopiedId}
            setEditingTableField={setEditingTableField}
            setExpandedPricingComparison={setExpandedPricingComparison}
            setExpandedPricingDetails={setExpandedPricingDetails}
            setExpandedQuoteTable={setExpandedQuoteTable}
            setPriceEditMode={setPriceEditMode}
            setSelectedQuote={setSelectedQuote}
            setTableEditValues={setTableEditValues}
            syncFailureMessage={syncFailureMessage}
            tableEditValues={tableEditValues}
            updateQuotes={updateQuotes}
          />
        ) : (
          <HistoryScreen
            copyBackupToClipboard={copyBackupToClipboard}
            expandedClients={expandedClients}
            exportBackup={exportBackup}
            hasLoaded={hasLoaded}
            importBackup={importBackup}
            loadError={loadError}
            loadQuoteForEdit={loadQuoteForEdit}
            permanentlyDeleteQuotes={permanentlyDeleteQuotes}
            quotes={quotes}
            restoreQuotes={restoreQuotes}
            safeDeleteQuotes={safeDeleteQuotes}
            searchQuery={searchQuery}
            selectedVersions={selectedVersions}
            setCurrentView={setCurrentView}
            setExpandedClients={setExpandedClients}
            setSearchQuery={setSearchQuery}
            setSelectedQuote={setSelectedQuote}
            setSelectedVersions={setSelectedVersions}
            undoBuffer={undoBuffer}
            undoLastDelete={undoLastDelete}
            unarchiveQuoteLineage={unarchiveQuoteLineage}
          />
        )
      )}
      {currentView === 'statistics' && <StatisticsScreen quotes={quotes} setCurrentView={setCurrentView} uid={uid} />}
      {currentView === 'bulkMeasurements' && <BulkMeasurements quotes={quotes} onBack={() => setCurrentView('menu')} uid={uid} generateQuoteFromSheet={generateQuoteFromSheet} />}
      {currentView === 'analysis' && <OrderAnalysis quotes={quotes} onBack={() => setCurrentView('menu')} uid={uid} />}
    </div>
  );
}
