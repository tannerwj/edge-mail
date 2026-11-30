import { MessageSquare } from "lucide-react";

export function FeedbackButton({ open }: { open: () => void }) {
  return (
    <button
      type="button"
      className="icon-button feedback-launch"
      onClick={open}
      aria-label="Feedback"
      title="Feedback"
      aria-haspopup="dialog"
    >
      <MessageSquare size={18} aria-hidden="true" />
    </button>
  );
}
