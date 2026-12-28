import { tr } from './i18n.js';
import { loadAlong } from './load.js';
// Draws the AR layer on top of the camera frame: faint full skeleton, the
// working limb, the green "ghost" target limb, a motion arc, an angle badge,
// a hold-timer ring and the optional joint load heatmap.
//
// Colour families are kept apart so features don't get mixed up:
//   form feedback = cool (grey, blue, cyan, green; purple for a form fault)
//   joint load    = warm (yellow, orange, red)

export const COLORS = {
  good: '#2fbf71',
  move: '#3b82f6',
  near: '#22b8cf',
  idle: '#94a3b8',
  fault: '#9b5de5',
  ghost: '#2fbf71',
  arc: '#3b8fd9',
  bone: 'rgba(255,255,255,0.55)',
  ink: '#1f2a37',
};

const CONNECTIONS = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];

const vis = (p, min = 0.35) => p && p.v >= min;

function line(ctx, a, b, color, width, dash = null) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

export function drawSkeleton(ctx, pts, s) {
  for (const [i, j] of CONNECTIONS) {
    if (vis(pts[i]) && vis(pts[j])) line(ctx, pts[i], pts[j], COLORS.bone, 3 * s);
  }
  ctx.fillStyle = COLORS.bone;
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    if (!vis(pts[i])) continue;
    ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, 4 * s, 0, Math.PI * 2); ctx.fill();
  }
}

function drawGhost(ctx, ghost, s, good) {
  if (!ghost) return;
  // Optional horizontal guide line (e.g. "lower your hips to here").
  if (ghost.guideY != null) {
    const x0 = ghost.dot.x - 140 * s, x1 = ghost.dot.x + 140 * s;
    line(ctx, { x: x0, y: ghost.guideY }, { x: x1, y: ghost.guideY }, 'rgba(255,255,255,0.8)', 8 * s, [2 * s, 14 * s]);
    line(ctx, { x: x0, y: ghost.guideY }, { x: x1, y: ghost.guideY }, COLORS.ghost, 5 * s, [2 * s, 14 * s]);
  }
  for (const [a, b] of ghost.lines) {
    line(ctx, a, b, 'rgba(255,255,255,0.85)', 14 * s, [1, 22 * s]);
    line(ctx, a, b, COLORS.ghost, 10 * s, [1, 22 * s]);
  }
  // Target dot
  ctx.save();
  ctx.fillStyle = good ? COLORS.good : 'rgba(47,191,113,0.25)';
  ctx.strokeStyle = COLORS.ghost;
  ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.arc(ghost.dot.x, ghost.dot.y, 16 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawArc(ctx, arc, s) {
  if (!arc) return;
  const { center, from, to } = arc;
  const r = Math.hypot(from.x - center.x, from.y - center.y) + 34 * s;
  const a1 = Math.atan2(from.y - center.y, from.x - center.x);
  let a2 = Math.atan2(to.y - center.y, to.x - center.x);
  let d = a2 - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) < 0.12) return;
  a2 = a1 + d;
  ctx.save();
  ctx.strokeStyle = COLORS.arc;
  ctx.lineWidth = 6 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(center.x, center.y, r, a1, a2, d < 0);
  ctx.stroke();
  // Arrow head at the end of the arc
  const tip = { x: center.x + r * Math.cos(a2), y: center.y + r * Math.sin(a2) };
  const tangent = a2 + (d < 0 ? -Math.PI / 2 : Math.PI / 2);
  const hl = 18 * s;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - hl * Math.cos(tangent - 0.5), tip.y - hl * Math.sin(tangent - 0.5));
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - hl * Math.cos(tangent + 0.5), tip.y - hl * Math.sin(tangent + 0.5));
  ctx.stroke();
  ctx.restore();
}

function drawWorking(ctx, segments, color, joint, s) {
  for (const [a, b] of segments) {
    if (!a || !b) continue;
    line(ctx, a, b, 'rgba(255,255,255,0.9)', 16 * s);
    line(ctx, a, b, color, 11 * s);
  }
  // Joint marker, like the square on the knee in the storyboard
  if (joint) {
    const r = 13 * s;
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.roundRect(joint.x - r, joint.y - r, 2 * r, 2 * r, 4 * s);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function drawBadge(ctx, at, metric, target, tone, s, w, h, unit = '°') {
  const text = `${Math.round(metric)}${unit}`;
  const sub = tr(unit === '%' ? 'target {t}%' : 'target {t}°', { t: target });
  ctx.save();
  ctx.font = `700 ${30 * s}px system-ui, sans-serif`;
  const tw = Math.max(ctx.measureText(text).width, (ctx.font = `500 ${15 * s}px system-ui, sans-serif`, ctx.measureText(sub).width));
  const bw = tw + 28 * s, bh = 64 * s;
  let x = at.x - bw - 30 * s, y = at.y - bh - 30 * s;
  x = Math.max(8, Math.min(w - bw - 8, x));
  y = Math.max(8, Math.min(h - bh - 8, y));
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.strokeStyle = tone;
  ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 12 * s); ctx.fill(); ctx.stroke();
  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 ${30 * s}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(text, x + 14 * s, y + 6 * s);
  ctx.fillStyle = '#4b5563';
  ctx.font = `500 ${15 * s}px system-ui, sans-serif`;
  ctx.fillText(sub, x + 14 * s, y + 40 * s);
  ctx.restore();
}

function drawHoldRing(ctx, at, progress, s) {
  if (progress <= 0) return;
  const r = 30 * s;
  ctx.save();
  ctx.lineWidth = 8 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = COLORS.good;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(at.x, at.y, r, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2); ctx.stroke();
  ctx.restore();
}

// Load colours: dark = little, then yellow, orange, red = full scale.
const HEAT = [[0, 71, 85, 105], [0.25, 250, 204, 21], [0.6, 249, 115, 22], [1, 220, 38, 38]];
export function heatColor(share, alpha = 1) {
  const v = Math.max(0, Math.min(1, share));
  const i = Math.max(1, HEAT.findIndex(([at]) => v <= at));
  const [a, b] = [HEAT[i - 1], HEAT[i]];
  const t = (v - a[0]) / (b[0] - a[0]);
  return `rgba(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)).join(',')},${alpha})`;
}

const BODY = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];

/** Heatmap: load varies smoothly along each limb and glows at the joints. */
function drawLoads(ctx, pts, loads, s) {
  for (const [i, j] of BODY) if (vis(pts[i]) && vis(pts[j])) line(ctx, pts[i], pts[j], 'rgba(71,85,105,0.55)', 22 * s);
  const STEPS = 16;
  for (const limb of loads.limbs) {
    const a = pts[limb.a], b = pts[limb.b];
    if (!vis(a) || !vis(b)) continue;
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    for (let k = 0; k <= STEPS; k++) g.addColorStop(k / STEPS, heatColor(loadAlong(limb, k / STEPS)));
    line(ctx, a, b, g, 22 * s);
  }
  for (const j of loads.joints) {
    const p = pts[j.at];
    if (!vis(p)) continue;
    const share = Math.min(1, j.share), r = (26 + 62 * share) * s;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, heatColor(share, 0.95));
    g.addColorStop(0.45, heatColor(share, 0.6));
    g.addColorStop(1, heatColor(share, 0));
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

/**
 * o = { pts, w, h, working: [[a,b],...], joint, ghost, arc, good, near, metric, target, hold, showSkeleton }
 * fault = form fault (purple), good = at target (green), near = almost there (cyan),
 * idle = resting (grey), otherwise moving (blue).
 * loads = result of jointLoads(): draws the heatmap, with the form colour as its rim.
 */
export function drawOverlay(ctx, o) {
  const s = o.w / 1280;
  if (o.showSkeleton) drawSkeleton(ctx, o.pts, s);
  if (!o.working) return;
  drawGhost(ctx, o.ghost, s, o.good);
  if (!o.good) drawArc(ctx, o.arc, s);
  const tone = o.fault ? COLORS.fault : o.good ? COLORS.good : o.near ? COLORS.near : o.idle ? COLORS.idle : COLORS.move;
  if (o.loads) {
    for (const [a, b] of o.working) line(ctx, a, b, tone, 32 * s);
    for (const [a, b] of o.working) line(ctx, a, b, heatColor(0), 22 * s);
    drawLoads(ctx, o.pts, o.loads, s);
  } else {
    drawWorking(ctx, o.working, tone, o.joint, s);
  }
  if (o.ghost) drawHoldRing(ctx, o.ghost.dot, o.hold, s);
  if (o.joint && Number.isFinite(o.metric)) drawBadge(ctx, o.joint, o.metric, o.target, tone, s, o.w, o.h, o.unit);
}

/**
 * Set-up check: footprints where the feet should be (green when in place,
 * cyan while moving there) and an arrow from the current foot position.
 */
export function drawFootprints(ctx, { foot, from, ok, progress = 0, w }) {
  if (!foot) return;
  const s = w / 1280;
  const color = ok ? COLORS.good : COLORS.near;
  const footShape = (cx, cy) => {
    ctx.beginPath(); ctx.ellipse(cx, cy, 13 * s, 26 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const tx = cx - 10 * s + i * 5 * s;
      const ty = cy - 32 * s + Math.abs(i - 1) * 2.5 * s;
      ctx.beginPath(); ctx.arc(tx, ty, (i === 0 ? 4 : 3) * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  };
  const gy = foot.y + 6 * s;
  ctx.save();
  // Dashed landing ring
  ctx.setLineDash([8 * s, 8 * s]);
  ctx.lineWidth = 4 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.ellipse(foot.x, gy, 70 * s, 22 * s, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 * s;
  ctx.beginPath(); ctx.ellipse(foot.x, gy, 70 * s, 22 * s, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Two footprints, slightly apart
  ctx.fillStyle = ok ? 'rgba(47,191,113,0.75)' : 'rgba(34,184,207,0.7)';
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2 * s;
  footShape(foot.x - 20 * s, gy - 16 * s);
  footShape(foot.x + 20 * s, gy - 10 * s);
  // Fill ring while holding still in the right spot
  if (ok && progress > 0) {
    ctx.strokeStyle = COLORS.good;
    ctx.lineWidth = 7 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(foot.x, gy, 70 * s, 22 * s, 0, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
  }
  // Arrow from where the foot is to where it should go
  if (from && Math.hypot(from.x - foot.x, from.y - foot.y) > 20 * s) {
    const ang = Math.atan2(foot.y - from.y, foot.x - from.x);
    const end = { x: foot.x - Math.cos(ang) * 75 * s, y: foot.y - Math.sin(ang) * 30 * s };
    ctx.strokeStyle = COLORS.arc;
    ctx.lineWidth = 6 * s;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    const hl = 18 * s;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y); ctx.lineTo(end.x - hl * Math.cos(ang - 0.5), end.y - hl * Math.sin(ang - 0.5));
    ctx.moveTo(end.x, end.y); ctx.lineTo(end.x - hl * Math.cos(ang + 0.5), end.y - hl * Math.sin(ang + 0.5));
    ctx.stroke();
  }
  ctx.restore();
}
