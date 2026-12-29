/**
 * Where a drop lands in a grid that reads left to right, top to bottom: the
 * index of the first card that comes after the pointer, or the number of
 * cards when it is past them all.
 */
export function gridIndex(cards: Iterable<Element>, x: number, y: number): number {
  const list = [...cards]
  const hit = list.findIndex((card) => {
    const r = card.getBoundingClientRect()
    return y < r.top || (y <= r.bottom && x < r.left + r.width / 2)
  })
  return hit < 0 ? list.length : hit
}
