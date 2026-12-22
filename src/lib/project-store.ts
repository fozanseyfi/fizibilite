/**
 * Proje deposu — Supabase `projects` tablosu (kullanıcıya özel, RLS ile korunur).
 *
 * Oturum açılınca kullanıcının projeleri yüklenir; kaydet / sil doğrudan
 * veritabanına yazar. Platform bulut hesabına geçmeden önce projeler tarayıcıda
 * (localStorage) tutuluyordu: aynı e-postayla ilk girişte o projeler otomatik
 * olarak hesaba aktarılır.
 */

"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { ProjectSummary } from "@/lib/models/types";
import { trError, useAuthStore, useSession } from "@/lib/auth-store";
import { supabase } from "@/lib/supabase";

export type ProjectKind = "utility" | "ci" | "mesken" | "bess-ci" | "bess-utility";

export interface StoredProject {
  id: string;
  ownerId: string;
  name: string;
  kind: ProjectKind;
  /** Model girdileri (CiInputs | UtilityInputs) */
  inputs: Record<string, unknown>;
  summary: ProjectSummary;
  createdAt: string;
  updatedAt: string;
}

export type SaveResult = { ok: true; id: string } | { ok: false; error: string };

interface ProjectState {
  /** Projeleri yüklenmiş kullanıcı (null: henüz yüklenmedi) */
  loadedFor: string | null;
  projects: StoredProject[];
  load: (userId: string) => Promise<void>;
  save: (input: {
    id?: string;
    ownerId: string;
    name: string;
    kind: ProjectKind;
    inputs: Record<string, unknown>;
    summary: ProjectSummary;
  }) => Promise<SaveResult>;
  remove: (id: string) => Promise<boolean>;
}

/** Ad karşılaştırması: büyük/küçük harf ve fazla boşluk farkı yok sayılır. */
export const normalizeName = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");

const newId = () => `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

interface Row {
  id: string;
  owner_id: string;
  name: string;
  kind: ProjectKind;
  inputs: Record<string, unknown>;
  summary: ProjectSummary;
  created_at: string;
  updated_at: string;
}
const fromRow = (r: Row): StoredProject => ({
  id: r.id,
  ownerId: r.owner_id,
  name: r.name,
  kind: r.kind,
  inputs: r.inputs ?? {},
  summary: r.summary ?? ({} as ProjectSummary),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const dupMessage = (name: string) => `“${name}” adında bir projeniz zaten var. Lütfen proje adını değiştirin.`;

export const useProjectStore = create<ProjectState>()((set, get) => ({
  loadedFor: null,
  projects: [],

  load: async (userId) => {
    const { data, error } = await supabase.from("projects").select("*").eq("owner_id", userId).order("updated_at", { ascending: false });
    if (error) {
      console.error("[projects] yüklenemedi:", error.message);
      set({ loadedFor: userId, projects: [] });
      return;
    }
    set({ loadedFor: userId, projects: ((data ?? []) as Row[]).map(fromRow) });
    await importLocalProjects(userId);
  },

  save: async ({ id, ownerId, name, kind, inputs, summary }) => {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return { ok: false, error: "Proje adı boş olamaz." };
    const dup = get().projects.find((p) => p.ownerId === ownerId && p.id !== id && normalizeName(p.name) === normalizeName(clean));
    if (dup) return { ok: false, error: dupMessage(dup.name) };

    const now = new Date().toISOString();
    const existing = id ? get().projects.find((p) => p.id === id && p.ownerId === ownerId) : undefined;
    const row = {
      id: existing?.id ?? newId(),
      owner_id: ownerId,
      name: clean,
      kind,
      inputs,
      summary,
      updated_at: now,
      ...(existing ? {} : { created_at: now }),
    };
    const { data, error } = await supabase.from("projects").upsert(row).select().single();
    if (error) {
      if (error.code === "23505") return { ok: false, error: dupMessage(clean) };
      return { ok: false, error: `Proje kaydedilemedi: ${trError(error.message)}` };
    }
    const saved = fromRow(data as Row);
    set((s) => ({
      projects: [saved, ...s.projects.filter((p) => p.id !== saved.id)],
    }));
    return { ok: true, id: saved.id };
  },

  remove: async (id) => {
    const { error } = await supabase.from("projects").delete().eq("id", id);
    if (error) return false;
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
    return true;
  },
}));

/**
 * Bulut öncesi tarayıcıda kalan projeleri aktar (bir kez). Eski yerel hesap
 * e-postası oturumdaki e-postayla eşleşirse o hesabın projeleri yüklenir.
 */
async function importLocalProjects(userId: string) {
  if (typeof window === "undefined") return;
  const flag = `fiz-imported-${userId}`;
  try {
    if (localStorage.getItem(flag)) return;
    const email = useAuthStore.getState().profile?.email;
    const authRaw = localStorage.getItem("fiz-auth-store");
    const projRaw = localStorage.getItem("fiz-project-store");
    if (!email || !authRaw || !projRaw) {
      localStorage.setItem(flag, "1");
      return;
    }
    const accounts: { id: string; email: string }[] = JSON.parse(authRaw)?.state?.accounts ?? [];
    const localIds = new Set(accounts.filter((a) => a.email?.toLowerCase() === email.toLowerCase()).map((a) => a.id));
    const local: StoredProject[] = (JSON.parse(projRaw)?.state?.projects ?? []).filter((p: StoredProject) => localIds.has(p.ownerId));
    const taken = new Set(useProjectStore.getState().projects.map((p) => normalizeName(p.name)));
    const rows = local
      .filter((p) => !taken.has(normalizeName(p.name)))
      .map((p) => ({
        id: p.id,
        owner_id: userId,
        name: p.name.trim().replace(/\s+/g, " "),
        kind: p.kind,
        inputs: p.inputs,
        summary: p.summary,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
      }));
    if (rows.length) {
      const { data, error } = await supabase.from("projects").upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select();
      if (error) {
        console.error("[projects] yerel aktarım başarısız:", error.message);
        return; // bayrak koyma — sonraki girişte tekrar denenir
      }
      const added = ((data ?? []) as Row[]).map(fromRow);
      useProjectStore.setState((s) => ({
        projects: [...s.projects, ...added].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      }));
    }
    localStorage.setItem(flag, "1");
  } catch (e) {
    console.error("[projects] yerel aktarım hatası:", e);
  }
}

/** Oturumdaki kullanıcının projeleri yüklendi mi? (ilk render'da "bulunamadı" göstermemek için) */
export function useProjectsHydrated() {
  const session = useSession();
  const loadedFor = useProjectStore((s) => s.loadedFor);
  const load = useProjectStore((s) => s.load);
  useEffect(() => {
    if (session && loadedFor !== session.id) void load(session.id);
  }, [session, loadedFor, load]);
  return !!session && loadedFor === session.id;
}

/** Oturumdaki kullanıcının projeleri, en son güncellenen önce. */
export function useMyProjects() {
  const session = useSession();
  useProjectsHydrated();
  const projects = useProjectStore((s) => s.projects);
  if (!session) return [];
  return projects.filter((p) => p.ownerId === session.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
