// Where a small popover goes beside the button that opened it (the deck's speed presets and
// volume, the top bar's "More" menu): centred on the button and kept `margin` px inside the
// viewport, on the preferred side unless only the other side has room for it.
// anchor: the button's DOMRect; size: {width, height} of the open popover; viewport: {width, height}.
export function placePopover(anchor, size, viewport, { side = "above", gap = 8, margin = 8 } = {}) {
  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const left = Math.min(maxLeft, Math.max(margin, anchor.left + anchor.width / 2 - size.width / 2));
  const above = anchor.top - gap - size.height;
  const below = anchor.bottom + gap;
  const roomAbove = above >= margin;
  const roomBelow = below + size.height <= viewport.height - margin;
  let top;
  if (side === "below") top = roomBelow || !roomAbove ? below : above;
  else top = roomAbove || !roomBelow ? above : below;
  const maxTop = Math.max(margin, viewport.height - size.height - margin);
  top = Math.min(maxTop, Math.max(margin, top));
  return { left: Math.round(left), top: Math.round(top) };
}
