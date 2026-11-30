export function privateField(form: HTMLFormElement, field: string) {
  const input = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '[data-private-field="' + field + '"]',
  );
  return input?.value ?? "";
}
