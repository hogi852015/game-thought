// 총 다루기: 프레임과 무관한 발사 시계, 고정 반동 패턴, 원형 확산, 정조준 감도,
// 탄창 아이템(통째 교체·빠른 재장전), 약실, 샷건·볼트액션 한 발씩 장전, 삽탄(1인칭 모션·진행도), 탄창/약실 확인,
// 개조 부품 수치(sim/mods.js), 영점(조준경이면 N으로 100/200/300m). 탄은 투사체로 날아간다(raid.shoot → sim/ballistics.js).
import * as THREE from 'three';
import { WEAPONS, AMMO, ITEMS, BAL } from '../core/data.js';
import { carryGrids, findItems, removeFrom, autoInsert, newItem, magLevelText, ammoFitsMag } from '../sim/inventory.js';
import { playGunshot, playUI } from '../core/audio.js';
import { clamp, rand } from '../core/rng.js';
import { swayAmplitude, swayShape } from '../sim/aim.js';
import { weaponStats, nextZero } from '../sim/mods.js';
import { zeroAngle } from '../sim/ballistics.js';

const MAG = BAL.magazines;
const deg = THREE.MathUtils.degToRad;

export class WeaponHandler {
  constructor(raid) {
    this.raid = raid;
    this.slot = raid.loadout.equip.primary ? 'primary' : 'secondary';
    this.busy = null; this.loading = null;
    this.ads = false; this.adsT = 0;
    this.nextShot = 0; this.shotIndex = 0; this.lastShot = -10; this.triggerLatched = false;
    this.recoilP = 0; this.recoilY = 0; this.kick = 0;
    this.swayAmp = 0; this.swayPhase = Math.random() * 6; this.swayP = 0; this.swayY = 0;
    this.shellPref = null;
    this.shoulder = 1; // 1 오른쪽 어깨, -1 왼쪽 어깨(좌수)
    this.buildViewmodel();
  }
  get inst() { return this.raid.loadout.equip[this.slot]; }
  get def() { return this.inst ? WEAPONS[this.inst.id] : null; }
  get player() { return this.raid.player; }

  sensitivityScale() {
    // 정조준 감도 = tan(정조준FOV/2) / tan(기본FOV/2)
    const d = this.def; if (!d) return 1;
    const base = this.raid.baseFovV, ads = this.adsFovV();
    const cur = THREE.MathUtils.lerp(base, ads, this.adsT);
    return Math.tan(deg(cur) / 2) / Math.tan(deg(base) / 2);
  }
  /** 정조준 세로 시야각: 아이언사이트는 총 기본값, 조준경은 배율만큼 좁힌다(tan 기준) */
  adsFovV() {
    const d = this.def; if (!d) return this.raid.baseFovV;
    const z = this.stats?.zoom || 1;
    if (z <= 1.01) return d.adsFov;
    const scoped = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(deg(this.raid.baseFovV) / 2) / z));
    return Math.min(d.adsFov, scoped);
  }

  // ---------- 매 프레임 ----------
  update(dt, input, uiOpen) {
    const now = this.raid.time;
    const w = this.inst, d = this.def;
    const p = this.player;
    // 무기 바꾸기
    if (!uiOpen && !this.loading) {
      if (input.wasPressed('Digit1') && this.slot !== 'primary' && this.raid.loadout.equip.primary) this.swap('primary');
      if (input.wasPressed('Digit2') && this.slot !== 'secondary' && this.raid.loadout.equip.secondary) this.swap('secondary');
    }
    if (!w && this.raid.loadout.equip.primary) this.slot = 'primary';
    if (!this.inst && this.raid.loadout.equip.secondary) this.slot = 'secondary';
    this.stats = this.inst ? weaponStats(this.inst) : null;

    // 삽탄 중: 사격 버튼을 누르면 멈추고 0.6초 동안 총을 든다
    if (this.loading) {
      if (!uiOpen && input.wasPressed('Mouse0')) { this.stopLoading(true); }
      else this.updateLoading(dt);
    }
    if (this.busy) {
      this.busy.t += dt;
      if (this.busy.kind === 'tubeLoad' && !uiOpen && input.wasPressed('Mouse0')) { this._stopTube = true; this.triggerLatched = true; }
      if (this.busy.t >= this.busy.dur) { const b = this.busy; this.busy = null; b.done?.(); }
    }
    const canAct = !this.loading && !this.busy && !p.action && w;
    // 정조준
    this.ads = !uiOpen && input.isDown('Mouse2') && !this.loading && !p.sprinting && !p.action?.lowerGun && (!this.busy || this.busy.kind === 'pump' || this.busy.kind === 'bolt') && !!w;
    const adsTime = this.stats ? this.stats.adsTime : 0.2;
    this.adsT = clamp(this.adsT + (this.ads ? dt : -dt) / adsTime, 0, 1);

    if (!uiOpen && canAct) {
      if (input.wasPressed('KeyR')) this.startReload(input.wasDouble('KeyR'));
      else if (input.wasPressed('KeyV')) this.magCheck();
      else if (input.wasPressed('KeyB')) this.chamberCheck();
      else if (input.wasPressed('KeyX') && d && !d.magItem) this.cycleShellPref();
      else if (input.wasPressed('KeyZ')) this.switchShoulder();
    }
    if (!uiOpen && w && input.wasPressed('KeyN')) this.cycleZero();
    // 사격
    const trig = !uiOpen && input.isDown('Mouse0');
    if (!trig) this.triggerLatched = false;
    if (trig && canAct && !p.sprinting) this.tryFire(now);
    // 반동 회복
    if (now - this.lastShot > 0.08) {
      const k = Math.min(1, dt * 5);
      this.recoilP -= this.recoilP * k; this.recoilY -= this.recoilY * k;
    }
    if (d && now - this.lastShot > d.recoilReset) this.shotIndex = 0;
    this.kick = Math.max(0, this.kick - dt * 8);
    this.updateSway(dt);
    this.updateViewmodel(dt, input);
  }

  swap(slot) {
    this.stopLoading(false);
    this.busy = { kind: 'swap', t: 0, dur: 0.55, done: () => {} };
    this.slot = slot;
    this.rebuildGun();
    playUI('rustle');
  }

  /** N: 조준경이 있으면 영점 거리를 바꾼다(100 → 200 → 300m). 아이언사이트는 고정 */
  cycleZero() {
    const st = this.stats;
    if (!st.zeroable) { this.raid.hud.note(`아이언사이트 영점 ${st.ironZero}m 고정 (조준경을 달면 바꿀 수 있다)`); return; }
    const z = nextZero(this.inst);
    playUI('click');
    this.raid.hud.note(`영점 ${z}m`, 1.6);
  }

  tryFire(now) {
    const w = this.inst, d = this.def;
    if (d.mode !== 'auto' && this.triggerLatched) return;
    if (!w.chamber) {
      if (!this.triggerLatched) { playUI('dry'); this.triggerLatched = true; }
      return;
    }
    const interval = 60 / d.rpm;
    if (this.nextShot < now - interval) this.nextShot = now; // 쉬었다 쏘면 밀린 발을 쌓지 않음
    let shots = 0;
    while (this.nextShot <= now && w.chamber && shots < 4) {
      this.fireOne();
      this.nextShot += interval; shots++;
      if (d.mode !== 'auto') break;
    }
    this.triggerLatched = true;
  }

  fireOne() {
    const w = this.inst, d = this.def, p = this.player, raid = this.raid;
    const ammoId = w.chamber; const a = AMMO[ammoId];
    w.chamber = null;
    // 다음 탄 약실로
    if (d.magItem) { if (w.mag && w.mag.rounds.length) { w.chamber = w.mag.rounds.pop(); w.mag.known = false; } }
    else {
      // 펌프·볼트: 손으로 다음 탄을 올린다(볼트는 노리쇠를 젖혔다 민다). 빈 탄피는 탄이 없어도 빼낸다
      const kind = d.mode === 'bolt' ? 'bolt' : 'pump';
      this.busy = { kind, t: 0, dur: 60 / d.rpm, done: () => { if (!w.chamber && w.tube.length) w.chamber = w.tube.pop(); } };
      setTimeout(() => playUI(kind === 'bolt' ? 'rack' : 'pump'), kind === 'bolt' ? 260 : 220);
    }
    // 확산
    const moving = Math.min(1, p.speedNow / BAL.player.walkSpeed);
    const sp = d.spread;
    // 정조준하면 운(무작위 퍼짐)이 아니라 실력(고정 반동 패턴 제어)으로 맞힌다:
    // 연사 누적 퍼짐은 정조준 정도만큼 사라지고, 이동 퍼짐은 지향사격 30%·정조준 25%만 남는다.
    const hipOnly = 1 - this.adsT;
    let spread = THREE.MathUtils.lerp(sp.hip, sp.ads, this.adsT)
      + sp.move * moving * THREE.MathUtils.lerp(BAL.aim.hipMoveSpreadMul, 1 - BAL.aim.adsMoveSpreadCut, this.adsT)
      + Math.min(sp.max, sp.perShot * this.shotIndex) * hipOnly;
    if (!p.moveState.onGround) spread += 3;
    // 반동 (고정 패턴)
    const pat = d.recoil[Math.min(this.shotIndex, d.recoil.length - 1)];
    const st = this.stats;
    const rmul = (p.crouch > 0.5 ? 0.8 : 1) * (p.body.armFractured() ? 1.4 : 1);
    // 개머리판·손잡이·총구 부품은 같은 패턴을 작게(또는 크게) 만들 뿐이다
    this.recoilP += deg(pat[0]) * rmul * st.recoilMul[0]; this.recoilY += deg(pat[1]) * rmul * st.recoilMul[1];
    this.kick = 1;
    this.shotIndex++;
    this.lastShot = raid.time;
    raid.effects.shake(d.sound === 'shotgun' ? 0.22 : 0.08);
    // 탄 쏘기
    const eye = p.eye();
    const cam = raid.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    // 영점: 총열을 조준선보다 살짝 위로 들어 zero m 에서 탄이 조준점으로 내려오게 한다(탄약·총열마다 각도가 다르다)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const za = zeroAngle(ammoId, st.zero, st.velMul);
    fwd.multiplyScalar(Math.cos(za)).addScaledVector(up, Math.sin(za)).normalize();
    for (let i = 0; i < (a.pellets || 1); i++) {
      const dir = discSpread(fwd, deg(spread + (a.pelletSpread || 0) * (a.pellets > 1 ? 1 : 0)), BAL.aim.centerBias);
      raid.shoot({ origin: eye, dir: [dir.x, dir.y, dir.z], ammoId, velMul: st.velMul, shooter: 'player', tracer: i === 0, weaponId: w.id, suppressed: st.suppressed });
    }
    playGunshot(d.sound, null, { own: true, indoor: p.indoors(), suppressed: st.suppressed });
    raid.emitSound(p.pos, st.soundRadius, 'gunshot', 'player');
    if (!st.hideFlash) raid.effects.muzzleFlash(this.muzzleWorld());
  }

  // ---------- 재장전 ----------
  startReload(quick) {
    const w = this.inst, d = this.def;
    if (!w) return;
    if (!d.magItem) return this.startTubeLoad();
    // 약실이 비었고 지금 탄창에 탄이 남아 있으면 장전 손잡이만 당긴다
    if (!w.chamber && w.mag && w.mag.rounds.length && !quick) {
      playUI('rack');
      this.busy = { kind: 'chambercheck', t: 0, dur: 0.5, done: () => { if (!w.chamber && w.mag?.rounds.length) w.chamber = w.mag.rounds.pop(); } };
      return;
    }
    const grids = carryGrids(this.raid.loadout, { includeBackpack: false });
    const fitsMag = d.mags || [d.magItem];
    const cands = findItems(grids, (o) => fitsMag.includes(o.id) && o !== w.mag).sort((a, b) => b.inst.rounds.length - a.inst.rounds.length);
    if (!cands.length || !cands[0].inst.rounds.length) { this.raid.hud.note('조끼·주머니에 장전할 탄창이 없다'); return; }
    const { grid, inst: newMag } = cands[0];
    const rack = !w.chamber;
    const dur = d.reload * (quick ? MAG.quickDropReloadMul : 1) + (rack ? 0.45 : 0);
    playUI('magOut');
    this.busy = {
      kind: 'reload', t: 0, dur,
      done: () => {
        if (!grid.items.includes(newMag)) return;
        removeFrom(grid, newMag);
        const old = w.mag;
        w.mag = newMag;
        if (old) {
          if (quick || !autoInsert(carryGrids(this.raid.loadout), old)) this.raid.dropOnGround(old, quick ? '빠른 재장전으로 탄창을 떨어뜨렸다' : '빼낸 탄창 넣을 자리가 없어 바닥에 떨어뜨렸다');
        }
        playUI('magIn');
        if (old?.id !== newMag.id) this.rebuildGun(); // 장탄창 등 모양이 다른 탄창
        if (!w.chamber && w.mag.rounds.length) { w.chamber = w.mag.rounds.pop(); setTimeout(() => playUI('rack'), 120); }
        this.raid.ui.refresh();
      },
    };
  }
  /** 샷건: 한 발씩 넣는다. 사격 버튼으로 멈춤 */
  startTubeLoad() {
    const w = this.inst, d = this.def;
    const grids = carryGrids(this.raid.loadout);
    const pickShell = () => {
      const pref = this.shellPref && findItems(grids, (o) => o.id === this.shellPref)[0];
      return pref || findItems(grids, (o) => d.ammo.includes(o.id))[0];
    };
    const total = () => w.tube.length + (w.chamber ? 1 : 0);
    if (total() >= d.mag + 1 || w.tube.length >= d.mag) { this.raid.hud.note('더 넣을 자리가 없다'); return; }
    if (!pickShell()) { this.raid.hud.note(d.mode === 'bolt' ? '맞는 소총탄이 없다' : '샷건 탄이 없다'); return; }
    const step = () => {
      const s = pickShell();
      if (!s || w.tube.length >= d.mag) { this.finishTube(); return; }
      this.busy = { kind: 'tubeLoad', t: 0, dur: d.reload, done: () => {
        const s2 = pickShell(); if (!s2) return this.finishTube();
        s2.inst.count--; if (s2.inst.count <= 0) removeFrom(s2.grid, s2.inst);
        w.tube.push(s2.inst.id); playUI('shell'); this.raid.ui.refresh();
        if (this._stopTube) { this._stopTube = false; return this.finishTube(); }
        step();
      } };
    };
    this._stopTube = false;
    step();
  }
  finishTube() {
    const w = this.inst;
    this.busy = null;
    if (!w.chamber && w.tube.length) {
      const bolt = this.def.mode === 'bolt';
      this.busy = { kind: bolt ? 'bolt' : 'pump', t: 0, dur: bolt ? 0.7 : 0.5, done: () => { if (!w.chamber && w.tube.length) w.chamber = w.tube.pop(); } };
      playUI(bolt ? 'rack' : 'pump');
    }
  }
  cycleShellPref() {
    const d = this.def;
    const i = d.ammo.indexOf(this.shellPref);
    this.shellPref = d.ammo[(i + 1) % d.ammo.length];
    this.raid.hud.note(`장전할 탄: ${ITEMS[this.shellPref].name}`);
  }

  // ---------- 확인 ----------
  magCheck() {
    const w = this.inst, d = this.def;
    this.busy = { kind: 'magcheck', t: 0, dur: MAG.checkSeconds, done: () => {
      let text;
      if (d.magItem) text = w.mag ? `탄창: ${magLevelText(w.mag.rounds.length, ITEMS[w.mag.id].capacity)}` : '탄창이 없다';
      else text = `${d.mode === 'bolt' ? '내장 탄창' : '관형 탄창'}: ${magLevelText(w.tube.length, d.mag)}`;
      this.raid.hud.bigNote(text);
    } };
    playUI('magOut');
  }
  chamberCheck() {
    const w = this.inst;
    this.busy = { kind: 'chambercheck', t: 0, dur: 0.8, done: () => {
      this.raid.hud.bigNote(w.chamber ? `약실: 탄 있음 (${ITEMS[w.chamber].short})` : '약실: 비었음');
    } };
    playUI('rack');
  }

  // ---------- 삽탄 (탄 → 탄창, 탄창 → 탄 빼기) ----------
  /** ammoRef = {grid, inst} 탄 묶음. unload 면 탄창에서 빼서 인벤토리로 */
  startLoading(mag, ammoRef, unload = false) {
    if (this.loading) this.stopLoading(false);
    this.busy = null;
    this.loading = { mag, ammoRef, unload, t: 0, per: unload ? MAG.unloadPerRound : MAG.loadPerRound };
    this.adsT = 0;
    playUI('rustle');
  }
  updateLoading(dt) {
    const L = this.loading;
    L.t += dt;
    while (L.t >= L.per && this.loading) {
      L.t -= L.per;
      const cap = ITEMS[L.mag.id].capacity;
      if (L.unload) {
        if (!L.mag.rounds.length) { this.stopLoading(false); break; }
        const r = L.mag.rounds.pop();
        const s = newItem(r, { count: 1 });
        if (!autoInsert(carryGrids(this.raid.loadout), s)) { L.mag.rounds.push(r); this.raid.hud.note('탄을 넣을 자리가 없다'); this.stopLoading(false); break; }
      } else {
        const a = L.ammoRef.inst;
        if (L.mag.rounds.length >= cap || !a || a.count <= 0 || !ammoFitsMag(a.id, L.mag)) { this.stopLoading(false); break; }
        a.count--; L.mag.rounds.push(a.id);
        if (a.count <= 0) { removeFrom(L.ammoRef.grid, a); }
      }
      L.mag.known = true;
      playUI('round');
      this.raid.ui.refresh();
    }
  }
  loadingProgress() {
    const L = this.loading; if (!L) return null;
    return { n: L.mag.rounds.length, cap: ITEMS[L.mag.id].capacity, unload: L.unload };
  }
  stopLoading(byFire) {
    if (!this.loading) return;
    this.loading = null;
    this.raid.ui.refresh();
    if (this.inst) this.busy = { kind: 'raise', t: 0, dur: MAG.raiseSeconds, done: () => {} };
    if (byFire) this.raid.hud.note('삽탄 멈춤');
  }

  /** Z: 총을 반대쪽 어깨로 옮긴다(좌수 전환). 왼쪽 엄폐물에서 몸을 덜 내밀고 쏠 때 */
  switchShoulder() {
    playUI('click');
    let flipped = false;
    this.busy = {
      kind: 'shoulder', t: 0, dur: BAL.aim.shoulderSwapSeconds,
      flip: () => { if (!flipped) { flipped = true; this.shoulder = -this.shoulder; } },
      done: () => { if (!flipped) this.shoulder = -this.shoulder; this.raid.hud.note(this.shoulder < 0 ? '왼쪽 어깨(좌수)' : '오른쪽 어깨(우수)', 1.5); },
    };
  }

  // ---------- 1인칭 모델 ----------
  buildViewmodel() {
    this.vm = new THREE.Group();
    this.raid.camera.add(this.vm);
    this.gunPivot = new THREE.Group(); this.vm.add(this.gunPivot);
    this.handMat = new THREE.MeshStandardMaterial({ color: '#2f3329', roughness: 0.9 });
    // 삽탄할 때 손에 드는 탄창과 탄
    this.handMag = new THREE.Group();
    const hm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.07), new THREE.MeshStandardMaterial({ color: '#4a4a46', roughness: 0.5, metalness: 0.4 }));
    this.handMag.add(hm);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.09), this.handMat); hand.position.set(0, -0.08, 0); this.handMag.add(hand);
    this.round = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.035, 6), new THREE.MeshStandardMaterial({ color: '#b8923a', metalness: 0.7, roughness: 0.3 }));
    this.round.rotation.x = Math.PI / 2; this.handMag.add(this.round);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.06), this.handMat); this.thumb = thumb; this.handMag.add(thumb);
    this.handMag.visible = false;
    this.vm.add(this.handMag);
    this.vm.traverse((o) => { o.frustumCulled = false; });
    this.rebuildGun();
  }
  rebuildGun() {
    const p = this.gunPivot;
    while (p.children.length) p.remove(p.children[0]);
    this.magMesh = null;
    if (!this.inst) return;
    const d = this.def, v = d.view;
    const mat = new THREE.MeshStandardMaterial({ color: v.color, roughness: 0.55, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.5, metalness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, v.len * 0.55), mat);
    body.position.set(0, -0.04, -v.len * 0.2); p.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, v.len * 0.55, 8), dark);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, -0.02, -v.len * 0.62); p.add(barrel);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.02, 0.01), dark);
    sight.position.set(0, 0.002, -v.len * 0.8); p.add(sight);
    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.018, 0.01), dark);
    rear.position.set(0, 0.0, -0.02); p.add(rear);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.04), dark);
    grip.position.set(0, -0.11, 0.01); grip.rotation.x = 0.25; p.add(grip);
    if (v.len > 0.4) {
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.22), mat); stock.position.set(0, -0.06, 0.16); p.add(stock);
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.2), mat); fore.position.set(0, -0.045, -v.len * 0.45); p.add(fore);
    }
    if (d.magItem) {
      const magId = this.inst.mag?.id || d.magItem;
      const ak = magId.startsWith('mag_ak'), long = ak || magId === 'mag_ks30';
      const mh = magId === 'mag_ak45' ? 0.26 : long ? 0.18 : 0.1;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, mh, 0.06), dark);
      m.position.set(0, -0.08 - mh / 2, long ? -0.12 : 0.01);
      if (ak) m.rotation.x = -0.35;
      p.add(m); this.magMesh = m; this.magRest = m.position.clone();
    }
    if (d.mode === 'bolt') {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6), dark);
      h.rotation.z = Math.PI / 2; h.position.set(0.045, -0.03, -0.04); p.add(h); this.boltHandle = h;
    } else this.boltHandle = null;
    // 부품 모양: 조준경(배율이면 긴 통), 소음기(총구 앞 굵은 통), 개머리판·손잡이는 단순한 덩어리
    const mods = this.inst.mods || {};
    let muzzleZ = -v.len * 0.9;
    if (mods.scope) {
      const big = mods.scope.id === 'scope_4x';
      const sc = new THREE.Mesh(big ? new THREE.CylinderGeometry(0.018, 0.018, 0.2, 10) : new THREE.BoxGeometry(0.03, 0.03, 0.05), dark);
      if (big) sc.rotation.x = Math.PI / 2;
      sc.position.set(0, big ? 0.028 : 0.022, big ? -v.len * 0.35 : -v.len * 0.3); p.add(sc);
      sight.visible = false;
    }
    if (mods.muzzle) {
      const sup = ITEMS[mods.muzzle.id].short.includes('소음기');
      const len = sup ? 0.16 : 0.05;
      const mz = new THREE.Mesh(new THREE.CylinderGeometry(sup ? 0.02 : 0.014, sup ? 0.02 : 0.014, len, 10), dark);
      mz.rotation.x = Math.PI / 2; mz.position.set(0, -0.02, -v.len * 0.9 - len / 2); p.add(mz);
      muzzleZ -= len;
    }
    if (mods.grip) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.03), dark); g.position.set(0, -0.1, -v.len * 0.5); p.add(g); }
    const rh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.12), this.handMat); rh.position.set(0.01, -0.12, 0.05); p.add(rh);
    const lh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.12), this.handMat); lh.position.set(-0.01, -0.08, v.len > 0.4 ? -v.len * 0.45 : -0.02); p.add(lh);
    this.muzzleLocal = new THREE.Vector3(0, -0.02, muzzleZ);
    p.traverse((o) => { o.frustumCulled = false; });
  }
  muzzleWorld() {
    const v = this.muzzleLocal ? this.muzzleLocal.clone() : new THREE.Vector3(0, 0, -0.5);
    return this.gunPivot.localToWorld(v);
  }
  updateViewmodel(dt, input) {
    const p = this.player, t = this.raid.time;
    const hip = new THREE.Vector3(0.16, -0.16, -0.36), ads = new THREE.Vector3(0, -0.013, -0.42);
    const pos = hip.clone().lerp(ads, easeInOut(this.adsT));
    // 걷기 흔들림
    const bob = p.speedNow * (1 - this.adsT * 0.85);
    pos.x += Math.sin(t * 7) * 0.004 * bob; pos.y += Math.abs(Math.cos(t * 7)) * 0.005 * bob;
    // 팔 골절 흔들림은 조준 흔들림(updateSway)으로 옮겼다: 총 모델만 따로 떨면 조준점과 어긋나 보인다
    let rotX = 0, rotZ = 0, lower = 0;
    pos.z += this.kick * 0.05; rotX += this.kick * 0.08;
    if (p.sprinting) { rotX -= 0.35; rotZ += 0.4; pos.x -= 0.05; }
    const b = this.busy;
    if (b) {
      const f = b.t / b.dur;
      const arc = Math.sin(Math.min(1, f) * Math.PI);
      if (b.kind === 'reload') { rotZ += arc * 0.6; rotX += arc * 0.25; pos.y -= arc * 0.05; if (this.magMesh) this.magMesh.position.y = this.magRest.y - arc * 0.25; }
      else if (b.kind === 'swap' || b.kind === 'raise') lower = 1 - f;
      else if (b.kind === 'magcheck') { rotZ += arc * 0.5; pos.x -= arc * 0.06; if (this.magMesh) { this.magMesh.position.y = this.magRest.y - arc * 0.08; this.magMesh.position.x = -arc * 0.05; } }
      else if (b.kind === 'chambercheck') { rotZ -= arc * 0.7; pos.x -= arc * 0.04; pos.z += arc * 0.05; }
      else if (b.kind === 'pump') { pos.z += arc * 0.035; }
      else if (b.kind === 'bolt') { rotZ += arc * 0.25; pos.y -= arc * 0.02; if (this.boltHandle) this.boltHandle.position.z = -0.04 + arc * 0.08; }
      else if (b.kind === 'tubeLoad') { rotZ += 0.7; rotX += 0.3; pos.y -= 0.05; }
      else if (b.kind === 'shoulder') { lower = arc * 0.45; if (f >= 0.5) b.flip(); }
    } else if (this.magMesh) { this.magMesh.position.copy(this.magRest); }
    if (this.loading || p.action?.lowerGun) lower = 1; // 삽탄·부품 교체 중엔 총을 내린다
    this.lower = (this.lower ?? 0) + (lower - (this.lower ?? 0)) * Math.min(1, dt * 10);
    pos.y -= this.lower * 0.5; pos.x += this.lower * 0.08; rotX -= this.lower * 0.9;
    // 좌수: 총 모델을 좌우로 뒤집고 위치·기울기도 거울처럼
    const sh = this.shoulder;
    pos.x *= sh; rotZ *= sh;
    this.gunPivot.scale.x = sh;
    // 마우스 흔들림
    this.swayX = (this.swayX || 0) * 0.85 + input.mouseDX * 0.00004; this.swayY = (this.swayY || 0) * 0.85 + input.mouseDY * 0.00004;
    pos.x -= this.swayX; pos.y += this.swayY;
    this.gunPivot.position.copy(pos);
    this.gunPivot.rotation.set(rotX, 0, rotZ);
    // 삽탄 모션: 손에 탄창을 들고 한 발씩 누름
    const L = this.loading;
    this.handMag.visible = !!L;
    if (L) {
      const f = L.t / L.per;
      this.handMag.position.set((-0.05 + Math.sin(t * 1.3) * 0.003) * sh, -0.1, -0.3);
      this.handMag.rotation.set(0.6, 0.3 * sh, 0.2 * sh);
      const push = Math.sin(f * Math.PI);
      this.round.position.set(0, 0.07 + (L.unload ? push : 1 - push) * 0.03, 0.005);
      this.thumb.position.set(0, 0.09 + (1 - push) * 0.02, 0.02);
    }
  }
  /** 조준 흔들림: 숨쉬기·달린 직후·제압·팔 골절·숨 가쁨. 카메라(=조준점)가 실제로 움직이고 탄은 화면 가운데로 간다 */
  updateSway(dt) {
    const p = this.player;
    const target = swayAmplitude({
      adsT: this.adsT, exert: p.exert, suppression: p.suppression,
      armFractured: p.body.armFractured() && p.body.painkiller <= 0,
      outOfBreath: p.breath.outOfBreath, staminaFrac: p.stamina / BAL.player.stamina.max,
      crouch: p.crouch, holdMul: p.breath.swayMul() * (p.buffMul ? p.buffMul('swayMul') : 1),
    });
    this.swayAmp += (target - this.swayAmp) * Math.min(1, dt * 3);
    // 숨이 빠를수록 빨리 흔들린다. 숨을 참으면 거의 멈춘다
    const hz = (0.22 + 0.35 * p.exert + 0.3 * p.breath.outOfBreath + 0.15 * p.suppression) * (1 - 0.7 * p.breath.holdK);
    this.swayPhase += dt * Math.PI * 2 * hz;
    const [sp, sy] = swayShape(this.swayPhase, this.raid.time, p.suppression);
    this.swayP = deg(this.swayAmp) * sp; this.swayY = deg(this.swayAmp) * sy;
  }
  /** 카메라에 더할 각도: 반동 + 조준 흔들림 */
  recoilOffset() { return [this.recoilP + this.swayP, this.recoilY + this.swayY]; }
}

function easeInOut(x) { return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2; }

const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3();
/** 원(disc) 안에서 퍼뜨린다 (yaw/pitch 따로 굴리면 네모난 탄착군이 된다)
 *  centerBias 0 = 원 안에 고르게, 1 = 가운데로 강하게 몰림 (대부분 조준점 근처에 박힌다) */
export function discSpread(fwd, radians, centerBias = 0) {
  const u = Math.random();
  const r = Math.pow(u, 0.5 + 1.5 * centerBias) * radians, a = Math.random() * Math.PI * 2;
  const up = Math.abs(fwd.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  _t1.crossVectors(fwd, up).normalize(); _t2.crossVectors(_t1, fwd).normalize();
  return fwd.clone().multiplyScalar(Math.cos(r)).addScaledVector(_t1, Math.sin(r) * Math.cos(a)).addScaledVector(_t2, Math.sin(r) * Math.sin(a)).normalize();
}

/** 테스트용: 프레임 간격 dt 로 seconds 동안 연사했을 때 발수 (발사 시계 로직만) */
export function simulateAutoFire(rpm, fps, seconds) {
  const interval = 60 / rpm, dt = 1 / fps;
  let now = 0, next = 0, shots = 0;
  for (let f = 0; f < Math.round(seconds * fps); f++) {
    now += dt;
    if (next < now - interval) next = now;
    while (next <= now) { shots++; next += interval; }
  }
  return shots;
}
