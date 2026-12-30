/* SUXEN Brain: a 3D point brain drawn on a plain canvas. No libraries.
   Axes: x = left/right, y = up, z = front (+) to back (-). The camera looks from the side. */
(function () {
  "use strict";

  const REGION = {
    game: { rgb: "34,211,238", label: "3D games", at: [0, 0.86, 0.72] },
    video: { rgb: "206,150,255", label: "Videos", at: [0, 0.86, -0.72] },
    system: { rgb: "129,150,255", label: "System", at: [0, -0.94, -0.62] }
  };
  const REGION_KEYS = Object.keys(REGION);
  const AI_RGB = { gemini: "96,165,250", chatgpt: "52,211,153", claude: "251,176,59", other: "203,213,225" };

  // Places for neurons in each region: [x, y, z]
  const SLOTS = {
    game: [[0.18, 0.46, 0.4], [-0.1, 0.12, 0.66], [0.34, -0.04, 0.34], [-0.3, 0.6, 0.16], [0.2, 0.3, 0.8], [-0.34, 0.3, 0.3]],
    video: [[0.18, 0.62, -0.1], [-0.1, 0.42, -0.5], [0.18, 0.23, -0.2], [-0.1, 0.05, -0.68], [0.3, 0.02, -0.32], [-0.24, 0.62, -0.4], [0.24, 0.26, -0.8]],
    system: [[0, -0.42, -0.3], [0.2, -0.5, -0.66], [-0.2, -0.36, -0.56], [0, -0.72, -0.34]]
  };
  const AI_SLOTS = { claude: [0.18, -0.32, 0.4], chatgpt: [-0.1, -0.13, 0.12], gemini: [0.16, -0.17, -0.5], other: [0, 0.1, 0.1] };

  const BODY = [[0, 0.16, 0.42, 1.5, 0], [0, 0.2, -0.4, 1.6, 1], [0, -0.45, -0.5, 1, 2]];
  const LINE = [0.04, 0.08, 0.3, 0.62], DOT = [0.04, 0.07, 0.22, 0.6]; // back to front

  function seeded(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const LOBES = [
    { c: [0, 0.1, 0], a: [0.64, 0.7, 0.96], rows: 92, cols: 176, kind: "cortex" },
    { c: [0.36, -0.3, 0.2], a: [0.25, 0.23, 0.5], rows: 38, cols: 80, kind: "cortex" },
    { c: [-0.36, -0.3, 0.2], a: [0.25, 0.23, 0.5], rows: 38, cols: 80, kind: "cortex" },
    { c: [0, -0.46, -0.58], a: [0.44, 0.25, 0.32], rows: 44, cols: 44, kind: "cerebellum" },
    { rows: 30, cols: 14, kind: "stem" }
  ];

  function inLobe(l, x, y, z) {
    const u = (x - l.c[0]) / l.a[0], v = (y - l.c[1]) / l.a[1], w = (z - l.c[2]) / l.a[2];
    return u * u + v * v + w * w;
  }

  // Many waves of one length in random directions add up to a maze, like the folds of a real brain.
  const WAVES = (() => {
    const rnd = seeded(12), list = [];
    for (let i = 0; i < 14; i++) {
      const h = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - h * h), k = 27 + rnd() * 6;
      list.push([r * Math.cos(t) * k, h * k, r * Math.sin(t) * k, rnd() * Math.PI * 2]);
    }
    return list;
  })();
  function fold(kind, x, y, z) {
    if (kind === "cerebellum") return Math.sin(y * 62 + 1.4 * Math.sin(z * 7));
    if (kind === "stem") return Math.sin(y * 34 + 5 * Math.atan2(z + 0.3, x));
    const ax = Math.abs(x) + 0.3;
    let sum = 0;
    for (const w of WAVES) sum += Math.cos(w[0] * ax + w[1] * y + w[2] * z + w[3]);
    return sum;
  }

  function regionOf(x, y, z) {
    if (y < -0.24 && z < -0.12) return 2;
    return z > 0.08 + y * 0.12 ? 0 : 1;
  }

  function surface(l, li, v, u) {                    // v: top to bottom, u: around
    const y0 = Math.cos(v), r = Math.sin(v);
    let x = r * Math.cos(u), y = y0, z = r * Math.sin(u), s = 1;
    if (l.kind === "stem") {
      const k = v / Math.PI, w = 0.12 - 0.04 * k;
      return [Math.cos(u) * w, -0.42 - 0.56 * k, -0.24 - 0.16 * k + Math.sin(u) * w];
    }
    if (li === 0) {
      if (y < 0) s *= 1 + 0.42 * y;                 // flatter underside
      if (z > 0) s *= 1 - 0.05 * z;                 // slightly narrower front
    }
    x = l.c[0] + x * l.a[0] * s; y = l.c[1] + y * l.a[1] * s; z = l.c[2] + z * l.a[2] * s;
    if (li === 0 && y > 0.1) y -= 0.08 * Math.exp(-(x * x) / 0.012); // the gap between the two halves
    return [x, y, z];
  }

  // Walks over each lobe in small squares and joins the points where the fold pattern crosses zero.
  function buildCloud() {
    const rnd = seeded(41), pts = [], lines = [];
    LOBES.forEach((l, li) => {
      const R = l.rows, C = l.cols, at = [], val = [], made = new Map();
      for (let i = 0; i <= R; i++) {
        for (let j = 0; j < C; j++) {
          const p = surface(l, li, (0.02 + 0.96 * i / R) * Math.PI, (j / C) * Math.PI * 2);
          at.push(p); val.push(fold(l.kind, p[0], p[1], p[2]) || 1e-6);
        }
      }
      const cross = (a, b) => {
        if (val[a] * val[b] > 0) return -1;
        const key = Math.min(a, b) * 100000 + Math.max(a, b);
        if (made.has(key)) return made.get(key);
        const t = val[a] / (val[a] - val[b]), p = at[a].map((v, k) => v + (at[b][k] - v) * t);
        const hidden = l.kind !== "stem" && LOBES.some((o, oi) => oi !== li && o.a && inLobe(o, p[0], p[1], p[2]) < 0.95);
        const id = hidden ? -1 : pts.push(p) - 1;
        made.set(key, id);
        return id;
      };
      for (let i = 0; i < R; i++) {
        for (let j = 0; j < C; j++) {
          const a = i * C + j, b = i * C + (j + 1) % C, c = b + C, d = a + C;
          const hits = [cross(a, b), cross(b, c), cross(c, d), cross(d, a)].filter((h) => h >= 0);
          if (hits.length === 2) lines.push(hits[0], hits[1]);
          else if (hits.length === 4) lines.push(hits[0], hits[1], hits[2], hits[3]);
        }
      }
    });
    return {
      pts,
      lines,
      region: pts.map((p) => regionOf(p[0], p[1], p[2])),
      from: pts.map(() => {
        const h = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - h * h), k = 1.7 + rnd() * 1.4;
        return [r * Math.cos(t) * k, h * k, r * Math.sin(t) * k];
      }),
      late: pts.map(() => rnd() * 0.35)
    };
  }

  function aiKey(name) {
    const s = String(name || "").toLowerCase();
    if (s.includes("gemini")) return "gemini";
    if (s.includes("gpt")) return "chatgpt";
    if (s.includes("claude")) return "claude";
    return "other";
  }

  function regionKey(category) {
    const s = String(category || "").toLowerCase();
    if (s.includes("game")) return "game";
    if (s.includes("video")) return "video";
    return "system";
  }

  const shortName = (name) => String(name || "").replace(/\s*\(.*\)\s*$/, "").trim();

  function create(opts) {
    const canvas = opts.canvas;
    const ctx = canvas.getContext("2d");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cloud = null, nodes = [], links = [], glows = {};
    let W = 0, H = 0, dpr = 1, inset = { top: 0, bottom: 0, right: 0 };
    let yaw = 0.42, pitch = 0.14, zoom = 1, vYaw = 0, vPitch = 0;
    let running = false, raf = 0, last = 0, clock = 0, introAt = 0, idle = 0;
    let selected = null, lit = null, slow = 0;
    let px, py, pd;

    function glow(rgb) {
      if (glows[rgb]) return glows[rgb];
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, `rgba(${rgb},0.95)`);
      grad.addColorStop(0.22, `rgba(${rgb},0.42)`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      return (glows[rgb] = c);
    }

    function rebuild(state) {
      const used = { game: 0, video: 0, system: 0 };
      nodes = [];
      links = [];
      const ais = new Map();
      state.projects.forEach((p) => {
        const rk = regionKey(p.category);
        const i = used[rk]++;
        const s = SLOTS[rk][i % SLOTS[rk].length];
        const shift = Math.floor(i / SLOTS[rk].length) * 0.09;
        nodes.push({
          key: "p:" + p.id, type: "project", id: p.id, label: shortName(p.name),
          pos: [s[0] * (1 - shift), s[1] - shift, s[2] + shift], rgb: REGION[rk].rgb,
          pct: Math.max(0, Math.min(100, Number(p.progress) || 0)) / 100,
          dim: p.status !== "Active"
        });
        (p.ais || []).forEach((name) => {
          const k = aiKey(name);
          if (!ais.has(k)) ais.set(k, k === "other" ? name : { gemini: "Gemini", chatgpt: "ChatGPT", claude: "Claude" }[k]);
        });
      });
      ais.forEach((label, k) => nodes.push({ key: "a:" + k, type: "ai", id: k, label, pos: AI_SLOTS[k], rgb: AI_RGB[k] }));
      const rnd = seeded(7);
      state.inbox.filter((i) => !i.done).slice(0, 24).forEach((idea) => {
        const x = (rnd() > 0.5 ? 1 : -1) * (0.08 + rnd() * 0.22), z = rnd() * 1.3 - 0.65;
        nodes.push({
          key: "i:" + idea.id, type: "idea", id: idea.id, label: "",
          pos: [x, 0.12 + 0.72 * Math.sqrt(1 - (z * z) / 0.92 - (x * x) / 0.41), z], rgb: "253,230,138"
        });
      });
      const find = (key) => nodes.find((n) => n.key === key);
      state.projects.forEach((p) => {
        const a = find("p:" + p.id);
        [...new Set((p.ais || []).map(aiKey))].forEach((k) => {
          const b = find("a:" + k);
          const n = shortName(p.name).toLowerCase();
          const talks = state.logs.filter((l) => aiKey(l.ai) === k && String(l.project || "").toLowerCase().includes(n)).length;
          const m = a.pos.map((v, i) => (v + b.pos[i]) / 2);
          links.push({ a, b, mid: [m[0] * 0.2, m[1] * 0.7 + 0.08, m[2] * 0.7], sparks: a.dim ? 0 : 1 + Math.min(3, talks), off: rnd() });
        });
      });
      if (selected && !find(selected)) selected = null;
      highlight();
      paintIfStill();
    }

    function highlight() {
      lit = null;
      const focus = selected;
      if (!focus) return;
      lit = new Set([focus]);
      links.forEach((l) => {
        if (l.a.key === focus) lit.add(l.b.key);
        if (l.b.key === focus) lit.add(l.a.key);
      });
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      inset = opts.inset ? opts.inset() : inset;
      paintIfStill();
    }

    let cy = 1, sy = 0, cp = 1, sp = 0, scale = 1, ox = 0, oy = 0;
    function aim() {
      const sway = calm.matches ? 0 : Math.sin(clock * 0.32) * 0.34;
      cy = Math.cos(yaw + sway); sy = Math.sin(yaw + sway); cp = Math.cos(pitch); sp = Math.sin(pitch);
      const w = W - inset.right, h = H - inset.top - inset.bottom;
      scale = Math.min(w / 1.98, h / 2.05) * zoom;
      ox = w / 2; oy = inset.top + h / 2;
    }
    function project(x, y, z) {
      const sx = -z * cy + x * sy, d = x * cy + z * sy;
      const yy = y * cp - d * sp, dd = d * cp + y * sp;
      const k = 3.4 / (3.4 - dd);
      return [ox + sx * k * scale, oy - yy * k * scale, dd];
    }

    function drawCloud(intro) {
      const { pts, lines, region, from, late } = cloud;
      const n = pts.length;
      if (!px) { px = new Float32Array(n); py = new Float32Array(n); pd = new Float32Array(n); }
      for (let i = 0; i < n; i++) {
        let [x, y, z] = pts[i];
        if (intro < 1) {
          let t = Math.max(0, Math.min(1, (intro - late[i]) / 0.65));
          t = 1 - Math.pow(1 - t, 3);
          const f = from[i];
          x = f[0] + (x - f[0]) * t; y = f[1] + (y - f[1]) * t; z = f[2] + (z - f[2]) * t;
        }
        const p = project(x, y, z);
        px[i] = p[0]; py[i] = p[1]; pd[i] = p[2];
      }
      const B = 4, quiet = lit ? 0.45 : 1;
      const bucket = (d) => Math.max(0, Math.min(B - 1, Math.floor(((d + 0.75) / 1.5) * B)));
      const lp = [], dp = [];
      for (let i = 0; i < B * 3; i++) { lp.push(new Path2D()); dp.push(new Path2D()); }
      const light = slow > 40;                       // slow phone: leave out glow and dots
      for (let i = 0; i < lines.length; i += 2) {
        const a = lines[i], b = lines[i + 1];
        const path = lp[bucket((pd[a] + pd[b]) / 2) * 3 + region[a]];
        path.moveTo(px[a], py[a]);
        path.lineTo(px[b], py[b]);
      }
      for (let i = 0; i < n; i++) {
        const k = bucket(pd[i]), s = 0.8 + k * 0.26;
        dp[k * 3 + region[i]].rect(px[i] - s / 2, py[i] - s / 2, s, s);
      }
      const show = Math.max(0, (intro - 0.55) / 0.45);
      BODY.forEach(([x, y, z, size, r]) => {          // soft light inside the brain
        const c = project(x, y, z), g = size * scale;
        ctx.globalAlpha = 0.2 * show * quiet;
        ctx.drawImage(glow(REGION[REGION_KEYS[r]].rgb), c[0] - g / 2, c[1] - g / 2, g, g);
      });
      ctx.globalAlpha = 1;
      for (let k = 0; k < B; k++) {
        for (let r = 0; r < 3; r++) {
          const rgb = REGION[REGION_KEYS[r]].rgb;
          ctx.strokeStyle = `rgba(${rgb},${LINE[k] * show * quiet})`;
          ctx.lineWidth = 0.7 + k * 0.22;
          ctx.stroke(lp[k * 3 + r]);
          if (k === B - 1 && !light) {                          // glow on the side facing you
            ctx.strokeStyle = `rgba(${rgb},${0.13 * show * quiet})`;
            ctx.lineWidth = 4.5;
            ctx.stroke(lp[k * 3 + r]);
          }
          ctx.fillStyle = `rgba(${rgb},${DOT[k] * quiet})`;
          if (!light) ctx.fill(dp[k * 3 + r]);
        }
      }
      if (!calm.matches && intro >= 1) {            // little flashes across the folds
        for (let i = 0; i < 14; i++) {
          const beat = clock * 0.55 + i * 0.37, step = Math.floor(beat), t = beat - step;
          const at = Math.abs((step * 7919 + i * 104729) % n);
          const g = 15 * Math.sin(t * Math.PI);
          ctx.globalAlpha = 0.5 * Math.sin(t * Math.PI) * quiet;
          ctx.drawImage(glow(REGION[REGION_KEYS[region[at]]].rgb), px[at] - g / 2, py[at] - g / 2, g, g);
        }
        ctx.globalAlpha = 1;
      }
    }

    const isLit = (key) => !lit || lit.has(key);

    function drawLinks(show) {
      links.forEach((l) => {
        const a = project(...l.a.pos), b = project(...l.b.pos), c = project(...l.mid);
        const on = !lit || l.a.key === selected || l.b.key === selected;
        const base = on ? (lit ? 0.85 : 0.34) : 0.05;
        ctx.strokeStyle = `rgba(${l.b.rgb},${base * show * (l.a.dim ? 0.45 : 1)})`;
        ctx.lineWidth = on && lit ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
        ctx.stroke();
        if (!on || calm.matches) return;
        for (let i = 0; i < l.sparks; i++) {
          const t = (clock * 0.21 + l.off + i / l.sparks) % 1, u = 1 - t;
          const x = u * u * b[0] + 2 * u * t * c[0] + t * t * a[0];
          const y = u * u * b[1] + 2 * u * t * c[1] + t * t * a[1];
          const g = lit ? 17 : 13;
          ctx.globalAlpha = show * Math.min(1, Math.sin(t * Math.PI) * 2);
          ctx.drawImage(glow(l.b.rgb), x - g / 2, y - g / 2, g, g);
          ctx.globalAlpha = 1;
        }
      });
    }

    function drawNodes(show) {
      const spots = nodes.map((n) => {
        const p = project(...n.pos);
        n.sx = p[0]; n.sy = p[1]; n.depth = p[2];
        return n;
      }).sort((a, b) => a.depth - b.depth);

      spots.forEach((n) => {
        const near = 0.86 + n.depth * 0.22, on = isLit(n.key), me = n.key === selected;
        const beat = calm.matches ? 0 : Math.sin(clock * 2.1 + n.pos[2] * 6) * 0.08;
        ctx.globalAlpha = show * (on ? 1 : 0.2);
        if (n.type === "project") {
          n.r = 11 * near;
          const g = (n.dim ? 26 : 50 + (me ? 22 : 0)) * near * (1 + beat);
          ctx.drawImage(glow(n.rgb), n.sx - g / 2, n.sy - g / 2, g, g);
          ctx.fillStyle = "#070A10";
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.r, 0, 7); ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = `rgba(${n.rgb},0.24)`;
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.r, 0, 7); ctx.stroke();
          ctx.strokeStyle = `rgba(${n.rgb},${n.dim ? 0.5 : 1})`;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * n.pct); ctx.stroke();
          ctx.fillStyle = n.dim ? `rgba(${n.rgb},0.4)` : "#FFFFFF";
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.dim ? 2.5 : 3.8 + beat * 6, 0, 7); ctx.fill();
        } else if (n.type === "ai") {
          n.r = 7 * near;
          const g = (46 + (me ? 24 : 0)) * near * (1 + beat);
          ctx.drawImage(glow(n.rgb), n.sx - g / 2, n.sy - g / 2, g, g);
          ctx.fillStyle = `rgb(${n.rgb})`;
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.r, 0, 7); ctx.fill();
        } else {
          n.r = 3;
          const g = (me ? 34 : 20) * (1 + beat * 2);
          ctx.drawImage(glow(n.rgb), n.sx - g / 2, n.sy - g / 2, g, g);
        }
        if (me) {
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.beginPath(); ctx.arc(n.sx, n.sy, n.r + 6, 0, 7); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      });
      drawLabels(spots, show);
    }

    function drawLabels(spots, show) {
      const taken = spots.filter((n) => n.type !== "idea").map((n) => [n.sx - n.r - 2, n.sy - n.r - 2, n.sx + n.r + 2, n.sy + n.r + 2, n.key]);
      const free = (b, key) => b[0] > 4 && b[2] < W - inset.right - 4 && b[1] > inset.top && b[3] < H - inset.bottom &&
        !taken.some((t) => t[4] !== key && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
      const rank = (n) => (n.key === selected ? 0 : lit && lit.has(n.key) ? 1 : n.type === "project" ? 2 : 3);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.lineJoin = "round";
      spots.filter((n) => n.label).sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key)).forEach((n) => {
        ctx.font = `${n.type === "ai" ? 700 : 650} 12.5px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
        const w = ctx.measureText(n.label).width, h = 16, g = n.r + 5;
        const places = [[n.sx - w / 2, n.sy + g], [n.sx - w / 2, n.sy - g - h], [n.sx + g, n.sy - h / 2], [n.sx - g - w, n.sy - h / 2]];
        const order = [n.place || 0, 0, 1, 2, 3];
        let box = null;
        for (let i = 0; i < order.length && !box; i++) {
          const at = places[order[i]], b = [at[0], at[1], at[0] + w, at[1] + h];
          if (free(b, n.key)) { box = b; n.place = order[i]; }
        }
        // Labels fade instead of popping in and out while the brain turns.
        n.fade = Math.max(0, Math.min(1, (n.fade == null ? (box ? 1 : 0) : n.fade) + (box ? 0.09 : -0.14)));
        if (box) { n.box = [box[0] - n.sx, box[1] - n.sy]; taken.push([...box, n.key]); }
        if (!n.fade || !n.box) return;
        const x = n.sx + n.box[0], y = n.sy + n.box[1] + h / 2;
        ctx.globalAlpha = show * n.fade * (isLit(n.key) ? (n.dim ? 0.7 : 1) : 0.22);
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(7,10,16,0.88)";
        ctx.strokeText(n.label, x, y);
        ctx.fillStyle = n.type === "ai" ? `rgb(${n.rgb})` : "#F4F7FB";
        ctx.fillText(n.label, x, y);
        ctx.globalAlpha = 1;
      });
      ctx.font = `600 12px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.textAlign = "center";
      REGION_KEYS.forEach((k) => {
        const p = project(...REGION[k].at), name = REGION[k], w = ctx.measureText(name.label).width / 2 + 2;
        const x = Math.max(w + 8, Math.min(W - inset.right - w - 8, p[0]));
        const ok = free([x - w, p[1] - 8, x + w, p[1] + 8], k);
        name.fade = Math.max(0, Math.min(1, (name.fade || 0) + (ok ? 0.09 : -0.14)));
        ctx.fillStyle = `rgba(${name.rgb},${0.75 * name.fade * show * (lit ? 0.4 : 1)})`;
        ctx.fillText(name.label, x, p[1]);
      });
    }

    function paint() {
      if (!W || !cloud) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      aim();
      const intro = calm.matches ? 1 : Math.min(1, (clock - introAt) / 1.5);
      ctx.globalCompositeOperation = "lighter";
      drawCloud(intro);
      const show = Math.max(0, (intro - 0.7) / 0.3);
      if (show) {
        drawLinks(show);
        ctx.globalCompositeOperation = "source-over";
        drawNodes(show);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    function paintIfStill() { if (cloud && (!running || calm.matches)) paint(); }

    function frame(now) {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      if (clock - introAt > 2 && slow < 41) slow = Math.max(0, slow + (dt > 0.03 ? 1 : -0.5));
      last = now;
      if (!fingers.size) {
        idle += dt;
        yaw += vYaw; pitch = Math.max(-0.7, Math.min(0.9, pitch + vPitch));
        vYaw *= 0.94; vPitch *= 0.9;
      }
      if (!fingers.size || moved < 1) clock += dt;
      paint();
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (!cloud) cloud = buildCloud();
      resize();
      introAt = clock;
      if (calm.matches) { paint(); return; }
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function pause() { running = false; cancelAnimationFrame(raf); }
    function resume() {
      if (running || calm.matches) return;
      running = true; last = performance.now(); raf = requestAnimationFrame(frame);
    }

    function select(key) {
      selected = key;
      highlight();
      paintIfStill();
      if (opts.onSelect) opts.onSelect(key ? nodes.find((n) => n.key === key) : null);
    }
    function step(dir) {
      const order = nodes;
      if (!order.length) return;
      const i = order.findIndex((n) => n.key === selected);
      select(order[i < 0 ? (dir > 0 ? 0 : order.length - 1) : (i + dir + order.length) % order.length].key);
    }

    // Touch and mouse
    const fingers = new Map();
    let moved = 0, pinch = 0;
    canvas.addEventListener("pointerdown", (e) => {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 1) moved = 0;
      pinch = 0; vYaw = vPitch = 0; idle = 0;
    });
    canvas.addEventListener("pointermove", (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f[0], dy = e.clientY - f[1];
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      moved += Math.abs(dx) + Math.abs(dy);
      if (fingers.size === 1) {
        if (moved < 6) return;
        vYaw = -dx * 0.007; vPitch = dy * 0.005;
        yaw += vYaw; pitch = Math.max(-0.7, Math.min(0.9, pitch + vPitch));
      } else {
        const [a, b] = [...fingers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoom = Math.max(0.7, Math.min(2.2, zoom * d / pinch));
        pinch = d;
      }
      paintIfStill();
    });
    function lift(e) {
      if (!fingers.delete(e.pointerId)) return;
      pinch = 0;
      if (e.type !== "pointerup" || fingers.size || moved >= 6) return;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let hit = null, near = 30;
      nodes.forEach((n) => {
        const d = Math.hypot(n.sx - x, n.sy - y) - (n.type === "idea" ? 0 : 4);
        if (d < near) { near = d; hit = n; }
      });
      select(hit ? hit.key : null);
    }
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoom = Math.max(0.7, Math.min(2.2, zoom * Math.exp(-e.deltaY * 0.0012)));
      paintIfStill();
    }, { passive: false });
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);

    return {
      start, pause, resume, rebuild, select, step, resize,
      nodes: () => nodes,
      selected: () => selected
    };
  }

  window.SuxenBrain = { create, aiKey, shortName };
})();
