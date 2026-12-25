import * as THREE from 'three';

/**
 * Lightweight position-based (Verlet) cloth for draped garment panels.
 * Based on the Jakobsen Verlet integration + relaxation approach (GDC 2001
 * "Advanced Character Physics"): particles keep their previous position,
 * distance constraints are relaxed iteratively and body capsules push
 * particles out so drapes, pallus, dupattas and veils never sink into the avatar.
 */

export interface ClothConfig {
  rows: number;
  cols: number;
  pinRows?: number;
  gravity?: number;
  damping?: number;
  iterations?: number;
  wind?: number;
  thickness?: number;
}

export interface ClothCapsule {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

interface Constraint {
  a: number;
  b: number;
  rest: number;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export class ClothPanel {
  readonly mesh: THREE.Mesh;
  readonly anchor: string;
  readonly anchorOffset: THREE.Vector3;
  readonly rows: number;
  readonly cols: number;
  readonly pinRows: number;
  private readonly gravity: number;
  private readonly damping: number;
  private readonly iterations: number;
  private readonly wind: number;
  private readonly thickness: number;
  private readonly positions: Float32Array;
  private readonly previous: Float32Array;
  private readonly rest: Float32Array;
  private readonly constraints: Constraint[] = [];
  private readonly attribute: THREE.BufferAttribute;
  private readonly count: number;
  private readonly pinned: Uint8Array;

  constructor(
    mesh: THREE.Mesh,
    anchor: string,
    anchorOffset: THREE.Vector3,
    config: ClothConfig,
  ) {
    this.mesh = mesh;
    this.anchor = anchor;
    this.anchorOffset = anchorOffset.clone();
    this.rows = Math.max(2, Math.floor(config.rows));
    this.cols = Math.max(2, Math.floor(config.cols));
    this.pinRows = clamp(Math.floor(config.pinRows ?? 1), 1, this.rows - 1);
    this.gravity = config.gravity ?? 6.2;
    this.damping = config.damping ?? 0.978;
    this.iterations = config.iterations ?? 5;
    this.wind = config.wind ?? 0.32;
    this.thickness = config.thickness ?? 0.012;
    const attribute = mesh.geometry.getAttribute('position');
    if (!attribute) throw new Error('ClothPanel requires a position attribute');
    this.attribute = attribute as THREE.BufferAttribute;
    this.count = attribute.count;
    this.positions = new Float32Array(this.count * 3);
    this.previous = new Float32Array(this.count * 3);
    this.rest = new Float32Array(this.count * 3);
    this.pinned = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const x = this.attribute.getX(i);
      const y = this.attribute.getY(i);
      const z = this.attribute.getZ(i);
      this.rest[i * 3] = x;
      this.rest[i * 3 + 1] = y;
      this.rest[i * 3 + 2] = z;
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z;
      this.previous[i * 3] = x;
      this.previous[i * 3 + 1] = y;
      this.previous[i * 3 + 2] = z;
      if (i < this.pinRows * this.cols) this.pinned[i] = 1;
    }
    this.buildConstraints();
    mesh.frustumCulled = false;
  }

  private restDistance(a: number, b: number): number {
    const dx = this.rest[a * 3]! - this.rest[b * 3]!;
    const dy = this.rest[a * 3 + 1]! - this.rest[b * 3 + 1]!;
    const dz = this.rest[a * 3 + 2]! - this.rest[b * 3 + 2]!;
    return Math.hypot(dx, dy, dz);
  }

  private addConstraint(a: number, b: number, slack = 1): void {
    if (a < 0 || b < 0 || a >= this.count || b >= this.count) return;
    const rest = this.restDistance(a, b);
    if (rest < 1e-4 || rest > 1.2) return;
    this.constraints.push({ a, b, rest: rest * slack });
  }

  private buildConstraints(): void {
    const { rows, cols } = this;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c + 1 < cols) this.addConstraint(i, i + 1);
        if (r + 1 < rows) this.addConstraint(i, i + cols);
        if (r + 1 < rows && c + 1 < cols) this.addConstraint(i, i + cols + 1, 1.04);
        if (r + 1 < rows && c - 1 >= 0) this.addConstraint(i, i + cols - 1, 1.04);
        if (c + 2 < cols) this.addConstraint(i, i + 2, 1.02);
        if (r + 2 < rows) this.addConstraint(i, i + cols * 2, 1.02);
      }
    }
  }

  reset(): void {
    this.positions.set(this.rest);
    this.previous.set(this.rest);
    this.writeGeometry();
  }

  private writeGeometry(): void {
    const array = this.attribute.array as Float32Array;
    for (let i = 0; i < this.count * 3; i++) array[i] = this.positions[i]!;
    this.attribute.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  private collide(capsules: ClothCapsule[], nx: number, ny: number, nz: number, px: number, py: number, pz: number): void {
    for (let k = 0; k < capsules.length; k++) {
      const capsule = capsules[k]!;
      const ax = capsule.a.x;
      const ay = capsule.a.y;
      const az = capsule.a.z;
      const bx = capsule.b.x - ax;
      const by = capsule.b.y - ay;
      const bz = capsule.b.z - az;
      const lenSq = bx * bx + by * by + bz * bz;
      let t = 0;
      if (lenSq > 1e-6) t = clamp(((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / lenSq, 0, 1);
      const cx = ax + bx * t;
      const cy = ay + by * t;
      const cz = az + bz * t;
      let dx = px - cx;
      let dy = py - cy;
      let dz = pz - cz;
      const minDist = capsule.radius + this.thickness;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= minDist * minDist) continue;
      let dist = Math.sqrt(distSq);
      if (dist < 1e-5) {
        dx = 0;
        dy = 0;
        dz = 1;
        dist = 1;
      }
      px = cx + (dx / dist) * minDist;
      py = cy + (dy / dist) * minDist;
      pz = cz + (dz / dist) * minDist;
    }
    this.positions[nx] = px;
    this.positions[ny] = py;
    this.positions[nz] = pz;
  }

  step(
    dt: number,
    jointRelRig: THREE.Matrix4,
    jointRelRigInverse: THREE.Matrix4,
    capsules: ClothCapsule[],
    time: number,
  ): void {
    const step = clamp(dt, 0.001, 0.033);
    const dt2 = step * step;
    const { rows, cols, positions, previous, rest, pinned } = this;
    const pinCount = Math.min(this.count, this.pinRows * cols);
    // Pin the attached edge to the skeleton while it moves
    for (let i = 0; i < pinCount; i++) {
      const x = rest[i * 3]! - this.anchorOffset.x;
      const y = rest[i * 3 + 1]! - this.anchorOffset.y;
      const z = rest[i * 3 + 2]! - this.anchorOffset.z;
      const e = jointRelRig.elements;
      const px = e[0] * x + e[4] * y + e[8] * z + e[12];
      const py = e[1] * x + e[5] * y + e[9] * z + e[13];
      const pz = e[2] * x + e[6] * y + e[10] * z + e[14];
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
      previous[i * 3] = px;
      previous[i * 3 + 1] = py;
      previous[i * 3 + 2] = pz;
    }
    // Verlet integration with gravity and soft moving wind (stronger towards the hem)
    const windX = (Math.sin(time * 1.7) * 0.55 + Math.sin(time * 0.83 + 1.2) * 0.35) * this.wind;
    const windZ = Math.cos(time * 1.25 + 0.4) * 0.22 * this.wind;
    for (let r = 0; r < rows; r++) {
      const depth = r / Math.max(1, rows - 1);
      const sway = r < this.pinRows ? 0 : 0.35 + depth * 0.65;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (pinned[i]) continue;
        const nx = i * 3;
        const px = positions[nx]!;
        const py = positions[nx + 1]!;
        const pz = positions[nx + 2]!;
        let vx = (px - previous[nx]!) * this.damping;
        let vy = (py - previous[nx + 1]!) * this.damping;
        let vz = (pz - previous[nx + 2]!) * this.damping;
        const speed = Math.hypot(vx, vy, vz);
        const maxSpeed = 0.09;
        if (speed > maxSpeed) {
          const k = maxSpeed / speed;
          vx *= k;
          vy *= k;
          vz *= k;
        }
        previous[nx] = px;
        previous[nx + 1] = py;
        previous[nx + 2] = pz;
        positions[nx] = px + vx + windX * sway * dt2 * 12;
        positions[nx + 1] = py + vy - this.gravity * dt2;
        positions[nx + 2] = pz + vz + windZ * sway * dt2 * 12;
      }
    }
    // Relax distance constraints; alternate collision projection
    for (let iter = 0; iter < this.iterations; iter++) {
      for (let k = 0; k < this.constraints.length; k++) {
        const constraint = this.constraints[k]!;
        const a = constraint.a;
        const b = constraint.b;
        const ax = a * 3;
        const bx = b * 3;
        let dx = positions[bx]! - positions[ax]!;
        let dy = positions[bx + 1]! - positions[ax + 1]!;
        let dz = positions[bx + 2]! - positions[ax + 2]!;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-6) continue;
        const diff = (len - constraint.rest) / len;
        const aPinned = pinned[a] === 1;
        const bPinned = pinned[b] === 1;
        if (aPinned && bPinned) continue;
        if (aPinned) {
          positions[bx] = positions[bx]! - dx * diff;
          positions[bx + 1] = positions[bx + 1]! - dy * diff;
          positions[bx + 2] = positions[bx + 2]! - dz * diff;
        } else if (bPinned) {
          positions[ax] = positions[ax]! + dx * diff;
          positions[ax + 1] = positions[ax + 1]! + dy * diff;
          positions[ax + 2] = positions[ax + 2]! + dz * diff;
        } else {
          dx *= diff * 0.5;
          dy *= diff * 0.5;
          dz *= diff * 0.5;
          positions[ax] = positions[ax]! + dx;
          positions[ax + 1] = positions[ax + 1]! + dy;
          positions[ax + 2] = positions[ax + 2]! + dz;
          positions[bx] = positions[bx]! - dx;
          positions[bx + 1] = positions[bx + 1]! - dy;
          positions[bx + 2] = positions[bx + 2]! - dz;
        }
      }
      if (iter % 2 === 1 || iter === this.iterations - 1) {
        for (let i = pinCount; i < this.count; i++) {
          this.collide(capsules, i * 3, i * 3 + 1, i * 3 + 2, positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
        }
      }
    }
    // Map simulated rig-space particles back into the mesh's local space
    const inv = jointRelRigInverse.elements;
    const ox = this.anchorOffset.x;
    const oy = this.anchorOffset.y;
    const oz = this.anchorOffset.z;
    const out = this.attribute.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const x = positions[i * 3]!;
      const y = positions[i * 3 + 1]!;
      const z = positions[i * 3 + 2]!;
      out[i * 3] = inv[0] * x + inv[4] * y + inv[8] * z + inv[12] + ox;
      out[i * 3 + 1] = inv[1] * x + inv[5] * y + inv[9] * z + inv[13] + oy;
      out[i * 3 + 2] = inv[2] * x + inv[6] * y + inv[10] * z + inv[14] + oz;
    }
    this.attribute.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}
