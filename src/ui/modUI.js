// 총기 개조 창: 칸마다 지금 달린 부품과 가진 부품을 보여 주고 바꾼다.
// 은신처에서는 바로 바뀐다. 레이드 중에는 조준경·총구만, 몇 초 동안 총을 내리고 바꾼다(그동안 못 쏜다).
import { ITEMS, WEAPONS, MODS, BAL } from '../core/data.js';
import { autoInsert, removeFrom, findItems } from '../sim/inventory.js';
import { weaponSlots, modFits, weaponStats, installMod, canSwapInRaid } from '../sim/mods.js';
import { muzzleVelocity, pointOfImpact } from '../sim/ballistics.js';
import { playUI } from '../core/audio.js';
import { canModInHideout } from '../sim/hideout.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const pct = (x) => `${Math.round(x * 100)}%`;

/** 총 수치 한 줄 요약 (은신처 상인 목록·툴팁에서도 쓴다) */
export function statsSummary(inst) {
  const d = WEAPONS[inst.id], st = weaponStats(inst);
  const ammo = d.ammo[0];
  const v0 = Math.round(muzzleVelocity(ammo, st.velMul));
  const parts = [
    `반동 위 ${pct(st.recoilMul[0])} · 옆 ${pct(st.recoilMul[1])}`,
    `정조준 ${st.adsTime.toFixed(2)}초`,
    st.zoom > 1.01 ? `배율 ${st.zoom.toFixed(1)}배` : '배율 없음',
    `총소리 ${Math.round(st.soundRadius)}m${st.suppressed ? ' (소음기)' : ''}`,
    `초속 ${v0}m/s (${ITEMS[ammo].short})`,
    st.zeroable ? `영점 ${st.zero}m (조준경, N으로 변경)` : `영점 ${st.ironZero}m 고정 (아이언사이트)`,
  ];
  return parts;
}
/** 영점 기준 거리별 탄착(조준점보다 위+/아래-, cm) */
function dropLine(inst) {
  const d = WEAPONS[inst.id], st = weaponStats(inst);
  const a = d.ammo[0];
  return [50, 100, 200, 300].map((r) => `${r}m ${fmtCm(pointOfImpact(a, st.zero, r, st.velMul))}`).join(' · ');
}
const fmtCm = (m) => { const c = Math.round(m * 100); return c === 0 ? '±0' : `${c > 0 ? '+' : ''}${c}cm`; };

/**
 * ui = InventoryUI. weapon = 총 인스턴스.
 */
export function openModPanel(ui, weapon) {
  closeModPanel();
  const inRaid = ui.inRaid();
  if (!inRaid && !canModInHideout(ui.app.profile)) { ui.note('은신처에서 총을 개조하려면 승강장에 작업대(1레벨)를 지어야 한다'); return; }
  const d = WEAPONS[weapon.id];
  const wrap = el('div', 'mod-panel');
  wrap.id = 'mod-panel';
  const render = () => {
    wrap.innerHTML = '';
    const head = el('div', 'mod-head', `<b>${ITEMS[weapon.id].name} 개조</b>`);
    const x = el('button', 'mod-close', '닫기'); x.onclick = closeModPanel; head.appendChild(x);
    wrap.appendChild(head);
    wrap.appendChild(el('div', 'mod-stats', statsSummary(weapon).join('<br>')));
    wrap.appendChild(el('div', 'mod-drop', `탄착(${ITEMS[d.ammo[0]].short}, 조준점 기준): ${dropLine(weapon)}`));
    if (inRaid) wrap.appendChild(el('p', 'muted', `레이드 중에는 ${BAL.mods.raidSlots.map((s) => BAL.mods.slotNames[s]).join('·')}만 바꿀 수 있다. 바꾸는 몇 초 동안 총을 못 쓴다.`));
    const grids = ui.allGrids();
    for (const slot of weaponSlots(weapon.id)) {
      const row = el('div', 'mod-row');
      row.appendChild(el('span', 'mod-slot', BAL.mods.slotNames[slot]));
      if (slot === 'magazine') {
        const mags = (d.mags || [d.magItem]).map((m) => ITEMS[m].short).join(', ');
        row.appendChild(el('span', 'mod-cur', weapon.mag ? ITEMS[weapon.mag.id].name : '없음'));
        row.appendChild(el('span', 'mod-note', `맞는 탄창: ${mags} (끌어다 놓거나 재장전)`));
        wrap.appendChild(row); continue;
      }
      const cur = weapon.mods?.[slot];
      row.appendChild(el('span', 'mod-cur', cur ? ITEMS[cur.id].name : '기본 부품'));
      const locked = inRaid && !canSwapInRaid(slot);
      const opts = el('span', 'mod-opts');
      if (locked) opts.appendChild(el('span', 'mod-note', '은신처에서만'));
      else {
        if (cur) { const b = el('button', null, '떼기'); b.onclick = () => apply(slot, null); opts.appendChild(b); }
        const seen = new Set();
        for (const ref of findItems(grids, (o) => ITEMS[o.id].type === 'mod' && modFits(weapon.id, slot, o.id))) {
          if (seen.has(ref.inst.id)) continue; seen.add(ref.inst.id);
          const b = el('button', null, `${ITEMS[ref.inst.id].short} 달기`);
          b.title = modDesc(ref.inst.id);
          b.onclick = () => apply(slot, ref);
          opts.appendChild(b);
        }
        if (!opts.children.length) {
          const fits = (d.slots[slot] || []).map((m) => ITEMS[m].short).join(', ');
          opts.appendChild(el('span', 'mod-note', `가진 부품 없음 · 맞는 부품: ${fits}`));
        }
      }
      row.appendChild(opts);
      wrap.appendChild(row);
    }
  };
  const apply = (slot, ref) => {
    if (inRaid) {
      const dur = BAL.mods.raidSwapSeconds[slot] || 3;
      const p = ui.raid.player;
      const name = ref ? `${BAL.mods.slotNames[slot]} 교체` : `${BAL.mods.slotNames[slot]} 떼기`;
      if (ui.raid.weapons.loading) return ui.note('삽탄 중에는 못 한다');
      const ok = p.startAction({
        name, dur, moveMul: 0.5, lowerGun: true,
        onDone: () => { if (ref && !ref.grid.items.includes(ref.inst)) return ui.note('부품이 없어졌다'); doSwap(ui, weapon, slot, ref); },
      });
      if (!ok) return ui.note('다른 행동 중이다');
      playUI('rustle');
      closeModPanel();
      ui.closeInventory?.();
      return;
    }
    doSwap(ui, weapon, slot, ref);
    render();
  };
  render();
  document.body.appendChild(wrap);
}
function doSwap(ui, weapon, slot, ref) {
  if (ref) removeFrom(ref.grid, ref.inst);
  const old = installMod(weapon, slot, ref ? ref.inst : null);
  if (old && !autoInsert(ui.allGrids(), old)) {
    if (ui.inRaid()) ui.raid.dropOnGround(old, '뗀 부품 넣을 자리가 없어 바닥에 놓았다');
    else autoInsert([ui.app.profile.stash], old);
  }
  playUI('click');
  ui.note(ref ? `${ITEMS[ref.inst.id].name} 장착` : `${BAL.mods.slotNames[slot]} 뗌`);
  ui.afterChange();
  ui.render?.();
}
export function closeModPanel() { document.getElementById('mod-panel')?.remove(); }

export function modDesc(id) {
  const m = MODS[id]; if (!m) return '';
  const out = [`${BAL.mods.slotNames[m.slot]} 부품`];
  if (m.zoom) out.push(m.zoom > 1.5 ? `${m.zoom}배율 · 영점 조절` : `점 조준경 · 영점 조절`);
  if (m.recoilMul) out.push(`반동 위 ${pct(m.recoilMul[0])} · 옆 ${pct(m.recoilMul[1])}`);
  if (m.adsTimeAdd) out.push(`정조준 ${m.adsTimeAdd > 0 ? '+' : ''}${m.adsTimeAdd.toFixed(2)}초`);
  if (m.soundMul) out.push(`총소리 반경 ${pct(m.soundMul)}`);
  if (m.hideFlash) out.push('총구 화염 가림');
  const fits = Object.entries(WEAPONS).filter(([, w]) => Object.values(w.slots || {}).some((l) => l.includes(id))).map(([wid]) => ITEMS[wid].short);
  out.push(`맞는 총: ${fits.join(', ')}`);
  return out.join(' · ');
}
