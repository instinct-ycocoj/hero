/* Hero owner page. Everything the user builds leave out lives here: movie, music and
   Christian religious channels are shown next to the rest, in the same sections and order.

   The password is a curtain, not a lock: this page is served from a public repository, so
   anyone who reads the source or fetches the data files directly can see the same channels.
   It keeps the page out of the way, nothing more. */
const PASS_SHA = "c1d045ecea66e7597259ff94f739adfe0c3c489da04eab309fc783ec49b0d05a";
const KEY = "hero-owner";

const $ = (s) => document.querySelector(s);
const AR = (n) => String(n).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);

let index = null;
const cache = {};
let group = "";
let items = [];

async function sha(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const kid of kids) if (kid) n.append(kid);
  return n;
}

async function unlock() {
  $("#gate").style.display = "none";
  $("#app").style.display = "block";
  await boot();
}

$("#go").addEventListener("click", async () => {
  const v = $("#pw").value.trim();
  if ((await sha(v)) === PASS_SHA) { sessionStorage.setItem(KEY, "1"); unlock(); }
  else $("#err").textContent = "كلمة السر غلط";
});
$("#pw").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#go").click(); });

if (sessionStorage.getItem(KEY) === "1") unlock();

async function boot() {
  const res = await fetch("../data/owner-lists.json", { cache: "no-cache" });
  index = await res.json();
  const chips = $("#chips");
  chips.textContent = "";
  for (const g of index.lists) {
    chips.append(el("button", { text: g.name.replace(" (iptv-org)", "") + " (" + AR(g.count) + ")", "data-g": g.id, onclick: () => open(g.id) }));
  }
  open(index.lists[0] && index.lists[0].id);
}

async function open(id) {
  if (!id) return;
  group = id;
  document.querySelectorAll("#chips button").forEach((b) => b.classList.toggle("on", b.dataset.g === id));
  if (!cache[id]) {
    const res = await fetch("../data/l/" + id + ".json", { cache: "no-cache" });
    cache[id] = (await res.json()).items || [];
  }
  items = cache[id];
  paint();
}

function paint() {
  const q = $("#q").value.trim().toLowerCase();
  const list = $("#list");
  list.textContent = "";
  const shown = q ? items.filter((c) => c.n.toLowerCase().includes(q)) : items;
  $("#count").textContent = AR(shown.length) + " قناة" + (q ? " فيها «" + q + "»" : "");
  const frag = document.createDocumentFragment();
  for (const ch of shown.slice(0, 400)) {
    frag.append(el("button", { onclick: () => play(ch) },
      ch.l ? el("img", { src: ch.l, alt: "", loading: "lazy" }) : el("span", { text: "📺" }),
      el("span", { text: ch.n })));
  }
  list.append(frag);
}

$("#q").addEventListener("input", paint);

let hls = null;
let dash = null;

function stop() {
  if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  if (dash) { try { dash.reset(); } catch (e) {} dash = null; }
}

function play(ch) {
  const v = $("#v");
  stop();
  $("#pname").textContent = ch.n;
  $("#player").classList.add("on");
  const url = ch.u;
  if (/\.mpd(\?|#|$)/i.test(url) && window.dashjs) {
    dash = window.dashjs.MediaPlayer().create();
    dash.initialize(v, url, false);
  } else if (window.Hls && window.Hls.isSupported()) {
    hls = new window.Hls({ enableWorker: true });
    hls.loadSource(url);
    hls.attachMedia(v);
  } else {
    v.src = url;
  }
  v.play().catch(() => {});
}

$("#pclose").addEventListener("click", () => {
  stop();
  const v = $("#v");
  v.pause();
  v.removeAttribute("src");
  v.load();
  $("#player").classList.remove("on");
});
