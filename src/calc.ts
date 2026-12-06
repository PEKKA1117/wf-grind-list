// 剩餘段位經驗與完成判定
import type { Item, Node } from "./data.ts";

export const itemXp = (i: Pick<Item, "max" | "pts">, level = 0): number => (i.max - level) * i.pts;

export interface NodeState { normal: boolean; sp: boolean; left: number; done: boolean }
// 一般與鋼韌之道首通各給一次同額段位經驗；spOpt 不列入鋼韌之道的完成條件
export function nodeState(n: Pick<Node, "xp" | "spOpt">, mark: 1 | 2 | undefined, steel: boolean): NodeState {
  const normal = mark !== undefined, sp = mark === 2;
  return { normal, sp, left: (normal ? 0 : n.xp) + (!steel || sp ? 0 : n.xp), done: normal && (!steel || sp || n.spOpt === true) };
}
// 點一般或鋼韌的標籤。鋼韌要先通一般，所以勾鋼韌會連帶勾一般，取消一般會連帶取消鋼韌
export function toggleNode(mark: 1 | 2 | undefined, which: "normal" | "sp"): 1 | 2 | undefined {
  if (which === "normal") return mark === undefined ? 1 : undefined;
  return mark === 2 ? 1 : 2;
}
// 40 級裝備：先練到 30，之後每上一次 Forma 上限加 2。+／− 跳到下一階，匯入的奇數等級會對齊
const GAPS = [0, 30, 32, 34, 36, 38, 40];
export const stepGap = (level: number, dir: number): number =>
  dir > 0 ? GAPS.find(g => g > level) ?? 40 : [...GAPS].reverse().find(g => g < level) ?? 0;

// 已拿的段位經驗：照勾選算，不管略過與「計入鋼韌之道」這些顯示用的篩選。節點 1 = 一般、2 = 一般 + 鋼韌，各給一次 xp
export function earnedXp(d: { items: Pick<Item, "id" | "max" | "pts">[]; nodes: Pick<Node, "id" | "xp">[]; skills: { id: string }[] },
  m: { done: readonly string[]; levels: Record<string, number>; nodes: Record<string, 1 | 2>; ranks: Record<string, number> }): number {
  const done = new Set(m.done);
  let xp = 0;
  for (const i of d.items) xp += (done.has(i.id) ? i.max : Math.min(m.levels[i.id] ?? 0, i.max)) * i.pts;
  for (const n of d.nodes) xp += n.xp * (m.nodes[n.id] ?? 0);
  for (const s of d.skills) xp += (m.ranks[s.id] ?? 0) * 1500;
  return xp;
}
// 段位門檻：MR n 要累計 2,500×n²；30 之後是傳奇段位，每級再加 147,500
export const rankXp = (r: number): number => (r <= 30 ? 2500 * r * r : 2_250_000 + 147_500 * (r - 30));
export function masteryRank(xp: number): { rank: number; cur: number; next: number } {
  const x = Math.max(0, xp);
  let r = Math.min(30, Math.floor(Math.sqrt(x / 2500)));
  if (r >= 30) r = 30 + Math.floor((x - 2_250_000) / 147_500);
  return { rank: r, cur: rankXp(r), next: rankXp(r + 1) };
}
export const rankName = (r: number): string => (r > 30 ? `傳奇 ${r - 30}` : `段位 ${r}`);
