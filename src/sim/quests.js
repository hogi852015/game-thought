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

/** 레이드 중·후 사건을 진행도로 바꾼다: kind = 'extract' | 'event', key = 사건 이름 */
export function notifyQuests(profile, kind, key) {
  const changed = [];
  for (const q of QUESTS) {
    const s = profile.quests[q.id];
    if (!s || s.status !== 'active') continue;
    q.objectives.forEach((o, i) => {
      if (o.type === kind && (kind === 'extract' || o.event === key) && s.progress[i] < o.count) {
        s.progress[i]++;
        changed.push(`${q.name}: ${o.text} (${s.progress[i]}/${o.count})`);
      }
    });
  }
  return changed;
}
