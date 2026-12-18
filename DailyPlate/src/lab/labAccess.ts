/**
 * The Onboarding lab is a design tool, never part of the live app. Its page is built only for
 * Netlify deploy previews (CONTEXT=deploy-preview) and served by the dev server on localhost.
 * Production, branch deploys and a plain local build leave it out entirely.
 */
export function labInBuild(netlifyContext: string | undefined): boolean {
  return netlifyContext === "deploy-preview";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Second guard at runtime: localhost, or a page built for a deploy preview. */
export function labAllowed(hostname: string, builtForPreview: boolean): boolean {
  return LOCAL_HOSTS.has(hostname) || builtForPreview;
}
