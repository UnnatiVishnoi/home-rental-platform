# Appwrite TablesDB Migration Plan — Phase 2A

**Project:** Home Rental Platform (Makaan Mitra NextGen)
**Migration:** Supabase (PostgreSQL) → Appwrite TablesDB
**Phase:** 2A — Migration Plan (READ-ONLY planning; no database changes)
**Status:** Revised for populated `profiles` / `properties` tables; staged implementation approved, execution gated

---

## 0. Context & Constraints

- **Source of truth:** Supabase migrations in `supabase/migrations/` (profiles, properties, user_roles, favorites, inquiries).
- **Target:** Appwrite TablesDB database `Home Rental Platform` (project `6b2e65250025baa41d1e`, endpoint `https://sgp.cloud.appwrite.io/v1`).
- **Existing Appwrite tables:** `profiles` and `properties` (per project description).
- **Phase 1 result:** Read-only inspection tool created (`scripts/inspect-appwrite-schema.ts`). All 5 intended tables reported as MISSING in plan mode (env vars not set — expected for Phase 1).
- **RESTRICTIONS:** No Appwrite writes, no frontend/auth/Supabase changes, no deployment, no GitHub push. This document is planning only.
- **Approved decisions:** use `user_roles` table (not Appwrite Teams); row-level permissions with published properties publicly readable; existing column type mismatches remain report-only; preserve all existing records and columns; follow the staged sequence below.

---

## 0.1 Required API key scopes & staged execution policy

The existing `profiles` and `properties` tables contain data. Appwrite does not allow fabricating defaults for `required` columns, and required columns without values break writes and unique indexes. Therefore schema changes are split into four gated stages:

| Operation | Required scope | Stage |
|---|---|---|
| Read-only DB/table/column/index inspection (`list`, `listTables`, `getTable`, `listColumns`, `listIndexes`) | `databases.read`, `tables.read` | 0 |
| Read-only row counts (`listRows` with `limit(1), total=true`) | `rows.read` (legacy equivalent: `documents.read`) | 0 |
| Create tables, columns, indexes; update required flags / permissions | `tables.write` (legacy equivalent: `collections.write`) | 1, 3 |
| Create database (not needed — DB already exists) | `databases.write` | — |
| Backfill row writes (separate future step) | `rows.write` (legacy `documents.write`) | 2 |
| App SSR auth handler (later, separate step) | `users.read`, `users.write`, `sessions.write` | 4 |

**Pre-flight guard:** `scripts/migrate-supabase-to-appwrite.ts` refuses to create `required: true` columns or `unique` indexes on populated tables before backfill, treats unavailable row counts (missing `rows.read`) as populated, and refuses `finalize` without readable row counts plus `--backfill-verified`.

**All stages default to DRY-RUN; `--execute` is required for any write.**

| Stage | CLI | Writes allowed |
|---|---|---|
| 0 — Inspect | `bun scripts/migrate-supabase-to-appwrite.ts --inspect` | None |
| 1 — Safe add | `bun scripts/migrate-supabase-to-appwrite.ts --stage=safe-add --execute` | Additive optional columns on populated tables; create empty `user_roles`, `favorites`, `inquiries` with no permissions/rowSecurity |
| 2 — Backfill | `bun scripts/migrate-supabase-to-appwrite.ts --stage=backfill` (plan-only) | None in this script; real backfill is a separate authorized step |
| 3 — Finalize | `bun scripts/migrate-supabase-to-appwrite.ts --stage=finalize --backfill-verified --execute` | Enforce `required`, create deferred indexes, apply row-level permissions |

---

## 1. Supabase → Appwrite TablesDB Column Mapping

Appwrite TablesDB provides three built-in system fields on every table:
- `$id` — document identifier (auto-generated UUID, or custom if supplied)
- `$createdAt` — ISO 8601 creation timestamp
- `$updatedAt` — ISO 601 update timestamp (auto-updated on write)

Therefore **`id`, `created_at`, and `updated_at` must NOT be created as custom columns** in Appwrite. They map directly to the built-in system fields.

### 1.1 `profiles` table

| Supabase Column | Supabase Type | Nullable | Appwrite Column | Appwrite Type | Size | Required | Default | Notes |
|---|---|---|---|---|---|---|---|---|
| `id` | UUID PK | NO | `$id` | built-in | — | — | — | System field |
| `full_name` | TEXT | YES | `full_name` | string | 255 | NO | — | |
| `avatar_url` | TEXT | YES | `avatar_url` | string | 1024 | NO | — | |
| `phone` | TEXT | YES | `phone` | string | 50 | NO | — | |
| `bio` | TEXT | YES | `bio` | string | 4096 | NO | — | `longtext` alternative |
| `created_at` | TIMESTAMPTZ | NO | `$createdAt` | built-in | — | — | — | System field |
| `updated_at` | TIMESTAMPTZ | NO | `$updatedAt` | built-in | — | — | — | System field |

**Columns to create:** `full_name`, `avatar_url`, `phone`, `bio` (4 columns)

### 1.2 `properties` table

| Supabase Column | Supabase Type | Nullable | Appwrite Column | Appwrite Type | Size | Required | Default | Notes |
|---|---|---|---|---|---|---|---|---|
| `id` | UUID PK | NO | `$id` | built-in | — | — | — | System field |
| `agent_id` | UUID | NO | `agent_id` | string | 36 | YES | — | |
| `slug` | TEXT UNIQUE | NO | `slug` | string | 255 | YES | — | Unique index |
| `title` | TEXT | NO | `title` | string | 255 | YES | — | |
| `description` | TEXT | YES | `description` | string | 65535 | NO | — | `longtext` alternative |
| `type` | ENUM | NO (default `apartment`) | `type` | string | 50 | YES | `apartment` | Appwrite has no native ENUM |
| `status` | ENUM | NO (default `draft`) | `status` | string | 50 | YES | `draft` | Appwrite has no native ENUM |
| `listing_kind` | ENUM | NO (default `sale`) | `listing_kind` | string | 20 | YES | `sale` | Appwrite has no native ENUM |
| `price` | NUMERIC(14,2) | NO | `price` | double | — | YES | — | No native DECIMAL |
| `currency` | TEXT | NO (default `INR`) | `currency` | string | 10 | YES | `INR` | |
| `bedrooms` | INT | YES (default 0) | `bedrooms` | integer | — | NO | `0` | |
| `bathrooms` | INT | YES (default 0) | `bathrooms` | integer | — | NO | `0` | |
| `area_sqft` | INT | YES | `area_sqft` | integer | — | NO | — | |
| `city` | TEXT | NO | `city` | string | 100 | YES | — | Index |
| `address` | TEXT | YES | `address` | string | 1024 | NO | — | |
| `latitude` | NUMERIC(9,6) | YES | `latitude` | double | — | NO | — | |
| `longitude` | NUMERIC(9,6) | YES | `longitude` | double | — | NO | — | |
| `cover_image_url` | TEXT | YES | `cover_image_url` | string | 1024 | NO | — | |
| `images` | JSONB `[]` | NO | `images` | string | — | NO | `[]` | `array=true` |
| `amenities` | JSONB `[]` | NO | `amenities` | string | — | NO | `[]` | `array=true` |
| `is_featured` | BOOLEAN | NO (default false) | `is_featured` | boolean | — | YES | `false` | |
| `views_count` | INT | NO (default 0) | `views_count` | integer | — | YES | `0` | |
| `created_at` | TIMESTAMPTZ | NO | `$createdAt` | built-in | — | — | — | System field |
| `updated_at` | TIMESTAMPTZ | NO | `$updatedAt` | built-in | — | — | — | System field |

**Columns to create:** `agent_id`, `slug`, `title`, `description`, `type`, `status`, `listing_kind`, `price`, `currency`, `bedrooms`, `bathrooms`, `area_sqft`, `city`, `address`, `latitude`, `longitude`, `cover_image_url`, `images`, `amenities`, `is_featured`, `views_count` (21 columns)

### 1.3 `user_roles` table (new)

| Supabase Column | Supabase Type | Nullable | Appwrite Column | Appwrite Type | Size | Required | Default | Notes |
|---|---|---|---|---|---|---|---|---|
| `id` | UUID PK | NO | `$id` | built-in | — | — | — | System field |
| `user_id` | UUID | NO | `user_id` | string | 36 | YES | — | |
| `role` | ENUM | NO | `role` | string | 20 | YES | — | |
| `created_at` | TIMESTAMPTZ | NO | `$createdAt` | built-in | — | — | — | System field |

**Columns to create:** `user_id`, `role` (2 columns)

### 1.4 `favorites` table (new)

| Supabase Column | Supabase Type | Nullable | Appwrite Column | Appwrite Type | Size | Required | Default | Notes |
|---|---|---|---|---|---|---|---|---|
| `id` | UUID PK | NO | `$id` | built-in | — | — | — | System field |
| `user_id` | UUID | NO | `user_id` | string | 36 | YES | — | |
| `property_id` | UUID | NO | `property_id` | string | 36 | YES | — | |
| `created_at` | TIMESTAMPTZ | NO | `$createdAt` | built-in | — | — | — | System field |

**Columns to create:** `user_id`, `property_id` (2 columns)

### 1.5 `inquiries` table (new)

| Supabase Column | Supabase Type | Nullable | Appwrite Column | Appwrite Type | Size | Required | Default | Notes |
|---|---|---|---|---|---|---|---|---|
| `id` | UUID PK | NO | `$id` | built-in | — | — | — | System field |
| `property_id` | UUID | NO | `property_id` | string | 36 | YES | — | |
| `user_id` | UUID | NO | `user_id` | string | 36 | YES | — | |
| `message` | TEXT | NO | `message` | string | 65535 | YES | — | `longtext` alternative |
| `contact_phone` | TEXT | YES | `contact_phone` | string | 50 | NO | — | |
| `status` | TEXT | NO (default `new`) | `status` | string | 20 | YES | `new` | |
| `created_at` | TIMESTAMPTZ | NO | `$createdAt` | built-in | — | — | — | System field |
| `updated_at` | TIMESTAMPTZ | NO | `$updatedAt` | built-in | — | — | — | System field |

**Columns to create:** `property_id`, `user_id`, `message`, `contact_phone`, `status` (5 columns)

---

## 2. Built-in Fields vs Custom Columns

| Table | Built-in (do NOT create) | Custom columns to create |
|---|---|---|
| `profiles` | `$id`, `$createdAt`, `$updatedAt` | `full_name`, `avatar_url`, `phone`, `bio` |
| `properties` | `$id`, `$createdAt`, `$updatedAt` | `agent_id`, `slug`, `title`, `description`, `type`, `status`, `listing_kind`, `price`, `currency`, `bedrooms`, `bathrooms`, `area_sqft`, `city`, `address`, `latitude`, `longitude`, `cover_image_url`, `images`, `amenities`, `is_featured`, `views_count` |
| `user_roles` | `$id`, `$createdAt` | `user_id`, `role` |
| `favorites` | `$id`, `$createdAt` | `user_id`, `property_id` |
| `inquiries` | `$id`, `$createdAt`, `$updatedAt` | `property_id`, `user_id`, `message`, `contact_phone`, `status` |

**Total custom columns:** 4 + 21 + 2 + 2 + 5 = **34 columns across 5 tables**

---

## 3. Type & Required-Field Mismatch Analysis

### 3.1 `profiles` — mismatches
No mismatches. All 4 custom columns are nullable in Supabase → `required=false` in Appwrite. No defaults needed.

### 3.2 `properties` — mismatches to resolve

| Column | Supabase | Appwrite Plan | Mismatch Risk | Mitigation |
|---|---|---|---|---|
| `type` | ENUM NOT NULL default `apartment` | `string`, required=true, default=`apartment` | Appwrite has no native ENUM | Application validates allowed values |
| `status` | ENUM NOT NULL default `draft` | `string`, required=true, default=`draft` | Appwrite has no native ENUM | Application validates allowed values |
| `listing_kind` | ENUM NOT NULL default `sale` | `string`, required=true, default=`sale` | Appwrite has no native ENUM | Application validates allowed values |
| `price` | NUMERIC(14,2) NOT NULL | `double`, required=true | No native DECIMAL; minor precision risk | Acceptable for display; application rounds |
| `currency` | TEXT NOT NULL default `INR` | `string`, required=true, default=`INR` | None | |
| `bedrooms` | INT default 0 | `integer`, required=false, default=`0` | Supabase allows NULL; Appwrite default covers | Set default=0 |
| `bathrooms` | INT default 0 | `integer`, required=false, default=`0` | Same as bedrooms | Set default=0 |
| `area_sqft` | INT NULL | `integer`, required=false | None | |
| `latitude` | NUMERIC(9,6) NULL | `double`, required=false | None | |
| `longitude` | NUMERIC(9,6) NULL | `double`, required=false | None | |
| `images` | JSONB `[]` NOT NULL | `string`, required=false, `array=true` | No native JSONB; string array | Frontend already uses string arrays |
| `amenities` | JSONB `[]` NOT NULL | `string`, required=false, `array=true` | No native JSONB; string array | Frontend already uses string arrays |
| `is_featured` | BOOLEAN NOT NULL default false | `boolean`, required=true, default=`false` | None | |
| `views_count` | INT NOT NULL default 0 | `integer`, required=true, default=`0` | None | |

### 3.3 `user_roles`, `favorites`, `inquiries` — mismatches
No mismatches. All required columns map to `required=true`; nullable columns to `required=false`.

---

## 4. Indexes & Uniqueness Requirements

| Table | Index Key | Type | Attributes | Source |
|---|---|---|---|---|
| `properties` | `idx_properties_city` | key | `[city]` | Supabase `idx_properties_city` |
| `properties` | `idx_properties_type` | key | `[type]` | Supabase `idx_properties_type` |
| `properties` | `idx_properties_status` | key | `[status]` | Supabase `idx_properties_status` |
| `properties` | `idx_properties_agent` | key | `[agent_id]` | Supabase `idx_properties_agent` |
| `properties` | `idx_properties_slug` | **unique** | `[slug]` | Supabase `slug TEXT NOT NULL UNIQUE` |
| `user_roles` | `idx_user_roles_user_role` | **unique** | `[user_id, role]` | Supabase `UNIQUE (user_id, role)` |
| `favorites` | `idx_favorites_user_property` | **unique** | `[user_id, property_id]` | Supabase `UNIQUE (user_id, property_id)` |
| `inquiries` | `idx_inquiries_property` | key | `[property_id]` | Supabase `idx_inquiries_property` |
| `inquiries` | `idx_inquiries_user` | key | `[user_id]` | Supabase `idx_inquiries_user` |
| `profiles` | — | — | — | No additional indexes beyond PK |

**Total indexes:** 9 (4 regular + 3 unique on properties; 1 unique on user_roles; 1 unique on favorites; 2 regular on inquiries)

**Note:** Appwrite TablesDB does NOT enforce foreign keys. Referential integrity (`agent_id` → users, `property_id` → properties, `user_id` → users) must be enforced at the application layer.

---

## 5. Row-Level Security & Permissions Design

Appwrite TablesDB permission model:
- **Table-level `$permissions`**: array of role strings (e.g., `role:authenticated`, `role:all`, `user:<id>`) — controls who can access the table at all.
- **`rowSecurity`** boolean: when enabled, document-level permissions control row access.
- **Document-level permissions**: set per document on create/update; e.g. `["user:<id>"]` grants that user read+write.

Appwrite cannot express Supabase-style RLS SQL expressions (e.g., `auth.uid() = agent_id`) directly. Permissions must be assigned to documents when they are created.

### 5.1 `profiles`

| Setting | Value |
|---|---|
| Table-level read | `role:authenticated` |
| Table-level write | `role:authenticated` |
| Row security | enabled |
| Document permissions | Owner user ID gets read+write |
| Rationale | Users manage their own profile only |

### 5.2 `properties`

| Setting | Value |
|---|---|
| Table-level permissions | empty (access controlled per row) |
| Row security | enabled (applied in Stage 3 only) |
| Row permissions — `status='published'` | `read("any")` plus agent/admin `read+write` |
| Row permissions — draft/sold/rented/archived | agent (owner) and admins `read+write` only |
| Rationale | Approved decision: row-level permissions with published properties publicly readable; drafts remain private. Permissions are never modified in Stage 1. |

### 5.3 `user_roles`

| Setting | Value |
|---|---|
| Table-level read | `role:authenticated` |
| Table-level write | admin-only (application-controlled) |
| Row security | enabled |
| Document permissions | User owns their own role records; admins manage all |
| Rationale | RBAC table; users can view their own role |

### 5.4 `favorites`

| Setting | Value |
|---|---|
| Table-level read | `role:authenticated` |
| Table-level write | `role:authenticated` |
| Row security | enabled |
| Document permissions | Owner user ID gets read+write |
| Rationale | Users manage their own favorites |

### 5.5 `inquiries`

| Setting | Value |
|---|---|
| Table-level read | `role:authenticated` |
| Table-level write | `role:authenticated` |
| Row security | enabled |
| Document permissions | Owner user ID gets read+write; property agents/admins can read |
| Rationale | Users create inquiries on properties; agents view inquiries on their listings |

---

## 6. Risks to Existing Data & Frontend Compatibility

### 6.1 Data risks

| Risk | Impact | Mitigation |
|---|---|---|
| Existing Appwrite records in `profiles`/`properties` | Schema changes must be backward-compatible | Add columns only; do not drop existing columns unless confirmed unused |
| No foreign key enforcement | Orphaned records possible | Application validates references before write |
| `$id` auto-generation | Supabase UUIDs may not match Appwrite `$id` | Pass Supabase UUID as custom `$id` during data migration |
| No native JSONB | `images`/`amenities` as string arrays | Frontend already consumes string arrays (`db.ts` maps to `string[]`) |
| No native DECIMAL | `price` as `double` | Minor floating-point precision; acceptable for display |
| No native ENUM | Type/status validation at app layer | Frontend/Supabase enum values mirrored in application logic |

### 6.2 Frontend compatibility

The frontend (`src/lib/db.ts`, routes) expects:
- `id` property → maps to Appwrite `$id` (read as `$id`, exposed as `id`)
- `slug` property → Appwrite `slug` column
- `images`/`amenities` as `string[]` → Appwrite string columns with `array=true`
- `price` in crores (number) → Appwrite `double`
- `created_at`/`updated_at` → Appwrite `$createdAt`/`$updatedAt`

The `db.ts` `mapRow()` function maps Supabase rows to the `Property` type. For Appwrite, the same mapping applies with `$id` → `id`, `$createdAt` → `created_at`, `$updatedAt` → `updated_at`.

**No frontend changes are required in Phase 2.** The data layer (`db.ts`) will be adapted in a later phase to use Appwrite instead of Supabase.

---

## 7. Ordered Migration Plan (staged, non-destructive; each write stage requires approval)

Implemented in `scripts/migrate-supabase-to-appwrite.ts` via `--stage=inspect|safe-add|backfill|finalize`.

### Stage 0 — Read-only inspection (no writes)
```
bun scripts/migrate-supabase-to-appwrite.ts --inspect
```
Requires `databases.read`, `tables.read`, and `rows.read` (or `documents.read`) for exact row counts. Captures row counts, existing columns/types/indexes/permissions. If `rows.read` is absent, counts are reported as unavailable and treated as populated (fail-safe).

### Stage 1 — Safe additive schema (optional columns only)
```
bun scripts/migrate-supabase-to-appwrite.ts --stage=safe-add           # dry-run
bun scripts/migrate-supabase-to-appwrite.ts --stage=safe-add --execute # after approval
```
- `profiles` (populated): add `user_id`, `supabase_created_at`, `supabase_updated_at` as `required=false`, **no defaults**. Existing `full_name`, `phone`, `avatar_url`, `bio` untouched.
- `properties` (populated): add `slug`, `city`, `address`, `price_decimal`, `area_sqft`, `currency`, `cover_image_url`, `images`, `amenities`, `is_featured`, `supabase_created_at`, `supabase_updated_at` as `required=false`, **no defaults**. Existing `title`, `description`, `agent_id`, `type`, `status`, `listing_kind`, `price`, `bedrooms`, `bathrooms` untouched; type mismatches reported only.
- Defer **all** indexes on `profiles`/`properties` (especially unique `slug`) and **all** permission/`rowSecurity` changes.
- Create `user_roles`, `favorites`, `inquiries` (empty) with their final columns and indexes, but with `permissions=[]` and `rowSecurity=false`.

### Stage 2 — Backfill (separate approval; real Supabase → Appwrite data mapping)
```
bun scripts/migrate-supabase-to-appwrite.ts --stage=backfill  # plan-only
```
- Never invent `user_id`, `slug`, or `city` values; map strictly from Supabase exports.
- Stable ID mapping: Supabase `profiles.id` ↔ Appwrite Auth user `$id`; Supabase `properties.id` ↔ existing Appwrite `properties.$id`; explicit UUID→`$id` mapping for `favorites`, `inquiries`, `user_roles`.
- Preserve every existing row and column; do not overwrite non-null values without confirmation.
- Validate: zero NULLs in `profiles.user_id`, `properties.slug`, `properties.city`; `slug` unique; row-count parity; no dropped rows/columns.
- Requires `rows.read` + `rows.write`.

### Stage 3 — Finalize (only after Stage 2 validation)
```
bun scripts/migrate-supabase-to-appwrite.ts --stage=finalize --backfill-verified --execute
```
- Enforce `required=true` on deferred columns (`profiles.user_id`, `properties.slug`, `properties.city`, `properties.title`, `properties.type`, `properties.status`, `properties.agent_id`).
- Create deferred indexes (`idx_properties_slug` unique, city/type/status/agent key indexes), plus `profiles.user_id` uniqueness if desired.
- Apply `rowSecurity=true` and row-level permissions per Section 5 (published properties `read("any")`, drafts owner/admin only).
- Requires `rows.read` (readable counts), `tables.write`, and `--backfill-verified`.
- Type drift on existing columns remains report-only.

---

## 8. Rollback Plan

Stage 1 is additive only:
- Newly created tables (`user_roles`, `favorites`, `inquiries`) can be dropped if creation fails mid-way
- Optional columns added to `profiles`/`properties` are never populated with invented values; dropping them is possible but not required
- Stages 2 and 3 require explicit separate approval and are not part of this implementation

---

## 9. Summary of Resources to Create

| Resource | Count | Stage |
|---|---|---|
| New tables | 3 (`user_roles`, `favorites`, `inquiries`) | 1 |
| Optional columns on populated tables | `profiles`: 3; `properties`: 12 | 1 |
| Deferred indexes on populated tables | 5 (`idx_properties_slug` unique + 4 key) | 3 |
| Indexes on new empty tables | 3 | 1 |
| Tables with row-level permissions | 5 | 3 |
| Frontend files changed | 0 | — |
| Supabase files changed | 0 | — |
| Appwrite write operations executed | 0 | — |

---

**Stop here. No Appwrite schema writes, permission changes, data backfills, or deployments have been performed. Awaiting approval for Stage 0 read-only inspection (if `rows.read` is present) and Stage 1 execution.**
