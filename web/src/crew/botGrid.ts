/** The Bots grid's most columns: fewer bots shown fill the width between them. */
export const BOT_COLS = 3;
/** The narrowest a Bot tile gets before the grid drops a column (3 → 2 → 1). */
export const BOT_COL_WIDTH = 150;
/** `.crew-side-bots-grid`'s gap. */
export const BOT_GAP = 2;
/** What the crew list takes off its own width before the grid: `.crew-side-list`'s 8 px padding each side and `.crew-side`'s 1 px border. */
export const BOT_GRID_INSET = 17;

/**
 * How many columns the Bots grid shows: as many ~150 px columns as fit the grid's width (`inner`, else the crew list's
 * width less its padding and border), at most three, and never more than there are tiles, so they always fill the row.
 */
export function botColumns(sideWidth: number, count: number, inner = sideWidth - BOT_GRID_INSET): number {
  const room = Math.max(0, inner);
  const fitting = Math.max(1, Math.min(BOT_COLS, Math.floor((room + BOT_GAP) / (BOT_COL_WIDTH + BOT_GAP))));
  return Math.max(1, Math.min(count, fitting));
}
