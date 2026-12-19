// 시작점: 렌더러, 은신처 ↔ 레이드 전환, 일시정지, 결과 화면.
import * as THREE from 'three';
import './style.css';
import { AMMO, BAL, ITEMS, MAPS } from './core/data.js';
import { Input } from './core/input.js';
import { initAudio, setMasterVolume, playUI } from './core/audio.js';
import { loadProfile, saveProfile, resetProfile } from './core/profile.js';
import { newLoadout, autoInsert, itemValue, carryGrids, EQUIP_SLOTS } from './sim/inventory.js';
import { notifyQuests } from './sim/quests.js';
import { Body } from './sim/body.js';
import { setSurvival } from './sim/survival.js';
import { Hud } from './ui/hud.js';
import { InventoryUI } from './ui/inventoryUI.js';
import { Hideout } from './ui/hideout.js';
import { Raid } from './raid/raid.js';
import { HideoutWalk } from './hideout/walk.js';
import { setAway, tick as hideoutTick } from './sim/hideout.js';
import { scavKit, scavState, scavCooldownLeft, startScavCooldown, moveLoadoutToStash, healthAfterDeath } from './sim/scav.js';

const $ = (id) => document.getElementById(id);

const settings = Object.assign({ sensitivity: 1, volume: 0.8, shake: 1 }, JSON.parse(localStorage.getItem('game-thought.settings') || '{}'));
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
$('game').appendChild(renderer.domElement);

const app = {
  settings, renderer, canvas: renderer.domElement,
  profile: loadProfile(),
  raid: null, paused: false,
  input: new Input(renderer.domElement),
  hud: new Hud(),
  ammoStats: (id) => AMMO[id],
  toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; $('toasts').appendChild(d); setTimeout(() => d.remove(), 2600); },
  profileBody() {
    const b = new Body();
    const h = app.profile.health;
    if (h) { Object.assign(b.hp, h.hp); Object.assign(b.max, h.max); }
    return b;
  },
};
app.mapId = app.profile.lastMap || 'riverside';
app.night = !!app.profile.lastNight; // 출격 시간대(은신처 출격 탭에서 낮/밤을 고른다) // 출격할 맵(은신처 출격 탭에서 고른다)
if (import.meta.env.DEV) window.__app = app; // 개발 중 디버그용
app.ui = new InventoryUI($('inv'), app);
app.hideout = new Hideout($('hideout'), app);
app.extraMenu = (inst, src) => {
  if (app.raid) return [];
  const h = app.hideout;
  const tid = h.tab === 'traders' ? h.trader : 'neutral';
  if (!h.traderBuys(tid, inst)) return [];
  return [{ label: `팔기 ₽${h.sellPrice(tid, inst).toLocaleString()}`, fn: () => h.sell(inst, src) }];
};
// 상인 화면에서 Ctrl+클릭(빠른 이동) = 그 상인에게 팔기
app.quickMoveHook = (inst, src) => {
  if (app.raid || app.hideout.tab !== 'traders') return false;
  app.hideout.sell(inst, src);
  return true;
};
app.onSpecialDrop = (kind, inst, src) => { if (kind === 'sell') app.hideout.sell(inst, src); };
app.onInventoryChanged = () => { if (!app.raid || app.raid.isHideout) saveProfile(app.profile); };

// ---------- 레이드 시작/끝 ----------
/** scav = 두 번째 캐릭터로 출격 */
app.startRaid = (scav = false) => {
  if (scav && scavCooldownLeft(app.profile) > 0) { app.toast('두 번째 캐릭터는 아직 쉬는 중이다'); return; }
  initAudio(); setMasterVolume(settings.volume);
  app.hideout.hide();
  let loadout = null;
  if (scav) {
    const s = scavState(app.profile);
    loadout = scavKit(app.profile);
    s.kit = null; s.runs = (s.runs || 0) + 1;
    startScavCooldown(app.profile); // 창을 닫아 버려도 쿨타임은 돈다. 끝나면 끝난 시각부터 다시 잰다
    saveProfile(app.profile);
  }
  setAway(app.profile, true); // 레이드에 나가 있는 동안 의무실 회복은 멈춘다(연료는 닳는다)
  app.raidStartValue = loadoutValue(loadout || app.profile.loadout);
  app.profile.stats.raids++;
  app.raid = new Raid(app, app.profile, { scav, loadout, mapId: app.mapId, night: app.night });
  app.ui.mode = 'raid'; app.ui.root = $('inv');
  app.paused = false;
  $('pause').style.display = 'none';
  app.input.lock();
  $('click-to-play').style.display = 'block';
};

function loadoutValue(lo) {
  let v = 0;
  for (const s of EQUIP_SLOTS) if (lo.equip[s]) v += itemValue(lo.equip[s]);
  for (const g of [...lo.pockets, lo.secure]) for (const o of g.items) v += itemValue(o);
  return v;
}

app.onRaidEnd = (res) => {
  if (res.result === 'transit') return transitTo(res);
  const p = app.profile, raid = app.raid;
  app.ui.closeInventory?.();
  app.input.unlock();
  app.hud.endRaid();
  renderer.domElement.style.filter = '';
  const lines = [];
  let title;
  if (res.scav) {
    // 두 번째 캐릭터: 본 캐릭터의 체력·피폭·장비는 건드리지 않는다
    const lo = raid.loadout;
    let endValue = 0;
    if (res.result === 'extracted') {
      title = '두 번째 캐릭터 탈출 성공';
      lines.push(`${res.detail}(으)로 빠져나왔다. 가지고 나온 것은 모두 창고로 옮겼다.`);
      endValue = loadoutValue(lo);
      const lost = moveLoadoutToStash(lo, p.stash);
      if (lost) lines.push(`창고에 자리가 없어 ${lost}개는 버렸다.`);
    } else {
      title = res.result === 'dead' ? '두 번째 캐릭터 사망' : '두 번째 캐릭터 실종';
      lines.push(res.result === 'dead' ? `사인: ${res.detail}` : '시간 안에 빠져나오지 못했다.');
      lines.push('가진 것을 모두 잃었다. 본 캐릭터의 장비와 몸은 그대로다.');
    }
    startScavCooldown(p);
    lines.push(`처치 ${res.kills} · 레이드 시간 ${fmt(res.time)} · 피폭 ${Math.round(res.dose)}`);
    lines.push(`가지고 나온 가치 ₽${Math.round(endValue).toLocaleString()} (받아 간 장비 ₽${Math.round(app.raidStartValue).toLocaleString()})`);
    lines.push(`다음 출격까지 ${BAL.scav.cooldownMinutes}분 쉬어야 한다. 퀘스트 목표에는 들어가지 않는다.`);
    return finishRaidEnd(res, title, lines);
  }
  if (res.result === 'extracted') {
    title = '탈출 성공';
    p.stats.extracted++;
    lines.push(`${res.detail}(으)로 빠져나왔다.`);
    for (const n of notifyQuests(p, 'extract')) lines.push(`퀘스트: ${n}`);
    p.health = { hp: { ...res.body.hp }, max: { ...res.body.max } };
    for (const k of Object.keys(p.health.hp)) if (p.health.hp[k] <= 0) p.health.hp[k] = 1; // 파괴된 부위는 1로 (수술 전)
  } else {
    title = res.result === 'dead' ? '사망' : '작전 중 실종';
    p.stats.died++;
    lines.push(res.result === 'dead' ? `사인: ${res.detail}` : '30분 안에 빠져나오지 못했다.');
    lines.push('들고 간 장비를 모두 잃었다. 보안 컨테이너만 남았다.');
    lines.push(`겨우 실려 돌아왔다. 모든 부위가 ${Math.round(BAL.death.hpFrac * 100)}%만 남았다. 의사 레나에게 돈을 내고 치료받을 수 있다(치료 탭).`);
    const secure = p.loadout.secure;
    p.loadout = newLoadout(p.secureTier);
    p.loadout.secure = secure;
    p.health = healthAfterDeath(res.body);
  }
  const endValue = res.result === 'extracted' ? loadoutValue(p.loadout) : itemValueOfGrid(p.loadout.secure);
  p.dose = Math.max(0, res.dose - BAL.radiation.betweenRaidDecay);
  // 에너지·수분: 나온 순간 값부터 은신처에서 다시 찬다(죽어도 그 값에서)
  setSurvival(p, res.energy ?? BAL.survival.max, res.hydration ?? BAL.survival.max);
  lines.push(`처치 ${res.kills} · 레이드 시간 ${fmt(res.time)} · 누적 피폭 ${Math.round(res.dose)}`);
  lines.push(`가지고 나온 가치 ₽${Math.round(endValue).toLocaleString()} (들고 간 가치 ₽${Math.round(app.raidStartValue).toLocaleString()})`);
  if (res.events.includes('generator_on')) lines.push('발전기를 돌렸다.');
  if (res.events.includes('bridge_down')) lines.push('아치교를 내렸다.');
  if (res.events.includes('substation_on')) lines.push('위성도시 변전소에 전기를 넣었다.');
  if (raid.night) lines.push('밤 레이드였다.');
  if (res.moves) lines.push(`트랜짓 ${res.moves}번 (맵 두 개를 이어서 다녔다).`);
  if (app.raid?.sentCount || res.carry?.sent) lines.push(`전송칸으로 보낸 물건은 이미 창고에 있다.`);
  finishRaidEnd(res, title, lines);
};
/** 트랜짓: 정산 없이 같은 몸·장비로 다음 맵 레이드를 바로 시작한다(침수 터널을 지나는 화면을 잠깐 보여 준다) */
function transitTo(res) {
  const old = app.raid;
  app.ui.closeInventory?.();
  app.hud.endRaid();
  renderer.domElement.style.filter = '';
  old.dispose();
  app.raid = null;
  const scr = document.createElement('div'); scr.className = 'transit-screen';
  const m = Math.floor(res.tunnelSeconds / 60), sec = Math.round(res.tunnelSeconds % 60);
  scr.innerHTML = `<div>침수된 냉각수 배수 터널을 지나는 중...</div><div class="muted">허리까지 차는 물 · ${m}분 ${sec}초 걸렸다${res.masked ? '' : ' · 방독면이 없어 오염된 물안개를 들이마셨다'}</div><div>→ ${MAPS[res.to].name}</div>`;
  document.body.appendChild(scr);
  setTimeout(() => {
    scr.remove();
    app.raid = new Raid(app, app.profile, { mapId: res.to, carry: res.carry });
    app.ui.mode = 'raid'; app.ui.root = $('inv');
    app.paused = false;
    $('pause').style.display = 'none';
    app.input.lock();
    $('click-to-play').style.display = 'block';
  }, 2600);
}
function finishRaidEnd(res, title, lines) {
  $('click-to-play').style.display = 'none';
  const p = app.profile, raid = app.raid;
  setAway(p, false);
  saveProfile(p);
  raid.dispose();
  app.raid = null;
  app.ui.mode = 'hideout';
  const r = $('result');
  r.innerHTML = `<div class="res-box ${res.result}"><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}<button id="res-ok">은신처로</button></div>`;
  r.style.display = 'flex';
  $('res-ok').onclick = () => { r.style.display = 'none'; app.hideout.tab = 'stash'; app.hideout.show(); };
}
const itemValueOfGrid = (g) => g.items.reduce((s, o) => s + itemValue(o), 0);
const fmt = (t) => `${Math.floor(t / 60)}분 ${Math.floor(t % 60)}초`;

// ---------- 은신처 3D 걷기 ----------
/** at = 'range' 면 사격장 사대에서 시작 */
app.startWalk = (at = null) => {
  initAudio(); setMasterVolume(settings.volume);
  hideoutTick(app.profile);
  app.hideout.hide();
  app.raid = new HideoutWalk(app, { at });
  app.ui.mode = 'raid'; app.ui.root = $('inv');
  app.paused = false;
  $('pause').style.display = 'none';
  app.input.lock();
  $('click-to-play').style.display = 'block';
};
/** 걷기를 끝내고 배치도(또는 tab)로. select = 배치도에서 고를 시설 */
app.endWalk = ({ tab = 'base', select = null } = {}) => {
  const w = app.raid;
  if (!w?.isHideout) return;
  app.ui.closeInventory?.();
  w.finish();
  app.input.unlock();
  app.hud.endRaid();
  renderer.domElement.style.filter = '';
  $('click-to-play').style.display = 'none';
  $('pause').style.display = 'none';
  app.paused = false;
  w.dispose();
  app.raid = null;
  app.ui.mode = 'hideout';
  saveProfile(app.profile);
  app.hideout.tab = tab;
  if (select) app.hideout.baseSel = select;
  app.hideout.show();
};
function showWalkPause() {
  app.paused = true;
  const pz = $('pause');
  pz.style.display = 'flex';
  pz.innerHTML = `<div class="pause-box"><h2>은신처</h2>
    <label>마우스 감도 <input id="sens" type="range" min="0.3" max="2.5" step="0.05" value="${settings.sensitivity}"></label>
    <label>소리 크기 <input id="vol" type="range" min="0" max="1" step="0.05" value="${settings.volume}"></label>
    <button id="resume">계속 걷기</button><button id="to-plan">배치도로 돌아가기</button></div>`;
  const persist = () => localStorage.setItem('game-thought.settings', JSON.stringify(settings));
  $('sens').oninput = (e) => { settings.sensitivity = +e.target.value; persist(); };
  $('vol').oninput = (e) => { settings.volume = +e.target.value; setMasterVolume(settings.volume); persist(); };
  $('resume').onclick = () => { pz.style.display = 'none'; app.paused = false; app.input.lock(); };
  $('to-plan').onclick = () => app.endWalk();
}

// ---------- 일시정지 ----------
function showPause() {
  app.paused = true;
  const pz = $('pause');
  pz.style.display = 'flex';
  pz.innerHTML = `<div class="pause-box"><h2>일시정지</h2>
    <label>마우스 감도 <input id="sens" type="range" min="0.3" max="2.5" step="0.05" value="${settings.sensitivity}"></label>
    <label>소리 크기 <input id="vol" type="range" min="0" max="1" step="0.05" value="${settings.volume}"></label>
    <label>화면 흔들림 <input id="shk" type="range" min="0" max="1" step="0.1" value="${settings.shake}"></label>
    <button id="resume">계속하기</button><button id="abandon" class="danger">레이드 포기 (장비를 잃는다)</button></div>`;
  const persist = () => localStorage.setItem('game-thought.settings', JSON.stringify(settings));
  $('sens').oninput = (e) => { settings.sensitivity = +e.target.value; persist(); };
  $('vol').oninput = (e) => { settings.volume = +e.target.value; setMasterVolume(settings.volume); persist(); };
  $('shk').oninput = (e) => { settings.shake = +e.target.value; if (app.raid) app.raid.effects.shakeScale = settings.shake; persist(); };
  $('resume').onclick = () => { pz.style.display = 'none'; app.paused = false; app.input.lock(); };
  $('abandon').onclick = () => { pz.style.display = 'none'; app.paused = false; app.raid?.endRaid('mia', '포기'); };
}
document.addEventListener('pointerlockchange', () => {
  if (!app.raid) return;
  if (document.pointerLockElement) { $('click-to-play').style.display = 'none'; return; }
  if (!app.ui.inventoryOpen && !app.raid.ended) (app.raid.isHideout ? showWalkPause : showPause)();
});
renderer.domElement.addEventListener('click', () => { if (app.raid && !app.ui.inventoryOpen && !app.paused) app.input.lock(); });
$('click-to-play').addEventListener('click', () => app.input.lock());

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  if (app.raid) { app.raid.updateFov(); app.raid.camera.updateProjectionMatrix(); }
});

// ---------- 소개 ----------
function intro() {
  const i = $('intro');
  i.style.display = 'flex';
  $('intro-start').onclick = () => { initAudio(); i.style.display = 'none'; app.profile.seenIntro = true; saveProfile(app.profile); app.hideout.show(); };
  $('intro-reset').onclick = () => { if (confirm('저장 데이터를 지우고 처음부터 시작할까요?')) { app.profile = resetProfile(); app.toast('새로 시작했다'); } };
}
intro();

// ---------- 루프 ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const raid = app.raid;
  if (raid) {
    if (!app.paused) raid.update(dt, app.input);
    if (app.raid) renderer.render(raid.scene, raid.camera);
  }
  app.input.endFrame();
}
requestAnimationFrame(frame);
window.__app = app; // 디버그·자동 시험용
import * as invApi from './sim/inventory.js';
window.__inv = invApi;
