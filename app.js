/**
 * 舒呼(SootheBreath) 呼吸復康訓練 — 實時呼吸視覺生物反饋系統 (PWA v10.4 ES6 Modular Edition)
 * Main Entry Point (app.js)
 *
 * 模組化架構 (ES6 Modules Architecture - 15 Modules):
 * - ./state.js         : 系統常數、臨床預設與動態閾值、五步校準配置、全域狀態 (AppState) 與統計輔助函式
 * - ./dom.js           : DOM 元素快取 (dom) 與非阻塞式 Toast 通知
 * - ./vision.js        : MediaPipe Tasks Vision 0.10.14 ESM 模型載入與初始化
 * - ./camera.js        : WebRTC 相機串流啟動、停止與錯誤診斷對話框
 * - ./airflow.js       : 選配本機端 Web Audio 麥克風吹氣氣流偵測引擎 (零錄音、零上傳)
 * - ./cvEngine.js      : 核心電腦視覺幾何運算、吸氣預早噘唇/呼氣細分錯誤分類、長者友善曲線與免鏡頭模擬器
 * - ./scoring.js       : 雙軌評分（全程時間加權 + 近 3 週期滾動掌握度）、熱身免扣分與階段對齊警示排程
 * - ./tts.js           : 廣東話 (zh-HK) Web Speech API 語音導航（訓練期僅播報吸呼節奏口令，保留校準與總結播報）
 * - ./feedback.js      : 階段對齊底部視覺橫幅回饋引擎（純視覺提示，不打斷吸呼語音口令）
 * - ./calibration.js   : 五步個人化動態基準校準系統（含第 3 步品質檢查與自動儲存校準設定）
 * - ./interactive3d.js : 3D 互動模式（微風風車 Pinwheel & 蒲公英 Dandelion，支援氣流速度調控）
 * - ./training.js      : 實時訓練主迴圈、節奏引導模式與 v10.4 獨立自主節奏互動週期偵測引擎、雙欄同屏與 AR 畫布渲染
 * - ./summary.js       : 訓練總結報告、個人化重點練習建議卡、去識別化 CSV 匯出與 LocalStorage 歷史紀錄
 * - ./uiControls.js    : 四大視圖狀態機切換、v10.2 幾何滑桿調試面板與全域 UI 事件監聽器
 */

import { cacheDomElements } from './dom.js';
import { initMediaPipeVision } from './vision.js';
import { initTTS } from './tts.js';
import { updateMicToggleUI } from './airflow.js';
import {
  syncThresholdsToDebugDrawer,
  loadSavedCalibrationSettings,
  updateContinueLastCalibButtonUI
} from './calibration.js';
import { applyPrivacyModeStyles, applyDisplayModeStyles } from './training.js';
import { loadAndRenderLocalHistory } from './summary.js';
import { updatePacingCalculationsUI, setupEventListeners } from './uiControls.js';

// 統一匯出各子模組 API 以便外部調試與未來 AI 擴充 (Re-export all module APIs)
export * from './state.js';
export * from './dom.js';
export * from './vision.js';
export * from './camera.js';
export * from './airflow.js';
export * from './cvEngine.js';
export * from './scoring.js';
export * from './tts.js';
export * from './feedback.js';
export * from './calibration.js';
export * from './interactive3d.js';
export * from './training.js';
export * from './summary.js';
export * from './uiControls.js';

// ============================================================================
// 13. 程式啟動入口 (Immediate Safe Bootstrapping)
// ============================================================================
export function bootstrapApp() {
  if (window.__sootheBreathBootstrapped) return;
  window.__sootheBreathBootstrapped = true;

  cacheDomElements();
  loadSavedCalibrationSettings(false);
  updateContinueLastCalibButtonUI();
  setupEventListeners();
  updatePacingCalculationsUI();
  applyPrivacyModeStyles();
  applyDisplayModeStyles();
  syncThresholdsToDebugDrawer();
  initTTS();
  updateMicToggleUI();
  loadAndRenderLocalHistory();
  initMediaPipeVision();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}
