# 舒呼 (SootheBreath) 產品需求文件 — PRD v10.3

> 本文件定義《舒呼 (SootheBreath)》臨床呼吸復康視覺生物反饋系統 **v10.3** 之產品功能規範、演算法更新準則與驗收標準（基於 v10.2 增量升級）。

---

## 1. 產品概述與版本定位

### 1.1 臨床背景與隱私架構
《舒呼 (SootheBreath)》專為慢性阻塞性肺病 (COPD) 患者及呼吸復康臨床教學設計。系統透過前置鏡頭於本機瀏覽器執行 WebAssembly AI 面部與姿態推論，提供即時噘唇呼吸（Pursed-Lip Breathing, PLB）視覺生物反饋。所有視訊幀與選配麥克風音訊均於本機 RAM 即時運算，**零錄影、零儲存、零上傳**。

### 1.2 v10.3 升級範圍與邊界
v10.3 嚴格聚焦以下兩項臨床體驗優化，不更動其他版面、UI 樣式、吸氣與沉肩評分邏輯或 3D 互動機制（且維持不自動建議調慢 BPM 之臨床原則）：

1. **REQ-10.3-1｜訓練期間停用糾錯人聲，僅保留「吸氣／呼氣」節奏口令**
2. **REQ-10.3-2｜呼氣階段容許鏡頭視覺上完全閉口之噘唇動作判定為合格**

---

## 2. 功能規格詳述

### 2.1 REQ-10.3-1：訓練期純節奏口令語音架構

#### 問題背景
在 v10.2 中，動作糾錯語音播報期間會將階段切換口令降級為電子提示音或與「吸氣／呼氣」口令互相搶佔，於實際臨床跟練時仍會干擾病人專注聆聽吸呼節奏指示。

#### 規格要求
| 場景 / 通道 | v10.3 語音行為 | 視覺回饋 |
|---|---|---|
| 訓練期階段切換 (`channel = 'cue'`) | **啟用**：每次切換即時播報「吸氣」或「呼氣」，不再被任何回饋語音阻塞或降級為提示音 | 節奏球／真人示範／3D 互動與頂部階段標籤同步更新 |
| 訓練期動作糾錯（吸氣、呼氣、沉肩、慢半拍、氣流靜音）(`channel = 'feedback'`) | **靜默（不發聲）** | 完整保留底部階段對齊橫幅與四張卡片顏色／百分比反饋 |
| 訓練期鏡頭框外提醒 (`hasFaceAndPose === false`) | **靜默（不發聲）** | 完整保留 Priority 1 底部橙色警示橫幅 |
| 五步個人化校準流程 (`channel = 'system'`) | **啟用**（受人聲靜音開關控制） | 保留原有校準步驟介面 |
| 校準鎖定與訓練總結完成播報 (`channel = 'system'`) | **啟用**（受人聲靜音開關控制） | 保留原有總結報告與建議卡 |

#### 涉及模組
- `tts.js`：移除 `playGentlePacingChime` 與 `feedbackSpeaking` 阻斷邏輯；`channel === 'feedback'` 直接靜默返回；預設通道改為 `'system'`。
- `feedback.js`：移除所有 `speakText` 呼叫與 `ttsMsg` 欄位，純粹驅動底部橫幅渲染與防抖。
- `calibration.js`、`uiControls.js`：所有校準與啟動語音顯式標記 `channel = 'system'`。

---

### 2.2 REQ-10.3-2：呼氣階段閉口噘唇合格判定

#### 問題背景
實際使用前鏡頭時，由於解析度、光線或長者唇形特徵，病人已正確收窄嘴角並輕微吹氣，但 MediaPipe 內唇中柱 (`13-14`) 與內唇高寬比 (`LAR`) 有時仍量度為接近 `0`（視覺上呈完全閉口）。v10.2 之 `noiExhaleMin = 0.025` 與 `TIGHT_SEAL` 規則會將此情況強制鎖分於 `0.55`（不合格），造成假陰性誤報。

#### 規格要求
1. **呼氣幾何評分 (`cvEngine.js: getExhaleScore`)**：
   - 中柱開合門控 `G_aperture`：當 `0 <= NOI_center <= noiExhaleMax (0.42)` 時一律給予 `G_aperture = 1.0`，移除 `noiCenter < 0.025` 之 `0.20` 壓分及 `totalScore <= 0.55` 上限。
   - 保留上限衰減（`0.42 < NOI_center <= 0.55`）與張大口硬性零分攔截（`NOI_center > 0.55` 或 `LAR > larExhaleWideErr`）。
   - **防假陽性保護不變**：外嘴角收窄比 `MWR`（50% 權重）、外唇圓潤比 `OLAR_ratio`（35% 權重）、Blendshape 輔助（15% 權重）以及 `sMwr < 0.25` 壓制規則維持生效——病人若僅自然放鬆閉口而未噘唇收窄（`MWR ≈ 1.0`、`OLAR_ratio ≈ 1.0`、`mouthPucker` 低），分數仍低於 `0.70`，正確判定為不合格 (`NOT_NARROWED`)。
   - 長者友善溫和噘唇曲線（`mwr <= 0.93 && olarRatio >= 1.10`）於視覺閉口下同樣生效。
   - 舊式 3 參數回退分支移除 `larFiltered < larExhaleClosedErr` 上限懲罰。
2. **錯誤分類 (`cvEngine.js: classifyExhaleError`)**：
   - 移除 `TIGHT_SEAL`，呼氣錯誤僅保留 `'NONE' | 'WIDE_OPEN' | 'NOT_NARROWED'`。
3. **70% 呼氣柔性過渡 (`training.js`)**：
   - `isLipsNaturallyRelaxed` 移除 `noiCenter < noiExhaleMin` 與 `lar < larExhaleMin`，避免病人持續閉口噘唇時於 70% 處被誤判為「已放鬆嘴唇」而提前結束呼氣。
4. **第 3 步校準品質檢查與動態閾值 (`calibration.js`, `state.js`)**：
   - `DEFAULT_THRESHOLDS` 與 `computeAndSyncDynamicThresholds()` 統一設定 `noiExhaleMin = 0.0`、`larExhaleMin = 0.0`、`larExhaleClosedErr = 0.0`。
   - 第 3 步【噘唇】校準移除 `cal.LAR_plb < 0.035` 之「嘴唇過緊無縫」警告，僅保留嘴角收窄幅度檢查（`MWR_plb > 0.92 || olarRatioPlb < 1.08`）。
   - 載入舊版 `localStorage` 校準快照（`v10_2` / `v10_1`）時，自動覆寫 `noiExhaleMin = 0.0`、`larExhaleClosedErr = 0.0`、`larExhaleMin = 0.0`。
5. **計分、橫幅與總結頁一致清理 (`scoring.js`, `feedback.js`, `summary.js`)**：
   - 移除 `TIGHT_SEAL` 累計分支、橫幅警告文案及總結頁「留返吹氣小縫」處方建議。

---

## 3. 驗收標準 (Acceptance Criteria)

| 編號 | 測試場景 | 預期結果 |
|---|---|---|
| **AC-1** | 訓練進行中連續出現吸氣/呼氣/聳肩錯誤或鏡頭框外 | 底部橫幅與卡片即時更新；`speechSynthesis.speak` **僅**在吸氣／呼氣階段切換時被呼叫（0 次糾錯人聲）。 |
| **AC-2** | 訓練中切換階段（吸氣 ↔ 呼氣） | 永遠直接播報「吸氣」或「呼氣」，不會被降級為電子提示音或延遲阻斷。 |
| **AC-3** | 五步校準與訓練總結頁 | 在 `voiceEnabled = true` 時正常播報校準指引與總結完成語音。 |
| **AC-4** | 呼氣時嘴角收窄噘唇但鏡頭量度完全閉口（`NOI_center = 0`, `LAR = 0`, `MWR = 0.85`, `OLAR_ratio = 1.20`） | `getExhaleScore >= 0.70`（合格），`classifyExhaleError === 'NONE'`，70% 柔性過渡不會誤截斷呼氣。 |
| **AC-5** | 呼氣時溫和噘唇且視覺閉口（`NOI_center = 0`, `MWR = 0.91`, `OLAR_ratio = 1.12`） | `getExhaleScore >= 0.70`（合格）。 |
| **AC-6** | 呼氣時完全自然放鬆閉口、未噘唇收窄（`NOI_center = 0`, `LAR = 0`, `MWR = 1.00`, `OLAR_ratio = 1.00`, `mouthPucker = 0.05`） | `getExhaleScore < 0.70`（不合格），`classifyExhaleError === 'NOT_NARROWED'`。 |
| **AC-7** | 呼氣時張大口（`NOI_center = 0.60` 或 `LAR = 0.30`） | `getExhaleScore === 0.0`（不合格），`classifyExhaleError === 'WIDE_OPEN'`。 |
| **AC-8** | 版本封裝與檔案清潔度 | `v10.3` 目錄不含冗餘 `.docx` 檔案；PWA Service Worker 快取鍵為 `soothebreath-v10.3.0`；所有文件均為 `.md` 格式。 |
