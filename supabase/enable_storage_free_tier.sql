-- ==============================================================================
-- AM LAUDOS - OTIMIZAÇÃO PARA PLANO FREE DO SUPABASE
-- 1. Libera o bucket privado 'exames' no Supabase Storage (1 GB dedicados no Free)
--    para armazenar PDFs/imagens fora dos 500 MB do banco PostgreSQL.
-- 2. Ativa Realtime nas tabelas 'exames' e 'laudos' para atualização instantânea
--    sem necessidade de polling frequente (economiza cota de Egress de 5 GB/mês).
-- ==============================================================================

-- 1. Garantir que o bucket 'exames' exista (privado, acesso via URL assinada)
INSERT INTO storage.buckets (id, name, public)
VALUES ('exames', 'exames', false)
ON CONFLICT (id) DO NOTHING;

-- 2. Políticas de acesso ao bucket 'exames' para usuários autenticados (Clínicas, Médicos e Admin)
DROP POLICY IF EXISTS "Upload de exames por usuarios autenticados" ON storage.objects;
CREATE POLICY "Upload de exames por usuarios autenticados"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'exames');

DROP POLICY IF EXISTS "Atualizacao de exames no storage por autenticados" ON storage.objects;
CREATE POLICY "Atualizacao de exames no storage por autenticados"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'exames')
WITH CHECK (bucket_id = 'exames');

DROP POLICY IF EXISTS "Download de exames por usuarios autenticados" ON storage.objects;
CREATE POLICY "Download de exames por usuarios autenticados"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'exames');

DROP POLICY IF EXISTS "Exclusao de exames no storage por autenticados" ON storage.objects;
CREATE POLICY "Exclusao de exames no storage por autenticados"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'exames');

-- 3. Ativar Supabase Realtime nas tabelas 'exames' e 'laudos' (idempotente)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'exames'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.exames;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'laudos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.laudos;
  END IF;
END $$;
