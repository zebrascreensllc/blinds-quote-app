/*
 * Contact form logic with no page/DOM code in it, so it can be tested on its
 * own (website/tests/contact.test.js). Works in the browser (window.ZSContact)
 * and in Node (module.exports).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZSContact = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var LIMITS = { name: 80, email: 120, location: 80, message: 1000 };

  function clean(value, max) {
    var s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return max ? s.slice(0, max) : s;
  }

  // Keeps line breaks (for the message box) but tidies everything else.
  function cleanMultiline(value, max) {
    var s = String(value == null ? '' : value)
      .replace(/\r\n?/g, '\n')
      .split('\n').map(function (l) { return l.replace(/[ \t]+/g, ' ').trim(); })
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return max ? s.slice(0, max) : s;
  }

  // US numbers only: 10 digits, or 11 starting with 1. Returns the 10 digits
  // or null. Accepts any punctuation: (940) 326-1488, 940.326.1488, +1 940...
  function normalizeUsPhone(value) {
    var d = String(value == null ? '' : value).replace(/\D/g, '');
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    if (d.length !== 10) return null;
    // US area codes and exchanges never start with 0 or 1.
    if (d.charAt(0) === '0' || d.charAt(0) === '1') return null;
    if (d.charAt(3) === '0' || d.charAt(3) === '1') return null;
    return d;
  }

  function formatUsPhone(digits) {
    var d = normalizeUsPhone(digits);
    if (!d) return clean(digits);
    return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
  }

  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  }

  function normalize(data) {
    data = data || {};
    var interests = Array.isArray(data.interests) ? data.interests : (data.interests ? [data.interests] : []);
    var seen = {};
    interests = interests.map(function (i) { return clean(i, 40); }).filter(function (i) {
      if (!i || seen[i]) return false; seen[i] = true; return true;
    });
    return {
      name: clean(data.name, LIMITS.name),
      phone: clean(data.phone, 30),
      email: clean(data.email, LIMITS.email),
      location: clean(data.location, LIMITS.location),
      interests: interests,
      windows: clean(data.windows, 30),
      bestTime: clean(data.bestTime, 30),
      message: cleanMultiline(data.message, LIMITS.message)
    };
  }

  // Returns { ok, errors: { field: 'message' }, data: cleaned }.
  function validateEnquiry(raw) {
    var d = normalize(raw);
    var errors = {};
    if (d.name.length < 2) errors.name = 'Please enter your name.';
    if (!d.phone) errors.phone = 'Please enter your phone number so we can reach you.';
    else if (!normalizeUsPhone(d.phone)) errors.phone = 'Please enter a 10-digit US phone number, e.g. 940-555-1234.';
    if (d.email && !isEmail(d.email)) errors.email = 'This email doesn\'t look right. You can also leave it empty.';
    if (d.location.length < 2) errors.location = 'Please enter your city or ZIP code.';
    return { ok: Object.keys(errors).length === 0, errors: errors, data: d };
  }

  function buildEnquiryMessage(raw, businessName) {
    var d = normalize(raw);
    var lines = ['Hi ' + (businessName || 'Zebra Screens & Rollers') + '! I would like a free quote.', ''];
    lines.push('Name: ' + d.name);
    lines.push('Phone: ' + formatUsPhone(d.phone));
    if (d.email) lines.push('Email: ' + d.email);
    lines.push('City / ZIP: ' + d.location);
    if (d.interests.length) lines.push('Interested in: ' + d.interests.join(', '));
    if (d.windows) lines.push('Number of windows: ' + d.windows);
    if (d.bestTime) lines.push('Best time to reach me: ' + d.bestTime);
    if (d.message) { lines.push(''); lines.push('Message: ' + d.message); }
    return lines.join('\n');
  }

  function whatsappLink(waDigits, text) {
    return 'https://wa.me/' + String(waDigits).replace(/\D/g, '') + '?text=' + encodeURIComponent(text);
  }

  // "?&body=" is the form both iPhone and Android Messages understand.
  function smsLink(phoneDigits, text) {
    var d = normalizeUsPhone(phoneDigits) || String(phoneDigits).replace(/\D/g, '');
    return 'sms:+1' + d + '?&body=' + encodeURIComponent(text);
  }

  function telLink(phoneDigits) {
    var d = normalizeUsPhone(phoneDigits) || String(phoneDigits).replace(/\D/g, '');
    return 'tel:+1' + d;
  }

  // Fields for the email copy (FormSubmit). Names become the email's rows.
  function emailPayload(raw, via) {
    var d = normalize(raw);
    return {
      _subject: 'New website enquiry - ' + d.name + ' (' + d.location + ')',
      _template: 'table',
      _captcha: 'false',
      Name: d.name,
      Phone: formatUsPhone(d.phone),
      Email: d.email || '-',
      'City / ZIP': d.location,
      'Interested in': d.interests.join(', ') || '-',
      'Number of windows': d.windows || '-',
      'Best time to reach': d.bestTime || '-',
      Message: d.message || '-',
      'Sent using': via === 'sms' ? 'Text message' : 'WhatsApp'
    };
  }

  return {
    LIMITS: LIMITS,
    normalizeUsPhone: normalizeUsPhone,
    formatUsPhone: formatUsPhone,
    validateEnquiry: validateEnquiry,
    buildEnquiryMessage: buildEnquiryMessage,
    whatsappLink: whatsappLink,
    smsLink: smsLink,
    telLink: telLink,
    emailPayload: emailPayload
  };
});
