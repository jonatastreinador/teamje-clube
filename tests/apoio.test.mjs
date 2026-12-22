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
