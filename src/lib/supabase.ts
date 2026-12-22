/**
 * Supabase istemcisi (tarayıcı). Oturum tarayıcıda saklanır ve otomatik yenilenir.
 * E-posta linkleri (onay, şifre sıfırlama) #access_token ile döner; istemci bunu
 * sayfa açılışında kendisi yakalar (detectSessionInUrl).
 *
 * Anahtar "publishable" (herkese açık) anahtardır; veriye erişimi tablolardaki
 * satır düzeyi güvenlik (RLS) politikaları belirler — bkz. supabase/migrations.
 */

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = !!(url && key);

export const supabase = createClient(url || "https://placeholder.supabase.co", key || "placeholder", {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "implicit",
    storageKey: "fiz-sb-auth",
  },
});

/** Site kökü — e-posta linklerinin döneceği adres */
export function siteOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : "https://fizibilite.fozanseyfi.com";
}
