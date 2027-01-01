/* Hero web edition (PWA) — iPhone first, Arabic first, black + red.
   No framework, no build step: one file, loaded with defer. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const AR = (n) => Number(n).toLocaleString("ar-EG");
  const RTL = true;

  const store = {
    get(k, d) { try { const v = localStorage.getItem("hero." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("hero." + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem("hero." + k); } catch {} }
  };

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "html") el.innerHTML = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const norm = (s) => (s || "").toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ئ/g, "ي").replace(/ؤ/g, "و").replace(/ة/g, "ه")
    .replace(/\s+/g, " ").trim();

  const plain = (t) => (t || "").replace(/^سُورَةُ\s*/, "").replace(/[\u0640\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "").trim();

  const relDate = (iso) => {
    const t = new Date(iso).getTime();
    if (!t) return "";
    const days = Math.round((t - Date.now()) / 86400000);
    const rtf = new Intl.RelativeTimeFormat("ar-EG", { numeric: "auto" });
    if (Math.abs(days) < 1) {
      const hours = Math.round((t - Date.now()) / 3600000);
      return Math.abs(hours) < 1 ? "دلوقتي" : rtf.format(hours, "hour");
    }
    if (Math.abs(days) < 30) return rtf.format(days, "day");
    return new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long" }).format(new Date(t));
  };

  const toast = (msg) => {
    const box = $("#toast");
    box.firstElementChild.textContent = msg;
    box.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { box.hidden = true; }, 2400);
  };

  // The worker holds the credentials and the CORS workarounds. Images go through
  // it first (hotlink blocks, MangaDex's opaque responses), the direct URL second.
  const API = (new URLSearchParams(location.search).get("api") || "https://hero-api.hosneyface.workers.dev").replace(/\/$/, "");
  const proxied = (u) => API + "/v1/img?u=" + encodeURIComponent(u);

  function smartImg(src, { alt = "", eager = false, onFail = null } = {}) {
    const img = h("img", { alt, loading: eager ? "eager" : "lazy", decoding: "async" });
    // Direct first (logos and covers load straight from their host), the worker
    // proxy second for the hosts that block hotlinking or send opaque responses.
    const chain = src ? [src, proxied(src)] : [];
    let i = 0;
    const next = () => {
      if (i >= chain.length) { if (onFail) onFail(img); return; }
      img.src = chain[i++];
    };
    img.addEventListener("error", next);
    next();
    return img;
  }

  // Safari plays HLS itself and does not need CORS to do it; every other browser here reads
  // playlists over fetch and therefore needs the source to allow it.
  const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent));

  const tvGlyph = () => {
    const box = h("div", { class: "glyph" });
    box.append(icon("M21 6h-7.6l3.3-3.3-1.4-1.4L11 5.6 6.7 1.3 5.3 2.7 8.6 6H3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1zm-1 12H4V8h16z", 22));
    return box;
  };

  /* ------------------------------------------------------------------ data */

  const data = { channels: null, quran: null, kids: null, manga: null };

  // What the stream probe knows about each channel. Absent means nothing known, and a channel
  // with nothing known is shown plainly: the app never invents a warning.
  let webSupport = null;
  // A failed load must not stick: an empty list here means every channel is played straight from
  // its own server, which fails for the ones that need the worker. Keep retrying until it lands.
  async function loadWebSupport() {
    if (webSupport) return webSupport;
    try {
      const res = await fetch("data/web-support.json", { cache: "no-cache" });
      if (!res.ok) throw new Error("web-support " + res.status);
      const j = await res.json();
      webSupport = { dead: new Set(j.dead || []), proxy: new Set(j.proxy || []), nosource: new Set(j.nosource || []) };
    } catch (e) {
      return { dead: new Set(), proxy: new Set(), nosource: new Set() };
    }
    return webSupport;
  }

  // The line under a channel whose own server says the stream is gone. Only that: a source that
  // answers 403 or not at all from a probe machine is often geo-blocked rather than broken, and a
  // source that withholds CORS still plays in Safari, so neither is called broken here. A wrong
  // warning on a working channel is worse than no warning.
  // The HLS worker: it fetches the playlist and the segments for the channels whose own server
  // will not talk to a browser, and rewrites the playlist so the player keeps coming back to it.
  const PROXY = "https://hero-hls.hosneyface.workers.dev";
  const viaProxy = (u) => PROXY + "/v1/hls?u=" + encodeURIComponent(u);
  function needsProxy(u) {
    return !!(webSupport && webSupport.proxy && webSupport.proxy.has(u));
  }

  function webNote(ch) {
    if (!webSupport) return "";
    if (webSupport.nosource && webSupport.nosource.has(ch.u)) return "محتاجة مصدر";
    if (webSupport.dead.has(ch.u)) return "المصدر مش شغال";
    return "";
  }

  // The user builds leave out movie, music and Christian religious channels. The lists stay
  // whole in the repository so the owner build can still reach every channel; the page drops the
  // hidden ones as it loads them.
  let hiddenSet = null;
  async function loadHidden() {
    if (hiddenSet) return hiddenSet;
    try {
      const res = await fetch("data/hidden.json", { cache: "no-cache" });
      const j = await res.json();
      hiddenSet = new Set([...(j.movies || []), ...(j.music || []), ...(j.christian || [])]);
    } catch (e) { hiddenSet = new Set(); }
    return hiddenSet;
  }

  async function load(name) {
    if (data[name]) return data[name];
    const res = await fetch("data/" + name + ".json", { cache: "no-cache" });
    if (!res.ok) throw new Error(name + " " + res.status);
    data[name] = await res.json();
    return data[name];
  }

  /* ------------------------------------------------------------------ tabs */

  const TABS = ["home", "channels", "quran", "kids", "manga"];
  let tab = "home";

  function showTab(name, { push = true } = {}) {
    if (!TABS.includes(name)) name = "home";
    tab = name;
    for (const t of TABS) {
      const view = $("#view-" + t);
      if (view) view.hidden = t !== name;
    }
    $$(".tabbar button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    if (push && location.hash !== "#/" + name) history.replaceState(null, "", "#/" + name);
    window.scrollTo(0, 0);
    if (name === "home") renderHome();
    if (name === "channels") renderChannels();
    if (name === "quran") renderQuran();
    if (name === "kids") renderKids();
    if (name === "manga") renderManga();
  }

  $$(".tabbar button").forEach((b) => b.addEventListener("click", () => { closeSheet(true); showTab(b.dataset.tab); }));

  window.addEventListener("hashchange", () => {
    const name = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0];
    if (name !== tab) { closeSheet(true); showTab(name, { push: false }); }
  });

  /* ------------------------------------------------------------------ player */

  const player = { el: null, video: null, msg: null, ch: null, group: null, list: [], alts: [], altAt: 0, timer: 0 };

  // A tile without its real logo shows the channel mark we draw ourselves, never
  // a letter box: every tile has to look like the thing behind it.
  function logoEl(logo, name, cls) {
    const wrap = h("div", { class: cls || "logo" });
    if (!logo) { wrap.append(tvGlyph()); return wrap; }
    wrap.append(smartImg(logo, { onFail: (img) => { img.remove(); wrap.append(tvGlyph()); } }));
    return wrap;
  }

  function initials(name) {
    // No logo: a word mark reads better than two stray letters, and it keeps the
    // grid from looking like a wall of empty boxes.
    const words = (name || "").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
    let txt = words[0] || "هيرو";
    if (txt.length > 7) txt = txt.slice(0, 7);
    if (words.length > 1 && txt.length < 5) txt += " " + words[1].slice(0, 4);
    return h("div", { class: "ini", text: txt });
  }

  function openPlayer() {
    player.el = $("#player");
    player.video = $("#video");
    player.msg = $("#p-msg");
    player.el.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function playerMessage(title, body, actions) {
    const box = $("#p-msg");
    box.hidden = false;
    $("#p-spin").hidden = !!actions;
    $("#p-msg-t").textContent = title;
    $("#p-msg-p").textContent = body || "";
    const wrap = $("#p-msg-actions");
    wrap.textContent = "";
    (actions || []).forEach((a) => wrap.append(h("button", { class: "btn " + (a.primary ? "red" : ""), text: a.label, onclick: a.run })));
  }

  function hideMessage() { $("#p-msg").hidden = true; }

  // A live source can drop the session a minute or two in, and a player that stops on the first
  // drop looks broken. So the same source is reopened a few times before the app gives up on it,
  // and only then does it offer another source or another channel.
  const RECONNECTS = 3;
  function reconnect(reason) {
    if (!player.ch) return;
    clearTimeout(player.timer);
    // A dead source should not cost the viewer a tap: when the retries are used up and the
    // channel has another source, move to it on its own. Only the last source fails out loud.
    if ((player.retries || 0) >= RECONNECTS) {
      if (player.altAt + 1 < player.alts.length) { nextAlt(); return; }
      sourceFailed();
      return;
    }
    player.retries = (player.retries || 0) + 1;
    const url = player.alts[player.altAt];
    setTimeout(() => { if (player.ch) startStream(url); }, 900 * player.retries);
  }

  function watch() {
    clearTimeout(player.timer);
    const v = player.video;
    const started = () => {
      if (!(v.currentTime > 0 || v.readyState >= 3)) return;
      hideMessage();
      clearTimeout(player.timer);
      clearTimeout(player.startTimer);
      player.startCh = null;
      player.startDeadline = 0;
    };
    v.addEventListener("playing", started, { once: true });
    player.timer = setTimeout(() => {
      if (v.readyState < 2) reconnect("timeout");
    }, 22000);
  }

  // The one place that says a source will not play, whichever player was driving it.
  function sourceFailed() {
    clearTimeout(player.timer);
    playerMessage("القناة مش بتفتح", "المصدر ده مش راضي يشتغل على المتصفح. جرّب مصدر تاني أو قناة تانية.", [
      ...(player.altAt + 1 < player.alts.length ? [{ label: "جرّب مصدر تاني", primary: true, run: () => nextAlt() }] : []),
      { label: "قناة تانية", run: () => nextChannel() },
      { label: "اقفل", run: closePlayer }
    ]);
  }

  // Two players, one <video>. Safari on the iPhone plays HLS by itself. Chrome and Firefox
  // on a computer either do not play HLS at all or refuse a source their own decoder will not
  // take - those get hls.js, which pulls the playlist and feeds the segments to the same
  // element. The player is chosen per browser instead of assumed.
  function stopHls() {
    if (player.hls) {
      try { player.hls.destroy(); } catch (e) {}
      player.hls = null;
    }
    if (player.dash) {
      try { player.dash.reset(); } catch (e) {}
      player.dash = null;
    }
  }

  function showLoading() {
    const box = $("#p-msg");
    const title = $("#p-msg-t").textContent;
    if (!box.hidden && title === "بنشغّل القناة…") return;
    playerMessage("بنشغّل القناة…", "ثانية واحدة.");
  }

  function startStream(url) {
    const v = player.video;
    showLoading();
    armStartCheck();
    stopHls();
    player.mediaRecovered = false;
    // Shahid serves MBC 2 and MBC 3 as DASH only (https, and the CDN sends CORS *), so those
    // channels get dash.js instead of hls.js. The element stays the same.
    const D = window.dashjs;
    if (D && /\.mpd(\?|#|$)/i.test(url)) {
      const dp = D.MediaPlayer().create();
      player.dash = dp;
      dp.initialize(v, url, false);
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
      watch();
      armPausedHint();
      return;
    }
    const H = window.Hls;
    const native = v.canPlayType("application/vnd.apple.mpegurl");
    // Safari says it can play HLS and means it, on the iPhone and the Mac alike, so it keeps its
    // own player. Everywhere else the browser's answer to canPlayType is not a promise - Chrome
    // answers "maybe" and then refuses a playlist its decoder will not take - so hls.js drives
    // the element wherever it is supported.
    const useHls = !!(H && H.isSupported() && !APPLE);
    if (useHls) {
      // A bigger buffer and a few seconds of live delay keep a thin source from starving mid-program;
      // the watchdog below then only steps in when the picture is really gone.
      const h = new H({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
      });
      player.hls = h;
      h.on(H.Events.ERROR, (_, data) => {
        if (!data || !data.fatal) return;
        // A decode hiccup is recoverable inside the same stream; anything else means reopening.
        if (data.type === H.ErrorTypes.MEDIA_ERROR && !player.mediaRecovered) {
          player.mediaRecovered = true;
          try { h.recoverMediaError(); return; } catch (e) {}
        }
        stopHls();
        reconnect(data.type || data.details);
      });
      h.attachMedia(v);
      h.on(H.Events.MANIFEST_PARSED, () => {
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      });
      h.loadSource(url);
    } else if (native) {
      v.src = url;
      v.load();
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      sourceFailed();
      return;
    }
    watch();
    armPausedHint();
  }

  // Autoplay is refused when the browser does not count the tap that opened the channel as a
  // gesture (a resume, a switch to the next source, a return to the app). The element then holds a
  // loaded stream and never plays it: a still picture with no message. Offer the tap instead.
  // Nine seconds is long enough for a healthy source to show a first frame and short enough that
  // nobody sits in front of a spinner. Whatever the player was doing, after that we say the truth.
  function armStartCheck() {
    if (player.startCh === player.ch && player.startDeadline) {
      // A reconnect re-enters startStream with the same channel. That is not a new attempt, and it
      // must not buy the channel another nine seconds.
      if (Date.now() >= player.startDeadline) checkStart();
      return;
    }
    player.startCh = player.ch;
    player.startDeadline = Date.now() + 9000;
    clearTimeout(player.startTimer);
    player.startTimer = setTimeout(checkStart, 9000);
  }

  function checkStart() {
    if (!player.ch || player.ch !== player.startCh) return;
    const v = player.video;
    if (v && (v.readyState >= 2 || v.currentTime > 0)) return;
    const left = (player.startDeadline || 0) - Date.now();
    if (left > 0) { clearTimeout(player.startTimer); player.startTimer = setTimeout(checkStart, left); return; }
    clearTimeout(player.timer);
    stopHls();
    notPlayableInBrowser(player.ch);
  }

  // The one message a channel gets when it will not play in a browser at all. It is not an error
  // dialog: it names the reason and hands the person the app that does play it.
  function notPlayableInBrowser(ch) {
    if (ch && ch.u) logPlayFail(ch);
    const hasAlt = player.alts.length > 1;
    playerMessage(
      "القناة دي مش شغالة في المتصفح",
      hasAlt ? "في مصدر تاني للقناة دي — جرّبه، أو شغّلها في تطبيق هيرو على تليفونك."
             : "شغّلها في تطبيق هيرو على تليفونك — نفس القناة بتشتغل هناك.",
      [
        ...(hasAlt ? [{ label: "مصدر تاني", primary: true, run: () => otherSource() }] : []),
        { label: "حمّل التطبيق", primary: !hasAlt, run: () => { window.location.href = "../download.html"; } },
        { label: "قناة تانية", run: () => nextChannel() },
        { label: "اقفل", run: closePlayer }
      ]
    );
  }

  // One line per failure, fire and forget. The daily probe reads these back and removes a channel
  // from the web list once it has failed here more than once.
  function logPlayFail(ch) {
    try {
      const body = JSON.stringify({ u: ch.u, n: ch.n || "", g: (player.group && (player.group.id || player.group)) || "", t: Date.now() });
      fetch(API + "/v1/playfail", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    } catch (e) {}
  }

  function armPausedHint() {
    const startedAt = player.altAt;
    setTimeout(() => {
      if (!player.ch || player.altAt !== startedAt) return;
      const el = player.video;
      // Nothing has arrived yet, so the element is "paused" only because it never started. The
      // start check owns that case; this hint is for a picture that was there and then stalled.
      if (el.readyState < 1) return;
      if (!el.paused || el.ended) return;
      playerMessage("المتصفح وقف التشغيل", "دوس تشغيل عشان القناة تكمل.", [{
        label: "شغّل القناة", primary: true, run: () => {
          hideMessage();
          const p = el.play();
          if (p && p.catch) p.catch(() => {});
        }
      }]);
    }, 4000);
  }

  async function playChannel(ch, group, list) {
    if (!ch) return;
    // The proxy list decides whether a channel needs the HLS worker, so it has to be loaded
    // before the first source is picked - not only when the channels tab happens to open first.
    await loadWebSupport();
    openPlayer();
    player.retries = 0;
    player.mediaRecovered = false;
    player.ch = ch;
    player.group = group || null;
    // The list the viewer picked the channel from decides what "قناة تانية" means. Without it the
    // button used whatever section was last drawn, and from the home rows it did nothing at all.
    player.list = Array.isArray(list) && list.length ? list : chItems;
    // A source the check found DRM-only cannot play in any browser, so it is not tried: the viewer
    // gets the reason at once instead of a spinner that runs for a minute and then fails anyway.
    const playableAlts = [ch.u, ...(ch.a || [])].filter((u) => !(webSupport && webSupport.nosource && webSupport.nosource.has(u)));
    if (!playableAlts.length) {
      player.alts = [];
      player.altAt = 0;
      $("#p-title").textContent = ch.n;
      $("#p-alt").hidden = true;
      store.set("lastChannel", { n: ch.n, u: ch.u, a: ch.a || [], g: group });
      playerMessage("القناة دي مشفّرة", "المصدر بتاعها محمي (DRM) ومش بيشتغل على المتصفح. جرّب قناة تانية.", [
        { label: "قناة تانية", primary: true, run: () => nextChannel() },
        { label: "اقفل", run: closePlayer }
      ]);
      return;
    }
    const direct = playableAlts;
    player.alts = needsProxy(ch.u) ? [viaProxy(ch.u), ...direct] : direct;
    player.altAt = 0;
    $("#p-title").textContent = ch.n;
    $("#p-alt").hidden = player.alts.length < 2;
    $("#p-alt").textContent = "مصدر تاني (" + AR(player.alts.length - 1) + ")";
    store.set("lastChannel", { n: ch.n, u: ch.u, a: ch.a || [], g: group });
    startStream(player.alts[0]);
  }

  // From the failure message, "another source" means any of the channel's other sources - the
  // retries may already have walked to the last one.
  function otherSource() {
    if (player.alts.length < 2) return;
    player.retries = 0;
    player.mediaRecovered = false;
    player.altAt = (player.altAt + 1) % player.alts.length;
    startStream(player.alts[player.altAt]);
  }

  function nextAlt() {
    if (player.altAt + 1 >= player.alts.length) return;
    player.retries = 0;
    player.mediaRecovered = false;
    player.altAt++;
    startStream(player.alts[player.altAt]);
  }

  function nextChannel(dir = 1) {
    if (!player.ch) return;
    const list = player.list && player.list.length ? player.list : chItems;
    if (!list.length) return;
    const i = list.findIndex((c) => c.u === player.ch.u);
    const next = i >= 0 ? list[(i + dir + list.length) % list.length] : list[0];
    if (next) playChannel(next, player.group, list);
  }

  function currentGroupList() {
    return chItems;
  }

  function closePlayer() {
    const v = player.video;
    stopHls();
    player.ch = null;
    player.retries = 0;
    player.stalls = 0;
    player.frozen = 0;
    player.list = [];
    if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
    clearTimeout(player.timer);
    $("#player").hidden = true;
    document.body.style.overflow = "";
  }

  function bindPlayer() {
    $("#p-close").addEventListener("click", closePlayer);
    $("#p-next").addEventListener("click", () => nextChannel(1));
    $("#p-alt").addEventListener("click", nextAlt);
    $("#p-full").addEventListener("click", () => {
      const v = $("#video");
      if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    });
    const v = $("#video");
    v.addEventListener("error", () => { if (player.ch) reconnect("element"); });
    // A live channel never ends: if the element says it did, the source dropped the session.
    v.addEventListener("ended", () => { if (player.ch) reconnect("ended"); });
    // And a stream that stops advancing while it is meant to be playing gets reopened too. The
    // check only counts while the player is open and the element is not paused by the viewer.
    setInterval(() => {
      if (!player.ch || v.paused || v.seeking) { player.stalls = 0; player.frozen = 0; return; }
      if (v.readyState >= 3) {
        player.stalls = 0;
        // A picture that is there but not moving - a black frame the decoder never fills - reads as
        // "the channel stopped" to the viewer while every state the player reports says fine. Only
        // counted once the element really has a video track, so an audio-only stream is not reopened
        // every eighteen seconds for nothing.
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
        const frames = q ? q.totalVideoFrames : (typeof v.webkitDecodedFrameCount === "number" ? v.webkitDecodedFrameCount : null);
        if (frames !== null && v.videoWidth > 0) {
          if (frames === player.lastFrames) {
            player.frozen = (player.frozen || 0) + 1;
            if (player.frozen >= 3) { player.frozen = 0; player.lastFrames = null; reconnect("frozen"); return; }
          } else { player.frozen = 0; }
          player.lastFrames = frames;
        }
        return;
      }
      player.stalls = (player.stalls || 0) + 1;
      if (player.stalls >= 3) { player.stalls = 0; reconnect("stalled"); }
    }, 6000);
  }

  /* ------------------------------------------------------------------ home */

  // iptv-org ships a group literally called "قنواتنا"; on our home that name now
  // means our own accounts, so the public group shows under a neutral name.
  const HOME_LABEL = { "قنواتنا": "قنوات عربية" };
  const HOME_ROWS = ["قنواتنا", "مصر", "قرآن", "أطفال", "رياضة", "أخبار", "السعودية", "الشام", "العراق", "الخليج", "مغرب عربي"];

  async function renderHome() {
    const box = $("#home-rows");
    if (box.dataset.ready) return;
    box.innerHTML = '<div class="skel" style="margin-top:18px"></div><div class="skel" style="margin-top:12px"></div>';
    try {
      await loadHidden();
      const d = await load("channels");
      box.textContent = "";
      box.dataset.ready = "1";

      const quick = h("div", { class: "secrow" });
      [["قرآن", "المصحف والإذاعات", "#/quran", "../11-poster-islamic.webp"],
       ["حكايات نور", "حلقات الأطفال", "#/kids", "../12-poster-kids.webp"],
       ["مانجا", "أحدث الفصول", "#/manga", "../sec-manga.webp"]]
        .forEach(([t, sub, href, art]) => quick.append(
          h("a", { class: "sec-card", href },
            h("div", { class: "art" }, h("img", { src: art, alt: "", loading: "lazy", decoding: "async" })),
            h("div", { class: "t" }, h("b", { text: t }), h("span", { text: sub })))));

      box.append(h("div", { class: "section-title", text: "أقسام هيرو" }), quick);

      for (const id of HOME_ROWS) {
        const g = d.groups.find((x) => x.id === id);
        if (!g || !g.items.length) continue;
        const row = h("div", { class: "row" });
        const shown = g.items.map((i) => d.channels[i]).filter((c) => c && !(hiddenSet && hiddenSet.has(c.u)));
        if (!shown.length) continue;
        for (const ch of shown.slice(0, 18)) {
          row.append(h("button", { class: "tile", onclick: () => playChannel(ch, id, shown) },
            logoEl(ch.l, ch.n), h("div", { class: "name", text: ch.n })));
        }
        const head = h("div", { class: "section-title" },
          h("span", { text: HOME_LABEL[id] || id }),
          h("button", { class: "more", text: AR(g.items.length) + " قناة ‹", onclick: () => { showTab("channels"); selectGroup(id); } }));
        box.append(head, row);
      }

      box.append(h("p", { class: "note", html: "مصادر القنوات عامة ومفتوحة (<a href='https://github.com/iptv-org/iptv' target='_blank' rel='noopener'>iptv-org</a>)، وبنشيل اللي مش شغال كل يوم. القنوات اللي محتاجة رابط مشفّر أو فيها حقوق مش بتشتغل على المتصفح." }));

      const last = store.get("lastChannel", null);
      if (last && last.u) {
        $("#resume-btn").hidden = false;
        $("#resume-label").textContent = "شغّل " + last.n;
        $("#resume-btn").onclick = () => playChannel(last, last.g);
      }
      $("#home-sub").textContent = "مصادر هيرو نفسها: " + AR(d.counts.channels) + " قناة، قرآن، حكايات نور، ومانجا.";
    } catch (e) {
      box.textContent = "";
      box.append(h("p", { class: "empty", text: "مش قادرين نحمّل القنوات دلوقتي. جرّب تاني بعد شوية." }));
    }
  }

  /* ------------------------------------------------------------------ channels */

  // The channels come from the same iptv-org lists the app ships, in the same order and under the
  // same names. One file per list: the page reads the small index first, then the list the viewer
  // opens, so a phone never parses sixty playlists to show a screen.
  let chGroup = "";
  let chQuery = "";
  let chIndex = null;
  const chCache = {};
  let chItems = [];
  // Searching only the section on screen made a channel in another section read as missing, which
  // is what a viewer at work saw when he typed "beIN" while the Egyptian list was open. A query now
  // searches every section: the lists are pulled once, in parallel, and kept for the session.
  let searchIndex = null;
  let searchLoading = null;

  /* ------------------------------------------------------------ our own sources */
  // The accounts we pay for. Their streams are locked to the viewer's own connection, so they play
  // in the app and never in a browser: a card here explains that instead of opening a player that
  // would sit on a black screen.
  let ours = null;
  let oursGroup = "";

  async function loadOurs() {
    if (ours !== null) return ours;
    try {
      const res = await fetch("data/ours.json", { cache: "no-cache" });
      ours = await res.json();
    } catch (e) { ours = false; }
    return ours;
  }

  async function renderOurs() {
    const box = $("#ours-box");
    if (!box) return;
    const d = await loadOurs();
    if (!d || !d.groups || !d.groups.length) { box.hidden = true; return; }
    box.hidden = false;
    if (box.dataset.ready) return;
    box.dataset.ready = "1";
    const chips = h("div", { class: "chips", id: "ours-chips" });
    for (const g of d.groups.slice(0, 12)) {
      chips.append(h("button", {
        text: g.name + " (" + AR(g.items.length) + ")",
        "data-g": g.id,
        onclick: () => openOurs(g.id)
      }));
    }
    box.append(
      h("div", { class: "section-title" }, h("span", { text: "قنواتنا" }), h("span", { class: "more", text: AR(d.total) + " قناة" })),
      chips,
      h("p", { class: "note", text: "قنواتنا بتشتغل في تطبيق هيرو على تليفونك — اضغط أي قناة تعرف إزاي." })
    );
  }

  function openOurs(id) {
    const d = ours;
    const g = d && d.groups && d.groups.find((x) => x.id === id);
    if (!g) return;
    oursGroup = id;
    $$("#ours-chips button").forEach((b) => b.classList.toggle("on", b.dataset.g === id));
    const list = $("#ch-list");
    list.textContent = "";
    list.append(h("p", { class: "note", text: "«" + g.name + "» من مصادرنا — بتشتغل في تطبيق هيرو." }));
    const frag = document.createDocumentFragment();
    for (const it of g.items.slice(0, 300)) {
      frag.append(h("button", { class: "crow", onclick: () => oursSheet(it, g.name) },
        logoEl(it.l, it.n),
        h("div", { class: "meta" },
          h("b", { text: it.n }),
          h("span", { class: "warn", text: "شغّلها في التطبيق" })),
        h("div", { class: "play" }, icon("M8 5v14l11-7z", 13))));
    }
    list.append(frag);
    if (g.items.length > 300) list.append(h("p", { class: "note", text: "بيبان أول ٣٠٠ قناة من القسم ده." }));
  }

  function oursRow(ch, group) {
    return h("button", { class: "crow", onclick: () => {
        $("#s-title").textContent = ch.n;
        fillOursSheet(ch, group);
        $("#s-body").scrollTop = 0;
      } },
      logoEl(ch.l, ch.n),
      h("div", { class: "meta" },
        h("b", { text: ch.n }),
        h("span", { class: "warn", text: "شغّلها في التطبيق" })),
      h("div", { class: "play" }, icon("M8 5v14l11-7z", 13)));
  }

  function fillOursSheet(ch, group) {
    const b = $("#s-body");
    b.textContent = "";
    b.append(
      h("div", { style: "background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:16px" },
        h("div", { style: "display:flex;align-items:center;gap:12px" },
          h("img", { src: "icons/icon-192.png", alt: "", width: 46, height: 46, style: "border-radius:12px" }),
          h("div", {},
            h("b", { style: "display:block;font-size:15px", text: "تطبيق هيرو" }),
            h("span", { style: "font-size:12px;color:var(--ink-3)", text: "أندرويد · مجاني" }))),
        h("p", { style: "margin:14px 0 0;line-height:1.95;font-size:13.5px;color:var(--ink-2)",
          text: "القناة دي من حساباتنا، والبث بتاعها مقفول على خط المستخدم — بتشتغل في التطبيق على تليفونك، ومش بتشتغل في المتصفح." }),
        h("div", { class: "hero-actions", style: "margin-top:16px" },
          h("a", { class: "btn red", href: "../download.html", text: "نزّل التطبيق" })))
    );
    const d = ours || {};
    const g = d.groups && d.groups.find((x) => x.name === group);
    const others = g ? g.items.filter((i) => i.n !== ch.n).slice(0, 10) : [];
    if (others.length) {
      b.append(h("div", { class: "section-title", style: "margin-top:20px" },
        h("span", { text: "نفس القسم في التطبيق" })));
      for (const it of others) b.append(oursRow(it, group));
    }
    b.append(h("p", { class: "note", text: "نفس القنوات بنفس ترتيب التطبيق — ٨٬٢٧٦ قناة في ١٢٠ قسم." }));
  }

  function oursSheet(ch, group) {
    openSheet(ch.n, "من مصادرنا · " + group);
    fillOursSheet(ch, group);
  }

  async function loadListIndex() {
    if (chIndex) return chIndex;
    try {
      const res = await fetch("data/lists.json", { cache: "no-cache" });
      chIndex = await res.json();
    } catch (e) { chIndex = { lists: [] }; }
    return chIndex;
  }

  async function openList(id) {
    const idx = await loadListIndex();
    const g = idx.lists.find((x) => x.id === id) || idx.lists[0];
    if (!g) { chItems = []; return; }
    chGroup = g.id;
    await loadHidden();
    await loadWebSupport();
    if (!chCache[g.id]) {
      try {
        const res = await fetch("data/l/" + g.id + ".json", { cache: "no-cache" });
        chCache[g.id] = (await res.json()).items || [];
      } catch (e) { chCache[g.id] = []; }
    }
    chItems = chCache[g.id].filter((c) => playable(c));
  }

  // One rule for what the page offers: the hidden groups stay out, and a source the nightly check
  // found gone is not listed at all. A row that cannot play is the complaint, not the fix.
  function playable(c) {
    if (!c || !c.u) return false;
    if (hiddenSet && hiddenSet.has(c.u)) return false;
    if (webSupport && webSupport.dead && webSupport.dead.has(c.u)) return false;
    return true;
  }

  async function loadSearchIndex() {
    if (searchIndex) return searchIndex;
    if (searchLoading) return searchLoading;
    const idx = await loadListIndex();
    await loadHidden();
    await loadWebSupport();
    const out = [];
    const seen = new Set();
    const queue = idx.lists.slice();
    searchLoading = (async () => {
      const worker = async () => {
        while (queue.length) {
          const g = queue.shift();
          try {
            if (!chCache[g.id]) {
              const res = await fetch("data/l/" + g.id + ".json", { cache: "no-cache" });
              chCache[g.id] = (await res.json()).items || [];
            }
            for (const c of chCache[g.id]) {
              if (!playable(c) || seen.has(c.u)) continue;
              seen.add(c.u);
              out.push({ c, g: g.id });
            }
          } catch (e) {}
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      searchIndex = out;
      return out;
    })();
    return searchLoading;
  }

  function selectGroup(id) {
    openList(id).then(() => {
      const chip = $$("#ch-chips button").find((b) => b.dataset.g === chGroup);
      const meta = chIndex && chIndex.lists.find((x) => x.id === chGroup);
      if (chip && meta) chip.textContent = meta.name.replace(" (iptv-org)", "") + " (" + AR(chItems.length) + ")";
      $$("#ch-chips button").forEach((b) => b.classList.toggle("on", b.dataset.g === chGroup));
      paintChannels();
    });
  }

  async function renderChannels() {
    const idx = await loadListIndex();
    if (!idx.lists.length) { $("#ch-list").append(h("p", { class: "empty", text: "مش قادرين نحمّل القنوات." })); return; }
    const total = idx.lists.reduce((a, b) => a + b.count, 0);
    $("#ch-count").textContent = AR(total) + " قناة";
    renderOurs();
    await loadWebSupport();

    const chips = $("#ch-chips");
    if (!chips.dataset.ready) {
      chips.dataset.ready = "1";
      for (const g of idx.lists) {
        chips.append(h("button", {
          text: g.name.replace(" (iptv-org)", "") + " (" + AR(g.count) + ")",
          "data-g": g.id,
          onclick: () => selectGroup(g.id)
        }));
      }
      $("#ch-search").addEventListener("input", (e) => { chQuery = e.target.value; paintChannels(); });
    }
    if (!chGroup) await openList(idx.lists[0].id); else await openList(chGroup);
    $$("#ch-chips button").forEach((b) => b.classList.toggle("on", b.dataset.g === chGroup));
    paintChannels();
  }

  // The lists spell channel names in Latin letters, so an Arabic query has nothing to match. These
  // are the names people actually type, mapped to the Latin words the lists use. Keys are written
  // after norm(), which drops hamzas and tashkeel and turns ة into ه, and a leading "ال" is
  // stripped before lookup, so "الجزيرة" and "جزيرة" both land on the same row.
  const AR_ALIASES = [
    ["جزيره", "jazeera"], ["عربيه", "arabiya"], ["عربيه", "arabia"],
    ["بي ان", "bein"], ["بي ان سبورت", "bein"], ["روتانا", "rotana"],
    ["النهار", "nahar"], ["دي ام سي", "dmc"], ["ام بي سي", "mbc"],
    ["سي بي سي", "cbc"], ["نايل", "nile"], ["مصر", "egypt"], ["مصر", "masr"],
    ["السعوديه", "saudi"], ["السعوديه", "ksa"], ["الامارات", "emirates"],
    ["قرآن", "quran"], ["قران", "quran"], ["القرآن", "quran"],
    ["الحدث", "hadath"], ["الغد", "ghad"], ["الاخباريه", "ekhbariya"],
    ["العالم", "alalam"], ["سكاي", "sky"], ["دبي", "dubai"], ["ابو ظبي", "abu dhabi"],
    ["الكويت", "kuwait"], ["قطر", "qatar"], ["الاردن", "jordan"], ["سوريا", "syria"],
    ["لبنان", "lebanon"], ["العراق", "iraq"], ["المغرب", "morocco"], ["تونس", "tunisia"],
    ["الجزائر", "algeria"], ["السودان", "sudan"], ["فلسطين", "palestine"], ["اليمن", "yemen"],
    ["اطفال", "kids"], ["كرتون", "cartoon"], ["انمي", "anime"], ["رياضه", "sport"],
    ["افلام", "movie"], ["اغاني", "music"], ["اسلامي", "islamic"], ["وثائقي", "documentary"],
    ["الاهلي", "ahly"], ["الزمالك", "zamalek"], ["المصارعه", "wwe"], ["التلفزيون", "tv"],
  ];

  function searchNeedles(q) {
    const nq = norm(q);
    const bare = nq.replace(/^ال/, "");
    const out = new Set([nq, bare]);
    const probe = bare.length >= 3 ? bare : nq;
    for (const [ar, lat] of AR_ALIASES) {
      if (probe === ar || (ar.length >= 3 && (probe.includes(ar) || ar.includes(probe)))) out.add(norm(lat));
    }
    return [...out].filter(Boolean);
  }

  function paintChannels() {
    const list = $("#ch-list");
    const q = norm(chQuery);
    list.textContent = "";
    if (!q) {
      paintRows(list, chItems.map((c) => ({ c, g: chGroup })), "مفيش قناة في القسم ده.");
      return;
    }
    // A search that only looks at the section on screen answers "no such channel" for a channel
    // that is simply in another section. So a query searches every section.
    if (!searchIndex) {
      list.append(h("p", { class: "empty", text: "بندوّر في كل الأقسام…" }));
      loadSearchIndex()
        .then(() => { if (norm(chQuery) === q) paintChannels(); })
        .catch(() => { list.textContent = ""; list.append(h("p", { class: "empty", text: "مش قادرين ندوّر دلوقتي. جرّب تاني." })); });
      return;
    }
    const needles = searchNeedles(chQuery);
    const hits = searchIndex.filter((x) => {
      const n = norm(x.c.n);
      return needles.some((k) => n.includes(k));
    });
    paintRows(list, hits, "مفيش قناة بالاسم ده. جرّب كلمة تانية.");
  }

  function paintRows(list, rows, emptyText) {
    if (!rows.length) { list.append(h("p", { class: "empty", text: emptyText })); return; }
    const frag = document.createDocumentFragment();
    const listForNext = rows.map((x) => x.c);
    for (const x of rows.slice(0, 400)) {
      const ch = x.c;
      frag.append(h("button", { class: "crow", onclick: () => playChannel(ch, x.g, listForNext) },
        logoEl(ch.l, ch.n),
        h("div", { class: "meta" },
          h("b", { text: ch.n }),
          h("span", { text: ch.a && ch.a.length ? "مصادر بديلة: " + AR(ch.a.length) : "مصدر واحد" }),
          webNote(ch) ? h("span", { class: "warn", text: webNote(ch) }) : ""),
        h("div", { class: "play" }, icon("M8 5v14l11-7z", 13))));
    }
    list.append(frag);
    if (rows.length > 400) list.append(h("p", { class: "note", text: "بيبان أول ٤٠٠ قناة — ضيّق البحث بكلمة تانية." }));
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  // An icon has to be built in the SVG namespace: createElement("svg") makes an
  // unknown HTML element and nothing draws.
  function icon(d, size) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    if (size) { svg.setAttribute("width", size); svg.setAttribute("height", size); }
    const p = document.createElementNS(SVGNS, "path");
    p.setAttribute("d", d);
    svg.append(p);
    return svg;
  }

  /* ------------------------------------------------------------------ quran */

  let reciter = store.get("reciter", "ar.alafasy");
  let ayahAudio = null;
  let playingAyah = null;

  async function renderQuran() {
    const d = await load("quran").catch(() => null);
    if (!d) return;

    const radios = $("#quran-radios");
    if (!radios.dataset.ready) {
      radios.dataset.ready = "1";
      const row = h("div", { class: "radio-row" });
      for (const r of d.radios.slice(0, 14)) {
        row.append(h("button", { class: "radio", onclick: (e) => playRadio(r, e.currentTarget) },
          h("b", { text: r.name }), h("span", { text: "إذاعة مباشرة" })));
      }
      for (const l of d.radioLinks || []) {
        row.append(h("a", { class: "radio", href: l.u, target: "_blank", rel: "noopener" },
          h("b", { text: l.name }), h("span", { text: "بتفتح في سفاري" })));
      }
      radios.append(h("div", { class: "section-title", text: "إذاعات" }), row);
    }

    const list = $("#q-list");
    if (!list.dataset.ready) {
      list.dataset.ready = "1";
      $("#q-search").addEventListener("input", (e) => paintSurahs(d, e.target.value));
    }
    paintSurahs(d, $("#q-search").value || "");
  }

  function paintSurahs(d, query) {
    const list = $("#q-list");
    const q = norm(query);
    const last = store.get("lastRead", null);
    list.textContent = "";
    if (!q && last && last.n) {
      list.append(h("button", { class: "srow", onclick: () => openSurah(last.n, last.ayah) },
        h("div", { class: "num", text: "↺" }),
        h("div", { class: "meta" }, h("b", { text: "كمّل من " + last.name }), h("span", { text: "آية " + AR(last.ayah) })),
        h("div", { class: "go", text: "‹" })));
    }
    const items = d.surahs.filter((s) => !q || norm(s.name).includes(q) || String(s.n) === q);
    if (!items.length) { list.append(h("p", { class: "empty", text: "مفيش سورة بالاسم ده." })); return; }
    const frag = document.createDocumentFragment();
    for (const s of items) {
      frag.append(h("button", { class: "srow", onclick: () => openSurah(s.n) },
        h("div", { class: "num", text: AR(s.n) }),
        h("div", { class: "meta" }, h("b", { text: "سورة " + s.name }), h("span", { text: AR(s.ayahs) + " آية - " + s.type })),
        h("div", { class: "go", text: "‹" })));
    }
    list.append(frag);
  }

  const surahCache = new Map();

  async function surahText(n) {
    if (surahCache.has(n)) return surahCache.get(n);
    const res = await fetch("https://api.alquran.cloud/v1/surah/" + n + "/quran-uthmani");
    if (!res.ok) throw new Error("quran " + res.status);
    const json = await res.json();
    const out = json.data;
    surahCache.set(n, out);
    return out;
  }

  async function openSurah(n, startAyah) {
    const d = data.quran;
    const meta = d.surahs.find((s) => s.n === n);
    openSheet("سورة " + (meta ? meta.name : n), meta ? AR(meta.ayahs) + " آية - " + meta.type : "", "");
    const body = $("#s-body");
    body.append(h("div", { class: "skel", style: "height:120px" }), h("div", { class: "skel", style: "height:120px;margin-top:10px" }));

    let surah;
    try { surah = await surahText(n); }
    catch {
      body.textContent = "";
      body.append(h("p", { class: "empty", text: "النص مش راضي يتحمّل. اتأكد من النت وجرّب تاني." }));
      return;
    }
    body.textContent = "";

    body.append(h("div", { class: "q-head" },
      h("div", { class: "k", text: surah.revelationType === "Meccan" ? "مكية" : "مدنية" }),
      h("h2", { text: "سورة " + plain(surah.name) }),
      h("p", { text: AR(surah.numberOfAyahs) + " آية - رواية حفص عن عاصم" })));

    const reciters = h("div", { class: "reciter" });
    for (const r of d.reciters) {
      reciters.append(h("button", { text: r.name, "data-r": r.id, class: r.id === reciter ? "on" : "", onclick: () => { reciter = r.id; store.set("reciter", r.id); $$("#s-body .reciter button").forEach((b) => b.classList.toggle("on", b.dataset.r === reciter)); } }));
    }
    body.append(reciters);

    const list = h("div");
    body.append(list);
    for (const ayah of surah.ayahs) {
      const card = h("div", { class: "ayah", "data-n": ayah.numberInSurah },
        h("div", { class: "txt", text: ayah.text.replace(/^\uFEFF/, "") }),
        h("div", { class: "bar" },
          h("span", { class: "n", text: "آية " + AR(ayah.numberInSurah) }),
          h("button", { class: "p", "aria-label": "تشغيل", onclick: () => playAyah(surah, ayah, card) },
            icon("M8 5v14l11-7z", 13))));
      list.append(card);
    }

    body.append(h("p", { class: "note", html: "النص من <a href='https://alquran.cloud' target='_blank' rel='noopener'>AlQuran Cloud</a> (مصحف عثماني)، والصوت من شبكة islamic.network." }));
    $("#s-body").scrollTop = 0;
    if (startAyah) {
      const target = body.querySelector('[data-n="' + startAyah + '"]');
      if (target) target.scrollIntoView({ block: "center" });
    }
  }

  function playAyah(surah, ayah, card) {
    if (!ayahAudio) ayahAudio = new Audio();
    const url = "https://cdn.islamic.network/quran/audio/128/" + reciter + "/" + ayah.number + ".mp3";
    $$("#s-body .ayah").forEach((a) => a.classList.remove("on"));
    card.classList.add("on");
    playingAyah = { surah, ayah, card };
    ayahAudio.src = url;
    ayahAudio.play().catch(() => toast("الصوت مش راضي يشتغل"));
    store.set("lastRead", { n: surah.number, name: plain(surah.name), ayah: ayah.numberInSurah });
    ayahAudio.onended = () => {
      const next = surah.ayahs.find((a) => a.numberInSurah === ayah.numberInSurah + 1);
      if (next) {
        const c = $("#s-body").querySelector('[data-n="' + next.numberInSurah + '"]');
        if (c) { playAyah(surah, next, c); c.scrollIntoView({ block: "center", behavior: "smooth" }); }
      }
    };
  }

  function playRadio(station, btn) {
    const a = $("#radio-audio");
    if (!ayahAudio) ayahAudio = new Audio();
    ayahAudio.pause();
    $$(".radio").forEach((r) => r.classList.remove("on"));
    if (btn) btn.classList.add("on");
    a.src = station.u;
    a.play().then(() => {
      $("#rb-name").textContent = station.name;
      $("#radiobar").hidden = false;
    }).catch(() => toast("الإذاعة مش راضية تشتغل"));
  }

  $("#rb-stop").addEventListener("click", () => {
    const a = $("#radio-audio");
    a.pause(); a.removeAttribute("src"); a.load();
    $("#radiobar").hidden = true;
    $$(".radio").forEach((r) => r.classList.remove("on"));
  });

  /* ------------------------------------------------------------------ kids */

  async function renderKids() {
    const d = await load("kids").catch(() => null);
    const body = $("#kids-body");
    if (!d) { body.append(h("p", { class: "empty", text: "مش قادرين نحمّل الحلقات." })); return; }
    if (body.dataset.ready) return;
    body.dataset.ready = "1";
    const n = d.videos.length; $("#kids-sub").textContent = AR(n) + (n === 1 ? " حلقة واحدة" : n === 2 ? " حلقتين" : n <= 10 ? " حلقات" : " حلقة");

    const grid = h("div", { class: "grid", style: "grid-template-columns:repeat(auto-fill,minmax(150px,1fr))" });
    for (const v of d.videos) {
      grid.append(h("button", { class: "card", onclick: () => openEpisode(v) },
        h("div", { class: "art", style: "aspect-ratio:16/9" },
          (() => { const im = h("img", { src: "https://i.ytimg.com/vi/" + v.id + "/mqdefault.jpg", alt: "", loading: "lazy", decoding: "async" }); im.addEventListener("error", () => im.replaceWith(h("div", { class: "ph", text: "حكايات نور" }))); return im; })()),
        h("div", { class: "t" }, h("b", { text: v.t }), h("span", { text: relDate(v.d) }))));
    }
    body.append(grid);
    body.append(h("p", { class: "note", html: "الحلقات بتشتغل من مشغّل يوتيوب الرسمي. <a href='" + d.channel.url + "' target='_blank' rel='noopener'>القناة كلها على يوتيوب</a>." }));
  }

  function openEpisode(v) {
    openSheet(v.t, relDate(v.d), "");
    const body = $("#s-body");
    body.append(
      h("div", { class: "frame-wrap" },
        h("iframe", {
          src: "https://www.youtube-nocookie.com/embed/" + v.id + "?playsinline=1&rel=0&modestbranding=1",
          title: v.t, allow: "accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen", allowfullscreen: "true"
        })),
      h("div", { class: "hero-actions", style: "margin-top:14px" },
        h("a", { class: "btn", href: "https://www.youtube.com/watch?v=" + v.id, target: "_blank", rel: "noopener", text: "افتح على يوتيوب" })));
  }

  /* ------------------------------------------------------------------ manga */

  async function renderManga() {
    const d = await load("manga").catch(() => null);
    const body = $("#manga-body");
    if (!d) { body.append(h("p", { class: "empty", text: "مش قادرين نحمّل المانجا." })); return; }
    if (body.dataset.ready) return;
    body.dataset.ready = "1";
    paintManga(d);
  }

  function paintManga(d) {
    const body = $("#manga-body");
    body.textContent = "";
    $("#manga-sub").textContent = AR(d.titles.length) + " عمل - اتحدثت " + relDate(d.generated);

    if (mangaAsList) {
      const list = h("div", { class: "list" });
      for (const t of d.titles) {
        list.append(h("button", { class: "crow", onclick: () => openTitle(t) },
          h("div", { class: "meta" }, h("b", { text: t.n }), h("span", { text: AR(t.chapters.length) + " فصل عربي" })),
          h("div", { class: "play" }, icon("M9 6l6 6-6 6z", 14))));
      }
      body.append(list);
    } else {
      const grid = h("div", { class: "grid" });
      for (const t of d.titles) {
        grid.append(h("button", { class: "card", onclick: () => openTitle(t) },
          coverArt(t),
          h("div", { class: "t" }, h("b", { text: t.n }), h("span", { text: AR(t.chapters.length) + " فصل عربي" }))));
      }
      body.append(grid);
    }
    body.append(h("p", { class: "note", html: "المانجا من <a href='https://mangadex.org' target='_blank' rel='noopener'>MangaDex</a> — فصول مترجمة للعربي بس. التحديث بيوصل مع نشرة النسخة." }));
  }

  let mangaCoverFails = 0;
  let mangaAsList = false;

  function coverArt(t) {
    const art = h("div", { class: "art" });
    if (!t.cover) { noteCoverFail(); return art; }
    art.append(smartImg(t.cover, { onFail: (img) => { img.remove(); noteCoverFail(); } }));
    return art;
  }

  // If the covers cannot be shown, a grid of empty frames is worse than a list.
  function noteCoverFail() {
    mangaCoverFails++;
    if (mangaCoverFails >= 4 && !mangaAsList) { mangaAsList = true; paintManga(data.manga); }
  }

  function openTitle(t) {
    openSheet(t.n, t.alt || AR(t.chapters.length) + " فصل", "");
    const body = $("#s-body");
    if (t.cover) {
      const big = smartImg(t.cover.replace(".256.jpg", ".512.jpg"), { eager: true, onFail: (im) => im.remove() });
      big.setAttribute("style", "width:120px;border-radius:12px;margin:0 auto 14px");
      body.append(big);
    }
    if (t.tags && t.tags.length) body.append(h("div", { class: "chips", style: "justify-content:center" }, ...t.tags.map((g) => h("span", { class: "chip-btn", text: g }))));
    const list = h("div", { class: "chlist", style: "margin-top:12px" });
    for (const c of t.chapters) {
      list.append(h("button", { class: "chrow", onclick: () => openChapter(t, c) },
        h("span", { text: "فصل " + AR(c.num || "?") }),
        h("b", { text: c.t || "بدون عنوان" }),
        h("span", { text: AR(c.pages.length) + " صفحة" })));
    }
    body.append(h("div", { class: "section-title", text: "الفصول" }), list);
  }

  function openChapter(t, c) {
    openSheet("فصل " + AR(c.num || "?"), t.n, "");
    const body = $("#s-body");
    const pages = h("div", { class: "pages" });
    c.pages.forEach((p, i) => {
      const src = "https://uploads.mangadex.org/data/" + p;
      pages.append(smartImg(src, {
        alt: "صفحة " + (i + 1), eager: i < 2,
        onFail: (img) => img.replaceWith(h("a", { class: "empty", href: src, target: "_blank", rel: "noopener", text: "الصفحة " + AR(i + 1) + " مش ظاهرة — افتحها" }))
      }));
    });
    body.append(pages);
    const idx = t.chapters.findIndex((x) => x.id === c.id);
    const next = t.chapters[idx - 1];
    if (next) body.append(h("div", { class: "hero-actions", style: "justify-content:center;margin:16px 0 4px" },
      h("button", { class: "btn red", text: "الفصل اللي بعده", onclick: () => openChapter(t, next) })));
    body.append(h("p", { class: "note", text: "لو صفحة مش ظاهرة، اسحب لتحت شوية — الصور بتتحمّل مع التمرير." }));
    body.scrollTop = 0;
    store.set("lastManga", { id: t.id, ch: c.id });
  }

  /* ------------------------------------------------------------------ sheet */

  let sheetOpen = false;

  function openSheet(title, sub, actionLabel) {
    const s = $("#sheet");
    $("#s-title").textContent = title || "";
    $("#s-sub").textContent = sub || "";
    $("#s-body").textContent = "";
    const act = $("#s-action");
    act.hidden = !actionLabel;
    if (actionLabel) act.textContent = actionLabel;
    s.hidden = false;
    sheetOpen = true;
    document.body.style.overflow = "hidden";
    if (!history.state || !history.state.sheet) history.pushState({ sheet: 1 }, "");
  }

  function closeSheet(silent) {
    const s = $("#sheet");
    if (!sheetOpen) { if (!silent) return; }
    s.hidden = true;
    $("#s-body").textContent = "";
    sheetOpen = false;
    document.body.style.overflow = "";
    if (ayahAudio) { ayahAudio.onended = null; }
  }

  $("#s-close").addEventListener("click", () => {
    if (history.state && history.state.sheet) history.back();
    else closeSheet();
  });

  window.addEventListener("popstate", () => {
    if (sheetOpen) closeSheet(true);
    else if (!$("#player").hidden) closePlayer();
  });

  /* ------------------------------------------------------------------ PWA */

  function bindInstall() {
    const btn = $("#install-btn");
    const standalone = window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    if (standalone) { btn.hidden = true; return; }
    btn.hidden = false;

    let deferred = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; });
    btn.addEventListener("click", async () => {
      if (deferred) { deferred.prompt(); deferred = null; return; }
      openSheet("حطّ هيرو على الشاشة الرئيسية", "خطوتين وخلاص", "");
      $("#s-body").append(
        h("div", { class: "ayah" }, h("div", { class: "txt", style: "font-size:16px;line-height:2;text-align:start;font-family:inherit" },
          h("div", { text: "١. دوس على زرار المشاركة (المربع اللي فيه سهم) في سفاري." }),
          h("div", { text: "٢. اختار «إضافة إلى الشاشة الرئيسية»." }))),
        h("p", { class: "note", text: "بعد كده هتلاقي أيقونة هيرو على الشاشة، وبتفتح على طول من غير شريط سفاري." }));
    });
  }

  // A phone that added this page to its home screen keeps the copy it first installed. The worker
  // takes over immediately (skipWaiting + clients.claim) and the page reloads itself once when the
  // new worker activates, so a fix reaches a phone that never clears its cache. One reload only:
  // the flag is set before reloading and checked before doing it again.
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).then((reg) => {
        try { reg.update(); } catch (e) {}
        reg.addEventListener("updatefound", () => {
          const w = reg.installing;
          if (!w) return;
          w.addEventListener("statechange", () => {
            if (w.state !== "activated") return;
            if (!navigator.serviceWorker.controller) return;
            if (sessionStorage.getItem("hero-reloaded") === "1") return;
            sessionStorage.setItem("hero-reloaded", "1");
            location.reload();
          });
        });
      }).catch(() => {});
    });
  }

  /* ------------------------------------------------------------------ boot */

  function boot() {
    bindPlayer();
    bindInstall();
    const name = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0];
    showTab(TABS.includes(name) ? name : "home", { push: false });
    load("channels").catch(() => {});
  }

  document.addEventListener("DOMContentLoaded", boot);
  if (document.readyState !== "loading") boot();
})();
