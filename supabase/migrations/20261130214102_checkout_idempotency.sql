ALTER TABLE public.orders
ADD COLUMN checkout_attempt_id uuid,
ADD COLUMN checkout_request_hash text,
ADD COLUMN stripe_session_expires_at timestamptz;

ALTER TABLE public.orders
ADD CONSTRAINT orders_checkout_attempt_id_unique
UNIQUE (checkout_attempt_id);

ALTER TABLE public.orders
ADD CONSTRAINT orders_checkout_attempt_consistency
CHECK (
    (checkout_attempt_id IS NULL
        AND checkout_request_hash IS NULL)
    OR
    (checkout_attempt_id IS NOT NULL
        AND checkout_request_hash IS NOT NULL)
);
