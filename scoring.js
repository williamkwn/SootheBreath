/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — scoring.js
 * 雙軌評分（全程時間加權 + 近 3 週期滾動掌握度）、熱身期免扣分、階段對齊警示排程與節奏同步率引擎
 *
 * v10.2 核心升級：
 * 1. P0-4 熱身期免扣分：開局熱身緩衝期 (INITIAL_GRACE_SECONDS = 6.0s) 不計入全程分數分母，避免初學適應期拖死全場評級。
 * 2. P1-6 雙軌分數顯示：同步維護全程累計時間加權百分比 (pctInhale/pctExhale/pctShoulder) 與近 3 週期滾動掌握度 (pct*Recent)，
 *    讓病人在改正動作後 1–2 次呼吸內即見卡片轉綠，強化正增強學習效果。
 * 3. P0-2 階段對齊（Phase-Aware）三層警示：吸氣階段只優先糾正吸氣/沉肩，呼氣階段只優先糾正呼氣/沉肩；
 *    若另一階段仍在排程中則以溫和預告 (ANTICIPATORY) 呈現，徹底消除跨階段矛盾指令。
 * 4. P1-5 & P2-9：整合慢半拍同步延遲 (PHASE_LAG) 與本機麥克風氣流靜音 (SILENT_AIRFLOW) 專屬教學回饋。
 */

import {
  PHASES,
  INITIAL_GRACE_SECONDS,
  PASSING_SCORE_PCT,
  REALTIME_ERROR_BANNER_SEC,
  clampVal,
  AppState,
  isSelfPacedInteractiveMode
} from './state.js';

export const FRAME_VALID_SCORE_THRESHOLD = 0.70;
export const PHASE_FAIL_ERROR_RATIO = 0.35;
export const ALERT_TRIGGER_FAILS = 2;
export const ALERT_UNLOCK_PASSES = 2;
export const ROLLING_RECENT_PHASES = 3;
export const SILENT_AIRFLOW_WARN_SEC = 1.50;

export function resetScoringState() {
  const train = AppState.training;
  train.totalInhaleFrames = 0;
  train.validInhaleFrames = 0;
  train.totalExhaleFrames = 0;
  train.validPlbExhaleFrames = 0;
  train.totalShoulderFrames = 0;
  train.validShoulderFrames = 0;

  train.totalInhaleTimeSec = 0;
  train.validInhaleTimeSec = 0;
  train.totalExhaleTimeSec = 0;
  train.validPlbExhaleTimeSec = 0;
  train.totalShoulderTimeSec = 0;
  train.validShoulderTimeSec = 0;

  train.pctInhale = null;
  train.pctExhale = null;
  train.pctShoulder = null;
  train.pctRr = null;

  train.pctInhaleRecent = null;
  train.pctExhaleRecent = null;
  train.pctShoulderRecent = null;

  train.recentPhaseScores = {
    inhale: [],
    exhale: [],
    shoulder: []
  };

  train.validCompletedCycles = 0;
  train.lastInhalePhasePassed = true;
  train.lastExhalePhasePassed = true;

  train.phaseAccum = {
    inhale: { totalTime: 0, errorTime: 0, validTime: 0 },
    exhale: { totalTime: 0, errorTime: 0, validTime: 0 },
    shoulder: { totalTime: 0, errorTime: 0, validTime: 0 }
  };

  train.realtimeErrorSec = {
    inhale: 0,
    exhale: 0,
    shoulder: 0
  };

  train.errorTypeCounts = {
    prematurePucker: 0,
    mouthOpen: 0,
    tightSeal: 0,
    wideOpen: 0,
    notNarrowed: 0,
    phaseLag: 0,
    shoulderHike: 0,
    silentAirflow: 0
  };

  train.recentInhaleLatencies = [];
  train.recentExhaleLatencies = [];
  train.allExhaleLatencies = [];
  train.lastExhaleOnsetLatency = 0;
  train.isPhaseLagged = false;
  train.phaseFirstValidTs = 0;

  train.alertSchedule = {
    inhale: {
      key: 'inhale',
      label: '合口吸氣',
      consecutiveFails: 0,
      consecutivePasses: 0,
      inAlertSchedule: false,
      unlockedWhileLowPct: false,
      lastPhaseResult: 'PASS',
      order: 2
    },
    exhale: {
      key: 'exhale',
      label: '噘唇呼氣',
      consecutiveFails: 0,
      consecutivePasses: 0,
      inAlertSchedule: false,
      unlockedWhileLowPct: false,
      lastPhaseResult: 'PASS',
      order: 3
    },
    shoulder: {
      key: 'shoulder',
      label: '沉肩放鬆',
      consecutiveFails: 0,
      consecutivePasses: 0,
      inAlertSchedule: false,
      unlockedWhileLowPct: false,
      lastPhaseResult: 'PASS',
      order: 1
    }
  };

  AppState.feedback.latchedModule = null;
}

function computeRollingPct(metricKey) {
  const train = AppState.training;
  const hist = (train.recentPhaseScores && train.recentPhaseScores[metricKey]) || [];
  const cur = (train.phaseAccum && train.phaseAccum[metricKey]) || { totalTime: 0, validTime: 0 };

  let sumValid = cur.validTime || 0;
  let sumTotal = cur.totalTime || 0;
  for (let i = 0; i < hist.length; i++) {
    sumValid += hist[i].validTime;
    sumTotal += hist[i].totalTime;
  }
  if (sumTotal < 0.05) return null;
  return clampVal(Math.round((sumValid / sumTotal) * 100), 0, 100);
}

/**
 * 逐幀累加全程時間加權分數與近 3 週期滾動掌握度
 * P0-4: 開局熱身緩衝期 (isWarmup = true) 不寫入全程分母與幀數統計，避免熱身未適應永久拉低評級
 */
export function accumulateFrameScore(
  phase,
  dt,
  inhaleScore,
  exhaleScore,
  shoulderScore,
  isShoulderRelaxed,
  isInGracePeriod = false
) {
  const train = AppState.training;
  if (!train.phaseAccum || !train.alertSchedule) {
    resetScoringState();
  }
  if (!train.realtimeErrorSec) {
    train.realtimeErrorSec = { inhale: 0, exhale: 0, shoulder: 0 };
  }

  const isWarmup = (train.elapsedSeconds < INITIAL_GRACE_SECONDS) || Boolean(train.isWarmingUp);
  const m = AppState.currentMetrics;

  // 熱身期僅更新 tInActual / tExActual 供 70% 過渡與即時互動，不寫入評分統計分母
  if (isWarmup) {
    if (phase === PHASES.INHALE && inhaleScore >= FRAME_VALID_SCORE_THRESHOLD && isShoulderRelaxed) {
      train.tInActual += inhaleScore * dt;
    } else if (phase === PHASES.EXHALE && exhaleScore >= FRAME_VALID_SCORE_THRESHOLD) {
      train.tExActual += exhaleScore * dt;
    }
    return;
  }

  // 1. 沉肩放鬆 (Shoulder)
  train.totalShoulderFrames++;
  train.totalShoulderTimeSec += dt;
  const isShoulderValid = isShoulderRelaxed && (shoulderScore >= FRAME_VALID_SCORE_THRESHOLD);
  const shValidDt = isShoulderValid ? (shoulderScore * dt) : 0;
  train.validShoulderTimeSec += shValidDt;

  if (isShoulderValid) {
    train.validShoulderFrames++;
    train.realtimeErrorSec.shoulder = 0;
  } else {
    train.realtimeErrorSec.shoulder += dt;
    train.errorTypeCounts.shoulderHike += dt;
    if (train.alertSchedule.shoulder) {
      train.alertSchedule.shoulder.unlockedWhileLowPct = false;
    }
  }

  train.phaseAccum.shoulder.totalTime += dt;
  train.phaseAccum.shoulder.validTime += shValidDt;
  if (!isShoulderValid) {
    train.phaseAccum.shoulder.errorTime += dt;
  }

  train.pctShoulder = clampVal(
    Math.round((train.validShoulderTimeSec / Math.max(0.001, train.totalShoulderTimeSec)) * 100),
    0,
    100
  );
  train.pctShoulderRecent = computeRollingPct('shoulder') ?? train.pctShoulder;

  // 2. 吸氣階段 (Inhale) 或 呼氣階段 (Exhale)
  if (phase === PHASES.INHALE) {
    train.realtimeErrorSec.exhale = 0;
    train.totalInhaleFrames++;
    train.totalInhaleTimeSec += dt;
    const isInhaleValid = inhaleScore >= FRAME_VALID_SCORE_THRESHOLD;
    const inValidDt = isInhaleValid ? (inhaleScore * dt) : 0;
    train.validInhaleTimeSec += inValidDt;

    if (isInhaleValid) {
      train.validInhaleFrames++;
      if (isShoulderRelaxed) {
        train.tInActual += inValidDt;
      }
      if (!isInGracePeriod) {
        train.realtimeErrorSec.inhale = 0;
      }
    } else {
      train.realtimeErrorSec.inhale += dt;
      if (m.inhaleErrorType === 'PREMATURE_PUCKER') {
        train.errorTypeCounts.prematurePucker += dt;
      } else {
        train.errorTypeCounts.mouthOpen += dt;
      }
      if (train.alertSchedule.inhale) {
        train.alertSchedule.inhale.unlockedWhileLowPct = false;
      }
    }

    if (!isInGracePeriod || !isInhaleValid) {
      train.phaseAccum.inhale.totalTime += dt;
      train.phaseAccum.inhale.validTime += inValidDt;
      if (!isInhaleValid) {
        train.phaseAccum.inhale.errorTime += dt;
      }
    }

    train.pctInhale = clampVal(
      Math.round((train.validInhaleTimeSec / Math.max(0.001, train.totalInhaleTimeSec)) * 100),
      0,
      100
    );
    train.pctInhaleRecent = computeRollingPct('inhale') ?? train.pctInhale;
  } else {
    train.realtimeErrorSec.inhale = 0;
    train.totalExhaleFrames++;
    train.totalExhaleTimeSec += dt;
    const isExhaleValid = exhaleScore >= FRAME_VALID_SCORE_THRESHOLD;
    const exValidDt = isExhaleValid ? (exhaleScore * dt) : 0;
    train.validPlbExhaleTimeSec += exValidDt;

    if (isExhaleValid) {
      train.validPlbExhaleFrames++;
      train.tExActual += exValidDt;
      if (!isInGracePeriod) {
        train.realtimeErrorSec.exhale = 0;
      }
    } else {
      train.realtimeErrorSec.exhale += dt;
      if (m.exhaleErrorType === 'WIDE_OPEN') {
        train.errorTypeCounts.wideOpen += dt;
      } else {
        train.errorTypeCounts.notNarrowed += dt;
      }
      if (train.alertSchedule.exhale) {
        train.alertSchedule.exhale.unlockedWhileLowPct = false;
      }
    }

    if (!isInGracePeriod || !isExhaleValid) {
      train.phaseAccum.exhale.totalTime += dt;
      train.phaseAccum.exhale.validTime += exValidDt;
      if (!isExhaleValid) {
        train.phaseAccum.exhale.errorTime += dt;
      }
    }

    train.pctExhale = clampVal(
      Math.round((train.validPlbExhaleTimeSec / Math.max(0.001, train.totalExhaleTimeSec)) * 100),
      0,
      100
    );
    train.pctExhaleRecent = computeRollingPct('exhale') ?? train.pctExhale;
  }

  // P0-4: 節奏同步率 (Pacing Sync %) — 結合已完成有效週期與當前實時同步表現，0% 努力必得 0%，70% 柔性過渡獲 100% 認可
  updatePacingSyncPct();
}

export function updatePacingSyncPct() {
  const train = AppState.training;
  const totalIn = train.totalInhaleTimeSec || 0;
  const totalEx = train.totalExhaleTimeSec || 0;
  if (totalIn + totalEx < 0.1) {
    train.pctRr = null;
    return;
  }

  const completed = train.cyclesHistory || [];
  if (completed.length > 0) {
    let sumSync = 0;
    for (let i = 0; i < completed.length; i++) {
      sumSync += (typeof completed[i].cycleSyncScore === 'number' ? completed[i].cycleSyncScore : 0);
    }
    train.pctRr = clampVal(Math.round(sumSync / completed.length), 0, 100);
  } else {
    const validSum = (train.validInhaleTimeSec || 0) + (train.validPlbExhaleTimeSec || 0);
    train.pctRr = clampVal(Math.round((validSum / Math.max(0.001, totalIn + totalEx)) * 100), 0, 100);
  }
}

export function evaluateMetricPhaseResult(metricKey, phaseTotalTime, phaseErrorTime, isWarmupBuffer = false, phaseValidTime = null) {
  const train = AppState.training;
  if (!train.alertSchedule || !train.alertSchedule[metricKey]) return null;

  const entry = train.alertSchedule[metricKey];
  if (phaseTotalTime <= 0.05) return entry;

  const errorRatio = phaseErrorTime / phaseTotalTime;
  const isPhaseFail = errorRatio >= PHASE_FAIL_ERROR_RATIO;

  if (isWarmupBuffer) {
    entry.lastPhaseResult = isPhaseFail ? 'WARMUP_FAIL_IGNORED' : 'WARMUP_PASS';
    return entry;
  }

  // 記錄入近 3 週期滾動歷史 (P1-6)
  if (train.recentPhaseScores && train.recentPhaseScores[metricKey]) {
    const validT = typeof phaseValidTime === 'number' ? phaseValidTime : Math.max(0, phaseTotalTime - phaseErrorTime);
    train.recentPhaseScores[metricKey].push({ totalTime: phaseTotalTime, validTime: validT });
    if (train.recentPhaseScores[metricKey].length > ROLLING_RECENT_PHASES) {
      train.recentPhaseScores[metricKey].shift();
    }
  }

  if (isPhaseFail) {
    entry.consecutiveFails += 1;
    entry.consecutivePasses = 0;
    entry.unlockedWhileLowPct = false;
    entry.lastPhaseResult = 'FAIL';
    if (entry.consecutiveFails >= ALERT_TRIGGER_FAILS) {
      entry.inAlertSchedule = true;
    }
  } else {
    entry.lastPhaseResult = 'PASS';
    entry.consecutivePasses = (entry.consecutivePasses || 0) + 1;
    if (entry.inAlertSchedule || entry.consecutiveFails > 0) {
      if (entry.consecutivePasses >= ALERT_UNLOCK_PASSES) {
        entry.consecutiveFails = 0;
        entry.consecutivePasses = 0;
        entry.inAlertSchedule = false;
        entry.unlockedWhileLowPct = true;
      }
    } else if (entry.consecutivePasses >= ALERT_UNLOCK_PASSES) {
      entry.unlockedWhileLowPct = true;
    }
  }

  return entry;
}

export function evaluateCompletedPhase(finishedPhase, elapsedSeconds = AppState.training.elapsedSeconds, onsetLatencySec = null) {
  const train = AppState.training;
  if (!train.phaseAccum || !train.alertSchedule) return;

  const isWarmup = elapsedSeconds < INITIAL_GRACE_SECONDS;

  if (finishedPhase === PHASES.INHALE) {
    const res = evaluateMetricPhaseResult(
      'inhale',
      train.phaseAccum.inhale.totalTime,
      train.phaseAccum.inhale.errorTime,
      isWarmup,
      train.phaseAccum.inhale.validTime
    );
    if (!isWarmup && res) {
      train.lastInhalePhasePassed = (res.lastPhaseResult === 'PASS');
    }
    train.phaseAccum.inhale = { totalTime: 0, errorTime: 0, validTime: 0 };

    if (train.phaseAccum.shoulder.totalTime > 0.2 &&
        (train.phaseAccum.shoulder.errorTime / train.phaseAccum.shoulder.totalTime) >= PHASE_FAIL_ERROR_RATIO) {
      evaluateMetricPhaseResult(
        'shoulder',
        train.phaseAccum.shoulder.totalTime,
        train.phaseAccum.shoulder.errorTime,
        isWarmup,
        train.phaseAccum.shoulder.validTime
      );
      train.phaseAccum.shoulder = { totalTime: 0, errorTime: 0, validTime: 0 };
    }
  } else if (finishedPhase === PHASES.EXHALE) {
    const res = evaluateMetricPhaseResult(
      'exhale',
      train.phaseAccum.exhale.totalTime,
      train.phaseAccum.exhale.errorTime,
      isWarmup,
      train.phaseAccum.exhale.validTime
    );
    if (!isWarmup && res) {
      train.lastExhalePhasePassed = (res.lastPhaseResult === 'PASS');
      // v10.2 P1-5: 慢半拍同步延遲偵測（v10.4: 自主節奏互動模式無系統提示口令，停用慢半拍偵測）
      if (isSelfPacedInteractiveMode()) {
        train.isPhaseLagged = false;
      } else if (typeof onsetLatencySec === 'number' && train.phaseAccum.exhale.validTime >= 0.80) {
        train.lastExhaleOnsetLatency = onsetLatencySec;
        train.recentExhaleLatencies.push(onsetLatencySec);
        if (train.recentExhaleLatencies.length > 3) train.recentExhaleLatencies.shift();
        train.allExhaleLatencies.push(onsetLatencySec);
        if (train.recentExhaleLatencies.length >= 2) {
          const avgLat = train.recentExhaleLatencies.reduce((a, b) => a + b, 0) / train.recentExhaleLatencies.length;
          train.isPhaseLagged = avgLat > 0.80;
          if (train.isPhaseLagged) {
            train.errorTypeCounts.phaseLag = (train.errorTypeCounts.phaseLag || 0) + 1;
          }
        }
      } else if (train.phaseAccum.exhale.validTime < 0.40) {
        train.isPhaseLagged = false;
      }
    }
    train.phaseAccum.exhale = { totalTime: 0, errorTime: 0, validTime: 0 };

    evaluateMetricPhaseResult(
      'shoulder',
      train.phaseAccum.shoulder.totalTime,
      train.phaseAccum.shoulder.errorTime,
      isWarmup,
      train.phaseAccum.shoulder.validTime
    );
    train.phaseAccum.shoulder = { totalTime: 0, errorTime: 0, validTime: 0 };
  }
}

/**
 * P0-2 階段對齊（Phase-Aware）三層優先警示排程 + P1-5 慢半拍 + P2-9 氣流靜音提示
 */
export function getHighestPriorityAlert() {
  const train = AppState.training;
  const m = AppState.currentMetrics;
  if (!train.alertSchedule) return null;

  const activePhaseKey = train.currentPhase === PHASES.INHALE ? 'inhale' : 'exhale';
  const oppositePhaseKey = train.currentPhase === PHASES.INHALE ? 'exhale' : 'inhale';

  // 優先使用近 3 週期滾動掌握度，反映最新進步
  const pctMap = {
    inhale: train.pctInhaleRecent ?? train.pctInhale ?? 100,
    exhale: train.pctExhaleRecent ?? train.pctExhale ?? 100,
    shoulder: train.pctShoulderRecent ?? train.pctShoulder ?? 100
  };

  const allowedKeys = ['shoulder', activePhaseKey];

  // Tier 1: 當前階段或沉肩之連續失敗排程
  const activeAlerts = allowedKeys
    .map(k => train.alertSchedule[k])
    .filter(item => item && item.inAlertSchedule && item.consecutiveFails >= ALERT_TRIGGER_FAILS)
    .map(item => ({
      ...item,
      pct: pctMap[item.key] ?? 100,
      reason: 'SCHEDULE'
    }));

  if (activeAlerts.length > 0) {
    activeAlerts.sort((a, b) => {
      if (b.consecutiveFails !== a.consecutiveFails) return b.consecutiveFails - a.consecutiveFails;
      if (a.pct !== b.pct) return a.pct - b.pct;
      return a.order - b.order;
    });
    const topAlert = activeAlerts[0];
    AppState.feedback.latchedModule = topAlert.key;
    return topAlert;
  }

  // Tier 2: 當前階段實時連續錯誤動作 (>= 0.90s)
  const rtErr = train.realtimeErrorSec || { inhale: 0, exhale: 0, shoulder: 0 };
  if (rtErr.shoulder >= REALTIME_ERROR_BANNER_SEC) {
    const item = train.alertSchedule.shoulder;
    AppState.feedback.latchedModule = 'shoulder';
    return {
      ...item,
      consecutiveFails: Math.max(1, item.consecutiveFails),
      pct: pctMap.shoulder,
      reason: 'REALTIME'
    };
  }
  if (rtErr[activePhaseKey] >= REALTIME_ERROR_BANNER_SEC) {
    const item = train.alertSchedule[activePhaseKey];
    AppState.feedback.latchedModule = activePhaseKey;
    return {
      ...item,
      consecutiveFails: Math.max(1, item.consecutiveFails),
      pct: pctMap[activePhaseKey],
      reason: 'REALTIME'
    };
  }

  // P2-9: 本機麥克風氣流靜音提示 (呼氣嘴型合格但持續 >= 1.5s 無氣流聲)
  if (train.currentPhase === PHASES.EXHALE &&
      AppState.micAirflowEnabled &&
      (m.exhaleSilentAirflowSec || 0) >= SILENT_AIRFLOW_WARN_SEC) {
    AppState.feedback.latchedModule = 'exhale';
    return {
      ...train.alertSchedule.exhale,
      pct: pctMap.exhale,
      reason: 'SILENT_AIRFLOW'
    };
  }

  // P1-5: 慢半拍同步延遲專屬提示 (v10.4: 僅於節奏引導模式啟用)
  if (!isSelfPacedInteractiveMode() && train.currentPhase === PHASES.EXHALE && train.isPhaseLagged) {
    AppState.feedback.latchedModule = 'exhale';
    return {
      ...train.alertSchedule.exhale,
      pct: pctMap.exhale,
      reason: 'PHASE_LAG'
    };
  }

  // Tier 3: 當前階段或沉肩之近 3 週期百分比 < 80% 且尚未連續 2 次合格解鎖
  const lowPctAlerts = allowedKeys
    .map(k => train.alertSchedule[k])
    .filter(item => item && (pctMap[item.key] ?? 100) < PASSING_SCORE_PCT && !item.unlockedWhileLowPct)
    .map(item => ({
      ...item,
      consecutiveFails: Math.max(1, item.consecutiveFails),
      pct: pctMap[item.key] ?? 100,
      reason: 'LOW_PCT'
    }));

  if (lowPctAlerts.length > 0) {
    lowPctAlerts.sort((a, b) => {
      if (a.pct !== b.pct) return a.pct - b.pct;
      return a.order - b.order;
    });
    const topLow = lowPctAlerts[0];
    AppState.feedback.latchedModule = topLow.key;
    return topLow;
  }

  // 溫和跨階段預告：若當前階段無誤，但另一階段仍在排程中，顯示不矛盾的「預備」提示
  const oppItem = train.alertSchedule[oppositePhaseKey];
  if (oppItem && (oppItem.inAlertSchedule || ((pctMap[oppositePhaseKey] ?? 100) < PASSING_SCORE_PCT && !oppItem.unlockedWhileLowPct))) {
    AppState.feedback.latchedModule = oppositePhaseKey;
    return {
      ...oppItem,
      pct: pctMap[oppositePhaseKey] ?? 100,
      reason: 'ANTICIPATORY'
    };
  }

  AppState.feedback.latchedModule = null;
  return null;
}
