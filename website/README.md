# Zebra Screens & Rollers - public website

A plain static website (HTML + CSS + a little JavaScript). No build step, no
framework, no monthly cost. It is separate from the blinds app in `src/` and
does not change how the app is built or deployed.

```
website/
  index.html          the page (all sections)
  css/styles.css      design (phone first; laptop from 1000px)
  js/config.js        phone, WhatsApp, email, photo settings  <- edit this one
  js/contact.js       contact form logic (no page code, tested)
  js/gallery-data.js  reads "Our Work" photos (no page code, tested)
  js/main.js          page behaviour (menu, form, gallery, viewer)
  img/                logo, hero photo, blind illustrations
  tests/              node --test website/tests/*.test.js
```

## Contact form

The visitor fills in name, phone, city/ZIP (required) and optional email,
blind types, number of windows, best time and a note. On **Send**:

1. WhatsApp (or the phone's Messages app, if they choose "Text message")
   opens to **940-326-1488** with everything already typed. They tap Send.
2. At the same moment a copy is emailed to `zebrascreensllc@gmail.com`
   through FormSubmit.co (free). This is the safety net: the enquiry is not
   lost if the visitor never presses Send in WhatsApp.
   - The very first enquiry makes FormSubmit send an **"Activate form"**
     email to that address. Click it once; until then copies are held.
   - Turn the email copy off by setting `formEmailEndpoint: ''`.
   - Identical repeat submissions in the same visit send only one email.
3. A hidden "honeypot" field quietly drops simple spam bots.

## "Our Work" photos

The owner adds photos in the blinds app: **menu -> Website Photos**. Each
photo is stored in Firestore as two documents under `users/{uid}/`:
`sitePhotos/{id}` (small preview + type + note, what the site lists) and
`sitePhotoFull/{id}` (full picture, loaded only when a visitor opens it).
The site reads them with Firestore's public REST API, newest first, 24 at a
time.

To switch it on (once):
1. Publish the updated `firestore.rules` (Firebase Console -> Firestore ->
   Rules -> paste -> Publish). It makes **only** those two collections
   publicly readable; quotes, sheets and everything else stay private.
2. Put the "Website ID" shown at the bottom of the Website Photos screen into
   `photos.ownerUid` in `js/config.js`.

With no ID, no photos, or if loading fails, the "Our Work" section and its
menu link simply stay hidden and the rest of the site works normally. A
blind card shows the owner's newest photo of that type instead of the
illustration, once one exists.

## Hosting (free)

Any static host works. Recommended: **Cloudflare Pages** (free plan, allows
business use, no bandwidth bill): connect the GitHub repo, set
*Root directory* = `website`, *Build command* = none, *Output* = `/`. Every
push to `main` updates the site. A custom domain (about $10-15 a year,
paid yearly to a registrar) is optional; the free `*.pages.dev` address
works on Google Business Profile too.

## Checks before changing it

- `node --test website/tests/*.test.js`
- Open `index.html` through a local server (`python3 -m http.server` in this
  folder) on a phone-size and a laptop-size window; send a test enquiry and
  check the WhatsApp text.
