// How a pose sits on the stage: how big its picture is and how high it stands. Set once per pose
// in the library, so a bust-up and a full-length pose drawn on different canvases still match.
// The story keeps it as pose.fit = { size, lift }. A pose without it is drawn at size 1, lift 0.

export const DEFAULT_FIT = { size: 1, lift: 0 };
const SIZE = [0.5, 1.5], LIFT = [-20, 30];

const clamp = (v, [low, high]) => Math.min(high, Math.max(low, v));

export const fitOf = pose => ({ ...DEFAULT_FIT, ...pose?.fit });

// The feet stay on the same line; scaling grows up from there and lift moves the picture up.
export const fitStyle = pose => {
  const { size, lift } = fitOf(pose);
  return `transform:translateY(${-lift}%) scale(${size})`;
};

// One press of a sizing button: smaller, bigger, higher, lower, or back to the default.
export function adjust(fit, action) {
  if (action === 'reset') return { ...DEFAULT_FIT };
  if (action === 'size-' || action === 'size+') {
    const step = action === 'size+' ? 0.1 : -0.1;
    return { ...fit, size: clamp(Math.round((fit.size + step) * 10) / 10, SIZE) };
  }
  return { ...fit, lift: clamp(fit.lift + (action === 'lift+' ? 5 : -5), LIFT) };
}

// Returns a copy of the pose with this fit. A default fit is left out of the story.
export function setFit(pose, fit) {
  const next = { ...pose };
  if (fit.size === DEFAULT_FIT.size && fit.lift === DEFAULT_FIT.lift) delete next.fit;
  else next.fit = { size: fit.size, lift: fit.lift };
  return next;
}
