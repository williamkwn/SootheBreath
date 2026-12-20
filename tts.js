/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — tts.js
 * 廣東話 (zh-HK) Web Speech API 雙通道語音導航引擎 (P0-1: 節奏口令 cue 與教學糾錯 feedback 通道分離)
 *
 * v10.2 核心修復 (P0-1):
 * 1. 分離「節奏口令 (channel = 'cue')」與「教學糾錯 (channel = 'feedback')」之獨立冷卻計時器
 *    (lastPhaseCueTime vs lastFeedbackTime)，徹底解決預設 10 BPM (2s 吸氣 / 4s 呼氣) 下
 *    階段口令持續重置 4.5s 冷卻導致糾錯語音 100% 啞火之致命問題。
 * 2. 當教學糾錯語音正在播報中（3 秒內）遇到階段切換，改以柔和 Web Audio 雙音節奏提示音
 *    (吸氣升調 / 呼氣柔降調) 提示節奏，不強行 cancel() 截斷正在播報之臨床指導。
 */

import { AppState } from './state.js';
import { dom } from './dom.js';

let cueAudioCtx = null;

function playGentlePacingChime(isInhale) {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!cueAudioCtx) {
      cueAudioCtx = new AudioCtx();
    }
    if (cueAudioCtx.state === 'suspended') {
      cueAudioCtx.resume().catch(() => {});
    }
    const now = cueAudioCtx.currentTime;
    const osc = cueAudioCtx.createOscillator();
    const gain = cueAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isInhale ? 440 : 330, now);
    osc.frequency.exponentialRampToValueAtTime(isInhale ? 523.25 : 261.63, now + 0.16);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(cueAudioCtx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch (e) {}
    };
    osc.start(now);
    osc.stop(now + 0.24);
  } catch (e) {
    // 靜默忽略不支援 Web Audio 之環境
  }
}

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
 * 雙通道語音播報
 * @param {string} text - 廣東話播報內容
 * @param {boolean} isImmediate - 是否立即播報（跳過冷卻）
 * @param {'feedback'|'cue'|'system'} channel - 語音通道：'cue' 為吸氣/呼氣節奏口令；'feedback' 為教學糾錯語音；'system' 為校準/總結播報
 */
export function speakText(text, isImmediate = false, channel = 'feedback') {
  if (!AppState.voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  const now = performance.now();
  const ttsState = AppState.tts;
  const feedbackCooldown = ttsState.feedbackCooldownMs ?? ttsState.cooldownMs ?? 4200;

  if (channel === 'cue') {
    // 若教學糾錯語音在最近 2.8 秒內才剛開始播報且正在發聲，以柔和音階提示節奏，避免截斷教學指導
    const feedbackSpeaking = Boolean(window.speechSynthesis.speaking) &&
      ((now - (ttsState.lastFeedbackTime || -99999)) < 2800);
    if (feedbackSpeaking) {
      playGentlePacingChime(text.includes('吸'));
      ttsState.lastPhaseCueTime = now;
      return;
    }
  } else if (channel === 'feedback') {
    if (!isImmediate && (now - (ttsState.lastFeedbackTime || -99999) < feedbackCooldown)) {
      return;
    }
  } else {
    if (!isImmediate && (now - (ttsState.lastSpokenTime || -99999) < (ttsState.cooldownMs || 4500))) {
      return;
    }
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-HK';
    utterance.rate = channel === 'feedback' ? 1.0 : 0.95;
    if (ttsState.speechSynthesisVoice) {
      utterance.voice = ttsState.speechSynthesisVoice;
    }
    window.speechSynthesis.speak(utterance);

    if (channel === 'cue') {
      ttsState.lastPhaseCueTime = now;
    } else if (channel === 'feedback') {
      ttsState.lastFeedbackTime = now;
      ttsState.lastSpokenTime = now;
    } else {
      ttsState.lastSpokenTime = now;
    }
  } catch (err) {
    console.warn("語音合成播放失敗:", err);
  }
}
