const cutoutCache = new Map<string, Promise<string>>();

/**
 * Converts a studio white-background comic character illustration into an
 * alpha-transparent cut-out PNG data URL using edge flood-fill so interior
 * whites (eyes, teeth, white t-shirt/collar) remain 100% opaque.
 * Results are cached per source URL for instant expression switching.
 */
export function createTransparentCutout(src: string): Promise<string> {
  const existing = cutoutCache.get(src);
  if (existing) return existing;

  const promise = new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }

        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;
        const totalPixels = w * h;
        const visited = new Uint8Array(totalPixels);
        const isBg = new Uint8Array(totalPixels);

        const isNearWhite = (idx: number): boolean => {
          const offset = idx * 4;
          const r = data[offset];
          const g = data[offset + 1];
          const b = data[offset + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          return r >= 232 && g >= 232 && b >= 232 && max - min <= 26;
        };

        const queue = new Int32Array(totalPixels);
        let head = 0;
        let tail = 0;

        const enqueueIfWhite = (x: number, y: number) => {
          const idx = y * w + x;
          if (!visited[idx] && isNearWhite(idx)) {
            visited[idx] = 1;
            isBg[idx] = 1;
            queue[tail++] = idx;
          }
        };

        for (let x = 0; x < w; x++) {
          enqueueIfWhite(x, 0);
          enqueueIfWhite(x, h - 1);
        }
        for (let y = 1; y < h - 1; y++) {
          enqueueIfWhite(0, y);
          enqueueIfWhite(w - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          const x = idx % w;
          const y = (idx - x) / w;

          if (x > 0) {
            const left = idx - 1;
            if (!visited[left] && isNearWhite(left)) {
              visited[left] = 1;
              isBg[left] = 1;
              queue[tail++] = left;
            }
          }
          if (x < w - 1) {
            const right = idx + 1;
            if (!visited[right] && isNearWhite(right)) {
              visited[right] = 1;
              isBg[right] = 1;
              queue[tail++] = right;
            }
          }
          if (y > 0) {
            const up = idx - w;
            if (!visited[up] && isNearWhite(up)) {
              visited[up] = 1;
              isBg[up] = 1;
              queue[tail++] = up;
            }
          }
          if (y < h - 1) {
            const down = idx + w;
            if (!visited[down] && isNearWhite(down)) {
              visited[down] = 1;
              isBg[down] = 1;
              queue[tail++] = down;
            }
          }
        }

        for (let idx = 0; idx < totalPixels; idx++) {
          const offset = idx * 4;
          if (isBg[idx]) {
            data[offset + 3] = 0;
            continue;
          }

          const x = idx % w;
          const y = (idx - x) / w;
          const touchesBg =
            (x > 0 && isBg[idx - 1]) ||
            (x < w - 1 && isBg[idx + 1]) ||
            (y > 0 && isBg[idx - w]) ||
            (y < h - 1 && isBg[idx + w]);

          if (touchesBg) {
            const r = data[offset];
            const g = data[offset + 1];
            const b = data[offset + 2];
            const lum = (r + g + b) / 3;
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum > 185 && chroma < 28) {
              const alpha = Math.max(0, Math.min(255, Math.round((242 - lum) * 3.8)));
              data[offset + 3] = alpha;
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });

  cutoutCache.set(src, promise);
  return promise;
}
