import { createFileRoute } from "@tanstack/react-router";
import { VerifyPage } from "@/features/verify/VerifyPage";

export const Route = createFileRoute("/verify")({
  staticData: { title: "nav.verify" },
  component: VerifyPage,
});
