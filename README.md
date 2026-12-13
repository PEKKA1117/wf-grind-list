# 還沒刷

https://pekka1117.github.io/wf-grind-list/

Warframe 的進度清單：裝備、星圖（一般與鋼韌之道）、集團、內蘊、Helminth。刷完的自己勾，或匯入自己的 profile JSON，就看得到還剩什麼、還能拿多少段位經驗。

不讀遊戲、不需要登入、不連線抓資料。匯入會自動分辨本頁的匯出檔與 DE 的 profile JSON，不收 inventory；只留 `data.json` 認得的 ID，帳號 ID、名稱與公會不會留下。進度只存在瀏覽器的 localStorage，可以匯出成檔案。單一檔案，CSP `default-src 'none'` 擋掉背景連線。也可以直接用瀏覽器開 `docs/index.html`。

A checklist for Warframe. Tick off what you finished and see what is left. It never reads the game or fetches anything; you may import your own profile JSON.

## 開發

- `scripts/gen-data.mjs` 產生 `src/data.json`；`save.ts` 匯出檔的格式與驗證；`import.ts` 分辨與轉換匯入檔；`calc.ts` 段位經驗與完成判定；`main.ts` 渲染
- `./build.sh`：測試 → 型別檢查 → 打包成單檔。腳本以 CSP 雜湊放行，改完一定要重新 build
- 遊戲改版後：到 Actions 手動跑 "Update game data"（`.github/workflows/update_item.yml`），它會重抓資料與價格、開 PR 並附上變動摘要（被移除的項目會標粗體，使用者存檔裡那些勾選會被丟掉），看過再 merge。資料沒變就直接結束、不開 PR。本機要跑則是 `npm run data && npm run prices && ./build.sh`（需要 `xz`）
- 價格：`scripts/gen-prices.mjs` 抓 warframe.market 近 7 天成交、依成交量加權的中位數，寫進 `src/prices.json`。GitHub Actions（`.github/workflows/prices.yml`）每週一自動更新、commit 並重新部署，所以本機 push 前先 `git pull --rebase`
- 存檔的 key 是遊戲 uniqueName 或 `gen-data.mjs` 裡的 id，不要改；Prime 部件存成「部件 uniqueName → 已有份數」（上限是配方要的份數；舊版陣列每個算 1 份）
- 「鑄造中」存成裝備 id 陣列 `marks.forge`（舊匯出檔沒有這欄）；裝備勾滿或有等級時，`cleanMarks` 與各操作都會把它移出
- Prime 裝備的遺物來源由 Public Export 的遺物與配方推得，入庫的遺物也列；「市場」連結只在 warframe.market 的 `gameRef` 對得到時出現

## 已知限制

- 裝備等級由累積經驗反推，40 級裝備要 800k（機甲 1.6M）才算滿

## 資料來源

見 [THIRD_PARTY.md](THIRD_PARTY.md)。非官方工具，與 Digital Extremes 無關。

## 授權 · License

© 2026 PEKKA，以 [CC BY 4.0](LICENSE)（[摘要](https://creativecommons.org/licenses/by/4.0/deed.zh-hant)）授權。可以自由轉載、修改、商用，但散佈原版或改作時**必須**：

1. 標示作者 **PEKKA**，並附上原作連結（下方 repo 或網頁擇一，放在使用者看得到的地方，例如頁尾）；
2. 註明以 CC BY 4.0 授權並附授權連結；
3. 若有修改，註明已修改。

建議寫法：`基於 PEKKA 的 <a href="https://pekka1117.github.io/wf-grind-list/">wf-grind-list</a>（CC BY 4.0），已修改`

© 2026 PEKKA, licensed under [CC BY 4.0](LICENSE). You may share, adapt and use this commercially, but any redistribution or adaptation **must** credit **PEKKA** with a visible link to the original (the repo or the page below, e.g. in your footer), link the license, and say whether you changed it.

- https://github.com/PEKKA1117/wf-grind-list
- https://pekka1117.github.io/wf-grind-list/

上述授權只涵蓋本專案自己的程式與文字，遊戲名稱與資料依 [THIRD_PARTY.md](THIRD_PARTY.md)。
The license above covers this project's own code and text only; game names and data follow [THIRD_PARTY.md](THIRD_PARTY.md).
