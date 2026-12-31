revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.sync_score() from authenticated;
revoke execute on function public.sync_s36() from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
