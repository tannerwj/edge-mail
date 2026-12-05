import { X } from "lucide-react";
import { MailboxAddresses } from "./mailbox-addresses";
import type { Box } from "./api";
function focusAddressClose(node: HTMLButtonElement | null) {
  node?.focus({ preventScroll: true });
}
export function AddressSidebar({ box, close }: { box: Box; close: () => void }) {
  return (
    <aside
      className="address-sidebar"
      aria-label="Addresses"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <header>
        <h2>Addresses</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close addresses"
          title="Close addresses"
          onClick={close}
          ref={focusAddressClose}
        >
          <X size={18} />
        </button>
      </header>
      <MailboxAddresses key={box.id} box={box} />
    </aside>
  );
}
