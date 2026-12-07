// W0 spike harness: TS (current) vs WASM over the same boards, with a parity check first.
// Usage: pnpm --filter @board/canvas-engine build && cargo build --release --target wasm32-unknown-unknown && node bench.mjs
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import {
  boundingRect,
  connectorRoute,
  cullRegion,
  cullTargets,
  rectsIntersect,
  resolveConnector,
  topmostHit,
} from '../../packages/canvas-engine/dist/index.js';
import { board, SCREEN } from '../../packages/canvas-engine/bench/fixtures.ts';

const SHAPE_CODE = {
  rect: 0,
  ellipse: 1,
  diamond: 2,
  triangle: 3,
  terminator: 4,
  parallelogram: 5,
  preparation: 6,
};
const STRIDE = 6;
const ROUTE_STRIDE = 12;

const bytes = readFileSync(
  new URL('./target/wasm32-unknown-unknown/release/canvas_wasm_spike.wasm', import.meta.url),
);
const { instance } = await WebAssembly.instantiate(bytes);
const w = instance.exports;

/** Mean and p99 (µs) of `fn` over ~`ms` milliseconds after a warm-up. */
function measure(fn, ms = 1500) {
  const warmEnd = performance.now() + 300;
  while (performance.now() < warmEnd) fn();
  const samples = [];
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const t = performance.now();
    fn();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
  return { mean: mean * 1000, p99: samples[Math.floor(samples.length * 0.99)] * 1000 };
}

/** TS on the same flat layout as WASM: separates the data-layout effect from the WASM effect. */
function cullFlat(buf, n, rx, ry, rw, rh, out) {
  let count = 0;
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE;
    const x = buf[o],
      y = buf[o + 1],
      wd = buf[o + 2],
      h = buf[o + 3],
      rot = buf[o + 4];
    let x0 = x,
      y0 = y,
      x1 = x + wd,
      y1 = y + h;
    if (rot % 360 !== 0) {
      const rad = (rot * Math.PI) / 180;
      const c = Math.cos(rad),
        s = Math.sin(rad);
      const xs = [0, wd * c, wd * c - h * s, -h * s];
      const ys = [0, wd * s, wd * s + h * c, h * c];
      x0 = x + Math.min(...xs);
      x1 = x + Math.max(...xs);
      y0 = y + Math.min(...ys);
      y1 = y + Math.max(...ys);
    }
    if (rx <= x1 && x0 <= rx + rw && ry <= y1 && y0 <= ry + rh) out[count++] = i;
  }
  return count;
}

/** `topmostHit` on the flat layout, no allocation (TS port of the Rust `hit`). */
function hitFlat(buf, n, px, py, tol) {
  for (let i = n - 1; i >= 0; i--) {
    const o = i * STRIDE;
    const bx = buf[o],
      by = buf[o + 1],
      rot = buf[o + 4];
    let ux = px,
      uy = py;
    if (rot !== 0) {
      const rad = (-rot * Math.PI) / 180;
      const c = Math.cos(rad),
        s = Math.sin(rad);
      const dx = px - bx,
        dy = py - by;
      ux = bx + dx * c - dy * s;
      uy = by + dx * s + dy * c;
    }
    const x = ux - bx + tol,
      y = uy - by + tol;
    const wd = buf[o + 2] + tol * 2,
      h = buf[o + 3] + tol * 2;
    if (x < 0 || y < 0 || x > wd || y > h) continue;
    const hw = wd / 2,
      hh = h / 2;
    let inside;
    switch (buf[o + 5]) {
      case 0:
        inside = true;
        break;
      case 1:
        inside = hw !== 0 && hh !== 0 && ((x - hw) / hw) ** 2 + ((y - hh) / hh) ** 2 <= 1;
        break;
      case 2:
        inside = hw !== 0 && hh !== 0 && Math.abs(x - hw) / hw + Math.abs(y - hh) / hh <= 1;
        break;
      case 3:
        inside = h > 0 && Math.abs(x - hw) <= hw * (y / h);
        break;
      case 4: {
        const r = Math.min(wd, h) / 2;
        const cx = wd >= h ? Math.min(Math.max(x, r), wd - r) : hw;
        const cy = wd >= h ? hh : Math.min(Math.max(y, r), h - r);
        inside = (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
        break;
      }
      default: {
        // parallelogram (the bench boards use no preparation shapes)
        const sl = Math.min(wd * 0.2, h / 2);
        inside = convex(x, y, sl, 0, wd, 0, wd - sl, h, 0, h);
      }
    }
    if (inside) return i;
  }
  return -1;
}

function convex(x, y, ...p) {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2],
      ay = p[i * 2 + 1],
      j = (i + 1) % n,
      bx = p[j * 2],
      by = p[j * 2 + 1];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return true;
}

/** Orthogonal routes on the flat layout with scratch arrays (TS port of the Rust `route_orthogonal`). */
const ax = new Float64Array(4),
  ay = new Float64Array(4),
  adx = new Float64Array(4),
  ady = new Float64Array(4);
const bxs = new Float64Array(4),
  bys = new Float64Array(4),
  bdx = new Float64Array(4),
  bdy = new Float64Array(4);
const px = new Float64Array(6),
  py = new Float64Array(6),
  rx = new Float64Array(6),
  ry = new Float64Array(6);
function anchorsFlat(buf, i, X, Y, DX, DY) {
  const o = i * STRIDE;
  const x = buf[o],
    y = buf[o + 1],
    wd = buf[o + 2],
    h = buf[o + 3],
    rot = buf[o + 4];
  const rad = (rot * Math.PI) / 180,
    c = rot === 0 ? 1 : Math.cos(rad),
    s = rot === 0 ? 0 : Math.sin(rad);
  const lx = [wd / 2, wd, wd / 2, 0],
    ly = [0, h / 2, h, h / 2];
  const ccx = x + (wd / 2) * c - (h / 2) * s,
    ccy = y + (wd / 2) * s + (h / 2) * c;
  for (let k = 0; k < 4; k++) {
    X[k] = x + lx[k] * c - ly[k] * s;
    Y[k] = y + lx[k] * s + ly[k] * c;
    const dx = X[k] - ccx,
      dy = Y[k] - ccy,
      len = Math.hypot(dx, dy);
    DX[k] = dx / len;
    DY[k] = dy / len;
  }
}
const sgn = (v) => (v === 0 ? 1 : Math.sign(v));
function routeFlat(buf, pairs, m, out, counts) {
  for (let k = 0; k < m; k++) {
    anchorsFlat(buf, pairs[k * 2], ax, ay, adx, ady);
    anchorsFlat(buf, pairs[k * 2 + 1], bxs, bys, bdx, bdy);
    let bi = 0,
      bj = 0,
      best = Infinity;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const d = Math.hypot(bxs[j] - ax[i], bys[j] - ay[i]);
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    const sx = ax[bi],
      sy = ay[bi],
      ex = bxs[bj],
      ey = bys[bj];
    const aH = Math.abs(adx[bi]) >= Math.abs(ady[bi]),
      bH = Math.abs(bdx[bj]) >= Math.abs(bdy[bj]);
    const a = aH ? [sgn(adx[bi]), 0] : [0, sgn(ady[bi])],
      b = bH ? [sgn(bdx[bj]), 0] : [0, sgn(bdy[bj])];
    const p1x = sx + a[0] * 24,
      p1y = sy + a[1] * 24,
      p2x = ex + b[0] * 24,
      p2y = ey + b[1] * 24;
    let len = 0;
    const push = (x, y) => {
      px[len] = x;
      py[len] = y;
      len++;
    };
    push(sx, sy);
    push(p1x, p1y);
    if (aH && bH) {
      const x = (p1x + p2x) / 2;
      push(x, p1y);
      push(x, p2y);
    } else if (!aH && !bH) {
      const y = (p1y + p2y) / 2;
      push(p1x, y);
      push(p2x, y);
    } else if (aH) push(p2x, p1y);
    else push(p1x, p2y);
    push(p2x, p2y);
    push(ex, ey);
    let r = 0;
    for (let i = 0; i < len; i++) {
      if (r >= 1 && Math.abs(rx[r - 1] - px[i]) < 1e-9 && Math.abs(ry[r - 1] - py[i]) < 1e-9)
        continue;
      if (
        r >= 2 &&
        Math.abs(
          (rx[r - 1] - rx[r - 2]) * (py[i] - ry[r - 2]) -
            (ry[r - 1] - ry[r - 2]) * (px[i] - rx[r - 2]),
        ) < 1e-9
      )
        r--;
      rx[r] = px[i];
      ry[r] = py[i];
      r++;
    }
    for (let i = 0; i < r; i++) {
      out[k * ROUTE_STRIDE + i * 2] = rx[i];
      out[k * ROUTE_STRIDE + i * 2 + 1] = ry[i];
    }
    counts[k] = r;
  }
}

const rows = [];
const fmt = (v) => v.toFixed(1).padStart(9);

for (const n of [1_000, 5_000, 20_000]) {
  const elements = board(n);
  const ids = elements.map((e) => e.id);
  const targets = elements.map((e) => ({
    id: e.id,
    box: { x: e.x, y: e.y, width: e.width, height: e.height, rotation: e.rotation },
    shape: e.shape,
  }));
  const pairsCount = Math.floor(n / 2);

  // Allocated once (a SceneIndex would own these); views stay valid because memory never grows afterwards.
  const scenePtr = w.alloc_f64(n * STRIDE);
  const outPtr = w.alloc_u32(n);
  const pairsPtr = w.alloc_u32(pairsCount * 2);
  const routesPtr = w.alloc_f64(pairsCount * ROUTE_STRIDE);
  const countsPtr = w.alloc_u32(pairsCount);
  const mem = w.memory.buffer;
  const sceneView = new Float64Array(mem, scenePtr, n * STRIDE);
  const outView = new Uint32Array(mem, outPtr, n);
  const pairsView = new Uint32Array(mem, pairsPtr, pairsCount * 2);
  const routesView = new Float64Array(mem, routesPtr, pairsCount * ROUTE_STRIDE);
  const countsView = new Uint32Array(mem, countsPtr, pairsCount);
  const jsFlat = new Float64Array(n * STRIDE);
  const jsOut = new Uint32Array(n);

  const pack = (dst) => {
    for (let i = 0; i < n; i++) {
      const t = targets[i],
        o = i * STRIDE;
      dst[o] = t.box.x;
      dst[o + 1] = t.box.y;
      dst[o + 2] = t.box.width;
      dst[o + 3] = t.box.height;
      dst[o + 4] = t.box.rotation;
      dst[o + 5] = SHAPE_CODE[t.shape];
    }
  };
  pack(sceneView);
  pack(jsFlat);
  for (let k = 0; k < pairsCount; k++) {
    pairsView[k * 2] = k * 2;
    pairsView[k * 2 + 1] = k * 2 + 1;
  }

  const viewports = Array.from({ length: 64 }, (_, i) => ({
    x: Math.cos(i / 10) * 2_000,
    y: Math.sin(i / 10) * 2_000,
    zoom: 0.25 + (i % 8) * 0.25,
  }));
  let frame = 0;
  const next = () => viewports[frame++ % viewports.length];

  const wasmCullIds = (r) => {
    const count = w.cull(scenePtr, n, r.x, r.y, r.width, r.height, outPtr);
    const result = new Array(count);
    for (let i = 0; i < count; i++) result[i] = ids[outView[i]];
    return result;
  };

  // ---- Parity: identical ids for culling and hit testing, routes within 1e-9. ----
  for (let i = 0; i < 64; i++) {
    const v = viewports[i];
    const r = cullRegion(v, SCREEN);
    const a = cullTargets(targets, r).join();
    const b = wasmCullIds(r).join();
    if (a !== b) throw new Error(`cull mismatch n=${n} viewport=${i}`);
    for (let j = 0; j < 50; j++) {
      const p = { x: v.x + j * 37 - 900, y: v.y + j * 23 - 500 };
      const ta = topmostHit(p, targets, 4);
      const hi = w.topmost_hit(scenePtr, n, p.x, p.y, 4);
      if (ta !== (hi < 0 ? null : ids[hi])) throw new Error(`hit mismatch n=${n} at ${p.x},${p.y}`);
    }
  }
  w.route_orthogonal(scenePtr, n, pairsPtr, pairsCount, routesPtr, countsPtr);
  for (let k = 0; k < pairsCount; k++) {
    const end = (t) => ({ box: t.box, anchor: 'auto', point: { x: 0, y: 0 } });
    const route = connectorRoute(
      resolveConnector(end(targets[k * 2]), end(targets[k * 2 + 1])),
      'orthogonal',
    ).points;
    if (route.length !== countsView[k] * 2) throw new Error(`route length mismatch n=${n} k=${k}`);
    for (let i = 0; i < route.length; i++) {
      if (Math.abs(route[i] - routesView[k * ROUTE_STRIDE + i]) > 1e-9)
        throw new Error(`route mismatch n=${n} k=${k}`);
    }
  }

  // Parity of the flat TS ports as well (they are only meaningful if they compute the same thing).
  const jsPairs = Uint32Array.from(pairsView);
  const jsRoutes = new Float64Array(pairsCount * ROUTE_STRIDE);
  const jsCounts = new Uint32Array(pairsCount);
  routeFlat(jsFlat, jsPairs, pairsCount, jsRoutes, jsCounts);
  for (let k = 0; k < pairsCount * ROUTE_STRIDE; k++) {
    if (Math.abs(jsRoutes[k] - routesView[k]) > 1e-9)
      throw new Error(`flat route mismatch n=${n} at ${k}`);
  }
  for (let i = 0; i < 64; i++) {
    const v = viewports[i];
    const r = cullRegion(v, SCREEN);
    const count = cullFlat(jsFlat, n, r.x, r.y, r.width, r.height, jsOut);
    if (
      Array.from(jsOut.subarray(0, count), (j) => ids[j]).join() !== cullTargets(targets, r).join()
    ) {
      throw new Error(`flat cull mismatch n=${n} viewport=${i}`);
    }
    for (let j = 0; j < 50; j++) {
      const p = { x: v.x + j * 37 - 900, y: v.y + j * 23 - 500 };
      if (hitFlat(jsFlat, n, p.x, p.y, 4) !== w.topmost_hit(scenePtr, n, p.x, p.y, 4)) {
        throw new Error(`flat hit mismatch n=${n}`);
      }
    }
  }

  // ---- Culling (elements-layer.tsx, per viewport change). ----
  const cullTs = measure(() => {
    const built = targets.map((t) => ({ id: t.id, box: t.box }));
    cullTargets(built, cullRegion(next(), SCREEN));
  });
  const cullTsPrebuilt = measure(() => cullTargets(targets, cullRegion(next(), SCREEN)));
  const cullTsFlat = measure(() => {
    const r = cullRegion(next(), SCREEN);
    const count = cullFlat(jsFlat, n, r.x, r.y, r.width, r.height, jsOut);
    const result = new Array(count);
    for (let i = 0; i < count; i++) result[i] = ids[jsOut[i]];
  });
  const cullWasmPack = measure(() => {
    pack(sceneView);
    wasmCullIds(cullRegion(next(), SCREEN));
  });
  const cullWasm = measure(() => wasmCullIds(cullRegion(next(), SCREEN)));

  // ---- Pointer hit test. ----
  const hitTs = measure(() => {
    const v = next();
    topmostHit({ x: v.x, y: v.y }, targets, 4);
  });
  const hitTsFlat = measure(() => {
    const v = next();
    const i = hitFlat(jsFlat, n, v.x, v.y, 4);
    return i < 0 ? null : ids[i];
  });
  const hitWasm = measure(() => {
    const v = next();
    const i = w.topmost_hit(scenePtr, n, v.x, v.y, 4);
    return i < 0 ? null : ids[i];
  });

  // ---- All connectors re-routed (orthogonal), results materialised as number[] like the TS API. ----
  const ends = [];
  for (let k = 0; k < pairsCount; k++) {
    ends.push([
      { box: targets[k * 2].box, anchor: 'auto', point: { x: 0, y: 0 } },
      { box: targets[k * 2 + 1].box, anchor: 'auto', point: { x: 0, y: 0 } },
    ]);
  }
  const routeTs = measure(() => {
    for (const [s, t] of ends) connectorRoute(resolveConnector(s, t), 'orthogonal');
  });
  const routeTsFlat = measure(() => routeFlat(jsFlat, jsPairs, pairsCount, jsRoutes, jsCounts));
  const routeWasmRaw = measure(() =>
    w.route_orthogonal(scenePtr, n, pairsPtr, pairsCount, routesPtr, countsPtr),
  );
  const routeWasm = measure(() => {
    w.route_orthogonal(scenePtr, n, pairsPtr, pairsCount, routesPtr, countsPtr);
    for (let k = 0; k < pairsCount; k++) {
      Array.from(routesView.subarray(k * ROUTE_STRIDE, k * ROUTE_STRIDE + countsView[k] * 2));
    }
  });

  rows.push(
    [n, 'cull: TS build targets + cullTargets (today)', cullTs],
    [n, 'cull: TS cullTargets, prebuilt targets', cullTsPrebuilt],
    [n, 'cull: TS on flat Float64Array', cullTsFlat],
    [n, 'cull: WASM incl. packing objects every call', cullWasmPack],
    [n, 'cull: WASM, prebuilt buffer (SceneIndex)', cullWasm],
    [n, 'topmostHit: TS', hitTs],
    [n, 'topmostHit: TS on flat Float64Array', hitTsFlat],
    [n, 'topmostHit: WASM, prebuilt buffer', hitWasm],
    [n, `route ${pairsCount} connectors: TS`, routeTs],
    [n, `route ${pairsCount} connectors: TS on flat buffers`, routeTsFlat],
    [n, `route ${pairsCount} connectors: WASM kernel only`, routeWasmRaw],
    [n, `route ${pairsCount} connectors: WASM + number[] per route`, routeWasm],
  );
}

console.log(
  'parity: OK (TS objects = TS flat = WASM: cull ids, topmostHit ids, orthogonal routes ≤ 1e-9)',
);
console.log(
  `${'n'.padStart(6)}  ${'case'.padEnd(56)} ${'mean µs'.padStart(9)} ${'p99 µs'.padStart(9)}`,
);
for (const [n, name, r] of rows)
  console.log(`${String(n).padStart(6)}  ${name.padEnd(56)} ${fmt(r.mean)} ${fmt(r.p99)}`);
