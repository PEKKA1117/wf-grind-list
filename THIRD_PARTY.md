# Data sources

`src/data.json` (also embedded in `docs/index.html`) is built by `scripts/gen-data.mjs` from:

- **Digital Extremes' Public Export** (`origin.warframe.com/PublicExport`): gear, Warframes, star chart regions and their localized names.
- **Digital Extremes' Public Export**, relics and recipes: which relics drop each Prime part (vaulted relics included).
- **[warframe.market](https://warframe.market) item list** (`api.warframe.market/v2/items`, fetched only when the data is rebuilt): which items and parts have a market page, used for links. The page never contacts the site.
- **[warframe.market](https://warframe.market) trade statistics** (`api.warframe.market/v1/items/{slug}/statistics`, refreshed weekly by a GitHub Action): the volume-weighted median of the last 7 days of closed trades, stored in `src/prices.json`.
- **[Warframe wiki](https://wiki.warframe.com/w/Module:Missions/data)**: Junction and Proxima nodes, mission types and mastery points per node; [The Steel Path](https://wiki.warframe.com/w/The_Steel_Path) for which nodes it does not require. Wiki text is under the wiki's own license.
- **Names and rank caps seen in the game**: Syndicates and Intrinsics, written by hand in the script.

Warframe names and data belong to Digital Extremes Ltd. This project is unofficial and not affiliated with or endorsed by Digital Extremes.
