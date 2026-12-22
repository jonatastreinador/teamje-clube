// api/apoio-painel.js — ações da aba "WhatsApp Apoio" (só para a conta dona do Clube)
import { db, faltando, usuarioDoToken, cfg, erroSeguro } from './_lib/apoio-servicos.js';
import { responder } from './_lib/apoio-fluxo.js';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Os endereços reservas (gies e g8qp) não têm as chaves: repassam o pedido, com o login da pessoa, ao endereço principal.
const PRINCIPAL = 'https://teamje-clube.vercel.app/api/apoio-painel';
async function repassar(req) {
  try {
    const r = await fetch(PRINCIPAL, { method: 'POST', body: await req.text(), signal: AbortSignal.timeout(25000),
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.get('authorization') || '', 'x-apoio-repasse': '1' } });
    return json(await r.json(), r.status);
  } catch { return json({ erro: 'Não consegui falar com o servidor principal agora.' }, 502); }
}

export async function POST(req) {
  if (!cfg.supabaseKey && !req.headers.get('x-apoio-repasse')) return repassar(req);
  if (!cfg.supabaseKey) return json({ erro: 'Falta configurar a chave do Supabase na Vercel.', faltando: faltando() }, 503);
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const u = jwt && await usuarioDoToken(jwt).catch(() => null);
  if (!u?.id) return json({ erro: 'Entre na nuvem com sua conta.' }, 401);
  try {
    const [conf] = await db('apoio_config?id=eq.1');
    if (!conf || conf.user_id !== u.id) return json({ erro: 'Esta conta não tem acesso.' }, 403);
    const p = await req.json().catch(() => ({}));
    const id = Number(p.id);
    const comId = ['pausar', 'retomar', 'resolver', 'responder', 'apagar'].includes(p.acao);
    if (comId && !(Number.isSafeInteger(id) && id > 0)) return json({ erro: 'Registro inválido.' }, 400);
    const patch = (cam, corpo) => db(cam, { metodo: 'PATCH', corpo });
    switch (p.acao) {
      case 'situacao': return json({ ok: true, faltando: faltando(), modelo_alerta: !!cfg.waTemplate });
      case 'pausar': case 'retomar': await patch(`apoio_contatos?id=eq.${id}`, { pausado: p.acao === 'pausar' }); return json({ ok: true });
      case 'resolver': await patch(`apoio_alertas?id=eq.${id}`, { resolvido_em: new Date().toISOString() }); return json({ ok: true });
      case 'config': {
        const n = {};
        if (typeof p.pausado === 'boolean') n.pausado = p.pausado;
        if (typeof p.so_cadastrados === 'boolean') n.so_cadastrados = p.so_cadastrados;
        if (p.limite_dia !== undefined) { const l = Number(p.limite_dia); if (!Number.isInteger(l) || l < 1 || l > 200) return json({ erro: 'O limite deve ficar entre 1 e 200.' }, 400); n.limite_dia = l; }
        if (p.telefone_alerta !== undefined) {
          let t = String(p.telefone_alerta).replace(/\D/g, ''); if (t.length === 10 || t.length === 11) t = '55' + t;
          if (t && (t.length < 12 || t.length > 15)) return json({ erro: 'Telefone inválido. Use DDD e número.' }, 400);
          n.telefone_alerta = t || null;
        }
        if (Object.keys(n).length) await patch('apoio_config?id=eq.1', n);
        return json({ ok: true });
      }
      case 'responder': {
        const texto = String(p.texto || '').trim();
        if (!texto || texto.length > 1500) return json({ erro: 'Escreva uma mensagem de até 1500 letras.' }, 400);
        const [c] = await db(`apoio_contatos?id=eq.${id}`);
        if (!c) return json({ erro: 'Conversa não encontrada.' }, 404);
        if (c.consentimento === 'recusado') return json({ erro: 'Este aluno pediu para não receber mensagens.' }, 409);
        if (!c.ultima_entrada_em || Date.now() - new Date(c.ultima_entrada_em) > 24 * 3600e3) return json({ erro: 'Já passaram 24 horas da última mensagem do aluno, e a Meta não deixa responder por aqui. Fale pelo seu WhatsApp.' }, 409);
        return (await responder(c, texto, { autor: 'jonatas' })) ? json({ ok: true }) : json({ erro: 'O WhatsApp não aceitou o envio.' }, 502);
      }
      case 'apagar':
        await patch(`apoio_mensagens?contato_id=eq.${id}`, { texto: null });
        await patch(`apoio_contatos?id=eq.${id}`, { memoria: null });
        await patch(`apoio_alertas?contato_id=eq.${id}`, { motivo: null });
        return json({ ok: true });
      default: return json({ erro: 'Ação desconhecida.' }, 400);
    }
  } catch (e) { console.error('[apoio-painel]', erroSeguro(e)); return json({ erro: 'Não consegui falar com o banco agora.' }, 500); }
}
