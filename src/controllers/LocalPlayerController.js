import * as THREE from 'three';

export class LocalPlayerController {
  constructor(canvas, onPauseRequest) {
    this.canvas = canvas;
    this.onPauseRequest = onPauseRequest;
    this.sensitivity = 1.0;

    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.fireHeld = false;
    this.chargeHeld = false;
    this.isDragging = false;
    this.active = false;

    this._edge = {
      jumpPressed: false,
      dashPressed: false,
      firePressed: false,
      fireReleased: false,
      chargePressed: false,
      chargeReleased: false,
      skill1Pressed: false,
      skill1Released: false,
      barrierPressed: false,
      reloadPressed: false,
      toggleDummyPressed: false,
      trainingResetPressed: false,
      spectatePrevPressed: false,
      spectateNextPressed: false,
    };

    this._bindEvents();
  }

  setLook(yaw, pitch = 0) {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  clearInputState() {
    this.keys.clear();
    this.fireHeld = false;
    this.chargeHeld = false;
    this.isDragging = false;
    for (const k of Object.keys(this._edge)) {
      this._edge[k] = false;
    }
  }

  setActive(flag) {
    this.active = flag;
    if (!flag) {
      this.clearInputState();
    }
  }

  requestPointerLock() {
    try {
      const res = this.canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch (_) {}
  }

  _bindEvents() {
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.clearInputState());

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;

      if (e.code === 'Escape') {
        if (this.onPauseRequest) this.onPauseRequest();
        return;
      }

      if (!this.keys.has(e.code)) {
        if (e.code === 'Space') this._edge.jumpPressed = true;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this._edge.dashPressed = true;
        if (e.code === 'KeyE') this._edge.skill1Pressed = true;
        if (e.code === 'KeyQ') this._edge.barrierPressed = true;
      if (e.code === 'KeyR') this._edge.reloadPressed = true;
        if (e.code === 'KeyI') this._edge.toggleDummyPressed = true;
        if (e.code === 'KeyO') this._edge.trainingResetPressed = true;
        if (e.code === 'KeyA' || e.code === 'ArrowLeft') this._edge.spectatePrevPressed = true;
        if (e.code === 'KeyD' || e.code === 'ArrowRight') this._edge.spectateNextPressed = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      if (this.active && e.code === 'KeyE' && this.keys.has('KeyE')) {
        this._edge.skill1Released = true;
      }
      this.keys.delete(e.code);
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (document.pointerLockElement !== this.canvas) {
        this.requestPointerLock();
      }
      this.isDragging = true;

      if (e.button === 0) {
        if (!this.fireHeld) this._edge.firePressed = true;
        this.fireHeld = true;
      } else if (e.button === 2) {
        if (!this.chargeHeld) this._edge.chargePressed = true;
        this.chargeHeld = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      this.isDragging = false;
      if (e.button === 0) {
        if (this.active && this.fireHeld) this._edge.fireReleased = true;
        this.fireHeld = false;
      }
      if (e.button === 2) {
        if (this.active && this.chargeHeld) this._edge.chargeReleased = true;
        this.chargeHeld = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && !this.isDragging) return;

      const scale = 0.0021 * this.sensitivity;
      this.yaw -= e.movementX * scale;
      this.pitch -= e.movementY * scale;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.46, Math.PI * 0.46);
    });
  }

  sampleCommand() {
    const moveForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const moveRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const slide = this.keys.has('KeyC') || this.keys.has('ControlLeft');
    const barrierHeld = this.keys.has('KeyQ');

    const cmd = {
      moveForward,
      moveRight,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.keys.has('Space'),
      jumpPressed: this._edge.jumpPressed,
      dashPressed: this._edge.dashPressed,
      slide,
      fireHeld: this.fireHeld,
      firePressed: this._edge.firePressed,
      fireReleased: this._edge.fireReleased,
      chargeHeld: this.chargeHeld,
      chargePressed: this._edge.chargePressed,
      chargeReleased: this._edge.chargeReleased,
      skill1Pressed: this._edge.skill1Pressed,
      skill1Held: this.keys.has('KeyE'),
      skill1Released: this._edge.skill1Released,
      barrierHeld,
      barrierPressed: this._edge.barrierPressed,
      reloadPressed: this._edge.reloadPressed,
      toggleDummyPressed: this._edge.toggleDummyPressed,
      trainingResetPressed: this._edge.trainingResetPressed,
      spectatePrevPressed: this._edge.spectatePrevPressed,
      spectateNextPressed: this._edge.spectateNextPressed,
    };

    this._edge.jumpPressed = false;
    this._edge.dashPressed = false;
    this._edge.firePressed = false;
    this._edge.fireReleased = false;
    this._edge.chargePressed = false;
    this._edge.chargeReleased = false;
    this._edge.skill1Pressed = false;
    this._edge.skill1Released = false;
    this._edge.barrierPressed = false;
    this._edge.reloadPressed = false;
    this._edge.toggleDummyPressed = false;
    this._edge.trainingResetPressed = false;
    this._edge.spectatePrevPressed = false;
    this._edge.spectateNextPressed = false;

    return cmd;
  }
}
