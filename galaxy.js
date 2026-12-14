(() => {
  const sky = document.getElementById('galaxy');
  const canvas = sky.querySelector('canvas');
  const toggle = document.getElementById('sky-motion');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

  // Cache the bright cores and diffuse halos. Drawing gradients per star per
  // frame would make the densest part of the Milky Way expensive to disturb.
  function sprite(color, flare = false) {
    const image = document.createElement('canvas');
    const r = flare ? 96 : 16;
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
  // Index stars in disc coordinates. Rotation never invalidates this grid.
  const cellSize = 96;
  const cells = [];
  const active = new Set();
  let columns;
  let buildFrame = 0;
  let resizeTimer;
  let ready = false;
  let scrolling = false;
  let scrollTimer;
  // A time-lapse of the apparent rotation of the night sky. The compositor
  // turns one pre-rendered disc; idle motion needs no JS frame loop.
  const period = 9 * 60 * 1000;
  const turn = canvas.animate(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
    { duration: period, iterations: Infinity }
  );
  let paused = false;
  let side, poleX, poleY, radius, ratio, releaseTimer;
  let pointer = null;
  let frame = 0;
  let lastTime = 0;

  function visit(left, top, right, bottom, callback) {
    const x0 = Math.max(0, Math.floor(left / cellSize));
    const y0 = Math.max(0, Math.floor(top / cellSize));
    const x1 = Math.min(columns - 1, Math.floor(right / cellSize));
    const y1 = Math.min(columns - 1, Math.floor(bottom / cellSize));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) callback(cells[y * columns + x]);
    }
  }

  function populate(width, height, orbit) {
    let seed = 5100;
    function random() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    active.clear();
    canvas.style.visibility = motion.matches ? 'hidden' : 'visible';
    columns = Math.ceil(side / cellSize);
    cells.length = 0;
    for (let i = 0; i < columns * columns; i++) cells.push([]);
    const scale = clamp(Math.sqrt(width / 1400), 0.73, 1.25) * 1.12;
    const count = Math.round(clamp(2 * Math.PI * orbit * height / 390, 3500, 14500));

    function add(angle, distance, size, opacity, image) {
      const x = side / 2 + distance * Math.sin(angle);
      const y = side / 2 - distance * Math.cos(angle);
      const star = { x, y, size, opacity, image, depth: random(), dx: 0, dy: 0, vx: 0, vy: 0 };
      const index = Math.floor(y / cellSize) * columns + Math.floor(x / cellSize);
      cells[index].push(star);
      render(star);
    }

    // A narrow, bright ridge with progressively fainter stars toward the pole.
    // Sample the entire circle so no stars need to wrap at the screen edges.
    function addStar() {
      const angle = random() * Math.PI * 2;
      const field = random() < 0.2;
      const depth = random() ** 2.1;
      const scatter = random() + random() + random() - 1.5;
      const distance = field ? Math.sqrt(random()) * (side / 2 - 40) :
        orbit - height * (scatter * 0.046 + depth * 0.57);
      const bright = random() ** 3;
      const giant = random() < 0.011;
      const size = scale * (3.6 + 9.3 * bright + (giant ? 22 : 0));
      const fade = field ? 0.5 : 1 - depth * 0.69;
      const taper = field ? 1 : Math.min(1, (1 - depth) * 4);
      const opacity = taper * (giant ? 0.96 : (0.4 + random() * 0.6) * fade);
      const tint = random();
      const image = tint < (giant ? 0.55 : 0.1) ? colors[3] :
        colors[tint < 0.33 ? 2 : tint < 0.66 ? 1 : 0];
      add(angle, distance, size, opacity, image);
    }

    // Draw the first sky in short batches so input and scrolling can run
    // between them. Once complete the compositor handles rotation alone.
    let drawn = 0;
    function batch() {
      const deadline = performance.now() + 4;
      do {
        const end = Math.min(count, drawn + 96);
        for (; drawn < end; drawn++) addStar();
      } while (drawn < count && performance.now() < deadline);
      if (drawn < count) {
        buildFrame = requestAnimationFrame(batch);
        return;
      }
      for (const angle of [0, 1.67, 3.08, 4.74]) {
        add(angle, orbit + 14, scale * 103, 1, beacon);
      }
      canvas.style.visibility = 'visible';
      ready = true;
      buildFrame = 0;
    }
    buildFrame = requestAnimationFrame(batch);
  }

  function render(star) {
    const light = Math.min(1, Math.sqrt(star.dx ** 2 + star.dy ** 2) * 3 / radius);
    const size = star.size * (1 + 0.42 * light);
    ctx.globalAlpha = Math.min(1, star.opacity * (1 + 1.6 * light));
    ctx.drawImage(star.image, star.x + star.dx - size, star.y + star.dy - size, 2 * size, 2 * size);
  }

  function schedule() {
    if (ready && !scrolling && !frame && !document.hidden && !motion.matches) frame = requestAnimationFrame(draw);
  }

  // Clip in device pixels so fractional screen scales leave no seams. Most of
  // the sky stays completely untouched as the pointer passes through a region.
  function paint(left, top, right, bottom) {
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath();
    const x = Math.floor(left * ratio);
    const y = Math.floor(top * ratio);
    const w = Math.ceil(right * ratio) - x;
    const h = Math.ceil(bottom * ratio) - y;
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.clearRect(x, y, w, h);
    ctx.scale(ratio, ratio);
    // The dirty region already includes every displaced star. Allow for
    // stationary halos (including the four large flares) crossing its edges.
    visit(left - 170, top - 170, right + 170, bottom + 170, cell => {
      for (const star of cell) {
        const margin = star.size * 1.5 + 3;
        const cx = star.x + star.dx;
        const cy = star.y + star.dy;
        if (cx + margin < left || cx - margin > right ||
            cy + margin < top || cy - margin > bottom) continue;
        render(star);
      }
    });
    ctx.restore();
  }

  function draw(now) {
    frame = 0;
    const dt = clamp((now - lastTime) / 1000, 1 / 240, 1 / 30);
    const damping = Math.exp(-21 * dt);
    lastTime = now;
    let left = side, top = side, right = 0, bottom = 0;

    // Map the pointer back into the rotating disc so the wake follows the
    // cursor even after the sky has completed a large fraction of a turn.
    let px, py;
    if (pointer) {
      const angle = (turn.currentTime % period) * 2 * Math.PI / period;
      const x = pointer.x - poleX;
      const y = pointer.y - poleY;
      px = side / 2 + x * Math.cos(angle) + y * Math.sin(angle);
      py = side / 2 - x * Math.sin(angle) + y * Math.cos(angle);
      visit(px - radius, py - radius, px + radius, py + radius, cell => {
        if (cell.length) active.add(cell);
      });
    }

    for (const cell of active) {
      let displaced = false;
      for (const star of cell) {
        let targetX = 0;
        let targetY = 0;
        if (pointer) {
          const x = star.x - px;
          const y = star.y - py;
          const distance = Math.sqrt(x * x + y * y);
          if (distance < radius) {
            displaced = true;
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
          displaced = true;
        }

        const margin = star.size * 1.5 + 2;
        left = Math.min(left, star.x + Math.min(oldX, star.dx) - margin);
        right = Math.max(right, star.x + Math.max(oldX, star.dx) + margin);
        top = Math.min(top, star.y + Math.min(oldY, star.dy) - margin);
        bottom = Math.max(bottom, star.y + Math.max(oldY, star.dy) + margin);
      }
      if (!displaced) active.delete(cell);
    }
    if (right > left) paint(left, top, right, bottom);
    if (active.size) schedule();
  }

  function resize() {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(buildFrame);
    ready = false;
    frame = 0;
    pointer = null;
    const width = sky.clientWidth;
    const height = sky.clientHeight;
    if (!width || !height) return;
    const orbit = Math.max(width * 0.71, height * 0.8);
    poleX = width / 2;
    poleY = orbit + clamp(height * 0.105, 66, 128);
    side = Math.ceil(2 * (orbit + Math.max(160, height * 0.1)));
    canvas.style.width = canvas.style.height = side + 'px';
    canvas.style.left = poleX - side / 2 + 'px';
    canvas.style.top = poleY - side / 2 + 'px';
    // Bound texture uploads on high-density and ultra-wide screens.
    canvas.width = canvas.height = Math.min(2048, Math.round(side * Math.min(1.15, window.devicePixelRatio || 1)));
    ratio = canvas.width / side;
    ctx.globalCompositeOperation = 'lighter';
    ctx.scale(ratio, ratio);
    radius = clamp(Math.min(width, height) * 0.21, 85, 165);
    populate(width, height, orbit);
  }

  function playback() {
    if (motion.matches || paused || document.hidden) turn.pause();
    else turn.play();
    toggle.hidden = motion.matches;
    toggle.classList.toggle('paused', paused);
    toggle.title = paused ? 'Resume sky rotation' : 'Pause sky rotation';
    toggle.setAttribute('aria-label', toggle.title);
    release();
  }

  function release() {
    clearTimeout(releaseTimer);
    pointer = null;
    schedule();
  }

  function stir(event) {
    if (!ready || scrolling || motion.matches || !event.isPrimary) return;
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(release, 220);
    pointer = { x: event.clientX, y: event.clientY };
    schedule();
  }

  sky.hidden = false;
  toggle.addEventListener('click', () => {
    paused = !paused;
    playback();
  });
  resize();
  playback();
  // Leave the compositor free to scroll. Resume any unfinished wake once
  // scrolling ends, without restarting rotation or rebuilding the disc.
  window.addEventListener('scroll', () => {
    if (!scrolling) {
      scrolling = true;
      cancelAnimationFrame(frame);
      frame = 0;
      pointer = null;
    }
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrolling = false;
      if (active.size) schedule();
    }, 120);
  }, { passive: true });
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 160);
  });
  motion.addEventListener('change', () => {
    resize();
    playback();
  });
  window.addEventListener('pointermove', stir, { passive: true });
  window.addEventListener('pointerdown', stir, { passive: true });
  window.addEventListener('pointerup', event => {
    if (event.pointerType !== 'mouse') release();
  });
  window.addEventListener('pointercancel', release);
  document.documentElement.addEventListener('pointerleave', release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', playback);
})();
