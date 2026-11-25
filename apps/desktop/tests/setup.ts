import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import "@/app/i18n";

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
}

if (!("getAnimations" in Element.prototype)) {
  Object.assign(Element.prototype, { getAnimations: () => [] });
}

afterEach(cleanup);
