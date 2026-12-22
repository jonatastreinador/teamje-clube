// Apoio TEAMJE: acesso ao banco, WhatsApp oficial, transcrição e IA. Todas as chaves ficam só no servidor.
import crypto from 'node:crypto';
import { SISTEMA, ESQUEMA } from './apoio-textos.js';

// Chave colada com espaço ou quebra de linha no meio quebraria os cabeçalhos: limpa ao ler.
const E = new Proxy({}, { get: (_, nome) => (process.env[nome] || '').replace(/\s+/g, '') });
export const cfg = {
  get supabaseUrl() { return E.SUPABASE_URL || 'https://bktpldvbteoticmzmrle.supabase.co'; },
  get supabaseKey() { return E.SUPABASE_SERVICE_ROLE_KEY || ''; },
  get waToken() { return E.WHATSAPP_TOKEN || ''; },
  get waPhone() { return E.WHATSAPP_PHONE_ID || ''; },
  get waSecret() { return E.WHATSAPP_APP_SECRET || ''; },
  get waVerify() { return E.WHATSAPP_VERIFY_TOKEN || ''; },
  get waTemplate() { return E.WHATSAPP_ALERTA_TEMPLATE || ''; },
  get graph() { return E.WHATSAPP_GRAPH_URL || 'https://graph.facebook.com/v25.0'; },
  get groqKey() { return E.GROQ_API_KEY || ''; },
  get anthropicKey() { return E.ANTHROPIC_API_KEY || ''; },
  get modelo() { return E.APOIO_MODELO || 'claude-haiku-5-5'; },
};

export function faltando() {
  return [['SUPABASE_SERVICE_ROLE_KEY', cfg.supabaseKey], ['ANTHROPIC_API_KEY', cfg.anthropicKey], ['GROQ_API_KEY', cfg.groqKey],
    ['WHATSAPP_TOKEN', cfg.waToken], ['WHATSAPP_PHONE_ID', cfg.waPhone], ['WHATSAPP_APP_SECRET', cfg.waSecret],
    ['WHATSAPP_VERIFY_TOKEN', cfg.waVerify]].filter((x) => !x[1]).map((x) => x[0]);
}

// Mensagem de erro que pode ir para o log ou para o banco: nunca leva uma chave junto.
export function erroSeguro(e) {
  let t = String(e?.message || e || '');
  for (const k of [cfg.supabaseKey, cfg.waToken, cfg.waSecret, cfg.waVerify, cfg.groqKey, cfg.anthropicKey]) if (k.length > 5) t = t.split(k).join('[chave]');
  return t.replace(/\b(sb_secret_|sk-ant-|gsk_|EAA|eyJ)[^"']*/g, '[chave]').slice(0, 300);
}

async function pedir(url, opt = {}, ms = 25000) {
  return fetch(url, { ...opt, signal: AbortSignal.timeout(ms) });
}

// ── Banco (Supabase REST) ──
export async function db(caminho, { metodo = 'GET', corpo, prefer } = {}) {
  const h = { apikey: cfg.supabaseKey, 'Content-Type': 'application/json' };
  if (!cfg.supabaseKey.startsWith('sb_')) h.Authorization = `Bearer ${cfg.supabaseKey}`;
  if (prefer || metodo !== 'GET') h.Prefer = prefer || 'return=representation';
  const r = await pedir(`${cfg.supabaseUrl}/rest/v1/${caminho}`, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Banco ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : [];
}
export const q = encodeURIComponent;

export async function usuarioDoToken(jwt) {
  const r = await pedir(`${cfg.supabaseUrl}/auth/v1/user`, { headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${jwt}` } });
  return r.ok ? r.json() : null;
}

// ── WhatsApp ──
export function assinaturaValida(corpo, assinatura) {
  if (!cfg.waSecret || !assinatura) return false;
  const a = Buffer.from('sha256=' + crypto.createHmac('sha256', cfg.waSecret).update(corpo, 'utf8').digest('hex'));
  const b = Buffer.from(assinatura);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Celular do Brasil: a Meta às vezes informa o número sem o 9 e recusa o envio nesse formato. Devolve a outra forma.
export function outroFormatoBR(n) {
  const m = /^55(\d{2})(9?)([6-9]\d{7})$/.exec(String(n || ''));
  return m ? `55${m[1]}${m[2] ? '' : '9'}${m[3]}` : null;
}
async function graphPost(corpo, segundaVez = false) {
  const r = await pedir(`${cfg.graph}/${cfg.waPhone}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${cfg.waToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...corpo }),
  });
  const j = await r.json().catch(() => ({}));
  const outro = !r.ok && j?.error?.code === 131030 && !segundaVez && outroFormatoBR(corpo.to);
  if (outro) return graphPost({ ...corpo, to: outro }, true);
  if (!r.ok) throw new Error(`WhatsApp ${r.status}: ${j?.error?.message || 'erro'}`);
  return j?.messages?.[0]?.id || null;
}
export const enviarTexto = (to, body) => graphPost({ to, type: 'text', text: { body } });
export const enviarBotoes = (to, body) => graphPost({ to, type: 'interactive', interactive: { type: 'button', body: { text: body }, action: { buttons: [
  { type: 'reply', reply: { id: 'apoio_aceito', title: 'Aceito e tenho 18+' } },
  { type: 'reply', reply: { id: 'apoio_recuso', title: 'Agora não' } }] } } });
export const enviarModelo = (to, nome) => graphPost({ to, type: 'template', template: { name: nome, language: { code: 'pt_BR' } } });
export const marcarLida = (wamid) => graphPost({ status: 'read', message_id: wamid, typing_indicator: { type: 'text' } }).catch(() => null);

export async function transcrever(mediaId) {
  const auth = { Authorization: `Bearer ${cfg.waToken}` };
  const m = await pedir(`${cfg.graph}/${q(mediaId)}`, { headers: auth });
  if (!m.ok) throw new Error(`Áudio ${m.status}`);
  const info = await m.json();
  if (info.file_size > 20e6) throw new Error('Áudio grande demais');
  const a = await pedir(info.url, { headers: auth });
  if (!a.ok) throw new Error(`Áudio ${a.status}`);
  const f = new FormData();
  f.append('file', new Blob([await a.arrayBuffer()], { type: 'audio/ogg' }), 'audio.ogg');
  f.append('model', 'whisper-large-v3-turbo');
  f.append('language', 'pt');
  f.append('response_format', 'json');
  const r = await pedir('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${cfg.groqKey}` }, body: f }, 40000);
  if (!r.ok) throw new Error(`Transcrição ${r.status}`);
  return String((await r.json()).text || '').trim(); // o áudio não é guardado em lugar nenhum
}

// ── IA ──
export async function pensar({ nome, memoria, emCrise, historico }) {
  const contexto = `Nome da pessoa: ${nome || 'não informado'}\nMemória das conversas anteriores: ${memoria || 'nenhuma'}${emCrise
    ? '\nAtenção: nas últimas horas esta pessoa mostrou sinais de risco e já recebeu os telefones de emergência. Continue com calma, veja se ela está em segurança e incentive a ligar para o 188 ou procurar alguém de confiança.' : ''}`;
  let ultimoErro;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await pedir('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': cfg.anthropicKey },
        body: JSON.stringify({ model: cfg.modelo, max_tokens: 3000, system: `${SISTEMA}\n\n${contexto}`, messages: historico,
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: ESQUEMA } } }),
      }, 30000);
      const j = await r.json();
      if (!r.ok) throw new Error(`IA ${r.status}: ${j?.error?.message || ''}`.slice(0, 200));
      if (j.stop_reason !== 'end_turn') throw new Error(`IA parou: ${j.stop_reason}`);
      const o = JSON.parse((j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
      if (!o.resposta?.trim() || !['nenhum', 'atencao', 'alto'].includes(o.risco)) throw new Error('IA respondeu fora do formato');
      return o;
    } catch (e) { ultimoErro = e; }
  }
  throw ultimoErro;
}
