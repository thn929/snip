// Resist zooming below fit, allowing at most 22% undershoot while pinching.
export function elasticScale(requested, minimum, maximum) {
  if (requested >= minimum) return Math.min(requested, maximum);
  const undershoot = Math.max(0, 1 - requested / minimum);
  return minimum * (1 - 0.22 * (1 - Math.exp(-undershoot / 0.22)));
}

// A critically damped spring: settles smoothly without overshooting fit padding.
export function fitSpringProgress(elapsed) {
  if (elapsed >= 600) return 1;
  const time = Math.max(0, elapsed) / 1000;
  return 1 - (1 + 18 * time) * Math.exp(-18 * time);
}
