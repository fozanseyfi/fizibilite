-- Security Advisor: rls_auto_enable() (Supabase'in "otomatik RLS" olay tetikleyicisi)
-- API'den çağrılabilir durumdaydı. Olay tetikleyicisi için EXECUTE izni gerekmez.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Not: delete_my_account, is_admin, remove_user, set_user_role uyarıları bilinçli:
-- uygulama bunları oturum açmış kullanıcı olarak RPC ile çağırır; her biri içeride
-- auth.uid() / is_admin() kontrolü yapar (bkz. supabase/tests/rls_test.sql).
