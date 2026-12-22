/**
 * Admin sayfaları + arayüz durumu için localStorage-backed store.
 * Kullanıcı / oturum bilgisi burada DEĞİL — bkz. auth-store.ts.
 */

"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { supabase } from "@/lib/supabase";

/** Oluşturulan paylaşım linki (link proje verisini içinde taşır — bkz. share-link.ts) */
export interface ShareLink {
  id: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  url: string;
  createdAt: string;
  /** Son geçerlilik (ISO tarih); boşsa süresiz */
  expiresAt: string | null;
}

interface AdminState {
  /** Paylaşım linkleri — Supabase share_links tablosu (loadShareLinks ile dolar) */
  shareLinks: ShareLink[];
  shareLinksFor: string | null;
  // ---------- UI state ----------
  /** Masaüstü sidebar daraltma durumu (true = ikon rail) */
  sidebarCollapsed: boolean;
  /** Proje detay sub-sidebar'ında her grup için açık/kapalı durum */
  projectGroupOpen: Record<string, boolean>;
  /** Mobil drawer açık mı? (persist edilmez) */
  mobileDrawerOpen: boolean;

  loadShareLinks: (userId: string) => Promise<void>;
  addShareLink: (link: ShareLink) => Promise<boolean>;
  removeShareLink: (id: string) => Promise<boolean>;
  toggleSidebar: () => void;
  setSidebarCollapsed: (v: boolean) => void;
  toggleProjectGroup: (groupId: string) => void;
  setProjectGroupOpen: (groupId: string, open: boolean) => void;
  openMobileDrawer: () => void;
  closeMobileDrawer: () => void;
}

export const useStore = create<AdminState>()(
  persist(
    (set) => ({
      shareLinks: [],
      shareLinksFor: null,
      sidebarCollapsed: false,
      projectGroupOpen: { analytics: true, financial: true, risk: true, reports: true },
      mobileDrawerOpen: false,

      loadShareLinks: async (userId) => {
        const { data } = await supabase.from("share_links").select("*").eq("owner_id", userId).order("created_at", { ascending: false });
        set({
          shareLinksFor: userId,
          shareLinks: (data ?? []).map((r: { id: string; owner_id: string; project_id: string | null; project_name: string; url: string; created_at: string; expires_at: string | null }) => ({
            id: r.id,
            ownerId: r.owner_id,
            projectId: r.project_id ?? "",
            projectName: r.project_name,
            url: r.url,
            createdAt: r.created_at,
            expiresAt: r.expires_at,
          })),
        });
      },
      addShareLink: async (link) => {
        const { error } = await supabase.from("share_links").insert({
          id: link.id,
          owner_id: link.ownerId,
          project_id: link.projectId || null,
          project_name: link.projectName,
          url: link.url,
          created_at: link.createdAt,
          expires_at: link.expiresAt,
        });
        if (error) return false;
        set((s) => ({ shareLinks: [link, ...s.shareLinks] }));
        return true;
      },
      removeShareLink: async (id) => {
        const { error } = await supabase.from("share_links").delete().eq("id", id);
        if (error) return false;
        set((s) => ({ shareLinks: s.shareLinks.filter((l) => l.id !== id) }));
        return true;
      },
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (v) => set({ sidebarCollapsed: v }),
      toggleProjectGroup: (groupId) =>
        set((s) => ({
          projectGroupOpen: { ...s.projectGroupOpen, [groupId]: !s.projectGroupOpen[groupId] },
        })),
      setProjectGroupOpen: (groupId, open) =>
        set((s) => ({
          projectGroupOpen: { ...s.projectGroupOpen, [groupId]: open },
        })),
      openMobileDrawer: () => set({ mobileDrawerOpen: true }),
      closeMobileDrawer: () => set({ mobileDrawerOpen: false }),
    }),
    {
      name: "ges-admin-store",
      version: 3,
      // v1: tek "shareLink" vardı ve hiçbir sayfaya bağlı değildi — atılır
      migrate: (old) => {
        const o = (old ?? {}) as Partial<AdminState>;
        return { sidebarCollapsed: !!o.sidebarCollapsed, projectGroupOpen: o.projectGroupOpen ?? {} } as unknown as AdminState;
      },
      // Yalnızca kalıcı olması gerekenler (eski sürümlerden kalan kullanıcı alanları atılır)
      partialize: (s) => ({
        sidebarCollapsed: s.sidebarCollapsed,
        projectGroupOpen: s.projectGroupOpen,
      }),
    }
  )
);
