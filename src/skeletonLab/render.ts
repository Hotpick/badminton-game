import { racketHeadDistance, standingSkeleton, type Point3 } from './model';
import { shortsFaces, waistbandHeight } from './shorts';
import type { ShuttlePose } from './shuttle';

export type Camera = { yaw: number; pitch: number };
type Projected = { x: number; y: number; depth: number };

export function drawSkeleton(
  ctx: CanvasRenderingContext2D, width: number, height: number, camera: Camera, shuttle: ShuttlePose | null,
  overhead: boolean,
): void {
  const scale = Math.min(height / (overhead ? 3.86 : 2.45), width / 2.5);
  const centerY = overhead ? 1.65 : standingSkeleton.height / 2;
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);
  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);

  function project([x, y, z]: Point3): Projected {
    const horizontal = x * cosYaw - z * sinYaw;
    const forward = x * sinYaw + z * cosYaw;
    const up = y - centerY;
    return {
      x: width / 2 + horizontal * scale,
      y: height / 2 - (up * cosPitch - forward * sinPitch) * scale,
      depth: up * sinPitch + forward * cosPitch,
    };
  }

  function line(from: Projected, to: Projected, color: string, thickness: number): void {
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }

  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, '#f8fafc');
  background.addColorStop(1, '#eaf0f6');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = 'round';

  // A 25 cm grid gives the feet a readable ground plane during orbit.
  for (let index = -4; index <= 4; index++) {
    const offset = index / 4;
    const color = index === 0 ? '#a8bbce' : '#cad6e2';
    line(project([offset, 0, -1]), project([offset, 0, 1]), color, 1);
    line(project([-1, 0, offset]), project([1, 0, offset]), color, 1);
  }

  const elements: { depth: number; draw: () => void }[] = [];

  for (const { points, color } of shortsFaces()) {
    const face = points.map(project);
    const area = face.reduce((sum, point, index) => {
      const next = face[(index + 1) % face.length];
      return sum + point.x * next.y - point.y * next.x;
    }, 0);
    if (area >= 0) continue;
    elements.push({
      depth: face.reduce((sum, point) => sum + point.depth, 0) / face.length,
      draw() {
        ctx.beginPath();
        ctx.moveTo(face[0].x, face[0].y);
        for (const point of face.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        // Cover subpixel cracks along the shared panel edges.
        ctx.strokeStyle = color;
        ctx.lineWidth = 0.65;
        ctx.stroke();
      },
    });
  }

  const { grip, axis, across } = standingSkeleton.racket;
  const headCenter = racketHeadDistance;
  const headLength = 0.119;
  const headWidth = 0.097;
  function racketPoint(along: number, acrossHead = 0): Projected {
    return project([
      grip[0] + axis[0] * along + across[0] * acrossHead,
      grip[1] + axis[1] * along + across[1] * acrossHead,
      grip[2] + axis[2] * along + across[2] * acrossHead,
    ]);
  }

  // Split the handle so fingers can pass in front of individual grip sections.
  for (let index = 0; index < 8; index++) {
    const from = racketPoint(-0.095 + index * 0.02);
    const to = racketPoint(-0.075 + index * 0.02);
    elements.push({
      depth: (from.depth + to.depth) / 2,
      draw: () => line(from, to, index % 2 ? '#58483f' : '#6a5648', Math.max(2, scale * 0.025)),
    });
  }
  const shaftBase = racketPoint(0.065);
  const shaftTip = racketPoint(headCenter - headLength);
  elements.push({
    depth: (shaftBase.depth + shaftTip.depth) / 2,
    draw: () => line(shaftBase, shaftTip, '#a8472a', Math.max(1.3, scale * 0.009)),
  });
  elements.push({
    depth: racketPoint(headCenter).depth,
    draw() {
      ctx.beginPath();
      for (let index = 0; index <= 48; index++) {
        const angle = index * Math.PI / 24;
        const point = racketPoint(headCenter + Math.cos(angle) * headLength, Math.sin(angle) * headWidth);
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fillStyle = '#fff5e8a8';
      ctx.fill();
      ctx.strokeStyle = '#a8472a';
      ctx.lineWidth = Math.max(1.5, scale * 0.012);
      ctx.stroke();

      const string = '#986a54';
      const thickness = Math.max(0.5, scale * 0.0025);
      for (let index = -4; index <= 4; index++) {
        const offset = index / 5;
        const span = Math.sqrt(1 - offset ** 2);
        line(racketPoint(headCenter - headLength * span, headWidth * offset),
          racketPoint(headCenter + headLength * span, headWidth * offset), string, thickness);
        line(racketPoint(headCenter + headLength * offset, -headWidth * span),
          racketPoint(headCenter + headLength * offset, headWidth * span), string, thickness);
      }
    },
  });

  if (shuttle) {
    const [x, y, z] = shuttle.corkTip;
    const [, dy, dz] = shuttle.tailDirection;
    function skirtPoint(along: number, radius: number, angle: number): Projected {
      const vertical = radius * Math.sin(angle);
      return project([x + radius * Math.cos(angle), y + dy * along + dz * vertical, z + dz * along - dy * vertical]);
    }

    const cork = skirtPoint(0.012, 0, 0);
    const feathers = Array.from({ length: 10 }, (_, index) => {
      const angle = index * Math.PI / 5;
      return { collar: skirtPoint(0.023, 0.011, angle), rim: skirtPoint(0.082, 0.03, angle) };
    });
    for (const [index, { collar, rim }] of feathers.entries()) {
      const next = feathers[(index + 1) % feathers.length];
      elements.push({
        depth: (collar.depth + rim.depth + next.collar.depth + next.rim.depth) / 4,
        draw() {
          ctx.globalAlpha = shuttle.opacity;
          ctx.beginPath();
          ctx.moveTo(collar.x, collar.y);
          ctx.lineTo(rim.x, rim.y);
          ctx.lineTo(next.rim.x, next.rim.y);
          ctx.lineTo(next.collar.x, next.collar.y);
          ctx.closePath();
          ctx.fillStyle = index % 2 ? '#f5f8ee' : '#e5eee0';
          ctx.fill();
          ctx.strokeStyle = '#456758';
          ctx.lineWidth = Math.max(0.55, scale * 0.0028);
          ctx.stroke();
          ctx.globalAlpha = 1;
        },
      });
    }
    elements.push({
      depth: cork.depth,
      draw() {
        ctx.globalAlpha = shuttle.opacity;
        ctx.beginPath();
        ctx.arc(cork.x, cork.y, scale * 0.012, 0, Math.PI * 2);
        ctx.fillStyle = '#f1d8a4';
        ctx.fill();
        ctx.strokeStyle = '#38594c';
        ctx.lineWidth = Math.max(0.8, scale * 0.004);
        ctx.stroke();
        ctx.globalAlpha = 1;
      },
    });
  }

  for (const bone of standingSkeleton.bones) {
    if (bone.from.id === 'pelvis' && bone.to.id !== 'waist') continue;
    let start = bone.from.position;
    if (bone.to.id === 'waist') {
      // Only the part of the spine above the waistband is exposed.
      const [x, y, z] = start;
      const [wx, wy, wz] = bone.to.position;
      const t = waistbandHeight / (wy - y);
      start = [x + (wx - x) * t, y + waistbandHeight, z + (wz - z) * t];
    }
    const from = project(start);
    const to = project(bone.to.position);
    const thickness = bone.fine ? Math.max(0.7, scale * 0.0055) : Math.max(2.5, scale * 0.021);
    elements.push({
      depth: (from.depth + to.depth) / 2,
      draw() {
        line(from, to, '#234a70', thickness);
        if (!bone.fine) line(from, to, '#7b9fbb', thickness * 0.28);
      },
    });
  }

  function drawEllipsoid(point: Projected, radii: Point3): void {
    // Orthographic ellipsoid outline from the covariance of its projected axes.
    const rx2 = radii[0] ** 2;
    const ry2 = radii[1] ** 2;
    const rz2 = radii[2] ** 2;
    const xx = rx2 * cosYaw ** 2 + rz2 * sinYaw ** 2;
    const yy = ry2 * cosPitch ** 2 + (rx2 * sinYaw ** 2 + rz2 * cosYaw ** 2) * sinPitch ** 2;
    const xy = (rx2 - rz2) * sinYaw * cosYaw * sinPitch;
    const spread = Math.hypot(xx - yy, 2 * xy);
    const angle = Math.atan2(2 * xy, xx - yy) / 2;
    ctx.beginPath();
    ctx.ellipse(point.x, point.y, scale * Math.sqrt((xx + yy + spread) / 2),
      scale * Math.sqrt((xx + yy - spread) / 2), angle, 0, Math.PI * 2);
    ctx.fillStyle = '#e0edf8';
    ctx.fill();
    ctx.strokeStyle = '#234a70';
    ctx.lineWidth = Math.max(1.5, scale * 0.01);
    ctx.stroke();
  }

  function drawHeadCenterline(center: Point3, radii: Point3, depth: number): void {
    let previous: Projected | undefined;
    for (let index = 0; index <= 48; index++) {
      const angle = index * Math.PI / 24;
      const point = project([
        center[0], center[1] + radii[1] * Math.sin(angle), center[2] + radii[2] * Math.cos(angle),
      ]);
      const visible = point.depth - depth > 0.001;
      if (previous && visible) line(previous, point, '#95b3cb', 1);
      previous = visible ? point : undefined;
    }
  }

  for (const joint of standingSkeleton.joints) {
    if (joint.detail === 'tip' || joint.id === 'pelvis' || joint.id === 'leftHip' || joint.id === 'rightHip') continue;
    const point = project(joint.position);
    const { radii } = joint;
    const fine = joint.detail === 'joint';
    const radius = fine ? Math.max(0.8, scale * 0.0044) : Math.max(3, scale * 0.022);
    elements.push({
      depth: point.depth + (radii ? 0.04 : fine ? 0.008 : 0.03),
      draw() {
        if (radii) {
          drawEllipsoid(point, radii);
          if (joint.id === 'head') drawHeadCenterline(joint.position, radii, point.depth);
          return;
        }

        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#f6faff';
        ctx.fill();
        ctx.lineWidth = fine ? Math.max(0.65, scale * 0.003) : Math.max(1.3, scale * 0.009);
        ctx.strokeStyle = '#1b547d';
        ctx.stroke();
      },
    });
  }

  elements.sort((a, b) => a.depth - b.depth).forEach(({ draw }) => draw());
}
