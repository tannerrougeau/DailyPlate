/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Set by vite.config.ts at build time (not defined in tests). */
declare const __APP_VERSION__: string;
declare const __BUILD_COMMIT__: string;
declare const __BUILD_DATE__: string;
/** True only in a Netlify deploy-preview build (the Onboarding lab is built only then). */
declare const __LAB_PREVIEW__: boolean;

interface ImportMetaEnv {
  /** Supabase project URL. With the anon key, turns accounts on; without both the app runs on-device only. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase anon / publishable key (public by design; RLS protects the data). Never the service-role key. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
