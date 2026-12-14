-- The API verifies ExtensionPay and signs user/plan/timestamp with a server-only
-- HMAC key. Provision the key separately; never commit it.
create schema if not exists private;
create table if not exists private.snip_quota_signing_secrets (
  id boolean primary key default true check (id),
  secret text not null
);
revoke all on schema private from public, anon, authenticated;
revoke all on table private.snip_quota_signing_secrets from public, anon, authenticated;

create or replace function public.snip_api_get_usage_verified(
  p_user_id uuid, p_plan text, p_issued_at bigint, p_signature text
) returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_secret text; v_expected text;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then raise exception 'Authenticated account mismatch'; end if;
  if p_plan not in ('free','pro','unlimited') then raise exception 'Invalid plan'; end if;
  if p_issued_at is null or abs(extract(epoch from now())::bigint - p_issued_at) > 90 then raise exception 'Expired entitlement signature'; end if;
  select secret into v_secret from private.snip_quota_signing_secrets where id = true;
  if v_secret is null then raise exception 'Quota signing key unavailable'; end if;
  v_expected := encode(extensions.hmac(convert_to(p_user_id::text || ':' || p_plan || ':' || p_issued_at::text,'UTF8'), convert_to(v_secret,'UTF8'),'sha256'),'hex');
  if p_signature is null or lower(p_signature) <> v_expected then raise exception 'Invalid entitlement signature'; end if;
  return public.snip_get_usage(p_user_id,p_plan);
end;
$$;

create or replace function public.snip_api_reserve_usage_verified(
  p_user_id uuid, p_plan text, p_issued_at bigint, p_signature text
) returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_secret text; v_expected text;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then raise exception 'Authenticated account mismatch'; end if;
  if p_plan not in ('free','pro','unlimited') then raise exception 'Invalid plan'; end if;
  if p_issued_at is null or abs(extract(epoch from now())::bigint - p_issued_at) > 90 then raise exception 'Expired entitlement signature'; end if;
  select secret into v_secret from private.snip_quota_signing_secrets where id = true;
  if v_secret is null then raise exception 'Quota signing key unavailable'; end if;
  v_expected := encode(extensions.hmac(convert_to(p_user_id::text || ':' || p_plan || ':' || p_issued_at::text,'UTF8'), convert_to(v_secret,'UTF8'),'sha256'),'hex');
  if p_signature is null or lower(p_signature) <> v_expected then raise exception 'Invalid entitlement signature'; end if;
  return public.snip_reserve_usage(p_user_id,p_plan);
end;
$$;

revoke all on function public.snip_api_get_usage_verified(uuid,text,bigint,text) from public, anon, authenticated;
revoke all on function public.snip_api_reserve_usage_verified(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.snip_api_get_usage_verified(uuid,text,bigint,text) to authenticated;
grant execute on function public.snip_api_reserve_usage_verified(uuid,text,bigint,text) to authenticated;