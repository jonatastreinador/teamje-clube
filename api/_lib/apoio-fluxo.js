// Apoio TEAMJE: o que acontece a cada mensagem recebida.
import * as T from './apoio-textos.js';
import { cfg, db, q, enviarTexto, enviarBotoes, enviarModelo, marcarLida, transcrever, pensar } from './apoio-servicos.js';

const agora = () => new Date().toISOString();
const atras = (ms) => new Date(Date.now() - ms).toISOString();
const HORA = 3600e3;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const inicioDoDia = () => new Date(new Date(Date.now() - 3 * HORA).toISOString().slice(0, 10) + 'T00:00:00-03:00').toISOString();
const ESPERA_MS = () => Number(process.env.APOIO_ESPERA_MS ?? 5000);

// Brasil: compara DDD + últimos 8 dígitos (o WhatsApp às vezes omite o 9).
export function chaveTelefone(t) {
  let d = String(t || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d.slice(0, 2) + d.slice(-8) : null;
}
async function acharAluno(cfgBanco, waId) {
  const alvo = chaveTelefone(waId); if (!alvo) return null;
  const l = await db(`teamje_records?select=rid,nome:data->>nome,tel:data->>tel&kind=eq.student&deleted=eq.false&user_id=eq.${cfgBanco.user_id}&limit=2000`);
  return l.find((s) => chaveTelefone(s.tel) === alvo) || null;
}
const primeiroNome = (n) => (String(n || '').trim().split(/\s+/)[0] || '').replace(/[^\p{L}'-]/gu, '').slice(0, 30);

async function responder(c, texto, { autor = 'sistema', botoes = false } = {}) {
  const [linha] = await db('apoio_mensagens', { metodo: 'POST', corpo: { user_id: c.user_id, contato_id: c.id, direcao: 'saida', autor, texto, status: 'enviando' } });
  try {
    const wamid = botoes ? await enviarBotoes(c.wa_id, texto) : await enviarTexto(c.wa_id, texto);
    await db(`apoio_mensagens?id=eq.${linha.id}`, { metodo: 'PATCH', corpo: { wamid, status: 'enviada', atualizado_em: agora() } });
    return true;
  } catch (e) {
    await db(`apoio_mensagens?id=eq.${linha.id}`, { metodo: 'PATCH', corpo: { status: 'falhou', erro: String(e.message).slice(0, 300), atualizado_em: agora() } });
    await alertar(c, 'falha', 'Uma resposta não saiu pelo WhatsApp.', 6);
    return false;
  }
}
export { responder };

async function alertar(c, nivel, motivo, horasSemRepetir, conf) {
  const rec = await db(`apoio_alertas?select=id&contato_id=eq.${c.id}&nivel=eq.${nivel}&criado_em=gt.${q(atras(horasSemRepetir * HORA))}&resolvido_em=is.null&limit=1`);
  if (rec.length) return;
  const [a] = await db('apoio_alertas', { metodo: 'POST', corpo: { user_id: c.user_id, contato_id: c.id, nivel, motivo: String(motivo || '').slice(0, 200) } });
  if (nivel !== 'vermelho' || !conf?.telefone_alerta) return;
  try { // o aviso não leva nome nem conteúdo da conversa
    const w = cfg.waTemplate ? await enviarModelo(conf.telefone_alerta, cfg.waTemplate)
      : await enviarTexto(conf.telefone_alerta, '🔴 Apoio TEAMJE: um aluno precisa da sua atenção agora. Abra a aba WhatsApp Apoio no Clube.');
    await db(`apoio_alertas?id=eq.${a.id}`, { metodo: 'PATCH', corpo: { aviso_wamid: w, aviso_status: 'enviado' } });
  } catch (e) { await db(`apoio_alertas?id=eq.${a.id}`, { metodo: 'PATCH', corpo: { aviso_status: 'falhou' } }); }
}

const contatoPatch = async (c, corpo) => { Object.assign(c, corpo); await db(`apoio_contatos?id=eq.${c.id}`, { metodo: 'PATCH', corpo }); };
const marcar = (ids, status, extra = {}) => ids.length && db(`apoio_mensagens?id=in.(${ids.join(',')})`, { metodo: 'PATCH', corpo: { status, atualizado_em: agora(), ...extra } });

async function carregarContato(conf, waId, perfil) {
  let [c] = await db(`apoio_contatos?wa_id=eq.${q(waId)}`);
  if (!c) {
    const aluno = await acharAluno(conf, waId);
    await db('apoio_contatos?on_conflict=wa_id', { metodo: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
      corpo: { user_id: conf.user_id, wa_id: waId, nome: String(aluno?.nome || perfil || '').slice(0, 120) || null, aluno_rid: aluno?.rid || null } });
    [c] = await db(`apoio_contatos?wa_id=eq.${q(waId)}`);
  } else if (!c.aluno_rid) {
    const aluno = await acharAluno(conf, waId);
    if (aluno) await contatoPatch(c, { aluno_rid: aluno.rid, nome: aluno.nome || c.nome });
  }
  return c;
}

async function emCrise(c, conf, motivo) {
  const jaEnviou = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&direcao=eq.saida&texto=eq.${q(T.CRISE)}&criado_em=gt.${q(atras(12 * HORA))}&status=neq.falhou&limit=1`);
  await alertar(c, 'vermelho', motivo, 6, conf);
  return jaEnviou.length > 0;
}

export async function processarMensagem(m, perfil) {
  if (!m?.id || !m.from || ['reaction', 'sticker', 'system', 'unsupported'].includes(m.type)) return 'ignorada';
  const [conf] = await db('apoio_config?id=eq.1');
  if (!conf) throw new Error('apoio_config vazia');
  const c = await carregarContato(conf, m.from, perfil);
  const botao = m.interactive?.button_reply?.id;
  const ehAudio = m.type === 'audio' && !!m.audio?.id;
  let texto = m.type === 'text' ? String(m.text?.body || '').slice(0, 4000) : botao ? m.interactive.button_reply.title : null;

  // Grava uma vez só (a Meta repete avisos) e só um processo cuida de cada mensagem.
  await db('apoio_mensagens?on_conflict=wamid', { metodo: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
    corpo: { user_id: c.user_id, contato_id: c.id, wamid: m.id, direcao: 'entrada', autor: 'aluno', tipo: ehAudio ? 'audio' : texto !== null ? 'texto' : 'outro', texto } });
  const [msg] = await db(`apoio_mensagens?wamid=eq.${q(m.id)}&or=(status.in.(recebida,erro),and(status.eq.processando,atualizado_em.lt."${atras(3 * 60e3)}"))`,
    { metodo: 'PATCH', corpo: { status: 'processando', atualizado_em: agora() } });
  if (!msg) return 'repetida';
  const fim = async (s) => { await marcar([msg.id], s); return s; };

  try {
    await contatoPatch(c, { ultima_entrada_em: agora() });

    // Crise vem antes de tudo: vale mesmo sem aceite, com pausa ou depois do PARAR.
    if (texto && T.temCrise(texto)) {
      const repetida = await emCrise(c, conf, 'Mensagem com sinal de risco (palavras-chave).');
      if (!repetida || c.consentimento !== 'aceito' || c.pausado || conf.pausado) {
        if (!repetida || c.consentimento !== 'aceito') await responder(c, T.CRISE);
        return fim('respondida');
      }
    }
    if (conf.so_cadastrados && !c.aluno_rid) {
      const ja = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&direcao=eq.saida&limit=1`);
      if (!ja.length) await responder(c, T.NAO_CADASTRADO);
      return fim('ignorada');
    }
    if (texto && T.querParar(texto)) {
      if (c.consentimento !== 'recusado') { await contatoPatch(c, { consentimento: 'recusado', consentimento_em: agora() }); await responder(c, T.PAROU); }
      return fim('respondida');
    }
    if (texto && T.querApagar(texto)) { await alertar(c, 'pedido', 'Pediu para apagar as conversas.', 24); await responder(c, T.PEDIDO_APAGAR); return fim('respondida'); }
    if (c.pausado || conf.pausado) return fim('pausada');

    // Autorização
    let recemAceito = false;
    if (c.consentimento === 'recusado') {
      if (!(texto && (T.querVoltar(texto) || botao === 'apoio_aceito'))) { await marcar([msg.id], 'ignorada', { texto: null }); return 'ignorada'; }
      if (botao !== 'apoio_aceito') { await contatoPatch(c, { consentimento: 'perguntado' }); await responder(c, T.INTRO(primeiroNome(c.nome)), { botoes: true }); return fim('respondida'); }
    }
    if (c.consentimento === 'novo') {
      await contatoPatch(c, { consentimento: 'perguntado' });
      await responder(c, T.INTRO(primeiroNome(c.nome)), { botoes: true });
      return fim('aguardando_aceite');
    }
    if (c.consentimento !== 'aceito') {
      if (botao === 'apoio_recuso' || (texto && T.recusou(texto))) {
        await contatoPatch(c, { consentimento: 'recusado', consentimento_em: agora() });
        await db(`apoio_mensagens?contato_id=eq.${c.id}&direcao=eq.entrada`, { metodo: 'PATCH', corpo: { texto: null } });
        await responder(c, T.RECUSA);
        return fim('respondida');
      }
      if (!(botao === 'apoio_aceito' || (texto && T.aceitou(texto)))) {
        const ja = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&direcao=eq.saida&texto=eq.${q(T.REPERGUNTA)}&criado_em=gt.${q(atras(HORA))}&limit=1`);
        if (!ja.length) await responder(c, T.REPERGUNTA, { botoes: true });
        return fim('aguardando_aceite');
      }
      await contatoPatch(c, { consentimento: 'aceito', consentimento_em: agora() });
      recemAceito = true;
      const antes = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&status=eq.aguardando_aceite&tipo=eq.texto&texto=not.is.null&limit=1`);
      if (!antes.length) { await responder(c, T.BOAS_VINDAS); return fim('respondida'); }
    }

    if (texto === null && !ehAudio) {
      await responder(c, T.SO_TEXTO_AUDIO); return fim('respondida');
    }
    marcarLida(m.id);
    if (ehAudio) {
      try { texto = await transcrever(m.audio.id); } catch (e) { texto = ''; await db(`apoio_mensagens?id=eq.${msg.id}`, { metodo: 'PATCH', corpo: { erro: String(e.message).slice(0, 300) } }); }
      if (!texto) { await responder(c, T.AUDIO_FALHOU); return fim('respondida'); }
      await db(`apoio_mensagens?id=eq.${msg.id}`, { metodo: 'PATCH', corpo: { texto: texto.slice(0, 6000) } });
      if (T.temCrise(texto) && !(await emCrise(c, conf, 'Áudio com sinal de risco (palavras-chave).'))) { await responder(c, T.CRISE); return fim('respondida'); }
    }

    // Várias mensagens seguidas viram uma resposta só: quem responde é a última.
    if (!recemAceito) {
      await espera(ESPERA_MS());
      const nova = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&direcao=eq.entrada&id=gt.${msg.id}&status=in.(recebida,processando)&tipo=in.(texto,audio)&limit=1`);
      if (nova.length) return fim('agrupada');
      for (let i = 0; i < 8; i++) { // espera áudios anteriores terminarem de virar texto
        const p = await db(`apoio_mensagens?select=id&contato_id=eq.${c.id}&direcao=eq.entrada&id=lt.${msg.id}&tipo=eq.audio&status=eq.processando&texto=is.null&atualizado_em=gt.${q(atras(60e3))}&limit=1`);
        if (!p.length) break;
        await espera(Math.min(2000, ESPERA_MS()));
      }
    }

    const hoje = await db(`apoio_mensagens?select=id,texto&contato_id=eq.${c.id}&direcao=eq.saida&autor=in.(assistente,sistema)&criado_em=gte.${q(inicioDoDia())}&limit=300`);
    const risco = await db(`apoio_alertas?select=id&contato_id=eq.${c.id}&nivel=eq.vermelho&criado_em=gt.${q(atras(12 * HORA))}&limit=1`);
    if (hoje.length >= conf.limite_dia && !risco.length) { // quem está em risco nunca fica sem resposta
      if (!hoje.some((x) => x.texto === T.LIMITE)) await responder(c, T.LIMITE);
      return fim('respondida');
    }

    const hist = (await db(`apoio_mensagens?select=direcao,autor,texto,status&contato_id=eq.${c.id}&texto=not.is.null&order=id.desc&limit=14`)).reverse()
      .filter((x) => x.status !== 'falhou' && ![T.REPERGUNTA, T.LIMITE, T.FALHA].includes(x.texto) && !(x.autor === 'sistema' && x.texto.startsWith('Oi')));
    const historico = [];
    for (const x of hist) {
      const role = x.direcao === 'entrada' ? 'user' : 'assistant', u = historico[historico.length - 1];
      if (u?.role === role) u.content += '\n' + x.texto; else historico.push({ role, content: x.texto });
    }
    while (historico[0]?.role === 'assistant') historico.shift();
    if (historico[historico.length - 1]?.role !== 'user') historico.push({ role: 'user', content: texto });

    let o;
    try { o = await pensar({ nome: primeiroNome(c.nome), memoria: c.memoria, emCrise: risco.length > 0, historico }); }
    catch (e) {
      await db(`apoio_mensagens?id=eq.${msg.id}`, { metodo: 'PATCH', corpo: { erro: String(e.message).slice(0, 300) } });
      await alertar(c, 'falha', 'A IA não conseguiu responder.', 6);
      await responder(c, T.FALHA);
      return fim('respondida');
    }
    let saida = o.resposta.trim().slice(0, 1500);
    let autor = 'assistente';
    if (o.risco === 'alto') {
      if (await emCrise(c, conf, o.motivo || 'Sinal de risco na conversa.')) saida += T.RODAPE_CRISE;
      else { saida = T.CRISE; autor = 'sistema'; }
    } else if (o.risco === 'atencao') await alertar(c, 'amarelo', o.motivo || 'Conversa pede atenção.', 24);
    if (o.encaminhar && o.risco !== 'alto') await alertar(c, 'pedido', o.motivo || 'Assunto para o Jonatas.', 12);
    await responder(c, saida, { autor });
    await contatoPatch(c, { memoria: String(o.memoria || '').slice(0, 900) || null });
    return fim('respondida');
  } catch (e) {
    await marcar([msg.id], 'erro', { erro: String(e.message).slice(0, 300) }).catch(() => null);
    throw e;
  }
}

export async function processarStatus(s) {
  if (s?.status !== 'failed' || !s.id) return;
  const erro = String(s.errors?.[0]?.title || 'falhou').slice(0, 300);
  await db(`apoio_mensagens?wamid=eq.${q(s.id)}`, { metodo: 'PATCH', corpo: { status: 'falhou', erro, atualizado_em: agora() } });
  await db(`apoio_alertas?aviso_wamid=eq.${q(s.id)}`, { metodo: 'PATCH', corpo: { aviso_status: 'falhou' } });
}
