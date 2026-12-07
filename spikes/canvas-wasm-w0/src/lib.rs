// The exports are called from JS with buffers from `alloc_*`; raw pointers are the point of this spike (no
// wasm-bindgen), so clippy's "mark it unsafe" lint does not apply to the FFI surface.
#![allow(clippy::not_unsafe_ptr_arg_deref)]

//! W0 spike: ports of the canvas-engine hot paths over a flat scene buffer.
//!
//! Scene layout: `STRIDE` f64 per element — x, y, width, height, rotation (degrees), shape code.
//! Shape codes: 0 rect, 1 ellipse, 2 diamond, 3 triangle, 4 terminator, 5 parallelogram, 6 preparation.
//! Same formulas as `packages/canvas-engine/src` so results can be compared one to one.

const STRIDE: usize = 6;
const DEG_TO_RAD: f64 = std::f64::consts::PI / 180.0;
const ORTHOGONAL_MARGIN: f64 = 24.0;
/** Max points of an orthogonal route (start, p1, two middle points, p2, end) — flat f64 stride per route. */
pub const ROUTE_STRIDE: usize = 12;

#[unsafe(no_mangle)]
pub extern "C" fn alloc_f64(len: usize) -> *mut f64 {
    Box::into_raw(vec![0.0f64; len].into_boxed_slice()) as *mut f64
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc_u32(len: usize) -> *mut u32 {
    Box::into_raw(vec![0u32; len].into_boxed_slice()) as *mut u32
}

#[derive(Clone, Copy)]
struct P {
    x: f64,
    y: f64,
}

#[inline]
fn rotate(p: P, o: P, deg: f64) -> P {
    if deg == 0.0 {
        return p;
    }
    let (sin, cos) = (deg * DEG_TO_RAD).sin_cos();
    let dx = p.x - o.x;
    let dy = p.y - o.y;
    P {
        x: o.x + dx * cos - dy * sin,
        y: o.y + dx * sin + dy * cos,
    }
}

#[inline]
fn scene<'a>(ptr: *const f64, n: usize) -> &'a [f64] {
    // SAFETY: JS passes a buffer allocated by `alloc_f64` holding at least `n * STRIDE` values.
    unsafe { std::slice::from_raw_parts(ptr, n * STRIDE) }
}

/** `boundingRect` of a (possibly rotated) box as (min x, min y, max x, max y). */
#[inline]
fn bounds(e: &[f64]) -> (f64, f64, f64, f64) {
    let (x, y, w, h, rot) = (e[0], e[1], e[2], e[3], e[4]);
    if rot % 360.0 == 0.0 {
        return (x, y, x + w, y + h);
    }
    let o = P { x, y };
    let c = [
        o,
        rotate(P { x: x + w, y }, o, rot),
        rotate(P { x: x + w, y: y + h }, o, rot),
        rotate(P { x, y: y + h }, o, rot),
    ];
    let mut b = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    for p in c {
        b.0 = b.0.min(p.x);
        b.1 = b.1.min(p.y);
        b.2 = b.2.max(p.x);
        b.3 = b.3.max(p.y);
    }
    b
}

/** `cullTargets` / `idsInRect` (intersect): writes indices of elements whose bounds touch the rect, returns the count. */
#[unsafe(no_mangle)]
pub extern "C" fn cull(
    ptr: *const f64,
    n: usize,
    rx: f64,
    ry: f64,
    rw: f64,
    rh: f64,
    out: *mut u32,
) -> usize {
    let s = scene(ptr, n);
    // SAFETY: `out` holds at least `n` u32 values (allocated by `alloc_u32`).
    let out = unsafe { std::slice::from_raw_parts_mut(out, n) };
    let mut count = 0;
    for i in 0..n {
        let (x0, y0, x1, y1) = bounds(&s[i * STRIDE..i * STRIDE + STRIDE]);
        if rx <= x1 && x0 <= rx + rw && ry <= y1 && y0 <= ry + rh {
            out[count] = i as u32;
            count += 1;
        }
    }
    count
}

fn in_convex(x: f64, y: f64, pts: &[f64]) -> bool {
    let n = pts.len() / 2;
    for i in 0..n {
        let (ax, ay) = (pts[i * 2], pts[i * 2 + 1]);
        let j = (i + 1) % n;
        let (bx, by) = (pts[j * 2], pts[j * 2 + 1]);
        if (bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0.0 {
            return false;
        }
    }
    true
}

/** `hitTestBox` for one element. */
fn hit(e: &[f64], px: f64, py: f64, tol: f64) -> bool {
    let o = P { x: e[0], y: e[1] };
    let un = rotate(P { x: px, y: py }, o, -e[4]);
    let x = un.x - o.x + tol;
    let y = un.y - o.y + tol;
    let w = e[2] + tol * 2.0;
    let h = e[3] + tol * 2.0;
    if x < 0.0 || y < 0.0 || x > w || y > h {
        return false;
    }
    let hw = w / 2.0;
    let hh = h / 2.0;
    match e[5] as u32 {
        0 => true,
        1 => hw != 0.0 && hh != 0.0 && ((x - hw) / hw).powi(2) + ((y - hh) / hh).powi(2) <= 1.0,
        2 => hw != 0.0 && hh != 0.0 && (x - hw).abs() / hw + (y - hh).abs() / hh <= 1.0,
        3 => h > 0.0 && (x - hw).abs() <= hw * (y / h),
        4 => {
            let r = w.min(h) / 2.0;
            let cx = if w >= h { x.max(r).min(w - r) } else { hw };
            let cy = if w >= h { hh } else { y.max(r).min(h - r) };
            (x - cx).powi(2) + (y - cy).powi(2) <= r * r
        }
        5 => {
            let s = (w * 0.2).min(h / 2.0);
            in_convex(x, y, &[s, 0.0, w, 0.0, w - s, h, 0.0, h])
        }
        _ => {
            let d = (w * 0.2).min(h / 2.0);
            in_convex(
                x,
                y,
                &[d, 0.0, w - d, 0.0, w, h / 2.0, w - d, h, d, h, 0.0, h / 2.0],
            )
        }
    }
}

/** `topmostHit`: index of the top-most element under the point (render order bottom → top), or -1. */
#[unsafe(no_mangle)]
pub extern "C" fn topmost_hit(ptr: *const f64, n: usize, px: f64, py: f64, tol: f64) -> i32 {
    let s = scene(ptr, n);
    for i in (0..n).rev() {
        if hit(&s[i * STRIDE..i * STRIDE + STRIDE], px, py, tol) {
            return i as i32;
        }
    }
    -1
}

/** Side midpoints with outward unit directions (`anchorPoint` + `candidates` for an `auto` anchor, no rows). */
fn anchors(e: &[f64]) -> [(P, P); 4] {
    let (x, y, w, h, rot) = (e[0], e[1], e[2], e[3], e[4]);
    let o = P { x, y };
    let centre = rotate(
        P {
            x: x + w / 2.0,
            y: y + h / 2.0,
        },
        o,
        rot,
    );
    let local = [
        P { x: w / 2.0, y: 0.0 },
        P { x: w, y: h / 2.0 },
        P { x: w / 2.0, y: h },
        P { x: 0.0, y: h / 2.0 },
    ];
    local.map(|l| {
        let p = rotate(
            P {
                x: x + l.x,
                y: y + l.y,
            },
            o,
            rot,
        );
        let (dx, dy) = (p.x - centre.x, p.y - centre.y);
        let len = dx.hypot(dy);
        // A zero-length direction is `null` in TS (then `towards` is used); boxes in the bench are never empty.
        let d = if len == 0.0 {
            P { x: 0.0, y: 0.0 }
        } else {
            P {
                x: dx / len,
                y: dy / len,
            }
        };
        (p, d)
    })
}

#[inline]
fn axis_aligned(d: P) -> P {
    if d.x.abs() >= d.y.abs() {
        P {
            x: if d.x == 0.0 { 1.0 } else { d.x.signum() },
            y: 0.0,
        }
    } else {
        P {
            x: 0.0,
            y: if d.y == 0.0 { 1.0 } else { d.y.signum() },
        }
    }
}

/** `resolveConnector` + `connectorRoute(…, 'orthogonal')` for `m` element pairs; writes flat points, returns nothing. */
#[unsafe(no_mangle)]
pub extern "C" fn route_orthogonal(
    ptr: *const f64,
    n: usize,
    pairs: *const u32,
    m: usize,
    out: *mut f64,
    counts: *mut u32,
) {
    let s = scene(ptr, n);
    // SAFETY: buffers allocated by JS with `2 * m`, `m * ROUTE_STRIDE` and `m` values.
    let pairs = unsafe { std::slice::from_raw_parts(pairs, m * 2) };
    let out = unsafe { std::slice::from_raw_parts_mut(out, m * ROUTE_STRIDE) };
    let counts = unsafe { std::slice::from_raw_parts_mut(counts, m) };
    for k in 0..m {
        let a = pairs[k * 2] as usize;
        let b = pairs[k * 2 + 1] as usize;
        let sa = anchors(&s[a * STRIDE..a * STRIDE + STRIDE]);
        let sb = anchors(&s[b * STRIDE..b * STRIDE + STRIDE]);
        let mut best = (sa[0], sb[0]);
        let mut best_d = f64::INFINITY;
        for &p in &sa {
            for &q in &sb {
                let d = (q.0.x - p.0.x).hypot(q.0.y - p.0.y);
                if d < best_d {
                    best_d = d;
                    best = (p, q);
                }
            }
        }
        let ((start, d1), (end, d2)) = best;
        let ad = axis_aligned(d1);
        let bd = axis_aligned(d2);
        let p1 = P {
            x: start.x + ad.x * ORTHOGONAL_MARGIN,
            y: start.y + ad.y * ORTHOGONAL_MARGIN,
        };
        let p2 = P {
            x: end.x + bd.x * ORTHOGONAL_MARGIN,
            y: end.y + bd.y * ORTHOGONAL_MARGIN,
        };
        let sh = ad.y == 0.0;
        let eh = bd.y == 0.0;
        let mut pts = [P { x: 0.0, y: 0.0 }; 6];
        let mut len = 0;
        let mut push = |p: P| {
            pts[len] = p;
            len += 1;
        };
        push(start);
        push(p1);
        if sh && eh {
            let x = (p1.x + p2.x) / 2.0;
            push(P { x, y: p1.y });
            push(P { x, y: p2.y });
        } else if !sh && !eh {
            let y = (p1.y + p2.y) / 2.0;
            push(P { x: p1.x, y });
            push(P { x: p2.x, y });
        } else if sh {
            push(P { x: p2.x, y: p1.y });
        } else {
            push(P { x: p1.x, y: p2.y });
        }
        push(p2);
        push(end);
        // simplifyOrthogonal: drop repeated and collinear points.
        let mut res = [P { x: 0.0, y: 0.0 }; 6];
        let mut r = 0;
        for &p in &pts[..len] {
            if r >= 1 && (res[r - 1].x - p.x).abs() < 1e-9 && (res[r - 1].y - p.y).abs() < 1e-9 {
                continue;
            }
            if r >= 2 {
                let (bf, l) = (res[r - 2], res[r - 1]);
                if ((l.x - bf.x) * (p.y - bf.y) - (l.y - bf.y) * (p.x - bf.x)).abs() < 1e-9 {
                    r -= 1;
                }
            }
            res[r] = p;
            r += 1;
        }
        let base = k * ROUTE_STRIDE;
        for (i, p) in res[..r].iter().enumerate() {
            out[base + i * 2] = p.x;
            out[base + i * 2 + 1] = p.y;
        }
        counts[k] = r as u32;
    }
}
