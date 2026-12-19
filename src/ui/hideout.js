// 은신처: 배치도(시설, 기본 화면, 3D 걷기 버튼), 창고·장비(총 우클릭 → 개조), 상인 4명(사고팔기, 신뢰 레벨), 퀘스트, 의사 치료, 출격.
import { ITEMS, WEAPONS, TRADERS, QUESTS, BAL, AMMO } from '../core/data.js';
import { newItem, autoInsert, findItems, removeFrom, carryGrids, itemValue, makeGrid, place, canPlace } from '../sim/inventory.js';
import { questState, acceptQuest, objectivesDone } from '../sim/quests.js';
import { traderLevel, saveProfile } from '../core/profile.js';
import { Body, PART_IDS } from '../sim/body.js';
import { playUI } from '../core/audio.js';
import { scavKit, scavCooldownLeft } from '../sim/scav.js';
import { modDesc } from './modUI.js';
import { dropAt } from '../sim/ballistics.js';
import { renderBase } from './hideoutPlan.js';
import { tick } from '../sim/hideout.js';
import { buyRate, sellPrice } from '../sim/trade.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const won = (n) => `₽${Math.round(n).toLocaleString()}`;

export class Hideout {
  constructor(root, app) {
    this.root = root; this.app = app;
    this.tab = 'base'; this.trader = 'neutral'; this.baseSel = 'generator';
  }
  get p() { return this.app.profile; }
  show() { this.root.style.display = 'flex'; this.render(); }
  hide() { this.root.style.display = 'none'; clearInterval(this.timer); this.timer = null; }
  save() { saveProfile(this.p); }

  render() {
    clearInterval(this.timer); this.timer = null;
    tick(this.p);
    const r = this.root; r.innerHTML = '';
    const top = el('div', 'h-top');
    top.appendChild(el('div', 'h-title', '은신처 <small>봉쇄선 밖 폐쇄된 지하철역</small>'));
    const tabs = el('div', 'h-tabs');
    for (const [id, name] of [['base', '배치도'], ['stash', '창고·장비'], ['traders', '상인'], ['quests', '퀘스트'], ['medic', '치료'], ['raid', '출격']]) {
      const b = el('button', this.tab === id ? 'on' : '', name);
      b.onclick = () => { this.tab = id; playUI('click'); this.render(); };
      tabs.appendChild(b);
    }
    top.appendChild(tabs);
    top.appendChild(el('div', 'h-money', `${won(this.p.money)}`));
    r.appendChild(top);
    const body = el('div', 'h-body'); r.appendChild(body);
    this[`render_${this.tab}`](body);
    this.save();
  }

  // ---------- 창고 ----------
  render_base(body) { renderBase(this, body); }
  render_stash(body) {
    const inv = el('div', 'h-inv'); body.appendChild(inv);
    const stash = this.p.stash;
    // 아이템을 옮길 때마다 인벤토리 화면이 다시 그려지므로, 창고 격자도 그때마다 새로 만든다
    const build = () => {
      const right = el('div');
      right.appendChild(el('h3', null, `창고 (${stash.w}×${stash.h})`));
      const sc = el('div', 'loot-scroll tall'); right.appendChild(sc);
      sc.appendChild(this.app.ui.gridEl(stash, { owner: 'loot' }));
      // 다시 그려도 스크롤 위치는 그대로
      sc.onscroll = () => { this.stashScroll = sc.scrollTop; };
      requestAnimationFrame(() => { sc.scrollTop = this.stashScroll || 0; });
      return right;
    };
    this.app.ui.mountHideout(inv, { grid: stash, build });
    body.appendChild(el('p', 'muted', '끌어서 옮기기(R 회전) · Ctrl+클릭/더블클릭 빠른 이동(창고 ↔ 가방) · Alt+클릭 바로 장착 · 우클릭 메뉴. 탄을 탄창 위에 놓으면 채워진다. 레이드에서 죽으면 장비·주머니·조끼·배낭은 잃고 보안 컨테이너만 남는다. 몸은 모든 부위 30%로 돌아오니 치료 탭에서 의사에게 치료받는다.'));
  }

  // ---------- 상인 ----------
  render_traders(body) {
    const wrap = el('div', 'h-traders'); body.appendChild(wrap);
    const list = el('div', 'tr-list'); wrap.appendChild(list);
    for (const [id, t] of Object.entries(TRADERS.traders)) {
      const lv = traderLevel(this.p, id, TRADERS.levels);
      const b = el('div', 'tr-card' + (this.trader === id ? ' on' : ''), `<b>${t.name}</b><br><small>신뢰 레벨 ${lv} · 신뢰도 ${(this.p.rep[id] || 0).toFixed(2)}</small>`);
      b.onclick = () => { this.trader = id; this.render(); };
      list.appendChild(b);
    }
    const t = TRADERS.traders[this.trader];
    const lv = traderLevel(this.p, this.trader, TRADERS.levels);
    const main = el('div', 'tr-main'); wrap.appendChild(main);
    main.appendChild(el('p', 'muted', t.desc));
    main.appendChild(el('h3', null, '판매 물품'));
    const goods = el('div', 'goods');
    for (const [id, need, mul] of t.sells) {
      const d = ITEMS[id]; const price = Math.round(d.price * mul * (d.stack ? Math.min(d.stack, 30) : 1));
      const qty = d.stack ? Math.min(d.stack, 30) : 1;
      const row = el('div', 'good' + (lv < need ? ' locked' : ''));
      row.appendChild(el('span', 'g-name', `${d.name}${qty > 1 ? ` ×${qty}` : ''}`));
      row.appendChild(el('span', 'g-meta', `${d.w}×${d.h} · ${d.weight}kg${AMMO[id] ? ` · 피해 ${AMMO[id].damage} 관통 ${AMMO[id].penetration} · 초속 ${AMMO[id].velocity}m/s · 100m 낙차 ${Math.round(dropAt(id, 100) * 100)}cm` : ''}${d.class ? ` · ${d.class}등급${d.material ? ' ' + BAL.armor.materials[d.material].name : ''}` : ''}${d.medHp ? ` · 치료량 ${d.medHp}${d.fractureCost ? ' · 골절 고정' : ''}` : ''}${d.type === 'food' ? ` · ${[d.energy ? `에너지 ${d.energy}` : '', d.hydration ? `수분 ${d.hydration}` : '', d.buff ? d.buff.name : ''].filter(Boolean).join(' ')}` : ''}${d.type === 'mod' ? ` · ${modDesc(id)}` : ''}`));
      const btn = el('button', null, lv < need ? `레벨 ${need}` : won(price));
      btn.disabled = lv < need || this.p.money < price;
      btn.onclick = () => this.buy(id, qty, price);
      row.appendChild(btn); goods.appendChild(row);
    }
    if (this.trader === 'neutral') {
      for (const u of TRADERS.secureUpgrades) {
        const sizes = Object.keys(BAL.player.secureSizes);
        const owned = sizes.indexOf(this.p.secureTier) >= sizes.indexOf(u.tier);
        const row = el('div', 'good' + (lv < u.level ? ' locked' : ''));
        row.appendChild(el('span', 'g-name', u.name));
        row.appendChild(el('span', 'g-meta', '죽어도 지켜지는 칸을 늘린다'));
        const btn = el('button', null, owned ? '보유' : lv < u.level ? `레벨 ${u.level}` : won(u.price));
        btn.disabled = owned || lv < u.level || this.p.money < u.price;
        btn.onclick = () => { this.p.money -= u.price; this.upgradeSecure(u.tier); this.render(); };
        row.appendChild(btn); goods.appendChild(row);
      }
    }
    main.appendChild(goods);
    // 팔기: 창고
    const sell = el('div', 'tr-sell'); wrap.appendChild(sell);
    sell.appendChild(el('h3', null, '팔기'));
    const drop = el('div', 'sell-drop', `여기에 끌어다 놓으면 ${t.name}에게 판다`);
    drop.dataset.drop = 'sell';
    sell.appendChild(drop);
    sell.appendChild(el('p', 'muted', `쳐 주는 값: ${this.rateText(this.trader)}`));
    sell.appendChild(el('p', 'muted', '창고 아이템을 우클릭하거나 Ctrl+클릭해도 판다. 아이템에 마우스를 올리면 가장 비싸게 사는 상인이 보인다.'));
    const sc = el('div', 'loot-scroll'); sell.appendChild(sc);
    this.app.ui.mode = 'hideout'; this.app.ui.root = null; this.app.ui.loot = { grid: this.p.stash };
    sc.appendChild(this.app.ui.gridEl(this.p.stash, { owner: 'loot' }));
  }
  traderBuys(traderId, inst) { return buyRate(this.p, traderId, inst) > 0; }
  sellPrice(traderId, inst) { return sellPrice(this.p, traderId, inst); }
  /** 상인이 종류별로 몇 %에 사는지 한 줄로(비싼 것부터) */
  rateText(traderId) {
    const r = TRADERS.traders[traderId].buyRates;
    const bonus = (traderLevel(this.p, traderId, TRADERS.levels) - 1) * (TRADERS.levelBonus || 0);
    const names = { weapon: '총', mag: '탄창', mod: '부품', ammo: '탄', armor: '방탄복', helmet: '헬멧', med: '의약품', rad: '방사능 약', food: '음식', junk: '잡동사니', valuable: '귀중품', mask: '방독면', suit: '방호복', filter: '필터' };
    const parts = Object.entries(r).filter(([k]) => k !== 'default').sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${names[k] || ITEMS[k]?.name || k} ${Math.round((v + bonus) * 100)}%`);
    parts.push(`그 밖 ${Math.round(((r.default ?? 0) + bonus) * 100)}%`);
    return parts.join(' · ');
  }
  sell(inst, src) {
    const tid = this.tab === 'traders' ? this.trader : 'neutral';
    if (!this.traderBuys(tid, inst)) { this.app.toast(`${TRADERS.traders[tid].name}은(는) 이걸 사지 않는다`); return; }
    if (inst.grids && inst.grids.some((g) => g.items.length)) { this.app.toast('안에 든 걸 먼저 빼야 한다'); return; }
    const price = this.sellPrice(tid, inst);
    if (src.slot) this.p.loadout.equip[src.slot] = null; else removeFrom(src.grid, inst);
    this.p.money += price;
    playUI('pickup');
    this.app.toast(`${ITEMS[inst.id].name} 판매 +${won(price)}`);
    this.render();
  }
  buy(id, qty, price) {
    const d = ITEMS[id];
    const inst = newItem(id, { count: qty });
    if (d.type === 'weapon' && WEAPONS[id].magItem) inst.mag = newItem(WEAPONS[id].magItem);
    if (!autoInsert([this.p.stash], inst)) { this.app.toast('창고에 자리가 없다'); return; }
    this.p.money -= price;
    playUI('pickup');
    this.app.toast(`${d.name} 구매`);
    this.render();
  }
  upgradeSecure(tier) {
    const [w, h] = BAL.player.secureSizes[tier];
    const old = this.p.loadout.secure;
    const g = makeGrid(w, h);
    for (const it of old.items) if (canPlace(g, it, it.x, it.y, it.rot, null)) place(g, it, it.x, it.y, it.rot); else autoInsert([g, this.p.stash], it);
    this.p.loadout.secure = g; this.p.secureTier = tier;
    this.app.toast(`보안 컨테이너가 ${w}×${h}로 커졌다`);
  }

  // ---------- 퀘스트 ----------
  render_quests(body) {
    const wrap = el('div', 'quests'); body.appendChild(wrap);
    wrap.appendChild(el('p', 'muted', '신뢰도는 퀘스트로만 오른다. 상인마다 퀘스트 5개가 이어지고, 다 끝내면 신뢰 레벨 3이 열린다. 두 번째 캐릭터로 한 일은 목표에 들어가지 않지만, 가져온 아이템은 넘길 수 있다.'));
    let lastTrader = null;
    for (const q of QUESTS) {
      const st = questState(this.p, q);
      const t = TRADERS.traders[q.trader];
      if (q.trader !== lastTrader) {
        lastTrader = q.trader;
        const chain = QUESTS.filter((x) => x.trader === q.trader);
        const nDone = chain.filter((x) => questState(this.p, x) === 'done').length;
        wrap.appendChild(el('h3', 'q-trader', `${t.name} <small>퀘스트 ${nDone}/${chain.length} · 신뢰 레벨 ${traderLevel(this.p, q.trader, TRADERS.levels)} · 신뢰도 ${(this.p.rep[q.trader] || 0).toFixed(2)}</small>`));
      }
      const card = el('div', 'quest ' + st);
      card.appendChild(el('div', 'q-head', `<b>${q.name}</b> <small>${t.name}</small> <span class="q-st">${{ locked: '잠김', available: '받을 수 있음', active: '진행 중', done: '완료' }[st]}</span>`));
      // 끝낸 퀘스트와 아직 잠긴 퀘스트는 한 줄로만
      if (st === 'done') { wrap.appendChild(card); continue; }
      if (st === 'locked') {
        const need = q.requires.map((r) => QUESTS.find((x) => x.id === r)?.name).filter(Boolean).join(', ');
        card.appendChild(el('p', 'muted', `‘${need}’을(를) 끝내면 열린다`));
        wrap.appendChild(card); continue;
      }
      card.appendChild(el('p', 'q-text', `“${q.text}”`));
      const obj = el('ul');
      q.objectives.forEach((o, i) => {
        const prog = this.p.quests[q.id]?.progress?.[i] ?? 0;
        let txt = o.text;
        if (o.type === 'handover') { const have = this.countEverywhere(o.item); txt += ` (가진 것 ${have})`; }
        else if (st === 'active' || st === 'done') txt += ` (${Math.min(prog, o.count)}/${o.count})`;
        obj.appendChild(el('li', st === 'done' || prog >= o.count ? 'ok' : '', txt));
      });
      card.appendChild(obj);
      const rw = q.rewards;
      card.appendChild(el('div', 'q-rew', `보상: ${won(rw.money)} · 신뢰도 +${rw.rep}${rw.items.length ? ' · ' + rw.items.map(([id, n]) => `${ITEMS[id].name}${n > 1 ? '×' + n : ''}`).join(', ') : ''}${rw.secureTier ? ' · 보안 컨테이너 2×3' : ''}`));
      if (st === 'available') { const b = el('button', null, '퀘스트 받기'); b.onclick = () => { acceptQuest(this.p, q.id); playUI('zip'); this.render(); }; card.appendChild(b); }
      if (st === 'active') {
        const hos = q.objectives.filter((o) => o.type === 'handover');
        const can = objectivesDone(this.p, q) && hos.every((o) => this.countEverywhere(o.item) >= o.count);
        const b = el('button', null, hos.length ? `${hos.map((o) => `${ITEMS[o.item].name} ${o.count}개`).join(', ')} 넘기고 완료` : '완료 보고');
        b.disabled = !can; b.onclick = () => this.completeQuest(q); card.appendChild(b);
      }
      wrap.appendChild(card);
    }
  }
  allGrids() { return [this.p.stash, ...carryGrids(this.p.loadout, { includeSecure: true })]; }
  countEverywhere(id) { let n = 0; for (const { inst } of findItems(this.allGrids(), (o) => o.id === id)) n += inst.count ?? 1; return n; }
  completeQuest(q) {
    for (const ho of q.objectives.filter((o) => o.type === 'handover')) {
      let left = ho.count;
      for (const { grid, inst } of findItems(this.allGrids(), (o) => o.id === ho.item)) {
        if (left <= 0) break;
        const n = inst.count ?? 1;
        if (n > left) { inst.count = n - left; left = 0; } else { removeFrom(grid, inst); left -= n; }
      }
    }
    const rw = q.rewards;
    this.p.money += rw.money;
    this.p.rep[q.trader] = (this.p.rep[q.trader] || 0) + rw.rep;
    for (const [id, n] of rw.items) {
      const d = ITEMS[id];
      if (d.stack) autoInsert([this.p.stash], newItem(id, { count: n }));
      else for (let i = 0; i < n; i++) autoInsert([this.p.stash], newItem(id));
    }
    if (rw.secureTier) this.upgradeSecure(rw.secureTier);
    this.p.quests[q.id].status = 'done';
    playUI('beep');
    this.app.toast(`퀘스트 완료: ${q.name}`);
    this.render();
  }

  // ---------- 치료 ----------
  render_medic(body) {
    const B = this.app.profileBody();
    const wrap = el('div', 'medic'); body.appendChild(wrap);
    wrap.appendChild(el('h3', null, '의사 레나의 진료소'));
    let missing = 0, destroyed = 0;
    for (const part of PART_IDS) {
      const row = el('div', 'hp-row');
      row.appendChild(el('span', 'hp-name', BAL.body.parts[part].name));
      row.appendChild(el('span', 'hp-num', `${Math.ceil(Math.max(0, B.hp[part]))} / ${Math.round(BAL.body.parts[part].hp)}`));
      wrap.appendChild(row);
      missing += BAL.body.parts[part].hp - Math.max(0, B.hp[part]);
      if (B.hp[part] <= 0) destroyed++;
    }
    const cost = Math.round(missing * 45 + destroyed * 15000);
    const b = el('button', null, missing > 0.5 ? `모두 치료 ${won(cost)}` : '다친 곳이 없다');
    b.disabled = missing <= 0.5 || this.p.money < cost;
    b.onclick = () => { this.p.money -= cost; this.p.health = null; playUI('zip'); this.app.toast('치료를 받았다'); this.render(); };
    wrap.appendChild(b);
    wrap.appendChild(el('h3', null, '방사능'));
    wrap.appendChild(el('p', null, `누적 피폭 ${Math.round(this.p.dose)} / ${BAL.radiation.maxDose}. 레이드를 한 번 다녀올 때마다 ${BAL.radiation.betweenRaidDecay}씩 저절로 줄어든다.`));
    const dc = Math.round(this.p.dose * 120);
    const b2 = el('button', null, this.p.dose > 1 ? `해독 치료 ${won(dc)}` : '피폭 없음');
    b2.disabled = this.p.dose <= 1 || this.p.money < dc;
    b2.onclick = () => { this.p.money -= dc; this.p.dose = 0; this.app.toast('해독 치료를 받았다'); this.render(); };
    wrap.appendChild(b2);
  }

  // ---------- 출격 ----------
  render_raid(body) {
    const lo = this.p.loadout;
    const wrap = el('div', 'deploy'); body.appendChild(wrap);
    // 맵 고르기(출격 전). 레이드 안에서는 배수 터널 트랜짓으로 다른 맵으로 넘어갈 수 있다
    const MAP_INFO = {
      riverside: { title: '강변 화력발전소', text: '강을 낀 화력발전소 단지. 본관 발전기를 돌리면 다리 제어실에 전기가 들어오고, 아치교를 내리면 강 건너 청소부 구역으로 가는 길이 열린다. 오염된 여울과 지하 배수로로도 건널 수 있다.',
        list: ['레이드 시간 30분', '적: 밴딧, 청소부(강 건너), 드물게 변이체', '탈출구: 서쪽 검문소, 철도 터널, 부두 보트(강 건너), 화물 엘리베이터(전력 필요)', '트랜짓: 다리 제어실 수문 밸브를 열면 냉각수 배수 터널로 위성도시 지하 변전소에 넘어갈 수 있다(22분에 닫힘)'] },
      satellite: { title: '원전 위성도시', text: '원자력발전소 옆 소련식 위성도시. 패널 아파트가 안뜰을 두르고, 가운데 광장 밑에 지하 주차장·변전소가 있다. 건물은 계단실과 몇몇 호실만 열려 있고 계단은 중간에서 막힌다. 중앙 타워 위층과 옥상은 변전소에 전기가 들어와야 엘리베이터로 간다.',
        list: ['레이드 시간 30분', '적: 광신도(타워·병원·경기장 제단), 밴딧(차고·주택·역·백화점), 광장 지하 변이체', '탈출구: 남쪽 검문소, 북쪽 철도 터널, 하천 배수관, 타워 옥상 헬기장(엘리베이터로만)', '변전소 대형 퓨즈는 강변 발전소에 있다: 같은 레이드에 트랜짓으로 들고 와야 한다', '동쪽 가장자리는 낙진 오염 띠'] },
    };
    if (!MAP_INFO[this.app.mapId]) this.app.mapId = 'riverside';
    const pickRow = el('div', 'map-pick'); wrap.appendChild(pickRow);
    for (const [id, m] of Object.entries(MAP_INFO)) {
      const c = el('div', `map-card${this.app.mapId === id ? ' sel' : ''}`);
      c.innerHTML = `<h2>${m.title}${this.app.mapId === id ? ' <small>선택됨</small>' : ''}</h2><p>${m.text}</p><ul>${m.list.map((x) => `<li>${x}</li>`).join('')}</ul>`;
      c.onclick = () => { this.app.mapId = id; this.p.lastMap = id; this.render(); };
      pickRow.appendChild(c);
    }
    // 낮/밤 고르기
    const N = BAL.night;
    const tod = el('div', 'tod-pick'); wrap.appendChild(tod);
    const TOD = [
      [false, '낮', '잘 보이고 적도 멀리서(60m) 알아본다. 적 수와 상자는 보통.'],
      [true, '밤', `달빛뿐이라 ${N.visibility}m 앞도 겨우 보인다. 적도 ${N.enemySight}m 안에서만 알아보지만 손전등을 켜면 ${N.flashlightSeen}m 밖에서도 보인다. 발전기 조명 아래는 밝아서 낮처럼 들킨다. 적은 ${Math.round((1 - N.enemyKeep) * 100)}% 적고 상자엔 더 많이 들었다. 야간투시경(기술자 신뢰 3)을 장비 칸에 끼우면 G로 쓴다.`],
    ];
    for (const [night, name, text] of TOD) {
      const c = el('div', `tod-card${this.app.night === night ? ' sel' : ''}`);
      c.innerHTML = `<b>${name}${this.app.night === night ? ' <small>선택됨</small>' : ''}</b><p>${text}</p>`;
      c.onclick = () => { this.app.night = night; this.p.lastNight = night; this.render(); };
      tod.appendChild(c);
    }
    const warn = [];
    if (!lo.equip.primary && !lo.equip.secondary) warn.push('총이 없다');
    const meds = findItems(carryGrids(lo), (o) => ITEMS[o.id].type === 'med').length;
    if (!meds) warn.push('의약품이 없다');
    const w = lo.equip.primary || lo.equip.secondary;
    if (w && WEAPONS[w.id].magItem && !w.mag) warn.push(`${ITEMS[w.id].name}에 탄창이 없다`);
    if (w && WEAPONS[w.id].magItem && w.mag && !w.mag.rounds.length && !w.chamber) warn.push('탄창이 비어 있다');
    const B = this.app.profileBody();
    if (B.total() < B.maxTotal() * 0.6) warn.push('몸이 많이 다쳤다 (치료 탭)');
    if (warn.length) wrap.appendChild(el('div', 'warns', warn.map((x) => `⚠ ${x}`).join('<br>')));
    const keys = el('div', 'keys');
    keys.innerHTML = `<b>조작</b><br>WASD 이동 · Shift 달리기(정조준 중엔 숨참기) · C 앉기 · Space 점프 · Q/E 몸 기울이기(누르고 있기) · Z 좌수·우수 전환 · 마우스 조준, 우클릭 정조준, 좌클릭 사격<br>
      R 재장전 (두 번 빠르게: 빠른 재장전, 빼낸 탄창은 바닥에) · V 탄창 확인 · B 약실 확인 · X 샷건·볼트 장전 탄 바꾸기 · N 영점 바꾸기(조준경)<br>
      탄은 날아가는 동안 떨어지고 느려진다(탄약마다 다름). 총 우클릭 → 개조: 레이드 중엔 조준경·총구만 몇 초 걸려 바꾼다<br>
      1/2 무기 바꾸기 · F 상호작용(뒤지기, 발전기, 레버) · Tab 인벤토리 · H 빠른 치료 · T 손전등 · G 야간투시경 · O 탈출구·시간 확인 · Esc 일시정지<br>
      삽탄: 인벤토리에서 탄을 탄창 위로 끌어 놓는다. 사격 버튼을 누르면 멈춘다.`;
    wrap.appendChild(keys);
    const go = el('button', 'go', `출격 — ${MAP_INFO[this.app.mapId].title} · ${this.app.night ? '밤' : '낮'}`);
    go.onclick = () => this.app.startRaid();
    wrap.appendChild(go);
    wrap.appendChild(this.scavCard());
  }

  // ---------- 두 번째 캐릭터 ----------
  scavCard() {
    const S = BAL.scav;
    const box = el('div', 'scav-card');
    box.appendChild(el('h2', null, '두 번째 캐릭터 <small>밴딧 차림의 떠돌이</small>'));
    box.appendChild(el('p', 'muted', `허름한 장비를 무작위로 받아 레이드가 시작되고 ${Math.round(S.joinSeconds / 60)}분쯤 지나서 들어간다. 밴딧은 먼저 쏘지 않는다(하나라도 쏘면 그 분대는 적이 된다). 청소부와 변이체는 언제나 적이다. 보안 컨테이너가 없고, 체력·피폭은 본 캐릭터와 따로다. 살아 나오면 가진 것이 모두 창고로 간다. 퀘스트 목표에는 들어가지 않지만 가져온 아이템은 넘길 수 있다. 다녀오면 실제 시간 ${S.cooldownMinutes}분을 쉬어야 한다.`));
    const kit = scavKit(this.p);
    const names = [];
    for (const k of ['primary', 'secondary', 'backpack']) if (kit.equip[k]) names.push(ITEMS[kit.equip[k].id].name);
    for (const g of [...kit.pockets, ...(kit.equip.backpack?.grids || [])]) for (const o of g.items) names.push(`${ITEMS[o.id].name}${o.count > 1 ? ` ×${o.count}` : ''}${o.rounds ? ` — ${o.rounds.length}발 들어 있음` : ''}`);
    box.appendChild(el('p', null, `<b>이번에 받을 장비</b>: ${names.join(', ')}`));
    const btn = el('button', 'go scav-go'); box.appendChild(btn);
    const tick = () => {
      const left = scavCooldownLeft(this.p);
      if (left > 0) {
        const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
        btn.textContent = `쉬는 중 ${m}:${String(sec).padStart(2, '0')}`;
        btn.disabled = true;
      } else { btn.textContent = '두 번째 캐릭터로 출격'; btn.disabled = false; }
    };
    tick();
    this.timer = setInterval(tick, 1000);
    btn.onclick = () => { if (scavCooldownLeft(this.p) <= 0) this.app.startRaid(true); };
    return box;
  }
}
