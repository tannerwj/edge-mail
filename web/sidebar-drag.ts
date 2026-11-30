import { useRef, useState, type PointerEvent } from "react";

type Drag = {
  id: string;
  pointer: number;
  targets: string[];
  scroll: Element | null;
  x: number;
  y: number;
};

function hit(drag: Drag) {
  const row = document
    .elementFromPoint(drag.x, drag.y)
    ?.closest<HTMLElement>("[data-sidebar-item]");
  const id = row?.dataset.sidebarItem;
  return id && drag.targets.includes(id) && drag.id !== id ? id : undefined;
}

export function useSidebarDrag() {
  const active = useRef<Drag | null>(null);
  const [target, setTarget] = useState<string>();

  function track(drag: Drag) {
    if (active.current !== drag || !drag.scroll?.isConnected) return;
    const bounds = drag.scroll?.getBoundingClientRect();
    if (bounds && drag.x >= bounds.left && drag.x <= bounds.right) {
      if (drag.y < bounds.top + 25) drag.scroll?.scrollBy(0, -8);
      if (drag.y > bounds.bottom - 25) drag.scroll?.scrollBy(0, 8);
    }
    setTarget(hit(drag));
    requestAnimationFrame(() => track(drag));
  }

  function reset() {
    active.current = null;
    setTarget(undefined);
  }

  function handle(id: string, targets: string[], move: (target: string) => void) {
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0 || !event.isPrimary) return;
        const drag = {
          id,
          targets,
          pointer: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          scroll: event.currentTarget.closest(".side-scroll"),
        };
        active.current = drag;
        event.currentTarget.setPointerCapture(event.pointerId);
        requestAnimationFrame(() => track(drag));
      },
      onPointerMove(event: PointerEvent) {
        const drag = active.current;
        if (drag?.pointer !== event.pointerId) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
      },
      onPointerUp(event: PointerEvent) {
        const drag = active.current;
        if (drag?.pointer !== event.pointerId) return;
        const destination = hit({ ...drag, x: event.clientX, y: event.clientY });
        reset();
        if (destination) move(destination);
      },
      onLostPointerCapture: reset,
    };
  }
  return { target, handle };
}
