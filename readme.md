# 舒呼 (SootheBreath) 呼吸復康訓練 — PWA v10.3

**舒呼 (SootheBreath)** 係一套專為慢性阻塞性肺病 (COPD) 及呼吸復康教育而設嘅 100% 本地端 WebAssembly AI 噘唇呼吸（Pursed-Lip Breathing, PLB）視覺生物反饋系統。所有視訊與選配麥克風氣流運算均完全喺本機瀏覽器記憶體內執行，**零錄影、零上傳**。

## v10.3 核心升級重點（對比 v10.2）

1. **訓練期純節奏口令語音（停用動作糾錯人聲干擾）(`tts.js`, `feedback.js`, `calibration.js`, `uiControls.js`)**
   - 訓練期間（`STATE_TRAINING`）只以人聲播報「吸氣／呼氣」節奏口令 (`channel = 'cue'`)，全面停用實時動作糾錯、慢半拍、氣流靜音與鏡頭框外提醒之語音播報 (`channel = 'feedback'` 靜默)，確保吸呼節奏指令永不被打斷。
   - 所有實時糾錯提示與鏡頭框外提醒均完整保留於**底部視覺橫幅**與**四張百分比卡片**顯示。
   - 保留五步個人化校準及訓練總結之系統語音提示 (`channel = 'system'`)，並繼續受人聲靜音開關控制。
2. **呼氣階段容許鏡頭視覺上完全閉口之噘唇動作 (`cvEngine.js`, `state.js`, `training.js`, `calibration.js`, `scoring.js`, `feedback.js`, `summary.js`)**
   - 針對鏡頭有時未能拍攝到病人噘唇呼氣時極細微氣孔嘅實際情況，移除 `NOI_center < 2.5%` / `LAR < 0.03` 之閉口下限懲罰與 `0.55` 分數上限（`noiExhaleMin = 0.0`、`larExhaleClosedErr = 0.0`、`larExhaleMin = 0.0`），當病人確有嘴角收窄／圓唇噘唇動作（MWR / OLAR / mouthPucker 達標）即使鏡頭視覺呈現閉口亦判定為合格呼氣。
   - 自然放鬆、完全無噘唇收窄嘅靜止閉口（`MWR ≈ 1.0`、`OLAR_ratio ≈ 1.0`）依然正確判定為未達標 (`NOT_NARROWED`)，避免假陽性。
   - 同步移除 70% 呼氣柔性過渡之閉口早截條件、第 3 步校準閉口警告 (`LAR_plb < 0.035`)，以及橫幅與總結頁之 `TIGHT_SEAL` 錯誤分類與建議；載入舊版校準快照時亦會自動歸零閉口下限閾值。

## 承襲自 v10.2 之核心能力

- **階段對齊底部視覺橫幅**（吸氣預早噘唇 / 張口吸氣；呼氣張大口 / 未收窄；跨階段溫和預告）
- **開局 6 秒熱身緩衝期** (`INITIAL_GRACE_SECONDS = 6.0`)、尾段殘缺週期過濾與「節奏同步率」統一評分
- **雙軌評分顯示**（即時卡片近 3 週期滾動掌握度 + 總結報告與 CSV 全程時間加權百分比）
- **慢半拍同步延遲追蹤**（`onsetLatencySec > 0.80s`，不建議調慢 BPM）
- **長者友善溫和噘唇曲線**（`mwrExhaleTarget` 上限 `0.93`）與調試面板幾何滑桿
- **3D 互動模式難度切換**（風車 Pinwheel / 蒲公英 Dandelion；入門呼氣即吹 vs 進階吸呼連貫）
- **選配本機端 Web Audio 麥克風氣流偵測**（預設關閉、零錄音上傳）
- **總結頁個人化重點練習建議卡**、去識別化 CSV 匯出與本機歷史紀錄

## 檔案架構 (15 個 ES6 模組 + 靜態資源)

- `index.html` — 主頁面與四階段視圖 (`STATE_IDLE`, `STATE_CALIBRATING`, `STATE_TRAINING`, `STATE_SUMMARY`)
- `style.css` — 介面樣式與響應式佈局
- `app.js` — 主入口與模組統一匯出
- `state.js` — 系統常數、動態閾值 (`noiExhaleMin = 0.0`) 與全域狀態 (`AppState`)
- `dom.js` — DOM 參照快取與 Toast 通知
- `vision.js` — MediaPipe Tasks Vision 0.10.14 模型初始化
- `camera.js` — WebRTC 鏡頭控制與診斷對話框
- `airflow.js` — 選配本機 Web Audio 吹氣氣流偵測模組
- `cvEngine.js` — 16+4 點 2D 幾何運算、三柱過濾、吸呼評分與細分錯誤分類（v10.3 支援閉口噘唇合格判定）
- `scoring.js` — 雙軌評分、熱身免扣分、階段對齊警示排程與慢半拍偵測
- `tts.js` — 廣東話語音導航（v10.3 訓練期純吸呼口令 + 校準／總結系統語音）
- `feedback.js` — 階段對齊底部純視覺橫幅回饋引擎
- `calibration.js` — 五步個人化基準校準與設定持久化
- `interactive3d.js` — Three.js 60 FPS 風車／蒲公英互動場景
- `training.js` — 單一 rAF 訓練主迴圈與雙欄同屏渲染
- `summary.js` — 總結報告、個人化練習重點卡、CSV 匯出與本機歷史紀錄
- `uiControls.js` — 視圖狀態機、調試面板滑桿與事件綁定
- `sw.js` — PWA Service Worker (`soothebreath-v10.3.0`)
- `manifest.json`, `vercel.json`, `1.jpg`–`4.jpg` — PWA 配置與真人示範圖片
- `PRD v10.3.md`, `v10.3_version_log.md` — 產品需求文件與版本控制紀錄

## 本地運行與部署

1. 使用任何靜態 HTTP 伺服器（例如 `npx serve .` 或部署至 Vercel／HTTPS 網域）開啟 `index.html`。
2. 首次使用建議完成五步個人化校準，或點擊「免鏡頭預覽」進行模擬測試。
