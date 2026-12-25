/**
 * 舒呼(SootheBreath) v10.3 ES6 Module — feedback.js
 * 階段對齊（Phase-Aware）細分錯誤教學回饋視覺橫幅引擎
 *
 * v10.3 核心更新：
 * 1. 訓練期間所有動作糾錯與鏡頭框外提醒均改為「純視覺底部橫幅」顯示，全面停用糾錯人聲播報，避免干擾吸氣/呼氣節奏口令。
 * 2. 移除呼氣「死抿無氣孔 (TIGHT_SEAL)」錯誤提示；當鏡頭未偵測到嘴唇微縫但嘴角已噘唇收窄時視為合格呼氣。
 */

import { STATES, INITIAL_GRACE_SECONDS, AppState, isSelfPacedInteractiveMode } from './state.js';
import { dom } from './dom.js';
import { getHighestPriorityAlert } from './scoring.js';

export const ANALYZING_BANNER_TEXT = "分析中...";
export const SUCCESS_BANNER_TEXT = "✅ 做得非常好，繼續保持！";

export function updateFeedbackBannerAndSpeech(priority, bannerMessage) {
  const now = performance.now();
  const fb = AppState.feedback;

  if (priority === 1 && fb.currentPriority !== 1) {
    fb.currentPriority = 1;
    fb.currentPMessage = bannerMessage;
    renderBottomBanner(bannerMessage, 1);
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
    }
  } else {
    fb.pendingMessage = '';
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
        bannerMsg: '💡 預備：下一次吸氣記得閉上嘴巴，用鼻慢慢吸氣'
      };
    }
    if (topAlert.key === 'exhale') {
      return {
        priority: 4,
        bannerMsg: '💡 預備：待陣呼氣記得將嘴唇噘起，慢慢吹氣出嚟'
      };
    }
  }

  // 2. 慢半拍同步延遲 (P1-5 — 不建議調慢 BPM)
  if (topAlert.reason === 'PHASE_LAG') {
    return {
      priority: 3,
      bannerMsg: '⏱️ 嘴型做得好！試下聽到「呼氣」就早少少噘唇'
    };
  }

  // 3. 麥克風氣流靜音提示 (P2-9)
  if (topAlert.reason === 'SILENT_AIRFLOW') {
    return {
      priority: 3,
      bannerMsg: '💨 嘴型啱喇！記得真係慢慢吹氣出嚟，唔好憋氣'
    };
  }

  // 4. 沉肩放鬆
  if (topAlert.key === 'shoulder') {
    return {
      priority: 2,
      bannerMsg: '⚠️ 請保持雙肩下沉放鬆，避免聳肩'
    };
  }

  // 5. 吸氣錯誤細分 (P0-2 & P0-3)
  if (topAlert.key === 'inhale') {
    if (m.inhaleErrorType === 'PREMATURE_PUCKER') {
      return {
        priority: 2,
        bannerMsg: '⚠️ 吸氣時嘴唇自然放鬆輕合，呼氣先噘唇'
      };
    }
    return {
      priority: 2,
      bannerMsg: '⚠️ 請閉上嘴巴，用鼻慢慢吸氣'
    };
  }

  // 6. 呼氣錯誤細分 (v10.3: 張大口 / 未收窄；移除死抿無氣孔錯誤)
  if (topAlert.key === 'exhale') {
    if (m.exhaleErrorType === 'WIDE_OPEN') {
      return {
        priority: 2,
        bannerMsg: '⚠️ 嘴巴張得太大，請收細嘴角成吹蠟燭狀'
      };
    }
    return {
      priority: 2,
      bannerMsg: '⚠️ 請將嘴角向中間收窄噘起，慢慢吹氣'
    };
  }

  return {
    priority: 2,
    bannerMsg: '⚠️ 請跟隨畫面節奏調整呼吸動作'
  };
}

export function evaluateStickyPriorityFeedback(hasFaceAndPose) {
  const train = AppState.training;
  const fb = AppState.feedback;

  if (!hasFaceAndPose) {
    updateFeedbackBannerAndSpeech(
      1,
      "⚠️ 請調整坐姿，確保面部及雙肩喺鏡頭框內"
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

  // v10.4: 自主節奏互動模式待機狀態 (>8s 未呼氣)：除聳肩外顯示溫和自主提示，不進行跨階段催促
  if (isSelfPacedInteractiveMode() && train.selfPaced && train.selfPaced.isIdlePaused) {
    if (topAlert && topAlert.key === 'shoulder') {
      const msgCfg = resolveFeedbackMessage(topAlert);
      updateFeedbackBannerAndSpeech(msgCfg.priority, msgCfg.bannerMsg);
    } else {
      updateFeedbackBannerAndSpeech(4, "🌿 自主節奏練習中：請按個人步調閉口鼻吸，再噘唇慢慢吹氣");
    }
    return;
  }

  if (topAlert) {
    const msgCfg = resolveFeedbackMessage(topAlert);
    updateFeedbackBannerAndSpeech(msgCfg.priority, msgCfg.bannerMsg);
  } else {
    fb.currentPriority = 5;
    fb.currentPMessage = SUCCESS_BANNER_TEXT;
    fb.pendingMessage = '';
    renderBottomBanner(SUCCESS_BANNER_TEXT, 5);
  }
}
