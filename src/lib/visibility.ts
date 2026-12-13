export interface HideInputs {
  userHidden: boolean;
  fullscreen: boolean;
  hideFullscreen: boolean;
  idle: boolean;
  hideIdle: boolean;
  /** On first run the widget stays visible until something has played, so it never looks broken. */
  seenTrack: boolean;
}

export function shouldHide(i: HideInputs): boolean {
  if (i.userHidden) return true;
  if (i.hideFullscreen && i.fullscreen) return true;
  return i.hideIdle && i.idle && i.seenTrack;
}

export const sizeClass = (scale: number): "s" | "m" | "l" => (scale < 0.85 ? "s" : scale >= 1.25 ? "l" : "m");
