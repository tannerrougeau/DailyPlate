/**
 * The Supabase client. Only the public (anon / publishable) key is ever in the app; row-level
 * security in supabase/migrations/0001_user_data.sql keeps each user to their own row.
 * Without the two env values the app runs as before, with accounts turned off.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SyncDoc } from "./syncDoc";

let client: SupabaseClient | null | undefined;

/**
 * The project URL as createClient wants it. A pasted endpoint URL (".../rest/v1/" or
 * ".../auth/v1") or a trailing slash would otherwise make every request go to the wrong path.
 */
export function normalizeSupabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  return raw
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(rest|auth)\/v1$/i, "")
    .replace(/\/+$/, "");
}

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  client =
    url && key && typeof window !== "undefined"
      ? createClient(url, key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            // Links in emails come back to the site root with the session in the URL hash.
            // (The implicit flow lets a link opened in another browser on the phone still work.)
            detectSessionInUrl: true,
            flowType: "implicit",
          },
        })
      : null;
  return client;
}

export function accountsAvailable(): boolean {
  return getSupabase() != null;
}

/** The account's copy, as the sync engine needs it. */
export type RemoteRow = { doc: SyncDoc; revision: number };

export interface RemoteStore {
  fetch(userId: string): Promise<RemoteRow | null>;
  /** Create the row. "conflict" when another device created it first. */
  insert(userId: string, doc: SyncDoc): Promise<{ revision: number } | "conflict">;
  /** Replace the row if it is still at `revision`. "conflict" when another device saved first. */
  update(userId: string, doc: SyncDoc, revision: number): Promise<{ revision: number } | "conflict">;
}

export function supabaseRemote(sb: SupabaseClient): RemoteStore {
  return {
    async fetch(userId) {
      const { data, error } = await sb
        .from("user_data")
        .select("doc, revision")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data ? { doc: data.doc as SyncDoc, revision: Number(data.revision) } : null;
    },
    async insert(userId, doc) {
      const { data, error } = await sb
        .from("user_data")
        .insert({ user_id: userId, doc, revision: 1 })
        .select("revision")
        .single();
      if (error?.code === "23505") return "conflict";
      if (error) throw error;
      return { revision: Number(data.revision) };
    },
    async update(userId, doc, revision) {
      const { data, error } = await sb
        .from("user_data")
        .update({ doc, revision: revision + 1 })
        .eq("user_id", userId)
        .eq("revision", revision)
        .select("revision");
      if (error) throw error;
      if (!data || data.length === 0) return "conflict";
      return { revision: Number(data[0].revision) };
    },
  };
}
