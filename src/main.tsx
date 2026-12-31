// First: inside another app, it connects the page to the backend before anything calls it.
import { embedded } from "./lib/embed";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/index.css";

const root = createRoot(document.getElementById("root")!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The app GitPilot runs in calls this before it removes the frame, so file watches and event
// listeners end with it.
if (embedded) (window as unknown as { gitpilotClose?: () => void }).gitpilotClose = () => root.unmount();
