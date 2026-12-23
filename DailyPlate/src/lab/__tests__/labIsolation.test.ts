import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { labAllowed, labInBuild } from "@/lab/labAccess";

const SRC = path.resolve(__dirname, "../..");
const EXTS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null; // a package
  for (const ext of EXTS) {
    const f = base + ext;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

/** Every source file the lab page loads, following imports from its entry. */
function reachable(entry: string): Map<string, string> {
  const seen = new Map<string, string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    const code = fs.readFileSync(file, "utf8");
    seen.set(file, code);
    for (const m of code.matchAll(/(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*\(?\s*["']([^"']+)["']/g)) {
      const next = resolveImport(file, m[1] ?? m[2]!);
      if (next && /\.(ts|tsx)$/.test(next)) todo.push(next);
    }
  }
  return seen;
}

describe("Item 55: the Onboarding lab can't touch real data", () => {
  const files = reachable(path.join(SRC, "lab/main.tsx"));
  const rel = (f: string) => path.relative(SRC, f).replace(/\\/g, "/");

  it("loads the real onboarding flow", () => {
    expect([...files.keys()].map(rel)).toContain("onboarding/OnboardingFlow.tsx");
  });

  it("never loads the app store, sync, accounts or Supabase", () => {
    const bad = [...files.keys()].map(rel).filter((f) => f === "store/useAppStore.ts" || f.startsWith("sync/") || f === "App.tsx");
    expect(bad).toEqual([]);
  });

  it("nothing it loads reads or writes browser storage or Supabase", () => {
    const bad = [...files]
      .filter(([, code]) => /localStorage|sessionStorage|indexedDB|supabase/i.test(code))
      .map(([f]) => rel(f));
    expect(bad).toEqual([]);
  });
});

describe("Item 55: lab only on localhost and deploy previews", () => {
  it("is built only for Netlify deploy previews", () => {
    expect(labInBuild("deploy-preview")).toBe(true);
    expect(labInBuild("production")).toBe(false);
    expect(labInBuild("branch-deploy")).toBe(false);
    expect(labInBuild(undefined)).toBe(false);
  });

  it("opens on localhost, or on a deploy-preview build", () => {
    expect(labAllowed("localhost", false)).toBe(true);
    expect(labAllowed("127.0.0.1", false)).toBe(true);
    expect(labAllowed("::1", false)).toBe(true);
    expect(labAllowed("dailyplate.netlify.app", false)).toBe(false);
    expect(labAllowed("deploy-preview-20--dailyplate.netlify.app", true)).toBe(true);
  });
});
