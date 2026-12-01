-- Purchase recovery (by browser and by email) was removed from the app, so its
-- tables and functions are unused. Apply this AFTER the release that removes
-- the code: the previous release still calls get_checkout_recovery_grant.
DROP FUNCTION public.cleanup_checkout_recovery(integer);
DROP FUNCTION public.get_checkout_recovery_grant(uuid, text);
DROP FUNCTION public.redeem_checkout_recovery_link(text, text);
DROP FUNCTION public.find_checkout_recovery_orders(text);
DROP FUNCTION public.claim_checkout_recovery_email(text);

DROP TABLE public.checkout_recovery_grants;
DROP TABLE public.checkout_recovery_links;
DROP TABLE public.checkout_recovery_email_limits;
