/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — uiControls.js
 * 狀態機視圖切換、臨床調試面板與全域 UI 事件監聽器 (含上次校準設定快速續練、免鏡頭直接進入訓練、人聲靜音與互動引導解耦)
 */

import { STATES, DEFAULT_THRESHOLDS, THRESHOLDS, AppState, isSelfPacedInteractiveMode } from './state.js';
import { dom, showToast } from './dom.js';
import { stopCamera } from './camera.js';
import { toggleMicAirflow, stopMicAirflow } from './airflow.js';
import { speakText, toggleVoiceMute } from './tts.js';
import { ANALYZING_BANNER_TEXT, renderBottomBanner } from './feedback.js';
import {
  runCalibrationSequence,
  enterCalibrationStepWaiting,
  startStep3sCountdown,
  finalizeCurrentCalibrationStep,
  advanceToNextCalibrationStepOrSummary,
  computeAndSyncDynamicThresholds,
  syncThresholdsToDebugDrawer,
  showCalibrationConfirmation,
  saveCurrentCalibrationSettings,
  loadSavedCalibrationSettings,
  updateContinueLastCalibButtonUI
} from './calibration.js';
import {
  runTrainingSequence,
  applyPrivacyModeStyles,
  applyDisplayModeStyles,
  updateInteractiveDifficultyUI,
  finalizeCurrentCycle
} from './training.js';
import {
  disposeInteractive3D,
  switchInteractiveObjectMode,
  toggleInteractiveAudioMute
} from './interactive3d.js';
import {
  renderSummaryReport,
  exportDeidentifiedCSV,
  saveSessionToLocalStorage,
  loadAndRenderLocalHistory
} from './summary.js';

// ============================================================================
// 8. 狀態一至四之生命週期 (State Machine Lifecycle)
// ============================================================================
export function switchViewState(targetState) {
  if (AppState.calibTimerId) {
    clearInterval(AppState.calibTimerId);
    AppState.calibTimerId = null;
  }

  // 當離開訓練頁面 (STATE_TRAINING) 時，自動清除 Three.js 與本機麥克風資源防止 Memory Leak
  if (targetState !== STATES.TRAINING) {
    disposeInteractive3D();
    stopMicAirflow();
  }

  AppState.currentState = targetState;
  AppState.isPaused = false;
  AppState.isCalibConfirming = false;

  if (targetState !== STATES.CALIBRATING && dom.calibVideo) {
    dom.calibVideo.srcObject = null;
  }
  dom.stateIdle.classList.add('hidden');
  dom.stateCalib.classList.add('hidden');
  dom.stateTrain.classList.add('hidden');
  dom.stateSummary.classList.add('hidden');
  dom.bottomBanner.classList.add('hidden');

  switch (targetState) {
    case STATES.IDLE:
      dom.stateIdle.classList.remove('hidden');
      stopCamera();
      updateContinueLastCalibButtonUI();
      break;

    case STATES.CALIBRATING:
      dom.stateCalib.classList.remove('hidden');
      runCalibrationSequence(true);
      break;

    case STATES.TRAINING:
      dom.stateTrain.classList.remove('hidden');
      renderBottomBanner(ANALYZING_BANNER_TEXT, 0);
      runTrainingSequence();
      break;

    case STATES.SUMMARY:
      dom.stateSummary.classList.remove('hidden');
      stopCamera();
      renderSummaryReport();
      break;
  }
}

// ============================================================================
// 12. 調試面板與使用者介面監聽器
// ============================================================================
export function updateDebugReadouts() {
  const m = AppState.currentMetrics;
  if (!dom.dbgLar) return;
  const noiPct = typeof m.noi === "number" ? `${Math.round(m.noi * 100)}%` : "0%";
  const mwrVal = typeof m.mwr === "number" ? m.mwr.toFixed(2) : "1.00";
  const olarRatioVal = typeof m.olarRatio === "number" ? m.olarRatio.toFixed(2) : "1.00";
  dom.dbgLar.textContent = `${m.lar.toFixed(3)} (NOI:${noiPct})`;
  if (dom.dbgJaw) dom.dbgJaw.textContent = m.jawOpen.toFixed(3);
  dom.dbgPucker.textContent = `${m.mouthPucker.toFixed(2)} (MWR:${mwrVal})`;
  dom.dbgFunnel.textContent = `${m.mouthFunnel.toFixed(2)} (OLAR:${olarRatioVal}x)`;
  dom.dbgShoulder.textContent = m.deltaYRelative.toFixed(3);
  if (dom.dbgDistEs) dom.dbgDistEs.textContent = m.distCurr.toFixed(3);
  dom.dbgDeye.textContent = m.dEye.toFixed(3);
  if (dom.dbgTilt) dom.dbgTilt.textContent = m.shoulderTilt.toFixed(3);
  if (dom.dbgRr) {
    if (isSelfPacedInteractiveMode()) {
      const sp = AppState.training.selfPaced || {};
      const rrTxt = AppState.training.cyclesHistory.length > 0 ? `${AppState.training.avgRR.toFixed(1)} BPM` : '--';
      const ieTxt = typeof sp.meanIe === 'number' ? `1:${sp.meanIe.toFixed(1)}` : '--';
      dom.dbgRr.textContent = `${rrTxt} (自主 I:E ${ieTxt})`;
    } else {
      const rrLabel = AppState.training.pctRr === null ? '統計中' : `${AppState.training.pctRr}%`;
      dom.dbgRr.textContent = `${AppState.training.avgRR.toFixed(1)} BPM (${rrLabel})`;
    }
  }
  if (dom.dbgLatch) {
    const sched = AppState.training.alertSchedule;
    const activeKey = AppState.feedback.latchedModule;
    if (activeKey && sched && sched[activeKey]) {
      const item = sched[activeKey];
      dom.dbgLatch.textContent = `⚠️ 排程優先：${item.label} (連續失敗 ${item.consecutiveFails} 次 · 連續合格 ${item.consecutivePasses}/2)`;
    } else {
      dom.dbgLatch.textContent = '✅ 無排程警示 (全部合格或已解鎖)';
    }
  }
}

export function openDebugDrawer() {
  dom.debugDrawer.classList.remove('translate-x-full');
  if (dom.debugBackdrop) dom.debugBackdrop.classList.remove('hidden');
}

export function closeDebugDrawer() {
  dom.debugDrawer.classList.add('translate-x-full');
  if (dom.debugBackdrop) dom.debugBackdrop.classList.add('hidden');
}

export function updatePacingCalculationsUI() {
  const bpm = Math.max(5, Math.min(20, AppState.targetBpm));
  const ratio = AppState.ieRatio === 3 ? 3 : 2;
  const totalCycleSec = 60.0 / bpm;
  const inhaleSec = totalCycleSec / (1 + ratio);
  const exhaleSec = inhaleSec * ratio;

  AppState.inhaleTarget = inhaleSec;
  AppState.exhaleTarget = exhaleSec;

  const activeBtnCls = "flex-1 py-2.5 rounded-xl text-xs font-bold bg-[#2E7D32] text-white shadow-sm transition cursor-pointer";
  const inactiveBtnCls = "flex-1 py-2.5 rounded-xl text-xs font-semibold bg-white hover:bg-teal-50 text-slate-600 border border-slate-200 transition cursor-pointer";

  if (dom.btnRatio12) dom.btnRatio12.className = ratio === 2 ? activeBtnCls : inactiveBtnCls;
  if (dom.btnRatio13) dom.btnRatio13.className = ratio === 3 ? activeBtnCls : inactiveBtnCls;

  if (dom.labelIePreset) dom.labelIePreset.textContent = `目標 1 : ${ratio}`;
  if (dom.valTargetBpm) dom.valTargetBpm.textContent = `${bpm} BPM (次/分)`;
  if (dom.valInhaleCalc) dom.valInhaleCalc.textContent = `${inhaleSec.toFixed(1)} 秒`;
  if (dom.valExhaleCalc) dom.valExhaleCalc.textContent = `${exhaleSec.toFixed(1)} 秒`;
  if (dom.valCycleTotal) {
    dom.valCycleTotal.textContent = `單次循環總長: ${totalCycleSec.toFixed(1)} 秒 (自動換算：吸氣 ${inhaleSec.toFixed(1)}s / 呼氣 ${exhaleSec.toFixed(1)}s)`;
  }

  const mins = Math.round(AppState.totalDuration / 60);
  if (dom.valDurationMins) {
    dom.valDurationMins.textContent = `${mins} 分鐘`;
  }
}

/**
 * v10.4: 啟用獨立自主節奏互動模式（於訓練畫面中與節奏引導模式嚴格隔離，不可互換）
 */
export function activateInteractiveMode(subObject = AppState.interactiveObject || 'pinwheel') {
  if (AppState.currentState === STATES.TRAINING && AppState.sessionMode === 'guided') {
    showToast("🔒 訓練進行中不可切換至自主互動模式，請返回主畫面重新選擇");
    return;
  }
  if (AppState.displayMode !== 'interactive') {
    AppState.lastNonInteractiveDisplayMode = AppState.displayMode;
  }
  if (AppState.privacyMode === 'interactive') {
    AppState.privacyMode = AppState.lastNonInteractivePrivacyMode || 'privacy_mesh';
  }
  AppState.sessionMode = 'interactive';
  AppState.displayMode = 'interactive';
  AppState.interactiveObject = subObject;
  applyPrivacyModeStyles();
  applyDisplayModeStyles();
}

export function setupEventListeners() {
  // 1. BPM 設定滑桿 (20 至 5 BPM)
  if (dom.inputBpm) {
    dom.inputBpm.addEventListener('input', (e) => {
      AppState.targetBpm = parseInt(e.target.value, 10);
      updatePacingCalculationsUI();
    });
  }

  // 2. 吸呼比例 (僅限 1:2 或 1:3)
  if (dom.btnRatio12) {
    dom.btnRatio12.addEventListener('click', () => {
      AppState.ieRatio = 2;
      updatePacingCalculationsUI();
      showToast(`⏱️ 已切換吸呼比為 1 : 2（目標頻率 ${AppState.targetBpm} BPM）`);
    });
  }
  if (dom.btnRatio13) {
    dom.btnRatio13.addEventListener('click', () => {
      AppState.ieRatio = 3;
      updatePacingCalculationsUI();
      showToast(`⏱️ 已切換吸呼比為 1 : 3（目標頻率 ${AppState.targetBpm} BPM）`);
    });
  }

  // 3. 訓練總時長滑桿 (1 至 10 分鐘)
  if (dom.inputDuration) {
    dom.inputDuration.addEventListener('input', (e) => {
      const mins = parseInt(e.target.value, 10);
      AppState.totalDuration = mins * 60;
      if (dom.valDurationMins) dom.valDurationMins.textContent = `${mins} 分鐘`;
    });
  }

  // 4. 相機顯示模式選擇 (Mirror Mode / Privacy Mesh Mode / Pure Guiding Mode — 與呼吸引導模式完全獨立解耦)
  if (dom.selectPrivacy) {
    dom.selectPrivacy.addEventListener('change', (e) => {
      const val = e.target.value;
      AppState.privacyMode = val;
      AppState.lastNonInteractivePrivacyMode = val;
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }

  if (dom.btnModeMirror) {
    dom.btnModeMirror.addEventListener('click', () => {
      AppState.privacyMode = 'mirror';
      AppState.lastNonInteractivePrivacyMode = 'mirror';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }
  if (dom.btnModeMesh) {
    dom.btnModeMesh.addEventListener('click', () => {
      AppState.privacyMode = 'privacy_mesh';
      AppState.lastNonInteractivePrivacyMode = 'privacy_mesh';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }
  if (dom.btnModeMinimal) {
    dom.btnModeMinimal.addEventListener('click', () => {
      AppState.privacyMode = 'minimalist';
      AppState.lastNonInteractivePrivacyMode = 'minimalist';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }
  if (dom.btnModeInteractive) {
    dom.btnModeInteractive.addEventListener('click', () => {
      activateInteractiveMode(AppState.interactiveObject);
      showToast(`🎡 已切換至互動模式（${AppState.interactiveObject === 'dandelion' ? '蒲公英' : '風車'}）`);
    });
  }

  // 5. 呼吸引導顯示模式：節奏引導（氣球 / 真人示範）vs 獨立自主互動模式（風車 / 蒲公英）
  if (dom.btnPacerBalloon) {
    dom.btnPacerBalloon.addEventListener('click', () => {
      AppState.sessionMode = 'guided';
      AppState.displayMode = 'balloon';
      AppState.lastNonInteractiveDisplayMode = 'balloon';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }
  if (dom.btnPacerHuman) {
    dom.btnPacerHuman.addEventListener('click', () => {
      AppState.sessionMode = 'guided';
      AppState.displayMode = 'human';
      AppState.lastNonInteractiveDisplayMode = 'human';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
    });
  }
  if (dom.btnPacerInteractive) {
    dom.btnPacerInteractive.addEventListener('click', () => {
      activateInteractiveMode(AppState.interactiveObject);
    });
  }
  if (dom.btnGenderMale) {
    dom.btnGenderMale.addEventListener('click', () => {
      AppState.humanGender = 'male';
      applyDisplayModeStyles();
    });
  }
  if (dom.btnGenderFemale) {
    dom.btnGenderFemale.addEventListener('click', () => {
      AppState.humanGender = 'female';
      applyDisplayModeStyles();
    });
  }
  if (dom.btnInteractivePinwheel) {
    dom.btnInteractivePinwheel.addEventListener('click', () => {
      AppState.interactiveObject = 'pinwheel';
      switchInteractiveObjectMode('pinwheel');
      applyDisplayModeStyles();
    });
  }
  if (dom.btnInteractiveDandelion) {
    dom.btnInteractiveDandelion.addEventListener('click', () => {
      AppState.interactiveObject = 'dandelion';
      switchInteractiveObjectMode('dandelion');
      applyDisplayModeStyles();
    });
  }

  // 訓練中快速切換氣球 / 男性 / 女性 (v10.4: 僅限節奏引導模式內部切換，與自主互動模式嚴格隔離不可互換)
  if (dom.btnTrainBalloon) {
    dom.btnTrainBalloon.addEventListener('click', () => {
      if (isSelfPacedInteractiveMode()) return;
      AppState.displayMode = 'balloon';
      AppState.lastNonInteractiveDisplayMode = 'balloon';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
      showToast("🎈 已切換至氣球模式");
    });
  }
  if (dom.btnTrainMale) {
    dom.btnTrainMale.addEventListener('click', () => {
      if (isSelfPacedInteractiveMode()) return;
      AppState.displayMode = 'human';
      AppState.lastNonInteractiveDisplayMode = 'human';
      AppState.humanGender = 'male';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
      showToast("👨 已切換至真人示範（男性）");
    });
  }
  if (dom.btnTrainFemale) {
    dom.btnTrainFemale.addEventListener('click', () => {
      if (isSelfPacedInteractiveMode()) return;
      AppState.displayMode = 'human';
      AppState.lastNonInteractiveDisplayMode = 'human';
      AppState.humanGender = 'female';
      applyPrivacyModeStyles();
      applyDisplayModeStyles();
      showToast("👩 已切換至真人示範（女性）");
    });
  }
  if (dom.btnTrainInteractive) {
    dom.btnTrainInteractive.addEventListener('click', () => {
      activateInteractiveMode(AppState.interactiveObject);
    });
  }

  // v10.1: 訓練頁人聲靜音按鈕與頂部語音狀態欄切換
  if (dom.btnToggleVoice) {
    dom.btnToggleVoice.addEventListener('click', () => {
      const enabled = toggleVoiceMute();
      showToast(enabled ? "🔊 已開啟人聲語音導航" : "🔇 已靜音人聲語音導航");
    });
  }
  if (dom.headerVoiceBadge) {
    dom.headerVoiceBadge.addEventListener('click', () => {
      const enabled = toggleVoiceMute();
      showToast(enabled ? "🔊 已開啟人聲語音導航" : "🔇 已靜音人聲語音導航");
    });
  }

  // v10.2 P2-9: 選配本機端麥克風吹氣氣流偵測開關
  if (dom.btnToggleMic) {
    dom.btnToggleMic.addEventListener('click', async () => {
      const active = await toggleMicAirflow();
      if (active) {
        showToast("🎙️ 已開啟本機氣流偵測（純本地運算，零錄音上傳）");
      } else {
        showToast("🎙️ 已關閉本機氣流偵測");
      }
    });
  }

  // v10.2 P1-8: 3D 互動模式難度切換（入門 vs 進階）
  if (dom.btnInteractiveDifficulty) {
    dom.btnInteractiveDifficulty.addEventListener('click', (e) => {
      e.stopPropagation();
      AppState.interactiveBeginnerMode = !AppState.interactiveBeginnerMode;
      updateInteractiveDifficultyUI();
      if (dom.interactiveBlowHint && AppState.interactiveBeginnerMode) {
        dom.interactiveBlowHint.classList.add('hidden');
      }
      showToast(
        AppState.interactiveBeginnerMode
          ? "🌱 已切換至入門模式：呼氣噘唇即可吹動"
          : "🎯 已切換至進階模式：需先合口鼻吸氣＋沉肩，呼氣才吹動"
      );
    });
  }

  // 3D 互動模式內部頂部按鈕 (風車 vs 蒲公英 & 柔和音樂開關)
  if (dom.modePinwheelBtn) {
    dom.modePinwheelBtn.addEventListener('click', () => {
      AppState.interactiveObject = 'pinwheel';
      switchInteractiveObjectMode('pinwheel');
      applyDisplayModeStyles();
      showToast("🌈 已切換至風車 Pinwheel");
    });
  }
  if (dom.modeDandelionBtn) {
    dom.modeDandelionBtn.addEventListener('click', () => {
      AppState.interactiveObject = 'dandelion';
      switchInteractiveObjectMode('dandelion');
      applyDisplayModeStyles();
      showToast("🌼 已切換至蒲公英 Dandelion");
    });
  }
  if (dom.musicToggleBtn) {
    dom.musicToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleInteractiveAudioMute();
    });
  }

  // 準備練習 -> 進入五步個人化動態基準校準
  dom.btnStart.addEventListener('click', () => {
    AppState.isDemoMode = false;
    switchViewState(STATES.CALIBRATING);
  });

  // v10.1 (1a): 繼續使用上次校準設定開始練習 (免重新校準直接進入訓練頁)
  if (dom.btnContinueLastCalib) {
    dom.btnContinueLastCalib.addEventListener('click', () => {
      AppState.isDemoMode = false;
      const loaded = loadSavedCalibrationSettings(true);
      if (loaded) {
        showToast("⚡ 已載入上次校準設定，免重新校準直接開始練習");
      } else {
        computeAndSyncDynamicThresholds();
        showToast("⚡ 已套用標準校準設定，直接開始練習");
      }
      switchViewState(STATES.TRAINING);
    });
  }

  // v10.1 (1e): 免鏡頭預覽 -> 點擊後直接跳過所有校準並進入訓練頁面測試
  if (dom.btnStartDemo) {
    dom.btnStartDemo.addEventListener('click', () => {
      AppState.isDemoMode = true;
      computeAndSyncDynamicThresholds();
      showToast("🧪 已啟動免鏡頭預覽，略過校準直接進入訓練頁面");
      switchViewState(STATES.TRAINING);
    });
  }

  if (dom.btnCancelCalib) {
    dom.btnCancelCalib.addEventListener('click', () => {
      switchViewState(STATES.IDLE);
    });
  }

  // 五步校準控制按鈕監聽器
  if (dom.btnCalibConfirmStep) {
    dom.btnCalibConfirmStep.addEventListener('click', () => {
      startStep3sCountdown();
    });
  }
  if (dom.btnCalibNextStep) {
    dom.btnCalibNextStep.addEventListener('click', () => {
      advanceToNextCalibrationStepOrSummary();
    });
  }
  if (dom.btnCalibRetestStep) {
    dom.btnCalibRetestStep.addEventListener('click', () => {
      showToast(`🔄 重新採集第 ${AppState.calibration.currentStep} 步動作`);
      enterCalibrationStepWaiting(AppState.calibration.currentStep);
    });
  }
  if (dom.btnCalibPrevStep) {
    dom.btnCalibPrevStep.addEventListener('click', () => {
      if (AppState.calibration.retestSingleStepMode) {
        AppState.calibration.retestSingleStepMode = false;
        showCalibrationConfirmation();
      } else if (AppState.calibration.currentStep > 1) {
        enterCalibrationStepWaiting(AppState.calibration.currentStep - 1);
      }
    });
  }
  if (dom.btnCalibUseDefault) {
    dom.btnCalibUseDefault.addEventListener('click', () => {
      finalizeCurrentCalibrationStep(true);
    });
  }

  // 五步校準總結畫面按鈕
  if (dom.btnConfirmStart) {
    dom.btnConfirmStart.addEventListener('click', () => {
      saveCurrentCalibrationSettings();
      if (!isSelfPacedInteractiveMode()) {
        speakText("個人化基準已鎖定，現在開始呼吸訓練", true, 'system');
      }
      switchViewState(STATES.TRAINING);
    });
  }
  if (dom.btnRecalibrate) {
    dom.btnRecalibrate.addEventListener('click', () => {
      showToast("🔄 重新進行五步個人化基準校準");
      runCalibrationSequence(true);
    });
  }
  if (dom.btnAdjustSettings) {
    dom.btnAdjustSettings.addEventListener('click', () => {
      switchViewState(STATES.IDLE);
    });
  }

  // TRAINING 右上角「🔄 重校準」按鈕
  if (dom.btnTrainRecalibrate) {
    dom.btnTrainRecalibrate.addEventListener('click', () => {
      showToast("🔄 返回五步個人化基準校準畫面");
      switchViewState(STATES.CALIBRATING);
    });
  }

  if (dom.btnPauseTrain) {
    dom.btnPauseTrain.addEventListener('click', () => {
      if (!AppState.isPaused) {
        AppState.isPaused = true;
        AppState.pauseStartTime = performance.now();
        dom.btnPauseTrain.textContent = "▶️ 繼續訓練";
        showToast("⏸️ 訓練已暫停");
      } else {
        const pausedDuration = performance.now() - AppState.pauseStartTime;
        AppState.training.startTime += pausedDuration;
        AppState.training.phaseStartTime += pausedDuration;
        AppState.training.cycleStartTime += pausedDuration;
        AppState.training.lastFrameTime = performance.now();
        AppState.isPaused = false;
        dom.btnPauseTrain.textContent = "⏸️ 暫停訓練";
        showToast("▶️ 訓練繼續");
      }
    });
  }

  dom.btnStopEarly.addEventListener('click', () => {
    finalizeCurrentCycle(performance.now(), AppState.training.isSoftTransitioning, true);
    switchViewState(STATES.SUMMARY);
  });

  dom.btnRestart.addEventListener('click', () => {
    switchViewState(STATES.IDLE);
  });

  dom.btnExportCsv.addEventListener('click', exportDeidentifiedCSV);
  dom.btnSaveLocal.addEventListener('click', saveSessionToLocalStorage);

  dom.btnClearHistory.addEventListener('click', () => {
    try {
      localStorage.removeItem('soothebreath_history_v6');
      localStorage.removeItem('soothebreath_history_v4');
      localStorage.removeItem('breathguide_history_v3');
    } catch (e) {}
    loadAndRenderLocalHistory();
    showToast("🗑️ 已清空本機歷史紀錄");
  });

  dom.btnToggleDebug.addEventListener('click', () => {
    if (dom.debugDrawer.classList.contains('translate-x-full')) {
      openDebugDrawer();
    } else {
      closeDebugDrawer();
    }
  });

  dom.btnCloseDebug.addEventListener('click', closeDebugDrawer);
  if (dom.debugBackdrop) {
    dom.debugBackdrop.addEventListener('click', closeDebugDrawer);
  }

  // 調試面板閾值滑桿雙向同步
  if (dom.dbgRangeLarInMax) {
    dom.dbgRangeLarInMax.addEventListener('input', (e) => {
      THRESHOLDS.larInhaleMax = parseFloat(e.target.value);
      dom.dbgLblLarInMax.textContent = THRESHOLDS.larInhaleMax.toFixed(2);
    });
  }
  if (dom.dbgRangeJawInMax) {
    dom.dbgRangeJawInMax.addEventListener('input', (e) => {
      THRESHOLDS.jawOpenInhaleMax = parseFloat(e.target.value);
      dom.dbgLblJawInMax.textContent = THRESHOLDS.jawOpenInhaleMax.toFixed(2);
    });
  }
  if (dom.dbgRangeLarWideErr) {
    dom.dbgRangeLarWideErr.addEventListener('input', (e) => {
      THRESHOLDS.larExhaleWideErr = parseFloat(e.target.value);
      dom.dbgLblLarWideErr.textContent = THRESHOLDS.larExhaleWideErr.toFixed(2);
    });
  }
  if (dom.dbgRangeLarExMin) {
    dom.dbgRangeLarExMin.addEventListener('input', (e) => {
      THRESHOLDS.larExhaleMin = parseFloat(e.target.value);
      dom.dbgLblLarExMin.textContent = THRESHOLDS.larExhaleMin.toFixed(2);
    });
  }
  if (dom.dbgRangeLarExMax) {
    dom.dbgRangeLarExMax.addEventListener('input', (e) => {
      THRESHOLDS.larExhaleMax = parseFloat(e.target.value);
      dom.dbgLblLarExMax.textContent = THRESHOLDS.larExhaleMax.toFixed(2);
    });
  }
  if (dom.dbgRangePuckerMin) {
    dom.dbgRangePuckerMin.addEventListener('input', (e) => {
      THRESHOLDS.mouthPuckerMin = parseFloat(e.target.value);
      dom.dbgLblPuckerMin.textContent = THRESHOLDS.mouthPuckerMin.toFixed(2);
    });
  }
  if (dom.dbgRangeFunnelMin) {
    dom.dbgRangeFunnelMin.addEventListener('input', (e) => {
      THRESHOLDS.mouthFunnelMin = parseFloat(e.target.value);
      dom.dbgLblFunnelMin.textContent = THRESHOLDS.mouthFunnelMin.toFixed(2);
    });
  }
  if (dom.dbgRangeShoulderMax) {
    dom.dbgRangeShoulderMax.addEventListener('input', (e) => {
      THRESHOLDS.shoulderHikeWarn = parseFloat(e.target.value);
      dom.dbgLblShoulderMax.textContent = THRESHOLDS.shoulderHikeWarn.toFixed(2);
    });
  }
  if (dom.dbgRangeMwrTarget) {
    dom.dbgRangeMwrTarget.addEventListener('input', (e) => {
      THRESHOLDS.mwrExhaleTarget = parseFloat(e.target.value);
      THRESHOLDS.mwrExhaleHold = Math.min(0.95, Math.round((THRESHOLDS.mwrExhaleTarget + 0.03) * 100) / 100);
      dom.dbgLblMwrTarget.textContent = THRESHOLDS.mwrExhaleTarget.toFixed(2);
    });
  }
  if (dom.dbgRangeNoiInMax) {
    dom.dbgRangeNoiInMax.addEventListener('input', (e) => {
      THRESHOLDS.noiInhalePassMax = parseFloat(e.target.value);
      dom.dbgLblNoiInMax.textContent = `${Math.round(THRESHOLDS.noiInhalePassMax * 100)}%`;
    });
  }
  if (dom.dbgRangeOlarTarget) {
    dom.dbgRangeOlarTarget.addEventListener('input', (e) => {
      THRESHOLDS.olarRatioTarget = parseFloat(e.target.value);
      dom.dbgLblOlarTarget.textContent = `${THRESHOLDS.olarRatioTarget.toFixed(2)}x`;
    });
  }

  if (dom.btnResetThresholds) {
    dom.btnResetThresholds.addEventListener('click', () => {
      Object.assign(THRESHOLDS, DEFAULT_THRESHOLDS);
      syncThresholdsToDebugDrawer();
      showToast("🔄 已恢復預設推薦閾值");
    });
  }

  dom.btnModalClose.addEventListener('click', () => {
    dom.modalError.classList.add('hidden');
    switchViewState(STATES.IDLE);
  });

  dom.btnModalRetry.addEventListener('click', () => {
    dom.modalError.classList.add('hidden');
    AppState.isDemoMode = false;
    switchViewState(STATES.CALIBRATING);
  });

  if (dom.btnModalDemo) {
    dom.btnModalDemo.addEventListener('click', () => {
      dom.modalError.classList.add('hidden');
      AppState.isDemoMode = true;
      computeAndSyncDynamicThresholds();
      showToast("🧪 已切換至免鏡頭模擬訓練模式，直接進入訓練頁面");
      switchViewState(STATES.TRAINING);
    });
  }
}
