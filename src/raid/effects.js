// 연출: 총구 화염, 예광, 탄착 먼지, 피, 수류탄·연막탄, 화면 흔들림(트라우마 방식).
import * as THREE from 'three';
import { playUI, playImpact } from '../core/audio.js';
import { rand } from '../core/rng.js';

export class Effects {
  constructor(raid) {
    this.raid = raid; this.scene = raid.scene;
    this.items = [];
    this.trauma = 0; this.shakeOffset = [0, 0, 0];
    this.flash = new THREE.PointLight('#ffb35a', 0, 9, 2); this.scene.add(this.flash);
    this.flashT = 0;
    this.puffGeo = new THREE.SphereGeometry(0.08, 6, 4);
    this.tracerMat = new THREE.LineBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.6 });
    this.grenades = [];
    this.shakeScale = raid.settings.shake ?? 1;
  }
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }
  muzzleFlash(pos, enemy = false) {
    this.flash.position.copy(pos); this.flash.intensity = enemy ? 6 : 10; this.flashT = 0.05;
    const s = new THREE.Mesh(new THREE.SphereGeometry(enemy ? 0.08 : 0.05, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffd080', transparent: true, opacity: 0.9 }));
    s.position.copy(pos); this.add(s, 0.05);
  }
  tracer(a, b) {
    if (Math.random() > 0.5) return;
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]);
    const l = new THREE.Line(g, this.tracerMat.clone()); this.add(l, 0.06, (o, f) => { o.material.opacity = 0.6 * (1 - f); });
  }
  /** 날아가는 예광 꼬리(투사체 탄을 따라간다) */
  streak() {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const l = new THREE.Line(g, this.tracerMat.clone()); l.frustumCulled = false; l.visible = false;
    this.scene.add(l);
    return l;
  }
  setStreak(l, head, tail, done) {
    if (done) { this.scene.remove(l); l.geometry.dispose(); l.material.dispose(); return; }
    const a = l.geometry.attributes.position;
    a.setXYZ(0, head[0], head[1], head[2]); a.setXYZ(1, tail[0], tail[1], tail[2]); a.needsUpdate = true;
    l.visible = true;
  }
  impact(p, normal, mat) {
    const col = mat === 'blood' ? '#5a0f0a' : mat === 'water' ? '#8fa6a0' : '#8a8270';
    for (let i = 0; i < (mat === 'blood' ? 6 : 4); i++) {
      const m = new THREE.Mesh(this.puffGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8 }));
      m.position.set(p[0], p[1], p[2]);
      const v = new THREE.Vector3(normal[0] + rand(-0.6, 0.6), normal[1] + rand(-0.2, 0.8), normal[2] + rand(-0.6, 0.6)).multiplyScalar(rand(0.6, 1.8));
      this.add(m, 0.35, (o, f, dt) => { o.position.addScaledVector(v, dt); v.y -= 4 * dt; o.material.opacity = 0.8 * (1 - f); o.scale.setScalar(1 + f * 1.5); });
    }
    if (mat !== 'blood') playImpact(p, mat === 'metal' || mat === 'container' || mat === 'rust' ? 'metal' : 'concrete');
  }
  add(obj, life, fn) { this.scene.add(obj); this.items.push({ obj, life, t: 0, fn }); }

  /** opts.smoke = 연막탄(1.6초 뒤 연기, 폭발 피해 없음) */
  throwGrenade(from, target, thrower, opts = {}) {
    const g = new THREE.Mesh(opts.smoke ? new THREE.CylinderGeometry(0.03, 0.03, 0.13, 8) : new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({ color: opts.smoke ? '#6d7560' : '#3a4030' }));
    g.position.set(...from);
    const dx = target[0] - from[0], dz = target[2] - from[2], d = Math.hypot(dx, dz);
    const t = Math.max(0.8, d / 14);
    const vel = new THREE.Vector3(dx / t, (target[1] + 0.5 - from[1]) / t + 0.5 * 18 * t * 0.5, dz / t);
    this.scene.add(g);
    playUI('grenadePin', from);
    this.grenades.push({ mesh: g, vel, fuse: opts.smoke ? 1.6 : 3.2, thrower, smoke: !!opts.smoke });
    if (!opts.smoke) this.raid.hud.subtitle('"수류탄!"');
  }
  updateGrenades(dt) {
    const col = this.raid.col;
    for (const gr of this.grenades) {
      gr.fuse -= dt;
      const p = gr.mesh.position;
      gr.vel.y -= 18 * dt;
      const next = p.clone().addScaledVector(gr.vel, dt);
      const dir = next.clone().sub(p); const len = dir.length();
      if (len > 0) {
        const hit = col.raycast([p.x, p.y, p.z], [dir.x / len, dir.y / len, dir.z / len], len);
        if (hit) { const n = hit.normal; const v = gr.vel; const dot = v.x * n[0] + v.y * n[1] + v.z * n[2]; v.x -= 1.6 * dot * n[0]; v.y -= 1.6 * dot * n[1]; v.z -= 1.6 * dot * n[2]; v.multiplyScalar(0.45); playUI('bounce', [p.x, p.y, p.z]); }
        else p.copy(next);
      }
      const gy = col.groundAt(p.x, p.z) + 0.06;
      if (p.y < gy) { p.y = gy; if (gr.vel.y < 0) { gr.vel.y *= -0.3; gr.vel.x *= 0.6; gr.vel.z *= 0.6; } }
      if (gr.fuse <= 0) {
        if (gr.smoke) this.raid.popSmoke([p.x, p.y, p.z]); else this.raid.explode([p.x, p.y, p.z], gr.thrower);
        this.scene.remove(gr.mesh);
      }
    }
    this.grenades = this.grenades.filter((g) => g.fuse > 0);
  }
  /** 연막 구름: 부드러운 회색 덩어리 여러 개가 2초 동안 부풀고, 끝 4초 동안 옅어진다. 밤엔 안개처럼 어둡게 보인다 */
  smokeCloud(p, radius, seconds) {
    if (!this.smokeTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      this.smokeTex = new THREE.CanvasTexture(c);
    }
    const n = 22;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), d = rand(0, radius * 0.75), h = rand(0.3, Math.min(3.2, radius * 0.55));
      const off = [Math.cos(a) * d, h, Math.sin(a) * d];
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: '#8f938d', transparent: true, opacity: 0, depthWrite: false }));
      sp.position.set(p[0], p[1] + 0.3, p[2]);
      const size = rand(radius * 0.7, radius * 1.1), delay = rand(0, 0.8), drift = rand(-0.15, 0.15);
      this.add(sp, seconds, (o, f) => {
        const t = f * seconds - delay;
        if (t < 0) return;
        const grow = Math.min(1, t / 2);
        o.position.set(p[0] + off[0] * grow + drift * t, p[1] + 0.3 + off[1] * grow + t * 0.02, p[2] + off[2] * grow);
        o.scale.setScalar(size * (0.3 + 0.7 * grow) * (1 + t * 0.006));
        const left = seconds - f * seconds;
        o.material.opacity = 0.85 * grow * Math.min(1, left / 4);
      });
    }
  }
  explosion(p) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffb060', transparent: true, opacity: 0.9 }));
    s.position.set(...p); this.add(s, 0.4, (o, f) => { o.scale.setScalar(1 + f * 4); o.material.opacity = 0.9 * (1 - f); o.material.color.lerp(new THREE.Color('#444'), f); });
    this.flash.position.set(...p); this.flash.intensity = 40; this.flashT = 0.15;
  }

  update(dt, camera) {
    for (const it of this.items) {
      it.t += dt;
      it.fn?.(it.obj, Math.min(1, it.t / it.life), dt);
      if (it.t >= it.life) { this.scene.remove(it.obj); it.obj.geometry?.dispose(); }
    }
    this.items = this.items.filter((i) => i.t < i.life);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; }
    this.updateGrenades(dt);
    // 트라우마 흔들림: 세기 = trauma², 시간이 지나면 줄어든다
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const s = this.trauma * this.trauma * this.shakeScale, t = performance.now() / 1000;
    this.shakeOffset = [s * 0.03 * Math.sin(t * 37), s * 0.03 * Math.sin(t * 43 + 1), s * 0.04 * Math.sin(t * 29 + 2)];
  }
}
