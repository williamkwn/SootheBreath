/**
 * 舒呼(SootheBreath) v10.2 ES6 Module — feedback.js
 * 階段對齊（Phase-Aware）細分錯誤教學回饋與雙通道語音引擎
 *
 * v10.2 核心升級：
 * 1. P0-1：透過 channel = 'feedback' 獨立語音通道播報糾錯指導，不再被每 2s/4s 的「吸氣/呼氣」口令鎖死冷卻。
 * 2. P0-2：階段對齊橫幅 + 細分錯誤類型提示（死抿無氣孔、張大口、未收窄、吸氣預早噘唇、跨階段溫和預告），徹底消除「呼氣時叫人閉口吸氣」之矛盾。
 * 3. P1-5：慢半拍同步延遲（Phase-Lag）專屬提示（「⏱️ 嘴型做得好！試下聽到『呼氣』就早少少噘唇」——不含調慢 BPM 建議）。
 * 4. P2-9：本機麥克風氣流靜音提示（「💨 嘴型啱喇！記得真係慢慢吹氣出嚟，唔好憋氣」）。
 */

import { STATES, INITIAL_GRACE_SECONDS, AppState } from './state.js';
import { dom } from './dom.js';
import { speakText } from './tts.js';
import { getHighestPriorityAlert } from './scoring.js';

export const ANALYZING_BANNER_TEXT = "分析中...";
export const SUCCESS_BANNER_TEXT = "✅ 做得非常好，繼續保持！";

export function updateFeedbackBannerAndSpeech(priority, bannerMessage, ttsMessage = '') {
  const now = performance.now();
  const fb = AppState.feedback;

  if (priority === 1 && fb.currentPriority !== 1) {
    fb.currentPriority = 1;
    fb.currentPMessage = bannerMessage;
    renderBottomBanner(bannerMessage, 1);
    speakText(ttsMessage || bannerMessage, false, 'feedback');
    return;
  }

  if (bannerMessage !== fb.currentPMessage) {
    if (fb.pendingMessage !== bannerMessage) {
      fb.pendingMessage = bannerMessage;
      fb.pendingPriority = priority;
      fb.pendingTimestamp = now;
    } else if (now - fb.pendingTimestamp >= fb.debounceMs) {
      fb.currentPriority = priority;
      fb.currentPMessage = bannerMessage;
      renderBottomBanner(bannerMessage, priority);
      if (priority >= 1 && priority <= 3 && (ttsMessage || bannerMessage)) {
        speakText(ttsMessage || bannerMessage, false, 'feedback');
      }
    }
  } else {
    fb.pendingMessage = '';
    if (priority >= 1 && priority <= 3 && (ttsMessage || bannerMessage)) {
      speakText(ttsMessage || bannerMessage, false, 'feedback');
    }
  }
}

export function renderBottomBanner(message, priority) {
  if (AppState.currentState !== STATES.TRAINING) return;
  if (!dom.bottomBanner) return;

  const textToShow = message || ANALYZING_BANNER_TEXT;
  if (dom.bottomBanner.textContent !== textToShow) {
    dom.bottomBanner.textContent = textToShow;
  }
  dom.bottomBanner.classList.remove('hidden');

  let nextCls;
  if (priority === 0) {
    nextCls = "shrink-0 w-full py-3.5 px-6 text-center z-30 font-extrabold text-xl md:text-2xl leading-snug border-t-2 border-slate-200 bg-white text-slate-500 shadow-sm";
  } else if (priority === 4) {
    // 溫和預告 / 節奏提示 (非對抗性藍綠色)
    nextCls = "shrink-0 w-full py-3.5 px-6 text-center z-30 font-extrabold text-xl md:text-2xl leading-snug border-t-2 border-sky-200 bg-white text-sky-700 shadow-sm";
  } else if (priority >= 1 && priority <= 3) {
    // 動作改善警示狀態：白底配橙色文字 (White background and orange words)
    nextCls = "shrink-0 w-full py-3.5 px-6 text-center z-30 font-extrabold text-xl md:text-2xl leading-snug border-t-2 border-orange-300 bg-white text-[#FF7043] shadow-md";
  } else {
    // 全部合格達標狀態
    nextCls = "shrink-0 w-full py-3.5 px-6 text-center z-30 font-extrabold text-xl md:text-2xl leading-snug border-t-2 border-emerald-300 bg-emerald-50/95 text-[#2E7D32] shadow-md";
  }

  if (dom.bottomBanner.className !== nextCls) {
    dom.bottomBanner.className = nextCls;
  }
}

function resolveFeedbackMessage(topAlert) {
  const m = AppState.currentMetrics;

  // 1. 跨階段溫和預告 (避免呼氣時叫人閉口吸氣，或吸氣時叫人噘唇吹氣)
  if (topAlert.reason === 'ANTICIPATORY') {
    if (topAlert.key === 'inhale') {
      return {
        priority: 4,
        bannerMsg: '💡 預備：下一次吸氣記得閉上嘴巴，用鼻慢慢吸氣',
        ttsMsg: ''
      };
    }
    if (topAlert.key === 'exhale') {
      return {
        priority: 4,
        bannerMsg: '💡 預備：待陣呼氣記得將嘴唇噘起，慢慢吹氣出嚟',
        ttsMsg: ''
      };
    }
  }

  // 2. 慢半拍同步延遲 (P1-5 — 不建議調慢 BPM)
  if (topAlert.reason === 'PHASE_LAG') {
    return {
      priority: 3,
      bannerMsg: '⏱️ 嘴型做得好！試下聽到「呼氣」就早少少噘唇',
      ttsMsg: '嘴型做得好，聽到呼氣就早少少噘唇'
    };
  }

  // 3. 麥克風氣流靜音提示 (P2-9)
  if (topAlert.reason === 'SILENT_AIRFLOW') {
    return {
      priority: 3,
      bannerMsg: '💨 嘴型啱喇！記得真係慢慢吹氣出嚟，唔好憋氣',
      ttsMsg: '嘴型啱喇，記得真係慢慢吹氣出嚟，唔好憋氣'
    };
  }

  // 4. 沉肩放鬆
  if (topAlert.key === 'shoulder') {
    return {
      priority: 2,
      bannerMsg: '⚠️ 請保持雙肩下沉放鬆，避免聳肩',
      ttsMsg: '偵測到聳肩用力，請沉肩放鬆'
    };
  }

  // 5. 吸氣錯誤細分 (P0-2 & P0-3)
  if (topAlert.key === 'inhale') {
    if (m.inhaleErrorType === 'PREMATURE_PUCKER') {
      return {
        priority: 2,
        bannerMsg: '⚠️ 吸氣時嘴唇自然放鬆輕合，呼氣先噘唇',
        ttsMsg: '吸氣時嘴唇放鬆輕合，呼氣先噘唇'
      };
    }
    return {
      priority: 2,
      bannerMsg: '⚠️ 請閉上嘴巴，用鼻慢慢吸氣',
      ttsMsg: '請閉上嘴巴，用鼻慢慢吸氣'
    };
  }

  // 6. 呼氣錯誤細分 (P0-2: 死抿無氣孔 / 張大口 / 未收窄)
  if (topAlert.key === 'exhale') {
    if (m.exhaleErrorType === 'TIGHT_SEAL') {
      return {
        priority: 2,
        bannerMsg: '⚠️ 嘴唇抿得太緊，微微留返一條小縫慢慢吹氣',
        ttsMsg: '嘴唇抿得太緊，留返條小縫慢慢吹氣'
      };
    }
    if (m.exhaleErrorType === 'WIDE_OPEN') {
      return {
        priority: 2,
        bannerMsg: '⚠️ 嘴巴張得太大，請收細嘴角成吹蠟燭狀',
        ttsMsg: '嘴巴張得太大，收細嘴角慢慢吹氣'
      };
    }
    return {
      priority: 2,
      bannerMsg: '⚠️ 請將嘴角向中間收窄噘起，慢慢吹氣',
      ttsMsg: '請將嘴唇噘起成吹蠟燭狀，慢慢吹氣出嚟'
    };
  }

  return {
    priority: 2,
    bannerMsg: '⚠️ 請跟隨畫面節奏調整呼吸動作',
    ttsMsg: '請跟隨畫面節奏調整呼吸動作'
  };
}

export function evaluateStickyPriorityFeedback(hasFaceAndPose) {
  const train = AppState.training;
  const fb = AppState.feedback;

  if (!hasFaceAndPose) {
    updateFeedbackBannerAndSpeech(
      1,
      "⚠️ 請調整坐姿，確保面部及雙肩喺鏡頭框內",
      "請調整坐姿，確保面部同雙肩喺鏡頭框入面"
    );
    return;
  }

  // 開局熱身緩衝期（6 秒 / 首週期）：常駐顯示「分析中...」，不計分亦不彈出干擾警示
  if (train.elapsedSeconds < INITIAL_GRACE_SECONDS || train.isWarmingUp) {
    fb.latchedModule = null;
    fb.currentPriority = 0;
    fb.currentPMessage = ANALYZING_BANNER_TEXT;
    fb.pendingMessage = '';
    renderBottomBanner(ANALYZING_BANNER_TEXT, 0);
    return;
  }

  const topAlert = getHighestPriorityAlert();

  if (topAlert) {
    const msgCfg = resolveFeedbackMessage(topAlert);
    updateFeedbackBannerAndSpeech(msgCfg.priority, msgCfg.bannerMsg, msgCfg.ttsMsg);
  } else {
    fb.currentPriority = 5;
    fb.currentPMessage = SUCCESS_BANNER_TEXT;
    fb.pendingMessage = '';
    renderBottomBanner(SUCCESS_BANNER_TEXT, 5);
  }
}
