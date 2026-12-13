import { CRITICAL_MARGIN, EDGE_MARGIN } from '@langplayer/shared';

export function transcriptPosition(
  cell: { y: number; height: number },
  offset: number,
  viewport: number,
) {
  const top = cell.y - offset;
  const bottom = top + cell.height;
  return {
    isNearEdge: top < viewport * EDGE_MARGIN || bottom > viewport * (1 - EDGE_MARGIN),
    isFullyOut: bottom < viewport * CRITICAL_MARGIN || top > viewport * (1 - CRITICAL_MARGIN),
    target: Math.max(0, cell.y + (cell.height - viewport) / 2),
  };
}
