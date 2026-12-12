/* محتوى الصفحة بييجي من content/site.json، والنسخة الإنجليزية من content/site-en.json.
   زرار عربي/EN بيحفظ اختيار الزائر، بيحدّث ?lang=en في العنوان، وبيقلب اتجاه الصفحة.
   أي نص إنجليزي لسه مش مترجم بيرجع للعربي بدل ما يسيب مكانه فاضي. */
(function () {
  'use strict';

  var KEY = 'hero-lang';
  var DEFAULT_LANG = 'ar';
  var WORDS = {
    ar: { latest: 'آخر إصدار', updated: 'آخر تحديث للصفحة: ', toggle: 'EN', aria: 'Switch to English' },
    en: { latest: 'Latest', updated: 'Page updated: ', toggle: 'عربي', aria: 'التبديل إلى العربية' }
  };
  /* العناصر اللي بتتغذى من JSON: مش بنقلبها من data-en عشان ما نطمسش القيمة الجاية من الملف */
  var JSON_IDS = ['lede', 'cta-note', 'cta-mobile', 'cta-tv', 'mobile-meta', 'mobile-body',
    'mobile-features', 'mobile-steps', 'mobile-btn', 'tv-meta', 'tv-body', 'tv-features',
    'tv-steps', 'tv-btn', 'log-intro', 'log-note', 'log-mobile', 'log-tv',
    'last-updated', 'privacy-link'];

  var html = document.documentElement;
  var state = { lang: DEFAULT_LANG, ar: null, en: null };
  var originals = new Map();

  function $(id) { return document.getElementById(id); }
  function remember(el) { if (el && !originals.has(el)) originals.set(el, el.innerHTML); }

  function snapshot() {
    var nodes = document.querySelectorAll('[data-en]');
    for (var i = 0; i < nodes.length; i++) remember(nodes[i]);
    JSON_IDS.forEach(function (id) { remember($(id)); });
    /* aria-label الأصلي بيتحفظ هنا قبل أي تبديل، عشان ما نلتقطش قيمة إنجليزية ونسجّلها كعربي */
    var arias = document.querySelectorAll('[data-en-aria-label]');
    for (var j = 0; j < arias.length; j++) {
      if (!arias[j].hasAttribute('data-ar-aria-label')) {
        arias[j].setAttribute('data-ar-aria-label', arias[j].getAttribute('aria-label') || '');
      }
    }
    /* نفس الحكاية للـalt بتاع الصور، عشان قارئ الشاشة ما يقراش عربي في صفحة إنجليزية */
    var alts = document.querySelectorAll('[data-en-alt]');
    for (var k = 0; k < alts.length; k++) {
      if (!alts[k].hasAttribute('data-ar-alt')) {
        alts[k].setAttribute('data-ar-alt', alts[k].getAttribute('alt') || '');
      }
    }
  }

  /* ---------- تبديل النصوص الثابتة ---------- */
  function swapStatic() {
    var nodes = document.querySelectorAll('[data-en]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.id && JSON_IDS.indexOf(el.id) !== -1) continue;
      var orig = originals.get(el);
      if (orig == null) continue;
      el.innerHTML = state.lang === 'en' ? el.getAttribute('data-en') : orig;
    }
    var arias = document.querySelectorAll('[data-en-aria-label]');
    for (var j = 0; j < arias.length; j++) {
      var a = arias[j];
      a.setAttribute('aria-label', state.lang === 'en' ? a.getAttribute('data-en-aria-label') : a.getAttribute('data-ar-aria-label'));
    }
    var alts = document.querySelectorAll('[data-en-alt]');
    for (var k = 0; k < alts.length; k++) {
      var im = alts[k];
      im.setAttribute('alt', state.lang === 'en' ? im.getAttribute('data-en-alt') : im.getAttribute('data-ar-alt'));
    }
  }

  function text(id, arValue, enValue) {
    var el = $(id);
    if (!el) return;
    var orig = originals.get(el) || '';
    var v = state.lang === 'en' ? (enValue || el.getAttribute('data-en') || arValue) : arValue;
    if (v) el.textContent = v;
    else if (orig) el.innerHTML = orig;
  }

  function setBtn(a, label, ver, url) {
    if (!a) return;
    if (url) a.setAttribute('href', url);
    if (label) {
      a.textContent = ver ? label + ' ' : label;
      if (ver) {
        var s = document.createElement('span');
        s.className = 'ver';
        s.textContent = ver;
        a.appendChild(s);
      }
    }
  }

  function setList(id, items) {
    var el = $(id);
    if (!el || !items || !items.length) return;
    el.innerHTML = '';
    items.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      el.appendChild(li);
    });
  }

  /* قايمة عربية وقايمة إنجليزية: لو الإنجليزية فاضية بنعرض العربية زي ما هي */
  function list(id, arItems, enItems) {
    var items = state.lang === 'en' ? ((enItems && enItems.length) ? enItems : arItems) : arItems;
    setList(id, items);
  }

  function renderLog(id, items) {
    var el = $(id);
    if (!el || !items || !items.length) return;
    el.innerHTML = '';
    items.forEach(function (it, i) {
      var d = document.createElement('details');
      if (i === 0) d.open = true;
      var sum = document.createElement('summary');
      var a = document.createElement('span'); a.className = 'rel-ver'; a.textContent = it.version || '';
      var b = document.createElement('span'); b.className = 'rel-meta'; b.textContent = it.meta || '';
      sum.appendChild(a); sum.appendChild(b);
      var p = document.createElement('p'); p.textContent = it.notes || '';
      d.appendChild(sum); d.appendChild(p);
      el.appendChild(d);
    });
  }

  /* سجل الإصدارات: بنمشي على العربي بالترتيب، وبناخد الإنجليزي لكل إصدار لو موجود */
  function mergeLog(arList, enList) {
    arList = arList || [];
    if (state.lang !== 'en' || !enList || !enList.length) return arList;
    return arList.map(function (a) {
      var e = enList.filter(function (x) { return x && x.version === a.version; })[0] || {};
      return { version: a.version, meta: e.meta || a.meta, notes: e.notes || a.notes };
    });
  }

  function meta(r) {
    var w = WORDS[state.lang] || WORDS.ar;
    var parts = [];
    if (r.version) parts.push(w.latest + ' ' + r.version);
    if (r.date) parts.push(r.date);
    if (r.versionCode) parts.push('versionCode ' + r.versionCode);
    return parts.join(' · ');
  }

  /* ---------- تطبيق المحتوى ---------- */
  function apply() {
    var ar = state.ar || {};
    var en = state.en || {};

    var title = state.lang === 'en' ? (en.pageTitle || ar.pageTitle) : (ar.pageTitle || en.pageTitle);
    if (title) document.title = title;
    var desc = state.lang === 'en' ? (en.description || ar.description) : (ar.description || en.description);
    if (desc) {
      var m = document.querySelector('meta[name="description"]');
      if (m) m.setAttribute('content', desc);
    }

    text('lede', ar.lede, en.lede);
    text('cta-note', ar.ctaNote, en.ctaNote);

    var m = ar.mobile || {}, me = en.mobile || {};
    setBtn($('cta-mobile'), me.buttonLabel || m.buttonLabel, m.version || me.version, m.downloadUrl || me.downloadUrl);
    text('mobile-meta', meta(m), meta(me));
    text('mobile-body', m.body, me.body);
    list('mobile-features', m.features, me.features);
    list('mobile-steps', m.steps, me.steps);
    setBtn($('mobile-btn'),
      (me.buttonLabel || m.buttonLabel || '') + ((m.version || me.version) ? ' (' + (m.version || me.version) + ')' : ''),
      null, m.downloadUrl || me.downloadUrl);

    var t = ar.tv || {}, te = en.tv || {};
    setBtn($('cta-tv'), te.buttonLabel || t.buttonLabel, t.version || te.version, t.downloadUrl || te.downloadUrl);
    text('tv-meta', meta(t), meta(te));
    text('tv-body', t.body, te.body);
    list('tv-features', t.features, te.features);
    list('tv-steps', t.steps, te.steps);
    setBtn($('tv-btn'),
      (te.buttonLabel || t.buttonLabel || '') + ((t.version || te.version) ? ' (' + (t.version || te.version) + ')' : ''),
      null, t.downloadUrl || te.downloadUrl);

    var c = ar.changelog || {}, ce = en.changelog || {};
    text('log-intro', c.intro, ce.intro);
    text('log-note', c.note, ce.note);
    renderLog('log-mobile', mergeLog(c.mobile, ce.mobile));
    renderLog('log-tv', mergeLog(c.tv, ce.tv));

    var f = ar.footer || {}, fe = en.footer || {};
    text('last-updated',
      f.lastUpdated ? WORDS.ar.updated + f.lastUpdated : '',
      fe.lastUpdated ? WORDS.en.updated + fe.lastUpdated : '');
    var privacy = f.privacyUrl || fe.privacyUrl;
    if (privacy) { var pl = $('privacy-link'); if (pl) pl.setAttribute('href', privacy); }
  }

  function chrome() {
    html.setAttribute('lang', state.lang);
    html.setAttribute('dir', state.lang === 'en' ? 'ltr' : 'rtl');
    var b = $('lang-toggle');
    if (b) {
      var w = WORDS[state.lang] || WORDS.ar;
      b.textContent = w.toggle;
      b.setAttribute('aria-label', w.aria);
    }
  }

  function render() {
    swapStatic();
    apply();
    chrome();
  }

  /* ---------- اللغة ---------- */
  function getJson(path) {
    return fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    });
  }

  function loadEn() {
    return getJson('content/site-en.json').then(function (d) { state.en = d; })
      .catch(function () { state.en = null; });
  }

  function setLang(lang) {
    if (lang !== 'en' && lang !== 'ar') lang = DEFAULT_LANG;
    state.lang = lang;
    try { localStorage.setItem(KEY, lang); } catch (e) { /* التصفح الخاص ممكن يمنع */ }
    try {
      var u = new URL(location.href);
      if (lang === 'en') u.searchParams.set('lang', 'en');
      else u.searchParams.delete('lang');
      history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    } catch (e) { /* لو المتصفح قديم، الصفحة بتشتغل من غير تحديث العنوان */ }

    if (lang === 'en' && !state.en) loadEn().then(render);
    else render();
  }

  function initialLang() {
    var p = null;
    try { p = new URLSearchParams(location.search).get('lang'); } catch (e) { p = null; }
    if (p === 'en' || p === 'ar') return p;
    try {
      var s = localStorage.getItem(KEY);
      if (s === 'en' || s === 'ar') return s;
    } catch (e) { /* متجاهل */ }
    return DEFAULT_LANG;
  }

  function boot() {
    snapshot();
    state.lang = initialLang();
    var b = $('lang-toggle');
    if (b) b.addEventListener('click', function () { setLang(state.lang === 'en' ? 'ar' : 'en'); });

    /* الاتجاه والنصوص الثابتة تتقلب على طول، قبل ما نستنى أي ملف */
    chrome();
    swapStatic();

    getJson('content/site.json')
      .then(function (d) { state.ar = d; })
      .catch(function () { state.ar = null; })
      .then(function () { return (state.lang === 'en' && !state.en) ? loadEn() : null; })
      .then(render)
      .catch(render);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ---------------------------------------------------------------------------------------------
   Download counter.
   Reads the worker's own numbers and shows them as one quiet line: under the download cards on the
   home page, and at the top of the download page. The endpoint allows this origin, so no proxy and
   no key. If the request fails nothing is drawn — the page stays exactly as it was.
   --------------------------------------------------------------------------------------------- */
(function () {
  var ENDPOINT = 'https://hero-assistant.hosneyface.workers.dev/counter/stats?format=json';
  var onDownloadPage = /download\.html$/.test(location.pathname);

  function arabic(n) {
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }

  function draw(d) {
    var anchor = document.getElementById('mobile');
    if (!anchor && !onDownloadPage) return;          // every other page is left alone
    var el = document.getElementById('hero-counter');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hero-counter';
      el.dir = 'rtl';
      el.style.cssText = [
        'max-width:720px', 'margin:18px auto 8px', 'padding:14px 18px',
        'border:1px solid #2a2426', 'border-radius:14px', 'background:#141013',
        'color:#f2eeee', 'text-align:center', 'font-size:15px', 'line-height:1.9'
      ].join(';');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(el, anchor.nextSibling);
      else {
        var main = document.querySelector('main') || document.body;
        main.insertBefore(el, main.firstChild);
      }
    }
    el.innerHTML = '';
    var title = document.createElement('div');
    title.textContent = 'أرقام هيرو';
    title.style.cssText = 'font-weight:800;font-size:15px;margin-bottom:6px;color:#ff2f45';
    el.appendChild(title);

    var line = document.createElement('div');
    line.innerHTML =
      'تحميل الموبايل: <b>' + arabic(d.mobile_downloads || 0) + '</b>' +
      ' &nbsp;·&nbsp; تحميل التلفزيون: <b>' + arabic(d.tv_downloads || 0) + '</b>' +
      ' &nbsp;·&nbsp; أجهزة فتحت التطبيق: <b>' + arabic(d.devices_opened || d.unique_devices || 0) + '</b>';
    el.appendChild(line);

    var note = document.createElement('div');
    note.textContent = 'ضغطات على أزرار التحميل وفتح التطبيق — مش أعداد تثبيت.';
    note.style.cssText = 'font-size:11.5px;color:#8d8585;margin-top:4px';
    el.appendChild(note);
  }

  function refresh() {
    fetch(ENDPOINT, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && typeof d.mobile_downloads === 'number') draw(d); })
      .catch(function () { /* no numbers, no line */ });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  else refresh();
  setInterval(refresh, 60000);
})();
