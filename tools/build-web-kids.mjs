#!/usr/bin/env node
// Builds app/data/kids.json: the حكايات نور episodes the web edition embeds.
//
// The channel's public RSS feed is the only list needed, and it cannot be read
// from the page itself (YouTube sends no CORS header), so it is read here and
// baked in. Run it after new episodes go up; the embed uses YouTube's official
// player, nothing is downloaded or re-hosted.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const OUT = "app/data/kids.json";
const CHANNEL = process.argv.includes("--channel") ? process.argv[process.argv.indexOf("--channel") + 1] : "UCdMBPxwx6Fzn_PBABopmfKA";
const UA = "Hero-WebBuild/1.0 (+https://instinct-ycocoj.github.io/hero/)";

const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}`, { headers: { "User-Agent": UA } });
if (!res.ok) throw new Error(`${res.status} feed`);
const xml = await res.text();

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
  const e = m[1];
  const id = (/<yt:videoId>([^<]+)<\/yt:videoId>/.exec(e) || [])[1];
  const title = (/<title>([^<]*)<\/title>/.exec(e) || [])[1] || "";
  const published = (/<published>([^<]+)<\/published>/.exec(e) || [])[1] || "";
  return { id, t: unescape(title), d: published.slice(0, 10) };
}).filter((v) => v.id);

const channelName = (/<title>([^<]*)<\/title>/.exec(xml) || [])[1] || "حكايات نور";

const payload = {
  schema: 1,
  generated: new Date().toISOString(),
  channel: { id: CHANNEL, name: unescape(channelName), url: `https://www.youtube.com/channel/${CHANNEL}` },
  videos: entries
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(payload));
console.log(`wrote ${OUT}: ${entries.length} episodes from ${payload.channel.name}`);
