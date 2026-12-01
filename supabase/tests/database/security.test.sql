
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path TO public, extensions;

SELECT no_plan();

-- =========================================================
-- Expected tables
-- =========================================================

CREATE TEMP TABLE protected_tables (
    table_name text PRIMARY KEY
);

INSERT INTO protected_tables VALUES
    ('products'),
    ('orders'),
    ('order_items'),
    ('stock_reservations'),
    ('waitlist'),
    ('stripe_events');

-- =========================================================
-- Row Level Security
-- =========================================================

SELECT ok(
    COALESCE(c.relrowsecurity, false),
    format('RLS should be enabled on public.%s', t.table_name)
)
FROM protected_tables AS t
LEFT JOIN pg_catalog.pg_class AS c
    ON c.oid = to_regclass(
        format('public.%I', t.table_name)
    )
ORDER BY t.table_name;

-- =========================================================
-- Public table permissions
-- =========================================================

SELECT is(
    has_table_privilege(
        r.role_name,
        format('public.%I', t.table_name),
        p.privilege
    ),
    (
        t.table_name = 'products'
        AND p.privilege = 'SELECT'
    ),
    format(
        '%s: %s permission on public.%s',
        r.role_name,
        p.privilege,
        t.table_name
    )
)
FROM protected_tables AS t
CROSS JOIN (
    VALUES
        ('anon'),
        ('authenticated')
) AS r(role_name)
CROSS JOIN (
    VALUES
        ('SELECT'),
        ('INSERT'),
        ('UPDATE'),
        ('DELETE'),
        ('TRUNCATE'),
        ('REFERENCES'),
        ('TRIGGER')
) AS p(privilege)
ORDER BY
    t.table_name,
    r.role_name,
    p.privilege;

-- =========================================================
-- Backend table permissions
-- =========================================================

CREATE TEMP TABLE expected_service_permissions (
    table_name text PRIMARY KEY,
    privileges text[]
);

INSERT INTO expected_service_permissions VALUES
(
    'products',
    ARRAY[
        'SELECT', 'INSERT', 'UPDATE', 'DELETE',
        'TRUNCATE', 'REFERENCES', 'TRIGGER'
    ]
),
(
    'orders',
    ARRAY['SELECT', 'INSERT', 'UPDATE']
),
(
    'order_items',
    ARRAY['SELECT', 'INSERT']
),
(
    'stock_reservations',
    ARRAY['SELECT', 'INSERT', 'UPDATE']
),
(
    'waitlist',
    ARRAY[
        'SELECT', 'INSERT', 'UPDATE', 'DELETE',
        'TRUNCATE', 'REFERENCES', 'TRIGGER'
    ]
),
(
    'stripe_events',
    ARRAY['SELECT', 'INSERT', 'UPDATE']
);

SELECT is(
    has_table_privilege(
        'service_role',
        format('public.%I', t.table_name),
        p.privilege
    ),
    p.privilege = ANY(t.privileges),
    format(
        'service_role: %s permission on public.%s',
        p.privilege,
        t.table_name
    )
)
FROM expected_service_permissions AS t
CROSS JOIN (
    VALUES
        ('SELECT'),
        ('INSERT'),
        ('UPDATE'),
        ('DELETE'),
        ('TRUNCATE'),
        ('REFERENCES'),
        ('TRIGGER')
) AS p(privilege)
ORDER BY t.table_name, p.privilege;

-- =========================================================
-- Checkout function permissions
-- =========================================================

CREATE TEMP TABLE protected_functions (
    function_signature text PRIMARY KEY
);

INSERT INTO protected_functions VALUES
    (
        'public.create_checkout_order(uuid,integer,text,integer,text)'
    ),
    (
        'public.reserve_stock(uuid,uuid,integer,interval)'
    ),
    (
        'public.reserve_discount_code(uuid,text,interval)'
    ),
    (
        'public.consume_reservation(uuid)'
    ),
    (
        'public.release_reservation(uuid)'
    );

-- Functions must exist

SELECT ok(
    to_regprocedure(function_signature) IS NOT NULL,
    format('%s should exist', function_signature)
)
FROM protected_functions
ORDER BY function_signature;

-- Only the backend role should have EXECUTE permission
-- among the application roles.

SELECT is(
    has_function_privilege(
        r.role_name,
        to_regprocedure(f.function_signature)::oid,
        'EXECUTE'
    ),
    r.role_name = 'service_role',
    format(
        '%s: EXECUTE permission on %s',
        r.role_name,
        f.function_signature
    )
)
FROM protected_functions AS f
CROSS JOIN (
    VALUES
        ('anon'),
        ('authenticated'),
        ('service_role')
) AS r(role_name)
ORDER BY f.function_signature, r.role_name;

-- PUBLIC must not have EXECUTE permission

SELECT ok(
    NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS p
        CROSS JOIN LATERAL aclexplode(
            COALESCE(
                p.proacl,
                acldefault('f', p.proowner)
            )
        ) AS a
        WHERE p.oid = to_regprocedure(
            f.function_signature
        )
        AND a.grantee = 0
        AND a.privilege_type = 'EXECUTE'
    ),
    format(
        'PUBLIC should not execute %s',
        f.function_signature
    )
)
FROM protected_functions AS f
ORDER BY f.function_signature;

-- =========================================================
-- Function security configuration
-- =========================================================

SELECT ok(
    COALESCE(NOT p.prosecdef, false),
    format(
        '%s should use SECURITY INVOKER',
        f.function_signature
    )
)
FROM protected_functions AS f
LEFT JOIN pg_catalog.pg_proc AS p
    ON p.oid = to_regprocedure(f.function_signature)
ORDER BY f.function_signature;

SELECT ok(
    COALESCE(
        'search_path=""' = ANY(p.proconfig)
        OR 'search_path=' = ANY(p.proconfig),
        false
    ),
    format(
        '%s should have an empty search_path',
        f.function_signature
    )
)
FROM protected_functions AS f
LEFT JOIN pg_catalog.pg_proc AS p
    ON p.oid = to_regprocedure(f.function_signature)
ORDER BY f.function_signature;

-- =========================================================
-- RLS policies
-- =========================================================

SELECT is(
    (
        SELECT count(*)
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = t.table_name
    ),
    CASE
        WHEN t.table_name = 'products' THEN 1::bigint
        ELSE 0::bigint
    END,
    format(
        'public.%s should have the expected number of policies',
        t.table_name
    )
)
FROM protected_tables AS t
ORDER BY t.table_name;

SELECT ok(
    EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'products'
          AND policyname = 'Anyone can read active products'
          AND permissive = 'PERMISSIVE'
          AND cmd = 'SELECT'
          AND roles @> ARRAY[
              'anon'::name,
              'authenticated'::name
          ]
          AND cardinality(roles) = 2
          AND qual = 'active'
          AND with_check IS NULL
    ),
    'Products should expose only active products through RLS'
);

-- =========================================================
-- Default function privileges
-- =========================================================

SELECT ok(
    NOT EXISTS (
        SELECT 1
        FROM aclexplode(
            COALESCE(
                (
                    SELECT d.defaclacl
                    FROM pg_catalog.pg_default_acl AS d
                    WHERE d.defaclrole = 'postgres'::regrole
                      AND d.defaclnamespace = 0
                      AND d.defaclobjtype = 'f'
                ),
                acldefault('f', 'postgres'::regrole)
            )
        ) AS a
        WHERE a.grantee = 0
          AND a.privilege_type = 'EXECUTE'
    ),
    'New postgres functions should not grant EXECUTE to PUBLIC by default'
);

-- =========================================================
-- Default schema privileges
-- =========================================================

SELECT ok(
    NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_default_acl AS d
        CROSS JOIN LATERAL aclexplode(d.defaclacl) AS a
        WHERE d.defaclrole = 'postgres'::regrole
          AND d.defaclnamespace = 'public'::regnamespace
          AND d.defaclobjtype IN ('r', 'S', 'f')
          AND a.grantee IN (
              0::oid,
              'anon'::regrole::oid,
              'authenticated'::regrole::oid
          )
    ),
    'New public objects should not grant default privileges to public application roles'
);

-- =========================================================
-- Sequence permissions
-- =========================================================

SELECT ok(
    NOT has_sequence_privilege(
        'anon',
        'public.waitlist_id_seq',
        'USAGE, SELECT, UPDATE'
    ),
    'anon should not access the waitlist sequence'
);

SELECT ok(
    NOT has_sequence_privilege(
        'authenticated',
        'public.waitlist_id_seq',
        'USAGE, SELECT, UPDATE'
    ),
    'authenticated should not access the waitlist sequence'
);

SELECT ok(
    has_sequence_privilege(
        'service_role',
        'public.waitlist_id_seq',
        'USAGE'
    )
    AND has_sequence_privilege(
        'service_role',
        'public.waitlist_id_seq',
        'SELECT'
    )
    AND has_sequence_privilege(
        'service_role',
        'public.waitlist_id_seq',
        'UPDATE'
    ),
    'service_role should have full waitlist sequence access'
);

-- =========================================================
-- Real RLS behaviour
-- =========================================================

INSERT INTO public.products (
    id,
    slug,
    name,
    short_description,
    description,
    price_cents,
    stock,
    active
)
VALUES
(
    '00000000-0000-4000-8000-000000000001',
    'test-security-active',
    'Active Bible',
    'Test product',
    'Security test product',
    3300,
    30,
    true
),
(
    '00000000-0000-4000-8000-000000000002',
    'test-security-inactive',
    'Inactive Bible',
    'Test product',
    'Security test product',
    3300,
    30,
    false
);

-- =========================================================
-- Anonymous user
-- =========================================================

SET LOCAL ROLE anon;

SELECT is(
    (
        SELECT count(*)
        FROM public.products
        WHERE slug = 'test-security-active'
    ),
    1::bigint,
    'Anonymous users should see active products'
);

SELECT is(
    (
        SELECT count(*)
        FROM public.products
        WHERE slug = 'test-security-inactive'
    ),
    0::bigint,
    'Anonymous users should not see inactive products'
);

SELECT throws_ok(
    $$ SELECT * FROM public.orders $$,
    '42501',
    'permission denied for table orders',
    'Anonymous users should not read orders'
);

SELECT throws_ok(
    $$ SELECT * FROM public.waitlist $$,
    '42501',
    'permission denied for table waitlist',
    'Anonymous users should not read the waitlist'
);

SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'unauthorized-checkout',
            495,
            NULL
        )
    $$,
    '42501',
    'permission denied for function create_checkout_order',
    'Anonymous users should not execute checkout functions'
);

RESET ROLE;

-- =========================================================
-- Authenticated user
-- =========================================================

SET LOCAL ROLE authenticated;

SELECT is(
    (
        SELECT count(*)
        FROM public.products
        WHERE slug = 'test-security-active'
    ),
    1::bigint,
    'Authenticated users should see active products'
);

SELECT is(
    (
        SELECT count(*)
        FROM public.products
        WHERE slug = 'test-security-inactive'
    ),
    0::bigint,
    'Authenticated users should not see inactive products'
);

SELECT throws_ok(
    $$ SELECT * FROM public.orders $$,
    '42501',
    'permission denied for table orders',
    'Authenticated users should not read orders'
);

SELECT throws_ok(
    $$ SELECT * FROM public.waitlist $$,
    '42501',
    'permission denied for table waitlist',
    'Authenticated users should not read the waitlist'
);

SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'unauthorized-checkout',
            495,
            NULL
        )
    $$,
    '42501',
    'permission denied for function create_checkout_order',
    'Authenticated users should not execute checkout functions'
);

RESET ROLE;

-- =========================================================
-- Backend service role
-- =========================================================

SET LOCAL ROLE service_role;

SELECT is(
    (
        SELECT count(*)
        FROM public.products
        WHERE slug IN (
            'test-security-active',
            'test-security-inactive'
        )
    ),
    2::bigint,
    'Backend should see active and inactive products'
);

SELECT lives_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'authorized-service-checkout',
            495,
            NULL
        )
    $$,
    'Backend should be able to create a checkout'
);

SELECT is(
    (
        SELECT count(*)
        FROM public.orders
        WHERE access_token_hash =
            'authorized-service-checkout'
    ),
    1::bigint,
    'Backend should be able to read the created order'
);

RESET ROLE;

-- =========================================================
-- Finish
-- =========================================================

SELECT * FROM finish();

ROLLBACK;

