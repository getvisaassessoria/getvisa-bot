ALTER TABLE public.ds160_faltas_casv ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ds160_historico_verificacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ds160_alteracoes_concluidas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ds160_atualizacoes_perfil ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.ds160_faltas_casv,
  public.ds160_historico_verificacao,
  public.ds160_alteracoes_concluidas,
  public.ds160_atualizacoes_perfil
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
  public.ds160_faltas_casv,
  public.ds160_historico_verificacao,
  public.ds160_alteracoes_concluidas,
  public.ds160_atualizacoes_perfil
TO service_role;
