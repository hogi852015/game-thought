// 입체 음향. 모든 소리를 WebAudio로 합성한다(외부 음원 파일 없음).
// 방향은 HRTF Panner가 맡고, 거리 감쇠와 먼 총성의 '메아리'는 직접 계산한다.

let ctx = null, master = null, sfx = null, echoIn = null;
const listener = { pos: [0, 0, 0] };
let noiseBuf = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
  comp.connect(master);
  sfx = comp;
  // 메아리 버스 (먼 총성, 큰 기계음)
  const delay = ctx.createDelay(1.5); delay.delayTime.value = 0.32;
  const fb = ctx.createGain(); fb.gain.value = 0.38;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
  echoIn = ctx.createGain(); echoIn.gain.value = 1;
  echoIn.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(sfx);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export const audioReady = () => !!ctx;
export function setMasterVolume(v) { if (master) master.gain.value = v; }

export function setListener(pos, fwd, up = [0, 1, 0]) {
  listener.pos = pos;
  if (!ctx) return;
  const l = ctx.listener, t = ctx.currentTime;
  if (l.positionX) {
    l.positionX.setValueAtTime(pos[0], t); l.positionY.setValueAtTime(pos[1], t); l.positionZ.setValueAtTime(pos[2], t);
    l.forwardX.setValueAtTime(fwd[0], t); l.forwardY.setValueAtTime(fwd[1], t); l.forwardZ.setValueAtTime(fwd[2], t);
    l.upX.setValueAtTime(up[0], t); l.upY.setValueAtTime(up[1], t); l.upZ.setValueAtTime(up[2], t);
  } else { l.setPosition(...pos); l.setOrientation(...fwd, ...up); }
}

function out(pos) {
  // 소리 출력 노드: 위치가 있으면 HRTF 패너, 없으면 바로 출력
  if (!pos) return sfx;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.rolloffFactor = 0;
  if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; }
  else p.setPosition(...pos);
  p.connect(sfx);
  return p;
}
function distOf(pos) { return pos ? Math.hypot(pos[0] - listener.pos[0], pos[1] - listener.pos[1], pos[2] - listener.pos[2]) : 0; }
function noise(t0, dur, dest, { type = 'lowpass', freq = 1000, q = 0.7, gain = 1, attack = 0.002, decay = dur } = {}) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t0 + attack); // 0 이면 지수 램프가 예외를 던진다(먼 총성)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  return g;
}
function tone(t0, dur, dest, { type = 'sine', freq = 440, freqEnd = null, gain = 0.5, attack = 0.003 } = {}) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t0 + attack); // 0 이면 지수 램프가 예외를 던진다(먼 총성)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
  return g;
}
const distGain = (d, radius) => Math.max(0, 1 - d / radius) ** 1.6;

/** 총성: 가까이는 둔탁한 쾅, 멀면 고음이 깎이고 메아리가 남는다. 실내면 울림. */
export function playGunshot(kind, pos, { own = false, indoor = false, suppressedDist = 1, suppressed = false } = {}) {
  if (!ctx) return;
  const d = own ? 0 : distOf(pos);
  // 소음기: 들리는 거리가 훨씬 짧고, 쾅 대신 둔탁한 '퉁'(고음이 깎인다)
  const radius = (kind === 'pistol' ? 260 : 420) * (suppressed ? 0.4 : 1);
  const g = (own ? 1 : distGain(d, radius)) * (suppressed ? 0.45 : 1);
  if (g <= 0.001) return;
  const t = ctx.currentTime + (own ? 0 : Math.min(d / 343, 1.2));
  const dest = out(own ? null : pos);
  const near = Math.max(0, 1 - d / 60);
  const body = kind === 'shotgun' ? 1.25 : kind === 'pistol' ? 0.7 : 1;
  if (suppressed) {
    noise(t, 0.12, dest, { type: 'lowpass', freq: 700 + 1600 * near, gain: 0.9 * g, decay: 0.08 });
    noise(t, 0.03, dest, { type: 'bandpass', freq: 2400, gain: 0.25 * g * near });
    return;
  }
  noise(t, 0.35, dest, { type: 'lowpass', freq: 900 + 6000 * near, gain: 0.9 * g * body, decay: 0.12 + 0.2 * (1 - near) });
  tone(t, 0.18, dest, { type: 'sine', freq: kind === 'pistol' ? 140 : 95, freqEnd: 40, gain: 0.8 * g * near * body });
  noise(t, 0.05, dest, { type: 'highpass', freq: 3000, gain: 0.35 * g * near });
  const echo = ctx.createGain(); echo.gain.value = (indoor ? 0.7 : 0.25 + 0.5 * (1 - near)) * g;
  noise(t + 0.02, 0.3, echo, { type: 'bandpass', freq: 700, gain: 0.6, decay: 0.25 });
  echo.connect(echoIn);
}

const SURF = {
  dirt: { type: 'lowpass', freq: 700, gain: 0.35, dur: 0.09 },
  concrete: { type: 'bandpass', freq: 1900, gain: 0.3, dur: 0.05 },
  metal: { type: 'bandpass', freq: 3200, gain: 0.25, dur: 0.07, ring: 900 },
  water: { type: 'highpass', freq: 1200, gain: 0.32, dur: 0.22 },
};
export function playStep(surface, pos, loud = 1, own = false) {
  if (!ctx) return;
  const s = SURF[surface] || SURF.dirt;
  const d = own ? 0 : distOf(pos);
  const g = (own ? 0.55 : distGain(d, 40)) * loud;
  if (g < 0.01) return;
  const dest = out(own ? null : pos), t = ctx.currentTime;
  noise(t, s.dur + 0.05, dest, { type: s.type, freq: s.freq * (0.9 + Math.random() * 0.2), gain: s.gain * g, decay: s.dur });
  if (s.ring) tone(t, 0.12, dest, { type: 'triangle', freq: s.ring, gain: 0.05 * g });
}

/** 맞힌 소리(히트마커 대신): 부위와 관통 여부에 따라 다르다 */
export function playHit(kind, pos) {
  if (!ctx) return;
  const d = distOf(pos), g = Math.max(0.15, distGain(d, 140)), dest = out(pos), t = ctx.currentTime + d / 343;
  if (kind === 'armor') { tone(t, 0.25, dest, { type: 'triangle', freq: 2300, freqEnd: 1900, gain: 0.35 * g }); noise(t, 0.05, dest, { type: 'highpass', freq: 4000, gain: 0.3 * g }); }
  else if (kind === 'head') { noise(t, 0.06, dest, { type: 'bandpass', freq: 2600, q: 2, gain: 0.7 * g, decay: 0.05 }); tone(t, 0.08, dest, { freq: 600, freqEnd: 200, gain: 0.3 * g }); }
  else if (kind === 'helmet') { tone(t, 0.35, dest, { type: 'square', freq: 1500, freqEnd: 1300, gain: 0.12 * g }); }
  else if (kind === 'monster') { noise(t, 0.12, dest, { type: 'lowpass', freq: 500, gain: 0.7 * g }); tone(t, 0.25, dest, { type: 'sawtooth', freq: 180, freqEnd: 90, gain: 0.15 * g }); }
  else { noise(t, 0.1, dest, { type: 'lowpass', freq: 380, gain: 0.8 * g, decay: 0.09 }); }
}
export function playImpact(pos, mat = 'concrete') {
  if (!ctx) return;
  const d = distOf(pos), g = distGain(d, 50);
  if (g < 0.02) return;
  const dest = out(pos), t = ctx.currentTime;
  noise(t, 0.06, dest, { type: 'bandpass', freq: mat === 'metal' ? 3500 : 1600, gain: 0.25 * g, decay: 0.05 });
  if (mat === 'metal') tone(t, 0.15, dest, { type: 'triangle', freq: 1800 + Math.random() * 800, gain: 0.06 * g });
}
/** 머리 근처로 총알이 스쳐 지나가는 소리. crack = 소총 초음속 탄의 날카로운 '딱', close 0~1 = 가까울수록 크게 */
export function playWhiz(pos, { crack = false, close = 0.5 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime, dest = out(pos);
  const g = 0.5 + close * 0.7;
  if (crack) {
    noise(t, 0.012, dest, { type: 'highpass', freq: 2500, gain: 0.9 * g, attack: 0.0005, decay: 0.011 });
    noise(t + 0.004, 0.05, dest, { type: 'bandpass', freq: 1400, q: 1.2, gain: 0.3 * g, decay: 0.045 });
  }
  noise(t + (crack ? 0.01 : 0), 0.13, dest, { type: 'bandpass', freq: 2200 + Math.random() * 900, q: 3, gain: 0.28 * g, attack: 0.03, decay: 0.12 });
}

export function playUI(name, pos = null) {
  if (!ctx) return;
  const t = ctx.currentTime, dest = out(pos);
  switch (name) {
    case 'dry': tone(t, 0.04, dest, { type: 'square', freq: 1800, gain: 0.12 }); noise(t, 0.03, dest, { type: 'highpass', freq: 3000, gain: 0.2 }); break;
    case 'magOut': noise(t, 0.08, dest, { type: 'bandpass', freq: 1200, gain: 0.35 }); tone(t, 0.06, dest, { type: 'square', freq: 500, gain: 0.05 }); break;
    case 'magIn': noise(t, 0.06, dest, { type: 'bandpass', freq: 1500, gain: 0.4 }); tone(t + 0.04, 0.05, dest, { type: 'square', freq: 900, gain: 0.08 }); break;
    case 'rack': noise(t, 0.07, dest, { type: 'bandpass', freq: 2200, gain: 0.4 }); noise(t + 0.12, 0.07, dest, { type: 'bandpass', freq: 1700, gain: 0.45 }); break;
    case 'pump': noise(t, 0.1, dest, { type: 'bandpass', freq: 900, gain: 0.5 }); noise(t + 0.16, 0.08, dest, { type: 'bandpass', freq: 1300, gain: 0.5 }); break;
    case 'shell': noise(t, 0.08, dest, { type: 'bandpass', freq: 1000, gain: 0.35 }); tone(t + 0.03, 0.05, dest, { type: 'triangle', freq: 700, gain: 0.06 }); break;
    case 'round': tone(t, 0.03, dest, { type: 'square', freq: 2400 + Math.random() * 300, gain: 0.05 }); noise(t, 0.03, dest, { type: 'highpass', freq: 2500, gain: 0.15 }); break;
    case 'rustle': noise(t, 0.4, dest, { type: 'bandpass', freq: 1400, gain: 0.25, attack: 0.05, decay: 0.35 }); break;
    case 'pickup': noise(t, 0.06, dest, { type: 'bandpass', freq: 1700, gain: 0.25 }); break;
    case 'zip': noise(t, 0.25, dest, { type: 'bandpass', freq: 3000, q: 4, gain: 0.15, attack: 0.02, decay: 0.24 }); break;
    case 'beep': tone(t, 0.12, dest, { type: 'sine', freq: 880, gain: 0.15 }); break;
    case 'hurt': tone(t, 0.25, dest, { type: 'sine', freq: 90, freqEnd: 40, gain: 0.7 }); noise(t, 0.15, dest, { type: 'lowpass', freq: 400, gain: 0.4 }); break;
    case 'tinnitus': tone(t, 2.5, dest, { type: 'sine', freq: 3900, gain: 0.04, attack: 0.05 }); break;
    // 숨참기: 들이쉬기·내쉬기·숨이 터짐
    case 'inhale': noise(t, 0.45, dest, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.12, attack: 0.2, decay: 0.25 }); break;
    case 'exhale': noise(t, 0.6, dest, { type: 'bandpass', freq: 650, q: 0.7, gain: 0.14, attack: 0.05, decay: 0.55 }); break;
    case 'gasp': for (let i = 0; i < 3; i++) { noise(t + i * 0.55, 0.3, dest, { type: 'bandpass', freq: 1100, q: 0.8, gain: 0.2, attack: 0.04, decay: 0.25 }); noise(t + i * 0.55 + 0.3, 0.25, dest, { type: 'bandpass', freq: 700, q: 0.7, gain: 0.15, attack: 0.03, decay: 0.2 }); } break;
    case 'click': tone(t, 0.02, dest, { type: 'square', freq: 1200, gain: 0.05 }); break;
    case 'explosion': { const g = Math.max(0.1, distGain(distOf(pos), 300)); noise(t, 1.6, dest, { type: 'lowpass', freq: 600, gain: 1.0 * g, decay: 1.4 }); tone(t, 0.6, dest, { freq: 60, freqEnd: 25, gain: 0.9 * g }); break; }
    case 'clank': { const g = distGain(distOf(pos), 120); tone(t, 0.6, dest, { type: 'triangle', freq: 220, freqEnd: 180, gain: 0.3 * g }); noise(t, 0.2, dest, { type: 'bandpass', freq: 900, gain: 0.4 * g }); break; }
    case 'howl': { const g = Math.max(0.12, distGain(distOf(pos), 260));
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(240, t); o.frequency.linearRampToValueAtTime(420, t + 0.8); o.frequency.linearRampToValueAtTime(170, t + 2.4);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg); lg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 1.5;
      const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(0.4 * g, t + 0.4); gg.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(f); f.connect(gg); gg.connect(dest); const e = ctx.createGain(); e.gain.value = 0.6; gg.connect(e); e.connect(echoIn);
      o.start(t); lfo.start(t); o.stop(t + 2.7); lfo.stop(t + 2.7); break; }
    case 'growl': { const g = Math.max(0.1, distGain(distOf(pos), 60)); tone(t, 0.9, dest, { type: 'sawtooth', freq: 75, freqEnd: 55, gain: 0.25 * g, attack: 0.1 }); noise(t, 0.9, dest, { type: 'lowpass', freq: 300, gain: 0.4 * g, attack: 0.1, decay: 0.85 }); break; }
    case 'scratch': { const g = Math.max(0.1, distGain(distOf(pos), 50)); for (let i = 0; i < 4; i++) noise(t + i * 0.18, 0.15, dest, { type: 'bandpass', freq: 2500 + i * 300, q: 3, gain: 0.25 * g, attack: 0.02, decay: 0.14 }); break; }
    case 'claw': noise(t, 0.2, dest, { type: 'bandpass', freq: 1800, q: 1.5, gain: 0.7 }); tone(t, 0.3, dest, { type: 'sawtooth', freq: 110, freqEnd: 60, gain: 0.3 }); break;
    case 'bark': noise(t, 0.3, dest, { type: 'bandpass', freq: 600, q: 2, gain: 0.25 * Math.max(0.15, distGain(distOf(pos), 70)), attack: 0.03, decay: 0.28 }); break;
    case 'radio': { // 무전: 지직 + 짧은 삐 소리
      const g = Math.max(0.1, distGain(distOf(pos), 45));
      noise(t, 0.22, dest, { type: 'bandpass', freq: 2400, q: 1.2, gain: 0.22 * g, attack: 0.01, decay: 0.2 });
      tone(t + 0.02, 0.07, dest, { type: 'square', freq: 1450, gain: 0.05 * g });
      noise(t + 0.9, 0.18, dest, { type: 'bandpass', freq: 2100, q: 1.5, gain: 0.18 * g, attack: 0.01, decay: 0.16 });
      break;
    }
    case 'smokePop': { const g = Math.max(0.1, distGain(distOf(pos), 60)); noise(t, 0.12, dest, { type: 'lowpass', freq: 900, gain: 0.5 * g }); noise(t + 0.05, 2.2, dest, { type: 'bandpass', freq: 2600, q: 0.6, gain: 0.16 * g, attack: 0.1, decay: 2.0 }); break; }
    case 'grenadePin': tone(t, 0.05, dest, { type: 'square', freq: 2600, gain: 0.08 }); break;
    case 'chant': { // 광신도 찬송: 낮게 웅얼대는 여러 목소리(모음 소리)
      const g = Math.max(0.05, distGain(distOf(pos), 60));
      for (let i = 0; i < 3; i++) {
        const f0 = [110, 131, 147][i] * (0.98 + Math.random() * 0.04);
        tone(t + i * 0.12, 2.6, dest, { type: 'sawtooth', freq: f0, freqEnd: f0 * 0.94, gain: 0.05 * g, attack: 0.4 });
      }
      noise(t, 2.6, dest, { type: 'bandpass', freq: 700, q: 6, gain: 0.08 * g, attack: 0.5, decay: 2 });
      break;
    }
    case 'horn': { const g = Math.max(0.15, distGain(distOf(pos), 400)); tone(t, 2.2, dest, { type: 'sawtooth', freq: 220, freqEnd: 210, gain: 0.25 * g, attack: 0.15 }); tone(t, 2.2, dest, { type: 'square', freq: 277, freqEnd: 270, gain: 0.08 * g, attack: 0.15 }); break; }
    case 'bounce': noise(t, 0.05, dest, { type: 'bandpass', freq: 1200, gain: 0.3 * distGain(distOf(pos), 40) }); break;
    // 열쇠 짤랑 → 자물쇠 돌아가는 딸깍
    case 'keys': for (let i = 0; i < 3; i++) tone(t + i * 0.07, 0.05, dest, { type: 'triangle', freq: 3200 + Math.random() * 900, gain: 0.05 }); noise(t + 0.9, 0.05, dest, { type: 'bandpass', freq: 2400, gain: 0.3 }); tone(t + 1.2, 0.04, dest, { type: 'square', freq: 900, gain: 0.08 }); break;
    case 'doorOpen': noise(t, 0.7, dest, { type: 'bandpass', freq: 500, q: 3, gain: 0.18, attack: 0.1, decay: 0.55 }); tone(t, 0.7, dest, { type: 'sawtooth', freq: 260, freqEnd: 320, gain: 0.03, attack: 0.1 }); break;
    // 나무·녹슨 문 차기: 둔탁한 쾅 + 덜컹
    case 'kick': { const g = Math.max(0.2, distGain(distOf(pos), 120)); noise(t, 0.25, dest, { type: 'lowpass', freq: 700, gain: 0.9 * g, decay: 0.22 }); tone(t, 0.18, dest, { freq: 110, freqEnd: 60, gain: 0.6 * g }); noise(t + 0.08, 0.2, dest, { type: 'bandpass', freq: 1800, q: 2, gain: 0.25 * g, decay: 0.18 }); break; }
    // 철문: 묵직하게 울리고 꿈쩍 안 함
    case 'kickSteel': { const g = Math.max(0.2, distGain(distOf(pos), 90)); noise(t, 0.12, dest, { type: 'lowpass', freq: 400, gain: 0.7 * g }); tone(t, 0.9, dest, { type: 'triangle', freq: 140, freqEnd: 120, gain: 0.35 * g, decay: 0.85 }); tone(t, 0.6, dest, { type: 'triangle', freq: 620, gain: 0.05 * g }); break; }
    case 'doorBreak': { const g = Math.max(0.2, distGain(distOf(pos), 120)); noise(t, 0.5, dest, { type: 'lowpass', freq: 1200, gain: 1.0 * g, decay: 0.45 }); for (let i = 0; i < 4; i++) noise(t + 0.05 + i * 0.07, 0.08, dest, { type: 'bandpass', freq: 1500 + i * 400, q: 2, gain: 0.3 * g }); tone(t, 0.3, dest, { freq: 90, freqEnd: 40, gain: 0.6 * g }); break; }
    default: break;
  }
}

/** 반복되는 소리(발전기 웅웅, 다리 경보, 가이거). handle.stop() 으로 끈다 */
export function startLoop(kind, pos) {
  if (!ctx) return { stop() {}, setGain() {}, setPos() {} };
  const dest = out(pos);
  const g = ctx.createGain(); g.gain.value = 0; g.connect(dest);
  const nodes = [];
  const t = ctx.currentTime;
  if (kind === 'generator') {
    for (const [f, a] of [[50, 0.4], [100, 0.2], [150, 0.08]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f + Math.random();
      const og = ctx.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(); nodes.push(o);
    }
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
    const ng = ctx.createGain(); ng.gain.value = 0.3; n.connect(f); f.connect(ng); ng.connect(g); n.start(); nodes.push(n);
  } else if (kind === 'alarm') {
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 620;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 1.6;
    const lg = ctx.createGain(); lg.gain.value = 180; lfo.connect(lg); lg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    o.connect(f); f.connect(g); o.start(); lfo.start(); nodes.push(o, lfo);
    const e = ctx.createGain(); e.gain.value = 0.5; g.connect(e); e.connect(echoIn);
  } else if (kind === 'machinery') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 160; f.Q.value = 0.8;
    n.connect(f); f.connect(g); n.start(); nodes.push(n);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 38; const og = ctx.createGain(); og.gain.value = 0.3; o.connect(og); og.connect(g); o.start(); nodes.push(o);
  } else if (kind === 'engine' || kind === 'outboard') {
    // 디젤 공회전(트럭) / 선외기(보트): 낮은 웅웅 + 실린더 박자로 떨리는 소리
    const boat = kind === 'outboard';
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = boat ? 62 : 31;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = boat ? 124.5 : 62.3;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = boat ? 700 : 420;
    const chug = ctx.createGain(); chug.gain.value = 0.55;
    const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = boat ? 14 : 9.5;
    const lg = ctx.createGain(); lg.gain.value = 0.4; lfo.connect(lg); lg.connect(chug.gain);
    const o2g = ctx.createGain(); o2g.gain.value = 0.25; o2.connect(o2g); o2g.connect(f);
    o.connect(f); f.connect(chug); chug.connect(g);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = boat ? 900 : 240; nf.Q.value = 0.9;
    const ng = ctx.createGain(); ng.gain.value = 0.35; n.connect(nf); nf.connect(ng); ng.connect(chug);
    o.start(); o2.start(); lfo.start(); n.start(); nodes.push(o, o2, lfo, n);
  } else if (kind === 'flare') {
    // 신호 플레어: 쉭 하고 타는 소리, 불규칙하게 탁탁 튄다
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
    const fl = ctx.createGain(); fl.gain.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 5.3;
    const lg = ctx.createGain(); lg.gain.value = 0.3; lfo.connect(lg); lg.connect(fl.gain);
    n.connect(f); f.connect(fl); fl.connect(g); n.start(); lfo.start(); nodes.push(n, lfo);
  } else if (kind === 'lift') {
    // 화물 엘리베이터 모터: 낮은 웅 소리 + 가는 고음
    for (const [fq, a, ty] of [[100, 0.35, 'sawtooth'], [200, 0.12, 'sine'], [1240, 0.025, 'sine']]) {
      const o = ctx.createOscillator(); o.type = ty; o.frequency.value = fq;
      const og = ctx.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(); nodes.push(o);
    }
  } else if (kind === 'water') {
    // 배수 터널로 흐르는 물: 낮게 쏴 하는 소리 + 가끔 꿀렁
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.31; const lg = ctx.createGain(); lg.gain.value = 300; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    n.connect(f); f.connect(g); n.start(); nodes.push(n, lfo);
  } else if (kind === 'radio') {
    // 옥상 무전기: 지직거리는 잡음
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2;
    const am = ctx.createGain(); am.gain.value = 0.3;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 0.7; const lg = ctx.createGain(); lg.gain.value = 0.25; lfo.connect(lg); lg.connect(am.gain); lfo.start();
    n.connect(f); f.connect(am); am.connect(g); n.start(); nodes.push(n, lfo);
  } else if (kind === 'wind') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 200; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    n.connect(f); f.connect(g); n.start(); nodes.push(n, lfo);
  }
  return {
    pos,
    setGain(v) { g.gain.setTargetAtTime(v, ctx.currentTime, 0.1); },
    setPos(p) { if (dest.positionX) { dest.positionX.value = p[0]; dest.positionY.value = p[1]; dest.positionZ.value = p[2]; } },
    stop() { g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); setTimeout(() => nodes.forEach((n) => { try { n.stop(); } catch (e) { /* 이미 멈춤 */ } }), 1200); },
  };
}
/** 거리 감쇠 값(반복 소리 크기 조절용) */
export function loopGainFor(pos, radius) { return distGain(distOf(pos), radius); }

/** 가이거 계수기: rate = 초당 딱딱 횟수 */
let geigerTimer = 0;
export function updateGeiger(dt, rate) {
  if (!ctx || rate <= 0.2) return;
  geigerTimer -= dt;
  while (geigerTimer <= 0) {
    const t = ctx.currentTime + Math.random() * 0.02;
    noise(t, 0.012, sfx, { type: 'highpass', freq: 2500, gain: 0.35, attack: 0.0005, decay: 0.008 });
    geigerTimer += -Math.log(1 - Math.random()) / rate; // 무작위(푸아송) 간격
  }
}
