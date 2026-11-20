import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";
import { createHashHistory, RouterProvider } from "@tanstack/react-router";
import "@/app/i18n";
import { createAppRouter } from "@/app/router";
import { SplashGate } from "@/app/splash/splash";
import { applyScheme, readStoredScheme } from "@/app/theme";
import "./index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

applyScheme(readStoredScheme());

const router = createAppRouter({
  history: createHashHistory(),
  queryClient: new QueryClient(),
});

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <SplashGate>
      <RouterProvider router={router} />
    </SplashGate>
  </React.StrictMode>,
);
