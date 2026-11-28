import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import "@/app/i18n";
import { resetDialogs } from "./dialog";

vi.stubGlobal("scrollTo", vi.fn());

if (!("showPopover" in HTMLElement.prototype)) {
  Object.assign(HTMLElement.prototype, {
    showPopover(this: HTMLElement) {
      this.dataset.popoverOpen = "";
      this.style.display = "block";
    },
    hidePopover(this: HTMLElement) {
      delete this.dataset.popoverOpen;
      this.style.removeProperty("display");
    },
  });
  document.addEventListener("click", (event) => {
    const invoker =
      event.target instanceof Element
        ? event.target.closest("[popovertarget]")
        : null;
    const target = document.getElementById(
      invoker?.getAttribute("popovertarget") ?? "",
    );
    if (target === null) {
      return;
    }
    if ("popoverOpen" in target.dataset) {
      target.hidePopover();
    } else {
      target.showPopover();
    }
  });
}

if (!("getAnimations" in Element.prototype)) {
  Object.assign(Element.prototype, { getAnimations: () => [] });
}

Object.defineProperty(HTMLUnknownElement.prototype, Symbol.toStringTag, {
  get(this: Element) {
    return this.localName === "selectedcontent"
      ? "HTMLElement"
      : "HTMLUnknownElement";
  },
});

afterEach(cleanup);
afterEach(resetDialogs);
