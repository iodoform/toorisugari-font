import { type Area, type Point, SQUARE, type Stroke } from "../src/shared/types.ts";

/** マウス・タッチ・ペンで線を書く欄 */
export function createPad(canvas: HTMLCanvasElement, width: () => number, onChange: () => void, [top, bottom]: Area = SQUARE) {
  const ctx = canvas.getContext("2d")!;
  const strokes: Stroke[] = [];
  let current: Stroke | null = null, pointer = -1;

  const draw = () => {
    const size = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round((size * (1000 + top + bottom)) / 1000);
    if (canvas.width !== size || canvas.height !== height) { canvas.width = size; canvas.height = height; }
    const k = size / 1000;
    ctx.setTransform(k, 0, 0, k, 0, top * k);
    ctx.clearRect(0, -top, 1000, 1000 + top + bottom);
    ctx.lineWidth = width();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = "#000";
    for (const s of strokes) {
      ctx.beginPath();
      ctx.moveTo(s[0][0], s[0][1]);
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.01, s[0][1]);
      for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
      if (s.length > 1) ctx.lineTo(...s[s.length - 1]);
      ctx.stroke();
    }
  };

  const at = (e: PointerEvent): Point => {
    const r = canvas.getBoundingClientRect();
    const f = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round((v / r.width) * 1000)));
    return [f(e.clientX - r.left, 0, 1000), f(e.clientY - r.top - (top * r.width) / 1000, -top, 1000 + bottom)];
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (current || e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    strokes.push((current = [at(e)]));
    draw();
    onChange();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!current || e.pointerId !== pointer) return;
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e]) {
      const p = at(ev), last = current[current.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 4) current.push(p);
    }
    draw();
  });
  const end = (e: PointerEvent) => { if (e.pointerId === pointer) current = null; };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  // iOSで長押しの拡大鏡や選択が出るのを防ぐ
  canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  new ResizeObserver(draw).observe(canvas);
  return { strokes, draw };
}
