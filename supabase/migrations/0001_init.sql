-- Fizibilite Platformu — ilk şema (Supabase)
-- Kullanıcılar Supabase Auth'ta (auth.users); uygulama verisi public şemada, hepsi RLS ile korunur.

-- ---------- Profiller ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null,
  role text not null default 'user' check (role in ('admin', 'user', 'viewer')),
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
alter table public.profiles enable row level security;

-- ---------- Davetler ----------
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  role text not null default 'user' check (role in ('admin', 'user', 'viewer')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.invites enable row level security;

-- ---------- Projeler ----------
create table public.projects (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('utility', 'ci', 'mesken', 'bess-ci', 'bess-utility')),
  inputs jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index projects_owner_name_uq on public.projects (owner_id, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));
create index projects_owner_updated_idx on public.projects (owner_id, updated_at desc);
alter table public.projects enable row level security;

-- ---------- Paylaşım linkleri (link proje verisini kendi içinde taşır; burada liste tutulur) ----------
create table public.share_links (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id text references public.projects (id) on delete set null,
  project_name text not null,
  url text not null,
  created_at timestamptz not null default now(),
  expires_at date
);
create index share_links_owner_idx on public.share_links (owner_id, created_at desc);
alter table public.share_links enable row level security;

-- ---------- Yardımcı: oturumdaki kullanıcı yönetici mi? ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

-- ---------- Yeni kayıt → profil ----------
-- İlk kullanıcı ve platform sahibi yönetici; davet edilmişse davetteki rol; değilse kullanıcı.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_email text := lower(new.email);
begin
  select i.role into v_role from public.invites i where i.email = v_email and i.expires_at > now();
  if v_email = 'fozanseyfi@gmail.com' or not exists (select 1 from public.profiles) then
    v_role := 'admin';
  end if;
  insert into public.profiles (id, full_name, email, role)
  values (new.id, coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(v_email, '@', 1)), v_email, coalesce(v_role, 'user'));
  delete from public.invites where email = v_email;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RLS politikaları ----------
-- profiles: herkes kendini görür; yönetici herkesi görür. Kullanıcı yalnız adını/son girişini değiştirir.
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
revoke update on public.profiles from authenticated, anon;
grant update (full_name, last_login_at) on public.profiles to authenticated;

-- invites: yalnız yönetici
create policy "invites_admin_all" on public.invites
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- projects: yalnız sahibi
create policy "projects_owner_all" on public.projects
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- share_links: yalnız sahibi
create policy "share_links_owner_all" on public.share_links
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- anon rolü hiçbir tabloya erişemez
revoke all on public.profiles, public.invites, public.projects, public.share_links from anon;

-- ---------- Yönetici işlemleri ----------
create or replace function public.set_user_role(target uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Yetkiniz yok.'; end if;
  if target = auth.uid() then raise exception 'Kendi rolünüzü değiştiremezsiniz.'; end if;
  if new_role not in ('admin', 'user', 'viewer') then raise exception 'Geçersiz rol.'; end if;
  update public.profiles set role = new_role where id = target;
end;
$$;

create or replace function public.remove_user(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Yetkiniz yok.'; end if;
  if target = auth.uid() then raise exception 'Kendinizi buradan silemezsiniz.'; end if;
  delete from auth.users where id = target;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Oturum yok.'; end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.set_user_role(uuid, text), public.remove_user(uuid), public.delete_my_account(), public.is_admin() from public, anon;
grant execute on function public.set_user_role(uuid, text), public.remove_user(uuid), public.delete_my_account(), public.is_admin() to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
