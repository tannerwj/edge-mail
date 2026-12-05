import { useEffect, useRef, useState } from "react";

export function usePhoneToolbar() {
  const header = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const main = header.current?.closest("main");
    if (!main) return undefined;
    const phone = matchMedia("(max-width:650px)");
    let last = 0;
    function reset() {
      last = 0;
      setHidden(false);
    }
    function scroll(event: Event) {
      const el = event.target;
      if (!phone.matches || !(el instanceof HTMLElement) || !el.matches(".conversation-scroll"))
        return;
      if (
        header.current?.contains(document.activeElement) ||
        document.querySelector("dialog[open]")
      )
        return;
      const y = el.scrollTop;
      // Hiding the search row grows the list and can clamp scrollTop to its new end.
      if (y < last && y >= el.scrollHeight - el.clientHeight - 1) {
        last = y;
        return;
      }
      if (y < 16) reset();
      else if (Math.abs(y - last) >= 36) {
        setHidden(y > last);
        last = y;
      }
    }
    reset();
    main.addEventListener("scroll", scroll, { capture: true, passive: true });
    phone.addEventListener("change", reset);
    return () => {
      main.removeEventListener("scroll", scroll, true);
      phone.removeEventListener("change", reset);
    };
  }, []);
  return { header, hidden, reveal: () => setHidden(false) };
}
