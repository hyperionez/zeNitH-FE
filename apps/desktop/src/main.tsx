import React from "react";
import ReactDOM from "react-dom/client";
import { focusManager } from "@tanstack/react-query";
import { createHashHistory, RouterProvider } from "@tanstack/react-router";
import "@/app/i18n";
import { createAppRouter, createQueryClient } from "@/app/router";
import { SplashGate } from "@/app/splash/splash";
import { applyScheme, readStoredScheme } from "@/app/theme";
import "./index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

applyScheme(readStoredScheme());

focusManager.setEventListener((handleFocus) => {
  const refocus = () => {
    handleFocus();
  };
  window.addEventListener("focus", refocus);
  return () => {
    window.removeEventListener("focus", refocus);
  };
});

const router = createAppRouter({
  history: createHashHistory(),
  queryClient: createQueryClient(),
});

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <SplashGate>
      <RouterProvider router={router} />
    </SplashGate>
  </React.StrictMode>,
);
