// 낮/밤 규칙: 보이는 거리, 적 시야, 밤 배치(적 30% 적게·루트 더). 화면·three.js 와 상관없는 순수 함수라 Unity로 옮겨도 그대로 쓴다.
import { BAL } from '../core/data.js';

const N = () => BAL.night;
const AI = () => BAL.ai;

/** 이 거리에서 95% 가려지는 지수제곱 안개 밀도 (1 - exp(-(d·k)²) = 0.95) */
export function fogDensityFor(meters) {
  return Math.sqrt(Math.log(20)) / Math.max(1, meters);
}

/**
 * 밤에 플레이어가 맨눈(또는 야간투시경)으로 보는 거리(m).
 * dark = 배수로·지하처럼 원래 깜깜한 곳, lit = 발전기 조명 아래
 */
export function nightVisibility({ indoors = false, dark = false, flashlight = false, lit = false, nvg = false } = {}) {
  const n = N();
  if (nvg) return dark ? n.visibilityNvg * 0.5 : n.visibilityNvg;
  let v = lit ? n.visibilityLit : (dark || indoors) ? n.visibilityIndoors : n.visibility;
  if (dark && !flashlight) v = Math.min(v, n.visibilityIndoors * 0.6);
  if (flashlight) v = Math.max(v, n.visibilityFlashlight);
  return v;
}

/**
 * 적이 플레이어를 볼 수 있는 거리(m). 낮 규칙도 여기서 같이 계산한다.
 * night = 밤 레이드, dark = 플레이어가 깜깜한 곳에, lit = 플레이어가 조명 아래, combat = 적이 교전 중
 */
export function enemySightRange({ night = false, dark = false, flashlight = false, lit = false, combat = false } = {}) {
  const ai = AI(), n = N();
  const combatMul = combat ? 1.6 : 1;
  if (!night) return dark && !flashlight ? ai.sightRangeDark : ai.sightRange * combatMul;
  if (flashlight) return n.flashlightSeen; // 손전등 빛은 멀리서도 보인다
  if (lit && !dark) return n.litSeen * combatMul;
  if (dark) return Math.min(ai.sightRangeDark, n.enemySight);
  return n.enemySight;
}

/** 발견 게이지가 차는 시간에 곱하는 값(클수록 늦게 알아챈다). 밤 어둠은 깜깜한 곳처럼 느리게 */
export function detectTimeMul({ night = false, dark = false, flashlight = false, lit = false } = {}) {
  const ai = AI();
  const dim = dark || (night && !lit);
  if (!dim) return 1;
  return flashlight ? ai.detectFlashlightInDarkMul * ai.detectDarkMul : ai.detectDarkMul;
}

/** 조명(맵 lights) 아래인가. power = 전기가 들어왔나 */
export function litAt(lights, power, x, y, z) {
  if (!power || !lights?.length) return false;
  const f = N().litRangeFrac;
  return lights.some((l) => Math.hypot(x - l.pos[0], (y - l.pos[1]) * 0.5, z - l.pos[2]) < l.range * f);
}

function shuffled(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * 밤 배치: 굴린 배치(rollLayout 결과)에서 적을 30% 덜어 내고, 상자마다 확률로 루트를 한 번 더 굴린다.
 * 분대가 통째로 사라지지는 않게 분대마다 한 명은 남긴다.
 */
export function applyNight(layout, rng = Math.random) {
  const n = N();
  const bySquad = new Map();
  for (const e of layout.enemies) { const k = e.squad ?? e.faction; if (!bySquad.has(k)) bySquad.set(k, []); bySquad.get(k).push(e); }
  // 분대마다 한 명은 먼저 남기고, 나머지 자리는 전체 중에서 무작위로 채운다
  const target = Math.round(layout.enemies.length * n.enemyKeep);
  const keep = new Set();
  const rest = [];
  for (const list of bySquad.values()) {
    const s = shuffled(list, rng);
    keep.add(s[0]);
    rest.push(...s.slice(1));
  }
  for (const e of shuffled(rest, rng)) { if (keep.size >= target) break; keep.add(e); }
  const enemies = layout.enemies.filter((e) => keep.has(e));
  const containers = layout.containers.map((c) => (rng() < n.lootBonusChance ? { ...c, bonusRolls: (c.bonusRolls || 0) + 1 } : c));
  return { ...layout, enemies, containers, night: true };
}
