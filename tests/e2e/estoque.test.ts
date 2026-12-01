import { describe, expect, it } from 'vitest';
import { como, esperarErro, FORTALEZA, PRODUTO, RECIFE, saldoEstoque } from '../helpers';

const mov = (body: Record<string, unknown>) => ({ unidadeId: RECIFE, produtoId: PRODUTO.caldoDeCana, motivo: 'Teste automatizado', ...body });

describe('Estoque por unidade', () => {
  it('gerente registra ENTRADA e SAIDA na própria unidade e o saldo acompanha', async () => {
    const gerente = await como('gerenteRecife');
    const inicial = await saldoEstoque(RECIFE, PRODUTO.caldoDeCana);

    const entrada = await gerente.post('/estoque/movimentacoes').send(mov({ tipo: 'ENTRADA', quantidade: 10 }));
    expect(entrada.status, JSON.stringify(entrada.body)).toBe(201);
    expect(entrada.body).toMatchObject({ tipo: 'ENTRADA', quantidade: 10, saldoApos: inicial + 10 });

    const saida = await gerente.post('/estoque/movimentacoes').send(mov({ tipo: 'SAIDA', quantidade: 4 }));
    expect(saida.status).toBe(201);
    expect(saida.body).toMatchObject({ tipo: 'SAIDA', quantidade: 4, saldoApos: inicial + 6 });

    expect(await saldoEstoque(RECIFE, PRODUTO.caldoDeCana)).toBe(inicial + 6);

    const historico = await gerente.get(`/estoque/movimentacoes?unidadeId=${RECIFE}&produtoId=${PRODUTO.caldoDeCana}`);
    expect(historico.status).toBe(200);
    expect(historico.body.data.slice(0, 2).map((m: { tipo: string }) => m.tipo)).toEqual(['SAIDA', 'ENTRADA']);
  });

  it('SAIDA acima do saldo -> 409 ESTOQUE_INSUFICIENTE e saldo inalterado', async () => {
    const saldo = await saldoEstoque(RECIFE, PRODUTO.caldoDeCana);
    const res = await (await como('gerenteRecife')).post('/estoque/movimentacoes').send(mov({ tipo: 'SAIDA', quantidade: saldo + 1 }));
    esperarErro(res, 409, 'ESTOQUE_INSUFICIENTE');
    expect(res.body.details).toEqual([{ field: 'quantidade', issue: `Disponível: ${saldo}` }]);
    expect(await saldoEstoque(RECIFE, PRODUTO.caldoDeCana)).toBe(saldo);
  });

  it('quantidade zero ou fracionada -> 422', async () => {
    const gerente = await como('gerenteRecife');
    esperarErro(await gerente.post('/estoque/movimentacoes').send(mov({ tipo: 'ENTRADA', quantidade: 0 })), 422);
    esperarErro(await gerente.post('/estoque/movimentacoes').send(mov({ tipo: 'ENTRADA', quantidade: 1.5 })), 422);
    esperarErro(await gerente.post('/estoque/movimentacoes').send(mov({ tipo: 'VENDA', quantidade: 1 })), 422);
  });

  it('gerente de Fortaleza movimentando estoque de Recife -> 403', async () => {
    const res = await (await como('gerenteFortaleza')).post('/estoque/movimentacoes').send(mov({ tipo: 'ENTRADA', quantidade: 1 }));
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('gerente de Fortaleza consulta apenas o saldo da própria unidade', async () => {
    const gerente = await como('gerenteFortaleza');
    const proprio = await gerente.get(`/estoque?unidadeId=${FORTALEZA}`);
    expect(proprio.status).toBe(200);
    expect(proprio.body.unidade.id).toBe(FORTALEZA);
    esperarErro(await gerente.get(`/estoque?unidadeId=${RECIFE}`), 403, 'ACESSO_NEGADO');
  });

  it('atendente consulta saldo mas não movimenta (403)', async () => {
    const atendente = await como('atendenteRecife');
    expect((await atendente.get(`/estoque?unidadeId=${RECIFE}`)).status).toBe(200);
    esperarErro(await atendente.post('/estoque/movimentacoes').send(mov({ tipo: 'ENTRADA', quantidade: 1 })), 403, 'ACESSO_NEGADO');
  });

  it('apenasIndisponiveis lista o Bolo de Rolo zerado em Recife', async () => {
    const res = await (await como('admin')).get(`/estoque?unidadeId=${RECIFE}&apenasIndisponiveis=true`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: { produtoId: number }) => e.produtoId)).toContain(8);
    expect(res.body.data.every((e: { quantidade: number; disponivel: boolean }) => e.quantidade <= 0 || e.disponivel === false)).toBe(true);
  });

  it('produto inexistente na movimentação -> 404', async () => {
    const res = await (await como('admin')).post('/estoque/movimentacoes').send(mov({ produtoId: 9999, tipo: 'ENTRADA', quantidade: 1 }));
    esperarErro(res, 404, 'PRODUTO_NAO_ENCONTRADO');
  });
});
