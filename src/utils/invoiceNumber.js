// One fixed invoice number per job (owner's request, 2026-12-16).
//
// Before this, the number was rebuilt every time a file was made, from THAT
// day's date (in UTC) and the id of the version it was made from, and it was
// never saved - so the advance invoice and the later "Paid in full" invoice
// for the same job always had different numbers.
//
// Now the number is decided ONCE, the first time an invoice is made for a
// job, saved on every version of the job (`quote.invoiceNo`), and reused by
// every later invoice: Paid in full, an invoice after "Save Sheet to Quote",
// PDF or Word, made again.
//
// Format from 1 Jan 2027 (owner approved): DATE-CLIENT-JOB, e.g.
//   20270110-1001-1   first job for a new client (date = that first invoice)
//   20270815-1001-2   same client's second job
//   20270112-1002-1   the next new client
// "Same client" is never guessed: when an earlier client with the same name
// or phone already has a number, the owner picks "same client" or "new
// client" in the invoice sheet.
//
// Until then (and for jobs invoiced before), the old-style number
// INV-YYYYMMDD-XXXXX is saved the first time instead, so that job keeps it.
// The owner can also type an earlier number by hand (an invoice sent before
// this existed).
//
// A job = a version chain (lineageId), the same rule as everything else that
// means "the same quote". Pure functions, no imports, so Node tests run them.

export const NEW_FORMAT_START = '2027-01-01';
export const FIRST_CLIENT_NUMBER = 1001;
export const MAX_TYPED_LENGTH = 40;

const pad = (n) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" in the phone's own time zone (not UTC: an evening invoice in Texas kept the next day's date). */
export function localIsoDate(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const usesNewFormat = (now = new Date()) => localIsoDate(now) >= NEW_FORMAT_START;

const lineageOf = (q) => (q && (q.lineageId || q.id)) || '';
const squashName = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const phoneDigits = (s) => {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
};
const posInt = (v) => (Number.isInteger(v) && v > 0 ? v : null);

/** A saved record, cleaned; null if it isn't a usable one. */
export function cleanRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const number = String(rec.number ?? '').trim();
  if (!number) return null;
  const out = { number, date: /^\d{4}-\d{2}-\d{2}$/.test(String(rec.date || '')) ? rec.date : '' };
  const client = posInt(rec.client);
  const job = posInt(rec.job);
  if (client && job) { out.client = client; out.job = job; }
  if (rec.typed) out.typed = true;
  if (rec.legacy) out.legacy = true;
  return out;
}

/**
 * The number already saved for this quote's job (any version, trashed and
 * archived included), or null. If versions somehow disagree (e.g. two
 * phones offline), the earliest one wins, so the answer never flips.
 */
export function savedJobInvoiceNumber(quote, quotes = []) {
  const lineage = lineageOf(quote);
  if (!lineage) return null;
  const pool = [quote, ...(quotes || [])].filter(q => q && lineageOf(q) === lineage);
  const recs = pool.map(q => cleanRecord(q.invoiceNo)).filter(Boolean);
  if (recs.length === 0) return null;
  recs.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.number.localeCompare(b.number));
  return recs[0];
}

// Every job that already has a date-client-job number: one entry per job.
function numberedJobs(quotes) {
  const byLineage = new Map();
  (quotes || []).forEach(q => {
    const rec = cleanRecord(q && q.invoiceNo);
    if (!rec || !rec.client) return;
    const lineage = lineageOf(q);
    const prev = byLineage.get(lineage);
    if (!prev || (rec.date || '9999') < (prev.rec.date || '9999')) byLineage.set(lineage, { rec, quote: q, lineage });
  });
  return [...byLineage.values()];
}

/** The next unused client number (1001 for the very first). */
export function nextClientNumber(quotes = []) {
  const max = numberedJobs(quotes).reduce((m, j) => Math.max(m, j.rec.client), FIRST_CLIENT_NUMBER - 1);
  return max + 1;
}

/** The next job number for a client (1 for their first job). */
export function nextJobNumber(client, quotes = []) {
  return numberedJobs(quotes).filter(j => j.rec.client === client).reduce((m, j) => Math.max(m, j.rec.job), 0) + 1;
}

/**
 * Earlier clients that may be the same person as this quote's client: another
 * job with a client number whose name (ignoring case/spaces/punctuation) or
 * phone number matches. One entry per client number, newest job first.
 * Returns [{ client, name, location, phone }].
 */
export function sameClientCandidates(quote, quotes = []) {
  const name = squashName(quote && quote.clientName);
  const phone = phoneDigits(quote && quote.clientPhone);
  if (!name && !phone) return [];
  const own = lineageOf(quote);
  const byClient = new Map();
  numberedJobs(quotes)
    .filter(j => j.lineage !== own)
    .filter(j => (name && squashName(j.quote.clientName) === name) || (phone && phoneDigits(j.quote.clientPhone) === phone))
    .sort((a, b) => (b.rec.date || '').localeCompare(a.rec.date || ''))
    .forEach(j => {
      if (!byClient.has(j.rec.client)) {
        byClient.set(j.rec.client, {
          client: j.rec.client,
          name: String(j.quote.clientName || '').trim(),
          location: String(j.quote.location || '').trim(),
          phone: String(j.quote.clientPhone || '').trim()
        });
      }
    });
  return [...byClient.values()];
}

export const formatNewNumber = (isoDate, client, job) => `${String(isoDate).replace(/-/g, '')}-${client}-${job}`;

/** The pre-2027 style, as it was always printed: INV-YYYYMMDD-<last 5 of the quote id>. */
export function legacyNumber(quote, isoDate, prefix = 'INV') {
  const idTail = String((quote && quote.id) || '').replace(/[^a-zA-Z0-9]/g, '').slice(-5).toUpperCase() || '00000';
  return `${prefix}-${String(isoDate).replace(/-/g, '')}-${idTail}`;
}

/** '' if fine, else what's wrong with a typed earlier number. */
export function typedNumberProblem(text) {
  const t = String(text ?? '').trim();
  if (!t) return 'Type the earlier invoice number, or tap "Use the new number".';
  if (t.length > MAX_TYPED_LENGTH) return `That invoice number is too long (${MAX_TYPED_LENGTH} characters at most).`;
  if ([...t].some(ch => ch.charCodeAt(0) < 32)) return 'That invoice number has characters that can\'t be printed.';
  return '';
}

/**
 * What number this invoice gets.
 *  choice.sameClient: a client number from sameClientCandidates, 'new', or
 *                     undefined (not picked yet)
 *  choice.typed:      an earlier number typed by hand (string), or undefined
 * Returns { number, record, saved, needsClientChoice, candidates, problem }:
 *  saved = true  -> the job already has this number (nothing to save)
 *  saved = false -> `record` must be saved on the job when the file is made
 */
export function planInvoiceNumber(quote, quotes = [], choice = {}, now = new Date()) {
  const saved = savedJobInvoiceNumber(quote, quotes);
  if (saved) return { number: saved.number, record: saved, saved: true, needsClientChoice: false, candidates: [], problem: '' };
  const date = localIsoDate(now);
  if (typeof choice.typed === 'string') {
    const problem = typedNumberProblem(choice.typed);
    const number = choice.typed.trim();
    return { number, record: problem ? null : { number, date, typed: true }, saved: false, needsClientChoice: false, candidates: [], problem };
  }
  if (!usesNewFormat(now)) {
    const number = legacyNumber(quote, date);
    return { number, record: { number, date, legacy: true }, saved: false, needsClientChoice: false, candidates: [], problem: '' };
  }
  const candidates = sameClientCandidates(quote, quotes);
  const picked = candidates.find(c => c.client === choice.sameClient);
  if (candidates.length > 0 && !picked && choice.sameClient !== 'new') {
    return { number: '', record: null, saved: false, needsClientChoice: true, candidates, problem: 'Pick whether this is the same client or a new client.' };
  }
  const client = picked ? picked.client : nextClientNumber(quotes);
  const job = nextJobNumber(client, quotes);
  const number = formatNewNumber(date, client, job);
  return { number, record: { number, date, client, job }, saved: false, needsClientChoice: false, candidates, problem: '' };
}

/**
 * The quotes to write so every version of the job carries the number
 * (a version deleted forever later can't take the number with it).
 * Versions that already have a record are left alone.
 */
export function quotesWithInvoiceNumber(quote, quotes = [], record) {
  const lineage = lineageOf(quote);
  const clean = cleanRecord(record);
  if (!lineage || !clean) return quotes;
  return (quotes || []).map(q => (q && lineageOf(q) === lineage && !cleanRecord(q.invoiceNo) ? { ...q, invoiceNo: clean } : q));
}
