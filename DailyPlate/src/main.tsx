import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerServiceWorker } from "@/utils/swUpdate";
import { initAccounts } from "@/sync/account";
import "./index.css";
import App from "./App";

registerServiceWorker();
// Restores a saved sign-in and keeps the account in sync; does nothing without Supabase env values.
initAccounts();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
