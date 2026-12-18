// 맵 JSON + 충돌 상자 → three.js 장면. 정적 상자는 꼭짓점 색을 쓴 메시 하나로 합쳐 그린다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONTAINER_SIZES } from './mapgeom.js';

const MAT_COLORS = {
  concrete: '#85847c', brick: '#7b4c3c', metal: '#5c6266', plaster: '#a39e90', wood: '#6b5236', rust: '#6b4530',
  sandbag: '#867657', fence: '#4d5254', container: '#7a3b2e', tree: '#3b2f24', hesco: '#8b8466', barrier: '#a19e94',
};
const HEAP_COLORS = { coal: '#1c1b1a', gravel: '#b4bcc4', slag: '#b07050', rubble: '#c4bcb0' }; // 땅 텍스처(누런색)와 곱해지므로 밝고 차갑게
const CONTAINER_COLORS = {
  jacket: '#3d4a33', drawer: '#6a5a44', toolbox: '#a3341f', crate: '#5d6b3a', weapon_box: '#3f4a2c', med_bag: '#b9b2a6',
  infirmary: '#d0ccc2', fuel_spot: '#8a2a20', electronics: '#2e3438', rad_cache: '#c4a018', lab_crate: '#d4d6d0', cleaner_cache: '#1e2124',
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
  // 건물 바닥
  const floorMat = new THREE.MeshStandardMaterial({ color: '#6d6b66', roughness: 0.95, map: noiseTexture(128, '#77756f', 25, true) });
  for (const b of map.buildings) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0), floorMat);
    m.rotation.x = -Math.PI / 2; m.position.set((b.x0 + b.x1) / 2, 0.02, (b.z0 + b.z1) / 2); m.receiveShadow = true; scene.add(m);
  }
  // 강
  const r = map.river;
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, size + 40), new THREE.MeshStandardMaterial({ color: '#2a3330', roughness: 1 }));
  bed.rotation.x = -Math.PI / 2; bed.position.set((r.x0 + r.x1) / 2, 0.03, 0); scene.add(bed);
  const waterMat = new THREE.MeshStandardMaterial({ color: '#3f5a55', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, size + 40, 20, 200), waterMat);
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
  for (const t of map.landmarks) {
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

  // 나무
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 7, 6); trunkGeo.translate(0, 3.5, 0);
  const crownGeo = new THREE.ConeGeometry(2.4, 7, 7); crownGeo.translate(0, 7.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#3b2f24', roughness: 1 }), map.trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#36412c', roughness: 1 }), map.trees.length);
  const mtx = new THREE.Matrix4();
  map.trees.forEach(([x, z, s], i) => {
    mtx.compose(new THREE.Vector3(x, terrain ? terrain.height(x, z) - 0.2 : 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), new THREE.Vector3(s, s, s));
    trunks.setMatrixAt(i, mtx);
    // 일부는 죽은 나무(잎 없음)
    if (i % 4 === 0) mtx.makeScale(0, 0, 0);
    crowns.setMatrixAt(i, mtx);
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);

  // 파밍 상자
  map.containers.forEach((c, i) => {
    const [w, h, d, y] = CONTAINER_SIZES[c.type] || [1, 1, 1, 0];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: CONTAINER_COLORS[c.type] || '#666', roughness: 0.8 }));
    m.position.set(c.pos[0], y + h / 2, c.pos[2]);
    m.castShadow = true; m.receiveShadow = true;
    m.userData = { lootIndex: i };
    if (c.type === 'rad_cache') {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.01, d * 0.5), new THREE.MeshBasicMaterial({ color: '#111' }));
      s.position.y = h / 2 + 0.006; m.add(s);
    }
    scene.add(m);
    world.containerMeshes.push(m);
  });

  // 상호작용 물체
  for (const it of map.interactables) {
    const [w, h, d] = it.size;
    const grp = new THREE.Group(); grp.position.set(it.pos[0], it.pos[1], it.pos[2]);
    if (it.kind === 'generator') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.8, d), new THREE.MeshStandardMaterial({ color: '#4f5a3c', roughness: 0.6, metalness: 0.3 }));
      body.position.y = h * 0.4; grp.add(body);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, w * 0.8, 12), new THREE.MeshStandardMaterial({ color: '#7d2a1e', roughness: 0.5 }));
      tank.rotation.z = Math.PI / 2; tank.position.y = h * 0.95; grp.add(tank);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#000' }));
      lamp.position.set(w / 2 + 0.05, h * 0.6, 0); grp.add(lamp);
      world.generatorLamp = lamp;
      world.generatorBody = body;
    } else if (it.kind === 'bridge_console') {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#3d4448', roughness: 0.5 }));
      c.position.y = h / 2; grp.add(c);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, 0.35), new THREE.MeshStandardMaterial({ color: '#0a0f0a', emissive: '#000' }));
      scr.position.set(0, h * 0.85, d / 2 + 0.01); grp.add(scr);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), new THREE.MeshStandardMaterial({ color: '#b02a1a' }));
      lever.position.set(w * 0.3, h + 0.15, 0); grp.add(lever);
      world.consoleScreen = scr; world.consoleLever = lever;
    } else if (it.kind === 'elevator') {
      const door = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#6c6f70', metalness: 0.4, roughness: 0.5 }));
      door.position.y = h / 2; grp.add(door);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#000' }));
      light.position.set(w / 2 + 0.3, 2.2, 0.3); grp.add(light);
      world.elevatorLight = light;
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

  // 탈출구 표지판
  for (const e of map.extracts) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), new THREE.MeshStandardMaterial({ color: '#333' }));
    post.position.set(e.pos[0] + e.radius * 0.6, 1.2, e.pos[1]); scene.add(post);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: textSprite(e.name), side: THREE.DoubleSide }));
    sign.position.set(e.pos[0] + e.radius * 0.6, 2.3, e.pos[1]); sign.rotation.y = Math.PI / 2; scene.add(sign);
  }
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
    // 물결
    const p = water.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) p.setZ(i, Math.sin(t * 1.3 + p.getY(i) * 0.15 + p.getX(i) * 0.3) * 0.04);
    p.needsUpdate = true;
    // 그림자 카메라가 플레이어를 따라감
    sun.position.set(playerPos[0] + 80, 140, playerPos[2] + 40);
    sun.target.position.set(playerPos[0], 0, playerPos[2]);
  };
  return world;
}
