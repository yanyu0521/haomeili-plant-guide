---
name: "植鬥・好美里海岸擂台"
description: "僅供 /fight/ 使用的海岸像素街機格鬥視覺系統。"
colors:
  arcade-gold: "#ffd35f"
  player-two-cyan: "#59cbed"
  ocean-night: "#111a30"
  panel-blue: "#1a2745"
  arena-ink: "#0c1221"
  hud-line: "#8692a7"
  warm-paper: "#f5f0df"
  focus-light: "#fff0a8"
typography:
  display:
    fontFamily: '"Haomeili Display", "Haomeili Sans", sans-serif'
    fontSize: "clamp(2.5rem, 6vw, 4.9rem)"
    fontWeight: 900
    lineHeight: 1.03
    letterSpacing: "-0.025em"
  body:
    fontFamily: '"Haomeili Sans", "Microsoft JhengHei", sans-serif'
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.65
  arcade-label:
    fontFamily: '"Haomeili Display", "Haomeili Sans", sans-serif'
    fontSize: "10px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.12em"
rounded:
  pixel: "1px"
components:
  button-primary:
    backgroundColor: "{colors.arcade-gold}"
    textColor: "{colors.arena-ink}"
    rounded: "{rounded.pixel}"
    padding: "0 19px"
    height: "47px"
    typography: "{typography.arcade-label}"
  button-secondary:
    backgroundColor: "{colors.panel-blue}"
    textColor: "{colors.warm-paper}"
    rounded: "{rounded.pixel}"
    padding: "5px 8px"
    height: "34px"
  card-fighter:
    backgroundColor: "linear-gradient(160deg, rgba(33, 48, 78, .98), rgba(17, 26, 48, .98))"
    textColor: "{colors.warm-paper}"
    rounded: "{rounded.pixel}"
    padding: "0"
  card-hud:
    backgroundColor: "linear-gradient(180deg, rgba(26, 39, 69, .98), rgba(16, 25, 47, .98))"
    textColor: "{colors.warm-paper}"
    rounded: "{rounded.pixel}"
    padding: "10px 14px"
---

# Design System: 植鬥・好美里海岸擂台

## Overview

**Creative North Star: "海岸復古街機"**

這套系統只用於 `/fight/` 的本機雙人格鬥頁。植物導覽網站保留原有識別。擂台借鑑經典瀏覽器格鬥遊戲清楚的側視節奏與 VS 資訊層級；植物角色、像素圖集、招式特效與海岸舞台皆為好美里專案原創。

逐格動畫負責呈現攻防。深海藍面板框住暖沙色擂台；俐落邊框、精簡標籤、鏡像血條與置中的大計時器，讓兩位玩家都能快速讀懂戰況。金色代表 P1，青色代表 P2，同角色對戰時也維持一致辨識。

**Key Characteristics:**

- 好美里海岸舞台與植物鬥士皆使用原創像素動畫。
- P1 金色與 P2 青色貫穿選角、HUD、觸控按鍵與角色色調。
- 方正、可讀且帶有按鍵回饋的街機操作元件。
- 中央側視擂台共用腳底線，HUD 左右鏡像排列。

**The Standalone Surface Rule.** 這些設計只套用於 `/fight/`。不要用街機樣式取代植物導覽網站識別或植物事實圖像。

## Colors

上方機器可讀色票是唯一色彩依據。街機金標記 P1 與主要行動；玩家二青色標記 P2，並在標籤、生命、氣勢、選角外框、觸控按鍵與 P2 角色色調中保持一致。深海夜藍與擂台面板藍負責框景；暖沙紙白承載文字，聚焦亮金標出鍵盤焦點。招式特效可使用植物專屬色，但不可混淆玩家身分。

**The Two-Side Rule.** 玩家身分同時以顏色和 P1／P2 標籤表示；不可只靠顏色區分。

## Typography

大型標題、計時數字、玩家標籤與精簡街機資訊使用本機載入的 `Haomeili Display` 字體。植物名、招式說明、操作指引與較長文案使用 `Haomeili Sans`。標籤保持精簡並加強字重；拉丁學名以低調斜體作輔助。不要加入會降低中文字可讀性的裝飾像素字體。

**The Readable Arcade Rule.** 次要資訊可以精簡，但招式名、生命、氣勢與操作標籤必須在實際遊玩尺寸下清楚可讀。

## Layout

遊戲置中於寬幅全高的遊玩區。桌面版在主舞台上方鏡像呈現玩家身分、生命與氣勢，中間放回合計時器；操作說明與植物小知識留在舞台下方。選角頁為兩位玩家提供大型動態預覽、角色定位與代表招式，並將 15 位角色格和開始按鈕放在附近。

窄螢幕收緊容器與舞台，同時維持 HUD 鏡像結構。優先重排選角與角色格，再調整遊戲比例，避免整頁縮成難讀的小卡片。短版橫向畫面顯示 P1／P2 分區觸控面板，並將鍵盤說明移出遊玩區。目前響應式斷點為寬度 820px、560px，以及橫向高度 620px。

## Elevation & Depth

使用深色層次區分頁首、選角面板、HUD 與暫停覆蓋層。1px 邊緣與內嵌描線構成街機機台感；柔和深度只用在舞台和結果覆蓋層下方。主要按鈕以輕微按壓陰影回應操作。避免裝飾性模糊或懸浮玻璃面板。

**The Cabinet Frame Rule.** 舞台外框必須最清楚；次要面板收斂視覺份量，讓注意力回到角色身上。

## Shapes

造型語言以俐落方角為主：1px 圓角、2–3px 外框、分段量表與精簡矩形按鈕。擂台地面維持水平。圓形或有機輪廓只用於實際植物效果或原創角色造型，不作通用介面裝飾。

## Components

- **開始對戰按鈕：** 暖金底色、深色文字、明確外框、可見鍵盤焦點與輕微按壓回饋。
- **鬥士預覽：** 植物逐格動畫、玩家識別色、角色定位、學名、代表招式、副攻與確認狀態。
- **角色格：** 精簡編號植物選項、獨立 P1／P2 游標；窄螢幕仍保留清楚的選取狀態。
- **VS HUD：** 玩家資料鏡像排列，包含生命、氣勢、回合標記與置中計時器。
- **觸控操作區：** 左右分屬兩位玩家，色彩與鍵盤說明一致；蓄氣等動作支援按住操作。
- **暫停與結果面板：** 置中高對比覆蓋層，明確提供繼續、再戰或換角操作。

## Do's and Don'ts

**Do:**

- 讓每位角色的移動與攻擊動畫在舞台上清楚可見。
- 選角與對戰全程維持 P1 金色、P2 青色。
- 特效只佔招式實際範圍；命中效果不可變成橫跨全畫面的長線。
- 保留共用腳底線、碰撞尺寸與好美里原創植物角色。
- 讓鍵盤、觸控、暫停與減少動態狀態共用同一操作邏輯。

**Don't:**

- 使用其他遊戲的角色、精靈圖、標誌、音效或照搬畫面構圖。
- 只靠顏色區分 P1／P2，或讓兩位玩家的色調無法辨認。
- 讓攻擊線橫跨整個擂台，或用過大的特效遮住角色。
- 將街機配色套用到植物知識、植物照片、地圖或其他導覽頁。
- 把生成角色圖當成植物辨識證據。
