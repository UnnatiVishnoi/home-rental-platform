-- Migration 2 revoked EXECUTE on public.has_role from anon, authenticated and PUBLIC.
-- Postgres evaluates RLS policy expressions with the privileges of the querying role,
-- so every policy that called public.has_role now fails with
-- "permission denied for function has_role" for signed-in users.
--
-- Fix: replace the public, arbitrary-user-id helper with a private, caller-bound
-- helper in a schema that PostgREST does not expose, and grant EXECUTE only to
-- authenticated (needed for policy evaluation). It derives the user from auth.uid()
-- so callers cannot probe other users' roles.

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.current_user_has_role(_role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = (SELECT auth.uid())
      AND role = _role
  )
$$;

REVOKE ALL ON FUNCTION private.current_user_has_role(public.app_role) FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_user_has_role(public.app_role) TO authenticated;

-- ============ USER ROLES POLICIES ============
DROP POLICY IF EXISTS "Admins can view all roles" ON public.user_roles;
CREATE POLICY "Admins can view all roles"
  ON public.user_roles FOR SELECT TO authenticated
  USING ((SELECT private.current_user_has_role('admin')));

DROP POLICY IF EXISTS "Admins can manage roles" ON public.user_roles;
CREATE POLICY "Admins can manage roles"
  ON public.user_roles FOR ALL TO authenticated
  USING ((SELECT private.current_user_has_role('admin')))
  WITH CHECK ((SELECT private.current_user_has_role('admin')));

-- ============ PROPERTIES POLICIES ============
DROP POLICY IF EXISTS "Admins can view all properties" ON public.properties;
CREATE POLICY "Admins can view all properties"
  ON public.properties FOR SELECT TO authenticated
  USING ((SELECT private.current_user_has_role('admin')));

DROP POLICY IF EXISTS "Agents can insert their own properties" ON public.properties;
CREATE POLICY "Agents can insert their own properties"
  ON public.properties FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND (
      (SELECT private.current_user_has_role('agent'))
      OR (SELECT private.current_user_has_role('admin'))
    )
  );

DROP POLICY IF EXISTS "Agents can update their own properties" ON public.properties;
CREATE POLICY "Agents can update their own properties"
  ON public.properties FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id OR (SELECT private.current_user_has_role('admin')))
  WITH CHECK (auth.uid() = agent_id OR (SELECT private.current_user_has_role('admin')));

DROP POLICY IF EXISTS "Agents can delete their own properties" ON public.properties;
CREATE POLICY "Agents can delete their own properties"
  ON public.properties FOR DELETE TO authenticated
  USING (auth.uid() = agent_id OR (SELECT private.current_user_has_role('admin')));

-- ============ INQUIRIES POLICIES ============
DROP POLICY IF EXISTS "Admins can view all inquiries" ON public.inquiries;
CREATE POLICY "Admins can view all inquiries"
  ON public.inquiries FOR SELECT TO authenticated
  USING ((SELECT private.current_user_has_role('admin')));

DROP POLICY IF EXISTS "Agents and admins can update inquiry status" ON public.inquiries;
CREATE POLICY "Agents and admins can update inquiry status"
  ON public.inquiries FOR UPDATE TO authenticated
  USING (
    (SELECT private.current_user_has_role('admin'))
    OR EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_id AND p.agent_id = auth.uid()
    )
  );

-- The old public helper is no longer used by any policy.
DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);
