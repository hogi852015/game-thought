// TTK 표: 탄약 × 방어구별로 몸통(85)·머리(35)를 끝내는 데 평균 몇 발, 몇 초가 걸리는지 (몬테카를로 2만 번)
// npm run ttk
import { AMMO, WEAPONS, ITEMS, BAL } from '../src/core/data.js';
import { resolveHit } from '../src/sim/combat.js';

const N = 20000;
const targets = [
  ['맨몸', null, 'thorax'], ['2등급 조끼', 'vest_c2', 'thorax'], ['4등급 조끼', 'vest_c4', 'thorax'], ['5등급 조끼', 'vest_c5', 'thorax'],
  ['맨머리', null, 'head'], ['3등급 헬멧', 'helmet_c3', 'head'], ['4등급 헬멧', 'helmet_c4', 'head'],
];
export function shotsToKill(ammoId, armorId, part, dist = 15, falloff = null) {
  let total = 0;
  for (let i = 0; i < N; i++) {
    let hp = BAL.body.parts[part].hp, shots = 0;
    const armor = armorId ? { id: armorId, dur: ITEMS[armorId].durability } : null;
    while (hp > 0 && shots < 60) {
      shots++;
      const pellets = AMMO[ammoId].pellets || 1;
      for (let k = 0; k < pellets; k++) hp -= resolveHit({ ammoId, part, armorInst: armor, dist, falloff }).damage;
    }
    total += shots;
  }
  return total / N;
}
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  for (const [wid, w] of Object.entries(WEAPONS)) {
    console.log(`\n${ITEMS[wid].name} (분당 ${w.rpm}발)`);
    for (const a of w.ammo) {
      const row = targets.map(([name, arm, part]) => {
        const s = shotsToKill(a, arm, part, 15, w.falloff);
        return `${name} ${s.toFixed(1)}발/${((Math.ceil(s) - 1) * 60 / w.rpm).toFixed(2)}초`;
      });
      console.log(`  ${ITEMS[a].short.padEnd(6)} ${row.join(' · ')}`);
    }
  }
  console.log('\n(15m, 모든 알이 맞았다고 가정. 샷건은 한 발에 여러 알)');
}
