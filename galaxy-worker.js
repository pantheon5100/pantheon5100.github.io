// Canvas fallback for browsers without accelerated WebGL. The visible surface
// stays in the worker, so no full-frame bitmap crosses threads during a swipe.
let surface, ctx, sprites;
self.onmessage = ({ data }) => {
  if (data.surface) {
    surface = data.surface;
    ctx = surface.getContext('2d');
    sprites = data.sprites.map(pixels => {
      const image = new OffscreenCanvas(pixels.width, pixels.height);
      image.getContext('2d').putImageData(pixels, 0, 0);
      return image;
    });
    return;
  }

  const { pixels, ratio, stars, x, y, w, h } = data;
  if (surface.width !== pixels || surface.height !== pixels) {
    surface.width = surface.height = pixels;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.clearRect(x, y, w, h);
  ctx.scale(ratio, ratio);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < stars.length; i += 5) {
    const size = stars[i + 2];
    ctx.globalAlpha = stars[i + 3];
    ctx.drawImage(sprites[stars[i + 4]], stars[i] - size, stars[i + 1] - size, size * 2, size * 2);
  }
  ctx.restore();
  self.postMessage('done');
};
