const dialog = HTMLDialogElement.prototype;

dialog.returnValue = "";

const modalMarker = "data-test-modal";
const openModals: HTMLDialogElement[] = [];
const documentRoot: {
  querySelectorAll(selectors: string): NodeListOf<Element>;
} = document;
const nativeQuerySelectorAll = documentRoot.querySelectorAll.bind(document);

Object.assign(document, {
  querySelector: (selectors: string) =>
    nativeQuerySelectorAll(
      selectors.replaceAll(":modal", `[${modalMarker}]`),
    ).item(0),
});

dialog.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
  this.setAttribute(modalMarker, "");
  openModals.push(this);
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
  this.removeAttribute(modalMarker);
  const index = openModals.lastIndexOf(this);
  if (index !== -1) {
    openModals.splice(index, 1);
  }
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

document.addEventListener("keydown", (event) => {
  const top = openModals.filter((open) => open.isConnected).at(-1);
  if (event.key === "Escape") {
    top?.requestClose();
  }
});

export function resetDialogs() {
  for (const open of openModals.splice(0)) {
    open.removeAttribute("open");
    open.removeAttribute(modalMarker);
  }
}
