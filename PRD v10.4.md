# 舒呼 (SootheBreath) 產品需求文件 — PRD v10.4

> 本文件定義《舒呼 (SootheBreath)》臨床呼吸復康視覺生物反饋系統 **v10.4** 之產品功能規範、自主節奏互動模式架構與驗收標準（基於 v10.3 增量升級）。

---

## 1. 產品概述與版本定位

### 1.1 臨床背景與隱私架構
《舒呼 (SootheBreath)》為 100% 本機端 WebAssembly AI 噘唇呼吸（Pursed-Lip Breathing, PLB）視覺生物反饋系統，所有視訊與選配麥克風音訊均於瀏覽器 RAM 即時計算，**零錄影、零儲存、零上傳**。

### 1.2 v10.4 升級核心目標與嚴格範圍
v10.4 將「互動模式（3D 風車 Pinwheel / 蒲公英 Dandelion）」從節奏引導體系中徹底獨立，打造**無預設呼吸週期、零語音口令、不可與其他引導模式中途互換**之自主步調練習模式（Self-Paced Interactive Mode），同時保留與其他模式一致之臨床參數分析能力。

**嚴格不更動範圍**：節奏引導模式（氣球模式、真人示範男性／女性）完整保留 v10.3 之預設節拍、純吸呼口令語音、視覺橫幅、評分公式與總結規則，僅於訓練畫面隱藏「互動模式」切換鈕以落實模式隔離。

---

## 2. 功能規格詳述

### 2.1 模式隔離與不可互換性 (Mode Isolation)
1. **主畫面 (`STATE_IDLE`) 模式選擇**：
   - 選擇「🎈 氣球模式」或「🧑 真人示範」→ 設定 `AppState.sessionMode = 'guided'`，顯示 Card A 之 BPM 滑桿、吸呼比例 (1:2 / 1:3) 及自動換算區塊。
   - 選擇「🎡 互動模式 (自主)」→ 設定 `AppState.sessionMode = 'interactive'`、`AppState.displayMode = 'interactive'`，隱藏 Card A 之 BPM／吸呼比控制項，改顯示「獨立自主節奏互動模式」說明卡，並**保留 1–10 分鐘訓練總時長滑桿**。
2. **訓練畫面 (`STATE_TRAINING`) 鎖定**：
   - **互動模式下**：隱藏「氣球／男性／女性」切換群組 (`#group-train-guiding-switcher`)、隱藏「人聲開啟／靜音」按鈕 (`#btn-toggle-voice`) 及舊版難度切換鈕 (`#btn-interactive-difficulty`)；程式層守衛阻擋任何切換至氣球／真人模式之呼叫。
   - **節奏引導模式下**：隱藏「互動模式」切換鈕 (`#btn-train-interactive`)，程式層 `activateInteractiveMode()` 亦禁止於引導訓練進行中切換至互動模式。
   - **互動模式內仍可調整項目**：3D 主題切換（風車 Pinwheel ↔ 蒲公英 Dandelion）、相機顯示模式（實時鏡像／去識別化骨架網格／純引導模式）、3D 柔和背景音樂與風聲音效開關 (`#music-toggle-btn`)、選配本機端麥克風氣流偵測 (`#btn-toggle-mic`)。

### 2.2 零語音口令與無預設週期 (Zero Audio Cues & No Preset Cycle)
- 互動模式於訓練期間不執行 `advanceBreathingPacer` 預設吸呼計時，亦不呼叫 `triggerPhaseSwitch` 播報「吸氣／呼氣」人聲。
- 從校準總結點擊「確認並開始訓練」進入互動模式時，亦不播報系統啟動語音並主動清除殘留 TTS 佇列；訓練結束進入總結頁亦不播報完成語音。
- 3D 場景內之柔和背景音樂與風聲音效維持可一鍵開關（預設保留，與語音口令完全獨立）。

### 2.3 自主呼吸週期偵測狀態機與實時吹風觸發 (`training.js`, `state.js`)
系統以 20 Hz 面部與姿態特徵推論驅動以下四態狀態機：

| 狀態 | 進入條件 | 行為與計分規則 | 轉移條件 |
|---|---|---|---|
| `WAITING_INHALE` | 互動訓練啟動初始狀態 | 等待首個有效面部與肩部推論幀（不播報任何語音口令） | 偵測非噘唇畫面 → 立即進入 `INHALE_ACTIVE` 追蹤吸氣品質；若直接噘唇持續 ≥ `0.10s` → `EXHALE_ACTIVE`（但 `inhaleQualified = false`，不吹風並提示先吸氣） |
| `INHALE_ACTIVE` | 正在閉口鼻吸 | 累計 `inhaleElapsed`、`inhaleValidSec` 並透過 `accumulateFrameScore` 計算合口吸氣與沉肩分數；當 `inhaleValidSec >= 0.60s` 標記 `inhaleQualified = true` | 噘唇呼氣 (`rawExhaleMotionScore >= 0.70`) 持續 ≥ `0.10s` → `EXHALE_ACTIVE`（跳過這 0.10s 吸氣扣分與 `PREMATURE_PUCKER`）；若超過 `8.0s` 未呼氣 → `INHALE_IDLE` |
| `INHALE_IDLE` | 吸氣等待超過 `8.0s` | 凍結吸氣時間與分數累計（上限鎖定 `8.0s`），保留 `inhaleQualified` 狀態，底部顯示溫和待機提示（除聳肩外不催促） | 偵測噘唇呼氣 ≥ `0.10s` → `EXHALE_ACTIVE` |
| `EXHALE_ACTIVE` | 偵測到噘唇呼氣 | 若 `inhaleQualified && 沉肩合格`，**立即實時啟動 `startInteractiveBlowing()`** 吹動風車／蒲公英；同步累計噘唇呼氣與沉肩分數及選配氣流偵測；若張大口或聳肩持續 ≥ `0.20s` 則暫停吹風 | 唇部放鬆（非張大口且 `rawExhaleMotionScore < 0.70`）持續 ≥ `0.25s` → 停止吹風、評估本階段並於 `inhaleQualified && exhaleValidSec >= 0.80s` 時呼叫 `finalizeSelfPacedCycle()` 記入完整週期，隨後返回 `INHALE_ACTIVE` |

- **實測指標計算**：
  - `activeInhaleSec = max(0.5, min(inhaleElapsed, 8.0))`
  - `activeExhaleSec = max(0.5, exhaleValidSec)`
  - `achievedIe = activeExhaleSec / activeInhaleSec`
  - `effectiveCycleDuration = max(1.5, activeInhaleSec + rawExhaleDur)`
  - `cycleRR = 60 / effectiveCycleDuration`
- **免鏡頭模擬模式 (`cvEngine.js`)**：於自主互動模式下獨立產生 6.2 秒循環（2.2s 閉口吸氣 + 4.0s 噘唇呼氣），完整驅動狀態機與吹風效果。

### 2.4 分析參數、卡片與總結報表一致性 (`scoring.js`, `feedback.js`, `summary.js`)
- **Cards 1–3**：繼續以相同幾何與時間加權公式分析「合口吸氣 %」、「噘唇呼氣 %」、「沉肩放鬆 %」（沿用 v10.3 閉口噘唇合格規則與 6 秒熱身緩衝期）；自主模式下停用 `PREMATURE_PUCKER` 與 `PHASE_LAG` 判定。
- **Card 4（自主呼吸節律）**：改為中性藍綠色資訊卡，主數值顯示實測平均吸呼比 (`1:X.X` 或 `--`)，副標顯示 `已測 X 週期 · Y.Y 次/分`（未完成首週期前顯示 `偵測自主呼吸週期中`）。
- **頂部狀態列**：`pill-phase` 即時反映偵測狀態（閉口吸氣中 / 吸氣達標 / 噘唇呼氣吹風中 / 自主待機中）；`pill-cycle` 顯示 `已測週期: N`（由 0 起計）；`val-live-rr` 於未完成首週期前顯示 `--`。
- **總結報告與 CSV (`summary.js`)**：
  - 未完成任何完整週期時，平均呼吸頻率顯示 `--`（不套用預設 10 BPM）。
  - 個人化練習建議卡排除 `prematurePucker` 與 `phaseLag`。
  - CSV 報表新增「訓練模式」欄位，於自主互動模式下將目標 BPM / I:E 標註為 `自主節奏(無預設)`、同步率與起步延遲標註為 `N/A(自主節奏)`，並逐列匯出所有偵測完成之自主週期數據。

---

## 3. 驗收標準 (Acceptance Criteria)

| 編號 | 測試場景 | 預期結果 |
|---|---|---|
| **AC-1** | 主畫面選擇「互動模式 (自主)」 | Card A 隱藏 BPM 與吸呼比例控制項並顯示自主節奏說明；保留 1–10 分鐘總時長滑桿。 |
| **AC-2** | 進入互動模式訓練頁 | 隱藏氣球／真人切換鍵、人聲按鈕與難度按鈕；無任何 TTS 語音口令；風車↔蒲公英、相機模式與 3D 音樂開關正常可用。 |
| **AC-3** | 進入氣球／真人引導模式訓練頁 | 隱藏「互動模式」切換鍵；不可於訓練中切換至互動模式；原有 v10.3 引導功能完全不受影響。 |
| **AC-4** | 互動模式下閉口鼻吸 ≥ 0.6s → 噘唇呼氣 ≥ 0.8s → 放鬆嘴唇 | 噘唇呼氣期間風車／蒲公英實時吹動；放鬆後平滑減速／重生，已測週期 +1，Card 4 與頂部平均 RR / I:E 即時更新。 |
| **AC-5** | 互動模式下未先閉口吸氣直接噘唇 | 不觸發吹風，顯示「先閉口用鼻吸氣（≥0.6秒），再噘唇吹氣即可吹動！」提示。 |
| **AC-6** | 互動模式下靜坐停頓 > 8.0s 後再噘唇呼氣 | 超過 8 秒後進入 `INHALE_IDLE` 凍結吸氣扣分，底部顯示溫和待機提示；隨後噘唇仍可吹動，該週期吸氣時長上限鎖定 8.0s 不拉偏 RR / I:E。 |
| **AC-7** | 互動模式免鏡頭預覽 (Demo Mode) | 自動產生 2.2s 吸氣 / 4.0s 呼氣模擬信號，完整驅動吹風、週期累計、Cards 1–4 與總結 CSV。 |
| **AC-8** | 版本封裝與檔案清潔度 | `Soothebreath/v10.4` 目錄不含 `.docx` 檔案；SW 快取鍵為 `soothebreath-v10.4.0`；文件均為 `.md` 格式。 |
