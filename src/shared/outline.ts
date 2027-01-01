/**
 * 書いた線（ストローク）を、太さのある輪郭に変換する。
 * ブラウザと日次処理の両方がこのファイルを使うので、字の見た目は必ず一致する。
 */
import ClipperLib from "clipper-lib";
import type { Point, Stroke } from "./types.ts";

export interface OutlinePoint { x: number; y: number; on: boolean }
export type Contour = OutlinePoint[];

/** フォントの座標系で、マスの上端にあたる高さ */
export const ASCENT = 880;
export const DESCENT = -120;

const SCALE = 64; // Clipperは整数で計算するため拡大する
const TOLERANCE = 1; // 点を間引くときに許すずれ（マスの1辺を1000とした値）

function dedupe(points: Point[]): Point[] {
  return points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
}

/** 手ぶれと整数化のガタつきを、角を2回なめして取る（始点と終点は動かさない） */
function smooth(points: Point[]): Point[] {
  let pts = points;
  for (let round = 0; round < 2 && pts.length > 2; round++) {
    const next: Point[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      if (i > 0) next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
      if (i < pts.length - 2) next.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

/** 形がほとんど変わらない点を間引く（Ramer-Douglas-Peucker法）。点が多いと輪郭化がとても遅くなるため */
function simplify(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const ranges: [number, number][] = [[0, points.length - 1]];
  for (let range = ranges.pop(); range; range = ranges.pop()) {
    const [from, to] = range, [ax, ay] = points[from], dx = points[to][0] - ax, dy = points[to][1] - ay;
    const len2 = dx * dx + dy * dy;
    let far = TOLERANCE, at = -1;
    for (let i = from + 1; i < to; i++) {
      const px = points[i][0] - ax, py = points[i][1] - ay;
      const t = len2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; ranges.push([from, at], [at, to]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** 折れ線を、角は角のまま、なめらかな所は2次曲線の制御点にする */
function toCurve(poly: { X: number; Y: number }[]): Contour {
  const n = poly.length;
  const contour: Contour = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
    const ux = b.X - a.X, uy = b.Y - a.Y, vx = c.X - b.X, vy = c.Y - b.Y;
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    const shift = (Math.min(lu, lv) / SCALE / 4) * Math.sin(turn);
    contour.push({
      x: Math.round(b.X / SCALE),
      y: Math.round(ASCENT - b.Y / SCALE),
      on: turn > 0.6 || shift > 1.5,
    });
  }
  const cleaned = contour.filter((p, i) => {
    const q = contour[(i + contour.length - 1) % contour.length];
    return p.x !== q.x || p.y !== q.y;
  });
  const start = cleaned.findIndex((p) => p.on);
  if (start > 0) return [...cleaned.slice(start), ...cleaned.slice(0, start)];
  if (start < 0 && cleaned.length > 0) cleaned[0].on = true;
  return cleaned;
}

export function strokesToContours(strokes: Stroke[], width: number): Contour[] {
  const offset = new ClipperLib.ClipperOffset(2, 0.35 * SCALE);
  for (const stroke of strokes) {
    const pts = simplify(smooth(dedupe(stroke)));
    const path = pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
    // 点だけの線（読点や濁点など）は丸い点になる
    if (path.length === 1) path.push({ X: path[0].X + 1, Y: path[0].Y });
    offset.AddPath(path, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  }
  const merged: { X: number; Y: number }[][] = [];
  offset.Execute(merged, (width / 2) * SCALE);
  const cleaned = ClipperLib.Clipper.CleanPolygons(merged, 0.5 * SCALE) as typeof merged;
  // 画面座標で正の向きの外周は、上下反転でTrueTypeの時計回りになる
  return cleaned
    .filter((p) => p.length >= 3 && Math.abs(ClipperLib.Clipper.Area(p)) > 4 * SCALE * SCALE)
    .map(toCurve)
    .filter((c) => c.length >= 3);
}

/** 画面表示用。輪郭をSVGのパス（1000×1000、左上原点）にする */
export function contoursToSvgPath(contours: Contour[]): string {
  let d = "";
  for (const c of contours) {
    const y = (p: { y: number }) => ASCENT - p.y;
    d += `M${c[0].x} ${y(c[0])}`;
    for (let i = 1; i <= c.length; i++) {
      const p = c[i % c.length];
      if (p.on) { if (i < c.length) d += `L${p.x} ${y(p)}`; continue; }
      const q = c[(i + 1) % c.length];
      const end = q.on ? q : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      d += `Q${p.x} ${y(p)} ${end.x} ${y(end)}`;
      if (q.on) i++;
    }
    d += "Z";
  }
  return d;
}
