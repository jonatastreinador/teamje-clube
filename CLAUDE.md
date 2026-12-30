# TEAMJE Clube — contexto para o Claude Code

Sistema de gestão da consultoria online do Jonatas ("O Treinador das Mulheres", @jonatastreinador1). Ele é personal trainer 100% online e atende principalmente alunas que querem emagrecer. **Fale sempre em português (Brasil)** e em linguagem simples: ele é o dono e quem usa o sistema, não um programador profissional.

## Arquitetura (o essencial)
- **Um arquivo só:** `public/index.html` (~18 mil linhas), com HTML + CSS + JS puro, sem framework e sem build. Deploy automático na **Vercel** a cada push na `main` (GitHub `jonatastreinador/teamje-clube`). Endereços: `teamje-clube.vercel.app` (principal), `teamje-clube-gies.vercel.app` e `teamje-clube-g8qp.vercel.app` (mesmo repositório).
- `api/anthropic.js`: função serverless que chama a API da Anthropic com a variável de ambiente `ANTHROPIC_API_KEY` da Vercel.
- `vercel.json`: `outputDirectory: public` e rewrite de tudo para `index.html`. Arquivos estáticos e `/api` são servidos antes do rewrite.
- **PWA:** `public/manifest.webmanifest`, `public/sw.js` e `public/icons/`. O service worker busca o HTML na rede primeiro e nunca guarda `/api/*` nem o Supabase. **A cada mudança no index.html, aumente `VERSION` no `sw.js`** (hoje `teamje-v94-2`) para o celular pegar a versão nova.

## Dados
- Ficam no `localStorage`, na chave `jeclube_v1`: `students, tasks, leads, nextId, nextTaskId, nextLeadId, PLAN_PRICES, WPP_TEMPLATES, sheetData, SHEET_YEAR, savedAt`. São gravados por `JE_save()` e lidos por `JE_load()`, que roda dentro de `initApp()`, depois do login.
- Outras chaves: `je_diet_msgs`, `je_diet_last`, `je_post_msgs`, `je_post_last` (históricos das IAs por aluno), `je_fb_*` (feedbacks), `je_bday_cfg`, `teamje_ia_key` (**nunca sincronizar**).
- O login da tela inicial é **falso**: aceita qualquer coisa (demo `admin@jeclube.com` / `123456`). É uma fraqueza conhecida; trocar por login real (Supabase Auth) é uma melhoria pendente.
- **Planos do aluno:** `s.planos = [{id, nome, valor, precoPersonalizado, inicio, vencimento, forma, parcelas, obs}]`. `syncLegado(s)` espelha o plano atual nos campos antigos (`s.plano`, `s.inicio`, `s.vencimento`, `s.valorCustom`). Na aba Plano, o plano é escolhido de `PLAN_PRICES` e o vencimento é calculado automaticamente; "preço personalizado" libera o valor.
- **Planilha Anual:** `sheetData` = `{ "MM-DD": valor }`, preenchida à mão. Em Configurações há "Restaurar só a Planilha Anual de um backup" (`je87RestaurarPlanilha`), que só preenche dias vazios.

## Sincronização PC ↔ celular (Supabase)
- Projeto Supabase **teamje-clube**, ref `bktpldvbteoticmzmrle`, região sa-east-1, plano grátis. O `personal-pro` foi pausado para liberar vaga. URL: `https://bktpldvbteoticmzmrle.supabase.co`, chave publicável `sb_publishable_lKmq3OX2F0dsv69cOFwyrA_lvXoX5SY` (pública por natureza). A biblioteca supabase-js v2 vem do jsDelivr.
- Tabela `public.teamje_records(user_id, kind, rid, data jsonb, deleted, updated_at)`, PK `(user_id, kind, rid)`. Tem RLS (cada conta só vê o que é seu), não tem policy de delete (só soft delete), o trigger `teamje_touch` grava `updated_at = clock_timestamp()`, e a tabela está na publicação realtime.
- Tipos de registro (`kind`):
  - `student`, `task`, `lead`: um registro por item.
  - `kv`: `PLAN_PRICES`, `WPP_TEMPLATES`, `SHEET_YEAR` e `ls:je_fb_*`.
  - `map`: um registro por chave de `sheetData` e dos históricos de dieta/postural (rid `nome:chave`).
- Regra: o registro mais recente vence. Os históricos têm exceção: uma conversa só com a saudação nunca substitui um histórico de verdade.
- Login real da nuvem: conta `jonatasemanuel01@hotmail.com`. A tela de entrada do próprio sistema também conecta a nuvem com o mesmo e-mail e senha (`autoLoginFromAppScreen`).
- Proteções importantes (não remover):
  - A sync só começa depois que `initApp` carregou os dados (`loaded`).
  - Um aparelho que perdeu dados baixa tudo de novo.
  - Apagar muitos registros pede confirmação; apagar 3 ou mais alunos sempre pergunta (v92).
  - Cópia de segurança automática não troca uma cópia boa por outra com menos de 85% dos alunos (guarda em `bk:queda-AAAA-MM-DD`).
  - Os ids das tarefas automáticas são fixos: `1e9 + idAluno*10 + tipo`.
- **Atenção:** o conector Supabase do Claude passou a apontar para outra conta (projeto acai-mais-expresso). Para mexer no banco do teamje-clube, é preciso reconectar a conta certa.
- Tabelas antigas do banco (`usuarios`, `alunos`, `financeiro`, `je_*` etc.) **estão sem RLS**; ninguém mexeu nelas. Estão quase vazias. Protegê-las é uma melhoria pendente.

## Blocos de código acrescentados (no fim do index.html, em `<script>` próprios)
1. **v87**:
   - Importação do PrimeCoaching por CSV (sem duplicar, só preenche campos vazios, lista conflitos e datas suspeitas).
   - Aba "Plano" na ficha do aluno.
   - Financeiro → "Faturamento" (receita pelo mês de início do plano, previsão de renovações).
   - Tarefas automáticas, só 4 tipos: `treino-vencer`, `montar-treino`, `sem-app`, `renovacao`.
   - Alertas, só 4 tipos.
   - Aba Protocolos escondida (os dados continuam lá).
2. **PWA**: menu ☰ lateral no celular e botão "Instalar app".
3. **Sync**: o módulo acima, com o card em Configurações → Sincronização e a nuvem na barra do topo.
4. **mobile87**:
   - Dietas e Postural em tela cheia no celular (lista ↔ conversa, botão "← Alunos").
   - PDF da dieta no celular, gerado com html2canvas + jsPDF do cdnjs dentro de um iframe escondido e entregue pelo compartilhar/download.
   - Ficha do aluno cabendo na tela do celular.
5. Restaurar planilha a partir de backup.

6. **WhatsApp Apoio** (assistente "Apoio TEAMJE", número próprio, API oficial da Meta):
   - Só responde quem escreve (texto e áudio); não manda motivação, por custo.
   - `api/apoio-whatsapp.js` recebe as mensagens da Meta; `api/apoio-painel.js` atende os botões da aba; a lógica fica em `api/_lib/`.
   - Tabelas `apoio_*` em `supabase/apoio_teamje.sql` (só o dono lê; só o servidor grava). Nada disso vai para o `localStorage`.
   - Variáveis na Vercel: `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (opcionais: `WHATSAPP_ALERTA_TEMPLATE`, `APOIO_MODELO`).
   - Sinais de crise são tratados antes da IA, com texto fixo (CVV 188, SAMU 192) e alerta ao Jonatas. Não remover.
   - Testes: `node --test tests/apoio.test.mjs`.

7. **CRM v88** (`crm88`, no fim do index.html):
   - CRM em tema claro com fonte Inter, só dentro da página CRM (variáveis CSS redefinidas em `#page-crm`). Botões de demonstração "Simular WPP" escondidos.
   - Aba **Carteira de clientes**: ativos/pausados/inativos, dias para vencer, valor dos planos, receita mensal média, renovações 30/90 dias, filtros e WhatsApp.
   - **Atualizar do PrimeCoaching**: importa um arquivo `teamje-prime-AAAA-MM-DD.json` (`tipo: teamje-prime-snapshot`) gerado pelo Claude com o conector PrimeCoaching. Casa por consultoria → e-mail → WhatsApp → nome (e nome parecido único), atualiza situação/plano/vencimento (mantém preço personalizado), adiciona quem falta, nunca apaga; opção de marcar como inativo quem não está ativo no Prime. Campo `s.pc_situacao` = ativo|pausado|finalizado|fora.
   - **Importar conversas do WhatsApp**: lê conversas exportadas (.txt Android / .zip iPhone, JSZip do cdnjs) no navegador, ignora grupos e alunos ativos, classifica etapa (padrões `WPP_PATTERNS` + "perdido") e temperatura (quente/morno/frio), marca "esperando sua resposta" e ex-aluno, com prévia antes de gravar. Filtros de temperatura no Funil.
   - Dados pessoais dos clientes **nunca** vão para o repositório (o site é público): o arquivo do Prime é entregue ao Jonatas e importado por ele.

8. **v89** (`crm89`):
   - CRM → aba **Contatos do WhatsApp** (`localStorage.crm88_contatos`, sincroniza via `KV_LS`): tipo (possível cliente, ex-aluno, aluno, pessoal, empresa, equipe), última conversa, botão "+ Lead". `c89GravarContatos(itens)` grava e cria leads de quem falta.
   - Financeiro → **Extrato do banco** (`localStorage.crm88_extrato`, sincroniza): importa .xlsx/.csv (Data, Hora, Tipo, Nome, Detalhe, Valor — formato InfinitePay); resumo mensal, pagamentos de alunos, transações.
   - `c89AjustarPrecos`: cruza Pix recebidos × alunos, grava `s.pagamentos` e ajusta o valor do plano (`precoFonte:'extrato'`) sem mexer em preço personalizado posto à mão.
   - Aba Plano: opção "✏️ Plano personalizado (nome e valor livres)".
9. **v90** (`bk90`) — cópias de segurança automáticas na nuvem: 1 por dia da semana + 1 por mês (`teamje_records`, kind `kv`, rid `bk:dia-…`/`bk:mes-AAAA-MM`, ignoradas pela sincronização). Configurações → "Cópias de segurança" para baixar/restaurar (guarda "antes da restauração"). Nunca grava cópia com menos de 5 alunos.

10. **v91** (`tk91`) — Tarefas e Alertas:
   - Caixa de seleção em cada linha, "Selecionar todas", e ações em massa: Concluir/Resolver, Enviar WhatsApp (fila um por um), Reabrir, Apagar. Tarefa automática apagada fica `apagada:true` (escondida) e só volta quando a situação muda.
   - Filtros por tipo (Treinos, Envios, Renovações, Manuais) e busca.
   - Treinos do Prime: arquivo `teamje-prime-treinos` (`c:{consultancy_id:{fim,atu,ult,sem}}`) gerado pelo Claude com o conector → `s.pc_treino`, `treino_fim`, `ultimo_treino_app`, `status_treino`. Botão "🔄 Treinos do Prime" na aba Tarefas ou `tk91AplicarTreinos(obj)`.
   - Tarefa automática nova `auto91:'treino-repetido'` (treino sem trocar há N dias, padrão 30, `localStorage.tk91_cfg`), id `1e9+id*10+5`; não duplica com treino-vencer/montar-treino.
   - Alertas com seleção, Resolver/Apagar (some até a situação mudar, `localStorage.al91_resolvidos`), Virar tarefa, e filtros; tipos novos "Sem treino" e "Treino repetido".

11. **v92** (`fb92`) — Feedbacks do PrimeCoaching na aba Feedbacks:
   - Abas novas "📱 Prime: respostas" (quem respondeu, quem não respondeu, não lidos, nota média, resumo por tema, respostas completas, botão WhatsApp para cobrar) e "🚨 Alertas" (pede mudança / atenção, com seleção, Resolver/Apagar, Virar tarefa).
   - Dados em `localStorage.fb92_prime` (arquivo `teamje-prime-feedbacks` gerado pelo Claude com o conector; `fb92Aplicar(obj)` junta sem duplicar) e `fb92_ok` (alertas resolvidos). Os dois sincronizam via `KV_LS`.
   - Os feedbacks são agendados na Prime (modelo 210 "Feedback personalizado", a cada 15 dias, desde 04/01/2027). As alunas respondem no app da Prime.
   - O motivo de cada alerta é escrito pelo Claude ao ler as respostas (campo `alerta: mudanca|atencao`, `motivo`).

12. **v93** (`up93`) — atualização automática: a cada 3 min (e ao voltar para o app) compara `TEAMJE_VERSAO` com o `VERSION` do `sw.js`; se mudou, sincroniza e recarrega (ou mostra a barra "Atualizar agora" se a pessoa está digitando). **Ao mudar o `VERSION` no sw.js, mude também `APP_VER` no bloco up93** (hoje os dois `teamje-v94-2`), senão o app recarrega sem parar.

13. **v94** (`ls94`, primeiro `<script>` do `<head>`) — guarda compactados (LZString, prefixo `\u0001LZ94:`) os históricos `je_diet_msgs`, `je_diet_last`, `je_post_msgs`, `je_post_last`, trocando `Storage.prototype.getItem/setItem`. É transparente: o resto do código lê o texto normal. Motivo: o armazenamento do navegador lotava ("Erro ao salvar") e nada novo era gravado. `__ls94.uso()` mostra o tamanho de cada chave.

## Regras de trabalho combinadas com o Jonatas
- **Só acrescentar.** Não refatorar nem remover o que funciona. Preferir wrappers sobre as funções existentes, em `<script>` novo, a reescrever o código original.
- **A aba Dieta (IA de nutrição e PDF) é sensível:** não mexer sem pedido explícito. No PC, o PDF usa `window.print()` e deve continuar assim.
- **Chave da Anthropic NUNCA no navegador.** Ela fica só em `ANTHROPIC_API_KEY` na Vercel, usada por `/api/anthropic`. Pendente: ainda existe um `fetch('https://api.anthropic.com/v1/messages')` direto no front-end (por volta da linha 7846); ele deve ser trocado para `/api/anthropic`.
- Migrações de banco: só aditivas.
- Antes de entregar:
  - Rode `node --check` em cada bloco `<script>`.
  - Teste no navegador headless com viewport de celular (390x844) e de PC.
  - Confira se o Dashboard, Alunos, Financeiro, Dietas e Postural abrem sem erro.
- Dados reais dos alunos: nunca apagar; sempre oferecer backup (Configurações → Exportar) antes de mudanças grandes.
- O Jonatas pede economia de tokens: respostas curtas e diretas.

## Pendências conhecidas
- Avaliação Postural com IA (item 6 do pedido original), adiada: falta o system prompt do agente, o modelo de PDF e a confirmação de que `/api/anthropic` atende.
- Trocar o login falso por login real.
- Proteger com RLS as tabelas antigas do Supabase.
- Trocar o fetch direto da Anthropic no front-end por `/api/anthropic`.
- Sistema próprio de feedbacks (página com link e marca TEAMJE, agendamento e respostas na nuvem): pedido, ainda não feito.
- Sugerido e ainda não pedido: preencher a Planilha Anual sozinha a partir dos planos vendidos.
