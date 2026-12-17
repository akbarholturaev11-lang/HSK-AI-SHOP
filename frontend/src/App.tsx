// Step 2.1: empty light-theme shell. No screens, copy or branding yet: those
// come from the approved Penpot boards (design gate, tasks group 1).
import { API_VERSION } from "@hsk-ai-shop/shared";

export function App() {
  return <main className="min-h-dvh bg-white" data-testid="app-shell" data-api={API_VERSION} />;
}
