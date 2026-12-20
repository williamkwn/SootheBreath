# 舒呼 (SootheBreath) 呼吸復康訓練 — PWA v10.2

**舒呼 (SootheBreath)** 係一套專為慢性阻塞性肺病 (COPD) 及呼吸復康教育而設嘅 100% 本地端 WebAssembly AI 噘唇呼吸（Pursed-Lip Breathing, PLB）視覺生物反饋系統。所有視訊與選配麥克風氣流運算均完全喺本機瀏覽器記憶體內執行，**零錄影、零上傳**。

## v10.2 核心升級重點（對比 v10.1）

1. **P0-1 雙通道語音防搶佔 (`tts.js`, `feedback.js`, `training.js`)**
   - 將階段節奏口令 (`cue`：「吸氣／呼氣」) 同糾錯教學語音 (`feedback`) 拆分為獨立冷卻通道，徹底解決 v10.1 因每 2s/4s 口令重置冷卻導致糾錯語音 `0` 次觸發嘅問題。
   - 糾錯語音播報期間，階段切換自動改播輕柔 Web Audio 電子提示音（不截斷指導語音）。
2. **P0-2 階段對齊底部橫幅與細分錯誤提示 (`feedback.js`, `scoring.js`, `cvEngine.js`)**
   - 吸氣階段只優先糾正吸氣／沉肩，呼氣階段只優先糾正呼氣／沉肩；若另一階段仍在排程，顯示非矛盾溫和預告 (`💡 預備：...`)。
   - 呼氣細分 3 種錯誤提示：`TIGHT_SEAL`（抿得太緊無氣孔）、`WIDE_OPEN`（張大口）、`NOT_NARROWED`（未收窄嘴角）；吸氣細分 2 種錯誤提示：`PREMATURE_PUCKER`（預早噘唇）及 `MOUTH_OPEN`（張口吸氣）。
3. **P0-3 吸氣預早噘唇偵測 (`cvEngine.js`, `training.js`)**
   - `getInhaleScore()` 新增 `mwr < 0.90 && (mouthPucker > 0.35 || olarRatio > 1.15)` 扣分判定，準確攔截吸呼反轉（Phase-Reversed Pursing）動作。
4. **P0-4 熱身期免扣分、尾段殘缺週期過濾與「節奏同步率」統一評分 (`state.js`, `scoring.js`, `training.js`, `summary.js`)**
   - 開局 6 秒熱身緩衝期 (`INITIAL_GRACE_SECONDS = 6.0`) 卡片顯示「統計中」，唔計入全程評分分母。
   - 訓練結束若最後一個週期不足目標週期 50%，自動略過免拉高平均 RR。
   - 總結頁全面統一採用時間加權百分比並以 `--` 作為無數據回退（移除假預設 92%–96%）；第 4 張卡片升級為「節奏同步率 (Pacing Sync %)」，0% 努力得 `0%`，70% 達標柔性過渡獲 `100%`。
5. **P1-5 慢半拍同步延遲追蹤 (`scoring.js`, `training.js`, `feedback.js`)**
   - 追蹤呼氣首次達標延遲 (`onsetLatencySec > 0.80s`)，提供針對性同步提示（「⏱️ 嘴型做得好！試下聽到『呼氣』就早少少噘唇」）。
6. **P1-6 雙軌評分顯示 (`scoring.js`, `training.js`)**
   - 即時卡片採用近 3 週期滾動掌握度 (`pct*Recent`)，病人改正動作後 1–2 次呼吸即可見卡片轉綠；總結報告與 CSV 保留全程時間加權百分比。
7. **P1-7 長者友善溫和噘唇曲線與調試面板幾何滑桿 (`cvEngine.js`, `calibration.js`, `uiControls.js`, `index.html`)**
   - 動態校準 `mwrExhaleTarget` 上限放寬至 `0.93`（Hold `0.95`），並為溫和噘唇加入平滑曲線；第 3 步噘唇校準新增品質提示；調試面板新增 `mwrExhaleTarget`、`noiInhalePassMax`、`olarRatioTarget` 滑桿。
8. **P1-8 3D 互動模式難度切換與防阻提示 (`training.js`, `uiControls.js`, `index.html`)**
   - 預設「🌱 入門：呼氣即吹」模式（呼氣噘唇即可吹動風車／蒲公英），可一鍵切換至「🎯 進階：吸呼連貫」模式並於受阻時顯示即時引導提示。
9. **P2-9 選配本機端 Web Audio 麥克風氣流偵測 (`airflow.js`, `interactive3d.js`, `training.js`)**
   - 預設關閉，開啟後以 `500Hz–2500Hz` 帶通濾波本機偵測吹氣氣流（零錄音上傳），若視覺嘴型合格但持續 ≥1.5s 無氣流則提示「唔好憋氣」，並動態微調 3D 風車／蒲公英風速。
10. **P2-10 總結頁個人化重點練習建議卡 (`summary.js`, `index.html`)**
    - 根據該次訓練首要錯誤類型與同步延遲自動生成一條具體、可執行嘅下次練習重點建議。

## 檔案架構 (15 個 ES6 模組 + 靜態資源)

- `index.html` — 主頁面與四階段視圖 (`STATE_IDLE`, `STATE_CALIBRATING`, `STATE_TRAINING`, `STATE_SUMMARY`)
- `style.css` — 介面樣式與響應式佈局
- `app.js` — 主入口與模組統一匯出
- `state.js` — 系統常數、動態閾值與全域狀態 (`AppState`)
- `dom.js` — DOM 參照快取與 Toast 通知
- `vision.js` — MediaPipe Tasks Vision 0.10.14 模型初始化
- `camera.js` — WebRTC 鏡頭控制與診斷對話框
- `airflow.js` — 選配本機 Web Audio 吹氣氣流偵測模組（v10.2 新增）
- `cvEngine.js` — 16+4 點 2D 幾何運算、三柱過濾、錯誤分類與長者友善評分
- `scoring.js` — 雙軌評分、熱身免扣分、階段對齊警示排程與慢半拍偵測
- `tts.js` — 雙通道廣東話語音導航與輕柔節奏提示音
- `feedback.js` — 階段對齊底部橫幅與細分語音回饋
- `calibration.js` — 五步個人化基準校準與設定持久化
- `interactive3d.js` — Three.js 60 FPS 風車／蒲公英互動場景
- `training.js` — 單一 rAF 訓練主迴圈與雙欄同屏渲染
- `summary.js` — 總結報告、個人化練習重點卡、CSV 匯出與本機歷史紀錄
- `uiControls.js` — 視圖狀態機、調試面板滑桿與事件綁定
- `sw.js` — PWA Service Worker (`soothebreath-v10.2.0`)
- `manifest.json`, `vercel.json`, `1.jpg`–`4.jpg` — PWA 配置與真人示範圖片

## 本地運行與部署

1. 使用任何靜態 HTTP 伺服器（例如 `npx serve .` 或部署至 Vercel／HTTPS 網域）開啟 `index.html`。
2. 首次使用建議完成五步個人化校準，或點擊「免鏡頭預覽」進行模擬測試。
