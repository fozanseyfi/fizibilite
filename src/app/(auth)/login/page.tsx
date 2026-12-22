"use client";

import { useEffect, useState } from "react";
import { LoginKitPage } from "@/components/auth/login-kit";
import { LOGIN_PLATFORM } from "@/lib/login-platform";
import { useAuthStore } from "@/lib/auth-store";

/*
 * Giriş sayfası. Görünüm bütün platformlarda ortak (components/auth/login-kit.tsx);
 * bu platforma özgü tanıtım ve ekranlar lib/login-platform.tsx'te.
 */
export default function LoginPage() {
  const login = useAuthStore((s) => s.login);
  const resendConfirmation = useAuthStore((s) => s.resendConfirmation);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.slice(1));
    if (q.get("confirmed")) setInfo("E-posta adresiniz onaylandı. Giriş yapabilirsiniz.");
    if (h.get("error_description")) setError("Onay linki geçersiz ya da süresi dolmuş. Giriş yapmayı deneyin veya onay e-postasını yeniden isteyin.");
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email"));
    setPending(true);
    setError(null);
    setInfo(null);
    setUnconfirmed(null);
    const res = await login({ email, password: String(fd.get("password")) });
    // Başarılıysa yönlendirmeyi AppShell yapar (?next= desteğiyle)
    if (!res.ok) {
      setError(res.error);
      setPending(false);
      if (res.error.includes("onaylanmadı")) setUnconfirmed(email);
    }
  }

  async function resend() {
    if (!unconfirmed) return;
    const r = await resendConfirmation(unconfirmed);
    setUnconfirmed(null);
    if (r.ok) {
      setError(null);
      setInfo(`${unconfirmed} adresine onay e-postası yeniden gönderildi.`);
    } else setError(r.error);
  }

  const infoNode = unconfirmed ? (
    <button type="button" onClick={resend} className="font-semibold underline underline-offset-2">
      Onay e-postasını yeniden gönder
    </button>
  ) : (
    info
  );

  return <LoginKitPage platform={LOGIN_PLATFORM} form={{ onSubmit, pending, error, info: infoNode }} />;
}
