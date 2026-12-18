/** What floats over the 3D view itself: which conversation zone you're in.
 * Everything you can click lives in the bottom bar (BottomBar.tsx). */
export function Hud({ zoneLabel }: { zoneLabel: string | null }) {
  return <div className="hud">{zoneLabel && <div className="hud__zone">🗨️ {zoneLabel}</div>}</div>;
}
