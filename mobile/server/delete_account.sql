-- Удаление своего аккаунта из приложения. App Store требует это от приложений с регистрацией.
-- Выполнить один раз в базе сервера. Записи человека в других таблицах должны ссылаться
-- на auth.users(id) с "on delete cascade" — тогда они удалятся вместе с аккаунтом.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
