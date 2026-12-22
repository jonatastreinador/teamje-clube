-- Apoio TEAMJE: assistente de apoio no WhatsApp (só acrescenta; não altera nenhuma tabela existente).
-- Rodar uma vez no SQL Editor do projeto teamje-clube (bktpldvbteoticmzmrle). Pode rodar de novo sem risco.
begin;

create table if not exists public.apoio_config (
  id int primary key default 1 check (id = 1),
  user_id uuid not null references auth.users(id),
  pausado boolean not null default false,
  so_cadastrados boolean not null default false,
  limite_dia int not null default 30 check (limite_dia between 1 and 200),
  telefone_alerta text
);

create table if not exists public.apoio_contatos (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  wa_id text not null unique,
  nome text,
  aluno_rid text,
  consentimento text not null default 'novo' check (consentimento in ('novo','perguntado','aceito','recusado')),
  consentimento_em timestamptz,
  pausado boolean not null default false,
  memoria text,
  ultima_entrada_em timestamptz,
  criado_em timestamptz not null default now()
);

create table if not exists public.apoio_mensagens (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  contato_id bigint not null references public.apoio_contatos(id),
  wamid text unique,
  direcao text not null check (direcao in ('entrada','saida')),
  autor text not null check (autor in ('aluno','assistente','sistema','jonatas')),
  tipo text not null default 'texto',
  texto text,
  status text not null default 'recebida',
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists apoio_mensagens_contato on public.apoio_mensagens (contato_id, id desc);
create index if not exists apoio_mensagens_mes on public.apoio_mensagens (user_id, criado_em);

create table if not exists public.apoio_alertas (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  contato_id bigint not null references public.apoio_contatos(id),
  nivel text not null check (nivel in ('vermelho','amarelo','pedido','falha')),
  motivo text,
  aviso_wamid text,
  aviso_status text,
  criado_em timestamptz not null default now(),
  resolvido_em timestamptz
);
create index if not exists apoio_alertas_contato on public.apoio_alertas (contato_id, criado_em desc);

-- Cada conta só LÊ o que é seu. Quem grava é apenas o servidor (chave secreta).
do $$
declare t text;
begin
  foreach t in array array['apoio_config','apoio_contatos','apoio_mensagens','apoio_alertas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists apoio_leitura on public.%I', t);
    execute format('create policy apoio_leitura on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Dono do painel: a conta da nuvem que já sincroniza o Clube.
insert into public.apoio_config (id, user_id)
select 1, id from auth.users where lower(email) = 'jonatasemanuel01@hotmail.com'
on conflict (id) do nothing;

do $$ begin
  if not exists (select 1 from public.apoio_config) then
    raise exception 'Conta dona do Clube não encontrada em auth.users: confira se este é o projeto teamje-clube.';
  end if;
end $$;

commit;
