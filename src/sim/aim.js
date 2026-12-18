// 조준 흔들림과 숨참기. 흔들림은 무작위 퍼짐이 아니라 화면(조준점)이 실제로 움직이는 것이라,
// 플레이어는 보이는 곳을 보고 쏘고 탄도 그곳으로 간다. 렌더링과 무관한 순수 로직이라 테스트·이식이 쉽다.
import { BAL } from '../core/data.js';
import { clamp } from '../core/rng.js';

const S = BAL.sway, B = BAL.player.breath;

/**
 * 흔들림 크기(도).
 * st = { adsT 0~1, exert 0~1, suppression 0~1, armFractured, outOfBreath 0~1, staminaFrac 0~1, crouch 0~1, holdMul }
 * holdMul: 숨참기 중이면 B.holdSwayMul 쪽으로 내려간 값(1 = 안 참음)
 */
export function swayAmplitude(st) {
  const breath = S.base + S.exert * st.exert + S.outOfBreath * st.outOfBreath + S.lowStamina * clamp(1 - st.staminaFrac / 0.3, 0, 1);
  const stress = S.suppressed * st.suppression + (st.armFractured ? S.armFracture : 0);
  const ads = st.adsT ?? 1;
  const breathW = S.hipBreathMul + (1 - S.hipBreathMul) * ads;
  const stressW = S.hipStressMul + (1 - S.hipStressMul) * ads;
  const crouch = 1 + (S.crouchMul - 1) * (st.crouch || 0);
  return (breath * breathW + stress * stressW) * crouch * (st.holdMul ?? 1);
}

/** 흔들림 모양: 숨쉬기처럼 위아래가 크고 좌우는 8자로 천천히. 제압되면 잔떨림이 섞인다 → [pitch, yaw] (라디안 비율, amp 곱하기 전) */
export function swayShape(phase, t, jitter) {
  const p = 0.8 * Math.sin(phase) + 0.2 * Math.sin(phase * 2.7 + 1.1) + jitter * 0.35 * Math.sin(t * 7.3 + 0.4);
  const y = 0.6 * Math.sin(phase * 0.5 + 0.6) + 0.18 * Math.sin(phase * 1.9) + jitter * 0.35 * Math.sin(t * 6.1 + 2.2);
  return [p, y];
}

/** 숨: 참기·숨 가쁨·회복 */
export class Breath {
  constructor() {
    this.left = B.holdSeconds; // 남은 참을 수 있는 시간
    this.holding = false;
    this.outOfBreath = 0;
    this.latched = false; // 참기가 끝난 뒤 Shift 를 한 번 떼야 다시 참는다
    this.holdK = 0; // 0~1, 참기 효과가 부드럽게 들어오고 빠지게
  }
  canStart(stamina) { return !this.latched && this.left >= B.minToStart && stamina > B.minStamina; }
  /**
   * want: 정조준 중 Shift 를 누르고 있음. 반환: { staminaCost, event: 'hold'|'release'|'gasp'|null }
   */
  update(dt, want, stamina) {
    let event = null, staminaCost = 0;
    if (!want) this.latched = false;
    if (this.holding) {
      this.left -= dt;
      staminaCost += B.drainPerSecond * dt;
      if (this.left <= 0 || stamina - staminaCost <= 0) {
        // 끝까지 참음: 숨이 터진다
        this.left = Math.max(0, this.left);
        this.holding = false; this.latched = true;
        this.outOfBreath = 1;
        staminaCost += B.exhaustStaminaCost;
        event = 'gasp';
      } else if (!want) {
        this.holding = false;
        const used = 1 - this.left / B.holdSeconds;
        this.outOfBreath = Math.max(this.outOfBreath, B.earlyReleaseOutOfBreath * used);
        event = 'release';
      }
    } else {
      if (want && this.canStart(stamina)) { this.holding = true; event = 'hold'; }
      else {
        this.left = Math.min(B.holdSeconds, this.left + B.recoverPerSecond * dt);
        this.outOfBreath = Math.max(0, this.outOfBreath - B.outOfBreathDecay * dt);
      }
    }
    this.holdK = clamp(this.holdK + (this.holding ? dt / 0.35 : -dt / 0.25), 0, 1);
    return { staminaCost, event };
  }
  /** 흔들림에 곱할 값 */
  swayMul() { return 1 + (B.holdSwayMul - 1) * this.holdK; }
}
