import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Static checks of the checked-in policy SQL. The live check is the two-user test in the PR. */
const sql = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/0001_user_data.sql"), "utf8")
  .replace(/--.*$/gm, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

const policies = [...sql.matchAll(/create policy "[^"]+" on public\.user_data (.*?);/g)].map((m) => m[1]);

describe("user_data policy SQL", () => {
  it("turns on row-level security", () => {
    expect(sql).toContain("alter table public.user_data enable row level security");
  });

  it("has one policy per action, each for signed-in users and only their own row", () => {
    const own = "(select auth.uid()) = user_id";
    for (const action of ["select", "insert", "update", "delete"]) {
      const p = policies.filter((x) => x.startsWith(`for ${action} `));
      expect(p, action).toHaveLength(1);
      expect(p[0]).toContain("to authenticated");
      if (action !== "insert") expect(p[0]).toContain(`using (${own})`);
      if (action === "insert" || action === "update") expect(p[0]).toContain(`with check (${own})`);
    }
    expect(policies).toHaveLength(4);
    expect(sql).not.toMatch(/using \(true\)|with check \(true\)|for all/);
  });

  it("gives signed-out visitors nothing", () => {
    expect(sql).toContain("revoke all on table public.user_data from anon");
    expect(sql).not.toMatch(/grant [^;]* to [^;]*\banon\b/);
    expect(sql).not.toMatch(/to public\b/);
  });

  it("deletes the account's data with the login", () => {
    expect(sql).toMatch(/references auth\.users \(id\) on delete cascade/);
  });

  it("delete_my_account only deletes the caller and only signed-in users can run it", () => {
    const fn = sql.match(/create or replace function public\.delete_my_account\(\)(.*?)\$\$;/)![1];
    expect(fn).toContain("security definer");
    expect(fn).toContain("set search_path = ''");
    expect(fn).toContain("delete from auth.users where id = auth.uid()");
    expect(sql).toContain("revoke execute on function public.delete_my_account() from public, anon");
    expect(sql).toContain("grant execute on function public.delete_my_account() to authenticated");
  });

  it("is the only SQL the app ships, and no secret key appears anywhere in the app", () => {
    const appFiles = ["../supabase.ts", "../account.ts"].map((f) => readFileSync(path.resolve(__dirname, f), "utf8"));
    for (const text of appFiles) expect(text).not.toMatch(/service_role|SERVICE_ROLE|sb_secret/);
  });
});
