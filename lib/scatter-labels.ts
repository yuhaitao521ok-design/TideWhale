/** 散点图标签避让：给每个点找一个不压住别的标签 / 别的点的位置，找不到就不显示。 */

export interface LabelPoint {
  id: string;
  /** 画布坐标 */
  x: number;
  y: number;
}

export interface LabelPlacement {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const CHAR_WIDTH = 7.2;
const ASCENT = 9;
const DESCENT = 2;
const DOT_RADIUS = 5;

const overlaps = (a: LabelBox, b: LabelBox) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** points 按优先级排好；依次尝试右、左、上、下。blocked 是不能压住的区域（如象限名称） */
export function placeLabels(
  points: LabelPoint[],
  bounds: LabelBox,
  blocked: LabelBox[] = [],
): Map<string, LabelPlacement> {
  const taken = [...blocked];
  const placed = new Map<string, LabelPlacement>();
  const dots = points.map((point) => ({
    id: point.id,
    box: {
      left: point.x - DOT_RADIUS,
      right: point.x + DOT_RADIUS,
      top: point.y - DOT_RADIUS,
      bottom: point.y + DOT_RADIUS,
    },
  }));

  for (const point of points) {
    const width = point.id.length * CHAR_WIDTH;
    const candidates: LabelPlacement[] = [
      { x: point.x + 8, y: point.y + 4, anchor: "start" },
      { x: point.x - 8, y: point.y + 4, anchor: "end" },
      { x: point.x, y: point.y - 9, anchor: "middle" },
      { x: point.x, y: point.y + 17, anchor: "middle" },
    ];
    for (const candidate of candidates) {
      const left =
        candidate.anchor === "start"
          ? candidate.x
          : candidate.anchor === "end"
            ? candidate.x - width
            : candidate.x - width / 2;
      const box = {
        left,
        right: left + width,
        top: candidate.y - ASCENT,
        bottom: candidate.y + DESCENT,
      };
      const inside =
        box.left >= bounds.left &&
        box.right <= bounds.right &&
        box.top >= bounds.top &&
        box.bottom <= bounds.bottom;
      if (!inside || taken.some((item) => overlaps(item, box))) continue;
      if (dots.some((dot) => dot.id !== point.id && overlaps(dot.box, box))) continue;
      taken.push(box);
      placed.set(point.id, candidate);
      break;
    }
  }
  return placed;
}
