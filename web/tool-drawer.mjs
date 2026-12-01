import "./vendor/interact-1.10.29.js";

// Interact owns pointer capture, drag thresholds and velocity. Keep layout in one
// model throughout dragging and settling, including when editor updates arrive.
export function createToolDrawer({ drawer, handle, onChange, onMotionChange, onGrab }) {
  const stack = drawer.querySelector(".drawer-stack");
  let mode, expanded, present, dragging = false;
  let animations = [], fullHeight = 0, startHeight = 0;
  let suppressClickUntil = 0, lastMoveTime = 0;
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.reducedMotion === "true";

  function freeze() {
    const height = drawer.getBoundingClientRect().height;
    drawer.style.height = `${height}px`;
    stack.style.transform = `translateY(${height - fullHeight}px)`;
    animations.forEach(animation => animation.cancel());
    animations = [];
    return height;
  }
  function measure() { fullHeight = present ? stack.offsetHeight : 0; }
  function paint(height) {
    drawer.style.height = `${height}px`;
    stack.style.transform = `translateY(${height - fullHeight}px)`;
  }
  function settle() {
    const from = freeze();
    measure();
    const to = expanded && present ? fullHeight : 0;
    paint(to);
    onMotionChange(true);
    if (reduceMotion() || Math.abs(from - to) < 0.5) {
      onMotionChange(false);
      return;
    }
    const timing = { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" };
    animations = [
      drawer.animate({ height: [`${from}px`, `${to}px`] }, timing),
      stack.animate({ transform: [
        `translateY(${from - fullHeight}px)`, `translateY(${to - fullHeight}px)`,
      ] }, timing),
    ];
    const active = animations;
    Promise.all(active.map(animation => animation.finished)).then(() => {
      if (animations !== active) return;
      animations = [];
      // Content or viewport size can change while ResizeObserver is deferred.
      // Reconcile before releasing motion ownership so options aren't clipped.
      measure();
      paint(expanded && present ? fullHeight : 0);
      onMotionChange(false);
    }).catch(() => {}); // Interrupted drags start at the current rendered position.
  }
  globalThis.interact(handle).draggable({
    startAxis: "y", lockAxis: "y",
    listeners: {
      start() {
        startHeight = freeze();
        measure();
        dragging = true;
        onMotionChange(true);
      },
      move(event) {
        lastMoveTime = performance.now();
        paint(Math.max(0, Math.min(fullHeight, startHeight + event.page.y - event.y0)));
      },
      end(event) {
        dragging = false;
        suppressClickUntil = performance.now() + 400;
        const cancelled = /cancel/.test(event.originalEvent?.type || "");
        const velocity = performance.now() - lastMoveTime < 100 ? event.velocityY : 0;
        if (!cancelled) expanded = Math.abs(velocity) > 450
          ? velocity > 0 : drawer.getBoundingClientRect().height >= fullHeight / 2;
        onChange(!expanded);
        settle();
      },
    },
  });
  handle.addEventListener("pointerdown", event => {
    if (event.isPrimary && event.button === 0) onGrab?.();
  });
  handle.onclick = event => {
    if (performance.now() >= suppressClickUntil) {
      if (event.detail === 0) onGrab?.();
      onChange(expanded);
    }
  };
  // Changes to option content (e.g. resize estimates) don't restart a gesture.
  new ResizeObserver(() => {
    if (!dragging && animations.length === 0) {
      measure();
      paint(expanded && present ? fullHeight : 0);
    }
  }).observe(stack);
  return {
    sync(nextMode, nextExpanded, nextPresent) {
      if (mode === nextMode && expanded === nextExpanded && present === nextPresent) return;
      mode = nextMode;
      expanded = nextExpanded;
      present = nextPresent;
      dragging = false;
      settle();
    },
  };
}
