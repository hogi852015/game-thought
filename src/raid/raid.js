// 레이드 한 판: 맵·적·변이체·상자·발전기·아치교·탈출·30분 타이머를 묶는다.
import * as THREE from 'three';
import { BAL, MAPS, ITEMS, ENEMIES, LOOT, AMMO } from '../core/data.js';
import { allBoxes, CONTAINER_SIZES } from './mapgeom.js';
import { CollisionWorld } from './collision.js';
import { Terrain } from './terrain.js';
import { MultiNav } from './multinav.js';
import { buildWorld } from './world.js';
import { Player } from './player.js';
import { WeaponHandler } from './weapons.js';
import { Enemy, HITBOXES, slab, hitNormal } from './enemy.js';
import { Squad } from './squad.js';
import { Monster } from './monster.js';
import { Effects } from './effects.js';
import { resolveHit, armorForPart } from '../sim/combat.js';
import { stepBullet, muzzleVelocity, speedFactor, STEP } from '../sim/ballistics.js';
import { rollLoot } from '../sim/loot.js';
import { rollLayout } from '../sim/layout.js';
import { applyNight, nightVisibility, fogDensityFor, litAt } from '../sim/night.js';
import { makeGrid, autoInsert, carryGrids, consumeItem, countItem, newLoadout, newItem } from '../sim/inventory.js';
import { notifyQuests, activeVisitSpots } from '../sim/quests.js';
import { saveProfile } from '../core/profile.js';
import { lockInfo, findKey, useKey, kickDoor, usesLeft, lockedRoomAt } from '../sim/locks.js';
import { setListener, playHit, playUI, playStep, startLoop, loopGainFor, updateGeiger, playWhiz } from '../core/audio.js';
import { rand, chance, pickWeighted } from '../core/rng.js';

const deg = THREE.MathUtils.degToRad;
const NIGHT_SKY = '#121826', NIGHT_FOG = '#06080c'; // 밤하늘, 어둠(안개) 색: 먼 곳은 하늘보다 어둡게 묻힌다
const AMMO_PELLETS = (id) => AMMO[id]?.pellets || 1;
const BALL = BAL.ballistics;
const SOUND_SPEED = BAL.ballistics.speedOfSound;

export class Raid {
  /**
   * opts.scav = 두 번째 캐릭터로 출격(opts.loadout 은 그 캐릭터의 장비)
   * opts.carry = 트랜짓으로 넘어온 연속 레이드: { body, dose, timeLeft, kills, events, moves, arrive, elapsed }
   */
  constructor(app, profile, { mapId = 'riverside', scav = false, loadout = null, carry = null, night = false } = {}) {
    this.app = app; this.profile = profile; this.settings = app.settings;
    this.hud = app.hud; this.ui = app.ui;
    this.mapId = mapId; this.carry = carry;
    // 매판 배치가 달라진다: 적 분대는 구역별 후보 자리 중 일부, 상자는 묶음별 일부·희귀 상자는 확률, 여러 층 건물의 열린 호실
    this.map = rollLayout(MAPS[mapId]);
    // 밤: 트랜짓으로 넘어오면 낮밤은 그대로 이어진다. 적은 30% 적고 상자는 더 많이 든다
    this.night = carry ? !!carry.night : !!night;
    if (this.night) this.map = applyNight(this.map);
    this.nvgOn = false; this.lit = false;
    this.scav = scav;
    this.loadout = loadout || profile.loadout;
    // 두 번째 캐릭터는 레이드가 시작되고 10분쯤 지나서 들어간다
    this.joinedAt = scav ? BAL.scav.joinSeconds : 0;
    this.time = 0; this.timeLeft = carry ? carry.timeLeft : BAL.raid.seconds - this.joinedAt;
    this.moves = carry?.moves || 0; this.elapsedBefore = carry?.elapsed || 0;
    // 배수 터널: 강변 쪽은 다리 제어실 수문 밸브로 연다. 트랜짓으로 넘어왔으면 이미 열려 있다
    this.sluiceOpen = !!carry; this.sluiceClosed = false; this.sluiceWarned = false;
    this.sendGrid = makeGrid(...BAL.transit.sendBox); this.sentCount = 0;
    this.openGates = new Set();
    this.hostileSquads = new Set(); // 두 번째 캐릭터가 건드린 밴딧 분대
    this.spotT = {}; this.spotsDone = new Set();
    this.power = false; this.bridge = 'up'; this.bridgeT = 0;
    this.ended = false; this.kills = carry?.kills || 0; this.events = carry ? [...carry.events] : [];
    this.bullets = []; // 날아가는 탄(투사체)
    this.startValue = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.03, 900);
    this.scene.add(this.camera);
    this.updateFov();

    this.terrain = new Terrain(this.map);
    this.boxes = allBoxes(this.map, this.terrain);
    if (this.sluiceOpen) for (const b of this.boxes) if (b.gate === 'sluice_gate') b.disabled = true;
    this.col = new CollisionWorld(this.boxes, this.map.bounds, this.terrain);
    // 길찾기: 땅 격자 + 건물 층마다 작은 격자(계단으로 이어짐)
    this.nav = new MultiNav(this.map, this.terrain);
    this.rebuildNav();
    this.world = buildWorld(this.scene, this.map, this.boxes, this.terrain);
    app.renderer.toneMappingExposure = 1;
    if (this.night) this.setupNight();
    // 잠긴 문: 닫힌 문짝 상자는 이동·총알·시야·길찾기를 막는다. 열면 그 판 동안 열려 있다
    this.openLocks = new Set();
    this.doors = this.world.doors.map((w) => {
      const b = w.box, dr = b.door;
      const mid = (dr.a + dr.b) / 2;
      return { kind: 'door', box: b, lock: lockInfo(this.map, b.lock), kicks: 0, open: false, w, anim: 0, wobbleT: 0,
        center: dr.horizontal ? [mid, 1.2, dr.fixed] : [dr.fixed, 1.2, mid] };
    });

    // 손전등
    this.flashlight = new THREE.SpotLight('#fff4dd', 0, 38, deg(24), 0.45, 1.4);
    this.flashlight.position.set(0.15, -0.1, 0); this.camera.add(this.flashlight);
    this.flashlight.target.position.set(0, 0, -5); this.camera.add(this.flashlight.target);

    // 상자(루트는 처음 열 때가 아니라 시작할 때 굴린다)
    this.lootables = this.map.containers.map((c, i) => {
      const [w, h, d, y] = CONTAINER_SIZES[c.type] || [1, 1, 1, 0];
      return { kind: 'container', type: c.type, name: LOOT[c.type].name, pos: [c.pos[0], (c.pos[1] || 0) + y + h / 2, c.pos[2]], grid: rollLoot(c.type, c.bonusRolls || 0), searched: false, search: LOOT[c.type].search, mesh: this.world.containerMeshes[i],
        lock: c.lock ? lockInfo(this.map, c.lock) : null, unlocked: !c.lock, inRoom: lockedRoomAt(this.map, c.pos[0], c.pos[2]) };
    });
    this.groundPiles = [];
    this.placeQuestItems();
    if (scav) this.lootEarlier();

    const arrive = carry && this.map.transitArrivals?.[carry.arrive];
    const spawn = arrive || this.map.playerSpawns[Math.floor(Math.random() * this.map.playerSpawns.length)];
    // 두 번째 캐릭터는 본 캐릭터와 체력·피폭을 따로 쓴다(매번 멀쩡한 몸으로 시작). 트랜짓은 몸을 그대로 가져온다(출혈·골절 포함)
    this.player = new Player(this, spawn, scav ? { health: null, dose: 0 } : carry ? { body: carry.body, dose: carry.dose, energy: carry.energy, hydration: carry.hydration } : profile);
    this.effects = new Effects(this);
    this.weapons = new WeaponHandler(this);
    this.enemies = this.map.enemies.map((s, i) => new Enemy(this, s, i));
    // 분대 전술 팩션(PMC)은 분대 단위로 묶는다: 순찰 대열·무전·역할·연막 후퇴
    this.squads = [];
    this.smokes = [];
    {
      const by = new Map();
      this.map.enemies.forEach((s, i) => {
        const e = this.enemies[i];
        if (!e.f.squadTactics) return;
        const key = `${s.faction}:${s.squad}`;
        if (!by.has(key)) { const sq = new Squad(this, key, s.faction, s.route); by.set(key, sq); this.squads.push(sq); }
        by.get(key).add(e);
      });
    }
    // 변이체: 배수로에 고정 1마리 + 레이드당 40% 확률로 다른 곳에 1마리(늦게 나타남, 미리 울음으로 예고)
    this.monsters = [new Monster(this, this.map.monster.home)];
    if (chance(ENEMIES.monster.spawnChanceRoaming)) {
      const opts = this.map.monster.roamingSpawns.filter((p) => Math.hypot(p[0] - spawn.pos[0], p[1] - spawn.pos[1]) > 120);
      if (opts.length) this.monsters.push(new Monster(this, opts[Math.floor(Math.random() * opts.length)], { dormantFor: Math.max(30, rand(300, 1100) - this.joinedAt) }));
    }
    this.interactables = this.map.interactables;
    // 은신처에서 직접 채워 온 탄창은 탄 수를 안다
    for (const g of carryGrids(this.loadout, { includeSecure: true })) for (const o of g.items) if (o.rounds) o.known = true;
    this.loops = { wind: startLoop('wind', null) };
    this.loops.wind.setGain(0.25);
    // 탈출구 소리(트럭 공회전·플레어·보트). 엘리베이터 모터는 전기가 들어오면 켠다
    this.extractLoops = this.world.extractSounds.map((s) => ({ s, loop: s.needsPower ? null : startLoop(s.kind, s.pos) }));
    this.genSoundT = 0;
    this.extractT = 0; this.extractId = null;
    this.ambientK = 1;
    this.focus = null;
    this.hud.startRaid(this);
    if (scav) this.hud.bigNote(`두 번째 캐릭터 — 레이드가 시작되고 ${Math.round(this.joinedAt / 60)}분이 지났다`);
    if (carry) this.hud.bigNote(`${this.map.name} — 침수 터널을 빠져나왔다. 남은 시간 ${Math.floor(this.timeLeft / 60)}분`);
    else if (this.night && !scav) this.hud.bigNote(`${this.map.name} — 밤. 달빛으로는 30m 앞도 겨우 보인다`);
    // 넘어온 터널에서 물 흐르는 소리
    this.transitLoops = this.interactables.filter((i) => i.kind === 'transit').map((t) => ({ t, loop: this.sluiceOpen ? startLoop('water', [t.pos[0], t.pos[1] + 1, t.pos[2]]) : null }));
  }

  /** 늦게 들어가면 다른 누군가가 이미 상자 몇 개를 털어 갔다 */
  lootEarlier() {
    for (const l of this.lootables) {
      if (l.lock || l.inRoom) continue; // 잠긴 곳은 아무도 못 들어갔다
      if (!chance(BAL.scav.lootedContainerFrac)) continue;
      l.searched = true;
      // 값나가는 것부터 가져갔다
      const items = [...l.grid.items].sort((a, b) => (ITEMS[b.id].price || 0) - (ITEMS[a.id].price || 0));
      const take = Math.ceil(items.length * 0.7);
      l.grid.items = items.slice(take);
    }
  }
  /** 이 적이 플레이어를 못 본 척하나: 두 번째 캐릭터에게 밴딧은 먼저 쏘지 않는다(그 분대를 쏘기 전까지) */
  ignoresPlayer(e) {
    return this.scav && e.factionId === 'bandit' && !this.hostileSquads.has(e.squad);
  }
  makeSquadHostile(e) {
    if (!this.scav || e.factionId !== 'bandit' || this.hostileSquads.has(e.squad)) return;
    this.hostileSquads.add(e.squad);
    const p = this.player.pos;
    for (const m of this.enemies) {
      if (m === e || m.dead || m.factionId !== 'bandit' || m.squad !== e.squad) continue;
      m.lastKnown = [p[0], p[1], p[2]];
      m.heardAt = [p[0], p[1], p[2]]; m.heardTime = this.time;
      m.aware = Math.max(m.aware, 0.9);
      if (m.state !== 'combat') m.queued = 'suspicious';
    }
    this.hud.note('밴딧 분대가 너를 적으로 본다', 5);
  }

  updateFov() {
    // 가로 시야각 95°를 기준으로 세로 시야각을 구한다(와이드 화면에서도 같은 가로 시야)
    const a = innerWidth / innerHeight;
    const hRef = deg(BAL.player.fovHorizontal);
    this.baseFovV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hRef / 2) / Math.max(a, 1.25)));
    this.camera.aspect = a;
  }

  // ---------- 밤 ----------
  /** 밤 하늘·달빛·안개. 발전기 조명은 멀리서도 등이 보이게(안개 무시) 하고 빛무리를 단다 */
  setupNight() {
    const w = this.world;
    this.scene.background = new THREE.Color(NIGHT_SKY);
    this.scene.fog = new THREE.FogExp2(NIGHT_FOG, fogDensityFor(BAL.night.visibility));
    w.hemi.color.set('#5d6f96'); w.hemi.groundColor.set('#33373c');
    w.sun.color.set('#9fb4e0'); // 달빛
    w.sun.position.set(-60, 120, -50);
    this.nightFog = this.scene.fog.density;
    // 조명 빛무리(처음엔 안 보임). 안개를 무시해서 먼 곳에서도 불 켜진 곳이 보인다
    const tex = glowTexture();
    this.glows = w.lights.map((l) => {
      l.mat.fog = false; l.mat.needsUpdate = true;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ffd9a0', transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      sp.scale.set(7, 7, 1); sp.position.copy(l.light.position); sp.position.y += 0.2;
      this.scene.add(sp);
      return sp;
    });
  }
  /** 밤: 서 있는 곳(실내·깜깜한 곳·조명 아래)과 손전등·야간투시경에 따라 보이는 거리를 안개로 맞춘다 */
  updateNight(dt, dark, inside) {
    const p = this.player, w = this.world;
    this.lit = litAt(this.map.lights, this.power, p.pos[0], p.pos[1] + 1, p.pos[2]);
    if (this.nvgOn && !this.loadout.equip.nvg) this.nvgOn = false; // 벗었다
    const vis = nightVisibility({ indoors: inside, dark, flashlight: p.flashlight, lit: this.lit, nvg: this.nvgOn });
    const target = fogDensityFor(vis);
    this.nightFog += (target - this.nightFog) * Math.min(1, dt * 1.5);
    this.scene.fog.density = this.nightFog;
    const nv = this.nvgOn ? 1 : 0;
    // 야간투시경은 빛을 증폭한다: 달빛·주변광을 크게 올리고 화면은 HUD에서 초록으로 바꾼다
    w.hemi.intensity = (1.5 + nv * 1.5) * Math.max(0.2, this.ambientK) + (this.lit ? 0.6 : 0);
    w.sun.intensity = (0.9 + nv * 1.0) * Math.max(0.15, this.ambientK);
    // 빛 증폭: 노출을 올린다(은신처·낮 레이드는 1)
    this.app.renderer.toneMappingExposure = this.nvgOn ? 3.2 : 1.15;
    this.scene.fog.color.set(this.nvgOn ? '#2a382a' : this.lit ? '#1c1812' : NIGHT_FOG);
    this.scene.background.set(this.nvgOn ? '#3a4a3a' : NIGHT_SKY);
    for (let i = 0; i < this.glows.length; i++) this.glows[i].material.opacity = w.lights[i].light.intensity > 0 ? 0.85 : 0;
  }
  toggleNvg() {
    if (!this.loadout.equip.nvg) { this.hud.note('야간투시경이 없다 (장비 칸에 끼워야 한다)', 2.5); return; }
    this.nvgOn = !this.nvgOn;
    playUI('click');
    this.hud.note(this.nvgOn ? '야간투시경을 내렸다' : '야간투시경을 올렸다', 1.5);
  }

  // ---------- 질의 ----------
  inDark(x, z, y = 0) { return this.map.darkZones.some((d) => x > d.min[0] && x < d.max[0] && z > d.min[1] && z < d.max[1] && (d.maxY == null || y < d.maxY)); }
  /** 이 점이 지붕 있는 곳 안인가(1층 건물 또는 여러 층 건물) */
  insideAt(x, y, z) {
    const m = this.map;
    if ((m.buildings || []).some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y < b.h)) return true;
    return (m.footprints || []).some((f) => x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && y < f.h - 0.5);
  }
  radRateAt(x, z) {
    let r = 0;
    for (const zn of this.map.radZones) { const d = Math.hypot(x - zn.pos[0], z - zn.pos[1]); if (d < zn.radius) r += zn.rate * (1 - d / zn.radius) ** 0.7; }
    return r;
  }
  hasPower() { return this.power; }

  // ---------- 소리 ----------
  emitSound(pos, radius, kind, source) {
    for (const e of this.enemies) {
      if (e.dead || e === source) continue;
      if (source === 'player' && kind !== 'gunshot' && this.ignoresPlayer(e)) continue; // 같은 밴딧 차림의 발소리는 신경 안 쓴다
      // 층이 다르면 바닥판에 막혀 덜 들린다(높이 차는 2.5배로 친다)
      const d = Math.hypot(e.pos[0] - pos[0], e.pos[2] - pos[2], ((e.pos[1] || 0) - (pos[1] || 0)) * 2.5);
      if (kind === 'ally' && source && source.factionId) {
        if (e.factionId === source.factionId && d < radius && source.lastKnown) e.hear(source.lastKnown, 'ally', radius, source);
        else if (d < radius) e.hear(pos, 'gunshot', radius, source);
      } else if (d < radius) e.hear(pos, kind, radius);
    }
    if (source === 'player' || kind === 'gunshot') for (const m of this.monsters) {
      if (m === source) continue;
      const d = Math.hypot(m.pos[0] - pos[0], m.pos[2] - pos[2]);
      if (d < radius * ENEMIES.monster.hearRadiusMul) m.hear(pos, kind, radius);
    }
  }
  enemyStep(e, loud = 1) {
    const inB = this.insideAt(e.pos[0], e.pos[1], e.pos[2]);
    playStep(inB ? 'concrete' : 'dirt', [e.pos[0], e.pos[1] + 0.1, e.pos[2]], (e.speedNow > 4 ? 1.3 : 0.9) * loud);
  }

  // ---------- 사격: 모든 탄은 투사체 ----------
  /** 탄 하나를 쏜다. 이후 매 프레임 updateBullets 가 중력·공기저항으로 움직이고, 지나간 구간마다 맞았는지 본다 */
  shoot({ origin, dir, ammoId, velMul = 1, shooter, tracer, weaponId = null, suppressed = false }) {
    const v0 = muzzleVelocity(ammoId, velMul);
    const b = {
      ammoId, shooter, weaponId, suppressed,
      origin: [...origin], pos: [...origin], vel: [dir[0] * v0, dir[1] * v0, dir[2] * v0],
      life: 0, dist: 0, whizzed: false, dead: false,
    };
    if (tracer && Math.random() < 0.5) b.streak = this.effects.streak();
    this.bullets.push(b);
    // 같은 프레임 안에 아주 가까운 표적을 놓치지 않도록 한 단계는 바로 진행한다
    this.advanceBullet(b, Math.min(STEP * 2, 1 / 120));
  }
  updateBullets(dt) {
    for (const b of this.bullets) if (!b.dead) this.advanceBullet(b, dt);
    for (const b of this.bullets) {
      if (b.streak && (b.dead || b.dist > 4)) {
        // 예광: 탄 뒤로 짧은 꼬리(속도에 비례)
        const k = 0.018;
        this.effects.setStreak(b.streak, b.pos, [b.pos[0] - b.vel[0] * k, b.pos[1] - b.vel[1] * k, b.pos[2] - b.vel[2] * k], b.dead);
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }
  /** dt 동안 작은 단계로 나눠 적분하고, 단계마다 지나간 선분으로 벽·적·플레이어를 검사한다 */
  advanceBullet(b, dt) {
    const B = this.map.bounds;
    let left = dt;
    while (left > 1e-6 && !b.dead) {
      const h = Math.min(STEP * 2, left); left -= h;
      const p0 = [...b.pos];
      const len = stepBullet(b, h);
      b.life += h; b.dist += len;
      if (len <= 1e-6) continue;
      const d = [(b.pos[0] - p0[0]) / len, (b.pos[1] - p0[1]) / len, (b.pos[2] - p0[2]) / len];
      const hit = this.segmentHit(b, p0, d, len);
      if (hit === 'ricochet') continue; // 튕긴 탄은 꺾인 방향으로 계속 난다
      if (hit) { b.dead = true; break; }
      if (b.life > BALL.maxLife || b.dist > BALL.maxRange) b.dead = true;
      else if (b.pos[0] < B[0] - 60 || b.pos[0] > B[1] + 60 || b.pos[2] < B[0] - 60 || b.pos[2] > B[1] + 60 || b.pos[1] < -40) b.dead = true;
    }
  }
  /** 선분 하나 검사. 맞으면 true */
  segmentHit(b, origin, dir, len) {
    const wh = this.col.raycast(origin, dir, len);
    let bestT = wh ? wh.t : len, target = null, part = null, normal = null;
    // 튕긴 탄은 누구에게나 맞을 수 있다(방금 튕겨 낸 몸만 빼고)
    // NPC 탄은 다른 팩션 NPC 에게도 맞는다(팩션끼리 싸움). 같은 팩션은 지나가고, 변이체는 플레이어 탄만 맞는다
    const npcShot = b.shooter !== 'player' && !b.bounces;
    for (const e of npcShot ? this.enemies : [...this.enemies, ...this.monsters]) {
      if (e === b.ignore || e === b.shooter || e.dead) continue;
      if (npcShot && e.factionId === b.shooter?.factionId) continue;
      // 빠른 거르기: 선분에서 3m 넘게 떨어진 몸은 볼 필요 없다
      const cx = e.pos[0] - origin[0], cy = e.pos[1] + 1 - origin[1], cz = e.pos[2] - origin[2];
      const along = Math.max(0, Math.min(bestT, cx * dir[0] + cy * dir[1] + cz * dir[2]));
      if (Math.hypot(cx - dir[0] * along, cy - dir[1] * along, cz - dir[2] * along) > 3) continue;
      const h = e.hitTest(origin, dir, bestT);
      if (h && h.t < bestT) { bestT = h.t; target = e; part = h.part; normal = h.normal; }
    }
    if (b.shooter !== 'player' || b.bounces) {
      const h = b.ignore === 'player' ? null : this.playerHitTest(origin, dir, bestT);
      if (h) { bestT = h.t; target = 'player'; part = h.part; normal = h.normal; }
      else if (!b.whizzed && b.shooter !== 'player') this.nearMiss(origin, dir, bestT, b);
    }
    if (!target && !wh) return false;
    const end = [origin[0] + dir[0] * bestT, origin[1] + dir[1] * bestT, origin[2] + dir[2] * bestT];
    b.pos = end;
    const speed = Math.hypot(b.vel[0], b.vel[1], b.vel[2]);
    const speedK = speedFactor(b.ammoId, speed);
    const dist = Math.hypot(end[0] - b.origin[0], end[1] - b.origin[1], end[2] - b.origin[2]);
    // 입사각: 맞은 면의 수직과 탄 방향 사이 각(도). 0 = 정면, 90 = 스침
    const incidence = normal ? Math.acos(Math.min(1, Math.abs(dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2]))) * 180 / Math.PI : null;
    let r = null;
    if (target === 'player') r = this.hitPlayer(part, b.ammoId, speedK, b.origin, b.shooter, incidence);
    else if (target) r = this.hitEnemy(target, part, b.ammoId, speedK, end, { dist, weaponId: b.weaponId, suppressed: b.suppressed, incidence, byPlayer: b.shooter === 'player', from: b.origin, shooter: b.shooter, bounced: !!b.bounces });
    if (r?.ricochet && (b.bounces || 0) < BAL.armor.ricochetMaxBounces) {
      // 반사: d - 2(d·n)n, 속도는 일부만 남는다
      const dn = dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2];
      const nd = [dir[0] - 2 * dn * normal[0], dir[1] - 2 * dn * normal[1], dir[2] - 2 * dn * normal[2]];
      const sp = speed * BAL.armor.ricochetSpeedKeep;
      b.vel = [nd[0] * sp, nd[1] * sp, nd[2] * sp];
      b.pos = [end[0] + nd[0] * 0.02, end[1] + nd[1] * 0.02, end[2] + nd[2] * 0.02];
      b.bounces = (b.bounces || 0) + 1; b.ignore = target;
      this.effects.impact(end, normal, 'metal');
      return 'ricochet';
    }
    if (!target) {
      this.effects.impact(end, wh.normal, wh.box.mat);
      // 적 탄이 바로 옆 벽·땅에 박혀도 움찔한다
      if (b.shooter !== 'player') {
        const SU = BAL.suppression, pe = this.player.eye();
        const d = Math.hypot(end[0] - pe[0], end[1] - pe[1], end[2] - pe[2]);
        if (d < SU.impactRadius) this.player.addSuppression(SU.perImpact * (1 - d / SU.impactRadius) / (AMMO_PELLETS(b.ammoId)));
      }
    }
    return true;
  }
  /** 적 탄이 머리 근처로 스쳐 감: 휙(권총·산탄) 또는 딱(소총 초음속) 소리 + 제압 */
  nearMiss(origin, dir, bestT, b) {
    const ammoId = b.ammoId;
    const SU = BAL.suppression;
    const pe = this.player.eye();
    const v = [pe[0] - origin[0], pe[1] - origin[1], pe[2] - origin[2]];
    const t = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
    if (t <= 0 || t >= bestT) return;
    const at = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    const d = Math.hypot(at[0] - pe[0], at[1] - pe[1], at[2] - pe[2]);
    if (d >= SU.radius) return;
    b.whizzed = true;
    const pellets = AMMO_PELLETS(ammoId);
    // 산탄은 알이 여러 개라 소리는 첫 알만
    // 초음속(소리보다 빠른) 탄만 '딱' 하고 깨지는 소리가 난다. 탄약·남은 속도에 따라 정해진다
    const supersonic = Math.hypot(b.vel[0], b.vel[1], b.vel[2]) > SOUND_SPEED * 1.05;
    if (!this._whizAt || this.time - this._whizAt > 0.03) { playWhiz(at, { crack: supersonic, close: 1 - d / SU.radius }); this._whizAt = this.time; }
    this.player.addSuppression(SU.perNearMiss * (0.35 + 0.65 * (1 - d / SU.radius)) / pellets);
  }
  playerHitTest(o, d, maxT) {
    const p = this.player; if (p.body.dead) return null;
    const scale = p.eyeHeight() / 1.65;
    const c = Math.cos(-p.yaw), s = Math.sin(-p.yaw);
    const ox = o[0] - p.pos[0], oz = o[2] - p.pos[2];
    const lo = [ox * c + oz * s, (o[1] - p.pos[1]) / scale, -ox * s + oz * c];
    const ld = [d[0] * c + d[2] * s, d[1] / scale, -d[0] * s + d[2] * c];
    // 기울이면 상체가 옆으로 나간다(머리 전부, 가슴·팔은 덜). 다리는 제자리
    const leanX = p.lean * BAL.player.lean.offset;
    const leanK = { head: 1, thorax: BAL.player.lean.chestK, armL: BAL.player.lean.chestK, armR: BAL.player.lean.chestK };
    let best = null;
    for (const [part, h] of Object.entries(HITBOXES)) {
      const min = h.c.map((v, i) => v - h.s[i] / 2), max = h.c.map((v, i) => v + h.s[i] / 2);
      const sx = leanX * (leanK[part] || 0);
      const t = slab([lo[0] - sx, lo[1], lo[2]], ld, min, max, best ? best.t : maxT);
      if (t != null) best = { t, part, sx };
    }
    if (best) best.normal = hitNormal(best.part, [lo[0] - best.sx, lo[1], lo[2]], ld, best.t, p.yaw);
    return best;
  }
  /** info = { dist, weaponId, suppressed }: 처치 퀘스트(거리·총·소음기 조건)에 쓴다 */
  hitEnemy(e, part, ammoId, speedK, point, info = {}) {
    const byPlayer = info.byPlayer !== false;
    if (byPlayer) e.lastPlayerHit = info;
    if (e instanceof Monster) {
      const r = resolveHit({ ammoId, part, armorInst: null, speedK });
      e.takeDamage(r.damage, part);
      playHit('monster', point);
      this.effects.impact(point, [0, 0.5, 0], 'blood');
      return r;
    }
    const armor = part === 'thorax' ? e.armor : part === 'head' ? e.helmet : null;
    const r = resolveHit({ ammoId, part, armorInst: armor, speedK, incidence: info.incidence });
    e.body.applyDamage(part, r.damage, '총상');
    if (r.bleed) e.body.addBleed(part);
    if (r.fracture) e.body.addFracture(part);
    playHit(r.blocked ? (part === 'head' ? 'helmet' : 'armor') : part === 'head' ? 'head' : 'flesh', point);
    this.effects.impact(point, [0, 0.4, 0], r.blocked ? 'metal' : 'blood');
    // 적이 쏜 탄이 튕겨서 다른 적에게 맞은 경우: 플레이어 탓으로 돌리지 않는다
    if (byPlayer) this.makeSquadHostile(e);
    // 다른 NPC 가 쏜 탄(팩션끼리 싸움)이면 그 NPC 에게 반격한다. 처치는 플레이어 몫이 아니다
    const npc = !byPlayer && info.shooter && info.shooter !== 'player' && !info.bounced ? info.shooter : null;
    e.onHit(byPlayer ? this.player.pos : info.from, part, r, npc);
    if (e.body.dead && !e.dead) e.die(byPlayer ? '총상' : npc ? 'npc' : '도탄');
    return r;
  }
  hitPlayer(part, ammoId, speedK, from, shooter, incidence = null) {
    const p = this.player;
    const armor = armorForPart(this.loadout.equip, part);
    const r = resolveHit({ ammoId, part, armorInst: armor, speedK, incidence });
    if (r.ricochet) this.hud.note(part === 'head' ? '헬멧에 맞고 탄이 튕겨 나갔다' : '방탄판에 비스듬히 맞고 튕겨 나갔다', 2);
    const cause = shooter === 'player' ? `자기 탄의 도탄 (${BAL.body.parts[part].name})` : `${shooter?.f?.name || '적'}의 총격 (${BAL.body.parts[part].name})`;
    p.body.applyDamage(part, r.damage, cause);
    if (r.bleed) p.body.addBleed(part);
    if (r.fracture) p.body.addFracture(part);
    if (r.blocked) playHit(part === 'head' ? 'helmet' : 'armor', p.eye());
    playUI('hurt');
    if (part === 'head') playUI('tinnitus');
    this.effects.shake(r.blocked ? 0.25 : 0.45);
    this.hud.damage(from, p, r);
    p.lastHurt = this.time;
    p.addSuppression(BAL.suppression.perHit);
    return r;
  }
  monsterClaw(m) {
    const p = this.player;
    const part = pickWeighted([{ p: 'thorax', weight: 35 }, { p: 'armL', weight: 15 }, { p: 'armR', weight: 15 }, { p: 'legL', weight: 10 }, { p: 'legR', weight: 10 }, { p: 'head', weight: 15 }]).p;
    const c = ENEMIES.monster.claw;
    const armor = armorForPart(this.loadout.equip, part);
    const dmg = c.damage * (armor && armor.dur > 0 ? 0.6 : 1);
    p.body.applyDamage(part, dmg, '변이체의 공격');
    if (chance(c.bleed)) p.body.addBleed(part);
    if (chance(c.fracture)) p.body.addFracture(part === 'head' || part === 'thorax' ? (chance(0.5) ? 'armL' : 'legL') : part);
    playUI('claw'); playUI('hurt');
    this.effects.shake(0.7);
    this.hud.damage(m.pos, p, { blocked: false });
  }
  explode(pos, thrower) {
    playUI('explosion', pos);
    this.effects.explosion(pos);
    this.emitSound(pos, BAL.sounds.grenade, 'gunshot', thrower);
    const p = this.player;
    const d = Math.hypot(p.pos[0] - pos[0], p.pos[1] + 1 - pos[1], p.pos[2] - pos[2]);
    if (d < 9 && this.col.lineClear([pos[0], pos[1] + 0.3, pos[2]], p.eye())) {
      const k = 1 - d / 9;
      for (const part of ['thorax', 'legL', 'legR', 'armL', 'armR', 'head']) p.body.applyDamage(part, (part === 'thorax' ? 45 : 22) * k * k, '수류탄 폭발');
      if (k > 0.4) { p.body.addBleed('thorax'); if (chance(0.5)) p.body.addFracture('legL'); }
      this.effects.shake(0.9 * k + 0.2);
      this.hud.damage(pos, p, { blocked: false });
    } else if (d < 40) this.effects.shake(0.3);
    if (d < 25) p.addSuppression(0.6 * (1 - d / 25));
    for (const e of this.enemies) {
      if (e.dead) continue;
      const de = Math.hypot(e.pos[0] - pos[0], e.pos[2] - pos[2]);
      if (de < 7) { e.body.applyDamage('thorax', 60 * (1 - de / 7), '수류탄'); if (e.body.dead && !e.dead) e.die(thrower === 'player' ? '수류탄' : 'npc'); }
    }
  }
  // ---------- 연막 ----------
  /** 연막탄이 터졌다: smokeSeconds 동안 구름이 시야를 막는다(AI 시야 검사 + 화면의 연기) */
  popSmoke(pos) {
    const S = BAL.ai.squad;
    const sm = { pos: [...pos], r: S.smokeRadius, born: this.time, until: this.time + S.smokeSeconds };
    this.smokes.push(sm);
    this.effects.smokeCloud(pos, S.smokeRadius, S.smokeSeconds);
    playUI('smokePop', pos);
    this.emitSound(pos, 35, 'search', null);
  }
  updateSmokes() { if (this.smokes.length) this.smokes = this.smokes.filter((s) => this.time < s.until); }
  /** a→b 선이 연막 구름을 지나가나. 구름은 처음 2초 동안 퍼지고 마지막 4초 동안 옅어진다 */
  smokeBlocks(a, b) {
    for (const s of this.smokes) {
      const age = this.time - s.born, left = s.until - this.time;
      const r = s.r * Math.min(1, age / 2) * (left < 4 ? Math.max(0, left / 4) : 1);
      if (r < 1) continue;
      const c = [s.pos[0], s.pos[1] + Math.min(2, r * 0.4), s.pos[2]];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy + (c[2] - a[2]) * dz) / L2));
      const px = a[0] + dx * t - c[0], py = (a[1] + dy * t - c[1]) * 1.6, pz = a[2] + dz * t - c[2];
      if (px * px + py * py + pz * pz < r * r) return true;
    }
    return false;
  }
  onEnemyKilled(e, cause) {
    if (cause === '도탄' || cause === 'npc') return; // 적 탄이 튕겨 죽었거나 다른 팩션에게 죽은 건 플레이어 처치가 아니다
    this.kills++;
    this.profile.stats.kills++;
    // 플레이어가 죽인 것만 (수류탄은 적만 던진다). 두 번째 캐릭터는 퀘스트 목표에 안 들어간다
    const faction = e instanceof Monster ? 'monster' : e.factionId;
    // 마지막으로 맞힌 탄이 플레이어 것이면 거리·총·소음기 조건도 넘긴다(수류탄 등은 조건 없음)
    const hit = cause === '수류탄' ? null : e.lastPlayerHit;
    this.questNotes(this.questNotify('kill', faction, hit));
  }
  /** 두 번째 캐릭터로 나간 판은 퀘스트 진행에 안 들어간다 */
  questNotify(kind, key, ctx) { return this.scav ? [] : notifyQuests(this.profile, kind, key, ctx); }
  /** 퀘스트 장소 목표: 반경 안에 정해진 시간 머무르면 달성 */
  updateQuestSpots(dt) {
    if (this.scav) return;
    const want = activeVisitSpots(this.profile);
    if (!want.size) return;
    const p = this.player.pos;
    for (const sp of this.map.questSpots || []) {
      if (!want.has(sp.id) || this.spotsDone.has(sp.id)) continue;
      const inside = Math.hypot(p[0] - sp.pos[0], p[2] - sp.pos[1]) < sp.radius;
      if (!inside) { if (this.spotT[sp.id]) this.hud.note(`${sp.name}: 측정이 끊겼다`); this.spotT[sp.id] = 0; continue; }
      if (!this.spotT[sp.id]) { this.hud.note(`${sp.action}... (${sp.seconds}초 머무르기)`, sp.seconds); playUI('beep'); }
      this.spotT[sp.id] = (this.spotT[sp.id] || 0) + dt;
      if (this.spotT[sp.id] >= sp.seconds) {
        this.spotsDone.add(sp.id);
        playUI('beep');
        this.questNotes(this.questNotify('visit', sp.id));
      }
    }
  }
  onPlayerDeath(cause) { if (!this.ended) this.endRaid('dead', cause); }

  dropOnGround(inst, note) {
    const p = this.player.pos;
    let pile = this.groundPiles.find((g) => !g.label && Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < 1.8);
    if (!pile) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.15, 0.25), new THREE.MeshStandardMaterial({ color: '#4a4336' }));
      mesh.position.set(p[0] + Math.sin(this.player.yaw) * -0.6, p[1] + 0.08, p[2] + Math.cos(this.player.yaw) * -0.6);
      this.scene.add(mesh);
      pile = { kind: 'ground', name: '바닥', pos: [mesh.position.x, mesh.position.y, mesh.position.z], grid: makeGrid(10, 12), searched: true, mesh };
      this.groundPiles.push(pile);
    }
    if (!autoInsert([pile.grid], inst)) { pile.grid.h += 6; autoInsert([pile.grid], inst); }
    if (note) this.hud.note(note);
    playUI('pickup', pile.pos);
    return pile;
  }

  // ---------- 상호작용 ----------
  candidates() {
    const out = [];
    for (const l of this.lootables) out.push({ pos: l.pos, ref: l, label: l.unlocked ? (l.searched ? `${l.name} 열기` : `${l.name} 뒤지기`) : this.lockLabel(l.lock, `잠긴 ${l.name}`, null) });
    for (const g of this.groundPiles) {
      if (g.grid.items.length) out.push({ pos: g.pos, ref: g, label: g.label || '바닥에 떨어진 물건' });
      else if (g.label && g.mesh.visible) g.mesh.visible = false; // 퀘스트 물건을 집어 갔다
    }
    for (const d of this.doors) if (!d.open) out.push({ pos: d.center, ref: d, label: this.lockLabel(d.lock, `잠긴 문 (${d.lock.name})`, '발로 차기') });
    for (const e of this.enemies) if (e.dead && e.lootGrid) out.push({ pos: [e.pos[0], e.pos[1] + 0.3, e.pos[2]], ref: e, label: `${e.f.name} 시체 뒤지기`, body: true });
    for (const m of this.monsters) if (m.dead && m.lootGrid) out.push({ pos: [m.pos[0], m.pos[1] + 0.4, m.pos[2]], ref: m, label: '변이체 사체 뒤지기', body: true });
    for (const it of this.interactables) {
      const p = [it.pos[0], it.pos[1] + it.size[1] * 0.6, it.pos[2]];
      if (it.kind === 'generator') out.push({ pos: p, ref: it, label: this.power ? '발전기 (가동 중)' : '발전기 가동 (연료통 필요, 10초)' });
      if (it.kind === 'bridge_console') out.push({ pos: p, ref: it, label: this.bridge !== 'up' ? '다리 제어 콘솔 (작동 중)' : this.power ? '아치교 내리기' : '다리 제어 콘솔 (전기 없음)' });
      if (it.kind === 'substation') out.push({ pos: p, ref: it, label: this.power ? '변전소 배전반 (전기 들어옴)' : '배전반에 발전소 대형 퓨즈 꽂기 (8초)' });
      if (it.kind === 'lift') { const to = this.liftTarget(it); out.push({ pos: p, ref: it, label: !this.power ? '엘리베이터 (전기 없음)' : to ? `엘리베이터 타기 → ${to.level + 1}층` : '엘리베이터' }); }
      if (it.kind === 'gate' && !this.openGates.has(it.id)) out.push({ pos: p, ref: it, label: '철문 열기' });
      if (it.kind === 'sluice') out.push({ pos: p, ref: it, label: this.sluiceClosed ? '수문 밸브 (수문이 닫혔다)' : this.sluiceOpen ? '수문 밸브 (열림)' : `수문 밸브 돌리기 (${BAL.transit.valveSeconds}초, 큰 소리)` });
      if (it.kind === 'transit') { const why = this.transitBlocked(it); out.push({ pos: p, ref: it, label: why ? `${it.name} — ${why}` : `${it.name}로 들어가기 → ${MAPS[it.to].name}` }); }
      if (it.kind === 'send_box') out.push({ pos: p, ref: it, label: `전송칸 열기 (넣은 물건은 바로 은신처로)` });
    }
    return out;
  }
  updateFocus() {
    const eye = this.player.eye();
    const f = this.player.forward();
    let best = null, bestScore = 1e9;
    for (const c of this.candidates()) {
      const v = [c.pos[0] - eye[0], c.pos[1] - eye[1], c.pos[2] - eye[2]];
      const d = Math.hypot(...v);
      if (d > 2.6) continue;
      const cos = (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) / d;
      if (cos < Math.cos(deg(c.body ? 40 : 34))) continue;
      const score = (1 - cos) * 10 + d * 0.2;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    this.focus = best;
  }
  interact() {
    const c = this.focus; if (!c) return;
    const p = this.player, r = c.ref;
    if (r.kind === 'door') return this.useDoor(r);
    if (r.kind === 'container' && !r.unlocked) return this.unlockContainer(r);
    if (r.kind === 'container' || r.kind === 'ground' || c.body) {
      const lootTarget = { name: c.body ? (r.f ? `${r.f.name} 시체` : '변이체 사체') : r.name, grid: r.grid || r.lootGrid };
      if (r.searched || r.kind === 'ground') { this.ui.openInventory(lootTarget); playUI('rustle'); return; }
      const dur = BAL.raid.searchSeconds[r.search || 'medium'];
      playUI('rustle');
      this.emitSound(p.pos, BAL.sounds.containerOpen, 'search', 'player');
      p.startAction({ name: '뒤지는 중', dur, moveMul: 0.3, anchor: [...p.pos], onDone: () => { r.searched = true; this.ui.openInventory(lootTarget); } });
      return;
    }
    if (r.kind === 'generator') {
      if (this.power) return this.hud.note('발전기는 이미 돌아가고 있다');
      if (!countItem(carryGrids(this.loadout, { includeSecure: true }), 'fuel_can')) return this.hud.note('연료통이 있어야 발전기를 돌릴 수 있다');
      playUI('clank', r.pos);
      p.startAction({ name: '연료를 넣고 발전기 가동', dur: r.holdSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => this.startGenerator() });
      return;
    }
    if (r.kind === 'bridge_console') {
      if (this.bridge !== 'up') return this.hud.note('다리가 이미 움직였다');
      if (!this.power) { playUI('click'); return this.hud.note('콘솔에 전기가 들어오지 않는다. 본관 발전기를 돌려야 한다'); }
      p.startAction({ name: '레버 당기기', dur: r.holdSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => this.startBridge() });
      return;
    }
    if (r.kind === 'substation') {
      if (this.power) return this.hud.note('변전소에는 이미 전기가 들어와 있다');
      if (!countItem(carryGrids(this.loadout), r.needs)) { playUI('click'); return this.hud.note('배전반 퓨즈 자리가 비어 있다. 강변 발전소 발전기실의 대형 퓨즈가 맞을 것 같다'); }
      playUI('clank', r.pos);
      p.startAction({ name: '대형 퓨즈 꽂는 중', dur: r.holdSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => { if (consumeItem(carryGrids(this.loadout), r.needs, 1)) this.startPower(r); } });
      return;
    }
    if (r.kind === 'lift') {
      if (!this.power) { playUI('click'); return this.hud.note('엘리베이터 버튼이 눌리지 않는다. 전기가 없다'); }
      const to = this.liftTarget(r); if (!to) return;
      playUI('clank', r.pos);
      const lp = this.loops.lift = startLoop('lift', [r.pos[0], r.pos[1] + 1, r.pos[2]]); lp.setGain(0.4);
      p.startAction({ name: '엘리베이터가 움직이는 중', dur: 2 + Math.abs(to.level - r.level) * 0.6, moveMul: 0, anchor: [...p.pos], onDone: () => {
        lp.stop(); this.loops.lift = null;
        const st = to.stand || [to.pos[0], to.pos[2]];
        p.pos[0] = st[0]; p.pos[1] = to.pos[1] + 0.05; p.pos[2] = st[1]; p.vel[0] = p.vel[1] = p.vel[2] = 0;
        playUI('beep'); this.hud.note(`${to.level + 1}층`);
        this.emitSound(p.pos, 25, 'machine', null);
      } });
      return;
    }
    if (r.kind === 'gate') {
      if (this.openGates.has(r.id)) return;
      if (r.inside && Math.hypot(p.pos[0] - r.inside[0], p.pos[2] - r.inside[1]) > (r.insideR || 1.5)) { playUI('click'); return this.hud.note('반대편에서 빗장이 걸려 있다'); }
      p.startAction({ name: '빗장 푸는 중', dur: 2.5, moveMul: 0, anchor: [...p.pos], onDone: () => this.openGate(r) });
      return;
    }
    if (r.kind === 'sluice') {
      if (this.sluiceClosed) return this.hud.note('수문은 이미 닫혔다. 밸브가 꿈쩍도 하지 않는다');
      if (this.sluiceOpen) return this.hud.note('수문은 열려 있다');
      playUI('clank', r.pos);
      p.startAction({ name: '수문 밸브 돌리는 중', dur: BAL.transit.valveSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => this.openSluice(r) });
      return;
    }
    if (r.kind === 'transit') {
      const why = this.transitBlocked(r);
      if (why) { playUI('click'); return this.hud.note(why); }
      p.startAction({ name: '침수 터널로 들어가는 중', dur: BAL.transit.holdSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => this.doTransit(r) });
      return;
    }
    if (r.kind === 'send_box') {
      playUI('rustle');
      this.ui.openInventory({ name: `전송칸 (닫으면 은신처로 보낸다)`, grid: this.sendGrid });
    }
  }
  /** 같은 건물의 다른 엘리베이터 정류 층 */
  liftTarget(it) {
    return this.interactables.find((o) => o.kind === 'lift' && o.building === it.building && o.id !== it.id) || null;
  }
  openGate(r) {
    this.openGates.add(r.id);
    for (const b of this.boxes) if (b.gate === r.id) b.disabled = true;
    const m = this.world.interactMeshes[r.id]; if (m) m.visible = false;
    playUI('clank', r.pos); this.emitSound(r.pos, 30, 'machine', null);
    this.rebuildNav();
    this.hud.note('철문이 열렸다');
  }
  openSluice(r) {
    this.sluiceOpen = true;
    for (const b of this.boxes) if (b.gate === 'sluice_gate') b.disabled = true;
    const m = this.world.interactMeshes.sluice_gate; if (m) m.visible = false;
    playUI('clank', r.pos); this.effects.shake(0.3);
    // 수문이 올라가는 큰 소리: 강 건너 청소부까지 들린다
    this.emitSound(r.pos, BAL.transit.valveSound, 'gunshot', null);
    for (const x of this.transitLoops) if (!x.loop) x.loop = startLoop('water', [x.t.pos[0], x.t.pos[1] + 1, x.t.pos[2]]);
    this.hud.bigNote('수문이 열렸다 — 배수 터널로 물이 빠진다. 소리가 멀리 퍼졌다');
    this.events.push('sluice_open');
  }
  /** 트랜짓을 막는 이유(없으면 null) */
  transitBlocked(it) {
    const T = BAL.transit;
    if (this.scav) return '두 번째 캐릭터는 다른 맵으로 넘어갈 수 없다';
    if (this.moves >= T.maxMoves) return '이번 레이드에서는 더 넘어갈 수 없다 (왕복 한 번)';
    if (this.sluiceClosed || this.time + this.joinedAt >= T.closeAt) return '수문이 닫혀 터널이 물에 잠겼다';
    if (it.gate && !this.sluiceOpen) return '철문이 내려와 있다. 다리 제어실 수문 밸브를 열어야 한다';
    if (!it.gate && !this.carry) return '터널 저편이 물에 잠겨 있다';
    return null;
  }
  /** 전송칸에 넣은 물건을 은신처 창고로 보낸다(보낸 순간 확보) */
  flushSendBox() {
    const g = this.sendGrid; if (!g.items.length) return;
    const stash = this.profile.stash;
    const keep = [];
    let sent = 0;
    for (const inst of [...g.items]) { const copy = { ...inst }; if (autoInsert([stash], copy)) sent++; else keep.push(inst); }
    g.items = keep;
    if (sent) { this.sentCount += sent; saveProfile(this.profile); playUI('zip'); this.hud.note(`전송칸: ${sent}개를 은신처로 보냈다`); }
    if (keep.length) this.hud.note(`창고에 자리가 없어 ${keep.length}개는 전송칸에 남았다`);
  }
  doTransit(it) {
    const T = BAL.transit, p = this.player;
    if (this.transitBlocked(it)) return;
    this.flushSendBox();
    const w = p.weight();
    const k = Math.max(0, Math.min(1, (w - T.tunnelWeight[0]) / (T.tunnelWeight[1] - T.tunnelWeight[0])));
    const secs = T.tunnelSeconds[0] + (T.tunnelSeconds[1] - T.tunnelSeconds[0]) * k;
    const mask = this.loadout.equip.mask, masked = !!(mask && mask.filter > 0);
    const dose = p.dose + (masked ? 0 : T.tunnelDose);
    const timeLeft = Math.min(T.timeCap, this.timeLeft - secs + T.timeAdd);
    if (this.timeLeft - secs <= 0) { this.endRaid('mia', '침수 터널 안에서 시간이 다 됐다'); return; }
    this.endRaid('transit', it.name, { to: it.to, arrive: it.arrive, tunnelSeconds: secs, masked, carry: { body: p.body, dose, energy: p.energy, hydration: p.hydration, timeLeft, kills: this.kills, events: this.events, moves: this.moves + 1, arrive: it.arrive, night: this.night, elapsed: this.elapsedBefore + this.time + secs, sent: (this.carry?.sent || 0) + this.sentCount } });
  }
  startGenerator() {
    const g = carryGrids(this.loadout, { includeSecure: true });
    if (!consumeItem(g, 'fuel_can', 1)) return;
    this.startPower(this.interactables.find((i) => i.kind === 'generator'));
  }
  /** 전기가 들어온다: 발전기(강변) 또는 변전소(위성도시) */
  startPower(src) {
    this.power = true; this.powerSource = src;
    this.effects.shake(0.5);
    playUI('clank', src.pos);
    this.loops.generator = startLoop('generator', [src.pos[0], src.pos[1] + 1, src.pos[2]]);
    this.world.powerLamp?.material.emissive.set('#40ff40');
    this.world.setPower(true);
    for (const x of this.extractLoops) if (x.s.needsPower && !x.loop) x.loop = startLoop(x.s.kind, x.s.pos);
    // 조명이 차례로 들어온다
    this.world.lights.forEach((l, i) => { l.delay = 0.6 + i * 0.35; });
    const ev = src.kind === 'generator' ? 'generator_on' : 'substation_on';
    this.hud.bigNote(src.kind === 'generator' ? '발전기 가동 — 발전소에 전기가 들어왔다' : '변전소에 전기가 들어왔다 — 중앙 타워 엘리베이터가 움직인다');
    this.events.push(ev);
    this.questNotes(this.questNotify('event', ev));
    this.ui.refresh();
  }
  startBridge() {
    this.bridge = 'lowering'; this.bridgeT = 0;
    const br = this.map.bridge;
    const c = [(br.x0 + br.x1) / 2, 4, (br.z0 + br.z1) / 2];
    this.loops.alarm = startLoop('alarm', c);
    this.loops.machinery = startLoop('machinery', c);
    this.effects.shake(0.6);
    this.world.consoleLever.rotation.x = -0.8;
    this.world.consoleScreen.material.emissive.set('#c03020');
    this.hud.bigNote('아치교가 내려가기 시작했다 — 근처 적이 몰려온다');
    this.bridgeSoundT = 0;
  }
  questNotes(list) { for (const n of list) this.hud.note(`퀘스트: ${n}`, 6); }

  // ---------- 열쇠·잠긴 문·금고 ----------
  keyGrids() { return carryGrids(this.loadout, { includeSecure: true }); }
  /** 맞는 열쇠가 있으면 '열쇠로 열기 (남은 n회)', 없으면 noKey(문은 누구나 차 볼 수 있다: 생김새로만 구분하고 글자로는 안 알려 준다) */
  lockLabel(lock, title, noKey) {
    const k = findKey(this.keyGrids(), lock.key);
    if (k) return `${title} — 열쇠로 열기 (남은 ${usesLeft(k.inst)}회)`;
    return noKey ? `${title} — ${noKey}` : `${title} — 열쇠가 필요하다`;
  }
  /** 열쇠를 한 번 쓴다 (손에 쥐고 돌리는 동안 멈춰 있어야 한다) */
  withKey(lock, pos, onOpen) {
    const p = this.player;
    if (!findKey(this.keyGrids(), lock.key)) return false;
    playUI('keys', pos);
    p.startAction({ name: '열쇠로 여는 중', dur: BAL.doors.unlockSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => {
      const r = useKey(this.keyGrids(), lock.key);
      if (!r) return;
      this.emitSound(pos, BAL.sounds.doorUnlock, 'search', 'player');
      this.hud.note(r.broke ? `${r.name}: 마지막으로 쓰고 부러졌다` : `${r.name}: 남은 사용 ${r.left}회`, 4);
      onOpen();
      this.ui.refresh?.();
    } });
    return true;
  }
  unlockContainer(l) {
    if (this.withKey(l.lock, l.pos, () => { l.unlocked = true; playUI('clank', l.pos); })) return;
    playUI('click', l.pos);
    this.hud.note(`잠겨 있다. ${ITEMS[l.lock.key].name}이(가) 있어야 연다`);
  }
  useDoor(d) {
    if (d.open) return;
    if (this.withKey(d.lock, d.center, () => this.openDoor(d, 'key'))) return;
    const p = this.player;
    p.startAction({ name: '문 차기', dur: BAL.doors.kickSeconds, moveMul: 0, anchor: [...p.pos], onDone: () => this.kick(d) });
  }
  /** 발로 차기: 낡은 나무·녹슨 철판 문은 정해진 횟수를 차면 열린다. 철문은 꿈쩍 안 한다. 어느 쪽이든 멀리까지 들린다 */
  kick(d) {
    const r = kickDoor(d, d.lock);
    const p = this.player;
    p.stamina = Math.max(0, p.stamina - BAL.doors.kickStamina);
    this.effects.shake(r.kickable ? 0.3 : 0.2);
    d.wobbleT = 0.35;
    this.emitSound(d.center, r.kickable ? BAL.sounds.doorKick : BAL.sounds.doorKickSteel, 'gunshot', 'player');
    if (r.opened) { playUI('doorBreak', d.center); this.openDoor(d, 'kick'); this.hud.note('문이 부서지며 열렸다 — 소리가 멀리까지 퍼졌다', 4); return; }
    playUI(r.kickable ? 'kick' : 'kickSteel', d.center);
    this.hud.note(r.kickable ? '문이 덜컹거린다' : '꿈쩍도 하지 않는다', 3);
  }
  openDoor(d, how) {
    d.open = true; d.how = how; d.anim = 0;
    d.box.disabled = true;
    this.openLocks.add(d.lock.id);
    if (how === 'key') playUI('doorOpen', d.center);
    this.rebuildNav();
  }
  /** 길찾기 격자를 지금 맵 상태(다리·열린 문)로 다시 만든다 */
  rebuildNav() {
    this.nav.build(this.boxes);
    this.nav.cost.fill(1);
    for (const z of this.map.radZones) this.nav.addCostCircle(z.pos[0], z.pos[1], z.radius, z.rate * 2);
  }
  updateDoors(dt) {
    for (const d of this.doors) {
      if (d.open && d.anim < 1) {
        d.anim = Math.min(1, d.anim + dt / (d.how === 'kick' ? 0.22 : BAL.doors.openSeconds));
        const k = d.how === 'kick' ? 1 - (1 - d.anim) ** 3 : d.anim * d.anim * (3 - 2 * d.anim);
        d.w.setOpen(k);
      } else if (!d.open && d.wobbleT > 0) {
        d.wobbleT = Math.max(0, d.wobbleT - dt);
        // 찰 때 문짝이 문틀 안에서 살짝 덜컹 (철문은 거의 안 움직인다)
        const amp = d.lock.kicks ? 0.05 : 0.008;
        d.w.wobble(Math.sin(d.wobbleT * 60) * amp * (d.wobbleT / 0.35));
      }
    }
  }
  /** "방 Y에서 X 가져오기" 퀘스트: 그 퀘스트를 하는 동안, 아직 그 물건이 없으면 정해진 자리에 놓는다 */
  placeQuestItems() {
    if (this.scav) return;
    const owned = [this.profile.stash, ...carryGrids(this.loadout, { includeSecure: true })];
    for (const q of this.map.questItems || []) {
      if (this.profile.quests[q.quest]?.status !== 'active') continue;
      if (countItem(owned, q.item)) continue;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.22), new THREE.MeshStandardMaterial({ color: '#c9bc94', roughness: 0.9 }));
      mesh.position.set(q.pos[0], q.pos[1] + 0.02, q.pos[2]); mesh.rotation.y = 0.3;
      this.scene.add(mesh);
      const pile = { kind: 'ground', name: q.name, label: q.name, pos: [...q.pos], grid: makeGrid(3, 3), searched: true, mesh };
      autoInsert([pile.grid], newItem(q.item));
      this.groundPiles.push(pile);
    }
  }

  // ---------- 매 프레임 ----------
  update(dt, input) {
    if (this.ended) return;
    this.time += dt;
    this.timeLeft -= dt;
    const uiOpen = this.ui.inventoryOpen || this.app.paused;
    const p = this.player;
    if (!this.app.paused) {
      if (input.wasPressed('Tab')) { if (this.ui.inventoryOpen) this.ui.closeInventory(); else this.ui.openInventory(null); }
      if (!uiOpen) {
        if (input.wasPressed('KeyF')) this.interact();
        if (input.wasPressed('KeyH')) p.quickHeal();
        if (input.wasPressed('KeyO')) this.hud.showExtracts(this);
        if (input.wasPressed('KeyG')) this.toggleNvg();
      }
    }
    if (p.action?.anchor && Math.hypot(p.pos[0] - p.action.anchor[0], p.pos[2] - p.action.anchor[2]) > 1.5) p.cancelAction(true);
    p.update(dt, input, uiOpen);
    this.weapons.update(dt, input, uiOpen);
    for (const s of this.squads) s.update(dt);
    this.updateSmokes();
    for (const e of this.enemies) e.update(dt);
    for (const m of this.monsters) m.update(dt);
    this.updateBullets(dt);
    this.effects.update(dt, this.camera);
    this.updateFocus();
    this.updateDoors(dt);
    this.updateMapState(dt);
    this.updateExtract(dt);
    this.updateQuestSpots(dt);
    // 전송칸: 인벤토리를 닫는 순간 넣어 둔 물건을 보낸다
    if (!this.ui.inventoryOpen && this.sendGrid.items.length) this.flushSendBox();
    if (this.timeLeft <= 0) this.endRaid('mia', '시간 초과');

    // 카메라
    const eye = p.eye();
    const [rp, ry] = this.weapons.recoilOffset();
    const sh = this.effects.shakeOffset;
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(p.pitch + rp + sh[0], p.yaw + ry + sh[1], sh[2] + p.leanRoll(), 'YXZ');
    const targetFov = THREE.MathUtils.lerp(this.baseFovV, this.weapons.adsFovV(), this.weapons.adsT);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) { this.camera.fov = targetFov; this.camera.updateProjectionMatrix(); }
    this.flashlight.intensity = p.flashlight ? (this.night ? 45 : 30) : 0;
    const f = p.forward();
    setListener(eye, f);
    this.world.update(dt, p.pos);
    // 어둠: 배수로·냉각탑 안은 빛이 거의 없다
    const dark = this.inDark(p.pos[0], p.pos[2], p.pos[1]), inside = p.indoors();
    const targetK = dark ? 0.08 : inside ? 0.55 : 1;
    this.ambientK += (targetK - this.ambientK) * Math.min(1, dt * 2);
    if (this.night) this.updateNight(dt, dark, inside);
    else {
      this.world.hemi.intensity = 1.6 * this.ambientK + (this.power && inside && !dark ? 0.25 : 0);
      this.world.sun.intensity = 2.0 * Math.max(0.15, this.ambientK);
    }
    // 가이거
    updateGeiger(dt, p.radRate * 3 * p.radProtection() + (p.radRate > 0 ? 0.6 : 0));
    this.hud.update(this, dt);
  }
  updateMapState(dt) {
    for (const { s, loop } of this.extractLoops) loop?.setGain(loopGainFor(s.pos, s.radius) * s.gain * (s.boost ? s.boost() : 1));
    for (const l of this.world.lights) {
      if (!this.power) continue;
      if (l.delay > 0) { l.delay -= dt; if (l.delay <= 0) { l.light.intensity = l.group === 'bridge' ? 18 : 22; l.mat.emissive.set('#ffd9a0'); playUI('click', l.light.position.toArray()); } }
    }
    if (this.power) {
      this.genSoundT -= dt;
      if (this.genSoundT <= 0) { this.emitSound(this.powerSource.pos, this.powerSource.kind === 'generator' ? BAL.sounds.generator : BAL.sounds.substation, 'machine', null); this.genSoundT = 5; }
      const g = this.loops.generator; if (g) g.setGain(loopGainFor(g.pos ?? [0, 0, 0], 80) * 0.5);
    }
    this.updateSluice();
    if (this.bridge === 'lowering') {
      this.bridgeT += dt;
      const dur = this.map.bridge.lowerSeconds;
      this.world.setBridge(Math.min(1, this.bridgeT / dur));
      this.bridgeSoundT -= dt;
      const br = this.map.bridge, c = [(br.x0 + br.x1) / 2, 0, (br.z0 + br.z1) / 2];
      if (this.bridgeSoundT <= 0) { this.emitSound(c, BAL.sounds.bridge, 'machine', null); this.bridgeSoundT = 4; }
      const gain = loopGainFor([c[0], 4, c[2]], 260);
      this.loops.alarm.setGain(gain * 0.35); this.loops.machinery.setGain(gain * 0.6);
      if (this.bridgeT >= dur) {
        this.bridge = 'down';
        for (const b of this.boxes) if (b.tag === 'bridge_gate') b.disabled = true;
        this.rebuildNav();
        this.loops.alarm.stop(); this.loops.machinery.stop();
        playUI('clank', c); this.effects.shake(0.4);
        this.hud.bigNote('아치교가 내려왔다 — 강 건너로 갈 수 있다');
        this.events.push('bridge_down');
        this.questNotes(this.questNotify('event', 'bridge_down'));
      }
    }
  }
  /** 수문: 레이드 22분에 닫힌다(그 전에 경보로 알린다). 물소리 크기 */
  updateSluice() {
    for (const x of this.transitLoops) x.loop?.setGain(loopGainFor(x.loop.pos, 40) * 0.5);
    if (!this.transitLoops.length || this.sluiceClosed) return;
    const T = BAL.transit, t = this.time + this.joinedAt;
    const at = this.transitLoops[0].t.pos;
    if (!this.sluiceWarned && t >= T.closeAt - T.warnBefore) {
      this.sluiceWarned = true;
      playUI('horn', at);
      if (this.sluiceOpen || this.carry) this.hud.note('배수 터널 쪽에서 경적이 울린다 — 수문이 곧 닫힌다', 6);
    }
    if (t >= T.closeAt) {
      this.sluiceClosed = true;
      playUI('clank', at); playUI('horn', at);
      for (const x of this.transitLoops) { x.loop?.stop(); x.loop = null; }
      if (this.sluiceOpen || this.carry) this.hud.bigNote('배수 터널 수문이 닫혔다');
    }
  }
  updateExtract(dt) {
    const p = this.player.pos;
    let inZone = null;
    for (const e of this.map.extracts) {
      // 옥상 같은 높은 탈출구는 그 높이에 있어야 한다. 땅 탈출구는 땅에서만
      if (e.y != null ? Math.abs(p[1] - e.y) > 2.5 : p[1] > 3) continue;
      if (Math.hypot(p[0] - e.pos[0], p[2] - e.pos[1]) < e.radius) inZone = e;
    }
    if (!inZone) { this.extractT = 0; this.extractId = null; this.hud.extract(null); return; }
    if (inZone.requires === 'power' && !this.power) { this.hud.extract({ name: inZone.name, blocked: '전기가 들어와야 엘리베이터가 움직인다' }); this.extractT = 0; return; }
    if (this.extractId !== inZone.id) { this.extractId = inZone.id; this.extractT = 0; playUI('beep'); }
    this.extractT += dt;
    const left = BAL.raid.extractSeconds - this.extractT;
    if (Math.floor(left + dt) !== Math.floor(left)) playUI('beep');
    this.hud.extract({ name: inZone.name, left });
    if (left <= 0) this.endRaid('extracted', inZone.name);
  }

  endRaid(result, detail, extra = {}) {
    if (this.ended) return;
    this.ended = true;
    for (const l of Object.values(this.loops)) l?.stop?.();
    for (const x of this.extractLoops) x.loop?.stop();
    for (const x of this.transitLoops || []) x.loop?.stop();
    this.loops.lift?.stop?.();
    if (result !== 'dead') this.flushSendBox();
    const p = this.player;
    this.weapons.stopLoading?.(false);
    this.app.onRaidEnd({ scav: this.scav, result, detail, kills: this.kills, time: this.elapsedBefore + this.time, dose: p.dose, body: p.body, energy: p.energy, hydration: p.hydration, events: this.events, mapId: this.mapId, moves: this.moves, ...extra });
  }
  dispose() {
    this.app.renderer.toneMappingExposure = 1;
    this.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); });
  }
}
export { newLoadout };

/** 조명 빛무리용 둥근 그라데이션 */
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
