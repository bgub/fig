import "./styles/globals.css";
import { createRoot } from "@bgub/fig-dom";
import { App } from "./App.tsx";

const container = document.getElementById("root");
if (container === null) throw new Error("Missing #root container.");

createRoot(container).render(<App />);
