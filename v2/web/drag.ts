import { useLayoutEffect, useRef } from "react";
import type { PointerEvent as CardPointer } from "react";
import type { CardSource, DropDestination } from "../../src/web/commands";

type Zone = {
  element: HTMLElement;
  bounds: DOMRect;
  destination: DropDestination;
};
type Gesture = {
  id: number;
  x: number;
  y: number;
  source: CardSource;
  button: HTMLButtonElement;
  zones: Zone[];
  floating?: HTMLElement;
  hover?: Zone;
};

// Compare with every pile, including illegal ones. Never redirect an illegal
// drop to an adjacent legal pile. Allow a little space around outer edges.
function hit(zones: Zone[], x: number, y: number) {
  let best: Zone | undefined;
  let distance = 13;
  for (const zone of zones) {
    const r = zone.bounds;
    const d = Math.hypot(
      Math.max(0, r.left - x, x - r.right),
      Math.max(0, r.top - y, y - r.bottom),
    );
    if (d < distance) {
      best = zone;
      distance = d;
    }
  }
  return best;
}

export function useCardDrag(
  revision: number,
  busy: boolean,
  begin: (source: CardSource) => void,
  finish: (source: CardSource, destination?: DropDestination) => void,
) {
  const current = useRef<Gesture | null>(null);
  const suppress = useRef<HTMLButtonElement | null>(null);
  function clear() {
    const g = current.current;
    current.current = null;
    g?.floating?.remove();
    g?.button.removeAttribute("data-dragging");
    g?.hover?.element.removeAttribute("data-hover");
  }
  useLayoutEffect(() => {
    function interrupt() {
      const g = current.current;
      clear();
      if (g?.floating) finish(g.source);
    }
    window.addEventListener("blur", interrupt);
    window.addEventListener("resize", interrupt);
    return () => {
      clear();
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("resize", interrupt);
    };
  }, [revision, busy]);
  function move(e: CardPointer<HTMLButtonElement>) {
    const g = current.current;
    if (!g || g.id !== e.pointerId) return;
    const { clientX: x, clientY: y } = e;
    if (!g.floating) {
      if (Math.hypot(x - g.x, y - g.y) < 5) return;
      // Measure before rotation so a card at either end of the fan keeps its size.
      const { offsetWidth: width, offsetHeight: height } = g.button;
      const copy = g.button.cloneNode(true) as HTMLButtonElement;
      copy.className =
        "card floating" + (g.button.classList.contains("wild") ? " wild" : "");
      copy.removeAttribute("data-source-key");
      copy.setAttribute("aria-hidden", "true");
      copy.inert = true;
      copy.style.setProperty("--w", width + "px");
      copy.style.left = -width / 2 + "px";
      copy.style.top =
        -height / 2 -
        (e.pointerType === "touch" ? Math.min(28, height * 0.38) : 0) +
        "px";
      g.zones = Array.from(
        document.querySelectorAll<HTMLElement>(".pile-slot"),
        (element) => ({
          element,
          bounds: element.getBoundingClientRect(),
          destination: {
            type: element.dataset.dropType as DropDestination["type"],
            index: Number(element.dataset.dropIndex),
          },
        }),
      );
      document.body.appendChild(copy);
      g.floating = copy;
      g.button.setAttribute("data-dragging", "");
      begin(g.source);
    }
    // The compositor moves this single node. No table render or layout read per frame.
    g.floating.style.transform =
      "translate3d(" + x + "px," + y + "px,0) rotate(-3deg)";
    const zone = hit(g.zones, x, y);
    if (zone !== g.hover) {
      g.hover?.element.removeAttribute("data-hover");
      g.hover = zone;
      zone?.element.setAttribute("data-hover", "");
    }
  }
  return (source: CardSource, select: () => void) => ({
    onPointerDown(e: CardPointer<HTMLButtonElement>) {
      if (!e.isPrimary || e.button !== 0 || busy || current.current) return;
      suppress.current = null;
      e.currentTarget.setPointerCapture(e.pointerId);
      current.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        source,
        button: e.currentTarget,
        zones: [],
      };
    },
    onPointerMove: move,
    onPointerUp(e: CardPointer<HTMLButtonElement>) {
      const g = current.current;
      if (!g || g.id !== e.pointerId) return;
      move(e);
      clear();
      if (g.floating) {
        suppress.current = g.button;
        finish(g.source, g.hover?.destination);
      }
    },
    onLostPointerCapture(e: CardPointer<HTMLButtonElement>) {
      const g = current.current;
      if (g?.id !== e.pointerId) return;
      clear();
      if (g.floating) finish(g.source);
    },
    onClick(e: React.MouseEvent<HTMLButtonElement>) {
      if (e.detail && suppress.current === e.currentTarget) return;
      select();
    },
  });
}
