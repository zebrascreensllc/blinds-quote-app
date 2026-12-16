import React, { useState } from 'react';
import { Copy, Check, Edit2, Trash2, Share2, Files, Archive } from 'lucide-react';
import { buildInvoiceLineItems } from '../../utils/invoiceExport';
import InvoiceDialog from './InvoiceDialog';
import { quotesWithInvoiceNumber, cleanRecord } from '../../utils/invoiceNumber';
import { isOptionRoom } from '../../utils/pricing';
import { expandQuoteIntoRows } from '../../utils/measurementUtils';
import { sheetToExcelBuffer } from '../../utils/xlsxExport';
import { hasBadQty } from '../../utils/quoteGroups';

// Extracted from QuoteDetailScreen.js (part of the same size-driven split
// that pulled out CurrentPricingSection.js/PricingDetailsSection.js) - close
// relocation, not a rewrite: same variable names, same structure, only the
// closed-over values are now explicit props instead of direct closure
// access. Every action available from the bottom of the quote screen:
// Create Invoice, the two Excel exports, Copy/Share, Edit, Duplicate,
// Archive, Delete.
export default function QuoteActionButtons({
  archiveQuoteLineage,
  copiedId,
  copyText,
  duplicateQuote,
  grandMin,
  loadQuoteForEdit,
  safeDeleteQuotes,
  selectedQuote,
  setCopiedId,
  setSelectedQuote,
  toggleOrdered,
  quotes,
  uid,
  hasUnsavedChanges = false,
  // Saves the job's invoice number on its quotes (App.js updateQuotes).
  updateQuotes = null,
  // Asks before an action that leaves this screen and would drop unsaved
  // changes; returns true to go ahead.
  confirmLeave = () => true
}) {
  // Every file made here is built from the SAVED quote. Changes made on the
  // quote screen (prices, cassette, motor count, sizes...) only exist on
  // screen until "Save All Changes", so a file made before saving silently
  // used the old prices (owner's report, 2026-11-25: screen $180, quote PDF
  // $217.35). Stop and say so instead - same rule as "Update estimate".
  const stopIfUnsaved = (fileName) => {
    if (!hasUnsavedChanges) return false;
    alert(`You have unsaved changes on this quote. Tap "Save All Changes" first, then make the ${fileName}, so it shows the same prices as the screen.`);
    return true;
  };
  // An older quote can have a motor/solar window with a blank or 0 quantity
  // (marked "⚠️ fix" on screen). The screen charges no motor/solar for it but
  // the invoice charged one, so the two Grand Totals differed (2026-12-16).
  // Ask for the quantity first instead of guessing which one is right.
  const stopIfBadQty = (fileName) => {
    const bad = (selectedQuote.rooms || []).some(r => (r.windowGroups || []).some(g => hasBadQty(g) && (g.controlType === 'Motor' || g.solar)));
    if (!bad) return false;
    alert(`A motorized window on this quote has no proper quantity (marked "⚠️ fix"). Set its QTY with the pencil and tap "Save All Changes" first, then make the ${fileName}, so it charges the same motors as the screen.`);
    return true;
  };
  const [showInvoiceDialog, setShowInvoiceDialog] = useState(false);
  // The job's invoice number goes on EVERY version of the job, so deleting
  // one version forever can't lose it. The open quote is a copy, so it gets
  // the number too (Save All Changes copies it into the next version).
  const saveInvoiceNumber = async (record) => {
    if (!updateQuotes) return { success: false, errors: [{ message: 'Saving is not available here' }] };
    const result = await updateQuotes(current => quotesWithInvoiceNumber(selectedQuote, current, record));
    if (result && result.success) {
      const clean = cleanRecord(record);
      setSelectedQuote(prev => (prev && prev.id === selectedQuote.id && !cleanRecord(prev.invoiceNo) ? { ...prev, invoiceNo: clean } : prev));
    }
    return result;
  };
  // Client QUOTE as PDF/Word (owner's request, 2026-11-24): the same sheet
  // as Create Invoice in kind="quote" mode.
  const [showQuoteDocDialog, setShowQuoteDocDialog] = useState(false);
  const startInvoice = () => {
    // Invoice (PDF or Word) matching the business's reference
    // template - one line per window with the columns the owner
    // picks, Motor/Solar/Hub as their own summary lines, then Total/
    // Tax/Discount/Grand Total/Advance/Remaining Balance, then the
    // fixed Terms & Conditions / Warranty Coverage pages.
    if (stopIfUnsaved('invoice') || stopIfBadQty('invoice')) return;
    const { hasRangePricing } = buildInvoiceLineItems(selectedQuote);
    if (hasRangePricing) {
      // Rooms still choosing between blind types (e.g. Roller vs Zebra) are
      // the case most worth stopping on: the invoice would quietly quote
      // the cheapest option as if it were final.
      const undecided = (selectedQuote.rooms || []).some(isOptionRoom);
      const extra = undecided ? '\n\nSome rooms are also still choosing between blind types - use "Client chose..." on the quote first if the client has decided.' : '';
      if (!window.confirm(`Some windows still show an estimated price range (no exact fabric picked yet). The invoice will use the low end of that range for those windows.${extra}\n\nContinue anyway?`)) return;
    }

    // Columns, advance, discount and PDF-or-Word are all picked on
    // one sheet (InvoiceDialog) instead of a chain of prompts.
    setShowInvoiceDialog(true);
  };
  return (
    <>
      {showInvoiceDialog && (
        <InvoiceDialog quote={selectedQuote} quotes={quotes} uid={uid} grandMin={grandMin} onClose={() => setShowInvoiceDialog(false)} onSaveInvoiceNumber={saveInvoiceNumber} />
      )}
      {showQuoteDocDialog && (
        <InvoiceDialog kind="quote" quote={selectedQuote} quotes={quotes} uid={uid} grandMin={grandMin} onClose={() => setShowQuoteDocDialog(false)} />
      )}
      {/* The client said yes: counts as an order in Statistics. */}
      <button
        onClick={toggleOrdered}
        style={{ width: '100%', padding: '12px', marginBottom: '12px', borderRadius: '8px', fontWeight: 'bold', fontSize: '14px', background: selectedQuote.orderedAt ? 'transparent' : '#15803d', color: selectedQuote.orderedAt ? '#4ade80' : '#fff', border: selectedQuote.orderedAt ? '1px solid #15803d' : 'none', cursor: 'pointer' }}
      >
        {selectedQuote.orderedAt
          ? `✅ Ordered on ${new Date(selectedQuote.orderedAt).toLocaleDateString()} (tap to undo)`
          : '✅ Mark as Ordered (client said yes)'}
      </button>

      <button
        onClick={startInvoice}
        style={{ width: '100%', padding: '12px', marginBottom: '12px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '14px', background: '#0e7490', color: '#fff', border: 'none', cursor: 'pointer' }}
      >
        🧾 Create Invoice (PDF or Word)
      </button>

      <button
        onClick={async () => {
          // ✅ NEW: quick "send to supplier for quote" export - same
          // Excel-with-highlighting format Supplier Measurements already
          // uses (sheetToExcelBuffer), reusing the same row-expansion
          // that used to feed the CSV export this replaced. Carries
          // over the quote's own rough width/height as-is
          // (prefillMeasurements: true), since this is a fast
          // confirmation pass, not precise measurements.
          if (stopIfUnsaved('supplier Excel')) return;
          try {
            // A room still choosing between blind types used to go out as
            // just its first type ("Roller"), so the supplier priced only
            // that. Show every type it is choosing between instead, and say so.
            const optionRooms = (selectedQuote.rooms || []).filter(isOptionRoom);
            if (optionRooms.length > 0) {
              const list = optionRooms.map(r => `• ${r.name || 'Unnamed room'}: ${[...new Set(r.blindTypes)].join(' or ')}`).join('\n');
              if (!window.confirm(`These rooms haven't picked a blind type yet:\n\n${list}\n\nThe supplier file will show both types (e.g. "Roller/Zebra") for them. Use "Client chose..." on the quote first if the client has decided.\n\nDownload anyway?`)) return;
            }
            const optionTypesByRoom = new Map(optionRooms.map(r => [r.id, [...new Set(r.blindTypes)].join('/')]));
            const rows = expandQuoteIntoRows(selectedQuote, { prefillMeasurements: true })
              .map(r => (optionTypesByRoom.has(r.sourceRoomId) ? { ...r, blindType: optionTypesByRoom.get(r.sourceRoomId) } : r));
            const buffer = await sheetToExcelBuffer({ address: selectedQuote.location }, rows);
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${(selectedQuote.quoteName || 'quote').replace(/[^a-z0-9]/gi, '_')}_supplier_quote.xlsx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (err) {
            console.error('Excel export failed:', err);
            alert('❌ Could not create the Excel file. Please try again.');
          }
        }}
        style={{ width: '100%', padding: '12px', marginBottom: '12px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '14px', background: '#1d6f42', color: '#fff', border: 'none', cursor: 'pointer' }}
      >
        📊 Download Excel for Supplier (with highlighting)
      </button>

      {/* The quote as a client-ready PDF or Word file, styled like the
          invoice (no payment lines; ranges and Roller/Zebra options shown). */}
      <button
        onClick={() => { if (!stopIfUnsaved('quote file') && !stopIfBadQty('quote file')) setShowQuoteDocDialog(true); }}
        style={{ width: '100%', padding: '12px', marginBottom: '12px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '14px', background: '#9a3412', color: '#fff', border: 'none', cursor: 'pointer' }}
      >
        📄 Download Quote (PDF or Word)
      </button>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        {/* ✅ CONSOLIDATED: Copy and Share used to both render side by
            side, but they did the same job - get this quote's text
            somewhere else - with Share strictly the more convenient of
            the two wherever it's available (skips the copy-then-switch-
            app-then-paste round trip, and its own native sheet already
            offers a Copy option too). Now only one shows: Share when
            the browser supports it, Copy as the fallback when it
            doesn't (mainly desktop browsers). */}
        {typeof navigator.share === 'function' ? (
          <button
            onClick={async () => {
              try {
                await navigator.share({ title: selectedQuote.quoteName || 'Quote', text: copyText });
              } catch (err) {
                if (err.name !== 'AbortError') console.error('Share failed:', err);
              }
            }}
            style={{ flex: '1 1 90px', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '14px', background: '#d4af37', color: '#000', border: 'none', cursor: 'pointer' }}
          >
            <Share2 size={16} />
            Share
          </button>
        ) : (
          <button
            onClick={async () => {
              // Only say "Copied!" once the copy really worked; a blocked
              // clipboard used to fail with no message at all.
              try {
                if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('Clipboard not available');
                await navigator.clipboard.writeText(copyText);
                setCopiedId(selectedQuote.id);
                setTimeout(() => setCopiedId(null), 2000);
              } catch (err) {
                console.error('Copy failed:', err);
                window.prompt('Could not copy automatically. Select all of the text below and copy it:', copyText);
              }
            }}
            style={{ flex: '1 1 90px', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '14px', background: '#d4af37', color: '#000', border: 'none', cursor: 'pointer' }}
          >
            {copiedId === selectedQuote.id ? <Check size={16} /> : <Copy size={16} />}
            {copiedId === selectedQuote.id ? 'Copied!' : 'Copy'}
          </button>
        )}

        <button
          onClick={() => { if (confirmLeave('open Edit')) loadQuoteForEdit(selectedQuote); }}
          style={{ flex: '1 1 90px', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#4f46e5', color: '#fff', border: 'none', cursor: 'pointer' }}
        >
          <Edit2 size={16} />
          Edit
        </button>

        {/* ✅ NEW: clones this quote's client info + rooms into a fresh
            Quote Create draft - a new quote, not a new version of this
            one. Handy for a repeat client or a similar job. */}
        <button
          onClick={() => { if (confirmLeave('duplicate this quote')) duplicateQuote(selectedQuote); }}
          title="Start a brand new, separate quote using this one's rooms as a starting point"
          style={{ flex: '1 1 90px', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer' }}
        >
          <Files size={16} />
          Duplicate
        </button>

        {/* ✅ NEW: hides every version of this quote from your active
            list/Statistics without deleting anything - unlike Delete
            (moves to Trash, 7-day expiry), Archive keeps it forever
            until you unarchive it from History > Archived. */}
        <button
          onClick={() => { if (confirmLeave('archive this quote')) archiveQuoteLineage(selectedQuote); }}
          title="Archive this quote"
          style={{ padding: '12px', borderRadius: '8px', background: '#444', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
        >
          <Archive size={16} />
        </button>

        <button
          onClick={() => {
            // ✅ BUGFIX: this previously deleted instantly with NO confirmation.
            // Now it warns, names the quote, and stores an undo snapshot.
            if (!confirmLeave('delete this quote')) return;
            const done = safeDeleteQuotes([selectedQuote.id], `Deleted ${selectedQuote.quoteName || 'quote'}`);
            if (done) setSelectedQuote(null);
          }}
          style={{ padding: '12px', borderRadius: '8px', fontWeight: 'bold', background: '#b91c1c', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
        >
          <Trash2 size={16} />
        </button>
      </div>
    </>
  );
}
