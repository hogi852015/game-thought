// 인간 적 AI. 상태: 순찰 → 의심(확인하러 감) → 전투 → 수색 → 복귀, (밴딧) 후퇴, 사망.
// 인지(시야 게이지·청각)는 정해진 주기로 블랙보드에 쓰고, 판단은 0.3초마다 그 값을 읽는다.
// 표적은 플레이어만이 아니다: 적대 팩션 NPC 도 보고 쏜다(PMC ↔ 밴딧·광신도, 청소부는 구역 침입자). 표적마다 발견 게이지가 따로 찬다.
// 분대 전술 팩션(PMC)은 squadObj(src/raid/squad.js)가 순찰 대열·무전·역할(제압·우회·엄호)·연막 후퇴를 맡는다.
import * as THREE from 'three';
import { BAL, ENEMIES, WEAPONS, AMMO, ITEMS, MODS } from '../core/data.js';
import { weaponStats } from '../sim/mods.js';
import { Body } from '../sim/body.js';
import { newItem, makeGrid, autoInsert } from '../sim/inventory.js';
import { rollLoot } from '../sim/loot.js';
import { pickWeighted, rand, randInt, chance, clamp } from '../core/rng.js';
import { playGunshot, playUI } from '../core/audio.js';
import { dropAt, flightTime } from '../sim/ballistics.js';
import { enemySightRange, detectTimeMul, litAt } from '../sim/night.js';
import { npcHostile, fightsNpcs, compassWord, fillBark } from '../sim/factions.js';

const AI = BAL.ai;
const HR = BAL.ai.hitReact;
const deg = THREE.MathUtils.degToRad;
const SQ = BAL.ai.squad;
const isDead = (t) => !t || t.dead || t.body?.dead;

// 부위 히트박스 (지역 좌표: 발=0, 앞=-z)
const HEAD_RADIUS = 0.13; // 도탄 계산용 헬멧 반지름(m)
export const HITBOXES = {
  head: { c: [0, 1.63, 0], s: [0.24, 0.26, 0.25] },
  thorax: { c: [0, 1.2, 0], s: [0.44, 0.62, 0.27] },
  armL: { c: [-0.3, 1.2, -0.06], s: [0.13, 0.58, 0.14] },
  armR: { c: [0.3, 1.2, -0.06], s: [0.13, 0.58, 0.14] },
  legL: { c: [-0.12, 0.45, 0], s: [0.17, 0.9, 0.18] },
  legR: { c: [0.12, 0.45, 0], s: [0.17, 0.9, 0.18] },
};

export class Enemy {
  constructor(raid, spec, idx) {
    this.raid = raid; this.idx = idx;
    this.factionId = spec.faction;
    this.squad = spec.squad ?? `solo${idx}`;
    this.f = ENEMIES.factions[spec.faction];
    this.home = [spec.pos[0], spec.pos[1]];
    this.patrolRadius = spec.patrolRadius ?? 12;
    // 구역을 지키는 적: 청소부(팩션 전체) 또는 맵에서 leash 를 준 분대(PMC 경비 분대). 구역 밖으로는 쫓아가지 않는다
    this.leash = spec.leash ?? this.f.leash;
    this.holdZone = !!this.f.holdZone || spec.leash != null;
    // 건물 안 자리는 [x, z, 층 높이] (계단참·복도)
    this.homeY = spec.pos[2] ?? raid.col.groundAt(spec.pos[0], spec.pos[1]);
    this.pos = [spec.pos[0], this.homeY + (spec.pos[2] != null ? 0.05 : 0), spec.pos[1]];
    this.chantT = this.f.chantEvery ? rand(3, this.f.chantEvery[1]) : 0;
    this.vel = [0, 0, 0];
    this.yaw = rand(0, Math.PI * 2);
    this.moveState = { onGround: true };
    this.body = new Body();
    const lo = pickWeighted(this.f.loadouts);
    this.loadoutRole = lo.role || null; // 분대 역할 나눌 때 참고(SMG = 우회, 지정사수 = 엄호)
    this.weapon = newItem(lo.weapon);
    this.wdef = WEAPONS[lo.weapon];
    this.ammoId = lo.ammo;
    this.velMul = this.wdef.velocityMul ?? 1;
    // 부품을 단 총(예: 청소부 소음기). 소리 반경만 바뀐다. 죽으면 부품째 떨어진다
    for (const mid of lo.mods || []) this.weapon.mods[MODS[mid].slot] = newItem(mid);
    this.wstats = weaponStats(this.weapon);
    this.magSize = this.wdef.mag;
    this.inMag = this.magSize; this.spareMags = randInt(2, 4);
    this.armor = lo.armor ? newItem(lo.armor) : null;
    this.helmet = lo.helmet ? newItem(lo.helmet) : null;
    this.grenades = this.f.grenades || 0;
    this.smokes = this.f.smokes || 0;
    // 블랙보드. awareOf = 표적별 발견 게이지(플레이어·다른 팩션 NPC), target = 지금 싸우는 상대(null 이면 플레이어)
    this.awareOf = new Map(); this.target = null; this.grudges = new Set();
    this.fightsNpcs = fightsNpcs(this.factionId);
    this.squadObj = null; this.role = null; this.flankGoal = null; this.flanking = false; this.crouch = 0;
    this.aware = 0; this.canSee = false; this.seenAt = -99; this.lastKnown = null; this.heardAt = null; this.heardTime = -99;
    this.lastHurt = -99; this.damageWindow = 0;
    this.state = null; this.stateTime = 0; this.queued = null;
    this.path = null; this.pathI = 0; this.goal = null; this.stuckT = 0; this.lastProg = 0; this.repathFails = 0;
    this.thinkT = rand(0, AI.thinkInterval); this.senseT = rand(0, 0.15);
    this.reactT = 0; this.burstLeft = 0; this.burstT = 0; this.shotsThisFight = 0;
    this.reloadT = 0; this.coverT = 0; this.flinch = 0; this.dead = false;
    // 부위 피격 반응: 다리(휘청·느려짐), 팔(조준 흔들림), 머리(잠깐 멍함)
    this.stumbleT = 0; this.legSlowT = 0; this.armShakeT = 0; this.stunT = 0; this.hitArm = 'armR';
    this.speedNow = 0; this.walkPhase = rand(0, 6);
    this.buildModel();
    this.changeState('patrol');
  }

  buildModel() {
    const g = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color: this.f.color, roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: this.f.accent, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: '#9c7a62', roughness: 0.9 });
    const mk = (part, mat) => {
      const h = HITBOXES[part]; const m = new THREE.Mesh(new THREE.BoxGeometry(...h.s), mat);
      m.position.set(...h.c); m.castShadow = true; g.add(m); return m;
    };
    this.parts = {
      head: mk('head', this.factionId === 'cleaner' ? dark : skin), thorax: mk('thorax', cloth),
      armL: mk('armL', cloth), armR: mk('armR', cloth), legL: mk('legL', dark), legR: mk('legR', dark),
    };
    // 팔·다리는 관절 기준으로 흔들리도록 위치 조정
    for (const k of ['legL', 'legR']) { this.parts[k].geometry.translate(0, -0.45, 0); this.parts[k].position.y = 0.9; }
    for (const k of ['armL', 'armR']) { this.parts[k].geometry.translate(0, -0.27, 0); this.parts[k].position.y = 1.47; }
    if (this.armor) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 0.32), new THREE.MeshStandardMaterial({ color: ITEMS[this.armor.id].class >= 4 ? '#2c3328' : '#3b4a5a', roughness: 0.8 })); v.position.set(0, 1.27, 0); g.add(v); }
    if (this.helmet) { const hm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2b302a', roughness: 0.7 })); hm.position.set(0, 1.68, 0); g.add(hm); }
    if (this.factionId === 'cleaner') { const vz = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.02), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#331100' })); vz.position.set(0, 1.66, -0.13); g.add(vz); }
    // 무전 분대(PMC): 등에 무전기와 안테나
    if (this.f.radio) {
      const rm = new THREE.MeshStandardMaterial({ color: '#1f231b', roughness: 0.8 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.1), rm); box.position.set(0.1, 1.32, 0.2); g.add(box);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 4), rm); ant.position.set(0.16, 1.68, 0.22); g.add(ant);
    }
    // 총
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, this.wdef.view.len), new THREE.MeshStandardMaterial({ color: '#1a1a1a' }));
    gun.position.set(0.12, 1.3, -0.3); g.add(gun); this.gunMesh = gun;
    g.position.set(...this.pos);
    this.raid.scene.add(g);
    this.model = g;
  }

  eye() { return [this.pos[0], this.pos[1] + 1.6, this.pos[2]]; }
  center() { return [this.pos[0], this.pos[1] + 1.1, this.pos[2]]; }
  chest() { return [this.pos[0], this.pos[1] + 1.25, this.pos[2]]; }
  /** 플레이어에 대한 발견 게이지(예전 코드·두 번째 캐릭터 규칙이 쓰는 값) */
  get aware() { return this.awareOf.get(this.raid.player) || 0; }
  set aware(v) { this.awareOf.set(this.raid.player, v); }
  /** 지금 싸우는 상대. 표적이 없거나 죽었으면 플레이어 */
  tgt() { return this.target && !isDead(this.target) ? this.target : this.raid.player; }
  targetIsPlayer() { return this.tgt() === this.raid.player; }
  distToTarget() { const p = this.tgt().pos; return Math.hypot(p[0] - this.pos[0], p[2] - this.pos[2]); }
  hostileTo(o) { return npcHostile(this, o, this.grudges.has(o)); }
  /** 분대 순찰 경로가 있으면 분대가 정한 자리, 아니면 처음 자리 [x,z] */
  homeXZ() { return this.squadObj?.route ? this.squadObj.homeFor(this) : this.home; }
  /** 이 NPC 가 서 있는 곳의 밝기(밤에 다른 NPC 가 볼 때). 0.15초마다 한 번만 계산 */
  lightInfo() {
    const raid = this.raid;
    if (this._lightAt === raid.time) return this._light;
    this._lightAt = raid.time;
    this._light = { night: raid.night, dark: raid.inDark(this.pos[0], this.pos[2], this.pos[1]), flashlight: false, lit: raid.night ? litAt(raid.map.lights, raid.power, this.pos[0], this.pos[1] + 1, this.pos[2]) : false };
    return this._light;
  }

  changeState(s) {
    if (this.state === s) return;
    this.prevState = this.state;
    this.state = s; this.stateTime = 0;
    this.path = null; this.goal = null; // 이전 상태의 목적지가 남으면 새 상태(후퇴 등)가 길을 안 찾는다
    if (s === 'combat') { this.reactT = this.f.reaction * rand(0.9, 1.15); this.burstLeft = this.wdef.mode === 'auto' ? randInt(...this.f.burst) : 1; this.burstT = 0; if (this.prevState !== 'combat') { this.bark('spot', { dir: this.lastKnown ? compassWord(this.pos, this.lastKnown) : '' }); } this.tookCover = false; }
    if (s === 'search') { this.searchUntil = this.searchShort ? SQ.clearSearch : rand(...AI.searchSeconds); this.searchShort = false; this.bark('search'); }
    if (s === 'retreat' && !this.squadRetreat) this.bark('retreat');
    this.raid.debugState?.(this);
  }
  bark(k, vars = {}) {
    const text = fillBark(this.f.barks[k], vars);
    if (!text) return;
    playUI('bark', this.eye());
    const d = this.distToPlayer();
    if (d < 45) this.raid.hud.subtitle(`${this.f.name}: "${text}"`);
  }
  distToPlayer() { const p = this.raid.player.pos; return Math.hypot(p[0] - this.pos[0], p[2] - this.pos[2]); }

  // ---------- 인지 ----------
  /** 플레이어와 적대 NPC 를 모두 살펴 표적별 발견 게이지를 채우고, 가장 가까이 보이는 상대를 표적으로 삼는다 */
  sense(dt) {
    const raid = this.raid, pl = raid.player;
    let best = null, bestScore = Infinity;
    const consider = (t, r) => {
      if (!r.known) return;
      const score = r.d * (t === this.target ? 0.6 : 1); // 지금 표적을 쉽게 바꾸지 않는다
      if (score < bestScore) { bestScore = score; best = t; }
    };
    // 플레이어: 두 번째 캐릭터(밴딧 차림)는 밴딧이 적으로 보지 않는다
    if (pl.body.dead || raid.ignoresPlayer(this)) this.aware = Math.max(0, this.aware - dt * AI.detectDecayPerSecond);
    else consider(pl, this.look(pl, dt, true));
    // 다른 팩션 NPC
    if (this.fightsNpcs || this.grudges.size) {
      for (const o of raid.enemies) {
        if (o === this || o.dead) continue;
        if (!this.hostileTo(o)) { if (this.awareOf.has(o)) this.awareOf.delete(o); continue; }
        consider(o, this.look(o, dt, false));
      }
    }
    for (const t of this.awareOf.keys()) if (t !== pl && isDead(t)) { this.awareOf.delete(t); this.grudges.delete(t); }
    const was = this.canSee ? this.target : null;
    this.canSee = !!best;
    if (best) {
      this.target = best;
      this.seenAt = raid.time; this.lastKnown = [best.pos[0], best.pos[1], best.pos[2]];
      // 새로 발견: 분대에 무전
      if (was !== best) this.squadObj?.report(this, best, this.lastKnown);
    }
  }
  /** 표적 t 하나를 본다: 거리·시야각·가림·연막·밤 밝기. 발견 게이지를 채우거나 줄이고 {known, d} 를 돌려준다 */
  look(t, dt, isPlayer) {
    const raid = this.raid;
    const pe = t.eye(), me = this.eye();
    const dx = pe[0] - me[0], dz = pe[2] - me[2];
    const d = Math.hypot(dx, dz);
    const light = isPlayer
      ? { night: raid.night, dark: raid.inDark(t.pos[0], t.pos[2], t.pos[1]), flashlight: t.flashlight, lit: raid.lit }
      : t.lightInfo();
    const range = enemySightRange({ ...light, combat: this.state === 'combat' });
    let see = false;
    if (d < range) {
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const cosA = (fx * dx + fz * dz) / Math.max(1e-6, d);
      const wide = this.state === 'combat' && d < 12;
      if (wide || cosA > Math.cos(deg(AI.fovDegrees / 2))) {
        // 머리와 가슴 두 점 (낮은 엄폐물 뒤도 제대로). 연막 너머는 안 보인다
        const chest = t.chest();
        see = (raid.col.lineClear(me, pe) && !raid.smokeBlocks(me, pe)) || (raid.col.lineClear(me, chest) && !raid.smokeBlocks(me, chest));
      }
    }
    let a = this.awareOf.get(t) || 0;
    if (see) {
      // 발견 게이지: 10m 0.3초, 50m 2초. 앉거나 어두우면 느리다
      let tt = d <= AI.detectNear ? AI.detectNearSeconds * Math.max(0.3, d / AI.detectNear)
        : AI.detectNearSeconds + (AI.detectFarSeconds - AI.detectNearSeconds) * ((d - AI.detectNear) / (AI.detectFar - AI.detectNear));
      if (t.crouch > 0.5) tt *= AI.detectCrouchMul;
      tt *= detectTimeMul(light);
      if (!isPlayer) tt *= SQ.npcSightMul;
      if (this.state === 'combat' || this.state === 'search') tt *= 0.4;
      a = Math.min(1.5, a + dt / tt);
    } else a = Math.max(0, a - dt * AI.detectDecayPerSecond);
    this.awareOf.set(t, a);
    if (see && a < 1 && a > 0.35) { this.heardAt = [t.pos[0], t.pos[1], t.pos[2]]; this.heardTime = raid.time; } // 뭔가 봤다: 의심
    return { known: see && a >= 1, d };
  }
  /** 다른 분대원이 무전·총소리로 알려 준 적 위치 */
  receiveIntel(t, pos, viaRadio = false) {
    if (this.dead || isDead(t)) return;
    if (t === this.raid.player && this.raid.ignoresPlayer(this)) return;
    this.awareOf.set(t, Math.max(this.awareOf.get(t) || 0, 0.7));
    if (this.canSee) return;
    this.target = t;
    this.lastKnown = [pos[0], pos[1], pos[2]];
    this.heardAt = [pos[0], pos[1], pos[2]]; this.heardTime = this.raid.time;
    if (viaRadio && this.state !== 'combat' && this.state !== 'retreat') { this.seenAt = Math.max(this.seenAt, this.raid.time - 2); this.queued = 'combat'; }
  }
  /** source = 소리를 낸 NPC(같은 팩션 총소리면 그 NPC 의 표적 위치를 안다) */
  hear(pos, kind, radius, source = null) {
    if (this.dead) return;
    const y = pos[1] ?? this.raid.col.groundAt(pos[0], pos[2]);
    if (kind === 'ally' && source?.target && source.target !== this.raid.player && !isDead(source.target)) { this.receiveIntel(source.target, pos); return; }
    this.heardAt = [pos[0], y, pos[2]]; this.heardTime = this.raid.time;
    if (kind === 'gunshot' && this.state === 'combat') return;
    if (kind === 'ally') { if (!this.canSee) { this.target = null; this.lastKnown = [pos[0], y, pos[2]]; } this.aware = Math.max(this.aware, 0.7); }
  }
  /** attacker = 쏜 NPC(다른 팩션이면 반격 대상이 된다). 없으면 플레이어 */
  onHit(fromPos, part, r = null, attacker = null) {
    this.lastHurt = this.raid.time;
    this.damageWindow += 1;
    this.flinch = 1;
    this.hitReact(part, r);
    const who = attacker && attacker !== this && attacker.factionId ? attacker : this.raid.player;
    if (who !== this.raid.player) {
      if (who.factionId === this.factionId) return; // 같은 편 유탄(탄은 같은 팩션을 지나가지만 도탄 등)
      this.grudges.add(who);
    }
    this.awareOf.set(who, Math.max(this.awareOf.get(who) || 0, 0.9));
    const lk = [fromPos[0], fromPos[1] ?? this.raid.col.groundAt(fromPos[0], fromPos[2]), fromPos[2]];
    if (!this.canSee) { this.target = who; this.lastKnown = lk; if (who !== this.raid.player) this.seenAt = Math.max(this.seenAt, this.raid.time - 1); }
    this.squadObj?.report(this, who, lk);
    if (this.state !== 'combat' && this.state !== 'retreat') this.queued = 'combat';
    if (chance(0.4)) this.bark('hit');
  }

  /** 맞은 부위에 따라 몸이 반응한다. 막힌 탄(헬멧·조끼)도 충격은 받는다 */
  hitReact(part, r) {
    if (part === 'legL' || part === 'legR') {
      this.stumbleT = HR.legStumbleSeconds; this.legSlowT = HR.legSlowSeconds; this.hitLeg = part;
    } else if (part === 'armL' || part === 'armR') {
      this.armShakeT = HR.armShakeSeconds; this.hitArm = part;
      this.burstT = Math.max(this.burstT, HR.armBurstDelay); this.burstLeft = Math.min(this.burstLeft, 1);
    } else if (part === 'head') {
      this.stunT = HR.headStunSeconds; this.burstT = Math.max(this.burstT, HR.headStunSeconds);
    }
  }
  /** 다리 상태에 따른 이동 속도 배율 */
  legMul() {
    let m = 1;
    if (this.stumbleT > 0) m = 0.1;
    else if (this.legSlowT > 0) m = HR.legSlowMul + (1 - HR.legSlowMul) * (1 - this.legSlowT / HR.legSlowSeconds) * 0.5;
    if (this.body.legFractured()) m *= HR.limpMul;
    return m;
  }

  // ---------- 판단 (0.3초마다) ----------
  think() {
    const now = this.raid.time;
    const s = this.state;
    // NPC 표적이 쓰러졌다: 다른 상대가 안 보이면 잠깐 둘러보고 하던 일로
    if (this.target && this.target !== this.raid.player && isDead(this.target)) {
      this.target = null;
      if (!this.canSee && s === 'combat') { this.searchShort = true; this.lastKnown = this.lastKnown || this.heardAt; return this.changeState('search'); }
    }
    if (this.canSee && s !== 'combat' && s !== 'retreat') return this.changeState('combat');
    if (this.stateTime < AI.minStateTime && !this.queued) return;
    if (this.queued) { const q = this.queued; this.queued = null; this.changeState(q); return; }
    const hpFrac = this.body.total() / this.body.maxTotal();
    if (this.f.retreatHpFrac && hpFrac < this.f.retreatHpFrac && s === 'combat' && !this.retreated) { this.retreated = true; return this.changeState('retreat'); }
    if (this.canSee && s !== 'retreat') return this.changeState('combat');
    // 분대원이 보고 있으면(무전 위치 공유) 나도 놓친 게 아니다
    const seen = Math.max(this.seenAt, this.squadObj?.engaged ? this.squadObj.contactAt : -99);
    if (s === 'combat' && now - seen > AI.loseSightSeconds) return this.changeState('search');
    if ((s === 'patrol' || s === 'return') && now - this.heardTime < 1) return this.changeState('suspicious');
    if (s === 'suspicious' && this.stateTime > 25) return this.changeState('return');
    if (s === 'search' && this.stateTime > this.searchUntil) return this.changeState('return');
    if (s === 'retreat' && this.squadRetreat && (this.stateTime > SQ.retreatSeconds || (this.arrived() && this.stateTime > 4))) { this.squadRetreat = false; this.retreatGoal = null; return this.changeState('return'); }
    if (s === 'retreat' && !this.squadRetreat && this.stateTime > 10) return this.changeState('search');
    if (s === 'return') { const h = this.homeXZ(); if (Math.hypot(this.pos[0] - h[0], this.pos[2] - h[1]) < 3 || (this.squadObj?.route && this.stateTime > 40)) return this.changeState('patrol'); }
  }

  // ---------- 매 프레임 ----------
  update(dt) {
    if (this.dead) { this.updateDeath(dt); return; }
    const raid = this.raid;
    this.stateTime += dt;
    this.senseT -= dt;
    if (this.senseT <= 0) { this.sense(0.15 - this.senseT); this.senseT = 0.15; }
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT += AI.thinkInterval; this.think(); }
    this.damageWindow = Math.max(0, this.damageWindow - dt * 0.4);
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.inMag = this.magSize; } }
    this.stumbleT = Math.max(0, this.stumbleT - dt); this.legSlowT = Math.max(0, this.legSlowT - dt);
    this.armShakeT = Math.max(0, this.armShakeT - dt); this.stunT = Math.max(0, this.stunT - dt);

    let speed = 0, face = null;
    switch (this.state) {
      case 'patrol': {
        if (this.squadObj?.route) { speed = this.squadPatrol(dt); break; }
        if (!this.goal || this.arrived()) {
          if (!this.waitT) this.waitT = rand(2, 6);
          this.waitT -= dt;
          if (this.waitT <= 0) { this.waitT = 0; this.setGoal(this.randomPointNear(this.home, this.patrolRadius, this.homeY)); }
        }
        speed = this.f.walkSpeed * 0.7;
        this.chant(dt);
        break;
      }
      case 'suspicious': {
        if (this.heardAt && (!this.goal || Math.hypot(this.goal[0] - this.heardAt[0], this.goal[2] - this.heardAt[2]) > 3)) this.setGoal(this.heardAt);
        speed = this.f.walkSpeed;
        if (this.arrived()) { face = null; this.yaw += dt * 0.8; }
        if (this.holdZone && this.outOfLeash(this.goal)) { this.changeState('return'); }
        break;
      }
      case 'combat': speed = this.combat(dt); face = this.lastKnown; break;
      case 'search': {
        if (!this.goal || this.arrived()) {
          const c = this.lastKnown || this.heardAt || [this.home[0], this.homeY, this.home[1]];
          this.setGoal(this.stateTime < 4 ? c : this.randomPointNear([c[0], c[2]], 14, c[1]));
        }
        speed = this.f.walkSpeed;
        if (this.holdZone && this.outOfLeash(this.goal)) this.setGoal(this.randomPointNear(this.home, this.patrolRadius + 6, this.homeY));
        break;
      }
      case 'return': {
        const h = this.homeXZ();
        if (this.squadObj?.route) { this.returnT = (this.returnT || 0) - dt; if (this.returnT <= 0) { this.returnT = 1.5; this.setGoalIfFar([h[0], this.raid.col.groundAt(h[0], h[1]), h[1]], 3); } }
        else this.setGoalIfNone([h[0], this.homeY, h[1]]);
        speed = this.f.walkSpeed; break;
      }
      case 'retreat': {
        if (!this.goal) {
          if (this.retreatGoal) this.setGoal(this.retreatGoal);
          else {
            const p = this.tgt().pos;
            const ax = this.pos[0] - p[0], az = this.pos[2] - p[2], l = Math.hypot(ax, az) || 1;
            this.setGoal([this.pos[0] + (ax / l) * 30, this.pos[1], this.pos[2] + (az / l) * 30]);
          }
        }
        speed = this.f.runSpeed;
        break;
      }
    }
    this.moveAlongPath(dt, speed, face);
    this.animate(dt);
  }

  combat(dt) {
    const raid = this.raid, now = raid.time;
    let speed = 0;
    this.charging = false;
    const lk = this.lastKnown;
    const dT = this.distToTarget();
    // 분대 역할: suppress(제압 — 자리 지키며 계속 쏨), flank(우회 — 옆으로 돌아 들어감), cover(엄호 — 엄폐 잡고 싸움)
    const role = this.squadObj?.engaged ? this.role : null;
    if (role === 'flank' && this.flanking && (now - this.flankStart > SQ.flankGiveUp || (this.flankGoal && Math.hypot(this.pos[0] - this.flankGoal[0], this.pos[2] - this.flankGoal[2]) < 2.5))) this.flanking = false;
    if (this.canSee) {
      this.coverT = Math.max(0, this.coverT - dt);
      // 반응 시간 뒤에 쏜다 (예고: 외침과 조준 동작)
      if (this.reactT > 0) { this.reactT -= dt; this.aiming = true; }
      else if (this.stunT <= 0) this.shootLogic(dt);
      // 맞고 있으면 엄폐로
      if (!this.f.fearless && this.damageWindow > 1.2 && !this.coverGoal && raid.time - (this.lastCoverSearch ?? -99) > 2) this.findCover();
      // 우회조는 가까이(12m) 붙어 표적이 보이면 우회를 멈추고 싸운다
      if (role === 'flank' && this.flanking && dT < 12) this.flanking = false;
      // 광신도: 가까우면 쏘면서 곧장 달려든다
      if (this.f.chargeRange && dT < this.f.chargeRange && dT > 2.5) { this.charging = true; this.setGoalIfFar(lk, 2.5); speed = this.f.runSpeed * 0.85; }
      else if (role === 'flank' && this.flanking) { this.setGoalIfFar(this.flankGoal, 2); speed = this.f.runSpeed * 0.9; }
      else if (this.coverGoal) { speed = this.f.runSpeed; }
      else if (role === 'cover' && !this.tookCover) { this.tookCover = true; this.findCover(); if (this.coverGoal) speed = this.f.runSpeed; }
      else if (dT > 35 && !this.holdZone && role !== 'suppress') { this.setGoalIfFar(lk, 6); speed = this.f.walkSpeed; }
      else { this.goal = null; this.path = null; this.strafe(dt); }
    } else {
      this.aiming = false;
      const lost = now - this.seenAt;
      // 제압 사격: 놓친 직후 마지막 위치로 몇 발. 제압조는 더 오래 쏜다
      const supFor = role === 'suppress' ? SQ.suppressSeconds : 1.8;
      if (this.f.suppress && lost < supFor && lk && this.inMag > 0) this.shootLogic(dt, true);
      // 수류탄: 같은 엄폐물 뒤에 오래 있으면
      if (this.grenades > 0 && lost > 2.5 && lost < 5 && lk && dT < 30 && dT > 7) { this.grenades--; raid.effects.throwGrenade(this.eye(), lk, this); this.bark('spot', { dir: compassWord(this.pos, lk) }); }
      if (this.coverGoal && !this.arrived()) speed = this.f.runSpeed;
      else if (role === 'flank' && this.flanking) { this.setGoalIfFar(this.flankGoal, 2); speed = this.f.runSpeed * 0.9; }
      else if (role === 'suppress' && lost < 10) { /* 자리 지킴 */ }
      else if (role === 'cover' && !this.tookCover) { this.tookCover = true; this.findCover(); if (this.coverGoal) speed = this.f.runSpeed; }
      else if (role === 'cover' && lost < 4) { /* 엄폐에서 대기 */ }
      else if (lk && lost > 1.5) {
        // 다가가서 다시 찾는다(청소부는 구역을 벗어나지 않음). 우회를 마친 우회조는 표적 쪽으로 밀고 들어간다
        if (!(this.holdZone && this.outOfLeash(lk))) { this.setGoalIfFar(lk, 3); speed = this.f.walkSpeed * (role === 'flank' ? 1.4 : 1.2); }
      }
    }
    if (this.coverGoal && this.arrived()) { this.coverGoal = null; this.damageWindow = 0; }
    return speed;
  }
  strafe(dt) {
    this.strafeT = (this.strafeT || 0) - dt;
    if (this.strafeT <= 0) { this.strafeT = rand(1.2, 2.5); this.strafeDir = chance(0.5) ? 1 : chance(0.5) ? -1 : 0; }
    if (!this.strafeDir) return;
    const k = 1.4 * this.legMul();
    const sx = Math.cos(this.yaw) * this.strafeDir * k, sz = -Math.sin(this.yaw) * this.strafeDir * k;
    this.vel[0] = sx; this.vel[2] = sz;
    this.raid.col.moveCharacter(this.pos, this.vel, dt, 0.35, 1.75, 0.45, this.moveState);
  }
  findCover() {
    const raid = this.raid, pe = this.tgt().eye();
    this.lastCoverSearch = raid.time;
    let best = null, bestD = 1e9;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, r = rand(3, 12);
      const p = [this.pos[0] + Math.cos(a) * r, this.pos[1], this.pos[2] + Math.sin(a) * r];
      if (!this.walkableAt(p)) continue;
      if (raid.col.lineClear(pe, [p[0], p[1] + 1.2, p[2]])) continue;
      if (this.holdZone && this.outOfLeash(p)) continue;
      const d = r + Math.hypot(p[0] - pe[0], p[2] - pe[2]) * 0.1;
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) { this.coverGoal = best; this.setGoal(best); }
  }
  shootLogic(dt, suppress = false) {
    if (this.reloadT > 0) return;
    if (this.inMag <= 0) {
      if (this.spareMags > 0) { this.spareMags--; this.reloadT = this.wdef.reload + 0.4; playUI('magOut', this.eye()); }
      return;
    }
    this.burstT -= dt;
    if (this.burstT > 0) return;
    if (this.burstLeft <= 0) {
      this.burstLeft = this.wdef.mode === 'auto' ? randInt(...this.f.burst) : randInt(1, 2);
      this.burstT = rand(...this.f.burstPause);
      return;
    }
    this.fireAt(this.lastKnown, suppress);
    this.burstLeft--;
    this.burstT = Math.max(60 / this.wdef.rpm, this.wdef.mode === 'auto' ? 0 : rand(0.35, 0.7));
  }
  fireAt(target, suppress) {
    const raid = this.raid, pl = this.tgt();
    const o = [this.pos[0] + Math.cos(this.yaw) * 0.15, this.pos[1] + 1.45, this.pos[2] - Math.sin(this.yaw) * 0.15];
    const tp = suppress ? [target[0], this.raid.col.groundAt(target[0], target[2]) + 1.1, target[2]] : (() => { const c = pl.chest(); c[1] -= 0.05; return c; })();
    const d = Math.hypot(tp[0] - o[0], tp[2] - o[2]);
    // 일부러 빗나감: 교전 처음 2발은 70% 확률로 빗나간다
    let missOffset = 0;
    if (!suppress && this.shotsThisFight < AI.forcedMissShots && chance(AI.forcedMissChance)) missOffset = rand(0.6, 1.4) * (chance(0.5) ? 1 : -1);
    this.shotsThisFight++;
    // 탄도 보정: 적도 탄이 떨어지고 늦게 닿는 걸 안다. 거리만큼 위로 겨누고(탄약 표), 움직이는 표적은 비행시간만큼 일부 앞을 겨눈다
    if (!suppress) {
      const ft = flightTime(this.ammoId, d, this.velMul);
      const lead = AI.leadFrac ?? 0.6;
      tp[0] += pl.vel[0] * ft * lead; tp[2] += pl.vel[2] * ft * lead;
    }
    const dh = Math.hypot(tp[0] - o[0], tp[2] - o[2]);
    tp[1] += dropAt(this.ammoId, dh, this.velMul);
    const dir = new THREE.Vector3(tp[0] - o[0], tp[1] - o[1], tp[2] - o[2]).normalize();
    if (missOffset) { const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize(); tp[0] += side.x * missOffset; tp[2] += side.z * missOffset; tp[1] += rand(-0.3, 0.6); dir.set(tp[0] - o[0], tp[1] - o[1], tp[2] - o[2]).normalize(); }
    const moving = Math.min(1, pl.speedNow / 4);
    // 팔에 맞으면 한동안 조준이 흔들리고(점점 가라앉음), 팔이 부러지면 계속 덜 정확하다
    const armShake = HR.armAimErrorDeg * (this.armShakeT / HR.armShakeSeconds);
    const err = deg(this.f.aimError + d / 40 + moving * 1.2 + (suppress ? 2 : 0) + armShake) * (this.flinch > 0.3 ? 2 : 1) * (this.body.armFractured() ? HR.armFracturedAimMul : 1);
    const a = AMMO[this.ammoId];
    const fwd = dir;
    for (let i = 0; i < (a.pellets || 1); i++) {
      const r = Math.sqrt(Math.random()) * (err + deg(a.pelletSpread || 0)), ang = Math.random() * Math.PI * 2;
      const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3().crossVectors(fwd, up).normalize(), up2 = new THREE.Vector3().crossVectors(right, fwd);
      const dd = fwd.clone().multiplyScalar(Math.cos(r)).addScaledVector(right, Math.sin(r) * Math.cos(ang)).addScaledVector(up2, Math.sin(r) * Math.sin(ang));
      raid.shoot({ origin: o, dir: [dd.x, dd.y, dd.z], ammoId: this.ammoId, velMul: this.velMul, shooter: this, tracer: i === 0 });
    }
    this.inMag--;
    playGunshot(this.wdef.sound, o, { indoor: raid.player.indoors(), suppressed: this.wstats.suppressed });
    if (!this.wstats.hideFlash) raid.effects.muzzleFlash(new THREE.Vector3(o[0] - Math.sin(this.yaw) * 0.6, o[1], o[2] - Math.cos(this.yaw) * 0.6), true);
    raid.emitSound(this.pos, this.wstats.soundRadius * 0.6, 'ally', this);
  }
  /** 분대 연막 후퇴: 위협 반대쪽으로 retreatDist 만큼 물러난다 */
  startSquadRetreat(threat) {
    if (this.dead) return;
    const away = threat || this.tgt().pos;
    const ax = this.pos[0] - away[0], az = this.pos[2] - away[2], l = Math.hypot(ax, az) || 1;
    let goal = null;
    for (const spread of [0, 0.5, -0.5, 1, -1]) {
      const c = Math.cos(spread), sn = Math.sin(spread);
      const ux = (ax / l) * c - (az / l) * sn, uz = (ax / l) * sn + (az / l) * c;
      const p = [this.pos[0] + ux * SQ.retreatDist, 0, this.pos[2] + uz * SQ.retreatDist];
      p[1] = this.raid.col.groundAt(p[0], p[2]);
      if (this.walkableAt(p)) { goal = p; break; }
    }
    this.retreatGoal = goal || this.randomPointNear(this.homeXZ(), 10);
    this.squadRetreat = true; this.coverGoal = null; this.flanking = false; this.role = null;
    this.state = null; this.changeState('retreat');
  }
  /** 분대 순찰: 분대장은 경로 지점을 차례로 걷고(지점마다 잠깐 멈춤), 나머지는 뒤에 줄지어 따라간다 */
  squadPatrol(dt) {
    const sq = this.squadObj, lead = sq.leader();
    if (lead === this) {
      const wp = sq.waypoint();
      if (sq.stragglers()) return 0;
      if (!this.goal || this.arrived()) {
        const d = Math.hypot(wp[0] - this.pos[0], wp[1] - this.pos[2]);
        if (d < 4) {
          if (sq.pauseT <= 0) sq.pauseT = rand(...SQ.patrolPause);
          sq.pauseT -= dt; this.yaw += dt * 0.4;
          if (sq.pauseT > 0) return 0;
          sq.advance();
        }
        const n = sq.waypoint();
        this.setGoal([n[0], this.raid.col.groundAt(n[0], n[1]), n[1]]);
        if (!this.path) { sq.advance(); return 0; }
      }
      return this.f.walkSpeed * 0.75;
    }
    const slot = sq.slotFor(this);
    this.followT = (this.followT || 0) - dt;
    if (this.followT <= 0) {
      this.followT = 0.8;
      if (!this.goal || Math.hypot(this.goal[0] - slot[0], this.goal[2] - slot[1]) > 2.5) this.setGoal([slot[0], this.raid.col.groundAt(slot[0], slot[1]), slot[1]]);
    }
    const d = Math.hypot(slot[0] - this.pos[0], slot[1] - this.pos[2]);
    if (d < 1.2) { this.turnTo(lead.yaw, dt, 2); return 0; }
    return this.f.walkSpeed * (d > 8 ? 1.5 : 0.8);
  }

  // ---------- 이동 ----------
  outOfLeash(p) { return p && Math.hypot(p[0] - this.home[0], p[2] - this.home[1]) > this.leash; }
  /** 이 점(같은 층)이 걸을 수 있는 곳인가 */
  walkableAt(p) {
    const nav = this.raid.nav;
    if (nav.walkableAt) return nav.walkableAt(p[0], p[1], p[2]);
    const [cx, cz] = nav.toCell(p[0], p[2]); return nav.walkable(cx, cz);
  }
  /** c=[x,z] 둘레 r 안의 걸을 수 있는 점. y = 그 층 높이(없으면 땅) */
  randomPointNear(c, r, y = null) {
    const Y = y ?? this.raid.col.groundAt(c[0], c[1]);
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2), d = rand(r * 0.3, r);
      const p = [c[0] + Math.cos(a) * d, Y, c[1] + Math.sin(a) * d];
      if (this.walkableAt(p)) return p;
    }
    return [c[0], Y, c[1]];
  }
  /** 광신도 찬송: 순찰 중 가끔. 소리로 위치가 드러난다 */
  chant(dt) {
    if (!this.f.chantEvery) return;
    this.chantT -= dt;
    if (this.chantT > 0) return;
    this.chantT = rand(...this.f.chantEvery);
    playUI('chant', this.eye());
    if (this.distToPlayer() < 30 && chance(0.5)) this.raid.hud.subtitle(`${this.f.name}: "...빛이 내려와 우리를 씻으리라..."`);
  }
  setGoalIfNone(g) { if (!this.goal) this.setGoal(g); }
  setGoalIfFar(g, d) { if (!this.goal || Math.hypot(this.goal[0] - g[0], this.goal[2] - g[2]) > d) this.setGoal(g); }
  setGoal(g) {
    const nav = this.raid.nav, gy = g[1] ?? this.pos[1];
    this.goal = [g[0], gy, g[2]];
    const opts = { maxExpand: 25000, useCost: this.factionId !== 'cultist' }; // 광신도는 오염 구역을 피하지 않는다
    // 경로 점은 [x, z, (층 높이)]. 여러 층이면 계단을 거쳐 간다
    this.path = nav.findPath3 ? nav.findPath3(this.pos, [g[0], gy, g[2]], opts) : nav.findPath(this.pos[0], this.pos[2], g[0], g[2], opts);
    this.pathI = 1; this.stuckT = 0; this.lastProg = Infinity;
    if (!this.path) { this.repathFails++; if (this.repathFails > AI.repathFailLimit) { this.repathFails = 0; this.goal = null; if (this.state === 'suspicious' || this.state === 'search') this.changeState('return'); } }
    else this.repathFails = 0;
  }
  arrived() { return !this.goal || !this.path || this.pathI >= this.path.length; }
  moveAlongPath(dt, speed, face) {
    let vx = 0, vz = 0;
    if (this.path && this.pathI < this.path.length && speed > 0 && !(this.state === 'combat' && this.canSee && !this.coverGoal && !this.charging && !this.flanking && this.distToTarget() <= 35)) {
      const wp = this.path[this.pathI];
      const dx = wp[0] - this.pos[0], dz = wp[1] - this.pos[2], d = Math.hypot(dx, dz);
      if (d < Math.max(0.6, speed * dt * 1.5)) { this.pathI++; this.lastProg = Infinity; }
      else {
        const sp = speed * this.legMul();
        vx = (dx / d) * sp; vz = (dz / d) * sp;
        if (!face) this.turnTo(Math.atan2(-dx, -dz), dt, 5);
        // 막힘 검사: 2초 동안 가까워지지 않으면 길을 다시 찾는다
        this.stuckT += dt;
        if (d < this.lastProg - 0.5) { this.lastProg = d; this.stuckT = 0; }
        if (this.stuckT > AI.stuckSeconds) { const g = this.goal; this.repathFails++; this.setGoal(g); if (this.repathFails > AI.repathFailLimit) { this.goal = null; this.path = null; } }
      }
    }
    if (face) { const dx = face[0] - this.pos[0], dz = face[2] - this.pos[2]; this.turnTo(Math.atan2(-dx, -dz), dt, 6); }
    this.vel[0] = vx; this.vel[2] = vz;
    this.vel[1] -= 18 * dt;
    this.raid.col.moveCharacter(this.pos, this.vel, dt, 0.35, 1.75, 0.45, this.moveState);
    this.speedNow = Math.hypot(vx, vz);
    // 적 발소리 (플레이어가 듣는다)
    if (this.speedNow > 0.5) {
      this.stepAcc = (this.stepAcc || 0) + this.speedNow * dt;
      if (this.stepAcc > (this.speedNow > 4 ? 2.3 : 1.6)) { this.stepAcc = 0; this.raid.enemyStep(this); }
    }
  }
  turnTo(target, dt, rate) {
    let d = target - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += clamp(d, -rate * dt, rate * dt);
  }
  animate(dt) {
    const m = this.model;
    m.position.set(...this.pos); m.rotation.y = this.yaw;
    this.walkPhase += dt * this.speedNow * 2.2;
    const sw = Math.sin(this.walkPhase) * Math.min(0.7, this.speedNow * 0.18);
    this.parts.legL.rotation.x = sw; this.parts.legR.rotation.x = -sw;
    const aim = this.state === 'combat' ? 1 : 0;
    this.parts.armR.rotation.x = aim ? 1.35 : -sw * 0.6; this.parts.armL.rotation.x = aim ? 1.25 : sw * 0.6;
    this.parts.armL.rotation.z = aim ? -0.5 : 0;
    this.gunMesh.position.set(0.12, aim ? 1.42 : 1.15, aim ? -0.42 : -0.15);
    this.gunMesh.rotation.x = aim ? 0 : 0.9;
    this.flinch = Math.max(0, this.flinch - dt * 3);
    this.parts.thorax.rotation.x = -this.flinch * 0.3; this.parts.head.rotation.x = -this.flinch * 0.4;
    // 다리에 맞으면 무릎이 꺾이듯 주저앉았다 일어나고, 다리가 부러지면 절뚝인다
    const limp = this.body.legFractured() ? Math.abs(Math.sin(this.walkPhase)) * Math.min(1, this.speedNow) * 0.08 : 0;
    const dip = (this.stumbleT > 0 ? Math.sin((this.stumbleT / HR.legStumbleSeconds) * Math.PI) * 0.35 : 0) + limp;
    m.position.y = this.pos[1] - dip;
    if (this.stumbleT > 0) { const leg = this.parts[this.hitLeg || 'legL']; leg.rotation.x = -0.6 * Math.sin((this.stumbleT / HR.legStumbleSeconds) * Math.PI); }
    m.rotation.z = this.stumbleT > 0 ? (this.hitLeg === 'legR' ? 0.15 : -0.15) * Math.sin((this.stumbleT / HR.legStumbleSeconds) * Math.PI) : 0;
    // 팔에 맞으면 그 팔과 총이 떨린다
    if (this.armShakeT > 0) {
      const k = this.armShakeT / HR.armShakeSeconds, w = Math.sin(this.raid.time * 23) * 0.25 * k;
      this.parts[this.hitArm].rotation.x += w; this.gunMesh.rotation.x += w * 0.6; this.gunMesh.rotation.z = w * 0.5;
    } else this.gunMesh.rotation.z = 0;
    if (this.stunT > 0) this.parts.head.rotation.z = Math.sin(this.raid.time * 9) * 0.2 * (this.stunT / HR.headStunSeconds);
    else this.parts.head.rotation.z = 0;
  }

  // ---------- 피격 ----------
  /** 지역 좌표 상자로 레이 판정. {t, part} 또는 null */
  hitTest(o, d, maxT) {
    if (this.dead) return null;
    const c = Math.cos(-this.yaw), s = Math.sin(-this.yaw);
    const ox = o[0] - this.pos[0], oz = o[2] - this.pos[2];
    const lo = [ox * c + oz * s, o[1] - this.pos[1], -ox * s + oz * c];
    const ld = [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
    let best = null;
    for (const [part, h] of Object.entries(HITBOXES)) {
      const min = [h.c[0] - h.s[0] / 2, h.c[1] - h.s[1] / 2, h.c[2] - h.s[2] / 2];
      const max = [h.c[0] + h.s[0] / 2, h.c[1] + h.s[1] / 2, h.c[2] + h.s[2] / 2];
      const t = slab(lo, ld, min, max, best ? best.t : maxT);
      if (t != null) best = { t, part };
    }
    if (best) best.normal = hitNormal(best.part, lo, ld, best.t, this.yaw);
    return best;
  }
  die(cause) {
    this.dead = true; this.deathT = 0;
    this.raid.onEnemyKilled(this, cause);
    this.squadObj?.onMemberDown(this);
    // 시체 루트: 장비 + 루트 테이블
    const g = makeGrid(8, 8);
    const w = this.weapon;
    if (this.wdef.magItem) { w.mag = newItem(this.wdef.magItem); w.mag.rounds = Array(Math.max(0, this.inMag - 1)).fill(this.ammoId); w.chamber = this.inMag > 0 ? this.ammoId : null; }
    else { w.tube = Array(Math.max(0, this.inMag - 1)).fill(this.ammoId); w.chamber = this.inMag > 0 ? this.ammoId : null; }
    autoInsert([g], w);
    if (this.armor) autoInsert([g], this.armor);
    if (this.helmet) autoInsert([g], this.helmet);
    if (this.wdef.magItem && this.spareMags > 0) for (let i = 0; i < Math.min(2, this.spareMags); i++) { const m = newItem(this.wdef.magItem); m.rounds = Array(randInt(5, this.magSize)).fill(this.ammoId); autoInsert([g], m); }
    else if (!this.wdef.magItem) autoInsert([g], newItem(this.ammoId, { count: randInt(4, 12) }));
    const extra = rollLoot(this.f.lootTable);
    for (const it of extra.items) autoInsert([g], it);
    this.lootGrid = g;
    this.raid.ui.refresh();
  }
  updateDeath(dt) {
    if (this.deathT == null) return;
    this.deathT = Math.min(1, this.deathT + dt * 2.2);
    this.model.rotation.x = -this.deathT * Math.PI / 2;
    this.model.position.y = this.pos[1] + 0.15 * this.deathT;
  }
}

/**
 * 맞은 자리의 바깥 방향(월드 좌표, 단위 벡터). 도탄 각도를 잴 때 쓴다.
 * 머리(헬멧)는 공이라고 보고 탄이 공 중심에서 얼마나 비껴 지나가는지로 정한다(가장자리일수록 비스듬).
 * 나머지(방탄판)는 평평한 상자 면의 방향.
 * lo, ld = 몸 기준 좌표의 탄 출발점·방향, t = 맞은 거리, yaw = 몸이 바라보는 방향
 */
export function hitNormal(part, lo, ld, t, yaw) {
  const h = HITBOXES[part];
  const lp = [lo[0] + ld[0] * t, lo[1] + ld[1] * t, lo[2] + ld[2] * t];
  const v = [lp[0] - h.c[0], lp[1] - h.c[1], lp[2] - h.c[2]];
  let n;
  if (part === 'head') {
    const R = HEAD_RADIUS;
    const dl = Math.hypot(ld[0], ld[1], ld[2]) || 1, d = [ld[0] / dl, ld[1] / dl, ld[2] / dl];
    const oc = [lo[0] - h.c[0], lo[1] - h.c[1], lo[2] - h.c[2]];
    const proj = -(oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2]); // 중심에 가장 가까워지는 거리
    const near = [oc[0] + d[0] * proj, oc[1] + d[1] * proj, oc[2] + d[2] * proj];
    const miss = Math.hypot(near[0], near[1], near[2]);
    // 공 표면에 닿는 점(공을 벗어난 모서리 판정이면 스치는 것으로 본다)
    const back = miss < R ? Math.sqrt(R * R - miss * miss) : 0;
    const q = [near[0] - d[0] * back, near[1] - d[1] * back, near[2] - d[2] * back];
    const l = Math.hypot(q[0], q[1], q[2]) || 1;
    n = [q[0] / l, q[1] / l, q[2] / l];
  } else {
    let ax = 0, best = -1;
    for (let i = 0; i < 3; i++) { const k = Math.abs(v[i]) / (h.s[i] / 2); if (k > best) { best = k; ax = i; } }
    n = [0, 0, 0]; n[ax] = Math.sign(v[ax]) || 1;
  }
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  return [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c];
}

export function slab(o, d, min, max, maxT) {
  let t0 = 0, t1 = maxT;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < min[i] || o[i] > max[i]) return null; continue; }
    let a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return t0;
}
