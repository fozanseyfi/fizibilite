-- RLS / tetikleyici / yönetici fonksiyonları testi. SQL editöründe çalıştırılır;
-- geçici test kullanıcıları (rls-*@test.local) oluşturur, sonunda hepsini siler.
-- Son satır: her test için ok = true beklenir.
create temp table t_res (n serial, test text, ok boolean, detail text);
grant all on t_res to authenticated, anon;
grant usage on sequence t_res_n_seq to authenticated, anon;

-- Temiz başlangıç (önceki yarım kalmış test)
delete from auth.users where email like 'rls-%@test.local';
delete from public.invites where email like 'rls-%@test.local';

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-a@test.local', '{"full_name":"Test A"}', now(), now()),
       ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-b@test.local', '{"full_name":"Test B"}', now(), now());

insert into t_res (test, ok, detail)
select 'profil tetikleyicisi: ad meta veriden', full_name = 'Test B', full_name from public.profiles where id = '22222222-2222-2222-2222-222222222222';
insert into t_res (test, ok, detail)
select 'ilk kayıt değilse rol = user', role = 'user', role from public.profiles where id = '22222222-2222-2222-2222-222222222222';

insert into public.invites (email, role) values ('rls-c@test.local', 'viewer');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'RLS-C@test.local', '{}', now(), now());
insert into t_res (test, ok, detail)
select 'davetli e-posta davetteki rolü alır (viewer)', role = 'viewer', role || ' / ad=' || full_name from public.profiles where id = '33333333-3333-3333-3333-333333333333';
insert into t_res (test, ok, detail)
select 'kullanılan davet silinir', count(*) = 0, count(*)::text from public.invites where email = 'rls-c@test.local';

-- A'yı test için yönetici yap (ilk kullanıcı kuralı canlı veride geçerli olmayabilir)
update public.profiles set role = 'admin' where id = '11111111-1111-1111-1111-111111111111';

insert into public.projects (id, owner_id, name, kind) values
  ('rls_pA', '11111111-1111-1111-1111-111111111111', 'Proje A', 'ci'),
  ('rls_pB', '22222222-2222-2222-2222-222222222222', 'Proje B', 'utility');
insert into public.share_links (id, owner_id, project_id, project_name, url) values
  ('rls_sA', '11111111-1111-1111-1111-111111111111', 'rls_pA', 'Proje A', 'https://x/p#a');

-- ================= B (kullanıcı) olarak =================
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', false);
set role authenticated;

insert into t_res (test, ok, detail)
select 'B yalnız kendi projesini görür', count(*) = 1 and bool_and(id = 'rls_pB'), count(*)::text from public.projects;
insert into t_res (test, ok, detail)
select 'B başkasının paylaşım linkini görmez', count(*) = 0, count(*)::text from public.share_links;
insert into t_res (test, ok, detail)
select 'B yalnız kendi profilini görür', count(*) = 1, count(*)::text from public.profiles;
insert into t_res (test, ok, detail)
select 'B davetleri göremez', count(*) = 0, count(*)::text from public.invites;
with u as (update public.projects set name = 'hack' where id = 'rls_pA' returning 1)
insert into t_res (test, ok, detail) select 'B A''nın projesini değiştiremez', count(*) = 0, count(*)::text from u;
with d as (delete from public.projects where id = 'rls_pA' returning 1)
insert into t_res (test, ok, detail) select 'B A''nın projesini silemez', count(*) = 0, count(*)::text from d;
with u as (update public.profiles set full_name = 'Yeni Ad B' where id = '22222222-2222-2222-2222-222222222222' returning 1)
insert into t_res (test, ok, detail) select 'B kendi adını değiştirebilir', count(*) = 1, count(*)::text from u;

do $$ begin
  insert into public.projects (id, owner_id, name, kind) values ('rls_x', '11111111-1111-1111-1111-111111111111', 'Sahte', 'ci');
  insert into t_res (test, ok, detail) values ('B başkası adına proje ekleyemez', false, 'eklendi!');
exception when others then
  insert into t_res (test, ok, detail) values ('B başkası adına proje ekleyemez', true, sqlerrm);
end $$;
do $$ begin
  insert into public.projects (id, owner_id, name, kind) values ('rls_dup', '22222222-2222-2222-2222-222222222222', '  proje   b ', 'ci');
  insert into t_res (test, ok, detail) values ('aynı adla ikinci proje engellenir', false, 'eklendi!');
exception when unique_violation then
  insert into t_res (test, ok, detail) values ('aynı adla ikinci proje engellenir', true, sqlerrm);
end $$;
do $$ begin
  update public.profiles set role = 'admin' where id = '22222222-2222-2222-2222-222222222222';
  insert into t_res (test, ok, detail) values ('B kendini yönetici yapamaz (doğrudan)', false, 'güncellendi!');
exception when others then
  insert into t_res (test, ok, detail) values ('B kendini yönetici yapamaz (doğrudan)', true, sqlerrm);
end $$;
do $$ begin
  perform public.set_user_role('33333333-3333-3333-3333-333333333333', 'admin');
  insert into t_res (test, ok, detail) values ('B rol değiştiremez (fonksiyon)', false, 'çalıştı!');
exception when others then
  insert into t_res (test, ok, detail) values ('B rol değiştiremez (fonksiyon)', true, sqlerrm);
end $$;
do $$ begin
  perform public.remove_user('11111111-1111-1111-1111-111111111111');
  insert into t_res (test, ok, detail) values ('B üye silemez', false, 'çalıştı!');
exception when others then
  insert into t_res (test, ok, detail) values ('B üye silemez', true, sqlerrm);
end $$;
do $$ begin
  insert into public.invites (email, role) values ('rls-x@test.local', 'admin');
  insert into t_res (test, ok, detail) values ('B davet oluşturamaz', false, 'eklendi!');
exception when others then
  insert into t_res (test, ok, detail) values ('B davet oluşturamaz', true, sqlerrm);
end $$;

-- ================= A (yönetici) olarak =================
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false);
set role authenticated;

insert into t_res (test, ok, detail)
select 'yönetici tüm üyeleri görür', count(*) >= 3, count(*)::text from public.profiles where email like 'rls-%';
insert into t_res (test, ok, detail)
select 'yönetici de başkasının projesini görmez', count(*) = 1 and bool_and(id = 'rls_pA'), count(*)::text from public.projects;
do $$ begin
  perform public.set_user_role('22222222-2222-2222-2222-222222222222', 'viewer');
  insert into t_res (test, ok, detail) values ('yönetici rol değiştirir', true, 'ok');
exception when others then
  insert into t_res (test, ok, detail) values ('yönetici rol değiştirir', false, sqlerrm);
end $$;
do $$ begin
  perform public.set_user_role('11111111-1111-1111-1111-111111111111', 'user');
  insert into t_res (test, ok, detail) values ('yönetici kendi rolünü düşüremez', false, 'çalıştı!');
exception when others then
  insert into t_res (test, ok, detail) values ('yönetici kendi rolünü düşüremez', true, sqlerrm);
end $$;
do $$ begin
  insert into public.invites (email, role) values ('rls-d@test.local', 'user');
  insert into t_res (test, ok, detail) values ('yönetici davet oluşturur', true, 'ok');
exception when others then
  insert into t_res (test, ok, detail) values ('yönetici davet oluşturur', false, sqlerrm);
end $$;
do $$ begin
  perform public.remove_user('33333333-3333-3333-3333-333333333333');
  insert into t_res (test, ok, detail) values ('yönetici üye siler', true, 'ok');
exception when others then
  insert into t_res (test, ok, detail) values ('yönetici üye siler', false, sqlerrm);
end $$;

-- ================= Girişsiz (anon) =================
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
do $$ begin
  perform count(*) from public.projects;
  insert into t_res (test, ok, detail) values ('girişsiz kullanıcı projelere erişemez', false, 'okudu!');
exception when others then
  insert into t_res (test, ok, detail) values ('girişsiz kullanıcı projelere erişemez', true, sqlerrm);
end $$;
do $$ begin
  perform count(*) from public.profiles;
  insert into t_res (test, ok, detail) values ('girişsiz kullanıcı profillere erişemez', false, 'okudu!');
exception when others then
  insert into t_res (test, ok, detail) values ('girişsiz kullanıcı profillere erişemez', true, sqlerrm);
end $$;

-- ================= Sonuç kontrolleri (postgres) =================
reset role;
select set_config('request.jwt.claims', '', false);
insert into t_res (test, ok, detail)
select 'rol değişikliği kalıcı (B = viewer)', role = 'viewer', role from public.profiles where id = '22222222-2222-2222-2222-222222222222';
insert into t_res (test, ok, detail)
select 'silinen üyenin profili de silindi', count(*) = 0, count(*)::text from public.profiles where id = '33333333-3333-3333-3333-333333333333';
insert into t_res (test, ok, detail)
select 'A''nın projesi B tarafından bozulmadı', name = 'Proje A', name from public.projects where id = 'rls_pA';

-- Temizlik
delete from auth.users where email like 'rls-%@test.local';
delete from public.invites where email like 'rls-%@test.local';
insert into t_res (test, ok, detail)
select 'temizlik: test projeleri silindi (cascade)', count(*) = 0, count(*)::text from public.projects where id like 'rls_%';

select n, ok, test, detail from t_res order by n;
