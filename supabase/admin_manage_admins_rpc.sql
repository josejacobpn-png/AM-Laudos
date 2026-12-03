-- ==============================================================================
-- AM LAUDOS - FUNÇÕES RPC PARA GERENCIAR ADMINISTRADORES PELO PAINEL ADMIN
-- 1. admin_listar_administradores(): lista todos os usuários ADMIN com o e-mail
--    real de auth.users em qualquer computador (sem depender de cache local).
-- 2. admin_excluir_administrador(p_user_id): remove definitivamente um ADM
--    (de perfis e auth.users), bloqueando exclusão do Master e auto-exclusão.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.admin_listar_administradores()
RETURNS TABLE (
  id UUID,
  nome_completo VARCHAR,
  email TEXT,
  telefone VARCHAR,
  ativo BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID;
  v_is_admin BOOLEAN := false;
BEGIN
  v_uid := auth.uid();

  SELECT EXISTS (
    SELECT 1 FROM public.perfis p WHERE p.id = v_uid AND p.tipo = 'ADMIN'
  ) OR EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = v_uid AND (LOWER(u.email) = 'g2autodev@gmail.com' OR LOWER(u.email) LIKE '%admin%')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acesso negado: apenas administradores podem listar administradores.';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.nome_completo,
    u.email::TEXT,
    p.telefone,
    COALESCE(p.ativo, true),
    p.created_at
  FROM public.perfis p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p.tipo = 'ADMIN'
  ORDER BY p.nome_completo ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_listar_administradores() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_excluir_administrador(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID;
  v_is_admin BOOLEAN := false;
  v_target_email TEXT;
  v_admin_count INT;
BEGIN
  v_uid := auth.uid();

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão não autenticada.');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.perfis WHERE id = v_uid AND tipo = 'ADMIN'
  ) OR EXISTS (
    SELECT 1 FROM auth.users WHERE id = v_uid AND (LOWER(email) = 'g2autodev@gmail.com' OR LOWER(email) LIKE '%admin%')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'Acesso negado: apenas administradores podem excluir administradores.');
  END IF;

  IF p_user_id = v_uid THEN
    RETURN jsonb_build_object('success', false, 'error', 'Você não pode excluir a sua própria conta enquanto está logado.');
  END IF;

  SELECT LOWER(email) INTO v_target_email FROM auth.users WHERE id = p_user_id;
  IF v_target_email = 'g2autodev@gmail.com' THEN
    RETURN jsonb_build_object('success', false, 'error', 'O Administrador Master principal não pode ser excluído.');
  END IF;

  SELECT COUNT(*) INTO v_admin_count FROM public.perfis WHERE tipo = 'ADMIN';
  IF v_admin_count <= 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Não é possível excluir o único administrador do sistema.');
  END IF;

  DELETE FROM public.perfis WHERE id = p_user_id AND tipo = 'ADMIN';
  DELETE FROM auth.identities WHERE user_id = p_user_id;
  DELETE FROM auth.users WHERE id = p_user_id;

  RETURN jsonb_build_object('success', true, 'message', 'Administrador excluído permanentemente.');
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_excluir_administrador(UUID) TO authenticated;
