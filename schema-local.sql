


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."claim_waitlist_email"("p_email" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_row public.waitlist%ROWTYPE;
  v_token uuid := gen_random_uuid();
BEGIN
  SELECT *
  INTO v_row
  FROM public.waitlist
  WHERE
    (p_email IS NULL OR user_email = p_email)
    AND confirmation_email_attempts < 5
    AND (
      (
        confirmation_email_status IN ('pending', 'failed')
        AND confirmation_email_next_retry_at <= now()
      )
      OR (
        confirmation_email_status = 'processing'
        AND confirmation_email_locked_until < now()
      )
    )
  ORDER BY confirmation_email_next_retry_at, id
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.waitlist
  SET
    confirmation_email_status = 'processing',
    confirmation_email_attempts = confirmation_email_attempts + 1,
    confirmation_email_claim_token = v_token,
    confirmation_email_locked_until = now() + interval '10 minutes'
  WHERE id = v_row.id;

  RETURN pg_catalog.jsonb_build_object(
    'email', v_row.user_email,
    'name', v_row.user_name,
    'code', v_row.discount_code,
    'expiresAt', v_row.discount_code_expires_at,
    'token', v_token
  );
END;
$$;


ALTER FUNCTION "public"."claim_waitlist_email"("p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."consume_reservation"("p_order_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_order_status text;
  v_item record;
  v_reserved_by_others bigint;
  v_all_available boolean := true;
  v_now timestamptz;
begin
  select o.status
  into v_order_status
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order_status not in ('pending_payment', 'payment_failed', 'cancelled') then
    return v_order_status;
  end if;

  if not exists (
    select 1 from public.order_items as oi where oi.order_id = p_order_id
  ) then
    raise exception 'Order has no items';
  end if;

  for v_item in
    select oi.product_id, oi.quantity, p.stock
    from public.order_items as oi
    join public.products as p on p.id = oi.product_id
    where oi.order_id = p_order_id
    order by oi.product_id
    for update of p
  loop
    v_now := pg_catalog.clock_timestamp();

    select coalesce(sum(r.quantity), 0)
    into v_reserved_by_others
    from public.stock_reservations as r
    where r.product_id = v_item.product_id
      and r.order_id <> p_order_id
      and r.status = 'active'
      and r.expires_at > v_now;

    if v_item.stock - v_reserved_by_others < v_item.quantity then
      v_all_available := false;
    end if;
  end loop;

  if not v_all_available then
    update public.orders
    set status = 'pending_refund'
    where id = p_order_id;

    return 'pending_refund';
  end if;

  update public.products as p
  set stock = p.stock - oi.quantity
  from public.order_items as oi
  where oi.order_id = p_order_id
    and oi.product_id = p.id;

  insert into public.stock_reservations (order_id, product_id, quantity, status, expires_at)
  select oi.order_id, oi.product_id, oi.quantity, 'consumed', pg_catalog.clock_timestamp()
  from public.order_items as oi
  where oi.order_id = p_order_id
  on conflict (order_id, product_id)
  do update set status = 'consumed', quantity = excluded.quantity;

  update public.orders
  set status = 'paid'
  where id = p_order_id;

  return 'paid';
end;
$$;


ALTER FUNCTION "public"."consume_reservation"("p_order_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."finish_waitlist_email"("p_email" "text", "p_token" "uuid", "p_success" boolean) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.waitlist
  SET
    confirmation_email_status = CASE
      WHEN p_success THEN 'sent'
      ELSE 'failed'
    END,

    confirmation_email_sent_at = CASE
      WHEN p_success THEN now()
      ELSE confirmation_email_sent_at
    END,

    confirmation_email_next_retry_at = CASE
      WHEN p_success THEN now()
      ELSE now() + (
        interval '15 minutes'
        * power(
            2,
            least(confirmation_email_attempts - 1, 4)
          )
      )
    END,

    confirmation_email_locked_until = NULL,
    confirmation_email_claim_token = NULL
  WHERE
    user_email = p_email
    AND confirmation_email_claim_token = p_token
    AND confirmation_email_status = 'processing';

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN v_updated = 1;
END;
$$;


ALTER FUNCTION "public"."finish_waitlist_email"("p_email" "text", "p_token" "uuid", "p_success" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."register_waitlist"("p_name" "text", "p_last_name" "text", "p_email" "text", "p_commercial_communications_accepted" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_code text;
  v_expires_at timestamptz;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(20261122, 50);

  IF EXISTS (
    SELECT 1
    FROM public.waitlist
    WHERE user_email = p_email
  ) THEN
    RETURN jsonb_build_object('status', 'existing');
  END IF;

  IF (
    SELECT count(*)
    FROM public.waitlist
    WHERE discount_code IS NOT NULL
  ) < 50 THEN
    v_code :=
      'MAAYAN-' ||
      upper(
        substr(
          replace(gen_random_uuid()::text, '-', ''),
          1,
          12
        )
      );
    v_expires_at := timestamptz '2027-01-01 08:00:00+00';
  END IF;

  INSERT INTO public.waitlist (
    user_name,
    user_last_name,
    user_email,
    privacy_accepted_at,
    commercial_communications_accepted_at,
    discount_code,
    discount_code_expires_at
  )
  VALUES (
    p_name,
    p_last_name,
    p_email,
    now(),
    CASE
      WHEN p_commercial_communications_accepted THEN now()
      ELSE NULL
    END,
    v_code,
    v_expires_at
  );

  RETURN jsonb_build_object(
    'status', 'created',
    'code', v_code
  );
END;
$$;


ALTER FUNCTION "public"."register_waitlist"("p_name" "text", "p_last_name" "text", "p_email" "text", "p_commercial_communications_accepted" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."release_reservation"("p_order_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_order_status text;
begin
  select o.status
  into v_order_status
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order_status not in ('pending_payment', 'payment_failed') then
    return v_order_status;
  end if;

  update public.stock_reservations
  set status = 'released'
  where order_id = p_order_id
    and status = 'active';

  update public.orders
  set status = 'cancelled'
  where id = p_order_id;

  return 'cancelled';
end;
$$;


ALTER FUNCTION "public"."release_reservation"("p_order_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reserve_stock"("p_order_id" "uuid", "p_product_id" "uuid", "p_quantity" integer, "p_ttl" interval DEFAULT '00:15:00'::interval) RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_order_status text;
  v_order_quantity integer;
  v_stock integer;
  v_reserved integer;
  v_existing public.stock_reservations%rowtype;
  v_reservation_id uuid;
  v_now timestamptz;
begin
  if p_order_id is null
    or p_product_id is null
    or p_quantity is null
    or p_quantity <= 0
    or p_ttl is null
    or p_ttl <= interval '0'
    or p_ttl > interval '1 day' then
    raise exception 'Invalid stock reservation parameters';
  end if;

  select o.status
  into v_order_status
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found or v_order_status <> 'pending_payment' then
    raise exception 'Stock can only be reserved for a pending order';
  end if;

  select oi.quantity
  into v_order_quantity
  from public.order_items as oi
  where oi.order_id = p_order_id
    and oi.product_id = p_product_id;

  if not found or v_order_quantity <> p_quantity then
    raise exception 'Reservation quantity must match the order item';
  end if;

  select p.stock
  into v_stock
  from public.products as p
  where p.id = p_product_id
    and p.active
  for update;

  if not found then
    raise exception 'Product is unavailable';
  end if;

  select r.*
  into v_existing
  from public.stock_reservations as r
  where r.order_id = p_order_id
    and r.product_id = p_product_id
  for update;

  v_now := pg_catalog.clock_timestamp();

  if found then
    if v_existing.status = 'active'
      and v_existing.expires_at > v_now
      and v_existing.quantity = p_quantity then
      update public.stock_reservations
      set expires_at = v_now + p_ttl
      where id = v_existing.id
      returning id into v_reservation_id;

      return v_reservation_id;
    end if;

    if v_existing.status = 'consumed' then
      raise exception 'This order already consumed its reservation';
    end if;
  end if;

  select coalesce(sum(r.quantity), 0)::integer
  into v_reserved
  from public.stock_reservations as r
  where r.product_id = p_product_id
    and r.status = 'active'
    and r.expires_at > v_now;

  if v_stock - v_reserved < p_quantity then
    raise exception 'Insufficient stock';
  end if;

  if v_existing.id is not null then
    update public.stock_reservations
    set quantity = p_quantity,
        status = 'active',
        expires_at = v_now + p_ttl
    where id = v_existing.id
    returning id into v_reservation_id;
  else
    insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
    values (p_order_id, p_product_id, p_quantity, v_now + p_ttl)
    returning id into v_reservation_id;
  end if;

  return v_reservation_id;
end;
$$;


ALTER FUNCTION "public"."reserve_stock"("p_order_id" "uuid", "p_product_id" "uuid", "p_quantity" integer, "p_ttl" interval) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."order_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "product_id" "uuid" NOT NULL,
    "product_name" "text" NOT NULL,
    "unit_price_cents" integer NOT NULL,
    "quantity" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "order_items_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "order_items_unit_price_cents_check" CHECK (("unit_price_cents" > 0))
);


ALTER TABLE "public"."order_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."orders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "access_token_hash" "text" NOT NULL,
    "customer_email" "text",
    "status" "text" DEFAULT 'pending_payment'::"text" NOT NULL,
    "subtotal_cents" integer NOT NULL,
    "shipping_cents" integer DEFAULT 0 NOT NULL,
    "total_cents" integer NOT NULL,
    "currency" "text" DEFAULT 'eur'::"text" NOT NULL,
    "stripe_payment_intent_id" "text",
    "shipping_name" "text",
    "shipping_address_line1" "text",
    "shipping_address_line2" "text",
    "shipping_city" "text",
    "shipping_region" "text",
    "shipping_postal_code" "text",
    "shipping_country_code" "text" DEFAULT 'ES'::"text",
    "shipping_phone" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "stripe_checkout_session_id" "text",
    "discount_cents" integer DEFAULT 0 NOT NULL,
    "discount_code" "text",
    "paid_at" timestamp with time zone,
    "confirmation_email_sent_at" timestamp with time zone,
    CONSTRAINT "orders_check" CHECK ((("total_cents" > 0) AND ("total_cents" = ("subtotal_cents" + "shipping_cents")))),
    CONSTRAINT "orders_currency_check" CHECK (("currency" = 'eur'::"text")),
    CONSTRAINT "orders_shipping_cents_check" CHECK (("shipping_cents" >= 0)),
    CONSTRAINT "orders_shipping_country_code_check" CHECK (("shipping_country_code" = 'ES'::"text")),
    CONSTRAINT "orders_status_check" CHECK (("status" = ANY (ARRAY['pending_payment'::"text", 'paid'::"text", 'payment_failed'::"text", 'cancelled'::"text", 'fulfilled'::"text", 'refunded'::"text", 'pending_refund'::"text"]))),
    CONSTRAINT "orders_subtotal_cents_check" CHECK (("subtotal_cents" >= 0))
);


ALTER TABLE "public"."orders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."products" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "slug" "text" NOT NULL,
    "name" "text" NOT NULL,
    "short_description" "text" NOT NULL,
    "description" "text" NOT NULL,
    "price_cents" integer NOT NULL,
    "stock" integer DEFAULT 0 NOT NULL,
    "image_paths" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "features" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "contents" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "specs" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "products_price_cents_check" CHECK (("price_cents" > 0)),
    CONSTRAINT "products_stock_check" CHECK (("stock" >= 0))
);


ALTER TABLE "public"."products" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_reservations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "product_id" "uuid" NOT NULL,
    "quantity" integer NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_reservations_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "stock_reservations_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'consumed'::"text", 'released'::"text"])))
);


ALTER TABLE "public"."stock_reservations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stripe_events" (
    "id" "text" NOT NULL,
    "type" "text" NOT NULL,
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    "processing_error" "text",
    "attempts" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "stripe_events_attempts_check" CHECK (("attempts" >= 0))
);


ALTER TABLE "public"."stripe_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."waitlist" (
    "id" bigint NOT NULL,
    "user_email" character varying NOT NULL,
    "user_name" character varying NOT NULL,
    "user_last_name" character varying NOT NULL,
    "privacy_accepted_at" timestamp with time zone NOT NULL,
    "discount_code" "text",
    "confirmation_email_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "confirmation_email_sent_at" timestamp with time zone,
    "confirmation_email_attempts" integer DEFAULT 0 NOT NULL,
    "confirmation_email_next_retry_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "confirmation_email_locked_until" timestamp with time zone,
    "confirmation_email_claim_token" "uuid",
    "commercial_communications_accepted_at" timestamp with time zone,
    "discount_code_expires_at" timestamp with time zone,
    "discount_code_used_at" timestamp with time zone,
    "discount_code_used_order_id" "uuid",
    "discount_code_reserved_order_id" "uuid",
    "discount_code_reserved_until" timestamp with time zone,
    CONSTRAINT "waitlist_confirmation_email_status_check" CHECK (("confirmation_email_status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sent'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."waitlist" OWNER TO "postgres";


COMMENT ON TABLE "public"."waitlist" IS 'Waitlist';



ALTER TABLE "public"."waitlist" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."waitlist_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_product_id_key" UNIQUE ("order_id", "product_id");



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_access_token_hash_key" UNIQUE ("access_token_hash");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_stripe_checkout_session_id_key" UNIQUE ("stripe_checkout_session_id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_stripe_payment_intent_id_key" UNIQUE ("stripe_payment_intent_id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."stock_reservations"
    ADD CONSTRAINT "stock_reservations_order_id_product_id_key" UNIQUE ("order_id", "product_id");



ALTER TABLE ONLY "public"."stock_reservations"
    ADD CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stripe_events"
    ADD CONSTRAINT "stripe_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waitlist"
    ADD CONSTRAINT "waitlist_discount_code_key" UNIQUE ("discount_code");



ALTER TABLE ONLY "public"."waitlist"
    ADD CONSTRAINT "waitlist_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waitlist"
    ADD CONSTRAINT "waitlist_user_email_key" UNIQUE ("user_email");



CREATE INDEX "order_items_product_id_idx" ON "public"."order_items" USING "btree" ("product_id");



CREATE INDEX "orders_status_created_at_idx" ON "public"."orders" USING "btree" ("status", "created_at" DESC);



CREATE INDEX "stock_reservations_active_product_expiry_idx" ON "public"."stock_reservations" USING "btree" ("product_id", "expires_at") WHERE ("status" = 'active'::"text");



CREATE INDEX "stock_reservations_order_id_idx" ON "public"."stock_reservations" USING "btree" ("order_id");



CREATE INDEX "stock_reservations_product_id_idx" ON "public"."stock_reservations" USING "btree" ("product_id");



CREATE OR REPLACE TRIGGER "orders_set_updated_at" BEFORE UPDATE ON "public"."orders" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_reservations"
    ADD CONSTRAINT "stock_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_reservations"
    ADD CONSTRAINT "stock_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE RESTRICT;



CREATE POLICY "Anyone can read active products" ON "public"."products" FOR SELECT TO "authenticated", "anon" USING ("active");



ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stock_reservations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stripe_events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."waitlist" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_waitlist_email"("p_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_waitlist_email"("p_email" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."consume_reservation"("p_order_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."consume_reservation"("p_order_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."finish_waitlist_email"("p_email" "text", "p_token" "uuid", "p_success" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."finish_waitlist_email"("p_email" "text", "p_token" "uuid", "p_success" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."register_waitlist"("p_name" "text", "p_last_name" "text", "p_email" "text", "p_commercial_communications_accepted" boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."register_waitlist"("p_name" "text", "p_last_name" "text", "p_email" "text", "p_commercial_communications_accepted" boolean) FROM "postgres";
GRANT ALL ON FUNCTION "public"."register_waitlist"("p_name" "text", "p_last_name" "text", "p_email" "text", "p_commercial_communications_accepted" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."release_reservation"("p_order_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."release_reservation"("p_order_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reserve_stock"("p_order_id" "uuid", "p_product_id" "uuid", "p_quantity" integer, "p_ttl" interval) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reserve_stock"("p_order_id" "uuid", "p_product_id" "uuid", "p_quantity" integer, "p_ttl" interval) TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM PUBLIC;



GRANT SELECT,INSERT ON TABLE "public"."order_items" TO "service_role";



GRANT SELECT,INSERT,UPDATE ON TABLE "public"."orders" TO "service_role";



GRANT ALL ON TABLE "public"."products" TO "service_role";
GRANT SELECT ON TABLE "public"."products" TO "anon";
GRANT SELECT ON TABLE "public"."products" TO "authenticated";



GRANT SELECT,INSERT,UPDATE ON TABLE "public"."stock_reservations" TO "service_role";



GRANT SELECT,INSERT,UPDATE ON TABLE "public"."stripe_events" TO "service_role";



GRANT ALL ON TABLE "public"."waitlist" TO "service_role";



GRANT ALL ON SEQUENCE "public"."waitlist_id_seq" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";







