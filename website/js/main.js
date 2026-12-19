/* Page behaviour: menu, contact form, "Our Work" photos. */
(function () {
  'use strict';
  var cfg = window.SITE_CONFIG || {};
  var C = window.ZSContact;
  var G = window.ZSGallery;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- Contact details from config ---------- */
  var greeting = 'Hi ' + (cfg.businessName || 'Zebra Screens & Rollers') + '! I would like a free estimate for blinds.';
  if (cfg.phoneDigits) $$('[data-tel]').forEach(function (a) { a.href = C.telLink(cfg.phoneDigits); });
  if (cfg.phoneDisplay) $$('[data-phone-display]').forEach(function (el) { el.textContent = cfg.phoneDisplay; });
  if (cfg.whatsappDigits) $$('[data-wa-plain]').forEach(function (a) { a.href = C.whatsappLink(cfg.whatsappDigits, greeting); });
  if (cfg.email) {
    $$('[data-mail]').forEach(function (a) { a.href = 'mailto:' + cfg.email; });
    $$('[data-email-display]').forEach(function (el) { el.textContent = cfg.email; });
  }
  if (cfg.googleReviewsUrl && /^https:\/\//.test(cfg.googleReviewsUrl)) {
    var rl = $('#reviewsLink'); rl.href = cfg.googleReviewsUrl; rl.hidden = false;
  }
  var yearEl = $('#year'); if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- Header + menu ---------- */
  var header = $('.site-header');
  var onScroll = function () { header.classList.toggle('scrolled', window.scrollY > 8); };
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  var nav = $('#nav'), menuBtn = $('#menuBtn');
  function setMenu(open) {
    nav.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  menuBtn.addEventListener('click', function () { setMenu(!nav.classList.contains('open')); });
  nav.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
  document.addEventListener('click', function (e) {
    if (nav.classList.contains('open') && !e.target.closest('#nav') && !e.target.closest('#menuBtn')) setMenu(false);
  });

  /* ---------- "Ask about X" pre-ticks that choice in the form ---------- */
  $$('[data-pick]').forEach(function (a) {
    a.addEventListener('click', function () {
      var want = a.getAttribute('data-pick');
      $$('#interestChips input').forEach(function (cb) { if (cb.value === want) cb.checked = true; });
    });
  });

  /* ---------- Phone: style tabs for the swipeable blinds row ---------- */
  var grid = $('#productGrid'), tabs = $('#typeTabs');
  var cards = $$('.product', grid);
  cards.forEach(function (card, i) {
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'tab');
    b.textContent = $('h3', card).textContent.replace(/ (Blinds|\/ Cellular Blinds|& Drapes)$/, '');
    b.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
    b.addEventListener('click', function () {
      grid.scrollTo({ left: card.offsetLeft - grid.offsetLeft - 20, behavior: 'smooth' });
    });
    tabs.appendChild(b);
  });
  var tabTimer = null;
  grid.addEventListener('scroll', function () {
    clearTimeout(tabTimer);
    tabTimer = setTimeout(function () {
      var best = 0, bestD = Infinity;
      cards.forEach(function (c, i) { var d = Math.abs(c.getBoundingClientRect().left - 20); if (d < bestD) { bestD = d; best = i; } });
      $$('button', tabs).forEach(function (b, i) { b.setAttribute('aria-selected', i === best ? 'true' : 'false'); });
      var active = $$('button', tabs)[best];
      if (active) tabs.scrollTo({ left: active.offsetLeft - tabs.offsetLeft - 20, behavior: 'smooth' });
      if (best > 0) { var h = $('#swipeHint'); if (h) h.style.visibility = 'hidden'; }
    }, 80);
  }, { passive: true });

  /* ---------- Contact form ---------- */
  var form = $('#contactForm');
  var submitBtn = $('#submitBtn');
  var formNote = $('#formNote');
  var sentPanel = $('#sentPanel');
  var FIELDS = ['name', 'phone', 'location', 'email'];
  // form.elements, not form.name (that is the form's own name attribute).
  var F = function (n) { return form.elements[n]; };

  function currentVia() {
    var r = form.querySelector('input[name="via"]:checked');
    return r ? r.value : 'whatsapp';
  }
  function updateVia() {
    if (currentVia() === 'sms') {
      submitBtn.textContent = 'Send my request by text';
      formNote.innerHTML = 'Your phone\u2019s Messages app opens with your details filled in &mdash; just tap <b>Send</b>.';
    } else {
      submitBtn.textContent = 'Send my request on WhatsApp';
      formNote.innerHTML = 'Your message opens in WhatsApp with your details filled in &mdash; just tap <b>Send</b>.';
    }
  }
  $$('input[name="via"]', form).forEach(function (r) { r.addEventListener('change', updateVia); });
  updateVia();

  function collect() {
    return {
      name: F('name').value,
      phone: F('phone').value,
      email: F('email').value,
      location: F('location').value,
      interests: $$('input[name="interests"]:checked', form).map(function (cb) { return cb.value; }),
      windows: F('windows').value,
      bestTime: F('bestTime').value,
      message: F('message').value
    };
  }

  function showErrors(errors) {
    FIELDS.forEach(function (f) {
      var input = F(f);
      var box = input.closest('.field');
      var msg = $('#e-' + f);
      if (errors[f]) {
        box.classList.add('invalid');
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', 'e-' + f);
        msg.textContent = errors[f];
      } else {
        box.classList.remove('invalid');
        input.removeAttribute('aria-invalid');
        msg.textContent = '';
      }
    });
  }

  // Clear a field's error as soon as it's corrected.
  FIELDS.forEach(function (f) {
    F(f).addEventListener('input', function () {
      if (!F(f).closest('.field').classList.contains('invalid')) return;
      var v = C.validateEnquiry(collect());
      var only = {}; if (v.errors[f]) only[f] = v.errors[f];
      var others = {}; FIELDS.forEach(function (k) { if (k !== f && F(k).closest('.field').classList.contains('invalid')) others[k] = v.errors[k]; });
      showErrors(Object.assign(others, only));
    });
  });

  // A copy by email, so a request is never lost even if the visitor closes
  // WhatsApp without pressing Send. Never blocks or breaks the form.
  function sendEmailCopy(data, via) {
    if (!cfg.formEmailEndpoint || !window.fetch) return;
    var payload = C.emailPayload(data, via);
    var key = 'zs-sent-' + [payload.Name, payload.Phone, payload.Message, payload['Interested in']].join('|');
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { /* private mode */ }
    try {
      fetch(cfg.formEmailEndpoint, {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(payload).toString(),
        keepalive: true
      }).catch(function () { /* offline or blocked - WhatsApp/text still goes */ });
    } catch (e) { /* ignore */ }
  }

  function openLink(url, newTab) {
    if (newTab) {
      var w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch (e) { /* ignore */ } return; }
    }
    window.location.href = url;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (F('_honey') && F('_honey').value) { showSent('whatsapp', '#', '#'); return; } // bots
    var v = C.validateEnquiry(collect());
    showErrors(v.errors);
    if (!v.ok) {
      var first = FIELDS.filter(function (f) { return v.errors[f]; })[0];
      if (first) F(first).focus();
      return;
    }
    var via = currentVia();
    var text = C.buildEnquiryMessage(v.data, cfg.businessName);
    var wa = C.whatsappLink(cfg.whatsappDigits, text);
    var sms = C.smsLink(cfg.phoneDigits, text);
    sendEmailCopy(v.data, via);
    if (via === 'sms') openLink(sms, false);
    else openLink(wa, true);
    showSent(via, wa, sms);
  });

  function showSent(via, wa, sms) {
    $('#sentOpenWa').href = wa;
    $('#sentOpenSms').href = sms;
    if (via === 'sms') {
      $('#sentText').innerHTML = 'Your Messages app should now be open with your details. Please tap <b>Send</b> there so we receive them.';
      $('#sentOpenWa').textContent = 'Send on WhatsApp instead';
      $('#sentOpenSms').textContent = 'Open the text message again';
    } else {
      $('#sentText').innerHTML = 'WhatsApp should now be open with your details. Please tap <b>Send</b> there so we receive them.';
      $('#sentOpenWa').textContent = 'Open WhatsApp again';
      $('#sentOpenSms').textContent = 'Send as a text message instead';
    }
    form.hidden = true;
    sentPanel.hidden = false;
    sentPanel.focus({ preventScroll: true });
    $('#formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#sentEdit').addEventListener('click', function () {
    sentPanel.hidden = true; form.hidden = false; F('name').focus();
  });

  /* ---------- Phone bar: hide while the form is on screen ---------- */
  var bar = $('#mobileBar');
  if ('IntersectionObserver' in window && bar) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { bar.classList.toggle('hide', en.isIntersecting); });
    }, { threshold: 0.15 }).observe($('#contact'));
  }

  /* ---------- Gentle reveal ---------- */
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    $$('.steps li, .smart-list li, .guide, .price-card, .section-head').forEach(function (el) {
      el.classList.add('reveal'); io.observe(el);
    });
  }

  /* ---------- Our Work photos ---------- */
  var PAGE = 12, FETCH_PAGE = 24;
  var allPhotos = [], shown = [], filter = 'all', visibleCount = PAGE, lbIndex = 0;
  var rawDocs = [], nextToken = null, fetching = false;
  var fullCache = {};

  function fetchPage() {
    var p = cfg.photos || {};
    fetching = true;
    return fetch(G.listUrl(p, nextToken, FETCH_PAGE)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (json) {
      rawDocs = rawDocs.concat((json && json.documents) || []);
      nextToken = (json && json.nextPageToken) || null;
      allPhotos = G.parsePhotoList({ documents: rawDocs });
      fetching = false;
    }, function (e) { fetching = false; throw e; });
  }

  function loadGallery() {
    var p = cfg.photos || {};
    if (!p.ownerUid || !p.projectId || !window.fetch) return;
    fetchPage().then(function () {
      if (!allPhotos.length) return;
      $('#work').hidden = false;
      $$('[data-needs-photos]').forEach(function (el) { el.hidden = false; });
      buildFilters();
      render();
      usePhotosOnProducts();
    }).catch(function () { /* no photos section if it can't load */ });
  }

  // "Show more": use photos already loaded first, then fetch the next page.
  function showMore() {
    visibleCount += PAGE;
    var matching = allPhotos.filter(function (p) { return filter === 'all' || p.blindType === filter; });
    if (matching.length >= visibleCount || !nextToken || fetching) { render(); return; }
    var more = $('#workMore'); more.disabled = true; more.textContent = 'Loading...';
    fetchPage().then(function () {
      buildFilters(); render(); usePhotosOnProducts();
    }).catch(function () { render(); }).then(function () {
      more.disabled = false; more.textContent = 'Show more photos';
    });
  }

  function buildFilters() {
    var box = $('#workFilters');
    var types = G.typesPresent(allPhotos);
    box.innerHTML = '';
    if (types.length < 2) { box.hidden = true; return; }
    [{ id: 'all', label: 'All' }].concat(types).forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = t.label;
      b.setAttribute('aria-pressed', t.id === filter ? 'true' : 'false');
      b.addEventListener('click', function () {
        filter = t.id; visibleCount = PAGE;
        $$('button', box).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        render();
      });
      box.appendChild(b);
    });
  }

  function render() {
    shown = allPhotos.filter(function (p) { return filter === 'all' || p.blindType === filter; });
    var grid = $('#workGrid');
    grid.innerHTML = '';
    shown.slice(0, visibleCount).forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'work-item';
      var label = G.LABELS[p.blindType] || 'Blinds';
      b.setAttribute('aria-label', 'Open photo: ' + (p.caption || label));
      var img = document.createElement('img');
      img.src = p.thumb; img.alt = p.caption || (label + ' blinds installed by our team'); img.loading = 'lazy';
      b.appendChild(img);
      if (p.blindType !== 'other') {
        var tag = document.createElement('span'); tag.className = 'wi-label'; tag.textContent = label; b.appendChild(tag);
      }
      b.addEventListener('click', function () { openLightbox(i); });
      grid.appendChild(b);
    });
    var more = $('#workMore');
    more.hidden = shown.length <= visibleCount && !nextToken;
  }
  $('#workMore').addEventListener('click', showMore);

  // Show the owner's own photo on each blind card that has one.
  function usePhotosOnProducts() {
    $$('.product[data-type]').forEach(function (card) {
      var type = card.getAttribute('data-type');
      var photo = allPhotos.filter(function (p) { return p.blindType === type; })[0];
      if (!photo) return;
      var media = $('.product-media', card);
      var img = $('img', media);
      img.src = photo.thumb;
      img.alt = photo.caption || ((G.LABELS[type] || '') + ' blinds installed by our team');
      if (!$('.photo-flag', media)) {
        var f = document.createElement('span'); f.className = 'photo-flag'; f.textContent = 'Our work'; media.appendChild(f);
      }
    });
  }

  var lb = $('#lightbox'), lbImg = $('#lbImg'), lbCap = $('#lbCap'), lastFocus = null;
  function openLightbox(i) {
    lastFocus = document.activeElement;
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    showInLightbox(i);
    $('#lbClose').focus();
  }
  function showInLightbox(i) {
    if (!shown.length) return;
    lbIndex = (i + shown.length) % shown.length;
    var p = shown[lbIndex];
    lbImg.src = fullCache[p.id] || p.thumb;
    lbImg.alt = p.caption || ((G.LABELS[p.blindType] || '') + ' blinds');
    lbCap.textContent = p.caption || '';
    var multi = shown.length > 1;
    $('#lbPrev').hidden = !multi; $('#lbNext').hidden = !multi;
    if (!fullCache[p.id]) {
      fetch(G.fullUrl(cfg.photos, p.id)).then(function (r) { return r.ok ? r.json() : null; }).then(function (json) {
        var full = json && G.parseFullPhoto(json);
        if (!full) return;
        fullCache[p.id] = full;
        if (shown[lbIndex] && shown[lbIndex].id === p.id && !lb.hidden) lbImg.src = full;
      }).catch(function () { /* keep the preview */ });
    }
  }
  function closeLightbox() {
    lb.hidden = true; document.body.style.overflow = ''; lbImg.removeAttribute('src');
    if (lastFocus) lastFocus.focus();
  }
  $('#lbClose').addEventListener('click', closeLightbox);
  $('#lbPrev').addEventListener('click', function () { showInLightbox(lbIndex - 1); });
  $('#lbNext').addEventListener('click', function () { showInLightbox(lbIndex + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb) closeLightbox(); });
  document.addEventListener('keydown', function (e) {
    if (lb.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') showInLightbox(lbIndex - 1);
    else if (e.key === 'ArrowRight') showInLightbox(lbIndex + 1);
  });
  var touchX = null;
  lb.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', function (e) {
    if (touchX === null) return;
    var dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 50) showInLightbox(lbIndex + (dx < 0 ? 1 : -1));
  });

  loadGallery();
})();
