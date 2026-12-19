-- Controle auditável: histórico de alterações concluídas e uso único do número no perfil.
CREATE TABLE IF NOT EXISTS public.ds160_historico_verificacao (
    id_cliente uuid PRIMARY KEY REFERENCES public.clientes(id) ON DELETE CASCADE,
    houve_alteracao_anterior boolean NOT NULL,
    verificado_em timestamptz NOT NULL DEFAULT now(),
    verificado_por text NOT NULL DEFAULT 'equipe',
    observacao text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.ds160_alteracoes_concluidas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    id_cliente uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
    campos text[] NOT NULL,
    observacao text NOT NULL,
    origem text NOT NULL DEFAULT 'equipe',
    concluida_em timestamptz NOT NULL DEFAULT now(),
    concluida_por text NOT NULL DEFAULT 'equipe'
);

CREATE INDEX IF NOT EXISTS ds160_alteracoes_concluidas_cliente_idx
    ON public.ds160_alteracoes_concluidas (id_cliente, concluida_em DESC);

CREATE TABLE IF NOT EXISTS public.ds160_atualizacoes_perfil (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    id_cliente uuid NOT NULL UNIQUE REFERENCES public.clientes(id) ON DELETE CASCADE,
    alteracao_id uuid NOT NULL REFERENCES public.ds160_alteracoes_concluidas(id),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    atualizado_por text NOT NULL DEFAULT 'equipe'
);
