import { useSyncExternalStore } from "react";

const phoneLayout = matchMedia("(max-width: 650px)");
function subscribe(update: () => void) {
  phoneLayout.addEventListener("change", update);
  return () => phoneLayout.removeEventListener("change", update);
}
export function usePhoneLayout() {
  return useSyncExternalStore(subscribe, () => phoneLayout.matches);
}
