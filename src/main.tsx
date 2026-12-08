import { Button } from "./components/controls";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initializeSettings } from "./providers/credentials";
import { initializePomeloSession } from "./pomelo/session";
import { initializeAppearance } from "./appearance";
import "./style.css";
import "./theme.css";
initializeAppearance();
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="empty">
        <h1>The workspace could not open</h1>
        <p>
          Your local data has not been deleted. Reload to try again; avoid
          clearing browser data before backing up your meetings.
        </p>
        <Button onClick={() => location.reload()}>Reload workspace</Button>
      </main>
    ) : (
      this.props.children
    );
  }
}
const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(
  <main className="empty" role="status">
    <h1>Opening your workspace…</h1>
    <p>Loading settings saved on this device.</p>
  </main>,
);
void Promise.all([initializePomeloSession(), initializeSettings()]).then(() =>
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  ),
);
