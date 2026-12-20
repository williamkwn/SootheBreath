/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — airflow.js
 * 輕量級本機麥克風氣流聲輔助偵測模組 (Optional Local-Only Mic Airflow Detector)
 *
 * - 預設關閉，僅於使用者主動點擊「🎤 氣流偵測」後才請求麥克風權限。
 * - 純本機 Web Audio API AnalyserNode 即時計算 500Hz–2500Hz 柔和呼氣氣流能量，不錄音、不儲存、不上傳任何音訊。
 * - 協助分辨「真正慢呼氣」與「靜態憋氣擺 pose」，並可動態調節 3D 風車/蒲公英吹風強度。
 */

import { AppState, clampVal } from './state.js';
import { dom, showToast } from './dom.js';

let micStream = null;
let audioCtx = null;
let analyserNode = null;
let sourceNode = null;
let freqBuffer = null;
let smoothedEnergy = 0;

export const AIRFLOW_DETECT_THRESHOLD = 0.14;

export function updateMicToggleUI() {
  const isEnabled = Boolean(AppState.micAirflowEnabled);
  if (dom.btnToggleMic) {
    dom.btnToggleMic.className = isEnabled
      ? "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 shadow-xs transition active:scale-95 cursor-pointer flex items-center gap-1"
      : "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 shadow-xs transition active:scale-95 cursor-pointer flex items-center gap-1";
  }
  if (dom.iconMicToggle) {
    dom.iconMicToggle.textContent = isEnabled ? "🎙️" : "🎤";
  }
  if (dom.labelMicToggle) {
    dom.labelMicToggle.textContent = isEnabled ? "氣流偵測：開啟" : "氣流偵測：關閉";
  }
}

export async function startMicAirflow() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("⚠️ 此瀏覽器不支援本機麥克風氣流偵測");
    AppState.micAirflowEnabled = false;
    updateMicToggleUI();
    return false;
  }

  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: false
      },
      video: false
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    sourceNode = audioCtx.createMediaStreamSource(micStream);

    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1200; // 500Hz–2500Hz 柔和噘唇氣流核心頻段
    bandpass.Q.value = 0.7;

    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 512;
    analyserNode.smoothingTimeConstant = 0.65;

    sourceNode.connect(bandpass);
    bandpass.connect(analyserNode);

    freqBuffer = new Uint8Array(analyserNode.frequencyBinCount);
    smoothedEnergy = 0;
    AppState.micAirflowEnabled = true;
    AppState.currentMetrics.exhaleSilentAirflowSec = 0;
    updateMicToggleUI();
    showToast("🎙️ 已開啟本機氣流聲輔助（不錄音不上傳）");
    return true;
  } catch (err) {
    console.warn("麥克風氣流偵測啟動失敗:", err);
    stopMicAirflow();
    showToast("⚠️ 無法開啟麥克風，已維持純視覺模式");
    return false;
  }
}

export function stopMicAirflow() {
  if (sourceNode) {
    try { sourceNode.disconnect(); } catch (e) {}
    sourceNode = null;
  }
  if (analyserNode) {
    try { analyserNode.disconnect(); } catch (e) {}
    analyserNode = null;
  }
  if (audioCtx) {
    try { audioCtx.close(); } catch (e) {}
    audioCtx = null;
  }
  if (micStream) {
    try {
      micStream.getTracks().forEach(t => t.stop());
    } catch (e) {}
    micStream = null;
  }
  freqBuffer = null;
  smoothedEnergy = 0;
  AppState.micAirflowEnabled = false;
  AppState.currentMetrics.airflowLevel = 0;
  AppState.currentMetrics.isAirflowDetected = false;
  AppState.currentMetrics.exhaleSilentAirflowSec = 0;
  updateMicToggleUI();
}

export async function toggleMicAirflow() {
  if (AppState.micAirflowEnabled) {
    stopMicAirflow();
    showToast("🎤 已關閉氣流聲輔助偵測");
    return false;
  }
  return await startMicAirflow();
}

/**
 * 讀取目前 500Hz–2500Hz 氣流能量等級 (0.0 – 1.0)
 */
export function sampleMicAirflow() {
  if (!AppState.micAirflowEnabled) {
    return { airflowLevel: 0, isAirflowDetected: false };
  }

  // 支援測試或模擬模式下的直接數值注入
  if (AppState.isDemoMode || !analyserNode || !freqBuffer || !audioCtx) {
    const level = typeof AppState.currentMetrics.airflowLevel === 'number'
      ? clampVal(AppState.currentMetrics.airflowLevel, 0, 1)
      : 0;
    return {
      airflowLevel: level,
      isAirflowDetected: level >= AIRFLOW_DETECT_THRESHOLD
    };
  }

  analyserNode.getByteFrequencyData(freqBuffer);
  const sampleRate = audioCtx.sampleRate || 48000;
  const binHz = sampleRate / analyserNode.fftSize;
  const startBin = Math.max(1, Math.floor(500 / binHz));
  const endBin = Math.min(freqBuffer.length - 1, Math.ceil(2500 / binHz));

  let sum = 0;
  let count = 0;
  for (let i = startBin; i <= endBin; i++) {
    sum += freqBuffer[i];
    count++;
  }

  const rawNorm = count > 0 ? clampVal((sum / count) / 90.0, 0, 1) : 0;
  smoothedEnergy = 0.35 * rawNorm + 0.65 * smoothedEnergy;

  return {
    airflowLevel: smoothedEnergy,
    isAirflowDetected: smoothedEnergy >= AIRFLOW_DETECT_THRESHOLD
  };
}
