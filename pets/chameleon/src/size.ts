import { viewportCell } from '@pawge/kit-render-2d';

/** CSS px per art pixel at scale 1 (PixelPack.pixelScale) */
export const PIXEL_SCALE = 2;

/**
 * How big its body really is on this screen (1 = heightPx). Every art pixel covers a whole number of screen pixels, so at
 * 125% (a common laptop setting) it is drawn a fifth larger than heightPx, at 110% a little smaller. Everything measured
 * against its body goes by this, not by viewport.scale: how far it hangs down, how much room it takes, where its mouth is.
 */
export function drawnScale(viewport: { readonly scale: number; readonly dpr: number }): number {
  return viewportCell(PIXEL_SCALE, viewport) / PIXEL_SCALE;
}
