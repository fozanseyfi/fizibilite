/**
 * Kimlik doğrulama — Supabase Auth.
 *
 * Kullanıcılar auth.users'ta, uygulama profili (ad, rol) public.profiles'ta.
 * Yeni kayıtta profil veritabanı tetikleyicisiyle oluşur: ilk kullanıcı ve
 * platform sahibi yönetici, davet edilmiş e-posta davetteki rolle, diğerleri kullanıcı.
 * Onay ve şifre sıfırlama e-postalarını Supabase gönderir (SMTP: platform sahibinin Gmail'i).
 *
 * Sayfalar yalnızca buradaki aksiyonları ve `useSession` kancasını kullanır.
 */

"use client";

import { useEffect, useState } from "react";
import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { siteOrigin, supabase, supabaseConfigured } from "@/lib/supabase";

export type Role = "admin" | "user" | "viewer";

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Yönetici",
  user: "Kullanıcı",
  viewer: "Görüntüleyici",
};

export interface Account {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  createdAt: string;
  lastLoginAt?: string;
}
/** Eski ad — sayfalar bu tipi kullanıyor */
export type LocalAccount = Account;

export interface Invite {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
}
export type LocalInvite = Invite;

export type AuthResult = { ok: true; message?: string } | { ok: false; error: string };

interface AuthState {
  /** İlk oturum kontrolü bitti mi */
  ready: boolean;
  profile: Account | null;
  /** Yönetici paneli: tüm üyeler ve bekleyen davetler (loadTeam ile dolar) */
  accounts: Account[];
  invites: Invite[];

  register: (input: { fullName: string; email: string; password: string }) => Promise<AuthResult>;
  login: (input: { email: string; password: string }) => Promise<AuthResult>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  setNewPassword: (password: string) => Promise<AuthResult>;
  resendConfirmation: (email: string) => Promise<AuthResult>;

  updateProfile: (input: { fullName: string }) => Promise<AuthResult>;
  changePassword: (input: { current: string; next: string }) => Promise<AuthResult>;
  deleteMyAccount: () => Promise<AuthResult>;

  loadTeam: () => Promise<void>;
  invite: (input: { email: string; role: Role }) => Promise<AuthResult>;
  cancelInvite: (id: string) => Promise<AuthResult>;
  setRole: (userId: string, role: Role) => Promise<AuthResult>;
  removeAccount: (userId: string) => Promise<AuthResult>;
}

const MIN_PASSWORD = 8;

const normalizeEmail = (e: string) => e.trim().toLowerCase();
const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/** Supabase hata mesajlarını Türkçeleştir */
export function trError(msg: string | undefined | null): string {
  const m = (msg ?? "").toLowerCase();
  if (!m) return "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.";
  if (m.includes("invalid login credentials")) return "E-posta veya şifre hatalı.";
  if (m.includes("email not confirmed"))
    return "E-posta adresiniz henüz onaylanmadı. Gelen kutunuzdaki onay linkine tıklayın.";
  if (m.includes("user already registered") || m.includes("already been registered"))
    return "Bu e-posta ile kayıtlı bir hesap zaten var.";
  if (m.includes("rate limit") || m.includes("security purposes") || m.includes("too many"))
    return "Çok sık deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.";
  if (m.includes("password should be") || m.includes("weak password"))
    return `Şifre en az ${MIN_PASSWORD} karakter olmalı ve tahmin edilmesi zor olmalı.`;
  if (m.includes("same password") || m.includes("different from the old"))
    return "Yeni şifre eskisinden farklı olmalı.";
  if (m.includes("error sending") || m.includes("smtp"))
    return "E-posta gönderilemedi. Lütfen daha sonra tekrar deneyin.";
  if (m.includes("session") && m.includes("missing"))
    return "Oturum bulunamadı. Linkin süresi dolmuş olabilir; yeniden isteyin.";
  if (m.includes("duplicate key") && m.includes("invites")) return "Bu e-postaya zaten bekleyen bir davet var.";
  if (m.includes("failed to fetch") || m.includes("network"))
    return "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.";
  // Veritabanı fonksiyonlarının Türkçe hata metinleri olduğu gibi gösterilir
  return msg ?? "";
}

interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  created_at: string;
  last_login_at: string | null;
}
const toAccount = (r: ProfileRow): Account => ({
  id: r.id,
  fullName: r.full_name,
  email: r.email,
  role: r.role,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at ?? undefined,
});

async function fetchProfile(userId: string): Promise<Account | null> {
  const { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  return data ? toAccount(data as ProfileRow) : null;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  ready: false,
  profile: null,
  accounts: [],
  invites: [],

  register: async ({ fullName, email, password }) => {
    const name = fullName.trim();
    const mail = normalizeEmail(email);
    if (!name) return { ok: false, error: "Ad soyad gerekli." };
    if (!isEmail(mail)) return { ok: false, error: "Geçerli bir e-posta adresi girin." };
    if (password.length < MIN_PASSWORD) return { ok: false, error: `Şifre en az ${MIN_PASSWORD} karakter olmalı.` };
    const { data, error } = await supabase.auth.signUp({
      email: mail,
      password,
      options: { data: { full_name: name }, emailRedirectTo: `${siteOrigin()}/login?confirmed=1` },
    });
    if (error) return { ok: false, error: trError(error.message) };
    // E-posta onayı açıkken kayıtlı adres için Supabase hata vermez, boş kimlik döner
    if (data.user && (data.user.identities?.length ?? 0) === 0)
      return { ok: false, error: "Bu e-posta ile kayıtlı bir hesap zaten var. Giriş yapın veya şifrenizi sıfırlayın." };
    if (!data.session)
      return {
        ok: true,
        message: `${mail} adresine bir onay e-postası gönderdik. Linke tıklayarak hesabınızı etkinleştirin, ardından giriş yapın.`,
      };
    return { ok: true };
  },

  login: async ({ email, password }) => {
    const { error } = await supabase.auth.signInWithPassword({ email: normalizeEmail(email), password });
    if (error) return { ok: false, error: trError(error.message) };
    return { ok: true };
  },

  logout: async () => {
    await supabase.auth.signOut();
    set({ profile: null, accounts: [], invites: [] });
  },

  requestPasswordReset: async (email) => {
    const mail = normalizeEmail(email);
    if (!isEmail(mail)) return { ok: false, error: "Geçerli bir e-posta adresi girin." };
    const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${siteOrigin()}/reset-password` });
    if (error) return { ok: false, error: trError(error.message) };
    return { ok: true };
  },

  setNewPassword: async (password) => {
    if (password.length < MIN_PASSWORD) return { ok: false, error: `Şifre en az ${MIN_PASSWORD} karakter olmalı.` };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { ok: false, error: trError(error.message) };
    return { ok: true, message: "Şifreniz güncellendi." };
  },

  resendConfirmation: async (email) => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: normalizeEmail(email),
      options: { emailRedirectTo: `${siteOrigin()}/login?confirmed=1` },
    });
    if (error) return { ok: false, error: trError(error.message) };
    return { ok: true, message: "Onay e-postası yeniden gönderildi." };
  },

  updateProfile: async ({ fullName }) => {
    const name = fullName.trim();
    const p = get().profile;
    if (!p) return { ok: false, error: "Oturum bulunamadı." };
    if (!name) return { ok: false, error: "Ad soyad boş olamaz." };
    const { error } = await supabase.from("profiles").update({ full_name: name }).eq("id", p.id);
    if (error) return { ok: false, error: trError(error.message) };
    await supabase.auth.updateUser({ data: { full_name: name } });
    set({ profile: { ...p, fullName: name } });
    return { ok: true, message: "Profil güncellendi." };
  },

  changePassword: async ({ current, next }) => {
    const p = get().profile;
    if (!p) return { ok: false, error: "Oturum bulunamadı." };
    if (next.length < MIN_PASSWORD) return { ok: false, error: `Yeni şifre en az ${MIN_PASSWORD} karakter olmalı.` };
    // Mevcut şifre doğrulaması
    const check = await supabase.auth.signInWithPassword({ email: p.email, password: current });
    if (check.error) return { ok: false, error: "Mevcut şifre hatalı." };
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) return { ok: false, error: trError(error.message) };
    return { ok: true, message: "Şifre güncellendi." };
  },

  deleteMyAccount: async () => {
    const { error } = await supabase.rpc("delete_my_account");
    if (error) return { ok: false, error: trError(error.message) };
    await supabase.auth.signOut();
    set({ profile: null, accounts: [], invites: [] });
    return { ok: true };
  },

  loadTeam: async () => {
    const p = get().profile;
    if (!p) return;
    const { data: rows } = await supabase.from("profiles").select("*").order("created_at");
    const accounts = ((rows ?? []) as ProfileRow[]).map(toAccount);
    let invites: Invite[] = [];
    if (p.role === "admin") {
      const { data } = await supabase.from("invites").select("*").order("created_at", { ascending: false });
      invites = (data ?? []).map((i: { id: string; email: string; role: Role; created_at: string; expires_at: string }) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        createdAt: i.created_at,
        expiresAt: i.expires_at,
      }));
    }
    set({ accounts, invites });
  },

  invite: async ({ email, role }) => {
    const mail = normalizeEmail(email);
    if (!isEmail(mail)) return { ok: false, error: "Geçerli bir e-posta adresi girin." };
    if (get().accounts.some((a) => a.email === mail))
      return { ok: false, error: "Bu e-posta zaten kayıtlı bir kullanıcıya ait." };
    const { error } = await supabase.from("invites").insert({ email: mail, role, invited_by: get().profile?.id });
    if (error) return { ok: false, error: trError(error.message) };
    await get().loadTeam();
    return { ok: true, message: "Davet oluşturuldu." };
  },

  cancelInvite: async (id) => {
    const { error } = await supabase.from("invites").delete().eq("id", id);
    if (error) return { ok: false, error: trError(error.message) };
    set((s) => ({ invites: s.invites.filter((i) => i.id !== id) }));
    return { ok: true };
  },

  setRole: async (userId, role) => {
    const { error } = await supabase.rpc("set_user_role", { target: userId, new_role: role });
    if (error) return { ok: false, error: trError(error.message) };
    set((s) => ({ accounts: s.accounts.map((a) => (a.id === userId ? { ...a, role } : a)) }));
    return { ok: true };
  },

  removeAccount: async (userId) => {
    const { error } = await supabase.rpc("remove_user", { target: userId });
    if (error) return { ok: false, error: trError(error.message) };
    set((s) => ({ accounts: s.accounts.filter((a) => a.id !== userId) }));
    return { ok: true };
  },
}));

// ---------- Oturum takibi (tarayıcıda bir kez) ----------
let started = false;
let currentUserId: string | null = null;

async function applySession(session: Session | null, isSignIn: boolean) {
  const uid = session?.user.id ?? null;
  if (!uid) {
    currentUserId = null;
    useAuthStore.setState({ profile: null, accounts: [], invites: [], ready: true });
    return;
  }
  // Sorgu nesnesi tembeldir: await edilmezse istek hiç gönderilmez
  const stampLogin = async () => {
    const now = new Date().toISOString();
    await supabase.from("profiles").update({ last_login_at: now }).eq("id", uid);
    return now;
  };
  const current = useAuthStore.getState().profile;
  if (uid === currentUserId && current) {
    // Onay linkinden gelişte oturum önce getSession ile işlenir, SIGNED_IN sonra gelir
    // (SIGNED_IN sekmeye dönüşte de gelebilir — 10 dk içinde tekrar yazma)
    const last = current.lastLoginAt ? Date.parse(current.lastLoginAt) : 0;
    if (isSignIn && Date.now() - last > 10 * 60_000) {
      const now = await stampLogin();
      useAuthStore.setState({ profile: { ...current, lastLoginAt: now }, ready: true });
    } else useAuthStore.setState({ ready: true });
    return;
  }
  currentUserId = uid;
  let profile = await fetchProfile(uid);
  // Tetikleyici çok nadiren gecikebilir — bir kez daha dene
  if (!profile) {
    await new Promise((r) => setTimeout(r, 800));
    profile = await fetchProfile(uid);
  }
  if (currentUserId !== uid) return;
  if (profile && isSignIn) profile = { ...profile, lastLoginAt: await stampLogin() };
  useAuthStore.setState({ profile, ready: true });
}

function startAuth() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (!supabaseConfigured) {
    useAuthStore.setState({ ready: true });
    return;
  }
  supabase.auth.getSession().then(({ data }) => applySession(data.session, false));
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION") return; // getSession ile işlendi
    // Kilitlenmeyi önlemek için Supabase çağrılarını callback dışında yap
    setTimeout(() => void applySession(session, event === "SIGNED_IN"), 0);
  });
}

/** İlk oturum kontrolü bitene kadar `false` döner (yanlış yönlendirme olmasın). */
export function useAuthHydrated() {
  const ready = useAuthStore((s) => s.ready);
  useEffect(() => startAuth(), []);
  return ready;
}

export function useSession() {
  useEffect(() => startAuth(), []);
  return useAuthStore((s) => s.profile);
}

/** Yönetici paneli için ekip listesini yükler */
export function useTeam() {
  const profileId = useAuthStore((s) => s.profile?.id);
  const loadTeam = useAuthStore((s) => s.loadTeam);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!profileId) return;
    loadTeam().then(() => setLoaded(true));
  }, [profileId, loadTeam]);
  return loaded;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase("tr");
  return (parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase("tr");
}
