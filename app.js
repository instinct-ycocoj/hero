/* محتوى الصفحة بييجي من content/site.json — اللي بيتعدل من صفحة /admin */
(function () {
  function $(id) { return document.getElementById(id); }
  function setText(id, v) { var el = $(id); if (el && v) el.textContent = v; }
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
  function meta(r) {
    var parts = [];
    if (r.version) parts.push('آخر إصدار ' + r.version);
    if (r.date) parts.push(r.date);
    if (r.versionCode) parts.push('versionCode ' + r.versionCode);
    return parts.join(' · ');
  }
  fetch('content/site.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (d) {
      if (d.pageTitle) document.title = d.pageTitle;
      if (d.description) {
        var m = document.querySelector('meta[name="description"]');
        if (m) m.setAttribute('content', d.description);
      }
      setText('lede', d.lede);
      setText('cta-note', d.ctaNote);

      var m = d.mobile || {};
      setBtn($('cta-mobile'), m.buttonLabel || 'نزّل هيرو للموبايل', m.version, m.downloadUrl);
      setText('mobile-meta', meta(m));
      setText('mobile-body', m.body);
      setList('mobile-features', m.features);
      setList('mobile-steps', m.steps);
      setBtn($('mobile-btn'), (m.buttonLabel || 'نزّل هيرو للموبايل') + (m.version ? ' (' + m.version + ')' : ''), null, m.downloadUrl);

      var t = d.tv || {};
      setBtn($('cta-tv'), t.buttonLabel || 'نزّل هيرو TV', t.version, t.downloadUrl);
      setText('tv-meta', meta(t));
      setText('tv-body', t.body);
      setList('tv-features', t.features);
      setList('tv-steps', t.steps);
      setBtn($('tv-btn'), (t.buttonLabel || 'نزّل هيرو TV') + (t.version ? ' (' + t.version + ')' : ''), null, t.downloadUrl);

      var c = d.changelog || {};
      setText('log-intro', c.intro);
      setText('log-note', c.note);
      renderLog('log-mobile', c.mobile);
      renderLog('log-tv', c.tv);

      var f = d.footer || {};
      if (f.lastUpdated) setText('last-updated', 'آخر تحديث للصفحة: ' + f.lastUpdated);
      if (f.privacyUrl) { var pl = $('privacy-link'); if (pl) pl.setAttribute('href', f.privacyUrl); }
    })
    .catch(function () { /* لو الملف مش موجود، الصفحة تفضل بالنصوص المكتوبة فيها */ });
})();
