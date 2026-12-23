// Builds matches.json for the Hero site.
//
// The Egyptian league and cup come from TheSportsDB (the only free feed that carries them); any
// fixtures typed by hand in matches-egy.json are kept as well, so a curated Arabic entry survives.
// The European competitions come from football-data.org, called here with the token from the repo
// secret FOOTBALL_DATA_TOKEN, so the token never ships inside the app or in a public file.
//
// Output shape is the one the app already reads: {updated, credit, compNames, channels, matches[]}.

import { readFileSync, writeFileSync } from "node:fs";

const BASE = "https://api.football-data.org/v4";
const TOKEN = process.env.FOOTBALL_DATA_TOKEN;
const OUT = "matches.json";
const EGY = "matches-egy.json";

// Which competitions to ask for, and the Arabic names the app shows.
const EUROPE = {
  CL: "دوري أبطال أوروبا",
  PL: "الدوري الإنجليزي",
  BL1: "الدوري الألماني",
  SA: "الدوري الإيطالي",
  PD: "الدوري الإسباني",
  FL1: "الدوري الفرنسي",
};
const MAX_PER_COMP = 12;

// TheSportsDB: the Egyptian Premier League and the League Cup. The key is the service's public test
// key; set THESPORTSDB_KEY in the repo secrets to use a personal one.
const TSDB = "https://www.thesportsdb.com/api/v1/json";
const TSDB_KEY = process.env.THESPORTSDB_KEY || "123";
const EGY_LEAGUES = [
  { id: "4829", comp: "egy-pl" },
  { id: "5185", comp: "egy-cup" },
];

// The service spells the clubs in English; the screen is Arabic.
const CLUB_AR = {
  "Al Ahly": "الأهلي", "Zamalek": "الزمالك", "Pyramids": "بيراميدز", "Pyramids FC": "بيراميدز",
  "Al Masry": "المصري", "Smouha": "سموحة", "Ismaily": "الإسماعيلي", "ENPPI": "إنبي",
  "Ceramica Cleopatra": "سيراميكا كليوباترا", "ZED": "زد", "Zed FC": "زد",
  "National Bank of Egypt": "البنك الأهلي", "Al Ittihad Alexandria": "الاتحاد السكندري",
  "El Gouna": "الجونة", "Ghazl El Mahalla": "غزل المحلة", "Modern Sport": "مودرن سبورت",
  "Tala'ea El Gaish": "طلائع الجيش", "Al-Mokawloon al-Arab": "المقاولون العرب",
  "Petrojet": "بتروجت", "Asyut Petroleum": "بترول أسيوط", "Abou Qir Fertilizers": "أبو قير للأسمدة",
  "Wadi Degla": "وادي دجلة", "El Qanah": "القناة", "Baladeyet El Mahalla": "بلدية المحلة",
  "Pharco": "فاركو", "El Sekka El Hadid": "السكة الحديد", "Aswan": "أسوان", "Haras El Hodoud": "حرس الحدود",
};
const arabic = (name) => CLUB_AR[name] || CLUB_AR[(name || "").trim()] || name || "";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!TOKEN) console.error("FOOTBALL_DATA_TOKEN is not set: European fixtures skipped, the Egyptian ones are still written");

const egy = JSON.parse(readFileSync(EGY, "utf8"));
const out = {
  updated: new Date().toISOString().slice(0, 10),
  credit: "Football data provided by the Football-Data.org API; Egyptian fixtures from TheSportsDB",
  compNames: { ...(egy.compNames || {}) },
  channels: { ...(egy.channels || {}) },
  matches: [...(egy.matches || [])],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [code, name] of (TOKEN ? Object.entries(EUROPE) : [])) {
  out.compNames[code] = out.compNames[code] || name;
  const url = `${BASE}/competitions/${code}/matches?status=SCHEDULED`;
  let res;
  try {
    res = await fetch(url, { headers: { "X-Auth-Token": TOKEN } });
  } catch (e) {
    console.error(`skip ${code}: network ${e.message}`);
    continue;
  }
  if (!res.ok) {
    console.error(`skip ${code}: HTTP ${res.status}`);
    continue;
  }
  let body;
  try {
    body = await res.json();
  } catch (e) {
    console.error(`skip ${code}: bad json ${e.message}`);
    continue;
  }
  const rows = Array.isArray(body.matches) ? body.matches : [];
  let taken = 0;
  for (const m of rows) {
    if (taken >= MAX_PER_COMP) break;
    const start = m.utcDate;
    if (!start) continue;
    // A match the provider still lists as scheduled can already be over; drop anything that
    // started more than six hours ago so the file only carries what is still ahead.
    if (Date.parse(start) < Date.now() - 6 * 3600 * 1000) continue;
    const home = m.homeTeam?.name || m.homeTeam?.shortName;
    const away = m.awayTeam?.name || m.awayTeam?.shortName;
    if (!home || !away) continue;
    out.matches.push({
      id: `fd:${m.id}`,
      comp: code,
      home,
      away,
      start,
      venue: m.venue || "",
      postponed: m.status === "POSTPONED",
    });
    taken++;
  }
  console.log(`${code}: ${taken} matches`);
  await sleep(7000); // the free tier allows 10 calls a minute
}

// --- Egyptian league and cup, from the feed ------------------------------------------------
const season = (() => {
  const d = new Date();
  const y = d.getUTCFullYear();
  return d.getUTCMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
})();

/** The Egyptian entries already in the file: kept when the feed answers nothing (a 429, an outage). */
function previousEgyptian() {
  try {
    const prev = JSON.parse(readFileSync(OUT, "utf8"));
    return (prev.matches || []).filter((m) => String(m.comp || "").startsWith("egy-"));
  } catch { return []; }
}

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) { await sleep(4000 * (i + 1)); continue; }
      if (!res.ok) { console.error(`tsdb: HTTP ${res.status}`); return null; }
      return await res.json();
    } catch (e) {
      console.error(`tsdb: ${e.message}`);
      await sleep(2000 * (i + 1));
    }
  }
  return null;
}

async function egyptian() {
  const seen = new Set(out.matches.map((m) => m.id));
  const keyed = new Set(out.matches.map((m) => `${m.comp}|${m.home}|${m.away}|${String(m.start).slice(0, 10)}`));
  for (const { id, comp } of EGY_LEAGUES) {
    const urls = [
      `${TSDB}/${TSDB_KEY}/eventsnextleague.php?id=${id}`,
      `${TSDB}/${TSDB_KEY}/eventsseason.php?id=${id}&s=${season}`,
    ];
    for (const url of urls) {
      const body = await getJson(url);
      if (!body) continue;
      const events = body.events || [];
      let taken = 0;
      for (const e of events) {
        const start = e.strTimestamp || `${e.dateEvent}T${e.strTime || "00:00:00"}Z`;
        if (!start || !e.strHomeTeam || !e.strAwayTeam) continue;
        if (Date.parse(start) < Date.now() - 3 * 3600 * 1000) continue;
        const mid = `tsdb:${e.idEvent}`;
        const dup = `${comp}|${arabic(e.strHomeTeam)}|${arabic(e.strAwayTeam)}|${String(start).slice(0, 10)}`;
        if (seen.has(mid) || keyed.has(dup)) continue;
        seen.add(mid);
        keyed.add(dup);
        out.matches.push({ id: mid, comp, home: arabic(e.strHomeTeam), away: arabic(e.strAwayTeam), start, venue: e.strVenue || "", postponed: false });
        taken++;
      }
      console.log(`${comp} ${url.includes("next") ? "next" : "season"}: ${taken} fixtures`);
    }
    await sleep(1500);
  }
}
await egyptian();
if (out.matches.filter((m) => String(m.comp || "").startsWith("egy-")).length === 0) {
  // The feed answered nothing this run. Losing local football because of one 429 is worse than
  // showing the last fixtures it gave us, so the previous file's Egyptian rows are carried over.
  const kept = previousEgyptian();
  out.matches.push(...kept);
  console.log(`egyptian feed empty: kept ${kept.length} fixtures from the previous file`);
}

// One rule for every source: a fixture that kicked off more than three hours ago is history. It
// used to apply only to the provider's rows, which left two five-day-old hand-typed fixtures on the
// screen while the feed was quietly dropping the rest.
out.matches = out.matches.filter((m) => Date.parse(m.start) >= Date.now() - 3 * 3600 * 1000);
out.matches.sort((a, b) => String(a.start).localeCompare(String(b.start)));

const text = JSON.stringify(out, null, 2) + "\n";
let previous = "";
try {
  previous = readFileSync(OUT, "utf8");
} catch {}
if (previous === text) {
  console.log("matches.json unchanged");
} else {
  writeFileSync(OUT, text);
  console.log(`matches.json written: ${out.matches.length} matches`);
}
