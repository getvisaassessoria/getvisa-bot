-- Registro auditável de faltas confirmadas ao CASV.
-- O horário agendado é preservado para calcular a regra das 48 horas.
CREATE TABLE IF NOT EXISTS public.ds160_faltas_casv (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    id_cliente uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
    casv_agendado_em timestamptz NOT NULL,
    confirmado_em timestamptz NOT NULL DEFAULT now(),
    confirmado_por text NOT NULL DEFAULT 'equipe',
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ds160_faltas_casv_cliente_agendamento_uniq UNIQUE (id_cliente, casv_agendado_em)
);

CREATE INDEX IF NOT EXISTS ds160_faltas_casv_cliente_idx
    ON public.ds160_faltas_casv (id_cliente, casv_agendado_em DESC);
