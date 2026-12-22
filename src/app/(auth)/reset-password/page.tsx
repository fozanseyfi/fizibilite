"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AuthAlert, AuthChrome, AuthHeading } from "@/components/auth/auth-chrome";
import { PasswordInput } from "@/components/auth/password-input";
import { useAuthStore } from "@/lib/auth-store";
import { supabase } from "@/lib/supabase";

/**
 * Şifre sıfırlama e-postasındaki link buraya döner (#access_token…&type=recovery).
 * Supabase istemcisi linkteki anahtarla geçici oturum açar; kullanıcı yeni şifresini belirler.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const setNewPassword = useAuthStore((s) => s.setNewPassword);
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Linkteki hata (süresi dolmuş / kullanılmış)
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error")) {
      setState("invalid");
      return;
    }
    let done = false;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!done && session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        done = true;
        setState("ready");
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (!done && data.session) {
        done = true;
        setState("ready");
      }
    });
    const t = setTimeout(() => {
      if (!done) setState("invalid");
    }, 4000);
    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(t);
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get("password"));
    if (password !== String(fd.get("password2"))) {
      setError("Şifreler eşleşmiyor.");
      return;
    }
    setPending(true);
    setError(null);
    const r = await setNewPassword(password);
    setPending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setState("done");
    setTimeout(() => router.replace("/"), 1500);
  }

  return (
    <AuthChrome cta="login">
      <main className="mx-auto max-w-[1400px] px-4 pb-10 pt-6 sm:px-6 sm:pt-8 lg:px-10 lg:pt-12">
        <div className="mx-auto w-full max-w-md animate-in-up">
          <AuthHeading title="Yeni Şifre Belirle" subtitle="Hesabınız için yeni bir şifre girin." />

          {state === "checking" && <p className="mt-6 text-sm text-muted-foreground">Link doğrulanıyor...</p>}

          {state === "invalid" && (
            <div className="mt-5 space-y-4 sm:mt-7">
              <AuthAlert tone="error">
                Bu şifre sıfırlama linki geçersiz ya da süresi dolmuş. Lütfen yeni bir link isteyin.
              </AuthAlert>
              <Button asChild className="h-10 w-full text-sm font-semibold">
                <Link href="/forgot-password">Yeni link iste</Link>
              </Button>
            </div>
          )}

          {state === "done" && (
            <div className="mt-5 sm:mt-7">
              <AuthAlert tone="info">Şifreniz güncellendi. Ana sayfaya yönlendiriliyorsunuz...</AuthAlert>
            </div>
          )}

          {state === "ready" && (
            <form onSubmit={onSubmit} className="mt-5 space-y-4 sm:mt-7">
              {error && <AuthAlert tone="error">{error}</AuthAlert>}
              <div className="space-y-1.5">
                <Label htmlFor="password">Yeni şifre</Label>
                <PasswordInput id="password" name="password" placeholder="En az 8 karakter" required minLength={8} autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password2">Yeni şifre (tekrar)</Label>
                <PasswordInput id="password2" name="password2" placeholder="Şifrenizi tekrar girin" required minLength={8} autoComplete="new-password" />
              </div>
              <Button type="submit" className="h-10 w-full text-sm font-semibold" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Şifreyi Güncelle"}
              </Button>
            </form>
          )}
        </div>
      </main>
    </AuthChrome>
  );
}
