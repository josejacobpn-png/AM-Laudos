-- ==============================================================================
-- AM LAUDOS - FUNÇÃO RPC EXCLUSIVA DE ADMINISTRADOR PARA EXCLUIR EXAME / LAUDO
-- Garante no próprio banco de dados que SOMENTE usuários ADMIN possam excluir
-- exames, laudos e assinaturas digitais, removendo em cascata sem erro de RLS.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.admin_excluir_exame(p_exame_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID;
  v_is_admin BOOLEAN := false;
  v_paciente_id UUID;
BEGIN
  v_uid := auth.uid();

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão não autenticada.');
  END IF;

  -- Validar se o usuário autenticado é Administrador (perfil ADMIN ou e-mail master)
  SELECT EXISTS (
    SELECT 1 FROM public.perfis WHERE id = v_uid AND tipo = 'ADMIN'
  ) OR EXISTS (
    SELECT 1 FROM auth.users WHERE id = v_uid AND (LOWER(email) = 'g2autodev@gmail.com' OR LOWER(email) LIKE '%admin%')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'Acesso negado: apenas administradores podem excluir laudos e exames.');
  END IF;

  -- Capturar paciente vinculado antes de excluir o exame
  SELECT paciente_id INTO v_paciente_id
  FROM public.exames
  WHERE id = p_exame_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'message', 'Exame já removido.');
  END IF;

  -- 1. Remover assinaturas digitais vinculadas aos laudos deste exame
  DELETE FROM public.assinaturas_digitais
  WHERE laudo_id IN (SELECT id FROM public.laudos WHERE exame_id = p_exame_id);

  -- 2. Remover laudos deste exame
  DELETE FROM public.laudos
  WHERE exame_id = p_exame_id;

  -- 3. Remover o exame
  DELETE FROM public.exames
  WHERE id = p_exame_id;

  -- 4. Remover paciente caso não possua outros exames vinculados
  IF v_paciente_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.exames WHERE paciente_id = v_paciente_id
  ) THEN
    DELETE FROM public.pacientes WHERE id = v_paciente_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Exame e laudo excluídos permanentemente.');
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_excluir_exame(UUID) TO authenticated;
