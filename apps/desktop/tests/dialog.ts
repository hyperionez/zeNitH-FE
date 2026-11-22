const dialog = HTMLDialogElement.prototype;

dialog.returnValue = "";

dialog.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
  this.querySelector<HTMLElement>("[autofocus]")?.focus();
};

dialog.close = function close(this: HTMLDialogElement, value?: string) {
  if (!this.open) {
    return;
  }
  if (value !== undefined) {
    this.returnValue = value;
  }
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};

dialog.requestClose = function requestClose(
  this: HTMLDialogElement,
  value?: string,
) {
  if (
    this.open &&
    this.dispatchEvent(new Event("cancel", { cancelable: true }))
  ) {
    this.close(value);
  }
};

document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (form.method !== "dialog" || event.defaultPrevented) {
    return;
  }
  event.preventDefault();
  form.closest("dialog")?.close(event.submitter?.getAttribute("value") ?? "");
});
