#!/usr/bin/env node
// 產生 src/prices.json：warframe.market 近 7 天成交價，依成交量加權的中位數（白金）
// 只讀 src/data.json 裡已有的 slug，不動其他資料；每週由 GitHub Actions 跑，也可以手動 `npm run prices`
// v2 沒有統計端點，只能用標示 deprecated 的 v1；抓不到的沿用上次的價格，失敗太多就整個放棄、不寫檔
import { readFile, writeFile } from "node:fs/promises";

const DATA = new URL("../src/data.json", import.meta.url), OUT = new URL("../src/prices.json", import.meta.url);
const DAYS = 7, GAP_MS = 350, MAX_FAIL = 0.2;   // 官方限速每秒 3 次
const UA = { "User-Agent": "wf-grind-list-data/1" };   // Node 預設的 User-Agent 會被 Cloudflare 擋

const data = JSON.parse(await readFile(DATA, "utf8"));
const slugs = [...new Set([...data.items.map(i => i.wfm), ...data.items.flatMap(i => (i.parts ?? []).map(p => p.wfm))].filter(Boolean))].sort();
let old = {};
try { old = JSON.parse(await readFile(OUT, "utf8")).p ?? {}; } catch { /* 第一次跑 */ }

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function stats(slug) {
  for (let tries = 0; tries < 4; tries++) {
    const r = await fetch(`https://api.warframe.market/v1/items/${slug}/statistics`, { headers: UA });
    if (r.status === 429 || r.status >= 500) { await sleep(2000 * (tries + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status}`);
    return (await r.json()).payload?.statistics_closed?.["90days"] ?? [];
  }
  throw new Error("重試用完");
}
// 成交量加權中位數：依每日中位數排序，累計成交量過半的那一天
function weightedMedian(days) {
  const xs = days.filter(d => d.volume > 0 && Number.isFinite(d.median)).sort((a, b) => a.median - b.median);
  const total = xs.reduce((a, d) => a + d.volume, 0);
  if (!total) return null;
  let acc = 0;
  for (const d of xs) if ((acc += d.volume) * 2 >= total) return Math.round(d.median);
  return null;
}

const since = Date.now() - DAYS * 86_400_000, p = {};
let fail = 0, none = 0;
for (const [i, slug] of slugs.entries()) {
  try {
    // 模組等有等級的統計會分開列；這裡的裝備與部件都沒有等級
    const v = weightedMedian((await stats(slug)).filter(d => Date.parse(d.datetime) >= since && !d.mod_rank));
    if (v === null) none++; else p[slug] = v;
  } catch (e) {
    fail++;
    if (old[slug] !== undefined) p[slug] = old[slug];
    console.error(`${slug}: ${e.message}`);
  }
  if ((i + 1) % 100 === 0) console.log(`${i + 1}/${slugs.length}`);
  await sleep(GAP_MS);
}
if (fail > slugs.length * MAX_FAIL) { console.error(`失敗 ${fail}/${slugs.length}，不寫檔`); process.exit(1); }
await writeFile(OUT, JSON.stringify({ date: new Date().toISOString().slice(0, 10), days: DAYS, p }));
console.log({ slugs: slugs.length, priced: Object.keys(p).length, noTrades: none, failed: fail });
