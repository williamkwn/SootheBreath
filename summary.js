/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — summary.js
 * 訓練總結報告生成（統一時間加權口徑 + 教學處方建議）、自動儲存本次校準設定、去識別化 CSV 匯出與本機歷史紀錄
 *
 * v10.2 核心升級：
 * 1. P0-4 統一計分口徑：改用與實時頁完全一致之時間加權百分比 (validTimeSec / totalTimeSec)，無有效數據時顯示 "--" 而非硬編碼 92%–96%。
 * 2. P2-10 總結頁教學處方 (Actionable Summary)：根據本次訓練錯誤類型統計與起步反應延遲，自動輸出 1 條最優先的「下次練習重點」（不含調慢 BPM 建議）。
 */

import { THRESHOLDS, AppState, isSelfPacedInteractiveMode } from './state.js';
import { dom, showToast } from './dom.js';
import { speakText } from './tts.js';
import { saveCurrentCalibrationSettings } from './calibration.js';

function calcTimeWeightedPct(validSec, totalSec) {
  if (!totalSec || totalSec < 0.1) return null;
  return Math.min(100, Math.max(0, Math.round((validSec / totalSec) * 100)));
}

export function buildActionableCoachingPrescription(inhaleAcc, plbAcc, shoulderAcc) {
  const train = AppState.training;
  const isSelfPaced = isSelfPacedInteractiveMode();
  const errs = train.errorTypeCounts || {};
  const latencies = train.allExhaleLatencies || [];
  const avgExhaleLatency = latencies.length > 0
    ? latencies.reduce((a, b) => a + b, 0) / latencies.length
    : 0;

  if (inhaleAcc === null && plbAcc === null && shoulderAcc === null) {
    return "本次訓練時間較短（未完成開局熱身期），建議下次至少完成 30 秒以上練習以取得完整動作分析。";
  }

  const allPass = (inhaleAcc === null || inhaleAcc >= 80) &&
                  (plbAcc === null || plbAcc >= 80) &&
                  (shoulderAcc === null || shoulderAcc >= 80);

  if (allPass && (isSelfPaced || avgExhaleLatency <= 0.85)) {
    return isSelfPaced
      ? "🌟 本次自主節奏練習中，合口鼻吸、噘唇慢呼與沉肩放鬆均達標！下次可繼續按個人舒適步調保持穩定呼吸品質。"
      : "🌟 本次合口鼻吸、噘唇慢呼與沉肩放鬆均達標！下次練習可保持現有節奏與放鬆幅度，持續鞏固肌肉記憶。";
  }

  // 找出最主要單一優先改善重點（嚴格不建議調慢 BPM；v10.4 自主節奏模式排除 prematurePucker 與 phaseLag）
  const candidates = [
    { key: 'shoulderHike', sec: errs.shoulderHike || 0, active: shoulderAcc !== null && shoulderAcc < 80 },
    { key: 'prematurePucker', sec: errs.prematurePucker || 0, active: !isSelfPaced && inhaleAcc !== null && inhaleAcc < 80 },
    { key: 'mouthOpen', sec: errs.mouthOpen || 0, active: inhaleAcc !== null && inhaleAcc < 80 },
    { key: 'wideOpen', sec: errs.wideOpen || 0, active: plbAcc !== null && plbAcc < 80 },
    { key: 'notNarrowed', sec: errs.notNarrowed || 0, active: plbAcc !== null && plbAcc < 80 },
    { key: 'silentAirflow', sec: errs.silentAirflow || 0, active: (errs.silentAirflow || 0) >= 2.0 },
    { key: 'phaseLag', sec: (errs.phaseLag || 0) * 1.5, active: !isSelfPaced && avgExhaleLatency > 0.80 }
  ].filter(c => c.active);

  candidates.sort((a, b) => b.sec - a.sec);
  const top = candidates[0];

  if (!top) {
    return "👍 整體表現良好！下次練習時請多留意跟緊吸氣與呼氣切換節奏，讓呼吸更平順自然。";
  }

  switch (top.key) {
    case 'shoulderHike':
      return "🧘 下次重點【沉肩放鬆】：偵測到吸氣或呼氣時有輕微聳肩代償，練習時可先垂低雙肩並將雙手輕放大腿，專注由腹部平穩吸氣。";
    case 'prematurePucker':
      return "👃 下次重點【吸氣勿預早噘唇】：偵測到吸氣時嘴唇已提早嘟起，請於吸氣時保持嘴唇自然放鬆輕合，等「呼氣」口令響起才收窄噘唇。";
    case 'mouthOpen':
      return "👃 下次重點【閉口鼻吸】：吸氣階段有張口吸氣情況，下次請先輕合雙唇，專注用鼻慢慢吸氣。";
    case 'wideOpen':
      return "🕯️ 下次重點【收細嘴角】：呼氣時嘴巴張得偏大，下次請將左右嘴角向中間輕輕收窄成吹口哨狀，讓呼氣更均勻緩慢。";
    case 'notNarrowed':
      return "🕯️ 下次重點【加強噘唇收窄】：呼氣時嘴角收窄幅度較淺，下次請把嘴唇向前微微圓起並收窄嘴角，穩定吹氣至階段結束。";
    case 'silentAirflow':
      return "💨 下次重點【保持真實吹氣】：嘴型擺位正確，但氣流偵測偏弱，下次請配合嘴型真正均勻吹出氣流，避免憋氣。";
    case 'phaseLag':
      return `⏱️ 下次重點【提早少少起步】：你的噘唇嘴型做得不錯，但平均呼氣起步慢了 ${avgExhaleLatency.toFixed(1)} 秒；下次聽到「呼氣」口令時可提早少少準備噘唇，同步度會更理想。`;
    default:
      return "🎯 下次練習請保持雙肩放鬆，吸氣輕合雙唇、呼氣穩定噘唇慢吹。";
  }
}

export function renderSummaryReport() {
  saveCurrentCalibrationSettings();

  const train = AppState.training;
  const isSelfPaced = isSelfPacedInteractiveMode();
  const totalSecs = Math.max(1, Math.round(train.elapsedSeconds));
  const completedCycles = train.cyclesHistory.length;

  const meanRR = completedCycles > 0
    ? (train.cyclesHistory.reduce((acc, c) => acc + (c.cycleRR || AppState.targetBpm), 0) / completedCycles).toFixed(1)
    : (isSelfPaced ? '--' : train.avgRR.toFixed(1));

  let sumIe = 0;
  let validIeCount = 0;
  train.cyclesHistory.forEach(c => {
    if (c.tInActual >= 0.4 && c.tExActual >= 0.4) {
      sumIe += c.achievedIe;
      validIeCount++;
    }
  });
  const meanIe = validIeCount > 0 ? (sumIe / validIeCount).toFixed(1) : '--';

  // P0-4: 統一採用時間加權百分比，與實時頁口徑 100% 一致
  const inhaleAcc = calcTimeWeightedPct(train.validInhaleTimeSec, train.totalInhaleTimeSec);
  const plbAcc = calcTimeWeightedPct(train.validPlbExhaleTimeSec, train.totalExhaleTimeSec);
  const shoulderAcc = calcTimeWeightedPct(train.validShoulderTimeSec, train.totalShoulderTimeSec);

  let gradeText = "資料不足";
  if (inhaleAcc !== null || plbAcc !== null || shoulderAcc !== null) {
    const scores = [inhaleAcc, plbAcc, shoulderAcc].filter(v => v !== null);
    const minScore = Math.min(...scores);
    if (minScore < 70) {
      gradeText = "需加強練習 (C)";
    } else if (minScore < 80) {
      gradeText = "良好 (B)";
    } else {
      gradeText = "優秀 (A)";
    }
  }

  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  const inhaleLabel = inhaleAcc !== null ? `${inhaleAcc}%` : '--';
  const plbLabel = plbAcc !== null ? `${plbAcc}%` : '--';
  const shoulderLabel = shoulderAcc !== null ? `${shoulderAcc}%` : '--';

  if (dom.sumCycles) dom.sumCycles.textContent = `${completedCycles} 週期`;
  if (dom.sumDuration) dom.sumDuration.textContent = `總時間 ${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} · 合口吸氣 ${inhaleLabel}`;
  if (dom.sumRr) dom.sumRr.textContent = meanRR;
  if (dom.sumIe) dom.sumIe.textContent = meanIe === '--' ? '--' : `1 : ${meanIe}`;
  if (dom.sumPlbAcc) dom.sumPlbAcc.textContent = plbLabel;
  if (dom.sumShoulderAcc) dom.sumShoulderAcc.textContent = shoulderLabel;
  if (dom.sumGrade) dom.sumGrade.textContent = gradeText;

  // P2-10: 渲染總結頁教學處方
  const coachingText = buildActionableCoachingPrescription(inhaleAcc, plbAcc, shoulderAcc);
  if (dom.sumCoachingText) {
    dom.sumCoachingText.textContent = coachingText;
  }

  if (!isSelfPaced) {
    speakText(`訓練完成，你共完成了${completedCycles}次呼吸週期，評級為${gradeText}`, true, 'system');
  }
  loadAndRenderLocalHistory();
}

export function exportDeidentifiedCSV() {
  const train = AppState.training;
  const cal = AppState.calibration;
  const isSelfPaced = isSelfPacedInteractiveMode();
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 8);
  const meanRR = dom.sumRr ? dom.sumRr.textContent : (isSelfPaced && train.cyclesHistory.length === 0 ? '--' : train.avgRR.toFixed(1));
  const inhaleAcc = calcTimeWeightedPct(train.validInhaleTimeSec, train.totalInhaleTimeSec);
  const plbAcc = calcTimeWeightedPct(train.validPlbExhaleTimeSec, train.totalExhaleTimeSec);
  const shoulderAcc = calcTimeWeightedPct(train.validShoulderTimeSec, train.totalShoulderTimeSec);
  const latencies = train.allExhaleLatencies || [];
  const avgLat = latencies.length > 0 ? (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2) : '0.00';

  let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
  csvContent += "=== 舒呼(SootheBreath) 呼吸復康訓練 (v10.4) — 匿名臨床數據報表 ===\n";
  csvContent += `訓練模式,${isSelfPaced ? '自主節奏互動模式 (Self-Paced Interactive)' : '節奏引導模式 (Guided Pacer)'}\n`;
  csvContent += `訓練日期,${dateStr}\n`;
  csvContent += `訓練時間,${timeStr}\n`;
  csvContent += `總訓練秒數,${Math.round(train.elapsedSeconds)}\n`;
  csvContent += `完成循環總數,${train.cyclesHistory.length}\n`;
  csvContent += `設定目標呼吸頻率(BPM),${isSelfPaced ? '自主節奏(無預設)' : AppState.targetBpm}\n`;
  csvContent += `實測平均呼吸頻率(次/分),${meanRR}\n`;
  csvContent += `設定目標吸呼比,${isSelfPaced ? '自主節奏(無預設)' : '1:' + AppState.ieRatio}\n`;
  csvContent += `全程合口吸氣達標率(時間加權%),${inhaleAcc !== null ? inhaleAcc + '%' : '--'}\n`;
  csvContent += `全程噘唇呼氣達標率(時間加權%),${plbAcc !== null ? plbAcc + '%' : '--'}\n`;
  csvContent += `全程沉肩放鬆達標率(時間加權%),${shoulderAcc !== null ? shoulderAcc + '%' : '--'}\n`;
  csvContent += `節奏同步率(%),${isSelfPaced ? 'N/A(自主節奏)' : (train.pctRr !== null ? train.pctRr + '%' : '--')}\n`;
  csvContent += `平均呼氣起步反應延遲(秒),${isSelfPaced ? 'N/A(自主節奏)' : avgLat}\n\n`;

  csvContent += "=== 五步個人化基準校準與動態閾值 ===\n";
  csvContent += `Step1_閉嘴_LAR_closed,${cal.LAR_closed.toFixed(3)},jawOpen_closed,${cal.jawOpen_closed.toFixed(3)},D_eye,${cal.D_eye.toFixed(3)}\n`;
  csvContent += `Step2_張大口_LAR_open,${cal.LAR_open.toFixed(3)},jawOpen_open,${cal.jawOpen_open.toFixed(3)}\n`;
  csvContent += `Step3_噘唇_LAR_plb,${cal.LAR_plb.toFixed(3)},MWR_plb,${(cal.MWR_plb ?? 0.83).toFixed(3)},mouthPucker_plb,${cal.mouthPucker_plb.toFixed(2)}\n`;
  csvContent += `Step4_縮膊頭_Dist_shrug,${cal.Dist_shrug.toFixed(3)},Step5_放鬆膊頭_Dist_relax,${cal.Dist_relax.toFixed(3)},yShoulderBase,${cal.yShoulderBase.toFixed(3)}\n`;
  csvContent += `動態閾值_noiInhalePassMax,${THRESHOLDS.noiInhalePassMax.toFixed(2)},mwrExhaleTarget,${THRESHOLDS.mwrExhaleTarget.toFixed(2)},olarRatioTarget,${THRESHOLDS.olarRatioTarget.toFixed(2)},shoulderHikeWarn,${THRESHOLDS.shoulderHikeWarn.toFixed(2)}\n\n`;

  csvContent += "週期序號,實測有效吸氣時間(秒),實測噘唇呼氣時間(秒),實測I:E吸呼比,呼氣70%柔性過渡完成,單次週期同步分,單次週期呼吸頻率(次/分),累計平均呼吸頻率(次/分)\n";
  train.cyclesHistory.forEach(c => {
    const cRR = c.cycleRR ? c.cycleRR.toFixed(1) : AppState.targetBpm.toFixed(1);
    const aRR = c.avgRR ? c.avgRR.toFixed(1) : meanRR;
    const softFlag = c.softTransitionCompleted ? '是' : '否';
    const syncPct = typeof c.cycleSyncScore === 'number' ? `${Math.round(c.cycleSyncScore)}%` : '--';
    csvContent += `${c.cycle},${c.tInActual.toFixed(2)},${c.tExActual.toFixed(2)},1:${c.achievedIe.toFixed(2)},${softFlag},${syncPct},${cRR},${aRR}\n`;
  });

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `SootheBreath_v10.4_Report_${dateStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast("📥 匿名 CSV 臨床報表已開始下載");
}

export function saveSessionToLocalStorage() {
  const train = AppState.training;
  const historyKey = 'soothebreath_history_v6';
  let existing = [];
  try {
    existing = JSON.parse(
      localStorage.getItem(historyKey) ||
      localStorage.getItem('soothebreath_history_v4') ||
      localStorage.getItem('breathguide_history_v3') ||
      '[]'
    );
  } catch (e) {
    existing = [];
  }

  const record = {
    date: new Date().toLocaleString('zh-HK'),
    duration: Math.round(train.elapsedSeconds),
    cycles: train.cyclesHistory.length,
    meanRR: dom.sumRr ? dom.sumRr.textContent : train.avgRR.toFixed(1),
    plbAcc: dom.sumPlbAcc ? dom.sumPlbAcc.textContent : '--',
    shoulderAcc: dom.sumShoulderAcc ? dom.sumShoulderAcc.textContent : '--',
    grade: dom.sumGrade ? dom.sumGrade.textContent : '--'
  };

  existing.unshift(record);
  const trimmed = existing.slice(0, 10);
  try {
    localStorage.setItem(historyKey, JSON.stringify(trimmed));
  } catch (e) {
    console.warn("localStorage 寫入受限:", e);
  }
  loadAndRenderLocalHistory();
  showToast("✅ 訓練紀錄已成功儲存至本機瀏覽器");
}

export function loadAndRenderLocalHistory() {
  if (!dom.listHistory) return;
  let records = [];
  try {
    records = JSON.parse(
      localStorage.getItem('soothebreath_history_v6') ||
      localStorage.getItem('soothebreath_history_v4') ||
      localStorage.getItem('breathguide_history_v3') ||
      '[]'
    );
  } catch (e) {
    records = [];
  }

  if (records.length === 0) {
    dom.listHistory.innerHTML = `<div class="text-slate-400 py-2 text-center">暫無本地歷史紀錄（完成訓練後可點擊上方儲存）</div>`;
    return;
  }

  dom.listHistory.innerHTML = records.map((r, i) => `
    <div class="flex flex-wrap justify-between items-center bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200/80 gap-2">
      <div>
        <span class="text-[#2E7D32] font-bold">#${records.length - i}</span>
        <span class="text-slate-500 ml-2">${r.date}</span>
      </div>
      <div class="space-x-2.5 text-right">
        <span class="text-slate-700 font-medium">${r.cycles} 週期</span>
        ${r.meanRR ? `<span class="text-sky-700">RR: ${r.meanRR} 次/分</span>` : ''}
        <span class="text-teal-700">噘唇: ${r.plbAcc}</span>
        <span class="text-[#2E7D32] font-bold">${r.grade}</span>
      </div>
    </div>
  `).join('');
}
