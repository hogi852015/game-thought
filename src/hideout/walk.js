// 은신처 3D 걷기: 2D 배치도와 같은 지하철역을 1인칭으로 걷는다. 레이드의 플레이어·총 코드를 그대로 쓰고,
// 적·타이머·방사능은 없다. 시설 앞에서 F → 배치도의 그 시설 창. 사격장(선로 터널)에서는 실제로 쏴서 영점·낙차·반동을 본다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BAL, HIDEOUT, ITEMS } from '../core/data.js';
import { CollisionWorld } from '../raid/collision.js';
import { Player } from '../raid/player.js';
import { WeaponHandler } from '../raid/weapons.js';
import { Effects } from '../raid/effects.js';
import { stepBullet, muzzleVelocity, STEP } from '../sim/ballistics.js';
import { autoInsert, carryGrids } from '../sim/inventory.js';
import { powered, level, hideoutState } from '../sim/hideout.js';
import { stationGeometry, floorAt, roomAt, F, C } from './geometry.js';
import { setListener, playUI, startLoop, loopGainFor } from '../core/audio.js';
import { roomOpen } from '../sim/hideout.js';

const L = HIDEOUT.layout;
const deg = THREE.MathUtils.degToRad;
const MAT = {
  floor: ['#77756b', 0.9], platform: ['#8a8778', 0.9], tile: ['#a7a69a', 0.8], concrete: ['#6d6c64', 0.95], ceiling: ['#55544e', 1],
  glass: ['#8fb0b4', 0.2], rail: ['#4a4038', 0.6], metal: ['#5c6266', 0.5], shelf: ['#4d4f46', 0.7], wood: ['#6b5236', 0.85],
  shutter: ['#7c7f78', 0.55], rust: ['#6b4530', 0.8], generator: ['#5d6b3a', 0.6], board: ['#3d3a30', 0.9], rubble: ['#8a8276', 1],
  train: ['#7a8a8e', 0.55], bed: ['#c8c4b4', 0.9], medcab: ['#d0ccc2', 0.6], sand: ['#7a6a4c', 1], target: ['#e8e2cc', 0.9],
};

export class HideoutWalk {
  /** at: 'range' 이면 사대 앞에서 시작 */
  constructor(app, { at = null } = {}) {
    this.app = app; this.profile = app.profile; this.settings = app.settings;
    this.hud = app.hud; this.ui = app.ui;
    this.isHideout = true; this.scav = false; this.ended = false;
    this.loadout = this.profile.loadout;
    this.time = 0; this.timeLeft = Infinity; this.power = powered(this.profile);
    this.bullets = []; this.focus = null; this.enemies = []; this.monsters = [];
    this.map = {
      bounds: L.bounds, extracts: [], darkZones: [], radZones: [],
      river: { x0: 1e9, x1: -1e9, crossings: [] },
      buildings: [{ x0: L.bounds[0], z0: -30, x1: L.bounds[1], z1: 30 }], // 어디나 실내(발소리·총소리 울림)
    };
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#050505');
    this.scene.fog = new THREE.Fog('#050505', 30, this.power ? 160 : 55);
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.03, 600);
    this.scene.add(this.camera);
    this.updateFov();

    this.geo = stationGeometry(this.profile);
    this.boxes = this.geo.boxes;
    this.col = new CollisionWorld(this.boxes, L.bounds, null);
    this.buildMeshes();
    this.buildLights();
    this.buildTargets();

    const spawn = at === 'range' ? { pos: [L.range.shooterX - 0.2, 6.5], yaw: -90 } : L.spawn;
    this.player = new Player(this, spawn, this.profile);
    this.player.pos[1] = floorAt(this.boxes, spawn.pos[0], spawn.pos[1]);
    this.effects = new Effects(this);
    this.weapons = new WeaponHandler(this);
    this.flashlight = new THREE.SpotLight('#fff4dd', 0, 38, deg(24), 0.45, 1.4);
    this.flashlight.position.set(0.15, -0.1, 0); this.camera.add(this.flashlight);
    this.flashlight.target.position.set(0, 0, -5); this.camera.add(this.flashlight.target);
    for (const g of carryGrids(this.loadout, { includeSecure: true })) for (const o of g.items) if (o.rounds) o.known = true;
    this.loops = {};
    if (this.power) this.loops.gen = startLoop('generator', [L.anchors.generator[0], F + 0.8, L.anchors.generator[1]]);
    this.hud.startRaid(this);
    this.hud.bigNote(this.power ? '폐쇄된 지하철역 — 발전기가 돈다' : hideoutState(this.profile).levels.generator ? '폐쇄된 지하철역 — 연료가 떨어져 비상등만 켜져 있다' : '폐쇄된 지하철역 — 비상등만 켜져 있다');
  }

  updateFov() {
    const a = innerWidth / innerHeight;
    this.baseFovV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(deg(BAL.player.fovHorizontal) / 2) / Math.max(a, 1.25)));
    this.camera.aspect = a;
  }

  // ---------- 레이드 인터페이스(플레이어·총 코드가 부르는 것) ----------
  inDark() { return false; }
  insideAt() { return true; } // 역 전체가 지하(발소리·총소리 울림)
  radRateAt() { return 0; }
  hasPower() { return this.power; }
  emitSound() {}
  enemyStep() {}
  onPlayerDeath() {}
  questNotify() { return []; }
  makeSquadHostile() {}
  ignoresPlayer() { return true; }
  explode() {}
  popSmoke() {}
  smokeBlocks() { return false; }
  /** 은신처에선 바닥에 떨어진 물건(빠른 재장전 탄창 등)을 창고로 보낸다 */
  dropOnGround(inst, note) {
    if (autoInsert([this.profile.stash], inst)) this.hud.note(`${note ? note + ' — ' : ''}${ITEMS[inst.id].name}은(는) 창고로 옮겼다`);
    else this.hud.note('창고에 자리가 없어 들고 있다');
  }

  // ---------- 그리기 ----------
  buildMeshes() {
    const groups = {};
    for (const b of this.boxes) {
      if (b.visible === false) continue;
      const key = b.mat || 'concrete';
      const g = new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      g.translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (ay > 0.5) uv.setXY(i, x / 2, z / 2); else if (ax > 0.5) uv.setXY(i, z / 2, y / 2); else uv.setXY(i, x / 2, y / 2);
      }
      (groups[key] ||= []).push(g);
    }
    this.meshes = [];
    for (const [key, list] of Object.entries(groups)) {
      if (key === 'target') continue; // 표적은 따로
      const [color, rough] = MAT[key] || MAT.concrete;
      const tex = tileTexture(key);
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: ['metal', 'rail', 'shutter', 'train'].includes(key) ? 0.3 : 0, map: tex });
      if (key === 'glass') { m.transparent = true; m.opacity = 0.22; m.depthWrite = false; }
      const mesh = new THREE.Mesh(mergeGeometries(list), m);
      this.scene.add(mesh); this.meshes.push(mesh);
    }
    // 역 이름판·안내판
    const sign = (text, x, y, z, ry = 0, w = 4) => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 96;
      const g = c.getContext('2d'); g.fillStyle = '#1b3a5a'; g.fillRect(0, 0, 512, 96); g.fillStyle = '#e8eef2'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const mm = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512), new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.25 }));
      mm.position.set(x, y, z); mm.rotation.y = ry; this.scene.add(mm);
    };
    sign('봉쇄선역 · 폐쇄', -20, C - 0.7, -9.8, 0, 5);
    sign('매표소', -27, F + 2.6, 9.8, Math.PI, 2.4);
    sign('승강장 →', -2.2, F + 2.9, 0, -Math.PI / 2, 2.6);
    sign('변전실', -25, F + 2.6, -9.8, 0, 2.2);
    sign('역무실', -11, F + 2.6, -9.8, 0, 2.2);
    sign('봉쇄선역', 30, C - 1.2, -8.8, 0, 5);
    sign('봉쇄선역', 30, C - 1.2, 8.8, Math.PI, 5);
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#a0a8b0', '#30281e', this.power ? 0.35 : 0.08));
    // 비상등: 늘 켜진 흐린 주황 등
    for (const [x, z] of this.geo.emergency) {
      const l = new THREE.PointLight('#ff9a50', this.power ? 0 : 5, 16, 1.6);
      l.position.set(x, this.lampY(x, z) - 0.3, z); this.scene.add(l);
    }
    // 천장 등: 전기가 들어오면 하나씩 켜진다(등 갓은 늘 그린다)
    this.lamps = [];
    const fixGeo = new THREE.BoxGeometry(1.6, 0.08, 0.25);
    this.geo.lamps.forEach(([x, z], i) => {
      const room = roomAt(x, z);
      const usable = !room || roomOpen(this.profile, room);
      const mat = new THREE.MeshStandardMaterial({ color: '#d8d4c4', emissive: '#000000' });
      const fx = new THREE.Mesh(fixGeo, mat); const y = this.lampY(x, z); fx.position.set(x, y, z); this.scene.add(fx);
      const lamp = { mat, delay: this.power && usable ? 0.6 + i * 0.22 : -1, light: null, pos: [x, y - 0.2, z] };
      // 실제 빛은 몇 개만(성능): 짝수 번째 + 터널
      if (usable && (i % 2 === 0 || x > 58 || (room && !['concourse', 'platform_west', 'platform_east'].includes(room.id)))) { lamp.light = new THREE.PointLight('#ffe2b0', 0, 26, 1.5); lamp.light.position.set(x, y - 0.3, z); this.scene.add(lamp.light); }
      this.lamps.push(lamp);
    });
  }
  lampY(x, z) {
    const r = roomAt(x, z);
    if (r?.id === 'stairs') return 7.2;
    if (r?.id === 'train') return F + 2.25;
    if (r?.floor === 0 && x > 60) return 4.7;
    return C - 0.15;
  }

  buildTargets() {
    this.targets = this.geo.targets.map((t) => {
      const tex = targetTexture(t.dist);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, t.h, t.w), new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: this.power ? 0.55 : 0.02 }));
      m.position.set(t.center[0] + 0.03, t.center[1], t.center[2]);
      this.scene.add(m);
      return { ...t, mesh: m, marks: [] };
    });
    this.markGeo = new THREE.CircleGeometry(0.018, 8);
    this.markMat = new THREE.MeshBasicMaterial({ color: '#111' });
  }

  // ---------- 사격 ----------
  shoot({ origin, dir, ammoId, velMul = 1, shooter, tracer }) {
    const v0 = muzzleVelocity(ammoId, velMul);
    const b = { ammoId, shooter, origin: [...origin], pos: [...origin], vel: [dir[0] * v0, dir[1] * v0, dir[2] * v0], life: 0, dist: 0, dead: false };
    if (tracer && Math.random() < 0.5) b.streak = this.effects.streak();
    this.bullets.push(b);
    this.advanceBullet(b, Math.min(STEP * 2, 1 / 120));
  }
  updateBullets(dt) {
    for (const b of this.bullets) if (!b.dead) this.advanceBullet(b, dt);
    for (const b of this.bullets) if (b.streak && (b.dead || b.dist > 4)) {
      const k = 0.018;
      this.effects.setStreak(b.streak, b.pos, [b.pos[0] - b.vel[0] * k, b.pos[1] - b.vel[1] * k, b.pos[2] - b.vel[2] * k], b.dead);
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }
  advanceBullet(b, dt) {
    let left = dt;
    while (left > 1e-6 && !b.dead) {
      const h = Math.min(STEP * 2, left); left -= h;
      const p0 = [...b.pos];
      const len = stepBullet(b, h);
      b.life += h; b.dist += len;
      if (len <= 1e-6) continue;
      const d = [(b.pos[0] - p0[0]) / len, (b.pos[1] - p0[1]) / len, (b.pos[2] - p0[2]) / len];
      const wh = this.col.raycast(p0, d, len);
      if (wh) {
        const end = [p0[0] + d[0] * wh.t, p0[1] + d[1] * wh.t, p0[2] + d[2] * wh.t];
        b.pos = end; b.dead = true;
        if (wh.box.tag === 'target') this.hitTarget(wh.box, end);
        else this.effects.impact(end, wh.normal, wh.box.mat === 'metal' || wh.box.mat === 'rail' ? 'metal' : 'concrete');
        break;
      }
      if (b.life > BAL.ballistics.maxLife || b.dist > BAL.ballistics.maxRange) b.dead = true;
    }
  }
  /** 표적에 맞음: 자국을 남기고, 가운데에서 위·아래·옆으로 몇 cm 인지 알려 준다 */
  hitTarget(box, p) {
    const t = this.targets.find((x) => x.box === box);
    if (!t) return;
    const up = (p[1] - t.center[1]) * 100, right = (p[2] - t.center[2]) * 100; // 동쪽(+x)을 보고 쏘므로 오른쪽 = +z
    const m = new THREE.Mesh(this.markGeo, this.markMat);
    m.position.set(t.center[0] - 0.005, p[1], p[2]); m.rotation.y = -Math.PI / 2;
    this.scene.add(m); t.marks.push(m);
    const v = (cm, a, b) => (Math.abs(cm) < 1 ? '' : `${cm > 0 ? a : b} ${Math.abs(Math.round(cm))}cm`);
    const parts = [v(up, '위', '아래'), v(right, '오른쪽', '왼쪽')].filter(Boolean);
    const ring = Math.hypot(up, right) < (t.dist >= 200 ? 15 : 10) ? ' · 중앙' : '';
    this.hud.note(`${t.dist}m 표적 명중${ring} — ${parts.length ? parts.join(' · ') : '정중앙'}`, 4);
    playUI('clank', p);
  }
  clearMarks() {
    for (const t of this.targets) { for (const m of t.marks) this.scene.remove(m); t.marks = []; }
    this.hud.note('표적 자국을 지웠다');
  }

  // ---------- 상호작용 ----------
  updateFocus() {
    const eye = this.player.eye(), f = this.player.forward();
    let best = null, bestD = 1e9;
    for (const s of this.geo.spots) {
      const v = [s.pos[0] - eye[0], s.pos[1] - eye[1], s.pos[2] - eye[2]];
      const d = Math.hypot(v[0], v[2]);
      if (d > s.r) continue;
      const dot = (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) / Math.max(0.01, Math.hypot(...v));
      if (dot < 0.45 && d > 1.2) continue;
      if (d < bestD) { bestD = d; best = s; }
    }
    this.focus = best ? { label: best.label, spot: best } : null;
  }
  interact() {
    const s = this.focus?.spot; if (!s) return;
    if (s.id === 'range' && this.targets.length) { this.clearMarks(); return; }
    playUI('click');
    if (s.id === 'stash') return this.app.endWalk({ tab: 'stash' });
    if (s.id === 'gearrack' || s.id === 'exit') return this.app.endWalk({ tab: 'raid' });
    this.app.endWalk({ tab: 'base', select: s.id });
  }

  // ---------- 매 프레임 ----------
  update(dt, input) {
    if (this.ended) return;
    this.time += dt;
    const uiOpen = this.ui.inventoryOpen || this.app.paused;
    const p = this.player;
    if (input.wasPressed('Tab')) { if (this.ui.inventoryOpen) this.ui.closeInventory(); else this.ui.openInventory(null); }
    if (!uiOpen) {
      if (input.wasPressed('KeyF')) this.interact();
      if (input.wasPressed('KeyH')) p.quickHeal();
    }
    if (p.action?.anchor && Math.hypot(p.pos[0] - p.action.anchor[0], p.pos[2] - p.action.anchor[2]) > 1.5) p.cancelAction(true);
    p.update(dt, input, uiOpen);
    this.weapons.update(dt, input, uiOpen);
    this.updateBullets(dt);
    this.effects.update(dt, this.camera);
    this.updateFocus();
    // 천장 등이 차례로 켜진다
    for (const l of this.lamps) {
      if (l.delay < 0) continue;
      l.delay -= dt;
      if (l.delay <= 0) {
        l.delay = -1;
        l.mat.emissive.set('#ffe2b0'); l.mat.emissiveIntensity = 1.2;
        if (l.light) l.light.intensity = l.pos[0] > 58 ? 14 : 18;
        playUI('click', l.pos);
      }
    }
    if (this.loops.gen) this.loops.gen.setGain(loopGainFor([L.anchors.generator[0], F + 0.8, L.anchors.generator[1]], 70) * 0.5);
    const eye = p.eye();
    const [rp, ry] = this.weapons.recoilOffset();
    const sh = this.effects.shakeOffset;
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(p.pitch + rp + sh[0], p.yaw + ry + sh[1], sh[2] + p.leanRoll(), 'YXZ');
    const targetFov = THREE.MathUtils.lerp(this.baseFovV, this.weapons.adsFovV(), this.weapons.adsT);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) { this.camera.fov = targetFov; this.camera.updateProjectionMatrix(); }
    this.flashlight.intensity = p.flashlight ? 30 : 0;
    setListener(eye, p.forward());
    this.hud.update(this, dt);
  }

  /** 걷기를 끝낼 때: 몸 상태(의약품을 썼을 수 있다)를 프로필에 돌려놓는다 */
  finish() {
    if (this.ended) return;
    this.ended = true;
    this.weapons.stopLoading?.(false);
    for (const l of Object.values(this.loops)) l?.stop?.();
    const b = this.player.body;
    const full = Object.keys(b.hp).every((k) => b.hp[k] >= b.max[k] - 1e-6 && b.max[k] >= BAL.body.parts[k].hp);
    this.profile.health = full ? null : { hp: { ...b.hp }, max: { ...b.max } };
    this.profile.dose = this.player.dose;
  }
  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); });
  }
}

// ---------- 텍스처 ----------
const texCache = {};
function tileTexture(kind) {
  if (texCache[kind]) return texCache[kind];
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
  const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) { const v = (Math.random() - 0.5) * 26; img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v; }
  g.putImageData(img, 0, 0);
  if (kind === 'tile' || kind === 'floor' || kind === 'platform') {
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
    for (let i = 0; i <= s; i += s / 4) { g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.stroke(); }
  }
  if (kind === 'shutter') { g.strokeStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < s; i += 8) { g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke(); } }
  for (let i = 0; i < 25; i++) { g.fillStyle = `rgba(40,30,20,${Math.random() * 0.1})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, Math.random() * 22, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return (texCache[kind] = t);
}
function targetTexture(dist) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 384;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e2cc'; g.fillRect(0, 0, 256, 384);
  // 사람 상반신 실루엣 + 동심원
  g.fillStyle = '#3a4a3a';
  g.beginPath(); g.arc(128, 80, 46, 0, 7); g.fill();
  g.fillRect(48, 130, 160, 254);
  g.strokeStyle = '#e8e2cc'; g.lineWidth = 4;
  for (const r of [20, 45, 70]) { g.beginPath(); g.arc(128, 192, r, 0, 7); g.stroke(); }
  g.fillStyle = '#c03020'; g.beginPath(); g.arc(128, 192, 7, 0, 7); g.fill();
  g.fillStyle = '#111'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.fillText(`${dist}m`, 128, 370);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
