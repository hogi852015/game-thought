// 레이드 HUD. 하드코어라 숫자 탄약 표시·히트마커·크로스헤어가 없다. 필요한 것만 잠깐 보여 준다.
import { BAL, ITEMS } from '../core/data.js';
import { PART_IDS } from '../sim/body.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = $('hud');
    this.notes = $('notes'); this.big = $('big-note'); this.sub = $('subtitle'); this.prompt = $('prompt');
    this.center = $('center-progress'); this.centerLabel = $('center-label'); this.ring = $('ring-fg');
    this.status = $('status'); this.bodyFig = $('body-fig'); this.extractEl = $('extract');
    this.vignette = $('vignette'); this.suppressEl = $('suppress'); this.dmgDir = $('dmg-dir'); this.stam = $('stamina-fill'); this.extractList = $('extract-list');
    this.bigT = 0; this.subT = 0; this.extractListT = 0;
    this.buildBody();
  }
  buildBody() {
    this.bodyFig.innerHTML = '';
    const layout = { head: [22, 0, 16, 16], thorax: [16, 18, 28, 30], armL: [4, 18, 10, 30], armR: [46, 18, 10, 30], legL: [17, 50, 12, 34], legR: [31, 50, 12, 34] };
    this.partEls = {};
    for (const p of PART_IDS) {
      const d = document.createElement('div'); d.className = 'bp';
      const [x, y, w, h] = layout[p];
      Object.assign(d.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      this.bodyFig.appendChild(d); this.partEls[p] = d;
    }
  }
  startRaid() { this.root.classList.add('on'); this.notes.innerHTML = ''; this.big.style.opacity = 0; }
  endRaid() { this.root.classList.remove('on'); }

  note(text, secs = 3.5) {
    const n = document.createElement('div'); n.className = 'note'; n.textContent = text;
    this.notes.appendChild(n);
    setTimeout(() => n.classList.add('fade'), secs * 1000);
    setTimeout(() => n.remove(), secs * 1000 + 800);
    while (this.notes.children.length > 6) this.notes.firstChild.remove();
  }
  bigNote(text) { this.big.textContent = text; this.big.style.opacity = 1; this.bigT = 3; }
  subtitle(text) { this.sub.textContent = text; this.sub.style.opacity = 1; this.subT = 3; }
  damage(from, p, r) {
    this.vignette.style.opacity = r.blocked ? 0.35 : 0.75;
    // 피격 방향 표시
    const a = Math.atan2(from[0] - p.pos[0], from[2] - p.pos[2]);
    const rel = a - Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw));
    this.dmgDir.style.transform = `translate(-50%,-50%) rotate(${-rel}rad)`;
    this.dmgDir.style.opacity = 1;
  }
  extract(info) {
    if (!info) { this.extractEl.style.display = 'none'; return; }
    this.extractEl.style.display = 'block';
    this.extractEl.textContent = info.blocked ? `${info.name}: ${info.blocked}` : `${info.name} — 탈출까지 ${Math.max(0, info.left).toFixed(1)}초`;
  }
  showExtracts(raid) {
    const t = Math.max(0, raid.timeLeft);
    const mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    const rows = raid.map.extracts.map((e) => `<div>${e.name}${e.requires === 'power' ? (raid.power ? ' <span class="ok">(전력 있음)</span>' : ' <span class="bad">(전력 필요)</span>') : ''}</div>`).join('');
    this.extractList.innerHTML = `<div class="time">${raid.night ? '밤 · ' : ''}남은 시간 ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}</div>${rows}`;
    this.extractList.style.opacity = 1; this.extractListT = 5;
  }
  update(raid, dt) {
    const p = raid.player, w = raid.weapons;
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.big.style.opacity = 0;
    if (this.subT > 0 && (this.subT -= dt) <= 0) this.sub.style.opacity = 0;
    if (this.extractListT > 0 && (this.extractListT -= dt) <= 0) this.extractList.style.opacity = 0;
    this.vignette.style.opacity = Math.max(0, parseFloat(this.vignette.style.opacity || 0) - dt * 0.8);
    this.dmgDir.style.opacity = Math.max(0, parseFloat(this.dmgDir.style.opacity || 0) - dt * 0.7);
    // 조준경: 4배율은 정조준이 거의 끝나면 조준경 화면(총 모델은 숨김), 점 조준경은 빨간 점
    const ret = w.stats?.reticle;
    const inScope = ret === 'scope' && w.adsT > 0.85;
    if (!this.scopeEl) { this.scopeEl = document.getElementById('scope-overlay'); this.dotEl = document.getElementById('reddot'); }
    this.scopeEl.style.display = inScope ? 'block' : 'none';
    this.dotEl.style.display = ret === 'dot' && w.adsT > 0.6 ? 'block' : 'none';
    w.gunPivot.visible = !inScope;
    // 제압: 화면 가장자리가 어두워진다
    this.suppressEl.style.opacity = String(Math.min(1, p.suppression * BAL.suppression.vignette));
    // 가운데 진행도: 삽탄(12/30) 또는 행동 진행
    const L = w.loadingProgress();
    let frac = null, label = '';
    if (L) { frac = L.n / L.cap; label = L.unload ? `탄 빼는 중 ${L.n}/${L.cap}` : `삽탄 ${L.n}/${L.cap}`; }
    else if (p.action) { frac = p.action.progress ? p.action.progress() : p.action.t / p.action.dur; label = p.action.label ? p.action.label() : p.action.name; }
    else if (w.busy && ['reload', 'magcheck', 'chambercheck'].includes(w.busy.kind)) { frac = w.busy.t / w.busy.dur; label = { reload: '재장전', magcheck: '탄창 확인', chambercheck: '약실 확인' }[w.busy.kind]; }
    if (frac != null) {
      this.center.style.display = 'block';
      this.ring.style.strokeDashoffset = String(113 * (1 - Math.min(1, frac)));
      this.centerLabel.textContent = label;
    } else this.center.style.display = 'none';
    // 상호작용 안내
    const f = raid.focus;
    this.prompt.style.display = f && !raid.ui.inventoryOpen && !p.action ? 'block' : 'none';
    if (f) this.prompt.textContent = `[F] ${f.label}`;
    // 몸
    for (const part of PART_IDS) {
      const fr = Math.max(0, p.body.hp[part]) / p.body.max[part];
      const e = this.partEls[part];
      e.style.background = fr <= 0 ? '#111' : fr < 0.35 ? '#a22' : fr < 0.7 ? '#b80' : '#5a7a4a';
      e.classList.toggle('bleed', !!p.body.bleed[part]);
      e.classList.toggle('frac', !!p.body.fracture[part]);
    }
    const st = [];
    if (p.body.bleeding().length) st.push('<span class="bad">출혈</span>');
    if (p.body.fractured().length) st.push('<span class="bad">골절</span>');
    if (p.body.painkiller > 0) st.push('<span>진통제</span>');
    const rl = p.radLevel(); if (rl) st.push(`<span class="rad">${rl.name}</span>`);
    if (p.radRate > 0.05) st.push(`<span class="rad">오염 구역</span>`);
    if (p.energy != null) {
      const low = BAL.survival.lowAt;
      if (p.energy <= 0) st.push('<span class="bad">굶주림</span>'); else if (p.energy < low) st.push('<span class="warn">배고픔</span>');
      if (p.hydration <= 0) st.push('<span class="bad">탈수</span>'); else if (p.hydration < low) st.push('<span class="warn">목마름</span>');
      for (const bf of p.buffs || []) st.push(`<span class="${bf.swayMul > 1 ? 'warn' : 'ok'}">${bf.name} ${Math.ceil(bf.t)}초</span>`);
    }
    const wt = p.weight(); if (wt > BAL.player.weight.heavy) st.push(`<span class="warn">무거움 ${wt.toFixed(0)}kg</span>`);
    if (p.iodine > 0) st.push('<span>요오드</span>');
    const m = raid.loadout.equip.mask; if (m && m.filter > 0 && p.radRate > 0.05) st.push(`<span>필터 ${Math.ceil(m.filter)}s</span>`);
    if (p.flashlight) st.push('<span>손전등</span>');
    if (raid.nvgOn) st.push('<span>야간투시경</span>');
    else if (raid.night && raid.lit) st.push('<span class="warn">조명 아래</span>');
    if (p.crouchTarget) st.push('<span>앉음</span>');
    if (p.breath.holding) st.push('<span>숨 참음</span>');
    else if (p.breath.outOfBreath > 0.3) st.push('<span class="warn">숨 가쁨</span>');
    if (w.shoulder < 0) st.push('<span>좌수</span>');
    const wname = w.inst ? ITEMS[w.inst.id].short : '맨손';
    st.push(`<span class="weap">${wname}${w.shellPref ? ' · ' + ITEMS[w.shellPref].short : ''}</span>`);
    this.status.innerHTML = st.join('');
    this.stam.style.width = `${(p.stamina / BAL.player.stamina.max) * 100}%`;
    // 방사능 시야 흐림
    const blur = rl ? rl.blur : 0;
    const fx = [];
    if (blur) fx.push(`blur(${blur * 0.6}px) sepia(${Math.min(0.5, blur * 0.12)})`);
    if (raid.nvgOn) fx.push('grayscale(1) sepia(1) hue-rotate(60deg) saturate(1.7) brightness(0.95) contrast(1.3)'); // 야간투시경: 초록 화면
    raid.app.canvas.style.filter = fx.join(' ');
  }
}
