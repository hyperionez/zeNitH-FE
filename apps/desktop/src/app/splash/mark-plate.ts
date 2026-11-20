export interface MarkPlate {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  margin: number;
  markWidth: number;
  markHeight: number;
}

const barNumbers = [1, 2, 3] as const;
const marginRatio = 0.25;

function paintColouredMark(
  mark: HTMLElement,
  image: CanvasImageSource,
  width: number,
  height: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  const style = getComputedStyle(mark);
  const read = (name: string) => style.getPropertyValue(name).trim();
  const fraction = (name: string) => Number.parseFloat(read(name)) / 100;
  const splitLeft = fraction("--brand-bar-split-1") * width;
  const splitRight = fraction("--brand-bar-split-2") * width;
  const columns = [
    [0, splitLeft],
    [splitLeft, splitRight],
    [splitRight, width],
  ] as const;

  barNumbers.forEach((bar, index) => {
    const gradient = context.createLinearGradient(
      0,
      fraction(`--brand-bar-${String(bar)}-start`) * height,
      0,
      fraction(`--brand-bar-${String(bar)}-end`) * height,
    );
    gradient.addColorStop(0, read(`--brand-bar-${String(bar)}-top`));
    gradient.addColorStop(1, read(`--brand-bar-${String(bar)}-bottom`));
    const [left, right] = columns[index];
    context.fillStyle = gradient;
    context.fillRect(left, 0, right - left, height);
  });
  context.globalCompositeOperation = "destination-in";
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

export function paintMarkPlate(
  mark: HTMLElement,
  image: CanvasImageSource,
  ink: string,
  pixelRatio: number,
): MarkPlate | null {
  const box = mark.getBoundingClientRect();
  const markWidth = Math.round(box.width * pixelRatio);
  const markHeight = Math.round(box.height * pixelRatio);
  if (markWidth === 0 || markHeight === 0) {
    return null;
  }
  const margin = Math.round(markHeight * marginRatio);
  const colouredMark = paintColouredMark(mark, image, markWidth, markHeight);
  const canvas = document.createElement("canvas");
  canvas.width = markWidth + 2 * margin;
  canvas.height = markHeight + 2 * margin;
  const context = canvas.getContext("2d");
  if (!colouredMark || !context) {
    return null;
  }
  context.fillStyle = ink;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(colouredMark, margin, margin);
  return {
    canvas,
    left: Math.round(box.left * pixelRatio) - margin,
    top: Math.round(box.top * pixelRatio) - margin,
    margin,
    markWidth,
    markHeight,
  };
}
