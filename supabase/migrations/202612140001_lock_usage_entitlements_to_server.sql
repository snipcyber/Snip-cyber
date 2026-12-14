-- Usage plans are verified by the Vercel API against ExtensionPay.
-- End-user JWTs and anon keys must not invoke plan-parameterized wrappers.
-- The API calls the underlying functions using the service-role key only
-- after verifying the caller and the current ExtensionPay entitlement.
revoke all on function public.snip_api_get_usage(text) from public, anon, authenticated;
revoke all on function public.snip_api_reserve_usage(text) from public, anon, authenticated;
grant execute on function public.snip_api_get_usage(text) to service_role;
grant execute on function public.snip_api_reserve_usage(text) to service_role;