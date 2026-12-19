// Run: node --test website/tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/contact.js');

test('US phone numbers in every common format', () => {
  const ok = ['940-326-1488', '(940) 326-1488', '940.326.1488', '9403261488', '+1 940 326 1488', '1-940-326-1488', ' 940 326 1488 ', '+1(940)326-1488'];
  ok.forEach(p => assert.strictEqual(C.normalizeUsPhone(p), '9403261488', p));
  const bad = ['', '   ', '326-1488', '940-326-148', '940-326-14888', '0403261488', '1403261488', '9400261488', '9401261488', 'abc', null, undefined, '+44 20 7946 0958', '2-940-326-1488'];
  bad.forEach(p => assert.strictEqual(C.normalizeUsPhone(p), null, String(p)));
  assert.strictEqual(C.formatUsPhone('+1 940 326 1488'), '(940) 326-1488');
});

test('validation: required fields, friendly messages, optional email', () => {
  const v = C.validateEnquiry({});
  assert.strictEqual(v.ok, false);
  assert.deepStrictEqual(Object.keys(v.errors).sort(), ['location', 'name', 'phone']);
  const good = { name: 'Anita', phone: '940 555 1234', location: 'Flower Mound' };
  assert.strictEqual(C.validateEnquiry(good).ok, true);
  assert.strictEqual(C.validateEnquiry({ ...good, email: 'anita@example' }).errors.email !== undefined, true);
  assert.strictEqual(C.validateEnquiry({ ...good, email: 'anita@example.com' }).ok, true);
  assert.strictEqual(C.validateEnquiry({ ...good, name: '  A ' }).ok, false, 'one letter is not a name');
  assert.strictEqual(C.validateEnquiry({ ...good, name: '   ' }).ok, false, 'spaces only');
  assert.strictEqual(C.validateEnquiry({ ...good, phone: '555-1234' }).errors.phone.includes('10-digit'), true);
  assert.strictEqual(C.validateEnquiry({ ...good, location: ' ' }).ok, false);
});

test('message text: tidy, skips empty fields, keeps everything filled in', () => {
  const text = C.buildEnquiryMessage({
    name: '  Anita   Rao ', phone: '9405551234', email: '', location: '76226',
    interests: ['Zebra', 'Motorized', 'Zebra', ''], windows: '4–7', bestTime: '', message: 'Living room\r\n\r\n\r\n\r\nand  2 bedrooms  '
  }, 'Zebra Screens & Rollers');
  assert.strictEqual(text, [
    'Hi Zebra Screens & Rollers! I would like a free quote.', '',
    'Name: Anita Rao', 'Phone: (940) 555-1234', 'City / ZIP: 76226',
    'Interested in: Zebra, Motorized', 'Number of windows: 4–7', '',
    'Message: Living room\n\nand 2 bedrooms'
  ].join('\n'));
  assert.ok(!/undefined|null/.test(C.buildEnquiryMessage({ name: 'Al', phone: '9405551234', location: 'Argyle' })));
});

test('links: WhatsApp and text keep every character (&, #, emoji, line breaks)', () => {
  const text = 'Hi! A & B #3 ✓\nLine 2 ? = +';
  const wa = C.whatsappLink('19403261488', text);
  assert.ok(wa.startsWith('https://wa.me/19403261488?text='));
  assert.strictEqual(decodeURIComponent(wa.split('?text=')[1]), text);
  const sms = C.smsLink('9403261488', text);
  assert.ok(sms.startsWith('sms:+19403261488?&body='));
  assert.strictEqual(decodeURIComponent(sms.split('&body=')[1]), text);
  assert.strictEqual(C.telLink('(940) 326-1488'), 'tel:+19403261488');
});

test('very long input is capped so links stay usable', () => {
  const long = 'x'.repeat(5000);
  const v = C.validateEnquiry({ name: long, phone: '9405551234', location: long, message: long });
  assert.strictEqual(v.data.name.length, C.LIMITS.name);
  assert.strictEqual(v.data.message.length, C.LIMITS.message);
  const url = C.whatsappLink('19403261488', C.buildEnquiryMessage(v.data));
  assert.ok(url.length < 4000, 'url length ' + url.length);
});

test('email copy fields', () => {
  const p = C.emailPayload({ name: 'Al', phone: '9405551234', location: 'Argyle', interests: [] }, 'sms');
  assert.strictEqual(p._subject, 'New website enquiry - Al (Argyle)');
  assert.strictEqual(p._captcha, 'false');
  assert.strictEqual(p['Interested in'], '-');
  assert.strictEqual(p['Sent using'], 'Text message');
  assert.strictEqual(C.emailPayload({ name: 'Al', phone: '9405551234', location: 'X' })['Sent using'], 'WhatsApp');
});
