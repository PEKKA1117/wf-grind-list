#!/usr/bin/env node
// 產生 src/data.json（只在遊戲改版時手動跑；頁面執行時不連網）
// 裝備、戰甲與節點譯名：DE Public Export。節點清單與段位經驗：官方 wiki 的 Module:Missions/data。
// 兩邊都沒有的少數名稱寫在下面，取自遊戲內。
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

// 一律帶 User-Agent：Node 預設的會被部分網站的 Cloudflare 擋（GitHub Actions 上也要能跑）
const fetchText = async (url, headers = {}) => {
  const r = await fetch(url, { headers: { "User-Agent": "wf-grind-list-data/1", ...headers } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
};
const clean = s => s.replace(/<[^>]+>\s*/g, "").replace(/\s+/g, " ").trim();

// ---------- DE Public Export ----------
const index = async lang => {
  // origin.warframe.com 擋 GitHub Actions 的機房 IP（403）；content 是 Akamai 鏡像。
  // 鏡像雖回 no-cache，裸網址實際會給好幾週前的舊索引；加 query string 才會回源拿最新版
  const r = await fetch(`https://content.warframe.com/PublicExport/index_${lang}.txt.lzma?t=${Date.now()}`, { headers: { "User-Agent": "wf-grind-list-data/1" } });
  if (!r.ok) throw new Error(`index ${r.status}`);
  let out;
  // 檔尾不標準，xz 解完會回非零；內容完整，取 stdout 即可
  try { out = execFileSync("xz", ["--format=lzma", "-dc"], { input: Buffer.from(await r.arrayBuffer()), stdio: ["pipe", "pipe", "ignore"] }); }
  catch (e) { out = e.stdout; }
  const files = out.toString("utf8").split(/\r?\n/);
  return async kind => {
    const f = files.find(x => x.startsWith(`Export${kind}_`));
    if (!f) throw new Error(`官方索引缺 Export${kind}`);
    // 官方 JSON 字串內含未跳脫的控制字元
    return JSON.parse((await fetchText(`https://content.warframe.com/PublicExport/Manifest/${f}`)).replace(/[\u0000-\u001f]+/g, " "))[`Export${kind}`];
  };
};
const [enIdx, tcIdx] = await Promise.all([index("en"), index("tc")]);
const load = async kind => {
  const [e, t] = await Promise.all([enIdx(kind), tcIdx(kind)]);
  return { e, zh: new Map(t.map(x => [x.uniqueName, x])) };
};

// ---------- 裝備 ----------
const FOUNDERS = new Set(["Excalibur Prime", "Skana Prime", "Lato Prime"]);
// 組合武器與組合寵物只有「主件」給段位經驗；PvP 變體不算
const modular = id => {
  if (id.includes("PvPVariant")) return null;
  if (id.includes("ModularMelee")) return id.includes("/Tip") ? ["zaw", 100] : null;
  if (/ModularPrimary|ModularSecondary|InfKitGun/.test(id)) return id.includes("Barrel") ? ["kitgun", 100] : null;
  if (id.includes("OperatorAmplifiers") || id.includes("SentTrainingAmplifier")) return id.includes("Barrel") ? ["amp", 100] : null;
  if (id.includes("Hoverboard")) return id.endsWith("Deck") ? ["kdrive", 200] : null;
  if (id.includes("MoaPetParts")) return id.includes("MoaPetHead") ? ["companion", 200] : null;
  if (id.includes("ZanukaPetParts")) return id.includes("ZanukaPetPartHead") ? ["companion", 200] : null;
  return undefined;
};
const CAT = { Suits: ["frame", 200], SpaceSuits: ["archwing", 200], MechSuits: ["mech", 200], Sentinels: ["companion", 200], KubrowPets: ["companion", 200],
  LongGuns: ["primary", 100], Pistols: ["secondary", 100], Melee: ["melee", 100], SpaceGuns: ["archgun", 100], SpaceMelee: ["archmelee", 100],
  SentinelWeapons: ["robotic", 100], OperatorAmps: ["amp", 100] };
const items = [], helminth = [], have = new Set();   // 官方清單偶有重複的 uniqueName
for (const kind of ["Warframes", "Weapons", "Sentinels"]) {
  const { e, zh } = await load(kind);
  for (const x of e) {
    const id = x.uniqueName, m = kind === "Weapons" ? modular(id) : undefined;
    if (m === null || have.has(id)) continue;
    // Venari 跟著 Khora，但獨立給段位經驗
    const c = m ?? (id.includes("/Khora/Kavat/") ? ["companion", 200] : CAT[x.productCategory]);
    if (!c || (!m && x.productCategory === "Pistols" && x.slot !== 0)) continue;
    const n = { en: clean(x.name), zh: clean(zh.get(id)?.name ?? x.name) };
    have.add(id);
    items.push({ id, cat: c[0], ...n, max: x.maxLevelCap ?? (c[0] === "mech" ? 40 : 30), mr: x.masteryReq ?? 0, pts: c[1], ...(FOUNDERS.has(n.en) ? { founder: true } : {}) });
    if (c[0] === "frame" && !/ (Prime|Umbra)$/.test(n.en)) helminth.push({ id, ...n });
  }
}
items.push({ id: "plexus", cat: "plexus", en: "Plexus", zh: "銳捷號配設", max: 30, mr: 0, pts: 200 });

// ---------- 遺物與 warframe.market ----------
// 遺物獎勵是藍圖或部件；沿配方往上找到清單裡的裝備。入庫的遺物也列，不判斷能不能刷
const ITEM = new Map(items.map(i => [i.id, i]));
const [relicsEx, resources, recipes] = await Promise.all([load("RelicArcane"), load("Resources"), enIdx("Recipes")]);
const recipe = new Map(recipes.map(r => [r.uniqueName, r]));
const usedIn = new Map(), needOf = new Map();   // 雙持武器等的部件要兩份
for (const r of recipes) if (ITEM.has(r.resultType)) for (const g of r.ingredients ?? []) {
  usedIn.set(g.ItemType, [...(usedIn.get(g.ItemType) ?? []), r.resultType]);
  needOf.set(`${r.resultType}|${g.ItemType}`, g.ItemCount ?? 1);
}
const resEn = new Map(resources.e.map(x => [x.uniqueName, x.name]));
// warframe.market 的 gameRef 就是 uniqueName，有對應才算可交易
const wfm = new Map((JSON.parse(await fetchText("https://api.warframe.market/v2/items")).data ?? []).map(x => [x.gameRef, x.slug]));
const RARITY = { COMMON: 0, UNCOMMON: 1, RARE: 2 };
const relics = [], relicIdx = new Map(), parts = new Map();   // item id → Map(part path → part)
const shortName = (full, item) => full.startsWith(`${item} `) ? full.slice(item.length + 1) : full;
for (const r of relicsEx.e) {
  if (!r.relicRewards || r.uniqueName.includes("Immortal")) continue;   // 鎮魂遺物只出模組
  const en = r.name.replace(/ Relic$/, ""), zh = (relicsEx.zh.get(r.uniqueName)?.name ?? r.name).replace(/ ?遺物$/, "");
  // 同一個遺物有四種精煉，名稱相同
  if (!relicIdx.has(en)) { relicIdx.set(en, relics.length); relics.push({ en, zh }); }
  for (const w of r.relicRewards) {
    const path = w.rewardName.replace("/StoreItems", ""), bp = recipe.get(path);
    let owners, comp = path;
    if (bp && ITEM.has(bp.resultType)) owners = [bp.resultType];   // 主藍圖
    else { if (bp) comp = bp.resultType; owners = usedIn.get(comp) ?? []; }
    if (comp.includes("/MiscItems/")) continue;   // Forma 等通用材料
    for (const id of new Set(owners)) {
      const it = ITEM.get(id), m = parts.get(id) ?? parts.set(id, new Map()).get(id);
      const isBp = comp === path && bp && ITEM.has(bp.resultType);
      const p = m.get(path) ?? m.set(path, { id: path,
        en: isBp ? "Blueprint" : shortName(clean(resEn.get(comp) ?? comp.split("/").pop()), it.en),
        zh: isBp ? "藍圖" : shortName(clean(resources.zh.get(comp)?.name ?? resEn.get(comp) ?? comp.split("/").pop()), it.zh),
        ...(!isBp && (needOf.get(`${id}|${comp}`) ?? 1) > 1 ? { need: needOf.get(`${id}|${comp}`) } : {}),
        ...(wfm.has(path) ? { wfm: wfm.get(path) } : {}), drops: [] }).get(path);
      const ix = relicIdx.get(en);
      if (!p.drops.some(d => d[0] === ix)) p.drops.push([ix, RARITY[w.rarity] ?? 0]);
    }
  }
}
// 不經遺物的裝備（多為非 Prime：戰甲、Vandal／Wraith、Archwing 等）：照製作配方列出部件，沒有遺物來源。
// 配方材料路徑在 /Lotus/Types/Recipes/ 下的才是部件；資源、Forma、整把武器（Akbolto 要兩把 Bolto）不算。
// 同一裝備有兩份配方時取有部件的那份（Brakk、Detron、Sheev 另有一份活動遺留、實際拿不到的純資源配方）。
// 少數部件兩件裝備共用（Volt 頭也是 Chroma 的材料），存檔 key 相同，勾一邊兩邊都算有
const isPart = p => p.startsWith("/Lotus/Types/Recipes/");
const recipesOf = new Map();
for (const r of recipes) if (ITEM.has(r.resultType)) recipesOf.set(r.resultType, [...(recipesOf.get(r.resultType) ?? []), r]);
for (const it of items) {
  const r = parts.has(it.id) ? undefined : recipesOf.get(it.id)?.find(r => r.ingredients?.some(g => isPart(g.ItemType)));
  if (!r) continue;
  const m = new Map([[r.uniqueName, { id: r.uniqueName, en: "Blueprint", zh: "藍圖", ...(wfm.has(r.uniqueName) ? { wfm: wfm.get(r.uniqueName) } : {}), drops: [] }]]);
  for (const g of r.ingredients) {
    if (!isPart(g.ItemType)) continue;
    const prev = m.get(g.ItemType), need = (prev?.need ?? (prev ? 1 : 0)) + (g.ItemCount ?? 1);
    m.set(g.ItemType, { id: g.ItemType, en: shortName(clean(resEn.get(g.ItemType) ?? g.ItemType.split("/").pop()), it.en),
      zh: shortName(clean(resources.zh.get(g.ItemType)?.name ?? resEn.get(g.ItemType) ?? g.ItemType.split("/").pop()), it.zh),
      ...(need > 1 ? { need } : {}), ...(wfm.has(g.ItemType) ? { wfm: wfm.get(g.ItemType) } : {}), drops: [] });
  }
  parts.set(it.id, m);
}
// 藍圖排最前，其餘依英文名；同一部件的遺物依稀有度高到低、再依名稱
const TIER = ["Lith", "Meso", "Neo", "Axi"];
const relicOrder = ix => { const [t, c] = relics[ix].en.split(" "); return [TIER.indexOf(t) < 0 ? 9 : TIER.indexOf(t), c]; };
for (const it of items) {
  if (wfm.has(it.id)) it.wfm = wfm.get(it.id);
  const m = parts.get(it.id);
  if (!m) continue;
  it.parts = [...m.values()].sort((a, b) => Number(b.en === "Blueprint") - Number(a.en === "Blueprint") || a.en.localeCompare(b.en, "en"));
  for (const p of it.parts) p.drops.sort((a, b) => b[1] - a[1] || relicOrder(a[0])[0] - relicOrder(b[0])[0] || relicOrder(a[0])[1].localeCompare(relicOrder(b[0])[1], "en", { numeric: true }));
}

// ---------- 星圖 ----------
const regions = await load("Regions");
const regEn = new Map(regions.e.map(x => [x.uniqueName, x]));
const sysZh = new Map(regions.e.map(x => [x.systemName, regions.zh.get(x.uniqueName)?.systemName ?? x.systemName]));
const sysOrder = new Map(regions.e.map(x => [x.systemName, x.systemIndex]));
const TYPES = { Survival: "生存", Defense: "防禦", "Mobile Defense": "移動防禦", Capture: "捕獲", Exterminate: "殲滅", Rescue: "救援", Sabotage: "破壞", Spy: "間諜",
  Interception: "攔截", Assassination: "刺殺", Excavation: "挖掘", Disruption: "中斷", "Free Roam": "自由探索", Skirmish: "前哨戰", "Skirmish + Assassinate": "前哨戰 + 刺殺",
  "Mirror Defense": "鏡像防禦", "Solar Rail Junction": "接合點" };
// 不列入鋼韌之道完成條件（wiki The Steel Path）
const SP_OPTIONAL = new Set(["CrewBattleNode556", "CrewBattleNode560", "CrewBattleNode561", "SolNode701", "SolNode705"]);
// 沉降之地的檢查點不是獨立節點
const NOT_NODES = new Set(["SolNode253", "SolNode254", "SolNode255"]);
const lua = await fetchText("https://wiki.warframe.com/w/Module:Missions/data?action=raw");
const rows = lua.slice(lua.indexOf('["MissionDetails"]')).split("\n").filter(l => /InternalName = "/.test(l));
const field = (l, k) => new RegExp(`\\b${k} = "([^"]*)"`).exec(l)?.[1];
const numf = (l, k) => Number(new RegExp(`\\b${k} = (\\d+)`).exec(l)?.[1] ?? 0);
const nodes = [], seen = new Set();
for (const l of rows) {
  const id = field(l, "InternalName"), type = field(l, "Type") ?? "", planet = field(l, "Planet") ?? "", name = field(l, "Name");
  // wiki 的 IsHidden 含需任務解鎖的正式節點（Tyana Pass、渡域），官方清單有列的就收
  if (!id || !name || id.startsWith("/") || seen.has(id) || NOT_NODES.has(id) || (/IsHidden = true/.test(l) && !regEn.has(id))) continue;
  if (/^(Relay|Hub|Town|Conclave|PvP)/i.test(type) || /HUB|Hub|^Pvp|^EventNode/.test(id)) continue;
  const off = regEn.get(id), junction = type === "Solar Rail Junction";
  if (!off && !junction && !/IsRailjack = true/.test(l) && !numf(l, "MinLevel")) continue;
  seen.add(id);
  const sysEn = off?.systemName ?? planet, base = sysEn.replace(/ Proxima$/, "");
  const sys = sysEn.endsWith(" Proxima") ? `${base === "Veil" ? "面紗" : sysZh.get(base) ?? base}毗鄰星` : sysZh.get(sysEn) ?? sysEn;
  const target = junction ? name.replace(/ Junction$/, "") : "";
  nodes.push({ id, en: off ? clean(off.name) : name, zh: junction ? `${sysZh.get(target) ?? target}接合點` : clean(regions.zh.get(id)?.name ?? name),
    sys, sysEn, order: sysEn.endsWith(" Proxima") ? 100 : sysOrder.get(sysEn) ?? 99, mission: TYPES[type] ?? type, junction, xp: numf(l, "MasteryExp"),
    ...(SP_OPTIONAL.has(id) ? { spOpt: true } : {}) });
}

// wiki 沒有對應內部 ID 的官方節點（沉降之地）
for (const x of regions.e) if (!seen.has(x.uniqueName) && !NOT_NODES.has(x.uniqueName))
  nodes.push({ id: x.uniqueName, en: clean(x.name), zh: clean(regions.zh.get(x.uniqueName)?.name ?? x.name), sys: sysZh.get(x.systemName) ?? x.systemName, sysEn: x.systemName,
    order: x.systemIndex, mission: "The Descendia", junction: false, xp: 0 });

// ---------- 集團與內蘊（遊戲內名稱與最高等級） ----------
const synd = [["SteelMeridian", "Steel Meridian", "鋼鐵防線", 5], ["Arbiters", "Arbiters of Hexis", "均衡仲裁者", 5], ["Suda", "Cephalon Suda", "中樞蘇達", 5],
  ["Perrin", "The Perrin Sequence", "佩蘭數列", 5], ["RedVeil", "Red Veil", "血色面紗", 5], ["NewLoka", "New Loka", "新世間", 5], ["Conclave", "Conclave", "武形秘儀", 5],
  ["Ostron", "Ostron", "Ostron", 5], ["Quills", "The Quills", "夜羽", 5], ["Solaris", "Solaris United", "索拉里斯聯盟", 5], ["Vox", "Vox Solaris", "索拉里斯之聲", 5],
  ["Ventkids", "Ventkids", "通風小子", 5], ["Entrati", "Entrati", "源拓氏", 5], ["Necraloid", "Necraloid", "亡骸精靈", 3], ["Holdfasts", "The Holdfasts", "堅守者", 5],
  ["Kahl", "Kahl's Garrison", "駐屯地", 5], ["Cavia", "Cavia", "參研者", 5], ["Hex", "The Hex", "六煞幫", 5], ["Nightcap", "Nightcap", "睡帽", 5]]
  .map(([id, en, zh, max]) => ({ id, en, zh, max }));
const skills = [["railjack", "Tactical", "戰術"], ["railjack", "Piloting", "操縱"], ["railjack", "Gunnery", "重砲"], ["railjack", "Engineering", "工程"], ["railjack", "Command", "指揮"],
  ["drifter", "Combat", "戰鬥"], ["drifter", "Riding", "騎術"], ["drifter", "Opportunity", "機運"], ["drifter", "Endurance", "毅力"]]
  .map(([group, en, zh]) => ({ id: `${group}-${en}`, group, en, zh, max: 10 }));

const byEn = (a, b) => a.en.localeCompare(b.en, "en");
items.sort(byEn); helminth.sort(byEn);
nodes.sort((a, b) => a.order - b.order || a.sysEn.localeCompare(b.sysEn) || Number(a.junction) - Number(b.junction) || byEn(a, b));
const date = new Date().toISOString().slice(0, 10);
await writeFile(new URL("../src/data.json", import.meta.url), JSON.stringify({ date, items, relics, nodes, synd, skills, helminth }));
console.log({ date, items: items.length, nodes: nodes.length, xp: nodes.reduce((a, n) => a + n.xp, 0), synd: synd.length, skills: skills.length, helminth: helminth.length, relics: relics.length, withRelics: items.filter(i => i.parts?.some(p => p.drops.length)).length, withParts: items.filter(i => i.parts).length, tradable: items.filter(i => i.wfm).length });
console.log("未翻譯的任務類型:", [...new Set(nodes.map(n => n.mission))].filter(x => /^[A-Za-z]/.test(x)).join(", "));
