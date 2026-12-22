// node --test tests/apoio.test.mjs  — regras da Apoio TEAMJE que não dependem de internet nem de banco
import test from 'node:test';
import assert from 'node:assert';
import { temCrise, querParar, aceitou, INTRO } from '../api/_lib/apoio-textos.js';
import { chaveTelefone } from '../api/_lib/apoio-fluxo.js';

test('reconhece crise', () => {
  for (const t of ['Quero me matar', 'não quero mais viver', 'tô pensando em suicídio', 'queria estar morta', 'vontade de me cortar', 'meu marido me bateu', 'quero tirar minha vida'])
    assert.ok(temCrise(t), t);
});
test('não confunde com treino e brincadeira', () => {
  for (const t of ['me matei no treino', 'vou me matar de treinar hoje', 'quase morri no leg day', 'queria morrer de rir', 'cortei o açúcar', 'quero sumir com essa barriga'])
    assert.ok(!temCrise(t), t);
});
test('PARAR só quando é um pedido claro', () => {
  assert.ok(querParar('Parar')); assert.ok(querParar('para de me mandar mensagem'));
  assert.ok(!querParar('não quero mais conversar com meu ex')); assert.ok(!querParar('quero parar de comer doce'));
});
test('aceite e telefone', () => {
  assert.ok(aceitou('Sim, aceito')); assert.ok(!aceitou('sim, estou triste'));
  assert.equal(chaveTelefone('(81) 99999-1234'), chaveTelefone('558199991234'));
  assert.ok(INTRO('Ana').length < 1024, 'limite da Meta para mensagem com botões');
});
test('chave colada com quebra de linha funciona e nunca aparece em erro', async () => {
  const { cfg, db, erroSeguro } = await import('../api/_lib/apoio-servicos.js');
  process.env.SUPABASE_SERVICE_ROLE_KEY = ' sb_secret_abc\n 123xyz\n';
  assert.equal(cfg.supabaseKey, 'sb_secret_abc123xyz');
  const original = globalThis.fetch;
  let enviada;
  globalThis.fetch = async (_, o) => { enviada = new Headers(o.headers).get('apikey'); return new Response('[]'); };
  try { assert.deepEqual(await db('teste'), []); } finally { globalThis.fetch = original; }
  assert.equal(enviada, 'sb_secret_abc123xyz');
  assert.ok(!erroSeguro(new Error('chave sb_secret_abc123xyz ruim')).includes('abc123'));
  assert.ok(!erroSeguro(new Error('Headers.append: "sb_secret_abc\n 123xyz" is an invalid header value.')).includes('123xyz'));
});
