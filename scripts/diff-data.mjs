#!/usr/bin/env node
// 比較兩版 data.json，輸出給人看的 Markdown 摘要（PR 說明用）
// 用法：node scripts/diff-data.mjs <舊> <新> <輸出.md>；有實質變化（日期以外）時結束碼 0，沒有則 3
import { readFile, writeFile } from "node:fs/promises";

const [oldPath, newPath, outPath] = process.argv.slice(2);
if (!outPath) { console.error("用法：diff-data.mjs <舊> <新> <輸出.md>"); process.exit(1); }
const [a, b] = await Promise.all([oldPath, newPath].map(async p => JSON.parse(await readFile(p, "utf8"))));
const { date: _a, ...restA } = a, { date: _b, ...restB } = b;
if (JSON.stringify(restA) === JSON.stringify(restB)) { await writeFile(outPath, "資料沒有變化。\n"); console.log("沒有變化"); process.exit(3); }

const out = [`資料 ${a.date} → ${b.date}`, ""];
const name = x => (x.zh && x.zh !== x.en ? `${x.en}（${x.zh}）` : x.en);
const list = (xs, max = 40) => xs.slice(0, max).map(x => `- ${x}`).concat(xs.length > max ? [`- …另外 ${xs.length - max} 項`] : []);
// 新增、移除、欄位有變的項目；移除的項目會讓使用者存檔裡對應的勾選被丟掉，特別標出來
function section(title, xs, ys, fields) {
  const A = new Map(xs.map(x => [x.id, x])), B = new Map(ys.map(x => [x.id, x]));
  const added = ys.filter(y => !A.has(y.id)), removed = xs.filter(x => !B.has(x.id));
  const changed = ys.filter(y => A.has(y.id)).flatMap(y => {
    const x = A.get(y.id), d = fields.filter(f => JSON.stringify(x[f]) !== JSON.stringify(y[f]));
    return d.length ? [`${name(y)}：${d.map(f => `${f} ${JSON.stringify(x[f])} → ${JSON.stringify(y[f])}`).join("、")}`] : [];
  });
  out.push(`## ${title}：${xs.length} → ${ys.length}`);
  if (added.length) out.push(`新增 ${added.length}：`, ...list(added.map(name)));
  if (removed.length) out.push(`**移除 ${removed.length}（使用者存檔裡這些勾選會被丟掉，確認是遊戲真的拿掉了）：**`, ...list(removed.map(name)));
  if (changed.length) out.push(`欄位變動 ${changed.length}：`, ...list(changed, 30));
  if (!added.length && !removed.length && !changed.length) out.push("沒有變化");
  out.push("");
}
section("裝備", a.items, b.items, ["en", "zh", "cat", "max", "mr", "pts"]);
section("星圖節點", a.nodes, b.nodes, ["en", "zh", "sys", "mission", "xp", "spOpt"]);
section("集團", a.synd, b.synd, ["en", "zh", "max"]);
section("內蘊", a.skills, b.skills, ["en", "zh", "max"]);
section("Helminth", a.helminth, b.helminth, ["en", "zh"]);

const xp = d => d.nodes.reduce((s, n) => s + n.xp, 0);
const partsOf = d => new Map(d.items.filter(i => i.parts).map(i => [i.id, JSON.stringify(i.parts)]));
const pa = partsOf(a), pb = partsOf(b);
const partsChanged = b.items.filter(i => i.parts && pa.get(i.id) !== pb.get(i.id)).map(name);
const ra = a.relics ?? [], rb = b.relics ?? [], had = new Set(ra.map(x => x.en));
const newRelics = rb.map(r => r.en).filter(r => !had.has(r));
out.push("## 其他",
  `- 星圖段位經驗（一般）：${xp(a).toLocaleString("en-US")} → ${xp(b).toLocaleString("en-US")}`,
  `- 遺物：${ra.length} → ${rb.length}${newRelics.length ? `（新增 ${newRelics.slice(0, 20).join("、")}${newRelics.length > 20 ? "…" : ""}）` : ""}`,
  `- 有遺物資料的 Prime：${pa.size} → ${pb.size}；遺物或部件有變動的：${partsChanged.length ? partsChanged.slice(0, 20).join("、") + (partsChanged.length > 20 ? "…" : "") : "無"}`,
  `- 可交易（有市場連結）：${a.items.filter(i => i.wfm).length} → ${b.items.filter(i => i.wfm).length}`, "");
await writeFile(outPath, out.join("\n"));
console.log(out.join("\n"));
