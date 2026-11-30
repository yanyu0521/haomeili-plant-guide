# 《植鬥》聲音素材

| 素材 | 來源與使用 |
| --- | --- |
| 《暮潮》（Tide at Dusk） | 為本擂台原創的 16 小節合成器配樂。旋律、和弦、低音和打擊音都由本專案程式合成，隨本專案使用，無第三方取樣或外部音訊服務。 |
| 揮拳、打擊、格擋、發招、開戰、必殺就緒、KO | 專案自製的 Web Audio 合成音效。 |
| 選角預覽 | 從本專案既有角色圖集的兩格待機動作裁切縮放，沿用原角色圖集的素材來源紀錄。 |

執行 `node scripts/build-fight-release-assets.mjs` 可重建 `public/fight-audio/tide-at-dusk.wav` 與 `public/fight-art/previews/`。WAV 使用 22.05 kHz 單聲道 PCM，循環長度約 31 秒，合成器將尾音跨接至下一次循環。
