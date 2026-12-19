// 분대 전술(PMC 등 squadTactics 팩션): 줄지어 경로 순찰, 무전으로 적 위치 공유, 교전 역할(제압·우회·엄호),
// 분대원이 쓰러지면 외침, 2명 쓰러지면 연막을 던지고 후퇴. 판단 규칙은 src/sim/factions.js(순수 함수).
import { BAL } from '../core/data.js';
import { playUI } from '../core/audio.js';
import { assignRoles, flankPoint, compassWord, roundDist, shouldSquadRetreat, fillBark } from '../sim/factions.js';

const S = () => BAL.ai.squad;

export class Squad {
  constructor(raid, key, factionId, route = null) {
    this.raid = raid; this.key = key; this.factionId = factionId;
    this.route = route && route.length ? route : null;
    this.wi = 0; this.step = 1; this.pauseT = 0;
    this.members = [];
    this.engaged = false; this.contactAt = -99; this.contactPos = null; this.target = null;
    this.down = 0; this.retreated = false;
    this.radioAt = -99; this.pending = [];
    this.f = null;
  }
  add(e) { this.members.push(e); e.squadObj = this; this.f = e.f; }
  alive() { return this.members.filter((m) => !m.dead); }
  leader() { return this.members.find((m) => !m.dead) || null; }

  // ---------- 순찰 ----------
  waypoint() { return this.route ? this.route[this.wi] : null; }
  /** 다음 경로 지점으로(끝까지 가면 되돌아온다) */
  advance() {
    if (!this.route) return;
    if (this.wi + this.step < 0 || this.wi + this.step >= this.route.length) this.step = -this.step;
    this.wi += this.step;
  }
  /** 이 분대원이 줄을 설 자리 [x,z]: 앞사람 뒤로 spacing 씩, 좌우로 조금 엇갈려 */
  slotFor(e) {
    const lead = this.leader();
    if (!lead || lead === e) return [e.pos[0], e.pos[2]];
    const order = this.alive().indexOf(e);
    const fx = -Math.sin(lead.yaw), fz = -Math.cos(lead.yaw);
    const back = S().spacing * order, side = (order % 2 ? 1 : -1) * 1.5;
    const p = [lead.pos[0] - fx * back - fz * side, lead.pos[1], lead.pos[2] - fz * back + fx * side];
    if (e.walkableAt(p)) return [p[0], p[2]];
    return [lead.pos[0] - fx * back * 0.5, lead.pos[2] - fz * back * 0.5];
  }
  /** 교전·후퇴 뒤 돌아갈 곳: 분대장은 지금 경로 지점, 나머지는 분대장 곁 */
  homeFor(e) {
    const lead = this.leader();
    if (!lead || lead === e || lead.state !== 'patrol') { const w = this.waypoint(); return w ? [w[0], w[1]] : e.home; }
    return this.slotFor(e);
  }
  /** 뒤처진 분대원이 있으면 분대장이 기다린다 */
  stragglers() {
    const lead = this.leader();
    return this.alive().some((m) => m !== lead && m.state === 'patrol' && Math.hypot(m.pos[0] - lead.pos[0], m.pos[2] - lead.pos[2]) > S().spacing * this.alive().length + 10);
  }

  // ---------- 매 프레임 ----------
  update(dt) {
    const raid = this.raid, now = raid.time;
    const live = this.alive();
    if (!live.length) return;
    // 무전 지연이 끝난 보고를 전한다
    for (const r of this.pending) if (now >= r.at) this.deliver(r);
    this.pending = this.pending.filter((r) => now < r.at);
    // 누군가 표적을 보고 있으면 분대 전체가 그 위치를 계속 안다(무전 위치 공유)
    const seer = live.find((m) => m.canSee && m.target && !targetDead(m.target));
    if (seer) {
      this.contactAt = now; this.target = seer.target;
      this.contactPos = [seer.target.pos[0], seer.target.pos[1], seer.target.pos[2]];
      if (!this.engaged && !live.some((m) => m.squadRetreat)) this.engage(seer);
      for (const m of live) {
        if (m === seer || m.canSee || m.state === 'retreat') continue;
        if (m.state === 'combat' || m.state === 'search' || m.state === 'suspicious') { m.target = this.target; m.lastKnown = [...this.contactPos]; }
      }
    }
    if (this.target && targetDead(this.target)) {
      this.target = null;
      if (this.engaged && !live.some((m) => m.canSee)) { this.disengage(); this.say(live[0], 'clear'); }
    }
    if (this.engaged && now - this.contactAt > 25 && !live.some((m) => m.state === 'combat')) this.disengage();
  }

  /** 분대원 하나가 적을 발견하거나 맞았다: 무전으로 알린다 */
  report(from, target, pos) {
    if (!this.f?.radio || !target || targetDead(target)) return;
    const now = this.raid.time;
    this.pending.push({ at: now + (this.f.radioDelay ?? 0.8), from, target, pos: [...pos] });
    if (now - this.radioAt < S().radioCooldown) return;
    this.radioAt = now;
    // 무전 소리: 분대원 근처에 있으면 지직거림과 보고 내용이 들린다
    const pl = this.raid.player;
    const near = this.alive().filter((m) => Math.hypot(m.pos[0] - pl.pos[0], m.pos[2] - pl.pos[2]) < 40);
    for (const m of near.slice(0, 2)) playUI('radio', m.eye());
    if (near.length) {
      const text = fillBark(this.f.barks.radio, { dir: compassWord(from.pos, pos), dist: roundDist(Math.hypot(pos[0] - from.pos[0], pos[2] - from.pos[2])), n: target === pl ? '1' : '여럿' });
      this.raid.hud.subtitle(`${this.f.name} 무전: "${text}"`);
    }
  }
  deliver(r) {
    for (const m of this.alive()) if (m !== r.from) m.receiveIntel(r.target, r.pos, true);
  }

  // ---------- 교전 역할 ----------
  engage(spotter) {
    this.engaged = true;
    this.assign(spotter);
  }
  disengage() {
    this.engaged = false;
    for (const m of this.members) { m.role = null; m.flankGoal = null; m.flanking = false; }
  }
  assign(spotter = null) {
    const live = this.alive();
    const tp = this.contactPos || spotter?.lastKnown;
    if (!tp) return;
    const roles = assignRoles(live.map((m, i) => ({ id: i, dist: Math.hypot(m.pos[0] - tp[0], m.pos[2] - tp[2]), sees: m.canSee, pref: m.loadoutRole })));
    let sup = null;
    live.forEach((m, i) => { const prev = m.role; m.role = roles[i]; if (m.role === 'suppress') sup = m; if (prev !== m.role) m.roleAt = this.raid.time; });
    // 외침: 제압조·우회조가 한 마디씩(자막은 마지막 것만 보인다)
    if (sup && live.length > 1) this.say(sup, 'suppress');
    const fl = live.find((m) => m.role === 'flank');
    if (fl) {
      const from = sup || spotter || fl;
      const sideK = Math.random() < 0.5 ? 1 : -1;
      let goal = null, side = sideK;
      for (const k of [sideK, -sideK]) {
        const p = flankPoint(from.pos, tp, k, S().flankDist);
        const y = this.raid.col.groundAt(p[0], p[1]);
        if (fl.walkableAt([p[0], y, p[1]]) && !(fl.holdZone && fl.outOfLeash([p[0], y, p[1]]))) { goal = [p[0], y, p[1]]; side = k; break; }
      }
      fl.flankGoal = goal; fl.flanking = !!goal; fl.flankStart = this.raid.time;
      // 제압조가 보는 방향 기준 왼쪽/오른쪽
      if (goal) this.say(fl, 'flank', { side: side > 0 ? '오른쪽' : '왼쪽' });
    }
    for (const m of live) if (m.role === 'cover') { m.tookCover = false; }
  }

  // ---------- 손실 ----------
  onMemberDown(e) {
    this.down++;
    const live = this.alive();
    if (!live.length) return;
    const threat = this.contactPos || e.lastKnown;
    const near = live.reduce((a, b) => (Math.hypot(b.pos[0] - e.pos[0], b.pos[2] - e.pos[2]) < Math.hypot(a.pos[0] - e.pos[0], a.pos[2] - e.pos[2]) ? b : a));
    if (shouldSquadRetreat(this.down, live.length, S().retreatAfterDown) && !this.retreated) { this.retreat(threat); return; }
    this.say(near, 'down');
    if (this.engaged) this.assign();
  }
  /** 연막을 던지고 위협 반대쪽으로 물러난다 */
  retreat(threat) {
    this.retreated = true;
    const live = this.alive();
    // 위협에 가장 가까운 분대원이 위협 쪽으로 연막을 던진다
    const dTo = (m) => (threat ? Math.hypot(m.pos[0] - threat[0], m.pos[2] - threat[2]) : 0);
    const thrower = live.filter((m) => m.smokes > 0).sort((a, b) => dTo(a) - dTo(b))[0];
    if (thrower && threat) {
      const dx = threat[0] - thrower.pos[0], dz = threat[2] - thrower.pos[2], l = Math.hypot(dx, dz) || 1;
      const k = Math.min(S().smokeAhead, l * 0.5);
      const at = [thrower.pos[0] + (dx / l) * k, thrower.pos[1], thrower.pos[2] + (dz / l) * k];
      at[1] = this.raid.col.groundAt(at[0], at[2]);
      thrower.smokes--;
      this.raid.effects.throwGrenade(thrower.eye(), at, thrower, { smoke: true });
    }
    this.say(thrower || live[0], 'retreat');
    this.disengage();
    for (const m of live) m.startSquadRetreat(threat);
  }

  say(m, key, vars) { if (m && !m.dead) m.bark(key, vars); }
}

function targetDead(t) { return !t || t.dead || t.body?.dead; }

