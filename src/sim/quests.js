// 퀘스트 진행. 상태: locked → available → active → (objectives 다 채움) → done
import { QUESTS } from '../core/data.js';

export function questById(id) { return QUESTS.find((q) => q.id === id); }

export function questState(profile, q) {
  const s = profile.quests[q.id];
  if (s?.status) return s.status;
  const unlocked = q.requires.every((r) => profile.quests[r]?.status === 'done');
  return unlocked ? 'available' : 'locked';
}

export function acceptQuest(profile, id) {
  const q = questById(id);
  profile.quests[id] = { status: 'active', progress: q.objectives.map(() => 0) };
}

export function objectivesDone(profile, q) {
  const s = profile.quests[q.id];
  return !!s && q.objectives.every((o, i) => o.type === 'handover' || s.progress[i] >= o.count);
}

/** 사건이 이 목표에 해당하나: extract 는 열쇠 없음, event/kill/visit 은 각각 event·faction·spot 과 맞춰 본다 */
function matches(o, kind, key) {
  if (o.type !== kind) return false;
  if (kind === 'extract') return true;
  return (o.event ?? o.faction ?? o.spot) === key;
}

/** 지금 진행 중이고 아직 덜 채운 장소 목표들의 spot 이름 */
export function activeVisitSpots(profile) {
  const out = new Set();
  for (const q of QUESTS) {
    const s = profile.quests[q.id];
    if (s?.status !== 'active') continue;
    q.objectives.forEach((o, i) => { if (o.type === 'visit' && s.progress[i] < o.count) out.add(o.spot); });
  }
  return out;
}

/** 레이드 중·후 사건을 진행도로 바꾼다: kind = 'extract' | 'event' | 'kill' | 'visit', key = 사건·팩션·장소 이름 */
export function notifyQuests(profile, kind, key) {
  const changed = [];
  for (const q of QUESTS) {
    const s = profile.quests[q.id];
    if (!s || s.status !== 'active') continue;
    q.objectives.forEach((o, i) => {
      if (matches(o, kind, key) && s.progress[i] < o.count) {
        s.progress[i]++;
        changed.push(`${q.name}: ${o.text} (${s.progress[i]}/${o.count})`);
      }
    });
  }
  return changed;
}
