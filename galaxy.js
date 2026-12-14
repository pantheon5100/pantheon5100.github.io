(() => {
  const canvas = document.getElementById('galaxy');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

  // Cache the bright cores and diffuse halos. Drawing gradients per star per
  // frame would make the densest part of the Milky Way expensive to disturb.
  function sprite(color, flare = false) {
    const image = document.createElement('canvas');
    const r = flare ? 192 : 32;
    image.width = image.height = 2 * r;
    const brush = image.getContext('2d');
    brush.translate(r, r);
    const glow = brush.createRadialGradient(0, 0, 0, 0, 0, r);
    glow.addColorStop(0, 'white');
    glow.addColorStop(0.066, '#ffffffed');
    glow.addColorStop(0.15, color + 'ba');
    glow.addColorStop(0.26, color + '42');
    glow.addColorStop(0.53, color + '10');
    glow.addColorStop(1, color + '00');
    brush.fillStyle = glow;
    brush.fillRect(-r, -r, r * 2, r * 2);
    if (flare) {
      brush.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        brush.save();
        brush.scale(1, 0.05);
        brush.fillRect(-r, -r, r * 2, r * 2);
        brush.restore();
        brush.rotate(Math.PI / 2);
      }
    }
    return image;
  }

  const colors = ['#439dff', '#80c5ff', '#c3e1ff', '#ffbf8e'].map(c => sprite(c));
  const beacon = sprite('#5dbaff', true);
  const stars = [];
  let width, height, radius, ratio;
  let pointer = null;
  let frame = 0;
  let lastTime = 0;

  function populate() {
    // A fixed seed keeps the constellation stable across viewport changes.
    let seed = 5100;
    function random() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    stars.length = 0;
    const crest = clamp(height * 0.105, 66, 128);
    const bend = Math.min(height * 0.41, width * 0.21 + height * 0.064);
    const scale = clamp(Math.sqrt(width / 1400), 0.73, 1.25);
    const count = Math.round(clamp(width * height / 165, 2200, 12500));

    function add(x, y, size, opacity, image) {
      stars.push({ x, y, size, opacity, image, depth: random(), dx: 0, dy: 0, vx: 0, vy: 0 });
    }

    for (let i = 0; i < count; i++) {
      const u = random() * 2 - 1;
      const x = width * (u + 1) / 2;
      const sky = random() < 0.19;
      const depth = random() ** 2.1;
      const scatter = random() + random() + random() - 1.5;
      const ridge = crest + bend * (0.87 * u ** 2 + 0.13 * u ** 4);
      const y = sky ? random() * height :
        ridge + height * (scatter * 0.046 + depth * (0.57 - 0.13 * u ** 2));

      const bright = random() ** 3;
      const giant = random() < 0.011;
      const size = scale * (3.6 + 9.3 * bright + (giant ? 22 : 0));
      const fade = (sky ? 0.55 : 1 - depth * 0.69) * (1 - 0.45 * u ** 8);
      const opacity = giant ? 0.96 : (0.4 + random() * 0.6) * fade;
      const tint = random();
      const image = giant && tint < 0.55 ? colors[3] :
        colors[tint < 0.1 ? 3 : tint < 0.33 ? 2 : tint < 0.66 ? 1 : 0];
      add(x, y, size, opacity, image);
    }
    add(width / 2, crest - 14, scale * 116, 1, beacon);
  }

  function schedule() {
    if (!frame && !document.hidden && !motion.matches) frame = requestAnimationFrame(draw);
  }

  // Clip in device pixels so fractional screen scales leave no seams. Most of
  // the sky stays completely untouched as the pointer passes through a region.
  function paint(left, top, right, bottom) {
    ctx.save();
    ctx.beginPath();
    const x = Math.floor(left * ratio);
    const y = Math.floor(top * ratio);
    ctx.rect(x, y, Math.ceil(right * ratio) - x, Math.ceil(bottom * ratio) - y);
    ctx.clip();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(ratio, ratio);
    for (const star of stars) {
      const cx = star.x + star.dx;
      const cy = star.y + star.dy;
      const margin = star.size * 1.5 + 2;
      if (cx + margin < left || cx - margin > right ||
          cy + margin < top || cy - margin > bottom) continue;

      const light = Math.min(1, Math.sqrt(star.dx ** 2 + star.dy ** 2) * 3 / radius);
      const size = star.size * (1 + 0.42 * light);
      ctx.globalAlpha = Math.min(1, star.opacity * (1 + 1.6 * light));
      ctx.drawImage(star.image, cx - size, cy - size, 2 * size, 2 * size);
    }
    ctx.restore();
  }

  function draw(now) {
    frame = 0;
    const dt = clamp((now - lastTime) / 1000, 1 / 240, 1 / 30);
    const damping = Math.exp(-21 * dt);
    lastTime = now;
    let left = width, top = height, right = 0, bottom = 0;
    let moving = false;

    for (const star of stars) {
      let targetX = 0;
      let targetY = 0;
      if (pointer) {
        const x = star.x - pointer.x;
        const y = star.y - pointer.y;
        const distance = Math.sqrt(x * x + y * y);
        if (distance < radius) {
          // Mix radial and tangential motion. Nearby stars sweep farther
          // than distant ones, leaving a loose spiral around the pointer.
          const strength = star.image === beacon ? 0.12 : 0.05 + 0.7 * star.depth;
          const force = strength * (1 - distance / radius) ** 2 / (distance / radius + 0.1);
          targetX = (0.8 * x - y) * force;
          targetY = (0.8 * y + x) * force;
        }
      }
      if (targetX === star.dx && targetY === star.dy && !star.vx && !star.vy) continue;

      // Damped springs bring displaced stars home, even after a quick swipe.
      const oldX = star.dx;
      const oldY = star.dy;
      star.vx = (star.vx + (targetX - star.dx) * 370 * dt) * damping;
      star.vy = (star.vy + (targetY - star.dy) * 370 * dt) * damping;
      star.dx += star.vx * dt;
      star.dy += star.vy * dt;
      if (Math.abs(targetX - star.dx) + Math.abs(targetY - star.dy) < 0.06 &&
          Math.abs(star.vx) + Math.abs(star.vy) < 1) {
        star.dx = targetX;
        star.dy = targetY;
        star.vx = star.vy = 0;
      } else {
        moving = true;
      }

      const margin = star.size * 1.5 + 2;
      left = Math.min(left, star.x + Math.min(oldX, star.dx) - margin);
      right = Math.max(right, star.x + Math.max(oldX, star.dx) + margin);
      top = Math.min(top, star.y + Math.min(oldY, star.dy) - margin);
      bottom = Math.max(bottom, star.y + Math.max(oldY, star.dy) + margin);
    }
    if (right > left) paint(left, top, right, bottom);
    if (moving) schedule();
  }

  function resize() {
    cancelAnimationFrame(frame);
    frame = 0;
    pointer = null;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    // Bound the backing store on high-density and ultra-wide displays.
    ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3500000 / (width * height)));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.globalCompositeOperation = 'lighter';
    radius = clamp(Math.min(width, height) * 0.28, 100, 235);
    populate();
    paint(0, 0, width, height);
  }

  function release() {
    pointer = null;
    schedule();
  }

  function stir(event) {
    if (motion.matches || !event.isPrimary) return;
    pointer = { x: event.clientX, y: event.clientY };
    schedule();
  }

  canvas.hidden = false;
  resize();
  window.addEventListener('resize', resize);
  motion.addEventListener('change', resize);
  window.addEventListener('pointermove', stir, { passive: true });
  window.addEventListener('pointerdown', stir, { passive: true });
  window.addEventListener('pointerup', event => {
    if (event.pointerType !== 'mouse') release();
  });
  window.addEventListener('pointercancel', release);
  document.documentElement.addEventListener('pointerleave', release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
})();
