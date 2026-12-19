/*
 * Website settings - the only file you normally need to change.
 * (Everything else reads from here.)
 */
window.SITE_CONFIG = {
  businessName: 'Zebra Screens & Rollers',
  tagline: 'Elevate Your Windows',

  // Phone shown on the site, used for "Call" and "Text" buttons.
  phoneDisplay: '(940) 326-1488',
  phoneDigits: '9403261488',

  // WhatsApp number with country code (1 = USA), digits only.
  whatsappDigits: '19403261488',

  email: 'zebrascreensllc@gmail.com',
  baseCity: 'Argyle, TX',

  // Paste the link to your Google Business reviews here to show a
  // "Read our Google reviews" button. Leave '' to hide it.
  googleReviewsUrl: '',

  // A copy of every enquiry is also emailed here (free, FormSubmit.co), so a
  // request is never lost even if the visitor doesn't press Send in WhatsApp.
  // The first enquiry sends an "Activate" email to the address - click it once.
  // Set to '' to turn the email copy off.
  formEmailEndpoint: 'https://formsubmit.co/ajax/zebrascreensllc@gmail.com',

  // "Our Work" photos come from the blinds app ("Website Photos" screen).
  // ownerUid is the "Website ID" shown on that screen. Leave '' to hide the
  // photo section.
  photos: {
    firestoreBase: 'https://firestore.googleapis.com/v1',
    projectId: 'zebra-screens-app-4efa3',
    apiKey: 'AIzaSyCoE2Ara5zGb41QsmtDQxJ8z6bwQAtWhdg',
    ownerUid: ''
  }
};
