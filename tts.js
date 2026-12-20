/**
 * 舒呼(SootheBreath) v10.3 ES6 Module — tts.js
 * 廣東話 (zh-HK) Web Speech API 語音導航引擎
 *
 * v10.3 核心更新：
 * 1. 訓練期間僅播報「吸氣 / 呼氣」節奏口令 (channel = 'cue')，全面停用實時動作糾錯與鏡頭框外語音播報 (channel = 'feedback' 靜默)，
 *    徹底避免任何糾錯人聲干擾或打斷吸呼節奏指示。
 * 2. 保留五步個人化校準及訓練總結之系統語音提示 (channel = 'system')，並支援人聲靜音開關控制。
 */

import { AppState } from './state.js';
import { dom } from './dom.js';

// ============================================================================
// 6. 廣東話語音合成導航 (雙通道獨立冷卻 + 人聲靜音切換)
// ============================================================================
export function initTTS() {
  AppState.voiceEnabled = true;
  updateVoiceToggleUI();

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    console.warn("本瀏覽器不支援 Web Speech API");
    return;
  }

  const loadVoices = () => {
    const voices = window.speechSynthesis.getVoices();
    AppState.tts.speechSynthesisVoice =
      voices.find(v => v.lang === 'zh-HK' || v.lang === 'yue-Hant-HK') ||
      voices.find(v => v.lang.includes('HK') || v.lang.includes('yue')) ||
      voices.find(v => v.lang === 'zh-TW') ||
      voices.find(v => v.lang.startsWith('zh')) ||
      null;
  };

  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function updateVoiceToggleUI() {
  const isEnabled = Boolean(AppState.voiceEnabled);

  if (dom.btnToggleVoice) {
    dom.btnToggleVoice.className = isEnabled
      ? "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 shadow-xs transition active:scale-95 cursor-pointer flex items-center gap-1"
      : "px-3 py-1.5 rounded-xl text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-300 shadow-xs transition active:scale-95 cursor-pointer flex items-center gap-1";
  }
  if (dom.iconVoiceToggle) {
    dom.iconVoiceToggle.textContent = isEnabled ? "🔊" : "🔇";
  }
  if (dom.labelVoiceToggle) {
    dom.labelVoiceToggle.textContent = isEnabled ? "人聲：開啟" : "人聲：靜音";
  }

  if (dom.headerVoiceBadge) {
    dom.headerVoiceBadge.className = isEnabled
      ? "hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200"
      : "hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-500 border border-slate-200";
  }
  if (dom.headerVoiceIcon) {
    dom.headerVoiceIcon.textContent = isEnabled ? "🔊" : "🔇";
  }
  if (dom.headerVoiceText) {
    dom.headerVoiceText.textContent = isEnabled ? "廣東話 (zh-HK) 語音導航開啟" : "廣東話 (zh-HK) 語音導航已靜音";
  }
}

export function toggleVoiceMute() {
  AppState.voiceEnabled = !AppState.voiceEnabled;
  if (!AppState.voiceEnabled && typeof window !== 'undefined' && ('speechSynthesis' in window)) {
    try {
      window.speechSynthesis.cancel();
    } catch (e) {}
  }
  updateVoiceToggleUI();
  return AppState.voiceEnabled;
}

/**
 * 語音播報引擎 (v10.3)
 * @param {string} text - 廣東話播報內容
 * @param {boolean} isImmediate - 是否立即播報（跳過冷卻）
 * @param {'cue'|'system'|'feedback'} channel - 語音通道：'cue' 為吸氣/呼氣節奏口令；'system' 為校準/總結播報；'feedback' 於 v10.3 靜默（僅以視覺橫幅顯示）
 */
export function speakText(text, isImmediate = false, channel = 'system') {
  // v10.3: 訓練期間不以人聲播報動作糾錯或框外提醒，避免打斷吸氣/呼氣口令
  if (channel === 'feedback') return;
  if (!AppState.voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  const now = performance.now();
  const ttsState = AppState.tts;

  if (channel !== 'cue') {
    if (!isImmediate && (now - (ttsState.lastSpokenTime || -99999) < (ttsState.cooldownMs || 4500))) {
      return;
    }
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-HK';
    utterance.rate = 0.95;
    if (ttsState.speechSynthesisVoice) {
      utterance.voice = ttsState.speechSynthesisVoice;
    }
    window.speechSynthesis.speak(utterance);

    if (channel === 'cue') {
      ttsState.lastPhaseCueTime = now;
    } else {
      ttsState.lastSpokenTime = now;
    }
  } catch (err) {
    console.warn("語音合成播放失敗:", err);
  }
}
