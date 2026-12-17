// 부위별 체력 + 출혈 + 골절. 플레이어와 인간 적이 같은 클래스를 쓴다.
import { BAL } from '../core/data.js';

const PARTS = BAL.body.parts;
export const PART_IDS = Object.keys(PARTS);

export class Body {
  constructor(scale = 1) {
    this.max = {}; this.hp = {};
    for (const p of PART_IDS) { this.max[p] = PARTS[p].hp * scale; this.hp[p] = this.max[p]; }
    this.bleed = {}; this.fracture = {};
    this.dead = false; this.killedBy = null;
    this.painkiller = 0;
  }
  isDestroyed(p) { return this.hp[p] <= 0; }
  total() { return PART_IDS.reduce((s, p) => s + Math.max(0, this.hp[p]), 0); }
  maxTotal() { return PART_IDS.reduce((s, p) => s + this.max[p], 0); }

  /** 부위 피해. 파괴된 팔·다리에 들어온 피해는 0.7배로 다른 부위에 나눠 들어간다. */
  applyDamage(part, dmg, cause = '') {
    if (this.dead || dmg <= 0) return;
    if (this.hp[part] <= 0 && !PARTS[part].vital) {
      const others = PART_IDS.filter((p) => p !== part && this.hp[p] > 0);
      const each = (dmg * BAL.body.destroyedSpread) / Math.max(1, others.length);
      for (const p of others) this._hit(p, each, cause);
    } else this._hit(part, dmg, cause);
  }
  _hit(part, dmg, cause) {
    this.hp[part] = Math.max(0, this.hp[part] - dmg);
    if (this.hp[part] <= 0 && PARTS[part].vital) { this.dead = true; this.killedBy = cause || part; }
  }
  addBleed(part) { if (!this.dead) this.bleed[part] = true; }
  addFracture(part) { if (!this.dead && !PARTS[part].vital) this.fracture[part] = true; }
  bleeding() { return Object.keys(this.bleed).filter((p) => this.bleed[p]); }
  fractured() { return Object.keys(this.fracture).filter((p) => this.fracture[p]); }
  legFractured() { return this.fracture.legL || this.fracture.legR || this.hp.legL <= 0 || this.hp.legR <= 0; }
  armFractured() { return this.fracture.armL || this.fracture.armR || this.hp.armL <= 0 || this.hp.armR <= 0; }

  update(dt) {
    if (this.dead) return;
    for (const p of this.bleeding()) this.applyDamage(p, BAL.body.bleedPerSecond * dt, '출혈');
    if (this.painkiller > 0) this.painkiller -= dt;
  }
  stopBleed() {
    const b = this.bleeding();
    if (!b.length) return false;
    delete this.bleed[b[0]];
    return true;
  }
  fixFracture() {
    const f = this.fractured();
    if (!f.length) return false;
    delete this.fracture[f[0]];
    return true;
  }
  /** 체력 회복량을 다친 부위부터 나눠 준다(파괴된 부위는 수술 키트 전에는 안 찬다) */
  heal(amount) {
    let left = amount;
    for (const p of [...PART_IDS].sort((a, b) => this.hp[a] / this.max[a] - this.hp[b] / this.max[b])) {
      if (this.hp[p] <= 0 || left <= 0) continue;
      const n = Math.min(this.max[p] - this.hp[p], left);
      this.hp[p] += n; left -= n;
    }
    return amount - left;
  }
  restoreLimb() {
    const p = PART_IDS.find((q) => this.hp[q] <= 0);
    if (!p) return false;
    this.max[p] = Math.max(1, this.max[p] * 0.8); // 수술 후 최대 체력이 조금 줄어든다
    this.hp[p] = 1;
    return true;
  }
  toJSON() { return { hp: this.hp, max: this.max }; }
}
