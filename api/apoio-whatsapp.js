// api/apoio-whatsapp.js — webhook oficial do WhatsApp da assistente "Apoio TEAMJE"
import { cfg, assinaturaValida, erroSeguro } from './_lib/apoio-servicos.js';
import { processarMensagem, processarStatus } from './_lib/apoio-fluxo.js';

// Verificação do endereço pela Meta
export async function GET(req) {
  const p = new URL(req.url, 'https://x').searchParams;
  if (p.get('hub.mode') === 'subscribe' && cfg.waVerify && p.get('hub.verify_token') === cfg.waVerify)
    return new Response(p.get('hub.challenge') || '', { status: 200 });
  return new Response('forbidden', { status: 403 });
}

// Mensagens: só aceita o que vier assinado pela Meta e para o número da assistente
export async function POST(req) {
  const corpo = await req.text();
  if (!assinaturaValida(corpo, req.headers.get('x-hub-signature-256'))) return new Response('assinatura inválida', { status: 401 });
  let j; try { j = JSON.parse(corpo); } catch { return new Response('json inválido', { status: 400 }); }
  const tarefas = [];
  for (const e of j.entry || []) for (const ch of e.changes || []) {
    const v = ch.value || {};
    if (ch.field !== 'messages' || v.metadata?.phone_number_id !== cfg.waPhone) continue;
    for (const s of v.statuses || []) tarefas.push(processarStatus(s));
    for (const m of v.messages || []) tarefas.push(processarMensagem(m, (v.contacts || []).find((c) => c.wa_id === m.from)?.profile?.name));
  }
  const r = await Promise.allSettled(tarefas);
  const erros = r.filter((x) => x.status === 'rejected');
  erros.forEach((x) => console.error('[apoio]', erroSeguro(x.reason))); // sem conteúdo de conversa no log
  return new Response(erros.length ? 'erro' : 'ok', { status: erros.length ? 500 : 200 }); // 500 = a Meta tenta de novo
}
