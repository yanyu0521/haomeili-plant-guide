# 好美里防風林植物導覽

Astro 靜態網站，以手機為主的海岸植物導覽。植物資料由 `src/data/plants.json` 管理，頁面包含植物名錄、互動分布地圖、個別植物介紹，以及《植鬥・好美里海岸擂台》。GitHub Pages 專案 base：`/haomeili-plant-guide/`。

目前收錄參考地圖上的 15 個植物點位。首頁精選、植物名錄與植物詳情可切換植物墨線插圖和 CC0 實拍照片，選擇會保存在瀏覽器。照片附拍攝地、攝影者及來源紀錄；木麻黃（長枝）照片作同屬物種參考，白千層照片說明其為栽培個體。植物介紹依林業、農業、水利與國家公園等公開資料整理；圖上位置沿用參考地圖的相對位置，不是 GPS 測量座標。

地圖底圖與植物圖示取自 [1920 保安林・植物紀錄地圖](https://ieason0911.github.io/haomei-1920-forest-map/)（Ieason0911）；網站內頁提供來源連結與來源標示。

## 操作

Node.js 22.16+（建議 24），在專案根目錄執行：

```bash
npm install
npm run dev
npm run validate:data
npm run check
npm run build
npm run test:site
```

啟動後網址：`http://localhost:4321/haomeili-plant-guide/`。

## 路由與功能

- `/haomeili-plant-guide/`：導覽首頁、地圖預覽與植物名錄。
- `/haomeili-plant-guide/plants/`：依地圖點位順序排列的植物名錄。
- `/haomeili-plant-guide/map/`：互動植物地圖，點選圖上編號或右側植物名稱前往個別介紹。
- `/haomeili-plant-guide/game/duel/`：保安林閃身戰，提供 AI 練習與本機雙人同屏對決。
- `/haomeili-plant-guide/fight/`：本機雙人像素格鬥遊戲，選用數位導覽的 15 位植物角色，支援選角、暫停、換角、重賽與觸控操作。
- `/haomeili-plant-guide/plants/[slug]/`：植物基本資料、外觀特徵、生長環境、生態功能、防風林角色、地圖位置與資料來源。
- 所有植物頁透過 `getStaticPaths()` 產生；不存在的 slug 沿用 GitHub Pages 預設 404。
- 使用 Astro、TypeScript、Zod 與原生 CSS；不使用資料庫、後端或前端 UI 框架。

## 植鬥・好美里海岸擂台

從首頁底部《植鬥・好美里海岸擂台》的「進入擂台」進入。擂台提供本機雙人對戰與單人假人練習，選角與暫停畫面的「技能總表」說明真實植物特性如何改編成招式。

角色動畫與海岸舞台以 WebP 發布；要從封存原圖重新產生最佳化素材，執行 `npm run media:optimize-fight`。原 PNG 和生成 prompt 保存在 `artifacts/plant-fight/originals/fight-art/`。格鬥頁設計規範見 `DESIGN.md`，只套用於 `/fight/`。

| 動作 | P1 鍵盤 | P2 鍵盤 | 標準手把（Xbox／PlayStation） |
|---|---|---|---|
| 左右移動 | A／D | ←／→ | 左搖桿或十字鍵左右 |
| 跳躍 | W | ↑ | 上或 A／× |
| 防守 | S | ↓ | 下或 LB／L1 |
| 三段普攻 | F | 1 | X／□ |
| 植物副攻 | G | 2 | Y／△ |
| 蓄氣（按住） | R | 3 | RB／R1 |
| 植物必殺 | H | 4 | B／○ |
| 快速衝刺 | A 或 D 連按兩次 | ← 或 → 連按兩次 | 同方向連推兩次 |
| 暫停或繼續 | Esc | Esc | Start／Options |

接好手把後，在選角頁按一下手把上的按鍵。第一支控制 P1，第二支控制 P2。只有一支時，可按畫面上的「手把改控 P2」和鍵盤 P1 對戰。用左搖桿或十字鍵選角，A／× 確認，Start／Options 開打，Y／△ 可進入單人練習。

跳躍時搭配方向鍵可越過對手。P2 的 1–4 支援上排數字和小鍵盤。每場最多三回合、每回合 60 秒；兩位玩家可同選一種植物，觸控裝置可用擂台下方的 P1／P2 操作區。

`npm run verify` 會建置網站並跑格鬥資料、判定與 Chrome 回歸測試。Chrome 如安裝於自訂位置，請設定 `CHROME_PATH` 指向執行檔。

## 專案組織

- `src/data/plants.json`：植物資料與參考地圖座標。
- `src/data/plant-media.json`：15 個植物插圖／照片、照片圖說、CC0 授權和來源紀錄。
- `src/lib/plantSchema.ts`：植物資料驗證；`src/lib/plants.ts`：發布篩選與排序。
- `src/lib/plantMedia.ts`：導覽媒體驗證、查詢與站內圖片路徑。
- `src/components/GuideMediaToggle.astro`、`src/components/GuideMediaImage.astro`：跨頁切換控制和圖片。
- `src/lib/paths.ts`：GitHub Pages base 路徑。
- `src/components/ForestMap.astro`：可重用的互動地圖與植物位置標記。
- `public/game/duel/index.html`：獨立全螢幕植物對決遊戲，從首頁的「AI／雙人對決」進入。
- `src/lib/plantFightData.ts`、`src/lib/plantFightMath.ts`、`src/lib/plantFightPage.ts`：15 位植物鬥士資料、格鬥判定與頁面操作。
- `src/pages/fight/`、`src/styles/plant-fight.css`：海岸擂台頁面與像素格鬥介面。
- `public/fight-art/`：發布用 WebP 角色動畫圖集、海岸舞台與素材來源清單；原始 PNG 封存於 `artifacts/plant-fight/originals/fight-art/`。
- `public/fight-audio/`：原創配樂。《暮潮》及角色預覽圖的重建方式見 [聲音素材說明](docs/FIGHT_AUDIO_SOURCES.md)。
- `public/images/forest-map.svg`：參考網站地圖底圖。
- `public/plants/`：取自參考網站的植物 SVG 圖示；不是實拍照片。
- `src/assets/guide-illustrations-source/`：原始高解析植物辨識圖版。
- `public/guide-media/`：供頁面載入的響應式圖版與實拍 WebP。
- `src/assets/fonts/`：自託管 Noto Serif TC 頁面字體與 SIL Open Font License。
- `scripts/validate-data.ts`：植物資料、植物圖示與地圖資產檢查。
- `scripts/import-guide-media.mjs`：重新核對 iNaturalist 單張授權，並更新照片與插圖尺寸。
- `scripts/test-site.mjs`：靜態頁面與資產驗收。
- `scripts/optimize-fight-art.ts`：從封存 PNG 產生 WebP 發布素材與轉檔來源紀錄。
- `docs/maintenance.md`：維護說明；`docs/DATA_CONTRACT.md`：資料欄位規格。

## 部署

在 GitHub 專案設定中選擇 Pages → GitHub Actions，並手動執行 `.github/workflows/deploy.yml`。發布前需取得專案負責人明確批准。建置時自動設定 `GITHUB_PAGES_SITE=https://<owner>.github.io`，`base` 固定為 `/haomeili-plant-guide`。如使用組織自訂網域，需另檢查設定。
