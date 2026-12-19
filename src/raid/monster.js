// 변이체: 드물게 나오지만 공포를 극대화한다. 나타나기 전에 소리와 흔적으로 먼저 알린다.
// 상태: 잠복(예고) → 배회 → 추적(소리를 따라) → 매복 → 돌진 → 공격 → 후퇴(어둠으로)
import * as THREE from 'three';
import { ENEMIES } from '../core/data.js';
import { rand, chance, clamp } from '../core/rng.js';
import { playUI } from '../core/audio.js';
import { slab } from './enemy.js';
import { rollLoot } from '../sim/loot.js';

const M = ENEMIES.monster;

export class Monster {
  constructor(raid, home, { dormantFor = 0 } = {}) {
    this.raid = raid;
    this.home = home;
    this.pos = [home[0], raid.col.groundAt(home[0], home[1]), home[1]]; this.vel = [0, 0, 0]; this.yaw = 0; this.moveState = { onGround: true };
    this.hp = M.hp; this.dead = false;
    this.state = dormantFor > 0 ? 'dormant' : 'wander';
    this.dormantT = dormantFor; this.warned = false;
    this.t = 0; this.stateT = 0; this.soundT = rand(6, 14); this.attackT = 0; this.recentDamage = []; this.path = null;
    this.target = null;
    this.buildModel();
    this.model.visible = this.state !== 'dormant';
  }
  buildModel() {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: '#8e8778', roughness: 0.7 });
    const raw = new THREE.MeshStandardMaterial({ color: '#5a2b25', roughness: 0.6 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.4), skin); torso.position.set(0, 1.25, 0.05); torso.rotation.x = 0.5; g.add(torso);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.32), skin); head.position.set(0, 1.55, -0.32); g.add(head);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.2), raw); jaw.position.set(0, 1.4, -0.4); g.add(jaw);
    for (const x of [-0.06, 0.06]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), new THREE.MeshBasicMaterial({ color: '#d8e04a' })); e.position.set(x, 1.6, -0.49); g.add(e); }
    this.arms = [];
    for (const x of [-0.36, 0.36]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), skin); a.geometry.translate(0, -0.55, 0); a.position.set(x, 1.5, -0.1); g.add(a); this.arms.push(a);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.25, 4), raw); claw.position.set(0, -1.2, 0); claw.rotation.x = Math.PI; a.add(claw);
    }
    this.legs = [];
    for (const x of [-0.15, 0.15]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.16), skin); l.geometry.translate(0, -0.47, 0); l.position.set(x, 0.95, 0.15); g.add(l); this.legs.push(l); }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.model = g; this.raid.scene.add(g);
  }
  setState(s) { this.state = s; this.stateT = 0; this.path = null; }
  distToPlayer() { const p = this.raid.player.pos; return Math.hypot(p[0] - this.pos[0], p[2] - this.pos[2]); }
  hear(pos, kind, radius) {
    if (this.dead || this.state === 'dormant' || this.state === 'retreat') return;
    if (['wander', 'stalk'].includes(this.state)) { this.target = [pos[0], 0, pos[2]]; if (this.state === 'wander') { this.setState('stalk'); playUI('growl', this.pos); } }
  }
  update(dt) {
    if (this.dead) { this.deathT = Math.min(1, (this.deathT || 0) + dt * 1.5); this.model.rotation.z = this.deathT * 1.4; this.model.position.y = this.pos[1] - 0.1 * this.deathT; return; }
    const raid = this.raid, pl = raid.player;
    this.t += dt; this.stateT += dt;
    this.recentDamage = this.recentDamage.filter(([t]) => raid.time - t < M.retreatWindow);
    let speed = 0, goal = null;
    const d = this.distToPlayer();
    const canSee = d < ((raid.inDark(pl.pos[0], pl.pos[2], pl.pos[1]) || (raid.night && !raid.lit)) && !pl.flashlight ? 18 : 35) && raid.col.lineClear([this.pos[0], this.pos[1] + 1.5, this.pos[2]], pl.eye());
    switch (this.state) {
      case 'dormant': {
        this.dormantT -= dt;
        const warnAt = rand(M.warnSeconds[0], M.warnSeconds[1]);
        if (!this.warned && this.dormantT < warnAt) { this.warned = true; playUI('howl', [this.pos[0], 2, this.pos[2]]); raid.hud.subtitle('…멀리서 짐승도 사람도 아닌 울음소리가 들린다'); }
        if (this.dormantT <= 0) { this.model.visible = true; this.setState('wander'); }
        return;
      }
      case 'wander':
        if (!this.wanderGoal || this.stateT > 12) { this.wanderGoal = [this.home[0] + rand(-14, 14), 0, this.home[1] + rand(-6, 6)]; this.stateT = 0; }
        goal = this.wanderGoal; speed = M.speedWander;
        if (canSee && d < 30) this.setState('stalk'), (this.target = [...pl.pos]);
        break;
      case 'stalk':
        if (canSee) this.target = [...pl.pos];
        goal = this.target; speed = M.speedStalk;
        if (canSee && d < M.chargeDistance) { this.setState(chance(0.5) && !pl.flashlight ? 'ambush' : 'charge'); if (this.state === 'charge') this.scream(); }
        if (this.stateT > 30) this.setState('wander');
        break;
      case 'ambush':
        // 멈춰 서서 기다리다가, 플레이어가 다가오거나 시간이 지나면 돌진
        speed = 0; this.face(pl.pos, dt);
        if (d < 8 || this.stateT > rand(2, 4)) { this.setState('charge'); this.scream(); }
        break;
      case 'charge':
        goal = pl.pos; speed = M.speedCharge;
        if (d < M.claw.range) this.setState('attack');
        if (this.stateT > 8 && !canSee) this.setState('stalk');
        break;
      case 'attack':
        this.face(pl.pos, dt);
        this.attackT -= dt;
        if (d > M.claw.range + 0.6) { this.setState('charge'); break; }
        if (this.attackT <= 0) { this.attackT = M.claw.cooldown; raid.monsterClaw(this); }
        break;
      case 'retreat':
        goal = [this.home[0], 0, this.home[1]]; speed = M.speedCharge * 0.8;
        if (this.stateT > 20) { this.recentDamage = []; this.setState('wander'); }
        break;
    }
    // 소리로 존재를 알린다
    this.soundT -= dt;
    if (this.soundT <= 0) { this.soundT = rand(7, 15); playUI(chance(0.5) ? 'scratch' : 'growl', [this.pos[0], 1.2, this.pos[2]]); }
    if (goal) this.moveTo(goal, speed, dt);
    this.animate(dt, speed);
  }
  scream() { playUI('howl', [this.pos[0], 1.5, this.pos[2]]); this.raid.effects.shake(0.35); this.raid.emitSound(this.pos, 60, 'monster', this); }
  face(p, dt) {
    const target = Math.atan2(-(p[0] - this.pos[0]), -(p[2] - this.pos[2]));
    let dd = target - this.yaw; while (dd > Math.PI) dd -= Math.PI * 2; while (dd < -Math.PI) dd += Math.PI * 2;
    this.yaw += clamp(dd, -8 * dt, 8 * dt);
  }
  moveTo(goal, speed, dt) {
    const raid = this.raid;
    const direct = Math.hypot(goal[0] - this.pos[0], goal[2] - this.pos[2]) < 25 && raid.nav.lineWalkable(this.pos[0], this.pos[2], goal[0], goal[2]);
    let wp = goal;
    if (!direct) {
      this.repathT = (this.repathT || 0) - dt;
      if (!this.path || this.repathT <= 0) { this.path = raid.nav.findPath(this.pos[0], this.pos[2], goal[0], goal[2], { maxExpand: 20000, useCost: false }); this.pathI = 1; this.repathT = 0.6; }
      if (this.path && this.pathI < this.path.length) {
        wp = [this.path[this.pathI][0], 0, this.path[this.pathI][1]];
        if (Math.hypot(wp[0] - this.pos[0], wp[2] - this.pos[2]) < 0.8) this.pathI++;
      }
    }
    const dx = wp[0] - this.pos[0], dz = wp[2] - this.pos[2], l = Math.hypot(dx, dz) || 1;
    this.vel[0] = (dx / l) * speed; this.vel[2] = (dz / l) * speed; this.vel[1] -= 18 * dt;
    this.face(wp, dt);
    raid.col.moveCharacter(this.pos, this.vel, dt, 0.4, 1.8, 0.45, this.moveState);
    if (speed > 3) { this.stepAcc = (this.stepAcc || 0) + speed * dt; if (this.stepAcc > 2.2) { this.stepAcc = 0; raid.enemyStep(this, 1.4); } }
  }
  animate(dt, speed) {
    const m = this.model; m.position.set(...this.pos); m.rotation.y = this.yaw;
    this.phase = (this.phase || 0) + dt * (2 + speed * 1.6);
    const sw = Math.sin(this.phase) * Math.min(0.9, speed * 0.15);
    this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw;
    const atk = this.state === 'attack' ? Math.sin(this.t * 10) : 0;
    this.arms[0].rotation.x = -sw * 0.8 + 0.3 + atk; this.arms[1].rotation.x = sw * 0.8 + 0.3 - atk;
  }
  hitTest(o, d, maxT) {
    if (this.dead || !this.model.visible) return null;
    const lo = [o[0] - this.pos[0], o[1] - this.pos[1], o[2] - this.pos[2]];
    const head = slab(lo, d, [-0.2, 1.38, -0.55], [0.2, 1.75, -0.1], maxT);
    const body = slab(lo, d, [-0.35, 0, -0.35], [0.35, 1.6, 0.4], maxT);
    if (head != null && (body == null || head <= body + 0.05)) return { t: head, part: 'head' };
    if (body != null) return { t: body, part: 'thorax' };
    return null;
  }
  takeDamage(dmg, part) {
    if (this.dead) return;
    const mul = part === 'head' ? M.headMul : 1;
    this.hp -= dmg * mul;
    this.recentDamage.push([this.raid.time, dmg * mul]);
    if (this.state === 'wander' || this.state === 'stalk' || this.state === 'ambush') { this.setState('charge'); this.scream(); }
    const recent = this.recentDamage.reduce((s, [, v]) => s + v, 0);
    if (recent > M.retreatDamage && this.state !== 'retreat') { this.setState('retreat'); playUI('howl', this.pos); }
    if (this.hp <= 0) {
      this.dead = true; this.lootGrid = rollLoot(M.lootTable);
      this.raid.onEnemyKilled(this, '변이체');
    }
  }
}
