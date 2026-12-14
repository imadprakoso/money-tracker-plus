import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireServiceRoleConfigured, resolveDataProvider } from "@/lib/config";
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
} from "./env";

export function isSupabaseConfigured(): boolean {
  return resolveDataProvider() === "supabase";
}

export async function createSupabaseServerClient() {
  if (resolveDataProvider() !== "supabase") {
    throw new Error("Supabase data provider is not active");
  }
  const url = getSupabaseUrl()!;
  const publishableKey = getSupabasePublishableKey()!;
  const cookieStore = await cookies();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server component read-only context
        }
      },
    },
  });
}

export function createSupabaseServiceClient() {
  requireServiceRoleConfigured();
  const url = getSupabaseUrl()!;
  const secretKey = getSupabaseSecretKey()!;
  return createClient(url, secretKey, {
    auth: { persistSession: false },
  });
}
