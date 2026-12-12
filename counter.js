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
