// A toy active-localisation demo: a robot drives around a room and turns its
// camera towards where it can see the most landmarks. Hover to steer the camera.
(() => {
  const canvas = document.getElementById("map");
  const statusEl = document.getElementById("status");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const W = 1.6, H = 1.0;          // room size in world units
  const FOV = (70 * Math.PI) / 180; // camera field of view
  const RANGE = 0.75;               // camera range
  const NEEDED = 10;                // landmarks needed to localise
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Seeded random numbers so the room looks the same on every visit.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // Obstacles block the view: [x0, y0, x1, y1]
  const boxes = [
    [0.74, 0.43, 0.86, 0.57], // pillar in the middle
    [0.06, 0.70, 0.24, 0.92], // shelf, bottom left
    [1.36, 0.08, 1.52, 0.26], // cupboard, top right
  ];

  const pts = [];
  const scatter = (n, x0, y0, x1, y1) => {
    for (let i = 0; i < n; i++) pts.push([x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0)]);
  };
  // Textured areas (lots of features) and blank walls (few).
  scatter(34, 0.15, 0.02, 0.62, 0.05);  // bookshelf on the top wall
  scatter(22, 1.55, 0.40, 1.58, 0.78);  // poster on the right wall
  scatter(5, 0.02, 0.10, 0.05, 0.60);   // blank left wall
  scatter(5, 0.40, 0.95, 1.50, 0.98);   // blank bottom wall
  scatter(4, 0.70, 0.02, 1.30, 0.05);   // blank part of the top wall
  for (const [x0, y0, x1, y1] of boxes) {
    // features along the box edges
    for (let i = 0; i < 7; i++) {
      const t = rand();
      const side = Math.floor(rand() * 4);
      const p = [
        [x0 + t * (x1 - x0), y0 - 0.01],
        [x0 + t * (x1 - x0), y1 + 0.01],
        [x0 - 0.01, y0 + t * (y1 - y0)],
        [x1 + 0.01, y0 + t * (y1 - y0)],
      ][side];
      pts.push(p);
    }
  }
  scatter(14, 1.05, 0.70, 1.25, 0.90);  // plant, bottom right

  // Box edges for occlusion tests
  const edges = boxes.flatMap(([x0, y0, x1, y1]) => [
    [x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0],
  ]);

  const crosses = (ax, ay, bx, by, [cx, cy, dx, dy]) => {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (d === 0) return false;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
    return t > 0 && t < 0.999 && u >= 0 && u <= 1;
  };

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  const visible = (x, y, heading) => {
    const out = [];
    for (const p of pts) {
      const dx = p[0] - x, dy = p[1] - y;
      const dist = Math.hypot(dx, dy);
      if (dist > RANGE) continue;
      if (Math.abs(wrap(Math.atan2(dy, dx) - heading)) > FOV / 2) continue;
      if (edges.some((e) => crosses(x, y, p[0], p[1], e))) continue;
      out.push(p);
    }
    return out;
  };

  // Robot state
  const robot = { x: 0.8, y: 0.22, heading: 0, goal: 0, t: 0 };
  const trail = [];
  let pointer = null;
  let frame = 0;

  const pathAt = (t) => [0.8 + 0.44 * Math.cos(t), 0.5 + 0.29 * Math.sin(t)];

  // Canvas sizing
  let scale = 1, ox = 0, oy = 0, dpr = 1;
  const resize = () => {
    dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const pad = 16;
    scale = Math.min((r.width - 2 * pad) / W, (r.height - 2 * pad) / H);
    ox = (r.width - W * scale) / 2;
    oy = (r.height - H * scale) / 2;
  };
  const sx = (x) => ox + x * scale;
  const sy = (y) => oy + y * scale;

  const colours = () => {
    const s = getComputedStyle(document.documentElement);
    const v = (n) => s.getPropertyValue(n).trim();
    return { ink: v("--ink"), muted: v("--muted"), accent: v("--accent"), rule: v("--rule"), warn: v("--warn") };
  };
  let C = colours();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { C = colours(); });

  const setPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer = [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
  };
  // On touch screens a tap points the camera for a few seconds.
  let release = 0;
  canvas.addEventListener("pointermove", setPointer);
  canvas.addEventListener("pointerdown", (e) => {
    setPointer(e);
    clearTimeout(release);
    if (e.pointerType !== "mouse") release = setTimeout(() => { pointer = null; }, 3000);
  });
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") pointer = null; });

  const update = (dt) => {
    if (!reduceMotion) {
      robot.t += dt * 0.12;
      [robot.x, robot.y] = pathAt(robot.t);
      if (frame % 3 === 0) {
        trail.push([robot.x, robot.y]);
        if (trail.length > 90) trail.shift();
      }
    }

    if (pointer) {
      robot.goal = Math.atan2(pointer[1] - robot.y, pointer[0] - robot.x);
    } else if (frame % 12 === 0) {
      // Active localisation, toy edition: look where the most landmarks are.
      let best = robot.goal, bestN = -1;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * 2 * Math.PI;
        // small bonus for not turning too far
        const n = visible(robot.x, robot.y, a).length - 2 * Math.abs(wrap(a - robot.heading));
        if (n > bestN) { bestN = n; best = a; }
      }
      robot.goal = best;
    }

    const diff = wrap(robot.goal - robot.heading);
    const maxTurn = (pointer ? 6 : 1.8) * dt;
    robot.heading = wrap(robot.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    frame++;
  };

  const draw = () => {
    const r = canvas.getBoundingClientRect();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    // Room and obstacles
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.rule;
    ctx.strokeRect(sx(0), sy(0), W * scale, H * scale);
    ctx.fillStyle = C.rule;
    for (const [x0, y0, x1, y1] of boxes) ctx.fillRect(sx(x0), sy(y0), (x1 - x0) * scale, (y1 - y0) * scale);

    // Trail
    ctx.fillStyle = C.muted;
    trail.forEach(([x, y], i) => {
      ctx.globalAlpha = (i / trail.length) * 0.35;
      ctx.beginPath();
      ctx.arc(sx(x), sy(y), 1.2, 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    const seen = visible(robot.x, robot.y, robot.heading);
    const ok = seen.length >= NEEDED;

    // Field of view
    ctx.beginPath();
    ctx.moveTo(sx(robot.x), sy(robot.y));
    ctx.arc(sx(robot.x), sy(robot.y), RANGE * scale, robot.heading - FOV / 2, robot.heading + FOV / 2);
    ctx.closePath();
    ctx.fillStyle = ok ? C.accent : C.warn;
    ctx.globalAlpha = 0.1;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Matches from the camera to the landmarks it sees
    ctx.strokeStyle = ok ? C.accent : C.warn;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    for (const [x, y] of seen) {
      ctx.moveTo(sx(robot.x), sy(robot.y));
      ctx.lineTo(sx(x), sy(y));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Landmarks
    const seenSet = new Set(seen);
    for (const p of pts) {
      const on = seenSet.has(p);
      ctx.fillStyle = on ? (ok ? C.accent : C.warn) : C.muted;
      ctx.globalAlpha = on ? 1 : 0.45;
      ctx.beginPath();
      ctx.arc(sx(p[0]), sy(p[1]), on ? 2.6 : 1.8, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Robot
    ctx.save();
    ctx.translate(sx(robot.x), sy(robot.y));
    ctx.rotate(robot.heading);
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.roundRect(-9, -6, 18, 12, 3);
    ctx.fill();
    ctx.fillStyle = ok ? C.accent : C.warn;
    ctx.fillRect(6, -3, 4, 6); // camera
    ctx.restore();

    statusEl.textContent = ok
      ? `${seen.length} landmarks in view · localised`
      : `${seen.length} landmarks in view · not enough`;
    statusEl.className = "status " + (ok ? "ok" : "lost");
  };

  let last = performance.now();
  let running = false;
  const loop = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  };
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  };

  resize();
  window.addEventListener("resize", resize);
  // Only animate while the map is on screen.
  new IntersectionObserver(([e]) => { e.isIntersecting ? start() : (running = false); }).observe(canvas);
})();
