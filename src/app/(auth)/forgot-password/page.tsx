"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthAlert, AuthChrome, AuthHeading } from "@/components/auth/auth-chrome";
import { useAuthStore } from "@/lib/auth-store";

/** Şifre sıfırlama linki e-postayla gönderilir; link /reset-password sayfasına döner. */
export default function ForgotPasswordPage() {
  const requestPasswordReset = useAuthStore((s) => s.requestPasswordReset);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    setPending(true);
    setError(null);
    const r = await requestPasswordReset(email);
    setPending(false);
    if (r.ok) setSentTo(email);
    else setError(r.error);
  }

  return (
    <AuthChrome cta="register">
      <main className="mx-auto max-w-[1400px] px-4 pb-10 pt-6 sm:px-6 sm:pt-8 lg:px-10 lg:pt-12">
        <div className="mx-auto w-full max-w-md animate-in-up">
          <AuthHeading title="Şifremi Unuttum" subtitle="E-posta adresinizi girin, şifre sıfırlama linki gönderelim." />

          {sentTo ? (
            <div className="mt-5 space-y-4 sm:mt-7">
              <AuthAlert tone="info">
                <strong>{sentTo}</strong> adresi kayıtlıysa şifre sıfırlama linki gönderildi. Linke tıklayıp yeni
                şifrenizi belirleyin.
              </AuthAlert>
              <p className="text-[13px] text-muted-foreground">
                E-posta birkaç dakika içinde gelmezse istenmeyen (spam) klasörüne bakın.
              </p>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="mt-5 space-y-4 sm:mt-7">
              {error && <AuthAlert tone="error">{error}</AuthAlert>}
              <div className="space-y-1.5">
                <Label htmlFor="email">E-posta</Label>
                <Input id="email" name="email" type="email" placeholder="ornek@firma.com" required autoComplete="email" />
              </div>
              <Button type="submit" className="h-10 w-full text-sm font-semibold" disabled={pending}>
                {pending ? "Gönderiliyor..." : "Sıfırlama Linki Gönder"}
              </Button>
            </form>
          )}

          <p className="mt-5 text-center text-sm">
            <Link href="/login" className="font-semibold text-solar-dark hover:underline dark:text-solar-light">
              ← Giriş sayfasına dön
            </Link>
          </p>
        </div>
      </main>
    </AuthChrome>
  );
}
