// 맵 JSON + 충돌 상자 → three.js 장면. 정적 상자는 꼭짓점 색을 쓴 메시 하나로 합쳐 그린다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONTAINER_SIZES } from './mapgeom.js';
import { buildExtracts } from './extracts.js';

const MAT_COLORS = {
  concrete: '#85847c', brick: '#7b4c3c', metal: '#5c6266', plaster: '#a39e90', wood: '#6b5236', rust: '#6b4530',
  sandbag: '#867657', fence: '#4d5254', container: '#7a3b2e', tree: '#3b2f24', hesco: '#8b8466', barrier: '#a19e94',
};
const HEAP_COLORS = { coal: '#1c1b1a', gravel: '#b4bcc4', slag: '#b07050', rubble: '#c4bcb0' }; // 땅 텍스처(누런색)와 곱해지므로 밝고 차갑게
const CONTAINER_COLORS = {
  jacket: '#3d4a33', drawer: '#6a5a44', toolbox: '#a3341f', crate: '#5d6b3a', weapon_box: '#3f4a2c', med_bag: '#b9b2a6',
  infirmary: '#d0ccc2', fuel_spot: '#8a2a20', electronics: '#2e3438', rad_cache: '#c4a018', lab_crate: '#d4d6d0', cleaner_cache: '#1e2124',
  fuse_box: '#6b6f5a', desk: '#5a4632', safe: '#3a3f44',
};

function boxGeo(min, max, color, jitter = 0.06) {
  const g = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const c = new THREE.Color(color);
  const j = 1 + (Math.random() - 0.5) * jitter * 2;
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  const pos = g.attributes.position;
  for (let i = 0; i < n; i++) {
    // 아래쪽을 조금 어둡게(때 묻은 느낌)
    const y = pos.getY(i), shade = y - min[1] < 0.6 ? 0.78 : 1;
    col[i * 3] = c.r * j * shade; col[i * 3 + 1] = c.g * j * shade; col[i * 3 + 2] = c.b * j * shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // 세계 좌표 UV (텍스처 크기가 상자 크기와 상관없이 일정하게)
  const nrm = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < n; i++) {
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ay > 0.5) uv.setXY(i, x / 4, z / 4); else if (ax > 0.5) uv.setXY(i, z / 4, y / 4); else uv.setXY(i, x / 4, y / 4);
  }
  return g;
}

function noiseTexture(size, base, spread, lines = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, size, size);
  const img = x.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (Math.random() - 0.5) * spread;
    img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v;
  }
  x.putImageData(img, 0, 0);
  for (let i = 0; i < 40; i++) {
    x.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`;
    x.beginPath(); x.arc(Math.random() * size, Math.random() * size, Math.random() * size * 0.15, 0, 7); x.fill();
  }
  if (lines) { x.strokeStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i <= size; i += size / 4) { x.beginPath(); x.moveTo(0, i); x.lineTo(size, i); x.stroke(); } }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function textSprite(text, { color = '#e8e2d0', bg = 'rgba(20,20,18,0.85)', w = 512, h = 128, font = 'bold 54px sans-serif' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.strokeStyle = '#c9b458'; x.lineWidth = 6; x.strokeRect(3, 3, w - 6, h - 6);
  x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 높이 격자 → 땅 메시. 언덕은 풀빛을 조금 더 띠고, 더미는 석탄·자갈 색 */
function terrainGeometry(terrain) {
  const { n, lo, cell, h, heapW, heapKind } = terrain;
  const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), col = new Float32Array(n * n * 3);
  const base = new THREE.Color('#8e8a6c'), grass = new THREE.Color('#6c7350'), top = new THREE.Color('#7f7b5c');
  const heapCols = terrain.heaps.map((hp) => new THREE.Color(HEAP_COLORS[hp.kind] || hp.color || '#5a564c'));
  const c = new THREE.Color();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i, x = lo + i * cell, z = lo + j * cell, y = h[k];
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
      const g = Math.min(1, y / 2.5);
      c.copy(base).lerp(grass, g * 0.8);
      if (y > 5) c.lerp(top, Math.min(1, (y - 5) / 3) * 0.6); // 능선 꼭대기는 마른 풀
      if (heapKind[k]) c.lerp(heapCols[heapKind[k] - 1], heapW[k]);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let p = 0;
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + n, cc = a + 1, d = b + 1;
      idx[p++] = a; idx[p++] = b; idx[p++] = cc;
      idx[p++] = cc; idx[p++] = b; idx[p++] = d;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/** 동쪽 담 너머 원자력발전소(그림만, 걸어갈 수 없음): 원자로 건물·환기탑·냉각탑 두 개 */
function buildNpp(scene, t) {
  const [x, z] = t.pos;
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, fog: true });
  const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); scene.add(o); return o; };
  add(new THREE.BoxGeometry(70, 34, 50), mat('#8d8c86'), x, 17, z);
  add(new THREE.BoxGeometry(46, 22, 40), mat('#7d7c76'), x + 10, 45, z);
  add(new THREE.BoxGeometry(120, 14, 30), mat('#9a978d'), x - 20, 7, z + 60);
  add(new THREE.CylinderGeometry(2.6, 3.6, 110, 12), mat('#b4b0a4'), x + 40, 55, z - 20);
  for (const [dx, dz] of [[60, 90], [110, 30]]) {
    const pts = [];
    for (let i = 0; i <= 16; i++) { const y = (i / 16) * 75, k = (y - 54) / 54; pts.push(new THREE.Vector2(y < 54 ? 21 + 13 * k * k : 21 + 5 * ((y - 54) / 21) ** 2, y)); }
    add(new THREE.LatheGeometry(pts, 32), mat('#a8a59a'), x + dx, 0, z + dz).material.side = THREE.DoubleSide;
  }
}

export function buildWorld(scene, map, boxes, terrain = null) {
  const world = { lights: [], lampMats: [], containerMeshes: [], interactMeshes: {}, update: () => {} };
  const [lo, hi] = map.bounds, size = hi - lo;

  // 하늘·안개·빛
  scene.background = new THREE.Color('#9aa3a6');
  scene.fog = new THREE.FogExp2('#9aa3a6', 0.0075);
  const hemi = new THREE.HemisphereLight('#d4dade', '#7a7460', 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1d8', 2.0);
  sun.position.set(80, 140, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 400;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  scene.add(sun); scene.add(sun.target);
  world.hemi = hemi; world.sun = sun;

  // 땅
  const groundTex = noiseTexture(256, '#5d5a43', 40);
  groundTex.repeat.set(size / 6, size / 6);
  let ground;
  if (terrain && terrain.maxH > 0) {
    groundTex.repeat.set(1, 1);
    ground = new THREE.Mesh(terrainGeometry(terrain), new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex, roughness: 1 }));
    ground.castShadow = true;
  } else {
    ground = new THREE.Mesh(new THREE.PlaneGeometry(size + 40, size + 40), new THREE.MeshStandardMaterial({ color: '#8e8a6c', map: groundTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
  }
  ground.receiveShadow = true; scene.add(ground);
  // 길
  const roadMat = new THREE.MeshStandardMaterial({ color: '#4a4945', roughness: 1, map: noiseTexture(128, '#55544f', 30) });
  for (const [x0, z0, x1, z1] of map.roads) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), roadMat);
    m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.015, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m);
  }
  // 광장·운동장·시장 포장, 텃밭 흙, 선로 자갈
  const flat = (rect, mat, y) => { const [x0, z0, x1, z1] = rect; const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m); return m; };
  const paveMat = new THREE.MeshStandardMaterial({ color: '#9c978a', roughness: 1, map: noiseTexture(128, '#a29d90', 30, true) });
  for (const q of map.squares || []) flat(q, paveMat, 0.012);
  const soilMat = new THREE.MeshStandardMaterial({ color: '#6a5a40', roughness: 1, map: noiseTexture(128, '#6a5a42', 50) });
  for (const q of map.plots || []) flat([q[0] + 1, q[1] + 1, q[2] - 1, q[3] - 1], soilMat, 0.013);
  if (map.rail) {
    const [x0, z0, x1, z1] = map.rail;
    flat(map.rail, new THREE.MeshStandardMaterial({ color: '#6e6a62', roughness: 1 }), 0.02);
    const cx = (x0 + x1) / 2, n = Math.floor((z1 - z0) / 0.75);
    const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.12, 0.24), new THREE.MeshStandardMaterial({ color: '#3b3027', roughness: 1 }), n);
    const mt = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { mt.makeTranslation(cx, 0.06, z0 + 0.4 + i * 0.75); sl.setMatrixAt(i, mt); }
    scene.add(sl);
    const railMat = new THREE.MeshStandardMaterial({ color: '#5b5753', roughness: 0.35, metalness: 0.8 });
    for (const dx of [-0.72, 0.72]) { const rl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, z1 - z0), railMat); rl.position.set(cx + dx, 0.19, (z0 + z1) / 2); scene.add(rl); }
  }
  // 건물 바닥(1층 건물 + 여러 층 건물 1층)
  const floorMat = new THREE.MeshStandardMaterial({ color: '#6d6b66', roughness: 0.95, map: noiseTexture(128, '#77756f', 25, true) });
  for (const b of [...map.buildings, ...(map.footprints || []).filter((f) => f.kind !== 'podium')]) flat([b.x0, b.z0, b.x1, b.z1], floorMat, 0.02);
  // 강
  const r = map.river;
  let water = null;
  if (r) {
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, size + 40), new THREE.MeshStandardMaterial({ color: '#2a3330', roughness: 1 }));
  bed.rotation.x = -Math.PI / 2; bed.position.set((r.x0 + r.x1) / 2, 0.03, 0); scene.add(bed);
  const waterMat = new THREE.MeshStandardMaterial({ color: '#3f5a55', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 });
  water = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, size + 40, 20, 200), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set((r.x0 + r.x1) / 2, 0.06, 0); scene.add(water);
  // 둑
  const embank = [];
  for (const x of [r.x0, r.x1]) embank.push(boxGeo([x - 0.8, -0.2, lo], [x + 0.8, 0.12, hi], '#77766c', 0));
  scene.add(new THREE.Mesh(mergeGeometries(embank), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  // 여울: 자갈 둔덕
  for (const c of r.crossings) {
    if (c.kind !== 'ford') continue;
    const g = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0 + 2, c.z1 - c.z0), new THREE.MeshStandardMaterial({ color: '#6f6a50', roughness: 1, map: noiseTexture(128, '#6a6650', 70) }));
    g.rotation.x = -Math.PI / 2; g.position.set((r.x0 + r.x1) / 2, 0.08, (c.z0 + c.z1) / 2); scene.add(g);
    const tint = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0 + 2, c.z1 - c.z0 + 8), new THREE.MeshBasicMaterial({ color: '#9fb52a', transparent: true, opacity: 0.12, depthWrite: false }));
    tint.rotation.x = -Math.PI / 2; tint.position.set((r.x0 + r.x1) / 2, 0.1, (c.z0 + c.z1) / 2); scene.add(tint);
  }
  }

  // 정적 상자 합치기
  const geos = [];
  for (const b of boxes) {
    if (b.visible === false) continue;
    if (b.mat === 'fence') continue; // 철조망은 아래에서 비쳐 보이게 따로 그린다
    const col = b.color || MAT_COLORS[b.mat] || '#808080';
    geos.push(boxGeo(b.min, b.max, col));
  }
  const wallTex = noiseTexture(256, '#d0d0d0', 45);
  const staticMesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, map: wallTex }));
  staticMesh.castShadow = true; staticMesh.receiveShadow = true;
  scene.add(staticMesh);
  // 그림만 있는 창(닫힌 집)
  if (map.decor?.length) {
    const dm = new THREE.Mesh(mergeGeometries(map.decor.map((d) => boxGeo(d.min, d.max, d.color || '#2c3236', 0.1))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.4 }));
    dm.receiveShadow = true; scene.add(dm);
  }

  // 철조망: 총알과 시야가 통과하므로(shot:false) 실제로 비쳐 보이는 그물 + 기둥으로 그린다
  const fences = boxes.filter((b) => b.mat === 'fence' && b.visible !== false);
  if (fences.length) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    x.strokeStyle = '#c4c8ca'; x.lineWidth = 7;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(64, 64); x.moveTo(64, 0); x.lineTo(0, 64); x.stroke();
    x.strokeRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const meshMat = new THREE.MeshStandardMaterial({ map: tex, alphaMap: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5, color: '#b8bcbe' });
    const meshGeos = [], postGeos = [];
    for (const b of fences) {
      const along = b.max[0] - b.min[0] >= b.max[2] - b.min[2];
      const len = along ? b.max[0] - b.min[0] : b.max[2] - b.min[2], h = b.max[1] - b.min[1];
      const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
      const g = new THREE.PlaneGeometry(len, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.25, uv.getY(i) * h / 0.25); // 25cm 그물코
      if (!along) g.rotateY(Math.PI / 2);
      g.translate(cx, b.min[1] + h / 2, cz);
      meshGeos.push(g);
      const n = Math.max(1, Math.round(len / 3));
      for (let k = 0; k <= n; k++) {
        const u = -len / 2 + (len * k) / n;
        if (k === 0) postGeos.push(boxGeo([b.min[0] - 0.02, b.max[1], b.min[2] - 0.02], [b.max[0] + 0.02, b.max[1] + 0.06, b.max[2] + 0.02], '#4d5254', 0)); // 윗 난간
        postGeos.push(boxGeo([cx + (along ? u : 0) - 0.05, b.min[1], cz + (along ? 0 : u) - 0.05], [cx + (along ? u : 0) + 0.05, b.max[1] + 0.1, cz + (along ? 0 : u) + 0.05], '#4d5254', 0));
      }
    }
    const fm = new THREE.Mesh(mergeGeometries(meshGeos), meshMat); fm.castShadow = true;
    const pm = new THREE.Mesh(mergeGeometries(postGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })); pm.castShadow = true;
    scene.add(fm, pm);
  }

  // 냉각탑
  for (const t of map.landmarks || []) {
    if (t.kind === 'npp') { buildNpp(scene, t); continue; }
    if (t.kind !== 'cooling_tower') continue;
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const y = (i / 20) * t.height;
      const k = (y - t.height * 0.72) / (t.height * 0.72);
      const rr = t.waist + (y < t.height * 0.72 ? (t.radius - t.waist) * k * k : (t.topRadius - t.waist) * ((y - t.height * 0.72) / (t.height * 0.28)) ** 2);
      pts.push(new THREE.Vector2(rr, y));
    }
    const half = t.gapWidth / 2 / t.radius;
    const g = new THREE.LatheGeometry(pts, 48, half, Math.PI * 2 - half * 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#9d9a8f', roughness: 1, side: THREE.DoubleSide, map: noiseTexture(256, '#a09d92', 60) }));
    // 틈 윗부분(입구 위)은 막혀 보이게
    const g2 = new THREE.LatheGeometry(pts.filter((p) => p.y >= 9), 12, -half, half * 2);
    const m2 = new THREE.Mesh(g2, m.material);
    m.position.set(t.pos[0], 0, t.pos[1]); m2.position.copy(m.position);
    m.castShadow = m2.castShadow = true; m.receiveShadow = true;
    scene.add(m, m2);
  }

  // 나무: 강변은 침엽수, 위성도시는 활엽수(보리수·자작나무·포플러·죽은 나무)
  const trees = map.trees || [];
  const leafy = map.treeStyle === 'leafy';
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 7, 6); trunkGeo.translate(0, 3.5, 0);
  const crownGeo = leafy ? new THREE.IcosahedronGeometry(2.6, 1) : new THREE.ConeGeometry(2.4, 7, 7);
  if (leafy) { crownGeo.scale(1, 1.15, 1); crownGeo.translate(0, 6.6, 0); } else crownGeo.translate(0, 7.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: leafy }), trees.length);
  const mtx = new THREE.Matrix4(), tc = new THREE.Color();
  trees.forEach(([x, z, s], i) => {
    const kind = map.treeKinds?.[i] || (i % 4 === 0 ? 'dead' : 'pine');
    const k = kind === 'poplar' ? [s * 0.8, s * 1.35, s * 0.8] : kind === 'birch' ? [s * 0.85, s * 1.05, s * 0.85] : [s, s, s];
    mtx.compose(new THREE.Vector3(x, terrain ? terrain.height(x, z) - 0.2 : 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), new THREE.Vector3(...k));
    trunks.setMatrixAt(i, mtx);
    trunks.setColorAt(i, tc.set(kind === 'birch' ? '#d8d4c8' : '#3b2f24'));
    crowns.setColorAt(i, tc.set(kind === 'birch' ? '#7c8f4e' : kind === 'poplar' ? '#4f6638' : leafy ? '#5d7040' : '#36412c').multiplyScalar(0.85 + Math.random() * 0.3));
    // 죽은 나무(잎 없음)
    if (kind === 'dead') mtx.makeScale(0, 0, 0);
    crowns.setMatrixAt(i, mtx);
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);

  // 파밍 상자
  map.containers.forEach((c, i) => {
    const [w, h, d, y] = CONTAINER_SIZES[c.type] || [1, 1, 1, 0];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: CONTAINER_COLORS[c.type] || '#666', roughness: 0.8 }));
    m.position.set(c.pos[0], (c.pos[1] || 0) + y + h / 2, c.pos[2]);
    m.castShadow = true; m.receiveShadow = true;
    m.userData = { lootIndex: i };
    if (c.type === 'safe') {
      // 금고: 앞면 다이얼과 손잡이
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 14), new THREE.MeshStandardMaterial({ color: '#b8b4a8', metalness: 0.7, roughness: 0.35 }));
      dial.rotation.x = Math.PI / 2; dial.position.set(-0.12, 0.1, d / 2 + 0.02); m.add(dial);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), dial.material);
      bar.position.set(0.25, 0.05, d / 2 + 0.03); m.add(bar);
      m.material.metalness = 0.6; m.material.roughness = 0.45;
    }
    if (c.type === 'desk') {
      // 책상: 상판 아래를 비워 보이게 다리 넷
      m.scale.y = 0.12; m.position.y = h - 0.05;
      const legMat = new THREE.MeshStandardMaterial({ color: '#3c3024', roughness: 0.9 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, h - 0.1, 0.07), legMat);
        leg.position.set(c.pos[0] + sx * (w / 2 - 0.08), (h - 0.1) / 2, c.pos[2] + sz * (d / 2 - 0.08)); leg.castShadow = true; scene.add(leg);
      }
      const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, d * 0.9), new THREE.MeshStandardMaterial({ color: '#4d3c2a', roughness: 0.9 }));
      drawer.position.set(c.pos[0] + w / 2 - 0.33, h - 0.25, c.pos[2]); drawer.castShadow = true; scene.add(drawer);
    }
    if (c.type === 'rad_cache') {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.01, d * 0.5), new THREE.MeshBasicMaterial({ color: '#111' }));
      s.position.y = h / 2 + 0.006; m.add(s);
    }
    scene.add(m);
    world.containerMeshes.push(m);
  });

  // 잠긴 문짝
  world.doors = buildDoors(scene, map, boxes);

  // 탈출구 표시(트럭·터널·엘리베이터·보트)
  const extracts = buildExtracts(scene, map, terrain);
  world.extractSounds = extracts.sounds;
  world.setPower = (on) => extracts.setPower(on);

  // 상호작용 물체
  for (const it of map.interactables) {
    if (extracts.panels.has(it.id)) continue; // 엘리베이터 문은 탈출구 표시가 그린다
    const [w, h, d] = it.size;
    const grp = new THREE.Group(); grp.position.set(it.pos[0], it.pos[1], it.pos[2]);
    if (it.kind === 'generator') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.8, d), new THREE.MeshStandardMaterial({ color: '#4f5a3c', roughness: 0.6, metalness: 0.3 }));
      body.position.y = h * 0.4; grp.add(body);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, w * 0.8, 12), new THREE.MeshStandardMaterial({ color: '#7d2a1e', roughness: 0.5 }));
      tank.rotation.z = Math.PI / 2; tank.position.y = h * 0.95; grp.add(tank);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#000' }));
      lamp.position.set(w / 2 + 0.05, h * 0.6, 0); grp.add(lamp);
      world.generatorLamp = world.powerLamp = lamp;
      world.generatorBody = body;
    } else if (it.kind === 'bridge_console') {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#3d4448', roughness: 0.5 }));
      c.position.y = h / 2; grp.add(c);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, 0.35), new THREE.MeshStandardMaterial({ color: '#0a0f0a', emissive: '#000' }));
      scr.position.set(0, h * 0.85, d / 2 + 0.01); grp.add(scr);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), new THREE.MeshStandardMaterial({ color: '#b02a1a' }));
      lever.position.set(w * 0.3, h + 0.15, 0); grp.add(lever);
      world.consoleScreen = scr; world.consoleLever = lever;
    } else if (it.kind === 'substation') {
      // 변전소 배전반: 회색 철제 함 + 빈 퓨즈 자리 + 빨간 등
      const cab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#6a6f6c', roughness: 0.6, metalness: 0.4 }));
      cab.position.y = h / 2; grp.add(cab);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.6, 0.05), new THREE.MeshStandardMaterial({ color: '#111' }));
      slot.position.set(0, h * 0.6, d / 2 + 0.02); grp.add(slot);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#801010' }));
      lamp.position.set(w * 0.35, h * 0.85, d / 2 + 0.05); grp.add(lamp);
      world.powerLamp = lamp;
      // 고압 경고판(노랑)
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.35), new THREE.MeshStandardMaterial({ color: '#c9a227' }));
      sign.position.set(-w * 0.3, h * 0.8, d / 2 + 0.01); grp.add(sign);
    } else if (it.kind === 'gate') {
      const door = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, d), h, Math.min(w, d)), new THREE.MeshStandardMaterial({ color: '#4b4e4c', roughness: 0.5, metalness: 0.5 }));
      if (d > w) door.rotation.y = Math.PI / 2;
      door.position.y = h / 2; grp.add(door);
    } else if (it.kind === 'lift') {
      // 엘리베이터 호출 버튼(문 옆)
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.16), new THREE.MeshStandardMaterial({ color: '#2a2a2a', emissive: '#000' }));
      btn.position.y = 1.2; grp.add(btn);
      world.liftButtons = [...(world.liftButtons || []), btn];
    } else if (it.kind === 'sluice') {
      // 수문 밸브: 벽에 붙은 관 + 붉은 핸들 바퀴
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, h, 10), new THREE.MeshStandardMaterial({ color: '#5c6266', metalness: 0.5, roughness: 0.5 }));
      pipe.position.y = h / 2; grp.add(pipe);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 6, 16), new THREE.MeshStandardMaterial({ color: '#9a2a1a', roughness: 0.6 }));
      wheel.position.set(0, h * 0.75, 0.25); grp.add(wheel);
      world.sluiceWheel = wheel;
    } else if (it.kind === 'send_box') {
      // 전송칸: 녹색 철제 함(뚜껑에 흰 화살표)
      const bx = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#3d5a3a', roughness: 0.6, metalness: 0.3 }));
      bx.position.y = h / 2; grp.add(bx);
      const ar = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, d * 0.5), new THREE.MeshBasicMaterial({ color: '#d8d8c8' }));
      ar.rotation.x = -Math.PI / 2; ar.position.y = h + 0.005; grp.add(ar);
    } else if (it.kind === 'transit' && it.gate) {
      // 배수 터널 철문(수문 밸브를 돌리면 사라진다)
      const g = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.15), h, d), new THREE.MeshStandardMaterial({ color: '#4d5254', roughness: 0.5, metalness: 0.6 }));
      g.position.y = h / 2; grp.add(g);
      world.interactMeshes[it.gate] = g;
    }
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(grp);
    world.interactMeshes[it.id] = grp;
  }

  // 전기 조명 (처음엔 꺼짐). 조명 수를 미리 정해 두고 세기만 바꾼다(셰이더 재컴파일 방지)
  for (const l of map.lights) {
    const pl = new THREE.PointLight('#ffd9a0', 0, l.range, 1.6);
    pl.position.set(...l.pos); scene.add(pl);
    const lampMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#000' });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.3), lampMat);
    lamp.position.set(l.pos[0], l.pos[1] + 0.4, l.pos[2]); scene.add(lamp);
    world.lights.push({ light: pl, mat: lampMat, group: l.group, delay: 0 });
  }

  // 아치교: 강 양쪽에서 들려 올라가는 두 판 + 위의 아치 철골
  const br = map.bridge;
  world.setBridge = () => {};
  if (br) {
  const half = (br.x1 - br.x0) / 2, wid = br.z1 - br.z0;
  const deckMat = new THREE.MeshStandardMaterial({ color: '#4d4f4c', roughness: 0.7, metalness: 0.4, map: noiseTexture(128, '#5a5a56', 40, true) });
  const leaves = [];
  for (const side of [0, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side ? br.x1 : br.x0, 0.0, (br.z0 + br.z1) / 2);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(half, 0.5, wid), deckMat);
    deck.position.set(side ? -half / 2 : half / 2, -0.2, 0);
    deck.castShadow = deck.receiveShadow = true;
    pivot.add(deck);
    for (const z of [-wid / 2, wid / 2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(half, 1.0, 0.1), deckMat);
      rail.position.set(side ? -half / 2 : half / 2, 0.45, z); pivot.add(rail);
    }
    scene.add(pivot);
    leaves.push({ pivot, sign: side ? 1 : -1 });
  }
  // 아치(장식)
  const archMat = new THREE.MeshStandardMaterial({ color: '#7a3d26', roughness: 0.6, metalness: 0.5 });
  for (const z of [br.z0 - 0.3, br.z1 + 0.3]) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(br.x0 - 2, 0, z), new THREE.Vector3((br.x0 + br.x1) / 2, br.archHeight * 2, z), new THREE.Vector3(br.x1 + 2, 0, z));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.45, 6), archMat);
    tube.castShadow = true; scene.add(tube);
    for (let i = 1; i < 8; i++) {
      const p = curve.getPoint(i / 8);
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, p.y, 4), archMat);
      hanger.position.set(p.x, p.y / 2, z); scene.add(hanger);
    }
  }
  // 다리 탑(기계실)
  for (const x of [br.x0 - 3, br.x1 + 3]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4, 8, 2), new THREE.MeshStandardMaterial({ color: '#6c6a62', roughness: 0.9 }));
    tower.position.set(x, 4, br.z0 - 3); tower.castShadow = true; scene.add(tower);
  }
  world.bridge = { leaves, progress: 0 };
  world.setBridge = (p) => {
    world.bridge.progress = p;
    const ang = (1 - p) * THREE.MathUtils.degToRad(78);
    for (const l of leaves) l.pivot.rotation.z = -l.sign * ang;
  };
  world.setBridge(0);
  }

  // 전기가 들어오면 엘리베이터 버튼이 초록으로
  const setPowerX = world.setPower;
  world.setPower = (on) => { setPowerX(on); for (const b of world.liftButtons || []) b.material.emissive.set(on ? '#30c040' : '#000'); };

  // 찢긴 시체(변이체 예고 흔적)
  const goreMat = new THREE.MeshStandardMaterial({ color: '#3a1a14', roughness: 0.6 });
  for (const [x, z] of map.corpses || []) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 1.6), goreMat);
    c.position.set(x, 0.12, z); c.rotation.y = Math.random() * 3; scene.add(c);
    const s = new THREE.Mesh(new THREE.CircleGeometry(1.3, 10), new THREE.MeshBasicMaterial({ color: '#2a0d0a', transparent: true, opacity: 0.7, depthWrite: false }));
    s.rotation.x = -Math.PI / 2; s.position.set(x + 0.4, 0.03, z); scene.add(s);
  }

  let t = 0;
  world.update = (dt, playerPos) => {
    t += dt;
    extracts.update(dt);
    // 물결
    if (water) {
      const p = water.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 3) p.setZ(i, Math.sin(t * 1.3 + p.getY(i) * 0.15 + p.getX(i) * 0.3) * 0.04);
      p.needsUpdate = true;
    }
    // 그림자 카메라가 플레이어를 따라감
    sun.position.set(playerPos[0] + 80, 140, playerPos[2] + 40);
    sun.target.position.set(playerPos[0], 0, playerPos[2]);
  };
  return world;
}

// ---------- 잠긴 문 ----------
// 문 종류는 생김새로만 구분한다(표시·글자 없음): 철문 = 짙은 회청색 강판에 보강대·리벳, 나무 문 = 갈라진 널빤지,
// 녹슨 철판 문 = 골이 진 얇은 철판에 녹 얼룩. 앞의 둘(나무·녹슨)만 발로 차서 열린다.
function doorTexture(kind) {
  const W = 128, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const speck = (n, col, r) => { for (let i = 0; i < n; i++) { x.fillStyle = col; x.beginPath(); x.arc(Math.random() * W, Math.random() * H, Math.random() * r + 1, 0, 7); x.fill(); } };
  if (kind === 'steel') {
    x.fillStyle = '#4a5258'; x.fillRect(0, 0, W, H);
    speck(300, 'rgba(255,255,255,0.03)', 2);
    x.fillStyle = '#3a4146';
    for (const y of [40, 128, 216]) x.fillRect(6, y - 7, W - 12, 14); // 가로 보강대
    x.strokeStyle = '#2c3236'; x.lineWidth = 6; x.strokeRect(3, 3, W - 6, H - 6);
    x.fillStyle = '#8c9296';
    for (const y of [40, 128, 216]) for (const px of [14, W - 14]) { x.beginPath(); x.arc(px, y, 3, 0, 7); x.fill(); }
    for (let i = 0; i < 18; i++) { const px = 10 + (i % 9) * 13.5, py = i < 9 ? 10 : H - 10; x.beginPath(); x.arc(px, py, 2.2, 0, 7); x.fill(); }
  } else if (kind === 'wood') {
    x.fillStyle = '#6e5235'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 5; i++) {
      const px = (i * W) / 5;
      x.fillStyle = `hsl(28, ${30 + Math.random() * 12}%, ${26 + Math.random() * 8}%)`; x.fillRect(px + 1, 0, W / 5 - 2, H);
      x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, H); x.stroke();
      x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 1;
      for (let k = 0; k < 6; k++) { x.beginPath(); const gx = px + 4 + Math.random() * (W / 5 - 8); x.moveTo(gx, 0); x.bezierCurveTo(gx + 3, H / 3, gx - 3, (2 * H) / 3, gx, H); x.stroke(); }
    }
    x.fillStyle = '#4a3622'; x.fillRect(0, 50, W, 12); x.fillRect(0, H - 62, W, 12); // 가로 띠
    x.strokeStyle = '#1e140b'; x.lineWidth = 2; // 갈라진 틈
    x.beginPath(); x.moveTo(30, 120); x.lineTo(38, 150); x.lineTo(34, 175); x.stroke();
    x.beginPath(); x.moveTo(90, 20); x.lineTo(84, 44); x.stroke();
    speck(40, 'rgba(140,150,120,0.15)', 5); // 벗겨진 페인트
  } else {
    x.fillStyle = '#7a4a2c'; x.fillRect(0, 0, W, H);
    for (let px = 0; px < W; px += 10) { x.fillStyle = px % 20 ? 'rgba(0,0,0,0.18)' : 'rgba(255,220,180,0.07)'; x.fillRect(px, 0, 5, H); } // 골판
    speck(60, 'rgba(150,70,25,0.45)', 9); // 녹
    speck(40, 'rgba(40,22,12,0.4)', 6);
    x.fillStyle = 'rgba(90,100,95,0.35)'; x.fillRect(0, H - 40, W, 40); // 아래쪽 물때
    x.strokeStyle = '#3a2416'; x.lineWidth = 4; x.strokeRect(2, 2, W - 4, H - 4);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function buildDoors(scene, map, boxes) {
  const mats = {};
  const matFor = (kind) => (mats[kind] ||= new THREE.MeshStandardMaterial({
    map: doorTexture(kind), roughness: kind === 'wood' ? 0.95 : kind === 'rusty' ? 0.85 : 0.5, metalness: kind === 'wood' ? 0 : kind === 'rusty' ? 0.35 : 0.6,
  }));
  const handleMat = new THREE.MeshStandardMaterial({ color: '#9a968c', metalness: 0.8, roughness: 0.35 });
  const out = [];
  for (const b of boxes) {
    if (b.tag !== 'door') continue;
    const L = map.locks[b.lock], kind = L.kind, dr = b.door;
    const len = dr.b - dr.a;
    // 문은 잠긴 방 쪽으로 열린다(방이 없으면 건물 안쪽)
    const mid = (dr.a + dr.b) / 2;
    const bld = map.buildings.find((q) => (dr.horizontal ? mid > q.x0 && mid < q.x1 && dr.fixed >= q.z0 - 0.5 && dr.fixed <= q.z1 + 0.5 : mid > q.z0 && mid < q.z1 && dr.fixed >= q.x0 - 0.5 && dr.fixed <= q.x1 + 0.5));
    const room = L.room || (bld ? [bld.x0, bld.z0, bld.x1, bld.z1] : [dr.a, dr.fixed, dr.b, dr.fixed + 1]);
    const rc = dr.horizontal ? (room[1] + room[3]) / 2 : (room[0] + room[2]) / 2;
    const into = rc > dr.fixed ? 1 : -1;
    const pivot = new THREE.Group();
    const leaf = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(len - 0.04, dr.h, kind === 'steel' ? 0.09 : 0.06), matFor(kind));
    panel.position.set(len / 2, dr.h / 2, 0);
    leaf.add(panel);
    for (const side of [-1, 1]) {
      const hd = new THREE.Mesh(new THREE.BoxGeometry(kind === 'steel' ? 0.04 : 0.12, kind === 'steel' ? 0.22 : 0.04, 0.05), handleMat);
      hd.position.set(len - 0.18, 1.0, side * 0.07); leaf.add(hd);
    }
    if (kind !== 'wood') for (const y of [0.3, dr.h - 0.3]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 6), handleMat); hg.position.set(0.02, y, 0); leaf.add(hg); }
    pivot.add(leaf);
    if (dr.horizontal) { pivot.position.set(dr.a, 0, dr.fixed); }
    else { pivot.position.set(dr.fixed, 0, dr.a); leaf.rotation.y = -Math.PI / 2; } // 문짝이 +z 로 뻗게
    // 열 때 돌리는 방향: 문짝 끝이 방 쪽으로 가게
    const sign = dr.horizontal ? -into : into;
    pivot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(pivot);
    out.push({ box: b, pivot, sign, setOpen: (k) => { pivot.rotation.y = sign * k * THREE.MathUtils.degToRad(100); }, wobble: (a) => { pivot.rotation.y = sign * a; } });
  }
  return out;
}
