// 키보드·마우스 입력. 프레임마다 '이번에 눌림'(pressed)과 '누르고 있음'(down)을 구분한다.
export class Input {
  constructor(el) {
    this.el = el;
    this.down = new Set(); this.pressed = new Set(); this.released = new Set();
    this.mouseDX = 0; this.mouseDY = 0;
    this.locked = false; this.enabled = true;
    this.lastPress = {};
    this.doubleTap = new Set();
    addEventListener('keydown', (e) => {
      if (e.repeat) { if (this.enabled && e.code === 'Tab') e.preventDefault(); return; }
      if (['Tab', 'Space', 'AltLeft', 'KeyF'].includes(e.code)) e.preventDefault();
      const now = performance.now();
      if (now - (this.lastPress[e.code] || 0) < 320) this.doubleTap.add(e.code);
      this.lastPress[e.code] = now;
      this.down.add(e.code); this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.released.add(e.code); });
    addEventListener('mousedown', (e) => {
      const k = 'Mouse' + e.button;
      this.down.add(k); this.pressed.add(k);
    });
    addEventListener('mouseup', (e) => { const k = 'Mouse' + e.button; this.down.delete(k); this.released.add(k); });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
    addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.el; });
    addEventListener('blur', () => this.down.clear());
  }
  lock() { if (!this.locked) this.el.requestPointerLock?.(); }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  isDown(k) { return this.down.has(k); }
  wasPressed(k) { return this.pressed.has(k); }
  wasDouble(k) { return this.doubleTap.has(k); }
  endFrame() { this.pressed.clear(); this.released.clear(); this.doubleTap.clear(); this.mouseDX = 0; this.mouseDY = 0; }
}
