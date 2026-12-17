const S = 1.6, OX = 40, OY = 90;
const X = x => (x + 250) * S + OX, Y = z => (z + 250) * S + OY, L = m => m * S;
let o = [];
const rect = (x0, z0, x1, z1, fill, stroke = '#2b2b2b', sw = 1.5, extra = '') =>
  o.push(`<rect x="${X(x0)}" y="${Y(z0)}" width="${L(x1 - x0)}" height="${L(z1 - z0)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`);
const circ = (x, z, r, fill, stroke = 'none', extra = '') => o.push(`<circle cx="${X(x)}" cy="${Y(z)}" r="${L(r)}" fill="${fill}" stroke="${stroke}" ${extra}/>`);
const text = (x, z, t, size = 15, fill = '#1d1d1d', w = 700, anchor = 'middle') =>
  o.push(`<text x="${X(x)}" y="${Y(z)}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="${anchor}" paint-order="stroke" stroke="#f4f1e8" stroke-width="4">${t}</text>`);
const line = (pts, stroke, sw, extra = '') => o.push(`<polyline points="${pts.map(([x, z]) => X(x) + ',' + Y(z)).join(' ')}" fill="none" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`);

// 바탕
rect(-250, -250, 250, 250, '#d9d3bf', '#555', 3);
// 오염 구역
circ(60, -160, 70, 'rgba(214,170,30,0.28)', '#b8900f', 'stroke-dasharray="8 6" stroke-width="2"');
circ(140, -155, 30, 'rgba(214,170,30,0.35)');
// 도로
line([[-250, 0], [-80, 0]], '#9e9888', 10); line([[10, 0], [120, 0]], '#9e9888', 10);
line([[-35, -40], [-35, -150], [-110, -250]], '#9e9888', 8);
line([[-175, -120], [-175, 120]], '#9e9888', 7);
line([[-35, 30], [-35, 110], [60, 110]], '#9e9888', 7);
line([[160, 0], [250, 0]], '#9e9888', 8);
line([[-250, 235], [-120, 160]], '#9e9888', 7);
// 철도
for (const z of [140, 158, 176]) line([[-250, z], [-40, z]], '#5a4a3a', 3, 'stroke-dasharray="2 4"');
// 강
rect(120, -250, 160, 250, '#7fa7b8', 'none', 0);
// 여울
rect(120, -170, 160, -140, '#a9c3a0', '#b8900f', 2, 'stroke-dasharray="5 4"');
// 아치교
rect(115, -7, 165, 7, '#6d6d6d', '#222', 2);
// 배수로
rect(100, 154, 180, 166, '#3a3a3a', '#111', 1.5);

// 노동자 마을
const houses = [[-225,-225],[-200,-228],[-170,-222],[-140,-226],[-228,-195],[-200,-190],[-150,-195],[-225,-160],[-195,-158],[-160,-160],[-135,-150]];
for (const [x, z] of houses) rect(x, z, x + 16, z + 12, '#b49a7a');
rect(-180, -140, -152, -122, '#d38c8c', '#7a2f2f', 2); // 의무실
// 냉각탑
circ(40, -170, 22, '#c9c4b5', '#444', 'stroke-width="2"'); circ(40, -170, 14, '#e6e2d6', '#666');
circ(88, -135, 20, '#c9c4b5', '#444', 'stroke-width="2"'); circ(88, -135, 12, '#e6e2d6', '#666');
// 발전소 본관
rect(-80, -40, 10, 30, '#8fa3c2', '#1f3d66', 3);
rect(-60, -20, -40, 0, '#f0c040', '#7a5a00', 2); // 발전기
// 다리 제어실
rect(92, -16, 112, 4, '#8fa3c2', '#1f3d66', 3);
// 창고
rect(20, 125, 60, 150, '#a08f70'); rect(68, 120, 100, 150, '#a08f70');
// 철도 야적장 컨테이너
const cont = [[-220,128],[-190,147],[-160,128],[-130,165],[-100,147],[-80,183],[-200,183],[-140,190]];
for (const [x, z] of cont) rect(x, z, x + 14, z + 5, '#8a4a3a');
// 청소부 구역
rect(170, -250, 250, 250, 'rgba(120,40,40,0.10)', 'none', 0);
rect(180, -70, 238, 40, '#7d6a8f', '#3a2350', 3); rect(195, -50, 222, -25, '#5b4a6b', '#3a2350', 1.5);
rect(185, 85, 238, 140, '#9a9a9a', '#333', 2);
for (let i = 0; i < 4; i++) rect(192 + i * 11, 95, 199 + i * 11, 130, '#6f6f6f', '#333', 1);
rect(218, -150, 238, -130, '#3e8f4f', '#155a24', 3); // 엘리베이터

// 탈출구
const ex = (x, z, c) => { circ(x, z, 9, c, '#fff', 'stroke-width="3"'); };
ex(-110, -243, '#2e9e47'); ex(-243, 240, '#2e9e47'); ex(228, -140, '#1f7a36');
// 스폰
for (const [x, z] of [[-243, -40], [-243, 70], [-60, 243], [-243, -150], [20, -243]]) o.push(`<path d="M${X(x)-8} ${Y(z)-8} L${X(x)+8} ${Y(z)} L${X(x)-8} ${Y(z)+8} Z" fill="#2f6fd6" stroke="#fff" stroke-width="1.5" transform="rotate(${x < -200 ? 0 : z > 200 ? -90 : 90} ${X(x)} ${Y(z)})"/>`);

// 라벨
text(-180, -238, '노동자 마을', 16); text(-166, -110, '의무실 (의사 퀘스트)', 12, '#7a2f2f', 700);
text(62, -205, '냉각탑 (랜드마크)', 16); text(62, -105, '오염 구역 · 고급 루트', 13, '#7a5a00');
text(-35, -48, '발전소 본관', 16, '#1f3d66'); text(-50, 15, '발전기 (연료통 필요)', 12, '#7a5a00');
text(102, -24, '다리 제어실', 13, '#1f3d66');
text(140, -173, '오염된 여울', 13, '#7a5a00'); text(140, 22, '아치교', 15, '#1f1f1f');
text(140, 180, '지하 배수로', 13, '#1f1f1f'); text(140, 192, '어둠 · 변이체', 11, '#444', 400);
text(60, 116, '창고', 16); text(-150, 210, '철도 야적장', 16);
text(140, -232, '강', 18, '#1f4a5c');
text(209, -78, '연구 시설 (하이룻)', 13, '#3a2350'); text(209, 152, '변전소', 14);
text(210, -232, '청소부 구역', 16, '#6b1f1f');
text(222, -156, '화물 엘리베이터', 12, '#155a24'); text(228, -118, '전력 필요', 11, '#155a24', 400);
text(-110, -225, '북쪽 검문소', 12, '#155a24'); text(-222, 228, '남서 도로', 12, '#155a24', 700);
// 눈금자
o.push(`<line x1="${X(-240)}" y1="${Y(258)}" x2="${X(-140)}" y2="${Y(258)}" stroke="#333" stroke-width="3"/>`);
o.push(`<text x="${X(-190)}" y="${Y(258) + 20}" font-size="13" text-anchor="middle" fill="#333">100m</text>`);
o.push(`<text x="${X(250)}" y="${Y(258) + 20}" font-size="14" font-weight="700" text-anchor="end" fill="#333">N ↑</text>`);

// 범례
const LX = 880; let ly = 110;
const leg = (sw, t) => { o.push(sw(LX, ly)); o.push(`<text x="${LX + 30}" y="${ly + 5}" font-size="15" fill="#222">${t}</text>`); ly += 34; };
leg((x, y) => `<circle cx="${x + 10}" cy="${y}" r="9" fill="#2e9e47" stroke="#fff" stroke-width="3"/>`, '탈출구 (엘리베이터는 전력 필요)');
leg((x, y) => `<path d="M${x + 2} ${y - 8} L${x + 18} ${y} L${x + 2} ${y + 8} Z" fill="#2f6fd6"/>`, '플레이어 스폰 (매번 무작위)');
leg((x, y) => `<rect x="${x}" y="${y - 9}" width="20" height="18" fill="#8fa3c2" stroke="#1f3d66" stroke-width="2"/>`, '전력 연결 (발전기 → 제어실)');
leg((x, y) => `<rect x="${x}" y="${y - 9}" width="20" height="18" fill="rgba(214,170,30,0.4)" stroke="#b8900f" stroke-dasharray="4 3"/>`, '방사능 오염 구역');
leg((x, y) => `<rect x="${x}" y="${y - 9}" width="20" height="18" fill="rgba(120,40,40,0.25)"/>`, '청소부 점거 구역');
leg((x, y) => `<rect x="${x}" y="${y - 9}" width="20" height="18" fill="#7fa7b8"/>`, '강 (헤엄칠 수 없음)');
ly += 16;
o.push(`<text x="${LX}" y="${ly}" font-size="17" font-weight="700" fill="#222">강을 건너는 세 가지 길</text>`); ly += 30;
for (const t of ['1. 아치교: 발전기 → 제어실 → 다리 내리기.', '    가장 편하지만 200m 안의 적이 몰려옴', '2. 오염된 여울: 방독면·방호복 필요', '3. 지하 배수로: 어둡고 변이체가 나옴']) { o.push(`<text x="${LX}" y="${ly}" font-size="14" fill="#333">${t}</text>`); ly += 24; }
ly += 16;
o.push(`<text x="${LX}" y="${ly}" font-size="17" font-weight="700" fill="#222">적 배치 (초안)</text>`); ly += 30;
for (const t of ['밴딧: 마을, 철도 야적장, 창고', 'PMC: 발전소 본관, 다리 제어실', '광신도: 냉각탑 오염 구역, 여울', '청소부: 강 건너 전체', '몬스터: 배수로 고정 + 가끔 배회']) { o.push(`<text x="${LX}" y="${ly}" font-size="14" fill="#333">${t}</text>`); ly += 24; }

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="980" font-family="WenQuanYi Zen Hei, sans-serif"><rect width="1300" height="980" fill="#f4f1e8"/><text x="40" y="45" font-size="24" font-weight="700" fill="#1d1d1d">첫 맵 「강변 화력발전소」 배치 초안 · 500m × 500m</text><text x="40" y="72" font-size="14" fill="#555">위에서 내려다본 평면도 · 건물 위치와 크기는 블록아웃(회색 상자) 단계에서 걸어 보며 조정</text>${o.join('')}</svg>`;
import { writeFileSync } from 'fs';
writeFileSync('map.html', `<html><body style="margin:0">${svg}</body></html>`);
