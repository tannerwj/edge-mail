import "./protected.css";
import { protectedIdPattern } from "../src/protected-format";
import { unlockWithPassword } from "./password-crypto";

const key = location.hash.slice(1);
const form = document.querySelector<HTMLFormElement>("#unlock");
const password = document.querySelector<HTMLInputElement>("#password");
const button = form?.querySelector("button");
const status = document.querySelector("#status");
const help = document.querySelector<HTMLElement>("#help");
const message = document.querySelector<HTMLElement>("#message");
const subject = document.querySelector("#subject");
const body = document.querySelector("#body");
const close = document.querySelector("#close");

if (form && password && button && status && help && message && subject && body && close) {
  if (!protectedIdPattern.test(key)) {
    form.hidden = true;
    help.hidden = true;
    status.textContent = "This link is incomplete or unavailable.";
  }
  const clearMessage = () => {
    message.hidden = true;
    subject.textContent = "";
    body.textContent = "";
    password.value = "";
  };
  close.addEventListener("click", () => {
    clearMessage();
    form.hidden = false;
    help.hidden = false;
    password.focus();
  });
  window.addEventListener("pagehide", clearMessage);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && protectedIdPattern.test(key)) {
      form.hidden = false;
      help.hidden = false;
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (button.disabled || !protectedIdPattern.test(key)) return;
    button.disabled = true;
    status.textContent = "Opening message…";
    void (async () => {
      try {
        const response = await fetch("/protected/unlock", {
          method: "POST",
          redirect: "error",
          cache: "no-store",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key }),
        });
        if (!response.ok) {
          status.textContent =
            response.status === 429
              ? "Too many attempts. Try again in 15 minutes."
              : response.status === 404
                ? "This message expired or was removed by the sender."
                : "Could not open this message.";
          return;
        }
        const { payload, expires } = await response.json();
        const result = await unlockWithPassword(payload, password.value);
        if (typeof expires !== "number" || expires <= Date.now()) {
          status.textContent = "This message has expired.";
          return;
        }
        subject.textContent = result.subject;
        body.textContent = result.body;
        message.hidden = false;
        form.hidden = true;
        help.hidden = true;
        status.textContent = "";
      } catch {
        status.textContent = "Could not decrypt the message. Check the password and try again.";
      } finally {
        password.value = "";
        button.disabled = false;
      }
    })();
  });
}
