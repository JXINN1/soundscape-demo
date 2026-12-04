/**
 * Marker HTML that is not part of the mood layer. Memory/place pins, cluster pins, badges and zones are drawn by
 * src/lib/map/moodLayer.ts (mood kit v2); this file keeps the manual pin used when choosing a spot on the map.
 */
export function pinPickerHtml(): string {
  return `<span class="ss-pin" role="img" aria-label="Manually placed pin"><span class="ss-pin-head"></span></span>`;
}
