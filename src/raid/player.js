// 플레이어: 이동(걷기·달리기·앉기·점프), 시점, 스태미나, 무게, 부위별 체력, 방사능, 의약품 사용.
import * as THREE from 'three';
import { BAL, ITEMS } from '../core/data.js';
import { Body } from '../sim/body.js';
import { loadoutWeight, carryGrids, consumeItem, findItems, removeFrom } from '../sim/inventory.js';
import { playStep, playUI } from '../core/audio.js';
import { clamp, lerp } from '../core/rng.js';
import { Breath } from '../sim/aim.js';
import { medLeft, medNeeds, medStep } from '../sim/meds.js';
import { survivalNow, drainSurvival, survivalStaminaMul } from '../sim/survival.js';

const P = BAL.player;

export class Player {
  constructor(raid, spawn, profile) {
    this.raid = raid;
    this.pos = [spawn.pos[0], spawn.y ?? raid.col.groundAt(spawn.pos[0], spawn.pos[1]), spawn.pos[1]];
    this.vel = [0, 0, 0];
    this.yaw = THREE.MathUtils.degToRad(spawn.yaw ?? 0); this.pitch = 0;
    this.crouch = 0; this.crouchTarget = 0;
    this.lean = 0; this.leanMax = 1; // -1 왼쪽 ~ 1 오른쪽. leanMax: 벽에 막혀 갈 수 있는 만큼
    this.moveState = { onGround: true };
    this.stamina = P.stamina.max; this.staminaDelay = 0;
    this.body = profile.body || new Body(); // 트랜짓: 앞 맵의 몸(출혈·골절 포함) 그대로
    if (!profile.body && profile.health) { Object.assign(this.body.hp, profile.health.hp); Object.assign(this.body.max, profile.health.max); }
    this.dose = profile.dose || 0;
    this.iodine = 0;
    // 에너지·수분: 트랜짓이면 앞 맵 값, 본 캐릭터면 저장값(은신처 회복 반영), 두 번째 캐릭터는 가득
    const sv = profile.energy != null ? profile : profile.loadout ? survivalNow(profile) : { energy: BAL.survival.max, hydration: BAL.survival.max };
    this.energy = sv.energy; this.hydration = sv.hydration;
    this.buffs = []; // 음식 버프 { name, t, ...효과 }
    this.action = null; // 의약품 사용 등 시간 걸리는 행동
    this.stepDist = 0;
    this.speedNow = 0;
    this.flashlight = false;
    this.lastHurt = -10;
    this.radRate = 0;
    this.sprinting = false;
    // 조준 흔들림 재료: 달린 직후 숨참(exert), 제압(suppression), 숨참기(breath)
    this.exert = 0;
    this.suppression = 0; this.lastSuppressed = -10;
    this.breath = new Breath();
  }
  /** 적 탄이 스치거나 근처에 박히면 제압이 쌓인다(최대 1) */
  addSuppression(x) {
    if (x <= 0 || this.body.dead) return;
    this.suppression = Math.min(1, this.suppression + x);
    this.lastSuppressed = this.raid.time;
  }
  get loadout() { return this.raid.loadout; }
  eyeHeight() { return lerp(P.height - 0.1, P.crouchHeight - 0.1, this.crouch); }
  eye() {
    const [ox, oz] = this.leanOffset(1);
    return [this.pos[0] + ox, this.pos[1] + this.eyeHeight() - Math.abs(this.lean) * P.lean.drop, this.pos[2] + oz];
  }
  /** 기울이기로 옆으로 나간 거리(월드 x,z). k: 머리 1, 가슴은 그보다 덜 */
  leanOffset(k = 1) {
    const d = this.lean * P.lean.offset * k;
    return [Math.cos(this.yaw) * d, -Math.sin(this.yaw) * d];
  }
  /** 적이 노리는 가슴 높이 점(기울이면 같이 옮겨진다) */
  chest() {
    const [ox, oz] = this.leanOffset(P.lean.chestK);
    return [this.pos[0] + ox, this.pos[1] + this.eyeHeight() - 0.45, this.pos[2] + oz];
  }
  forward() { return [-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)]; }
  weight() { return loadoutWeight(this.loadout); }

  surface() {
    const [x, y, z] = this.pos, map = this.raid.map, r = map.river;
    if (r && x > r.x0 && x < r.x1) {
      for (const c of r.crossings) if (z > c.z0 && z < c.z1) return c.kind === 'ford' ? 'water' : c.kind === 'drain' ? 'concrete' : 'metal';
    }
    if (this.raid.insideAt(x, y, z)) return 'concrete';
    if (this.pos[1] - this.raid.col.groundAt(x, z) > 0.3) return 'metal';
    return 'dirt';
  }
  indoors() {
    const [x, y, z] = this.pos;
    return this.raid.insideAt(x, y, z) || this.raid.inDark(x, z, y);
  }

  speedMul() {
    let m = 1;
    const w = this.weight(), W = P.weight;
    if (w > W.heavy) m *= W.heavySpeedMul;
    if (w > W.overloaded) m *= 0.6;
    if (this.loadout.equip.suit) m *= ITEMS[this.loadout.equip.suit.id].speedMul || 1;
    if (this.body.legFractured() && this.body.painkiller <= 0) m *= 0.7;
    if (this.surface() === 'water') m *= 0.7;
    const wh = this.raid.weapons;
    if (wh?.loading) m *= BAL.magazines.loadMoveMul;
    if (this.action?.moveMul) m *= this.action.moveMul;
    return m;
  }
  canSprint() {
    if (this.weight() > P.weight.noSprintAbove) return false;
    if (this.body.legFractured() && this.body.painkiller <= 0) return false;
    if (this.raid.weapons?.loading) return false;
    return this.stamina > 2;
  }
  staminaMax() {
    let m = P.stamina.max;
    for (const t of BAL.radiation.thresholds) if (this.dose >= t.dose && t.staminaMul) m = P.stamina.max * t.staminaMul;
    return m * survivalStaminaMul(this);
  }
  /** 음식 버프 효과를 곱한 값(예: 'swayMul', 'staminaRegenMul') */
  buffMul(key) { let m = 1; for (const b of this.buffs) if (b[key]) m *= b[key]; return m; }
  updateSurvival(dt) {
    if (this.raid.isHideout) return; // 은신처 걷기 중에는 안 준다
    const dmg = drainSurvival(this, dt, { sprinting: this.sprinting, heavy: this.weight() > P.weight.heavy, contaminated: this.radRate > 0.05 });
    if (dmg > 0) this.body.applyDamage('thorax', dmg, this.energy <= 0 && this.hydration <= 0 ? '굶주림과 탈수' : this.energy <= 0 ? '굶주림' : '탈수');
    for (const b of this.buffs) {
      b.t -= dt;
      if (b.t <= 0 && b.afterHydration) { this.hydration = Math.max(0, this.hydration + b.afterHydration); this.raid.hud.note(`${b.name} 효과가 끝났다. 목이 마르다`, 2); }
    }
    this.buffs = this.buffs.filter((b) => b.t > 0);
    // 처음 낮아질 때 한 번 알린다
    const low = BAL.survival.lowAt;
    for (const [k, name] of [['energy', '배가 고프다'], ['hydration', '목이 마르다']]) {
      const warnKey = `_warn_${k}`;
      if (this[k] < low && !this[warnKey]) { this[warnKey] = true; this.raid.hud.note(`${name} (스태미나 감소)`, 3); }
      if (this[k] >= low + 5) this[warnKey] = false;
    }
  }

  update(dt, input, uiOpen) {
    const raid = this.raid;
    const body = this.body;
    // 시점
    if (!uiOpen) {
      const sens = 0.0022 * (raid.settings.sensitivity ?? 1) * (raid.weapons ? raid.weapons.sensitivityScale() : 1);
      this.yaw -= input.mouseDX * sens;
      this.pitch = clamp(this.pitch - input.mouseDY * sens, -1.55, 1.55);
    }
    // 앉기
    if (!uiOpen && (input.wasPressed('KeyC') || input.wasPressed('ControlLeft'))) this.crouchTarget = this.crouchTarget ? 0 : 1;
    this.crouch += (this.crouchTarget - this.crouch) * Math.min(1, dt * 8);
    this.updateLean(dt, input, uiOpen);

    // 이동 입력
    let mx = 0, mz = 0;
    if (!uiOpen) {
      if (input.isDown('KeyW')) mz -= 1; if (input.isDown('KeyS')) mz += 1;
      if (input.isDown('KeyA')) mx -= 1; if (input.isDown('KeyD')) mx += 1;
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }
    const wantSprint = !uiOpen && input.isDown('ShiftLeft') && mz < 0 && this.crouchTarget === 0 && !(raid.weapons?.ads);
    this.sprinting = wantSprint && this.canSprint() && len > 0;
    let speed = this.crouch > 0.5 ? P.crouchSpeed : this.sprinting ? P.sprintSpeed : P.walkSpeed;
    if (raid.weapons?.ads) speed *= P.adsSpeedMul;
    speed *= this.speedMul();
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = (mx * cos + mz * sin) * speed, wz = (-mx * sin + mz * cos) * speed;
    const accel = this.moveState.onGround ? 12 : 2;
    this.vel[0] += (wx - this.vel[0]) * Math.min(1, dt * accel);
    this.vel[2] += (wz - this.vel[2]) * Math.min(1, dt * accel);
    if (!uiOpen && input.wasPressed('Space') && this.moveState.onGround && this.stamina > P.stamina.jumpCost && !raid.weapons?.loading) {
      this.vel[1] = P.jumpSpeed * (this.body.legFractured() ? 0.6 : 1);
      this.stamina -= P.stamina.jumpCost; this.staminaDelay = P.stamina.regenDelay;
      this.exert = Math.min(1, this.exert + 0.12);
      this.crouchTarget = 0;
    }
    this.vel[1] -= P.gravity * dt;
    const h = lerp(P.height, P.crouchHeight, this.crouch);
    const res = raid.col.moveCharacter(this.pos, this.vel, dt, P.radius, h, P.stepHeight, this.moveState);
    if (res.fell > 0.3) this.onLand(res.fell);

    // 스태미나
    if (this.sprinting) { this.stamina -= P.stamina.sprintDrain * dt * (this.weight() > P.weight.heavy ? 1.4 : 1); this.staminaDelay = P.stamina.regenDelay; }
    else if (this.staminaDelay > 0) this.staminaDelay -= dt;
    else this.stamina = Math.min(this.staminaMax(), this.stamina + P.stamina.regen * this.buffMul('staminaRegenMul') * dt);
    this.stamina = Math.max(0, Math.min(this.stamina, this.staminaMax()));
    this.updateBreath(dt, input, uiOpen);

    // 발소리 (AI도 듣는다)
    this.speedNow = Math.hypot(this.vel[0], this.vel[2]);
    if (this.moveState.onGround && this.speedNow > 0.5) {
      this.stepDist += this.speedNow * dt;
      const stride = this.sprinting ? 2.4 : this.crouch > 0.5 ? 1.1 : 1.7;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        const surf = this.surface();
        const kind = this.sprinting ? 'run' : this.crouch > 0.5 ? 'crouch' : 'walk';
        let radius = BAL.sounds[kind];
        if (surf === 'metal' || surf === 'water') radius *= 1.4;
        if (this.body.legFractured()) radius *= 1.5;
        raid.emitSound(this.pos, radius, 'step', 'player');
        playStep(surf, null, this.sprinting ? 1.2 : this.crouch > 0.5 ? 0.45 : 0.8, true);
      }
    }

    // 몸 상태
    body.update(dt);
    this.updateRadiation(dt);
    this.updateSurvival(dt);
    this.updateAction(dt, input);
    if (input.wasPressed('KeyT') && !uiOpen) { this.flashlight = !this.flashlight; playUI('click'); }
    if (body.dead) raid.onPlayerDeath(body.killedBy);
  }

  // 달린 직후 숨참·숨참기(정조준 중 Shift)·제압 풀림
  updateBreath(dt, input, uiOpen) {
    const S = BAL.sway, SU = BAL.suppression;
    if (this.sprinting) this.exert = Math.min(1, this.exert + dt / S.sprintFillSeconds);
    else this.exert = Math.max(0, this.exert - dt / S.calmSeconds);
    const shift = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const want = !uiOpen && !!this.raid.weapons?.ads && shift;
    const { staminaCost, event } = this.breath.update(dt, want, this.stamina);
    if (staminaCost > 0) { this.stamina = Math.max(0, this.stamina - staminaCost); this.staminaDelay = P.stamina.regenDelay; }
    if (event === 'hold') playUI('inhale');
    else if (event === 'release') playUI('exhale');
    else if (event === 'gasp') { playUI('gasp'); this.raid.hud.note('숨이 찬다', 2); }
    if (this.raid.time - this.lastSuppressed > SU.delaySeconds) this.suppression = Math.max(0, this.suppression - SU.decayPerSecond * dt);
  }

  // 기울이기: Q 왼쪽, E 오른쪽(누르고 있는 동안). 달리면 풀린다. 벽이 있으면 그만큼만 나간다.
  updateLean(dt, input, uiOpen) {
    let want = 0;
    if (!uiOpen && !this.sprinting) {
      if (input.isDown('KeyQ')) want -= 1;
      if (input.isDown('KeyE')) want += 1;
    }
    // 머리가 벽을 뚫지 않게: 기울인 쪽으로 광선을 쏴서 막히면 줄인다
    if (want) {
      const base = [this.pos[0], this.pos[1] + this.eyeHeight(), this.pos[2]];
      const dir = [Math.cos(this.yaw) * want, 0, -Math.sin(this.yaw) * want];
      const reach = P.lean.offset + P.lean.headRadius;
      const hit = this.raid.col.raycast(base, dir, reach, LEAN_BLOCK);
      const room = hit ? Math.max(0, hit.t - P.lean.headRadius) / P.lean.offset : 1;
      want *= Math.min(1, room);
    }
    this.lean += (want - this.lean) * Math.min(1, dt * P.lean.speed);
    if (Math.abs(this.lean) < 0.002 && !want) this.lean = 0;
  }
  /** 카메라 기울기(라디안) */
  leanRoll() { return -this.lean * THREE.MathUtils.degToRad(P.lean.rollDeg); }

  onLand(h) {
    this.raid.emitSound(this.pos, BAL.sounds.jumpLand, 'land', 'player');
    playStep(this.surface(), null, 1.3, true);
    const safe = BAL.body.fallSafeHeight;
    if (h > safe) {
      const dmg = (h - safe) * BAL.body.fallDamagePerMeter;
      for (const leg of ['legL', 'legR']) this.body.applyDamage(leg, dmg / 2, '추락');
      if (Math.random() < 0.3 + (h - safe) * 0.2) this.body.addFracture(Math.random() < 0.5 ? 'legL' : 'legR');
      this.raid.effects.shake(0.4);
      playUI('hurt');
      this.raid.hud.note('높은 곳에서 떨어졌다');
    }
  }

  radProtection() {
    let p = 1;
    const m = this.loadout.equip.mask, s = this.loadout.equip.suit;
    if (m && m.filter > 0) p *= 1 - ITEMS[m.id].radProtect;
    if (s) p *= 1 - ITEMS[s.id].radProtect;
    return p;
  }
  updateRadiation(dt) {
    const rate = this.raid.radRateAt(this.pos[0], this.pos[2]);
    this.radRate = rate;
    const m = this.loadout.equip.mask;
    if (rate > 0.05 && m) {
      if (m.filter > 0) m.filter = Math.max(0, m.filter - dt);
      if (m.filter <= 0 && !this.action) {
        // 필터가 다 닳으면 가진 필터로 자동 교체(3초)
        const grids = carryGrids(this.loadout);
        if (findItems(grids, (o) => o.id === 'filter').length && !this._filterWarned) {
          this.startAction({ name: '필터 교체', dur: 3, moveMul: 0.6, onDone: () => { consumeItem(grids, 'filter', 1); m.filter = ITEMS.filter.seconds; this.raid.hud.note('방독면 필터를 갈았다'); } });
        } else if (!this._filterWarned) { this.raid.hud.note('방독면 필터가 다 닳았다'); this._filterWarned = true; }
      }
    }
    let gain = rate * this.radProtection() * dt;
    if (this.iodine > 0) { gain *= BAL.radiation.iodineMul; this.iodine -= dt; }
    this.dose = Math.min(BAL.radiation.maxDose, this.dose + gain);
    for (const t of BAL.radiation.thresholds) if (this.dose >= t.dose && t.damagePerSecond) this.body.applyDamage('thorax', t.damagePerSecond * dt * 0.5, '방사선 피폭');
  }
  radLevel() {
    let cur = null;
    for (const t of BAL.radiation.thresholds) if (this.dose >= t.dose) cur = t;
    return cur;
  }

  // ---------- 시간 걸리는 행동(치료 등) ----------
  startAction(a) {
    if (this.action) return false;
    this.action = { t: 0, ...a };
    return true;
  }
  cancelAction(reason) {
    if (!this.action) return;
    if (reason) this.raid.hud.note(`${this.action.name} 취소`);
    this.action = null;
  }
  updateAction(dt, input) {
    const a = this.action;
    if (!a) return;
    if (input.wasPressed('Mouse0') && !this.raid.ui.inventoryOpen && a.cancelOnFire !== false) { this.cancelAction(true); return; }
    // 구급상자처럼 움직이면 멈추는 행동
    if (a.cancelOnMove && (['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((k) => input.isDown(k)) || input.wasPressed('Space'))) { a.onStop?.(); this.action = null; return; }
    a.t += dt;
    if (a.onTick) { if (a.onTick(dt)) this.action = null; return; }
    if (a.t >= a.dur) { this.action = null; a.onDone?.(); }
  }

  /** 의약품·방사능 약 사용 */
  useItem(inst, grid) {
    const d = ITEMS[inst.id], b = this.body;
    if (d.medHp) return this.useMedkit(inst, grid);
    if (d.type === 'food') return this.eat(inst, grid);
    let ok = false, why = '';
    if (d.stopsBleed && b.bleeding().length) ok = true;
    if (d.fixesFracture) { ok = b.fractured().length > 0; why = '골절이 없다'; }
    if (d.heal && b.total() < b.maxTotal()) ok = true;
    if (d.restoresLimb) { ok = PART_DESTROYED(b); why = '파괴된 부위가 없다'; }
    if (d.painkillerSeconds) ok = true;
    if (d.iodineSeconds) ok = true;
    if (d.doseReduce) { ok = this.dose > 1; why = '피폭되지 않았다'; }
    if (!ok && d.stopsBleed && !d.heal) why = '출혈이 없다';
    if (!ok && d.heal) why = '다친 곳이 없다';
    if (!ok) { this.raid.hud.note(why || '쓸 필요가 없다'); return; }
    this.startAction({
      name: d.name, dur: d.useTime, moveMul: 0.55,
      onDone: () => {
        if (!grid.items.includes(inst)) return;
        if (d.stopsBleed) while (b.stopBleed()) if (!d.heal) break;
        if (d.fixesFracture) b.fixFracture();
        if (d.heal) b.heal(d.heal);
        if (d.restoresLimb) b.restoreLimb();
        if (d.painkillerSeconds) b.painkiller = d.painkillerSeconds;
        if (d.iodineSeconds) this.iodine = d.iodineSeconds;
        if (d.doseReduce) this.dose = Math.max(0, this.dose - d.doseReduce);
        removeFrom(grid, inst);
        this.raid.hud.note(`${d.name} 사용`);
        this.raid.ui.refresh();
      },
    });
    playUI('zip');
  }

  /** 구급상자: 출혈 → (골절) → 가장 다친 부위 순으로 계속 치료. 움직이거나 쏘면 멈추고 쓴 만큼만 깎인다 */
  useMedkit(inst, grid) {
    const d = ITEMS[inst.id], b = this.body;
    if (!medNeeds(b, inst)) { this.raid.hud.note(b.fractured().length && !d.fractureCost ? '이 구급상자로는 골절을 못 고친다' : '치료할 곳이 없다'); return; }
    const st = {};
    const finish = (msg) => {
      if (medLeft(inst) <= 0) { removeFrom(grid, inst); msg = `${d.name}을(를) 다 썼다`; }
      if (msg) this.raid.hud.note(msg);
      this.raid.ui.refresh();
    };
    const ok = this.startAction({
      name: d.name, dur: 1, moveMul: 0, cancelOnMove: true,
      label: () => `${d.name} 치료 중 (남은 ${Math.ceil(medLeft(inst))}) · 움직이면 멈춘다`,
      progress: () => medLeft(inst) / d.medHp,
      onTick: (dt) => {
        if (!grid.items.includes(inst)) return true;
        const r = medStep(b, inst, st, dt);
        if (r.note) this.raid.hud.note(r.note, 1.5);
        if (r.done) { finish(`${d.name}: 치료 끝`); return true; }
        return false;
      },
      onStop: () => finish(`${d.name}: 치료를 멈췄다`),
    });
    if (ok) playUI('zip'); else this.raid.hud.note('다른 행동 중이다');
  }
  /** 음식·음료: 게이지 회복 + 버프 */
  eat(inst, grid) {
    const d = ITEMS[inst.id];
    const ok = this.startAction({
      name: d.name, dur: d.useTime, moveMul: 0.7,
      onDone: () => {
        if (!grid.items.includes(inst)) return;
        const max = BAL.survival.max;
        if (d.energy) this.energy = Math.max(0, Math.min(max, this.energy + d.energy));
        if (d.hydration) this.hydration = Math.max(0, Math.min(max, this.hydration + d.hydration));
        if (d.painkillerSeconds) this.body.painkiller = Math.max(this.body.painkiller, d.painkillerSeconds);
        if (d.doseReduce) this.dose = Math.max(0, this.dose - d.doseReduce);
        if (d.buff) { this.buffs = this.buffs.filter((x) => x.name !== d.buff.name); this.buffs.push({ ...d.buff, t: d.buff.seconds }); }
        removeFrom(grid, inst);
        this.raid.hud.note(`${d.name}을(를) ${d.energy > (d.hydration || 0) ? '먹었다' : '마셨다'}`);
        this.raid.ui.refresh();
      },
    });
    if (ok) playUI('zip'); else this.raid.hud.note('다른 행동 중이다');
  }

  /** H키: 지금 가장 필요한 치료를 알아서 한다 */
  quickHeal() {
    const grids = carryGrids(this.loadout);
    const b = this.body;
    const find = (pred) => findItems(grids, (o) => pred(ITEMS[o.id]))[0];
    let pick = null;
    if (b.bleeding().length) pick = find((d) => d.id === 'tourniquet') || find((d) => d.id === 'bandage') || find((d) => d.stopsBleed);
    if (!pick && b.fractured().length) pick = find((d) => d.fixesFracture && !d.medHp) || find((d) => d.fractureCost);
    if (!pick && b.total() < b.maxTotal() - 5) pick = find((d) => d.medHp) || find((d) => d.heal);
    if (!pick) { this.raid.hud.note(b.bleeding().length || b.fractured().length ? '맞는 의약품이 없다' : '치료할 곳이 없다'); return; }
    this.useItem(pick.inst, pick.grid);
  }
}
// 머리를 막는 것: 보이는 단단한 물체(강물·맵 끝 같은 안 보이는 벽은 빼고)
const LEAN_BLOCK = (b) => b.move && b.visible !== false;
const PART_DESTROYED = (b) => Object.keys(b.hp).some((p) => b.hp[p] <= 0);
