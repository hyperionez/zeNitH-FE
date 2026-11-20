interface Fragment {
  left: number;
  top: number;
  delay: number;
  duration: number;
  travelX: number;
  travelY: number;
  spin: number;
}

export interface Shatter {
  draw: (elapsed: number, surface: CanvasImageSource) => void;
}

const minimumFragment = 24;
const maximumFragment = 40;
const fragmentsAcrossShortSide = 24;
const outwardStagger = 0.45;
const staggerJitter = 50;

function smoothOut(progress: number) {
  return 1 - (1 - progress) ** 3;
}

export function createShatter(
  canvas: HTMLCanvasElement,
  origin: { x: number; y: number },
  pixelRatio: number,
  totalDuration: number,
): Shatter | null {
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  const { width, height } = canvas;
  const cssSize = Math.min(
    maximumFragment,
    Math.max(
      minimumFragment,
      Math.round(
        Math.min(width, height) / pixelRatio / fragmentsAcrossShortSide,
      ),
    ),
  );
  const size = Math.round(cssSize * pixelRatio);
  const farthest = Math.max(
    Math.hypot(origin.x, origin.y),
    Math.hypot(width - origin.x, origin.y),
    Math.hypot(origin.x, height - origin.y),
    Math.hypot(width - origin.x, height - origin.y),
  );
  const maximumDelay = totalDuration * outwardStagger;
  const fragmentDuration = totalDuration - maximumDelay - staggerJitter;
  const fragments: Fragment[] = [];

  for (let top = 0; top < height; top += size) {
    for (let left = 0; left < width; left += size) {
      const offsetX = left + size / 2 - origin.x;
      const offsetY = top + size / 2 - origin.y;
      const distance = Math.hypot(offsetX, offsetY);
      const angle = Math.atan2(offsetY, offsetX) + (Math.random() - 0.5) * 0.9;
      const travel = (90 + Math.random() * 150) * pixelRatio;
      fragments.push({
        left,
        top,
        delay:
          (distance / farthest) * maximumDelay + Math.random() * staggerJitter,
        duration: fragmentDuration,
        travelX: Math.cos(angle) * travel,
        travelY: Math.sin(angle) * travel + 30 * pixelRatio,
        spin: (Math.random() - 0.5) * 1.3,
      });
    }
  }

  return {
    draw: (elapsed, surface) => {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.clearRect(0, 0, width, height);
      for (const fragment of fragments) {
        const progress = Math.min(
          1,
          Math.max(0, (elapsed - fragment.delay) / fragment.duration),
        );
        if (progress >= 1) {
          continue;
        }
        if (progress === 0) {
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.globalAlpha = 1;
          context.drawImage(
            surface,
            fragment.left,
            fragment.top,
            size,
            size,
            fragment.left,
            fragment.top,
            size,
            size,
          );
          continue;
        }
        const eased = smoothOut(progress);
        const rotation = fragment.spin * eased;
        const scale = 1 - 0.15 * eased;
        const cos = Math.cos(rotation) * scale;
        const sin = Math.sin(rotation) * scale;
        context.setTransform(
          cos,
          sin,
          -sin,
          cos,
          fragment.left + size / 2 + fragment.travelX * eased,
          fragment.top + size / 2 + fragment.travelY * eased,
        );
        context.globalAlpha = 1 - progress * progress;
        context.drawImage(
          surface,
          fragment.left,
          fragment.top,
          size,
          size,
          -size / 2,
          -size / 2,
          size,
          size,
        );
      }
    },
  };
}
