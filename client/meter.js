/** @import { World3D } from './view/world3d.js' */

/** Shares of full resolution the picture can drop to. */
const STEPS = [1, 0.85, 0.7, 0.6, 0.5];
/** A frame slower than this, on average, counts as not smooth (ms). */
const SMOOTH = 18;

/**
 * Watches how long frames take and trades resolution for smoothness, but only when the graphics
 * card is what holds things up, and only as long as it helps. F3 or `?perf` shows the numbers.
 */
export class Meter {
  /** @param {World3D} view @param {() => void} fit  Applies `scale` to the canvas. */
  constructor(view, fit) {
    this.view = view; this.fit = fit; this.level = 0; this.stale = false; view.renderer.info.autoReset = false; // one frame is many passes
    const gl = this.gl = /** @type {WebGL2RenderingContext} */ (view.renderer.getContext()), info = gl.getExtension('WEBGL_debug_renderer_info');
    this.card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    /** The browser draws on the processor, which no setting here can make fast. */
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(this.card);
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    /** @type {WebGLQuery[]} */
    this.queries = [];
    /** Averages over the last window: time between frames, script time, graphics time (null when the browser won't tell). */
    this.shown = { frame: 0, worst: 0, cpu: 0, gpu: /** @type {number | null} */ (null) };
    this.sum = this.empty(); this.calm = 0; this.patience = 8; this.hold = 0;
    /** @type {{ frame: number } | null} Frame time before the last step down, to judge if it helped. */
    this.trial = null;
    /** More to print, from whoever knows. */
    this.note = () => '';
    this.box = document.createElement('pre'); this.box.className = 'perf'; this.box.hidden = !new URLSearchParams(location.search).has('perf'); document.body.append(this.box);
    addEventListener('keydown', (e) => { if (e.key === 'F3') { e.preventDefault(); this.box.hidden = !this.box.hidden; } });
    document.addEventListener('visibilitychange', () => { this.sum = this.empty(); });
  }
  get scale() { return Math.min(devicePixelRatio || 1, 2) * STEPS[this.level]; }

  empty() { return { n: 0, frame: 0, worst: 0, cpu: 0, gpu: 0, timed: 0 }; }

  /** Runs `draw` and measures it. @param {number} frame ms since the last frame @param {() => void} draw */
  run(frame, draw) {
    const s = this.sum, gl = this.gl, t = this.timer;
    if (t) for (let q = this.queries[0]; q && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); q = this.queries[0]) {
      if (!gl.getParameter(t.GPU_DISJOINT_EXT)) { s.gpu += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; s.timed++; }
      gl.deleteQuery(q); this.queries.shift();
    }
    if (this.stale) { this.stale = false; this.fit(); }
    const q = t && this.queries.length < 6 ? gl.createQuery() : null, start = performance.now();
    if (q) gl.beginQuery(t.TIME_ELAPSED_EXT, q);
    this.view.renderer.info.reset(); draw();
    if (q) { gl.endQuery(t.TIME_ELAPSED_EXT); this.queries.push(q); }
    // Long gaps are a hidden tab or a stall while loading, not a slow picture.
    if (frame < 400) { s.n++; s.frame += frame; s.worst = Math.max(s.worst, frame); s.cpu += performance.now() - start; }
    if (s.frame > 1000 && s.n >= 8) { this.shown = { frame: s.frame / s.n, worst: s.worst, cpu: s.cpu / s.n, gpu: s.timed ? s.gpu / s.timed : null }; this.sum = this.empty(); this.judge(); if (!this.box.hidden) this.print(); }
  }

  /** Once a second. */
  judge() {
    const { frame, cpu, gpu } = this.shown;
    if (this.hold > 0) { this.hold--; return; }
    if (this.trial) {
      const helped = frame < this.trial.frame * 0.93; this.trial = null;
      if (!helped) { this.set(this.level - 1); this.hold = 60; return; } // resolution isn't what costs, so give it back
    }
    if (frame > SMOOTH) {
      this.calm = 0; const graphics = gpu !== null ? gpu > frame * 0.55 : cpu < frame * 0.6;
      if (graphics && this.level < STEPS.length - 1) { this.trial = { frame }; this.set(this.level + 1); this.hold = 1; }
    } else if (this.level > 0 && ++this.calm > this.patience) {
      // Try a step up again; wait longer each time in case it doesn't last.
      const more = (STEPS[this.level - 1] / STEPS[this.level]) ** 2; this.calm = 0; this.patience = Math.min(120, this.patience * 2);
      if (gpu === null || gpu * more < 13) { this.set(this.level - 1); this.hold = 1; }
    }
  }
  /** Resizing clears the canvas, so it waits for the moment before the next frame is drawn. @param {number} level */
  set(level) { this.level = level; this.stale = true; }

  print() {
    const { frame, worst, cpu, gpu } = this.shown, i = this.view.renderer.info.render, gl = this.gl, ms = (/** @type {number} */ v) => v.toFixed(1);
    this.box.textContent = `${(1000 / frame).toFixed(0)} fps   ${ms(frame)} ms, worst ${ms(worst)}\ngraphics ${gpu === null ? 'not reported' : `${ms(gpu)} ms`}   script ${ms(cpu)} ms\n${gl.drawingBufferWidth} x ${gl.drawingBufferHeight} (${Math.round(STEPS[this.level] * 100)}%)   view ${Math.round(this.view.cam.H)}\n${(i.triangles / 1e6).toFixed(2)}M triangles   ${i.calls} draws\n${this.card}${this.note()}`;
  }
}
