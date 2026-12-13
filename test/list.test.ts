import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { earnedXp, itemXp, masteryRank, nodeState, rankName, rankXp, stepGap, toggleNode } from "../src/calc.ts";
import { cleanMarks, emptyMarks, makeExport, parseExport, SaveError, type Known, type Marks } from "../src/save.ts";

const D = JSON.parse(await readFile(new URL("../src/data.json", import.meta.url), "utf8"));
const known: Known = { done: new Set(["/W", "/Y"]), levels: new Map([["/W", 30], ["/K", 40]]), nodes: new Set(["N", "M"]), ranks: new Map([["Hex", 5]]), fed: new Set(["/F"]), skip: new Set(["gear:/W"]), parts: new Map([["/P", 2]]) };
const marks = (): Marks => ({ done: ["/W"], levels: { "/K": 32 }, nodes: { N: 1, M: 2 }, ranks: { Hex: 3 }, fed: ["/F"], skip: ["gear:/W"], parts: { "/P": 2 }, forge: ["/Y"] });
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

test("匯出再匯入完全一致", () => {
  const r = parseExport(JSON.stringify(makeExport(marks(), 1)), known);
  assert.deepEqual(plain(r.marks), marks()); assert.equal(r.dropped, 0);
});
test("只收自己的檔案；DE 的 profile 與 inventory 一律拒絕", () => {
  for (const t of ["", "<html>", "[]", "5", "null", "{}", '{"Results":[{"LoadOutInventory":{"XPInfo":[]}}]}', '{"XPInfo":[],"InfestedFoundry":{}}', '{"format":"other","version":1}'])
    assert.throws(() => parseExport(t, known), SaveError, t);
});
test("版本與結構檢查", () => {
  const f = (o: object) => JSON.stringify({ ...makeExport(marks(), 1), ...o });
  assert.throws(() => parseExport(f({ version: 2 }), known), /較新/);
  for (const o of [{ version: 0 }, { version: "1" }, { marks: null }, { marks: { ...marks(), done: 1 } }, { marks: { ...marks(), nodes: [] } }, { marks: { ...marks(), ranks: null } }])
    assert.throws(() => parseExport(f(o), known), SaveError, JSON.stringify(o));
});
test("不認得或型別不對的丟掉並計數，等級夾在上限內，多餘欄位不留", () => {
  const r = cleanMarks({ done: ["/W", "/W", "/X", 3], nodes: { N: 3, M: 2, __proto__x: 1 }, ranks: { Hex: 99, Nope: 1 }, fed: ["<img>"], skip: ["a"], who: "SECRET" }, known);
  assert.deepEqual(plain(r.marks), { done: ["/W"], levels: {}, nodes: { M: 2 }, ranks: { Hex: 5 }, fed: [], skip: [], parts: {}, forge: [] });
  assert.equal(r.dropped, 7); assert.doesNotMatch(JSON.stringify(r), /SECRET/);
  assert.deepEqual(plain(cleanMarks({ ranks: { Hex: -1 } }, known).marks.ranks), {});
  assert.deepEqual(plain(cleanMarks(JSON.parse('{"nodes":{"__proto__":1}}'), known).marks), plain(emptyMarks()));
  assert.deepEqual(plain(cleanMarks("x", known).marks), plain(emptyMarks()));
});
test("節點：點數、完成判定", () => {
  const n = { xp: 63 };
  assert.deepEqual(nodeState(n, undefined, true), { normal: false, sp: false, left: 126, done: false });
  assert.deepEqual(nodeState(n, 1, true), { normal: true, sp: false, left: 63, done: false });
  assert.deepEqual(nodeState(n, 2, true), { normal: true, sp: true, left: 0, done: true });
  assert.deepEqual(nodeState(n, 1, false), { normal: true, sp: false, left: 0, done: true });
  assert.equal(nodeState({ xp: 0, spOpt: true }, 1, true).done, true);
  assert.equal(nodeState({ xp: 0, spOpt: true }, undefined, true).done, false);
});
test("節點：勾選連動", () => {
  assert.equal(toggleNode(undefined, "normal"), 1); assert.equal(toggleNode(1, "normal"), undefined); assert.equal(toggleNode(2, "normal"), undefined);
  assert.equal(toggleNode(undefined, "sp"), 2); assert.equal(toggleNode(1, "sp"), 2); assert.equal(toggleNode(2, "sp"), 1);
});
test("資料：星圖合計（下限）、銳捷號 41 個節點為 0、ID 不重複", () => {
  const sum = (xs: { xp: number }[]) => xs.reduce((a, n) => a + n.xp, 0), rj = D.nodes.filter((n: { sysEn: string }) => n.sysEn.endsWith("Proxima"));
  // 星圖合計隨改版變動（例：wiki 補上新節點的段位經驗），只檢查下限，不寫死數字
  assert.ok(sum(D.nodes) > 25_000, "星圖合計應超過 25,000"); assert.equal(rj.length, 41); assert.equal(sum(rj), 0);
  const opt = D.nodes.filter((n: { spOpt?: boolean }) => n.spOpt); assert.equal(opt.length, 5); assert.equal(sum(opt), 0);
  for (const k of ["items", "nodes", "synd", "skills", "helminth"]) assert.equal(new Set(D[k].map((x: { id: string }) => x.id)).size, D[k].length, k);
});
test("資料：40 級裝備 54 件；可吞戰甲＝所有非 Prime／Umbra 戰甲", () => {
  assert.equal(D.items.filter((i: { max: number }) => i.max === 40).length, 54);
  assert.equal(itemXp({ max: 40, pts: 100 }), 4000); assert.equal(itemXp({ max: 30, pts: 200 }), 6000);
  const want = D.items.filter((i: { cat: string; en: string }) => i.cat === "frame" && !/ (Prime|Umbra)$/.test(i.en)).map((i: { id: string }) => i.id).sort();
  assert.deepEqual(D.helminth.map((h: { id: string }) => h.id).sort(), want);
});
test("資料：非 Prime 照配方列部件（藍圖在最前、不含資源）；兩份配方取有部件的", () => {
  type P = { id: string; zh: string; need?: number; drops: unknown[] };
  const parts = (en: string): P[] => D.items.find((i: { en: string }) => i.en === en).parts;
  for (const en of ["Ash", "Dera Vandal", "Brakk", "Detron", "Sheev"]) {
    const ps = parts(en);
    assert.equal(ps[0].zh, "藍圖", en); assert.ok(ps.length >= 3, en);
    assert.ok(ps.every(p => p.drops.length === 0 && p.id.startsWith("/Lotus/Types/Recipes/")), en);
  }
  assert.deepEqual(parts("Dual Decurion").slice(1).map(p => p.need), [2, 2]);
  assert.ok(parts("Chroma").some(p => p.id.endsWith("/VOLTHelmetComponent")));
  assert.ok(parts("Ash Prime").some(p => p.drops.length > 0));   // Prime 照舊用遺物
});
test("40 級裝備：+／− 跳到下一階（0、30、32…40），奇數等級對齊", () => {
  assert.equal(stepGap(0, 1), 30); assert.equal(stepGap(30, 1), 32); assert.equal(stepGap(38, 1), 40); assert.equal(stepGap(40, 1), 40);
  assert.equal(stepGap(33, 1), 34); assert.equal(stepGap(12, 1), 30);
  assert.equal(stepGap(40, -1), 38); assert.equal(stepGap(32, -1), 30); assert.equal(stepGap(30, -1), 0); assert.equal(stepGap(0, -1), 0);
  assert.equal(stepGap(33, -1), 32); assert.equal(stepGap(12, -1), 0);
});
test("鑄造中：只收認得的；已滿或有等級的自動拿掉；舊版匯出檔沒有 forge 也能讀", () => {
  const r = cleanMarks({ done: ["/W"], levels: { "/K": 2 }, forge: ["/W", "/K", "/X", "/X", "/Nope", 1] }, { ...known, done: new Set(["/W", "/X", "/K"]) });
  assert.deepEqual(r.marks.forge, ["/X"]); assert.equal(r.dropped, 2);
  const { forge: _, ...old } = marks();
  assert.deepEqual(parseExport(JSON.stringify({ ...makeExport(marks(), 1), marks: old }), known).marks.forge, []);
  assert.throws(() => parseExport(JSON.stringify({ ...makeExport(marks(), 1), marks: { ...old, forge: "x" } }), known), SaveError);
});
test("部件：只收認得的；舊版匯出檔沒有 parts 也能讀", () => {
  const r = cleanMarks({ parts: ["/P", "/P", "/Nope", 1] }, known);   // 舊版陣列：每個算 1 份
  assert.deepEqual(plain(r.marks.parts), { "/P": 1 }); assert.equal(r.dropped, 2);
  const c = cleanMarks({ parts: { "/P": 5, "/Nope": 1 } }, known);   // 份數夾在製作所需內
  assert.deepEqual(plain(c.marks.parts), { "/P": 2 }); assert.equal(c.dropped, 1);
  for (const x of [0, -1, 1.5, "2"]) assert.deepEqual(plain(cleanMarks({ parts: { "/P": x } }, known).marks.parts), {}, String(x));
  const { parts: _, ...old } = marks();
  assert.deepEqual(plain(parseExport(JSON.stringify({ ...makeExport(marks(), 1), marks: old }), known).marks.parts), {});
  assert.throws(() => parseExport(JSON.stringify({ ...makeExport(marks(), 1), marks: { ...old, parts: "x" } }), known), SaveError);
});
test("段位：門檻 2,500×n²，30 之後每級 147,500；邊界剛好升級", () => {
  assert.equal(rankXp(1), 2500); assert.equal(rankXp(30), 2_250_000); assert.equal(rankXp(31), 2_397_500);
  for (let r = 0; r <= 40; r++) {
    assert.equal(masteryRank(rankXp(r)).rank, r, `剛好 ${r}`);
    if (r > 0) assert.equal(masteryRank(rankXp(r) - 1).rank, r - 1, `差 1 到 ${r}`);
  }
  assert.deepEqual(masteryRank(-5), { rank: 0, cur: 0, next: 2500 });
  assert.deepEqual(masteryRank(2_400_000), { rank: 31, cur: 2_397_500, next: 2_545_000 });
  assert.equal(rankName(30), "段位 30"); assert.equal(rankName(32), "傳奇 2");
});
test("已拿段位經驗：滿級、半途、節點一般／鋼韌、內蘊；全滿等於清單總和", () => {
  const d = { items: [{ id: "/W", max: 30, pts: 100 }, { id: "/K", max: 40, pts: 100 }], nodes: [{ id: "N", xp: 63 }, { id: "M", xp: 10 }], skills: [{ id: "S" }] };
  assert.equal(earnedXp(d, { done: ["/W"], levels: { "/K": 32 }, nodes: { N: 1, M: 2 }, ranks: { S: 3 } }), 3000 + 3200 + 63 + 20 + 4500);
  assert.equal(earnedXp(d, emptyMarks()), 0);
  const all = { done: D.items.map((i: { id: string }) => i.id), levels: {}, nodes: Object.fromEntries(D.nodes.map((n: { id: string }) => [n.id, 2])),
    ranks: Object.fromEntries(D.skills.map((s: { id: string; max: number }) => [s.id, s.max])) };
  // 從資料直接加總（資料每次改版都會變，不寫死數字）：裝備滿級 + 節點鋼韌（×2）+ 內蘊滿級
  const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
  const total = sum(D.items, (i: { max: number; pts: number }) => i.max * i.pts) + sum(D.nodes, (n: { xp: number }) => n.xp * 2)
    + sum(D.skills, (s: { max: number }) => s.max * 1500);
  assert.ok(total > 3_000_000, "全清單應超過 300 萬");
  assert.equal(earnedXp(D, all), total);
});
