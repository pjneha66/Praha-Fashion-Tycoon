import * as THREE from 'three';
import type { Vec3 } from './body.ts';

export interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
  fold?: number;
  backExtend?: number;
}

export interface LoftOptions {
  segments?: number;
  startAngle?: number;
  endAngle?: number;
  fold?: number;
  foldCount?: number;
  phase?: number;
}

export function loftGeometry(
  rings: LoftRing[],
  options: LoftOptions = {},
): THREE.BufferGeometry {
  if (rings.length < 2) return new THREE.BufferGeometry();
  const segments = Math.max(3, options.segments ?? 28);
  const startAngle = options.startAngle ?? 0;
  const endAngle = options.endAngle ?? Math.PI * 2;
  const arc = endAngle - startAngle;
  const fullCircle = Math.abs(arc - Math.PI * 2) < 1e-4;
  const columns = segments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const minY = rings[0]!.y;
  const maxY = rings[rings.length - 1]!.y;
  const ySpan = Math.max(1e-5, maxY - minY);
  const foldCount = options.foldCount ?? 12;

  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i]!;
    const fold = ring.fold ?? options.fold ?? 0;
    for (let j = 0; j <= segments; j++) {
      const columnAngle = fullCircle && j === segments ? 0 : (j / segments) * arc + startAngle;
      const theta = columnAngle;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const foldScale = fold ? 1 + fold * Math.sin(theta * foldCount + ring.y * 5.5 + (options.phase ?? 0)) : 1;
      const x = (ring.cx ?? 0) + sin * ring.rx * foldScale;
      let z = (ring.cz ?? 0) + cos * ring.rz * foldScale;
      if (ring.backExtend) {
        const backWeight = Math.pow(Math.max(0, -cos), 2.2);
        z -= ring.backExtend * backWeight;
      }
      positions.push(x, ring.y, z);
      uvs.push(fullCircle ? j / segments : (j / segments), (ring.y - minY) / ySpan);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * columns + j;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export interface LimbOptions {
  segments?: number;
  rings?: number;
  bulge?: number;
  widthScale?: number;
  depthScale?: number;
  fold?: number;
  foldCount?: number;
  flatEnds?: boolean;
}

export function limbGeometry(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radiusStart: number,
  radiusEnd: number,
  options: LimbOptions = {},
): THREE.BufferGeometry {
  const segments = Math.max(4, options.segments ?? 16);
  const ringCount = Math.max(2, options.rings ?? 4);
  const axis = end.clone().sub(start);
  const length = axis.length();
  if (length < 1e-5) return new THREE.BufferGeometry();
  axis.normalize();
  const reference = Math.abs(axis.z) < 0.92 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const basisU = new THREE.Vector3().crossVectors(axis, reference).normalize();
  const basisV = new THREE.Vector3().crossVectors(axis, basisU).normalize();
  const columns = segments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const foldCount = options.foldCount ?? 6;

  for (let i = 0; i < ringCount; i++) {
    const t = i / (ringCount - 1);
    const center = start.clone().addScaledVector(axis, length * t);
    const interpolated = radiusStart + (radiusEnd - radiusStart) * t;
    const bulge = options.bulge ? 1 + options.bulge * Math.sin(Math.PI * t) : 1;
    for (let j = 0; j <= segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const fold = options.fold ? 1 + options.fold * Math.sin(theta * foldCount + t * 4.5) : 1;
      const rx = interpolated * bulge * fold * (options.widthScale ?? 1);
      const rz = interpolated * bulge * fold * (options.depthScale ?? 1);
      const offsetU = basisU.clone().multiplyScalar(Math.cos(theta) * rx);
      const offsetV = basisV.clone().multiplyScalar(Math.sin(theta) * rz);
      const point = center.clone().add(offsetU).add(offsetV);
      positions.push(point.x, point.y, point.z);
      uvs.push(j / segments, t);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * columns + j;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function pointOnSegment(start: Vec3, end: Vec3, t: number): THREE.Vector3 {
  return new THREE.Vector3(
    start.x + (end.x - start.x) * t,
    start.y + (end.y - start.y) * t,
    start.z + (end.z - start.z) * t,
  );
}

export function polylineGeometry(points: THREE.Vector3[], radius: number, closed = false): THREE.BufferGeometry {
  if (points.length < 2) return new THREE.BufferGeometry();
  const curve = points.length === 2
    ? new THREE.LineCurve3(points[0]!, points[1]!)
    : new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  const segments = Math.max(closed ? 24 : 10, Math.round(curve.getLength() * 70));
  return new THREE.TubeGeometry(curve, Math.min(64, segments), Math.max(0.0012, radius), 7, closed);
}

export function ellipsePoints(
  rx: number,
  rz: number,
  y: number,
  startAngle: number,
  endAngle: number,
  count: number,
  cx = 0,
  cz = 0,
): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= count; i++) {
    const theta = startAngle + ((endAngle - startAngle) * i) / count;
    points.push(new THREE.Vector3(cx + Math.sin(theta) * rx, y, cz + Math.cos(theta) * rz));
  }
  return points;
}

export interface RibbonOptions {
  segments?: number;
  offset?: number;
  normalOffset?: number;
  widthProfile?: (t: number) => number;
}

export function ribbonGeometry(
  pathPoints: THREE.Vector3[],
  width: number,
  normal: THREE.Vector3,
  options: RibbonOptions = {},
): THREE.BufferGeometry {
  if (pathPoints.length < 2) return new THREE.BufferGeometry();
  const segments = options.segments ?? 28;
  const curve = new THREE.CatmullRomCurve3(pathPoints, false, 'centripetal');
  const fixedNormal = normal.clone().normalize();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const columns = 2;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    let side = new THREE.Vector3().crossVectors(fixedNormal, tangent);
    if (side.lengthSq() < 1e-5) side = new THREE.Vector3(1, 0, 0);
    side.normalize();
    const profile = options.widthProfile ? options.widthProfile(t) : 1;
    const halfWidth = (width * profile) / 2;
    const shifted = center
      .clone()
      .addScaledVector(side, options.offset ?? 0)
      .addScaledVector(fixedNormal, options.normalOffset ?? 0);
    const left = shifted.clone().addScaledVector(side, -halfWidth);
    const right = shifted.clone().addScaledVector(side, halfWidth);
    positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
    uvs.push(0, t, 1, t);
    if (i < segments) {
      const a = i * columns;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function extrudePolygon(
  points: Array<[number, number]>,
  depth: number,
  bevel = true,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel,
    bevelSize: Math.min(0.0035, depth * 0.3),
    bevelThickness: Math.min(0.0025, depth * 0.22),
    bevelSegments: 2,
    curveSegments: 6,
  });
  geometry.computeVertexNormals();
  return geometry;
}

export function latheGeometry(
  profile: Array<{ r: number; y: number }>,
  segments = 40,
  scaleZ = 1,
): THREE.BufferGeometry {
  if (profile.length < 2) return new THREE.BufferGeometry();
  const points = profile.map((entry) => new THREE.Vector2(Math.max(0.01, entry.r), entry.y));
  const geometry = new THREE.LatheGeometry(points, segments);
  if (scaleZ !== 1) geometry.scale(1, 1, scaleZ);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function transformGeometry(
  geometry: THREE.BufferGeometry,
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  );
  geometry.applyMatrix4(matrix);
  geometry.computeVertexNormals();
  return geometry;
}

export function deformNeckline(
  geometry: THREE.BufferGeometry,
  neckline: string,
  shoulderY: number,
  topY: number,
  neckRx: number,
  neckRz: number,
  radiusAt?: (y: number) => { rx: number; rz: number },
): void {
  const attribute = geometry.getAttribute('position');
  if (!attribute) return;
  const startBlend = shoulderY - 0.075;
  for (let i = 0; i < attribute.count; i++) {
    const y = attribute.getY(i);
    if (y <= startBlend) continue;
    const x = attribute.getX(i);
    const z = attribute.getZ(i);
    const atTopRing = Math.abs(y - topY) < 1e-4;
    const ring = radiusAt && !atTopRing ? radiusAt(y) : null;
    const baseRx = ring ? ring.rx : neckRx;
    const baseRz = ring ? ring.rz : neckRz;
    const theta = Math.atan2(x / Math.max(baseRx, 0.02), z / Math.max(baseRz, 0.02));
    const heightWeight = THREE.MathUtils.smoothstep(y, startBlend, topY);
    const front = Math.max(0, Math.cos(theta));
    const back = Math.max(0, -Math.cos(theta));
    let drop = 0;
    if (neckline === 'v-neck') {
      drop = 0.088 * Math.pow(front, 2.7) * heightWeight + 0.025 * Math.pow(back, 1.8) * heightWeight;
    } else if (neckline === 'scoop') {
      drop = 0.058 * Math.pow(front, 1.15) * heightWeight + 0.03 * Math.pow(back, 1.2) * heightWeight;
    } else if (neckline === 'sweetheart') {
      const lobes = 0.5 + 0.5 * Math.cos(theta * 2.6);
      drop = (0.046 + 0.02 * lobes) * Math.pow(front, 1.4) * heightWeight + 0.018 * back * heightWeight;
    } else if (neckline === 'boat') {
      drop = 0.016 * (front + back) * heightWeight;
    } else if (neckline === 'crew' || neckline === 'collared') {
      drop = 0.012 * Math.pow(front, 2) * heightWeight;
    }
    if (drop > 0) {
      const nextY = y - drop;
      const target = radiusAt ? radiusAt(nextY) : null;
      if (target) {
        // Reposition the lowered vertex onto the garment surface so the neckline
        // opens cleanly instead of collapsing inside the body. The top ring starts
        // at the neck radius, so blend it outward continuously.
        if (atTopRing) {
          const blend = THREE.MathUtils.smoothstep(drop, 0, 0.03);
          const rxNew = THREE.MathUtils.lerp(neckRx, target.rx, blend);
          const rzNew = THREE.MathUtils.lerp(neckRz, target.rz, blend);
          attribute.setXYZ(i, Math.sin(theta) * rxNew, nextY, Math.cos(theta) * rzNew);
        } else {
          attribute.setXYZ(i, Math.sin(theta) * target.rx, nextY, Math.cos(theta) * target.rz);
        }
      } else {
        attribute.setY(i, nextY);
      }
    }
  }
  attribute.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

export function frontSurfaceZ(rx: number, rz: number, x: number): number {
  const ratio = rx > 1e-5 ? Math.max(-0.999, Math.min(0.999, x / rx)) : 0;
  return rz * Math.sqrt(Math.max(0, 1 - ratio * ratio));
}

export function smoothstepValue(value: number, min: number, max: number): number {
  if (max <= min) return value >= max ? 1 : 0;
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

export function countGeometry(geometry: THREE.BufferGeometry): { vertices: number; triangles: number } {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  return {
    vertices: position ? position.count : 0,
    triangles: index ? Math.floor(index.count / 3) : position ? Math.floor(position.count / 3) : 0,
  };
}

/**
 * Builds a smooth parametric panel from a grid of points (rows x columns).
 * Used for collars, lapels, draped panels, pocket flaps and sculpted garment pieces.
 */
export function gridGeometry(rows: THREE.Vector3[][], options: { flip?: boolean; uvScale?: [number, number] } = {}): THREE.BufferGeometry {
  if (rows.length < 2 || !rows[0] || rows[0].length < 2) return new THREE.BufferGeometry();
  const columns = rows[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const flip = options.flip ?? false;
  const uScale = options.uvScale?.[0] ?? 1;
  const vScale = options.uvScale?.[1] ?? 1;
  for (let row = 0; row < rows.length; row++) {
    const current = rows[row]!;
    for (let column = 0; column < columns; column++) {
      const point = current[Math.min(column, current.length - 1)]!;
      positions.push(point.x, point.y, point.z);
      uvs.push((column / (columns - 1)) * uScale, (row / (rows.length - 1)) * vScale);
    }
  }
  for (let row = 0; row < rows.length - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      if (flip) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Adds gentle cloth-wave displacement along radial directions to a shell geometry. */
export function rippleShell(
  geometry: THREE.BufferGeometry,
  amplitude: number,
  options: { frequencyY?: number; frequencyTheta?: number; phase?: number; mask?: (point: THREE.Vector3) => number } = {},
): void {
  const position = geometry.getAttribute('position');
  if (!position || amplitude === 0) return;
  const frequencyY = options.frequencyY ?? 24;
  const frequencyTheta = options.frequencyTheta ?? 7;
  const phase = options.phase ?? 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radius = Math.hypot(x, z);
    if (radius < 1e-5) continue;
    const theta = Math.atan2(x, z);
    const mask = options.mask ? options.mask(new THREE.Vector3(x, y, z)) : 1;
    const wave = Math.sin(y * frequencyY + theta * frequencyTheta + phase) * 0.65
      + Math.sin(y * frequencyY * 1.7 - theta * (frequencyTheta + 2) + phase * 0.7) * 0.35;
    const delta = amplitude * wave * mask;
    position.setXYZ(i, x + (x / radius) * delta, y, z + (z / radius) * delta);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}
