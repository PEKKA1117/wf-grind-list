// 進入點：畫面渲染與事件。所有文字一律用 textContent，不拼 HTML
import { DATA, PRICES, type Cat, type Item } from "./data.ts";
import { earnedXp, itemXp, masteryRank, nodeState, rankName, stepGap, toggleNode } from "./calc.ts";
import { readImport } from "./import.ts";
import { setTheme, showTheme, type Theme } from "./theme.ts";
import { cleanMarks, emptyMarks, makeExport, SaveError, type Known, type Marks } from "./save.ts";

type Tab = "gear" | "nodes" | "synd" | "skills" | "helminth";
const KEY = "wf-grind-list";
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const fmt = (n: number): string => n.toLocaleString("en-US");
type Child = Node | string | null | false;
function h(tag: string, attrs: Record<string, string | boolean> = {}, ...kids: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v === true) e.setAttribute(k, ""); else if (v !== false) e.setAttribute(k, v);
  for (const k of kids) if (k) e.append(k);
  return e;
}

const CATS: [Cat, string][] = [["frame", "戰甲"], ["primary", "主要武器"], ["secondary", "次要武器"], ["melee", "近戰"], ["companion", "同伴"],
  ["robotic", "同伴武器"], ["zaw", "Zaw"], ["kitgun", "組合槍"], ["amp", "增幅器"], ["kdrive", "K 式懸浮板"], ["archwing", "Archwing"],
  ["archgun", "Archwing 槍械"], ["archmelee", "Archwing 近戰"], ["mech", "亡骸機甲"], ["plexus", "銳捷號配設"]];
const TABS: [Tab, string][] = [["gear", "裝備"], ["nodes", "星圖"], ["synd", "集團"], ["skills", "內蘊"], ["helminth", "Helminth"]];
const NOTES: Record<Tab, string> = {
  gear: "練到滿級就勾，匯入 profile 的話會帶入目前等級，練過的排前面。+N 是練滿能拿的段位經驗，40 級裝備的 31–40 級也算，用 −／+ 跳到下一階（30、32…40，每次 Forma 加 2）。創始人限定的三件預設略過。Prime 裝備指到名稱或按「遺物」可看遺物來源、勾已有的部件；右邊可以只看或不看 Prime。放進鑄造廠的勾「鑄造中」，練了或勾滿就自動取消；「未取得」「鑄造中」「練等中」可以只看那些，未取得是沒滿、沒在鑄造也還沒練的。",
  nodes: "點「一般」「鋼韌」標記通過。+N 是首通還能拿的段位經驗，一般與鋼韌之道各給一次；銳捷號兩邊都沒有。",
  synd: "用 −／+ 調到目前段位。六大集團互相敵對，不打算刷的按「略過」。",
  skills: "用 −／+ 調到目前等級，每級 1,500 段位經驗。",
  helminth: "只列非 Prime、非 Umbra 的戰甲，新戰甲上線首日就能吞噬。",
};

// ---------- 狀態 ----------
const FOUNDERS = DATA.items.filter(i => i.founder).map(i => `gear:${i.id}`);
const KNOWN: Known = {
  done: new Set(DATA.items.map(x => x.id)),
  levels: new Map(DATA.items.map(x => [x.id, x.max])),
  nodes: new Set(DATA.nodes.map(x => x.id)),
  ranks: new Map([...DATA.synd, ...DATA.skills].map(x => [x.id, x.max])),
  fed: new Set(DATA.helminth.map(x => x.id)),
  parts: new Map(DATA.items.flatMap(i => i.parts?.map(p => [p.id, p.need ?? 1] as const) ?? [])),
  skip: new Set([...DATA.items.map(x => `gear:${x.id}`), ...DATA.nodes.map(x => `nodes:${x.id}`), ...DATA.synd.map(x => `synd:${x.id}`),
    ...DATA.skills.map(x => `skills:${x.id}`), ...DATA.helminth.map(x => `helminth:${x.id}`)]),
};
type PrimeView = "all" | "only" | "hide";
// 裝備的進度篩選：未取得 = 沒滿、沒在鑄造、也沒等級；鑄造中 = 勾了鑄造中；練等中 = 有等級但還沒滿（匯入 profile 或 40 級的 −／+ 才有等級）
type Stage = "all" | "new" | "forge" | "grind";
interface Ui { tab: Tab; onlyLeft: boolean; steel: boolean; xpOnly: boolean; prime: PrimeView; stage: Stage }
let marks: Marks = { ...emptyMarks(), skip: [...FOUNDERS] };
const ui: Ui = { tab: "gear", onlyLeft: true, steel: true, xpOnly: false, prime: "all", stage: "all" };
try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    const s = JSON.parse(raw) as { marks?: unknown; ui?: Partial<Ui> };
    marks = cleanMarks(s.marks, KNOWN).marks;
    const u = s.ui ?? {};
    if (TABS.some(([t]) => t === u.tab)) ui.tab = u.tab as Tab;
    ui.onlyLeft = u.onlyLeft !== false; ui.steel = u.steel !== false; ui.xpOnly = u.xpOnly === true;
    if (u.prime === "only" || u.prime === "hide") ui.prime = u.prime;
    if (u.stage === "new" || u.stage === "forge" || u.stage === "grind") ui.stage = u.stage;
  }
} catch { /* 壞掉或被擋就從空的開始 */ }
let undo: Marks | null = null;   // 批次勾選或匯入前的狀態；之後再動手改就失效
let q = "", chip = "";

const say = (text: string, bad = false): void => { const m = $("msg"); m.className = bad ? "msg small bad" : "msg small"; m.textContent = text; };
function persist(): void {
  try { localStorage.setItem(KEY, JSON.stringify({ marks, ui })); } catch { say("瀏覽器拒絕存檔，重新整理後會遺失，請先匯出。", true); }
}
const copy = (): Marks => structuredClone({ ...marks, levels: { ...marks.levels }, nodes: { ...marks.nodes }, ranks: { ...marks.ranks } });
// 單項修改：復原只給批次與匯入用，動手改之後就收起來
function edit(f: () => void): void { undo = null; say(""); f(); persist(); render(); }
function bulk(text: string, f: () => void): void { const before = copy(); f(); undo = before; say(text); persist(); render(); }
const toggle = (xs: string[], id: string): string[] => (xs.includes(id) ? xs.filter(x => x !== id) : [...xs, id]);

// ---------- 每個分頁的資料 ----------
interface Row { key: string; id: string; zh: string; en: string; done: boolean; meta: Child[]; lead?: HTMLElement; rank?: [number, number]; right: string; wiki?: string; wfm?: string; pop?: "relic" | "parts" }
interface Group { id: string; title: string; rows: Row[]; left: number; total: number; bulk: HTMLElement[] }
const skipped = (tab: Tab, id: string): boolean => marks.skip.includes(`${tab}:${id}`);
const nodes = (): typeof DATA.nodes => ui.xpOnly ? DATA.nodes.filter(n => n.xp > 0) : DATA.nodes;
const systems = (): string[] => [...new Set(nodes().map(n => n.sys))];
const rankOf = (id: string): number => marks.ranks[id] ?? 0;
const box = (act: string, id: string, on: boolean, label: string): HTMLElement => {
  const b = h("input", { type: "checkbox", "data-act": act, "data-id": id, "aria-label": label }) as HTMLInputElement;
  b.checked = on;
  return b;
};
const tag = (text: string): HTMLElement => h("span", { class: "tag" }, text);
const forging = (id: string): boolean => marks.forge.includes(id);
const grinding = (id: string): boolean => (marks.levels[id] ?? 0) > 0;
const STAGE: Record<Exclude<Stage, "all">, (id: string) => boolean> = {
  new: id => !marks.done.includes(id) && !forging(id) && !grinding(id), forge: forging, grind: grinding };
const stageOk = (id: string): boolean => ui.stage === "all" || STAGE[ui.stage](id);
const pill = (id: string, which: "normal" | "sp", on: boolean, name: string): HTMLElement =>
  h("button", { type: "button", class: "pill", "data-node": id, "data-which": which, "aria-pressed": String(on), "aria-label": `${name} ${which === "sp" ? "鋼韌之道" : "一般"}` }, which === "sp" ? "鋼韌" : "一般");
const bulkBtn = (kind: string, group: string, text: string): HTMLElement => h("button", { type: "button", class: "link", "data-bulk": kind, "data-group": group }, text);

// 某分頁某組的項目 ID（不含略過）
// 裝備的 Prime 篩選：篩掉的不顯示、不算進剩餘數，批次也不會動到
const isPrime = (i: Item): boolean => / Prime$/.test(i.en);
const primeOk = (i: Item): boolean => ui.prime === "all" || isPrime(i) === (ui.prime === "only");
const gearIn = (cat: string): Item[] => DATA.items.filter(i => i.cat === cat && primeOk(i));
function members(tab: Tab, group: string): string[] {
  const xs = tab === "gear" ? gearIn(group) : tab === "nodes" ? nodes().filter(n => n.sys === group)
    : tab === "synd" ? DATA.synd : tab === "skills" ? DATA.skills.filter(s => s.group === group) : DATA.helminth;
  return xs.map(x => x.id).filter(id => !skipped(tab, id));
}
const spRequired = (ids: string[]): string[] => { const opt = new Set(DATA.nodes.filter(n => n.spOpt).map(n => n.id)); return ids.filter(id => !opt.has(id)); };

function isDone(tab: Tab, id: string): boolean {
  switch (tab) {
    case "gear": return marks.done.includes(id);
    case "nodes": return nodeState(NODE.get(id)!, marks.nodes[id], ui.steel).done;
    case "helminth": return marks.fed.includes(id);
    default: return rankOf(id) >= (KNOWN.ranks.get(id) ?? 0);
  }
}
const NODE = new Map(DATA.nodes.map(n => [n.id, n]));
const groupIds = (tab: Tab): [string, string][] =>
  tab === "gear" ? CATS : tab === "nodes" ? systems().map(s => [s, s]) : tab === "synd" ? [["all", "集團"]]
    : tab === "skills" ? [["railjack", "銳捷號"], ["drifter", "漂泊者"]] : [["all", "可吞噬的戰甲"]];
function tally(tab: Tab): { left: number; total: number } {
  const ids = groupIds(tab).flatMap(([g]) => members(tab, g));
  return { left: ids.filter(id => !isDone(tab, id)).length, total: ids.length };
}

function row(tab: Tab, id: string): Row {
  const done = isDone(tab, id), key = `${tab}:${id}`;
  if (tab === "gear") {
    const i = ITEM.get(id)!, lv = marks.levels[id] ?? 0, forty = i.max === 40, need = i.parts?.reduce((a, p) => a + (p.need ?? 1), 0) ?? 0, got = i.parts?.reduce((a, p) => a + (marks.parts[p.id] ?? 0), 0) ?? 0;
    return { key, id, zh: i.zh, en: i.en, done, lead: box("done", id, done, i.zh),
      meta: [i.mr > 0 && tag(`段位 ${i.mr}`), !forty && lv > 0 && h("span", { class: "tag on" }, `${lv}/${i.max}`),
        !done && got > 0 && h("span", { class: "tag on" }, got === need ? "部件齊了" : `部件 ${got}/${need}`),
        // 已有等級代表領出來了，不再給鑄造中
        !done && lv === 0 && h("label", { class: forging(id) ? "tag forge on" : "tag forge" }, box("forge", id, forging(id), `${i.zh} 鑄造中`), "鑄造中")],
      rank: forty ? [done ? 40 : lv, 40] : undefined, right: done ? "已滿" : `+${fmt(itemXp(i, lv))}`, wiki: i.en, wfm: i.wfm, pop: popKind(i) };
  }
  if (tab === "nodes") {
    const n = NODE.get(id)!, s = nodeState(n, marks.nodes[id], ui.steel);
    return { key, id, zh: n.zh, en: n.en === n.zh ? n.sysEn : `${n.en} · ${n.sysEn}`, done,
      meta: [tag(n.mission), pill(id, "normal", s.normal, n.zh), ui.steel && !n.spOpt && pill(id, "sp", s.sp, n.zh)], right: done ? "完成" : s.left ? `+${fmt(s.left)}` : "" };
  }
  if (tab === "helminth") {
    const x = FRAME.get(id)!;
    return { key, id, zh: x.zh, en: x.en, done, lead: box("fed", id, done, x.zh), meta: [], right: "", wiki: x.en };
  }
  const x = RANKED.get(id)!, at = rankOf(id);
  return { key, id, zh: x.zh, en: x.en, done, meta: [], rank: [at, x.max], right: done ? "已滿" : tab === "skills" ? `+${fmt((x.max - at) * 1500)}` : "" };
}
const ITEM = new Map<string, Item>(DATA.items.map(i => [i.id, i]));
const FRAME = new Map(DATA.helminth.map(x => [x.id, x]));
const RANKED = new Map([...DATA.synd, ...DATA.skills].map(x => [x.id, x]));

function groups(): Group[] {
  const tab = ui.tab, out: Group[] = [];
  for (const [g, title] of groupIds(tab)) {
    if (chip && chip !== g) continue;
    const ids = members(tab, g), all = ids.map(id => row(tab, id));
    // 練等中排最前、鑄造中其次；穩定排序，其餘維持字母序
    const rank = (id: string): number => (grinding(id) ? 2 : forging(id) ? 1 : 0);
    if (tab === "gear") all.sort((a, b) => rank(b.id) - rank(a.id));
    const staged = tab === "gear" && ui.stage !== "all";
    const rows = all.filter(r => (!ui.onlyLeft || !r.done) && (!staged || stageOk(r.id)) && (!q || `${r.zh} ${r.en}`.toLowerCase().includes(q)));
    const bulks: HTMLElement[] = [];
    // 搜尋或只看鑄造中／練等中時不給批次，免得動到沒顯示的項目
    if (!q && !staged && ids.length) {
      if (tab === "gear") bulks.push(bulkBtn("gear", g, ids.every(id => marks.done.includes(id)) ? "全部取消" : "整類全滿"));
      if (tab === "nodes") {
        bulks.push(bulkBtn("normal", g, ids.every(id => marks.nodes[id]) ? "一般全部取消" : "一般全通"));
        const sp = spRequired(ids);
        if (ui.steel && sp.length) bulks.push(bulkBtn("sp", g, sp.every(id => marks.nodes[id] === 2) ? "鋼韌全部取消" : "鋼韌全通"));
      }
      if (tab === "synd" || tab === "skills") bulks.push(bulkBtn("rank", g, ids.every(id => isDone(tab, id)) ? "全部歸零" : "全部已滿"));
      if (tab === "helminth") bulks.push(bulkBtn("fed", g, ids.every(id => marks.fed.includes(id)) ? "全部取消" : "全部餵完"));
    }
    // 全部完成的組也要留著標題，才按得到取消
    if (rows.length || (!q && bulks.length && (chip === g || groupIds(tab).length === 1))) out.push({ id: g, title, rows, left: all.filter(r => !r.done).length, total: all.length, bulk: bulks });
  }
  return out;
}

// ---------- 渲染 ----------
function rowEl(r: Row): HTMLElement {
  const gear = r.key.startsWith("gear:");
  const step = (d: number, text: string, off: boolean): HTMLElement =>
    h("button", { type: "button", class: "step", [gear ? "data-gap" : "data-step"]: String(d), "data-id": r.id, disabled: off,
      "aria-label": gear ? `${r.zh} ${d > 0 ? "下" : "上"}一階` : `${r.zh} ${d > 0 ? "加" : "減"} 1 級` }, text);
  return h("li", { class: `row${r.done ? " done" : ""}` },
    r.lead ?? null,
    h("div", { class: r.pop ? "name has-rel" : "name", ...(r.pop ? { "data-rel": r.id } : {}) }, h("b", {}, r.zh), r.en !== r.zh && h("span", { class: "en" }, r.en), ...r.meta,
      !!r.pop && h("button", { type: "button", class: "tag rel-btn", "data-rel-btn": r.id, "aria-expanded": "false", "aria-label": `${r.zh} 的${POP[r.pop]}` }, r.pop === "relic" ? "遺物" : "部件"),
      !!r.pop && h("div", { class: "pop" })),
    r.rank ? h("div", { class: "prog" }, step(-1, "−", r.rank[0] <= 0), meter(r.rank[0], r.rank[1]), h("span", { class: "num" }, `${r.rank[0]}/${r.rank[1]}`), step(1, "+", r.rank[0] >= r.rank[1])) : null,
    h("span", { class: "num right" }, r.right),
    r.wfm ? priceTag(r.wfm) : null,
    r.wfm ? h("a", { href: market(r.wfm), target: "_blank", rel: "noopener noreferrer", "aria-label": `${r.zh} 的 warframe.market 頁面` }, "市場") : null,
    r.wiki ? h("a", { href: `https://wiki.warframe.com/w/${encodeURIComponent(r.wiki.replaceAll(" ", "_"))}#Acquisition`, target: "_blank", rel: "noopener noreferrer", "aria-label": `${r.zh} 的取得方式（wiki）` }, "取得") : null,
    h("button", { type: "button", class: "link", "data-skip": r.key, "aria-label": `略過 ${r.zh}` }, "略過"));
}
// 價格：近 7 天沒有成交的不顯示
const priceOf = (slug: string): number | undefined => (Object.hasOwn(PRICES.p, slug) ? PRICES.p[slug] : undefined);
const priceTag = (slug: string): Child => {
  const v = priceOf(slug);
  return v !== undefined && h("span", { class: "num price", title: `warframe.market 近 ${PRICES.days} 天成交中位數（${PRICES.date}）` }, `${fmt(v)}p`);
};
const market = (slug: string): string => `https://warframe.market/zh-hant/items/${encodeURIComponent(slug)}`;
// 部件彈出框：Prime 等列遺物來源；其餘（非 Prime 戰甲、Vandal 等）只列製作要的部件。清單重畫很頻繁，內容等第一次指到才建
const popKind = (i: Item): Row["pop"] => !i.parts ? undefined : i.parts.some(p => p.drops.length > 0) ? "relic" : "parts";
const POP = { relic: "遺物來源", parts: "部件" } as const;
const RARITY = ["普通", "罕見", "稀有"];
function fillPop(host: HTMLElement): HTMLElement {
  const pop = host.querySelector<HTMLElement>(".pop")!;
  if (pop.childElementCount) return pop;
  const i = ITEM.get(host.dataset.rel!)!, kind = popKind(i)!, relic = kind === "relic";
  const link = (slug: string | undefined, label: string, text: string): Child =>
    slug ? h("span", { class: "mk" }, priceTag(slug), h("a", { href: market(slug), target: "_blank", rel: "noopener noreferrer", "aria-label": label }, text)) : null;
  pop.append(
    h("div", { class: "pop-head" }, h("b", {}, `${i.zh} ${POP[kind]}`), link(i.wfm, `${i.zh}${relic ? " 套裝" : ""} 的 warframe.market 頁面`, relic ? "市場（套裝）" : "市場")),
    ...i.parts!.map(p => h("div", { class: "part" },
      h("div", { class: "part-name" }, h("span", { class: "check" }, ...partBoxes(i.zh, p), h("b", {}, p.zh), (p.need ?? 1) > 1 && h("span", { class: "need" }, `×${p.need}`)),
        p.en !== p.zh && h("span", { class: "en" }, p.en), link(p.wfm, `${i.zh} ${p.zh} 的 warframe.market 頁面`, "市場")),
      ...[2, 1, 0].map(r => p.drops.filter(d => d[1] === r)).map((ds, k) => ds.length > 0 && h("p", { class: `drops r${2 - k}` },
        h("span", { class: "rar" }, RARITY[2 - k]), ...ds.map(([ix]) => h("span", { class: "relic", title: DATA.relics[ix].en }, DATA.relics[ix].zh)))))),
    relic ? h("p", { class: "small muted" }, "含已入庫的遺物。") : h("p", { class: "small muted" }, "來源見「取得」。"));
  return pop;
}
// 要兩份的部件給兩個勾選框，勾一個 +1、取消一個 −1；前 have 個顯示為已勾
function partBoxes(item: string, p: { id: string; zh: string; need?: number }): HTMLElement[] {
  const n = p.need ?? 1, have = marks.parts[p.id] ?? 0;
  return Array.from({ length: n }, (_, k) => {
    const b = box("part", p.id, have > k, n > 1 ? `已有 ${item} ${p.zh} 第 ${k + 1} 份` : `已有 ${item} ${p.zh}`);
    b.dataset.n = String(k + 1);
    return b;
  });
}
// 同一時間只開一個：指到 0.25 秒後才開（掃過清單不會一直跳），離開後留 0.3 秒（滑出去再回來不會斷）；
// 新的一開，舊的立刻關。按「遺物」會釘住，指到別列或點外面才關
let shown: HTMLElement | null = null, pinned = false, showT = 0, hideT = 0;
function showPop(host: HTMLElement, pin = false): void {
  clearTimeout(showT); clearTimeout(hideT);
  if (shown !== host) { hidePop(); fillPop(host); host.classList.add("show"); host.querySelector("[data-rel-btn]")?.setAttribute("aria-expanded", "true"); shown = host; pinned = false; }
  pinned ||= pin;
}
function hidePop(): void {
  clearTimeout(hideT);
  if (!shown) return;
  const host = shown;
  shown = null; pinned = false;
  host.classList.remove("show"); host.querySelector("[data-rel-btn]")?.setAttribute("aria-expanded", "false");
  if (host.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
}
function meter(a: number, b: number): HTMLElement {
  const fill = h("i");
  fill.style.width = `${b ? (a / b) * 100 : 0}%`;
  return h("span", { class: "meter", "aria-hidden": "true" }, fill);
}
// 依勾選推算的段位：只算清單裡的項目；遊戲裡經驗夠了還要通過段位測驗才會升級
const XP_ALL = earnedXp(DATA, { done: DATA.items.map(i => i.id), levels: {}, nodes: Object.fromEntries(DATA.nodes.map(n => [n.id, 2 as const])), ranks: Object.fromEntries(DATA.skills.map(s => [s.id, s.max])) });
function mrSummary(): HTMLElement[] {
  const xp = earnedXp(DATA, marks), m = masteryRank(xp);
  return [
    h("div", { class: "mr-head" }, h("span", { class: "small muted", title: "只算清單裡勾過的；經驗夠了還要通過段位測驗" }, "依勾選推算"), h("b", {}, rankName(m.rank)), meter(xp - m.cur, m.next - m.cur),
      h("span", { class: "num small" }, `距 ${rankName(m.rank + 1)} 還差 ${fmt(m.next - xp)}`)),
    h("p", { class: "num small muted" }, `已拿 ${fmt(xp)} / 清單共 ${fmt(XP_ALL)} 段位經驗`),
  ];
}
function render(): void {
  // 重畫後把焦點還給同一個控制項，鍵盤操作才不會每按一次就跳回頁首
  const f = document.activeElement as HTMLElement | null;
  // 勾部件會重畫，原本開著的彈出框要再打開
  // 勾部件等操作會重畫，開著的彈出框要在新的 DOM 上再打開
  const openRel = shown?.dataset.rel, wasPinned = pinned;
  shown = null; clearTimeout(showT); clearTimeout(hideT);
  const sel = f && $("list").contains(f) ? ["act", "id", "n", "node", "which", "step", "gap", "bulk", "group"].filter(k => f.dataset[k] !== undefined).map(k => `[data-${k}="${CSS.escape(f.dataset[k]!)}"]`).join("") : "";
  $("tabs").replaceChildren(...TABS.map(([id, label]) => {
    const t = tally(id);
    return h("button", { type: "button", "data-tab": id, "aria-pressed": String(ui.tab === id) }, h("span", {}, label), h("b", { class: "num" }, fmt(t.left)), h("small", { class: "num" }, `共 ${fmt(t.total)}`));
  }));
  const gs0 = groupIds(ui.tab);
  $("chips").replaceChildren(...(ui.tab === "gear" || ui.tab === "nodes" ? [["", "全部"] as [string, string], ...gs0.filter(([g]) => ui.tab !== "gear" || gearIn(g).length > 0)] : []).map(([id, label]) =>
    h("button", { type: "button", "data-chip": id, "aria-pressed": String(chip === id) }, label)));
  $<HTMLInputElement>("only-left").checked = ui.onlyLeft;
  $<HTMLInputElement>("steel").checked = ui.steel;
  $<HTMLInputElement>("xp-only").checked = ui.xpOnly;
  $("steel-wrap").hidden = $("xp-wrap").hidden = ui.tab !== "nodes";
  $("prime-wrap").hidden = $("stage-wrap").hidden = ui.tab !== "gear";
  // 按鈕上的數字照 Prime 篩選與略過算，跟清單一致
  const gearIds = ui.tab === "gear" ? CATS.flatMap(([g]) => members("gear", g)) : [];
  for (const b of $("stage-wrap").querySelectorAll<HTMLElement>("[data-stage]")) {
    const st = b.dataset.stage as Stage, n = b.querySelector(".n");
    b.setAttribute("aria-pressed", String(st === ui.stage));
    if (n && st !== "all") n.textContent = ` ${gearIds.filter(STAGE[st]).length}`;   // 「全部」沒有數字
  }
  for (const b of $("prime-wrap").querySelectorAll<HTMLElement>("[data-prime]")) b.setAttribute("aria-pressed", String(b.dataset.prime === ui.prime));
  $("note").textContent = NOTES[ui.tab];
  $("mr").replaceChildren(...mrSummary());
  $("undo").hidden = !undo;

  const list: HTMLElement[] = [], gs = groups();
  const empty = q ? "沒有符合的項目。" : ui.tab === "gear" && ui.stage === "new" ? "沒有未取得的裝備。" : ui.tab === "gear" && ui.stage === "forge" ? "沒有勾鑄造中的裝備。" : ui.tab === "gear" && ui.stage === "grind" ? "沒有練到一半的裝備。" : "這裡都刷完了。";
  if (!gs.some(g => g.rows.length)) list.push(h("p", { class: "empty" }, empty));
  for (const g of gs) list.push(h("section", {},
    h("div", { class: "g-head" }, h("h2", {}, g.title), h("span", { class: "bulk" }, ...g.bulk), h("span", { class: "num muted small" }, `剩 ${g.left} / ${g.total}`)),
    h("ul", { class: "rows" }, ...g.rows.map(rowEl))));
  const sk = marks.skip.filter(k => k.startsWith(`${ui.tab}:`));
  if (sk.length) list.push(h("details", { class: "skipped" }, h("summary", {}, `已略過 ${sk.length} 項`),
    h("ul", { class: "rows" }, ...sk.map(k => {
      const id = k.slice(ui.tab.length + 1), x = ITEM.get(id) ?? NODE.get(id) ?? RANKED.get(id) ?? FRAME.get(id)!;
      return h("li", { class: "row done" }, h("div", { class: "name" }, h("b", {}, x.zh), x.en !== x.zh && h("span", { class: "en" }, x.en)), h("button", { type: "button", class: "link", "data-unskip": k, "aria-label": `還原 ${x.zh}` }, "還原"));
    }))));
  $("list").replaceChildren(...list);
  const host = openRel ? $("list").querySelector<HTMLElement>(`[data-rel="${CSS.escape(openRel)}"]`) : null;
  if (host) showPop(host, wasPinned);
  if (sel) $("list").querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  $("foot").textContent = `資料 ${DATA.date}：DE Public Export、Warframe wiki 與 warframe.market 商品清單。價格 ${PRICES.date}：warframe.market 近 ${PRICES.days} 天成交中位數，每週更新。非官方工具，與 Digital Extremes 無關。`;
}

// ---------- 事件 ----------
function runBulk(kind: string, group: string): void {
  const tab = ui.tab, ids = members(tab, group), title = groupIds(tab).find(([g]) => g === group)?.[1] ?? "";
  if (kind === "gear") {
    const all = ids.every(id => marks.done.includes(id));
    bulk(`${title}：${all ? "已全部取消" : "已全部標為練滿"}。`, () => {
      marks.done = all ? marks.done.filter(x => !ids.includes(x)) : [...new Set([...marks.done, ...ids])];
      for (const id of ids) delete marks.levels[id];
      if (!all) marks.forge = marks.forge.filter(x => !ids.includes(x));
    });
  } else if (kind === "fed") {
    const all = ids.every(id => marks.fed.includes(id));
    bulk(all ? "已全部取消。" : "已全部標為餵完。", () => { marks.fed = all ? marks.fed.filter(x => !ids.includes(x)) : [...new Set([...marks.fed, ...ids])]; });
  } else if (kind === "rank") {
    const all = ids.every(id => isDone(tab, id));
    bulk(`${title}：${all ? "已歸零" : "已全部標為滿級"}。`, () => { for (const id of ids) if (all) delete marks.ranks[id]; else marks.ranks[id] = KNOWN.ranks.get(id)!; });
  } else if (kind === "normal") {
    const all = ids.every(id => marks.nodes[id]);
    bulk(`${title}：一般${all ? "已全部取消（鋼韌一併取消）" : "已全部標為通過"}。`, () => { for (const id of ids) if (all) delete marks.nodes[id]; else marks.nodes[id] ??= 1; });
  } else if (kind === "sp") {
    const sp = spRequired(ids), all = sp.every(id => marks.nodes[id] === 2);
    bulk(`${title}：鋼韌之道${all ? "已全部取消" : "已全部標為通過（一般一併標記）"}。`, () => { for (const id of sp) marks.nodes[id] = all ? 1 : 2; });
  }
}
const relHost = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>(".has-rel") : null);
$("list").addEventListener("pointerover", e => {
  const host = relHost(e.target);
  if (!host) return;
  if (host === shown) { clearTimeout(hideT); return; }
  if (relHost(e.relatedTarget) === host) return;   // 在同一列裡移動，計時照舊
  clearTimeout(showT); showT = setTimeout(() => showPop(host), 250);
});
$("list").addEventListener("pointerout", e => {
  const host = relHost(e.target);
  if (!host || relHost(e.relatedTarget) === host) return;
  clearTimeout(showT);
  if (host === shown && !pinned) hideT = setTimeout(hidePop, 300);
});
// 鍵盤：Tab 進到某列就開那列
$("list").addEventListener("focusin", e => { const host = relHost(e.target); if (host && host !== shown) showPop(host); });
document.addEventListener("keydown", e => { if (e.key === "Escape") hidePop(); });
document.addEventListener("click", e => {
  const t = e.target as Element;
  if (shown && !shown.contains(t)) hidePop();   // 點外面就收起；觸控沒有 hover，靠按鈕開
  const b = t.closest<HTMLElement>("button");
  if (!b) return;
  const d = b.dataset;
  if (d.relBtn) { const host = b.closest<HTMLElement>(".has-rel")!; if (shown === host && pinned) hidePop(); else showPop(host, true); }
  else if (d.themeSet) setTheme(d.themeSet as Theme);
  else if (d.tab) { ui.tab = d.tab as Tab; chip = ""; persist(); render(); }
  else if (d.chip !== undefined) { chip = d.chip; render(); }
  else if (d.stage) { ui.stage = d.stage as Stage; persist(); render(); }
  else if (d.prime) { ui.prime = d.prime as PrimeView; if (chip && !gearIn(chip).length) chip = ""; persist(); render(); }
  else if (d.bulk) runBulk(d.bulk, d.group!);
  else if (d.node) edit(() => { const m = toggleNode(marks.nodes[d.node!], d.which as "normal" | "sp"); if (m === undefined) delete marks.nodes[d.node!]; else marks.nodes[d.node!] = m; });
  else if (d.step) edit(() => {
    const id = d.id!, v = Math.max(0, Math.min(KNOWN.ranks.get(id)!, rankOf(id) + Number(d.step)));
    if (v) marks.ranks[id] = v; else delete marks.ranks[id];
  });
  else if (d.gap) edit(() => {
    const id = d.id!, v = stepGap(marks.done.includes(id) ? 40 : marks.levels[id] ?? 0, Number(d.gap));
    marks.done = marks.done.filter(x => x !== id); delete marks.levels[id];
    if (v >= 40) marks.done.push(id); else if (v > 0) marks.levels[id] = v;
    if (v > 0) marks.forge = marks.forge.filter(x => x !== id);
  });
  else if (d.skip) edit(() => { marks.skip.push(d.skip!); });
  else if (d.unskip) edit(() => { marks.skip = marks.skip.filter(x => x !== d.unskip); });
});
$("list").addEventListener("change", e => {
  const { act, id } = (e.target as HTMLElement).dataset;
  if (!id) return;
  if (act === "done") edit(() => { marks.done = toggle(marks.done, id); delete marks.levels[id]; marks.forge = marks.forge.filter(x => x !== id); });
  if (act === "forge") edit(() => { marks.forge = toggle(marks.forge, id); });
  if (act === "fed") edit(() => { marks.fed = toggle(marks.fed, id); });
  if (act === "part") { const v = (marks.parts[id] ?? 0) + ((e.target as HTMLInputElement).checked ? 1 : -1);
    edit(() => { if (v > 0) marks.parts[id] = v; else delete marks.parts[id]; }); }
});
$("q").addEventListener("input", e => { q = (e.target as HTMLInputElement).value.trim().toLowerCase(); render(); });
for (const [id, k] of [["only-left", "onlyLeft"], ["steel", "steel"], ["xp-only", "xpOnly"]] as const)
  $(id).addEventListener("change", e => {
    ui[k] = (e.target as HTMLInputElement).checked;
    if (ui.tab === "nodes" && chip && !systems().includes(chip)) chip = "";   // 選中的星球可能整個被篩掉
    persist(); render();
  });
$("undo").addEventListener("click", () => { if (undo) { marks = undo; undo = null; say("已復原。"); persist(); render(); } });
$("export").addEventListener("click", () => {
  const now = new Date(), pad = (n: number) => String(n).padStart(2, "0");
  const url = URL.createObjectURL(new Blob([JSON.stringify(makeExport(marks, now.getTime()))], { type: "application/json" }));
  const a = h("a", { href: url, download: `wf-grind-list-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  say("已匯出。");
});
function importText(text: string): void {
  try {
    const r = readImport(text, KNOWN, DATA.items, copy()), m = r.marks;
    const head = r.kind === "profile" ? "已匯入 DE 的 profile，Helminth、略過與鑄造中不變" : "已匯入";
    const counts = `裝備 ${m.done.length} 件已滿、${Object.keys(m.levels).length} 件練到一半、節點 ${Object.keys(m.nodes).length}、Helminth ${m.fed.length}、略過 ${m.skip.length}`;
    bulk(`${head}：${counts}。${r.hadProgress ? "" : "檔案裡沒有進度，保留目前的。"}${r.dropped ? `另有 ${r.dropped} 筆不認得，已忽略。` : ""}`, () => { marks = m; });
    $<HTMLTextAreaElement>("paste").value = "";
  } catch (err) { say(err instanceof SaveError ? err.message : `匯入失敗：${String(err)}`, true); }
}
$<HTMLInputElement>("file").addEventListener("change", async e => {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  if (f) {
    // 讀取途中檔案被改寫、移走或沒有權限時會失敗
    let text: string | null = null;
    try { text = await f.text(); } catch { say("讀不到這個檔案，可能被移動或改寫了，請再選一次。", true); }
    if (text !== null) importText(text);
  }
  input.value = "";   // 同一個檔案可以再選一次
});
$("do-paste").addEventListener("click", () => importText($<HTMLTextAreaElement>("paste").value));
render();
showTheme();
