// 公開資料的型別；內容由 scripts/gen-data.mjs 產生
import raw from "./data.json" with { type: "json" };
import prices from "./prices.json" with { type: "json" };

export interface Named { id: string; en: string; zh: string }
export type Cat = "frame" | "primary" | "secondary" | "melee" | "companion" | "robotic" | "archwing" | "archgun" | "archmelee"
  | "mech" | "zaw" | "kitgun" | "amp" | "kdrive" | "plexus";
// 部件：id 是遊戲內部件或藍圖的 uniqueName（存檔 key）；drops 是 [relics 的索引, 稀有度 0 普通／1 罕見／2 稀有]，不經遺物的（照配方列的部件）是空陣列；need 是製作要幾份（省略 = 1）；wfm 是 warframe.market 的 slug
export interface Part { id: string; en: string; zh: string; need?: number; wfm?: string; drops: [number, number][] }
export interface Item extends Named { cat: Cat; max: number; mr: number; pts: number; founder?: boolean; wfm?: string; parts?: Part[] }
export interface Relic { en: string; zh: string }
export interface Node extends Named { sys: string; sysEn: string; mission: string; junction: boolean; xp: number; spOpt?: boolean }
export interface Synd extends Named { max: number }
export interface Skill extends Named { group: string; max: number }
interface Data { date: string; items: Item[]; relics: Relic[]; nodes: Node[]; synd: Synd[]; skills: Skill[]; helminth: Named[] }

export const DATA = raw as unknown as Data;

// warframe.market 近 days 天成交量加權中位數（白金），key 是 slug；由 scripts/gen-prices.mjs 每週更新
export const PRICES = prices as unknown as { date: string; days: number; p: Record<string, number> };
