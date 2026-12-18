import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { labAllowed } from "@/lab/labAccess";
import { OnboardingLab } from "@/lab/OnboardingLab";

/**
 * Onboarding lab entry (lab.html). It never loads the app, its store, sync or accounts, so it can't
 * read or change real data. Only on localhost and Netlify deploy previews.
 */
const root = createRoot(document.getElementById("root")!);
if (labAllowed(window.location.hostname, __LAB_PREVIEW__)) {
  root.render(
    <StrictMode>
      <OnboardingLab />
    </StrictMode>,
  );
} else {
  root.render(<p style={{ padding: 24, fontFamily: "sans-serif" }}>Not available here.</p>);
}
