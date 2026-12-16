import { createFileRoute } from "@tanstack/solid-router";
import { App } from "../App.tsx";

export const Route = createFileRoute("/")({
  component: App,
});
