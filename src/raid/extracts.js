// 탈출구 표시: 바닥 선이나 큰 글자 대신 사물·빛·소리로 "여기서 나간다"를 알린다.
// 공통 규칙: 초록 = 지금 탈출 가능, 빨강 = 조건이 안 맞음.
//  - 서쪽 검문소: 반쯤 열린 바리케이드 + 시동 걸린 군용 트럭(전조등·배기 연기·공회전 소리). 짐칸 뒤가 탈출 위치
//  - 철도 터널: 선로가 터널로 사라지고, 입구에서 초록 신호 플레어가 탄다(멀리서 보이는 초록 연기) + 초록 신호등
//  - 화물 엘리베이터: 전기 없으면 희미한 빨간 경고등·닫힌 문. 발전기를 돌리면 초록 회전 경광등·모터 소리·문 열림
//  - 부두 보트: 선외기 공회전 소리 + 초록 랜턴
import * as THREE from 'three';
import { TRUCK, truckRect } from './mapgeom.js';

const GREEN = '#46ff6a';

let glowTex = null, puffTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < 7; i++) {
    const px = 20 + Math.random() * 24, py = 20 + Math.random() * 24, r = 12 + Math.random() * 10;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }
  puffTex = new THREE.CanvasTexture(c);
  return puffTex;
}

/** 빛 번짐(가산 혼합 스프라이트). far=true 면 안개를 무시해서 멀리서도 보인다 */
function glow(color, size, far = false) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: !far }));
  s.scale.set(size, size, 1);
  return s;
}

/** 연기: 아래에서 계속 피어올라 퍼지며 옅어지는 스프라이트 묶음 */
class Smoke {
  constructor(scene, { pos, color = '#9a9a96', endColor = null, rate = 4, life = 4, rise = 1, spread = 0.3, size = [0.4, 2], opacity = 0.5, drift = [0.3, 0] }) {
    Object.assign(this, { pos, rate, life, rise, spread, size, opacity, drift });
    this.c0 = new THREE.Color(color); this.c1 = new THREE.Color(endColor || color);
    this.parts = [];
    const n = Math.ceil(rate * life) + 2;
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: this.c0.clone(), transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false; scene.add(sp);
      this.parts.push({ sp, age: life + 1, vx: 0, vz: 0, rot: 0 });
    }
    this.acc = Math.random();
  }
  update(dt) {
    this.acc += dt * this.rate;
    for (const p of this.parts) {
      if (p.age >= this.life && this.acc >= 1) {
        this.acc -= 1;
        p.age = 0; p.sp.visible = true;
        p.sp.position.set(this.pos[0] + (Math.random() - 0.5) * this.spread, this.pos[1], this.pos[2] + (Math.random() - 0.5) * this.spread);
        p.vx = (Math.random() - 0.5) * this.spread; p.vz = (Math.random() - 0.5) * this.spread;
        p.sp.material.rotation = Math.random() * 6; p.rot = (Math.random() - 0.5) * 0.4;
      }
      if (p.age >= this.life) { p.sp.visible = false; continue; }
      p.age += dt;
      const k = Math.min(1, p.age / this.life);
      const sp = p.sp;
      sp.position.x += (p.vx + this.drift[0] * k) * dt;
      sp.position.z += (p.vz + this.drift[1] * k) * dt;
      sp.position.y += this.rise * (1 - k * 0.5) * dt;
      sp.material.rotation += p.rot * dt;
      const s = this.size[0] + (this.size[1] - this.size[0]) * Math.sqrt(k);
      sp.scale.set(s, s, 1);
      sp.material.opacity = this.opacity * Math.min(1, p.age / 0.4) * (1 - k);
      sp.material.color.copy(this.c0).lerp(this.c1, k);
    }
  }
}

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
function box(grp, mat, x0, y0, z0, x1, y1, z1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = m.receiveShadow = true; grp.add(m);
  return m;
}

// ---------------------------------------------------------------- 군용 트럭
function buildTruck(scene, e, map, fx, sounds) {
  const m = e.marker, L = TRUCK.length, W = TRUCK.width / 2;
  const g = new THREE.Group();
  g.position.set(m.front[0], 0, m.front[1]);
  g.rotation.y = Math.atan2(-m.dir[1], m.dir[0]); // 지역 +x = 앞에서 뒤쪽
  scene.add(g);
  const olive = std('#4b5235', { roughness: 0.7, metalness: 0.2 }), dark = std('#1d1f1c', { roughness: 0.9 }), canvas = std('#5e5f45', { roughness: 1, side: THREE.DoubleSide });
  // 바퀴
  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.4, 14); wheelGeo.rotateX(Math.PI / 2);
  for (const x of [1.3, 5.3, 6.6]) for (const z of [-W + 0.2, W - 0.2]) { const w = new THREE.Mesh(wheelGeo, dark); w.position.set(x, 0.52, z); w.castShadow = true; g.add(w); }
  box(g, dark, 0.2, 0.55, -W + 0.3, L - 0.1, 0.95, W - 0.3); // 차대
  box(g, olive, 0, 0.95, -W + 0.15, 1.1, 1.75, W - 0.15); // 보닛
  box(g, olive, 1.1, 0.95, -W, 2.7, 2.75, W); // 운전석
  const glass = new THREE.MeshStandardMaterial({ color: '#141a1c', roughness: 0.15, metalness: 0.6 });
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.6), glass); ws.rotation.y = -Math.PI / 2; ws.position.set(1.09, 2.2, 0); g.add(ws);
  for (const z of [-W - 0.01, W + 0.01]) { const sw = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), glass); sw.position.set(1.9, 2.25, z); if (z < 0) sw.rotation.y = Math.PI; g.add(sw); }
  // 짐칸 + 천막(뒤가 열려 있음)
  box(g, olive, 2.9, 1.0, -W, L, 1.25, W);
  for (const z of [-W, W - 0.08]) box(g, olive, 2.9, 1.25, z, L, 1.75, z + 0.08);
  const cov = new THREE.CylinderGeometry(W, W, L - 3.0, 14, 1, true, 0, Math.PI); cov.rotateZ(Math.PI / 2);
  const cover = new THREE.Mesh(cov, canvas); cover.position.set(2.9 + (L - 3.0) / 2 - 0.1, 1.75, 0); cover.castShadow = true; g.add(cover);
  const capGeo = new THREE.CircleGeometry(W, 14, 0, Math.PI); capGeo.rotateY(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, canvas); cap.position.set(2.92, 1.75, 0); g.add(cap);
  // 짐칸 안은 어둡게
  box(g, std('#0e0f0d', { roughness: 1 }), 3.0, 1.26, -W + 0.1, 3.1, 2.9, W - 0.1);
  // 배기관 + 연기
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 8), dark); stack.position.set(2.8, 2.0, W + 0.08); g.add(stack);
  g.updateMatrixWorld(true);
  const exhaust = stack.localToWorld(new THREE.Vector3(0, 1.05, 0));
  fx.push(new Smoke(scene, { pos: exhaust.toArray(), color: '#55534e', endColor: '#a3a39e', rate: 7, life: 3.2, rise: 1.3, spread: 0.25, size: [0.25, 2.2], opacity: 0.45, drift: [0.5, 0.15] }));
  // 전조등(맵 밖 길을 비춘다)
  const hl = new THREE.MeshStandardMaterial({ color: '#fff6dc', emissive: '#fff1c8', emissiveIntensity: 2.5 });
  for (const z of [-0.8, 0.8]) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), hl); d.rotation.y = -Math.PI / 2; d.position.set(-0.01, 1.35, z); g.add(d);
    const gl = glow('#fff0c8', 1.6); gl.position.set(-0.12, 1.35, z); g.add(gl);
  }
  const spot = new THREE.SpotLight('#fff0d0', 70, 55, 0.42, 0.5, 1.2);
  spot.position.set(-0.1, 1.35, 0); g.add(spot); spot.target.position.set(-30, -1, 0); g.add(spot.target);
  // 짐칸 뒤에 매단 초록 등: 여기 올라타면 나간다
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: '#163', emissive: GREEN, emissiveIntensity: 2 }));
  lamp.position.set(L + 0.08, 2.35, W - 0.25); g.add(lamp);
  const lg = glow(GREEN, 0.9); lg.position.copy(lamp.position); g.add(lg);
  const pl = new THREE.PointLight(GREEN, 4, 9, 1.6); pl.position.set(L + 0.6, 2.2, 0); g.add(pl);
  // 엔진 떨림
  let t = 0;
  fx.push({ update(dt) { t += dt; const j = Math.sin(t * 59) * 0.006 + Math.sin(t * 23) * 0.004; cover.position.y = 1.75 + j; pl.intensity = 4 + Math.sin(t * 2) * 0.4; } });
  sounds.push({ kind: 'engine', pos: [exhaust.x, 1.2, exhaust.z], radius: 70, gain: 0.55 });

  // 반쯤 열린 차단기(바리케이드 틈 옆): 노랑·검정 줄무늬 막대가 들려 있다
  const [x0, z0, x1, z1] = truckRect(m);
  const bar = map.cover.filter((c) => c.name === '검문소 바리케이드');
  if (bar.length && m.dir[0] === 1) {
    const bx = bar[0].pts[0][0], postZ = Math.max(z0, z1) + 0.9;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.2, 0.25), std('#3a3a36')); post.position.set(bx - 0.6, 0.6, postZ); scene.add(post);
    const c = document.createElement('canvas'); c.width = 128; c.height = 8;
    const cx = c.getContext('2d'); for (let i = 0; i < 8; i++) { cx.fillStyle = i % 2 ? '#1b1b1b' : '#d8b32a'; cx.fillRect(i * 16, 0, 16, 8); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5.5, 0.1), new THREE.MeshStandardMaterial({ map: tex }));
    // 막대는 세로 텍스처가 되도록 UV 를 돌린다
    const uv = pole.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
    pole.geometry.translate(0, 2.75, 0);
    pole.position.set(bx - 0.6, 1.15, postZ); pole.rotation.x = 0.28; pole.castShadow = true; scene.add(pole);
  }
  void x0; void x1;
  // 맵 밖으로 이어지는 길(담장 틈으로 보인다): 트럭 앞 끝에서 바깥쪽으로
  const ox = -m.dir[0], oz = -m.dir[1], alongX = Math.abs(ox) > 0.5;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? 90 : 160, alongX ? 160 : 90), std('#76735a', { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(m.front[0] + ox * 65, -0.01, m.front[1] + oz * 65); ground.receiveShadow = true; scene.add(ground);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? 110 : 6, alongX ? 6 : 110), std('#4a4945', { roughness: 1 }));
  road.rotation.x = -Math.PI / 2; road.position.set(m.front[0] + ox * 55, 0.012, m.front[1] + oz * 55); road.receiveShadow = true; scene.add(road);
}

// ---------------------------------------------------------------- 철도 터널
// 남쪽(기본) 또는 북쪽(side 'n') 담장에 붙는다. 지역 좌표: 입구 가운데가 원점, +z 가 터널 속(맵 밖)
function buildTunnel(scene, e, map, terrain, fx, sounds) {
  const m = e.marker, [mx, mz] = m.mouth, hw = m.width / 2, H = m.height;
  const sg = m.side === 'n' ? -1 : 1;
  const W = (x, y, z) => [mx + sg * x, y, mz + sg * z];
  const hAt = (x, z) => (terrain ? terrain.height(mx + sg * x, mz + sg * z) : 0);
  const g = new THREE.Group(); g.position.set(mx, 0, mz); if (sg < 0) g.rotation.y = Math.PI; scene.add(g);
  // 선로: 침목 + 레일 + 자갈. 화차 밑 옆 선로에서 터널 속까지
  const depth = 36, z0 = (m.railFrom - mz) * sg, z1 = depth;
  const ballast = new THREE.Mesh(new THREE.PlaneGeometry(3.4, z1 - z0), std('#6e6a62', { roughness: 1 }));
  ballast.rotation.x = -Math.PI / 2; ballast.position.set(0, 0.025, (z0 + z1) / 2); ballast.receiveShadow = true; g.add(ballast);
  const sleeperGeo = new THREE.BoxGeometry(2.5, 0.12, 0.24);
  const nSl = Math.floor((z1 - z0) / 0.75);
  const sleepers = new THREE.InstancedMesh(sleeperGeo, std('#3b3027', { roughness: 1 }), nSl);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < nSl; i++) { const z = z0 + 0.4 + i * 0.75; mtx.makeTranslation(0, hAt(0, z) + 0.06, z); sleepers.setMatrixAt(i, mtx); }
  sleepers.receiveShadow = true; g.add(sleepers);
  const railMat = std('#5b5753', { roughness: 0.35, metalness: 0.8 });
  for (const dx of [-0.72, 0.72]) box(g, railMat, dx - 0.04, 0.12, z0, dx + 0.04, 0.26, z1);
  // 화차 밑을 지나는 옆 선로(강변 맵)
  if (m.sideRail !== false && !m.side) for (const dz of [-0.72, 0.72]) box(g, railMat, -28, 0.12, z0 - 2 + dz - 0.04, 22, 0.26, z0 - 2 + dz + 0.04);

  // 터널 속: 어두운 벽·천장, 끝은 깜깜하다
  const dk = std('#121210', { roughness: 1 });
  box(g, dk, -hw - 0.6, 0, 0, -hw, H + 0.6, z1);
  box(g, dk, hw, 0, 0, hw + 0.6, H + 0.6, z1);
  box(g, dk, -hw - 0.6, H, 0, hw + 0.6, H + 0.6, z1);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(m.width, depth), std('#1c1b18', { roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.02, depth / 2); g.add(floor);
  const end = new THREE.Mesh(new THREE.PlaneGeometry(m.width, H), new THREE.MeshBasicMaterial({ color: '#000' }));
  end.position.set(0, H / 2, z1 - 0.5); end.rotation.y = Math.PI; g.add(end);
  // 터널이 뚫린 언덕(맵 밖): 담장 바깥쪽 반만 있는 둔덕 + 앞면(터널 구멍이 뚫린 절벽)
  const hillMat = std('#6a6e4f', { roughness: 1 });
  const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 10, 0, Math.PI, 0, Math.PI / 2), hillMat);
  hill.scale.set(48, 16, 34); hill.receiveShadow = true; g.add(hill);
  const cliff = new THREE.Shape(); cliff.moveTo(48, -1); cliff.absellipse(0, 0, 48, 16, 0, Math.PI, false); cliff.lineTo(-48, -1); // 구멍이 바닥선에 닿지 않게 땅 밑까지
  const hole = new THREE.Path(); hole.moveTo(-hw, 0); hole.lineTo(-hw, H); hole.lineTo(hw, H); hole.lineTo(hw, 0); hole.lineTo(-hw, 0);
  cliff.holes.push(hole);
  const front = new THREE.Mesh(new THREE.ShapeGeometry(cliff, 24), std('#5f6248', { roughness: 1, side: THREE.DoubleSide }));
  front.position.set(0, 0, 0.05); g.add(front);

  // 초록 신호 플레어: 입구 옆 땅에 꽂혀 타고 있다
  const fl = [hw + 0.9, hAt(hw + 0.9, -3.4), -3.4];
  const fp = W(...fl);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 8), std('#2c2c2a')); stick.position.set(fl[0], fl[1] + 0.17, fl[2]); stick.rotation.z = 0.25; g.add(stick);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#d8ffd8' })); flame.position.set(fl[0] - 0.05, fl[1] + 0.38, fl[2]); g.add(flame);
  const fGlow = glow('#7dff8a', 2.2, true); fGlow.position.copy(flame.position); g.add(fGlow);
  const fLight = new THREE.PointLight('#53ff6e', 22, 30, 1.4); fLight.position.set(fl[0], fl[1] + 0.9, fl[2]); g.add(fLight);
  fx.push(new Smoke(scene, { pos: [fp[0], fp[1] + 0.5, fp[2]], color: '#7ce68c', endColor: '#b9d9bd', rate: 6, life: 13, rise: 2.6, spread: 0.4, size: [0.5, 7], opacity: 0.55, drift: [0.6, -0.25] }));
  let t = 0;
  fx.push({ update(dt) { t += dt; const f = 0.75 + Math.sin(t * 31) * 0.12 + Math.sin(t * 13.7) * 0.1 + Math.random() * 0.08; fLight.intensity = 22 * f; fGlow.scale.setScalar(2.2 * f); } });
  sounds.push({ kind: 'flare', pos: fp, radius: 28, gain: 0.3 });

  // 선로 신호등: 위 초록 켜짐, 아래 빨강 꺼짐
  const sx = -hw - 1.2, sz = -4;
  const sy = hAt(sx, sz);
  box(g, std('#2f3130'), sx - 0.07, sy, sz - 0.07, sx + 0.07, sy + 4.2, sz + 0.07);
  box(g, std('#161716'), sx - 0.25, sy + 3.3, sz - 0.12, sx + 0.25, sy + 4.4, sz + 0.12);
  const on = new THREE.Mesh(new THREE.CircleGeometry(0.13, 12), new THREE.MeshStandardMaterial({ color: '#0f3', emissive: GREEN, emissiveIntensity: 2.5 }));
  on.position.set(sx, sy + 4.1, sz - 0.13); on.rotation.y = Math.PI; g.add(on);
  const off = new THREE.Mesh(new THREE.CircleGeometry(0.13, 12), std('#2a0d0b')); off.position.set(sx, sy + 3.62, sz - 0.13); off.rotation.y = Math.PI; g.add(off);
  const sgl = glow(GREEN, 1.3, true); sgl.position.set(sx, sy + 4.1, sz - 0.2); g.add(sgl);
}

// ---------------------------------------------------------------- 하천 배수관(위성도시 서쪽)
// 담장 밑으로 뚫린 큰 콘크리트 관. 안쪽에 꺾어 둔 초록 화학 발광봉 + 물 흐르는 소리
function buildCulvert(scene, e, fx, sounds) {
  const [x, z] = e.marker.mouth;
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const conc = std('#7d7a72', { roughness: 1 }), dk = std('#0d0d0c', { roughness: 1 });
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 14, 20, 1, true), std('#55534d', { roughness: 1, side: THREE.DoubleSide }));
  pipe.rotation.z = Math.PI / 2; pipe.position.set(-7, 1.2, 0); g.add(pipe);
  const endCap = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20), new THREE.MeshBasicMaterial({ color: '#000' })); endCap.rotation.y = Math.PI / 2; endCap.position.set(-13.5, 1.2, 0); g.add(endCap);
  box(g, conc, -0.6, 0, -4, 0.4, 3.6, -1.7); box(g, conc, -0.6, 0, 1.7, 0.4, 3.6, 4); box(g, conc, -0.6, 2.8, -1.7, 0.4, 3.6, 1.7);
  box(g, dk, -14, -0.1, -1.4, 0, 0.05, 1.4);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6), new THREE.MeshBasicMaterial({ color: '#9dff9a' }));
  stick.position.set(-1.6, 0.12, 0.4); stick.rotation.z = Math.PI / 2; g.add(stick);
  const gl = glow(GREEN, 1.2); gl.position.set(-1.6, 0.2, 0.4); g.add(gl);
  const pl = new THREE.PointLight(GREEN, 5, 9, 1.5); pl.position.set(-1.4, 0.6, 0.4); g.add(pl);
  sounds.push({ kind: 'water', pos: [x - 2, 0.6, z], radius: 30, gain: 0.35 });
  void fx;
}

// ---------------------------------------------------------------- 옥상 헬기장(위성도시 중앙 타워)
// 바닥 H 표시 + 초록 착륙등 + 무전기 잡음. 엘리베이터로 올라와야 한다
function buildHelipad(scene, e, fx, sounds) {
  const [x, z] = e.marker.at, y = e.marker.y;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const cx = c.getContext('2d');
  cx.fillStyle = '#3d3f3c'; cx.fillRect(0, 0, 256, 256);
  cx.strokeStyle = '#d8c040'; cx.lineWidth = 14; cx.beginPath(); cx.arc(128, 128, 110, 0, 7); cx.stroke();
  cx.fillStyle = '#e8e4d8'; cx.font = 'bold 150px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('H', 128, 136);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(x, y + 0.02, z); pad.receiveShadow = true; scene.add(pad);
  const lamps = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshStandardMaterial({ color: '#163', emissive: GREEN, emissiveIntensity: 1.5 }));
    l.position.set(x + Math.cos(a) * 3.8, y + 0.08, z + Math.sin(a) * 3.8); scene.add(l); lamps.push(l);
  }
  const gl = glow(GREEN, 2.0, true); gl.position.set(x, y + 0.5, z); scene.add(gl);
  // 무전기(바닥에 놓인 상자)
  box(scene, std('#2d3129'), x + 3, y, z - 3.2, x + 3.5, y + 0.3, z - 2.9);
  let t = 0;
  fx.push({ update(dt) { t += dt; lamps.forEach((l, i) => { l.material.emissiveIntensity = 0.6 + 1.6 * Math.max(0, Math.sin(t * 3 - i * 0.8)); }); } });
  sounds.push({ kind: 'radio', pos: [x + 3.2, y + 0.3, z - 3], radius: 14, gain: 0.25 });
}

// ---------------------------------------------------------------- 화물 엘리베이터
function buildElevator(scene, e, map, fx, sounds, state) {
  const it = map.interactables.find((i) => i.id === e.marker.panel);
  const [w, h] = it.size;
  const g = new THREE.Group(); g.position.set(it.pos[0], it.pos[1], it.pos[2]); scene.add(g);
  const face = Math.sign(e.pos[1] - it.pos[2]) || 1; // 문이 향하는 쪽(z)
  g.rotation.y = face > 0 ? 0 : Math.PI;
  const frame = std('#3a3e40', { metalness: 0.4, roughness: 0.6 });
  box(g, frame, -w / 2 - 0.25, 0, -0.3, -w / 2, h + 0.6, 0.25);
  box(g, frame, w / 2, 0, -0.3, w / 2 + 0.25, h + 0.6, 0.25);
  // 머리 위 노랑·검정 띠
  const c = document.createElement('canvas'); c.width = 128; c.height = 16;
  const cx = c.getContext('2d'); for (let i = -2; i < 12; i++) { cx.fillStyle = i % 2 ? '#1b1b1b' : '#c9a227'; cx.beginPath(); cx.moveTo(i * 14, 16); cx.lineTo(i * 14 + 14, 16); cx.lineTo(i * 14 + 22, 0); cx.lineTo(i * 14 + 8, 0); cx.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  box(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), -w / 2 - 0.25, h, -0.3, w / 2 + 0.25, h + 0.6, 0.25);
  // 칸 안(문 뒤)
  const cab = std('#4a4d4c', { roughness: 0.7, metalness: 0.3 });
  box(g, cab, -w / 2, 0, -1.25, w / 2, h, -1.15);
  box(g, cab, -w / 2, 0, -1.25, -w / 2 + 0.05, h, -0.2);
  box(g, cab, w / 2 - 0.05, 0, -1.25, w / 2, h, -0.2);
  const ceilMat = new THREE.MeshStandardMaterial({ color: '#555', emissive: '#000' });
  box(g, ceilMat, -w / 2 + 0.4, h - 0.08, -1.0, w / 2 - 0.4, h - 0.02, -0.5);
  // 위아래로 갈라지는 화물 문
  const doorMat = std('#6c6f70', { metalness: 0.45, roughness: 0.5 });
  const top = box(g, doorMat, -w / 2, h / 2, -0.15, w / 2, h, 0.05);
  const bot = box(g, doorMat, -w / 2, 0, -0.15, w / 2, h / 2, 0.05);
  // 빨간 경고등(전기 없음)
  const red = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.1), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#a01010', emissiveIntensity: 0.6 }));
  red.position.set(w / 2 - 0.2, h + 0.3, 0.3); g.add(red);
  const redGlow = glow('#ff2a1a', 0.7); redGlow.position.set(w / 2 - 0.2, h + 0.3, 0.38); redGlow.material.opacity = 0.5; g.add(redGlow);
  // 초록 회전 경광등(전기 들어오면)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.1, 12), std('#222')); base.position.set(0, h + 0.65, 0); g.add(base);
  const domeMat = new THREE.MeshStandardMaterial({ color: '#1b3a20', emissive: '#000', transparent: true, opacity: 0.85, roughness: 0.2 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); dome.position.set(0, h + 0.7, 0); g.add(dome);
  const beacon = new THREE.SpotLight(GREEN, 0, 22, 0.32, 0.35, 1.3);
  beacon.position.set(0, h + 0.8, 0.05); g.add(beacon); g.add(beacon.target);
  const bGlow = glow(GREEN, 1.1); bGlow.position.set(0, h + 0.78, 0.1); bGlow.visible = false; g.add(bGlow);
  const cabLight = new THREE.PointLight('#e6f0e0', 0, 5, 1.5); cabLight.position.set(0, h - 0.4, -0.7); g.add(cabLight);

  let t = 0, open = 0, onT = 0;
  state.elevator = { open: () => open };
  fx.push({
    update(dt) {
      t += dt;
      if (!state.power) { red.material.emissiveIntensity = 0.45 + 0.2 * Math.sin(t * 1.5); return; }
      onT += dt;
      red.material.emissiveIntensity = 0; redGlow.visible = false;
      domeMat.emissive.set(GREEN); domeMat.emissiveIntensity = 1.2; bGlow.visible = true;
      beacon.intensity = 40;
      const a = t * 4.2; // 초당 0.67바퀴
      beacon.target.position.set(Math.sin(a) * 3, h + 0.2, Math.cos(a) * 3);
      bGlow.material.opacity = 0.55 + 0.45 * Math.max(0, Math.cos(a));
      if (onT > 2.5 && open < 1) {
        open = Math.min(1, open + dt / 4);
        const k = open * open * (3 - 2 * open);
        top.position.y = h * 0.75 + k * (h / 2 - 0.05);
        bot.position.y = h * 0.25 - k * (h / 2);
        if (open >= 1) bot.visible = false;
      }
      ceilMat.emissive.set('#dfe8d8'); cabLight.intensity = 3;
    },
  });
  sounds.push({ kind: 'lift', pos: [it.pos[0], 2, it.pos[2]], radius: 35, gain: 0.25, needsPower: true, boost: () => (open > 0 && open < 1 ? 2.2 : 1) });
}

// ---------------------------------------------------------------- 부두 보트
function buildBoat(scene, e, fx, sounds) {
  const [x, z] = e.marker.at;
  const g = new THREE.Group(); g.position.set(x, 0.1, z); scene.add(g);
  const hull = std('#5a5f56', { roughness: 0.7, metalness: 0.2 });
  box(g, hull, -1.0, -0.2, -2.4, 1.0, 0.55, 2.0);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.0, 1.4, 4, 1), hull); bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.5); bow.position.set(0, 0.17, -3.05); g.add(bow);
  box(g, std('#2a2c28'), -0.85, 0.3, -2.2, 0.85, 0.36, 1.85); // 바닥
  const motor = box(g, std('#1d1e1c'), -0.25, 0.3, 2.0, 0.25, 1.05, 2.45);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), std('#333')); mast.position.set(0.7, 1.1, 1.7); g.add(mast);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: '#163', emissive: GREEN, emissiveIntensity: 2 }));
  lamp.position.set(0.7, 1.75, 1.7); g.add(lamp);
  const lg = glow(GREEN, 1.0); lg.position.copy(lamp.position); g.add(lg);
  g.updateMatrixWorld(true);
  const mp = motor.localToWorld(new THREE.Vector3(0, 0.4, 0.2));
  fx.push(new Smoke(scene, { pos: mp.toArray(), color: '#6a6a66', endColor: '#b0b0ac', rate: 4, life: 2.2, rise: 0.8, spread: 0.2, size: [0.2, 1.2], opacity: 0.3, drift: [0.4, 0] }));
  let t = 0;
  fx.push({ update(dt) { t += dt; g.position.y = 0.1 + Math.sin(t * 1.3) * 0.05; g.rotation.z = Math.sin(t * 0.9) * 0.03; g.rotation.x = Math.sin(t * 1.1 + 1) * 0.015; } });
  sounds.push({ kind: 'outboard', pos: [mp.x, 0.8, mp.z], radius: 45, gain: 0.4 });
}

/**
 * 탈출구 표시를 모두 만든다.
 * 돌려주는 값: { update(dt), setPower(on), sounds: [{kind,pos,radius,gain,needsPower?,boost?}], panels: Set(엘리베이터가 쓰는 상호작용 id) }
 */
export function buildExtracts(scene, map, terrain) {
  const fx = [], sounds = [], state = { power: false }, panels = new Set();
  for (const e of map.extracts) {
    const k = e.marker?.kind;
    if (k === 'truck') buildTruck(scene, e, map, fx, sounds);
    else if (k === 'tunnel') buildTunnel(scene, e, map, terrain, fx, sounds);
    else if (k === 'elevator') { buildElevator(scene, e, map, fx, sounds, state); panels.add(e.marker.panel); }
    else if (k === 'boat') buildBoat(scene, e, fx, sounds);
    else if (k === 'culvert') buildCulvert(scene, e, fx, sounds);
    else if (k === 'helipad') buildHelipad(scene, e, fx, sounds);
  }
  return {
    sounds, panels, state,
    setPower(on) { state.power = on; },
    update(dt) { for (const f of fx) f.update(dt); },
  };
}
