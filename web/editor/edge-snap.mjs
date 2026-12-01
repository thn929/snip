// Screen-space thresholds keep flick behavior consistent at every image zoom.
export function releaseVelocity(samples, releasedAt) {
  const recent = samples.filter((point) => point.time >= releasedAt - 100);
  if (recent.length < 2) return { x: 0, y: 0 };
  const first = recent[0],
    last = recent[recent.length - 1];
  const dt = last.time - first.time;
  if (dt < 8) return { x: 0, y: 0 };
  return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
}
export function edgeSnapTarget(position, screenExtent, velocity, edge) {
  if (screenExtent <= 0 || ![0, 1].includes(edge)) return null;
  const outward = edge === 0 ? -velocity : velocity;
  const distance = Math.abs(edge - position) * screenExtent;
  if (outward < 0.65 || distance < 0.5) return null;
  if (distance > Math.min(96, screenExtent * 0.25) || distance > outward * 160)
    return null;
  return edge;
}
