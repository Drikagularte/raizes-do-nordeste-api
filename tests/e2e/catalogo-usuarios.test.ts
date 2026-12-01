import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, como, emailUnico, esperarErro, FORTALEZA, login, NATAL_INATIVA, RECIFE } from '../helpers';

const sufixo = () => crypto.randomBytes(3).toString('hex').toUpperCase();

describe('Catálogo: unidades e cardápio', () => {
  it('lista apenas unidades ativas (matriz primeiro); incluirInativas mostra Natal; filtro por UF', async () => {
    const ativas = await request(app()).get('/unidades?limit=100');
    expect(ativas.status).toBe(200);
    expect(ativas.body.data[0]).toMatchObject({ id: RECIFE, matriz: true });
    expect(ativas.body.data.map((u: { id: number }) => u.id)).not.toContain(NATAL_INATIVA);

    const todas = await request(app()).get('/unidades?limit=100&incluirInativas=true');
    expect(todas.body.data.map((u: { id: number }) => u.id)).toContain(NATAL_INATIVA);

    const ce = await request(app()).get('/unidades?uf=ce');
    expect(ce.body.data.map((u: { id: number }) => u.id)).toEqual([FORTALEZA]);
  });

  it('GET /unidades/{id}: existente 200, inexistente 404', async () => {
    expect((await request(app()).get(`/unidades/${FORTALEZA}`)).body).toMatchObject({ cidade: 'Fortaleza', uf: 'CE' });
    esperarErro(await request(app()).get('/unidades/999'), 404, 'UNIDADE_NAO_ENCONTRADA');
  });

  it('cardápio da unidade mostra disponibilidade pelo estoque local e filtra por categoria', async () => {
    const res = await request(app()).get(`/unidades/${RECIFE}/cardapio`);
    expect(res.status).toBe(200);
    const bolo = res.body.itens.find((i: { id: number }) => i.id === 8);
    expect(bolo).toMatchObject({ nome: 'Bolo de Rolo (fatia)', disponivel: false });
    expect(res.body.itens.every((i: { ativo: boolean }) => i.ativo)).toBe(true);

    const bebidas = await request(app()).get(`/unidades/${RECIFE}/cardapio?categoria=bebidas`);
    expect(bebidas.body.itens.length).toBeGreaterThan(0);
    expect(bebidas.body.itens.every((i: { categoria: string }) => i.categoria === 'BEBIDAS')).toBe(true);

    esperarErro(await request(app()).get(`/unidades/${NATAL_INATIVA}/cardapio`), 404, 'UNIDADE_NAO_ENCONTRADA');
  });

  it('admin cria e atualiza unidade; nome duplicado -> 409; UF inválida -> 422', async () => {
    const admin = await como('admin');
    const nome = `Raízes do Nordeste - Teste ${sufixo()}`;
    const criada = await admin.post('/unidades').send({ nome, cidade: 'João Pessoa', uf: 'pb', endereco: 'Av. Epitácio Pessoa, 10' });
    expect(criada.status).toBe(201);
    expect(criada.body).toMatchObject({ nome, uf: 'PB', ativa: true, matriz: false });

    esperarErro(await admin.post('/unidades').send({ nome, cidade: 'Cidade', uf: 'PB', endereco: 'Rua Qualquer, 1' }), 409, 'UNIDADE_JA_EXISTE');
    esperarErro(await admin.post('/unidades').send({ nome: `Outra ${sufixo()}`, cidade: 'Cidade', uf: 'P1', endereco: 'Rua Qualquer, 1' }), 422);

    const desativada = await admin.patch(`/unidades/${criada.body.id}`).send({ ativa: false });
    expect(desativada.status).toBe(200);
    expect(desativada.body.ativa).toBe(false);

    esperarErro(await admin.patch(`/unidades/${criada.body.id}`).send({ nome: 'Raízes do Nordeste - Fortaleza' }), 409, 'UNIDADE_JA_EXISTE');
    esperarErro(await (await como('gerenteRecife')).post('/unidades').send({ nome: `G ${sufixo()}`, cidade: 'Cidade', uf: 'PE', endereco: 'Rua Qualquer, 1' }), 403);
  });
});

describe('Catálogo: produtos', () => {
  it('lista produtos ativos, busca por nome e inclui inativos sob demanda', async () => {
    const ativos = await request(app()).get('/produtos?limit=100');
    expect(ativos.body.data.map((p: { id: number }) => p.id)).not.toContain(10);
    const todos = await request(app()).get('/produtos?limit=100&incluirInativos=true');
    expect(todos.body.data.map((p: { id: number }) => p.id)).toContain(10);
    const busca = await request(app()).get('/produtos?busca=Tapioca');
    expect(busca.body.data.length).toBe(2);
    esperarErro(await request(app()).get('/produtos/9999'), 404, 'PRODUTO_NAO_ENCONTRADO');
  });

  it('admin cria, atualiza e inativa produto (exclusão lógica)', async () => {
    const admin = await como('admin');
    const nome = `Cartola ${sufixo()}`;
    const criado = await admin.post('/produtos').send({ nome, descricao: 'Banana com queijo', categoria: 'sobremesas', preco: 16.5 });
    expect(criado.status).toBe(201);
    expect(criado.body).toMatchObject({ nome, categoria: 'SOBREMESAS', preco: 16.5, ativo: true });
    const id = criado.body.id as number;

    esperarErro(await admin.post('/produtos').send({ nome, categoria: 'SOBREMESAS', preco: 10 }), 409, 'PRODUTO_JA_EXISTE');
    esperarErro(await admin.post('/produtos').send({ nome: `X ${sufixo()}`, categoria: 'SOBREMESAS', preco: 10.555 }), 422);
    esperarErro(await admin.post('/produtos').send({ nome: `X ${sufixo()}`, categoria: 'SOBREMESAS', preco: -1 }), 422);

    const atualizado = await admin.patch(`/produtos/${id}`).send({ preco: 17.9 });
    expect(atualizado.status).toBe(200);
    expect(atualizado.body.preco).toBe(17.9);
    esperarErro(await admin.patch(`/produtos/${id}`).send({ nome: 'Acarajé Completo' }), 409, 'PRODUTO_JA_EXISTE');

    expect((await admin.delete(`/produtos/${id}`)).status).toBe(204);
    expect((await request(app()).get(`/produtos/${id}`)).body.ativo).toBe(false);

    const trilha = await admin.get(`/auditoria?entidade=Produto&entidadeId=${id}`);
    expect(trilha.body.data.map((a: { acao: string }) => a.acao).sort()).toEqual(['PRODUTO_ATUALIZADO', 'PRODUTO_CRIADO', 'PRODUTO_INATIVADO']);
  });
});

describe('Catálogo: promoções', () => {
  it('lista promoções vigentes (expirada não aparece) e filtra por canal', async () => {
    const vigentes = await request(app()).get('/promocoes?limit=100');
    const codigos = vigentes.body.data.map((p: { codigo: string }) => p.codigo);
    expect(codigos).toEqual(expect.arrayContaining(['BEMVINDO10', 'TOTEM5']));
    expect(codigos).not.toContain('SAOJOAO2025');

    const app_ = await request(app()).get(`/promocoes?canalPedido=APP&unidadeId=${RECIFE}&limit=100`);
    expect(app_.body.data.map((p: { codigo: string }) => p.codigo)).not.toContain('TOTEM5');
  });

  it('gerente cria promoção sempre vinculada à própria unidade; regras de validação', async () => {
    const gerente = await como('gerenteRecife');
    const codigo = `rec${sufixo()}`;
    const base = { descricao: 'Promo de teste', tipoDesconto: 'PERCENTUAL', valor: 15, inicio: '2026-01-01T00:00:00Z', fim: '2027-12-31T00:00:00Z' };

    const criada = await gerente.post('/promocoes').send({ ...base, codigo });
    expect(criada.status).toBe(201);
    expect(criada.body).toMatchObject({ codigo: codigo.toUpperCase(), unidadeId: RECIFE, valorMinimoPedido: 0 });

    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo }), 409, 'PROMOCAO_JA_EXISTE');
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, unidadeId: FORTALEZA }), 403, 'ACESSO_NEGADO');
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, inicio: null }), 422);
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, inicio: '01/06/2026' }), 422);
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, valor: 0.005 }), 422);
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, valor: 1e308 }), 422);
    esperarErro(await (await como('admin')).post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, unidadeId: 4 }), 404, 'UNIDADE_NAO_ENCONTRADA');
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, valor: 120 }), 422);
    esperarErro(await gerente.post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, fim: '2025-01-01T00:00:00Z' }), 422);
    esperarErro(await (await como('admin')).post('/promocoes').send({ ...base, codigo: `x${sufixo()}`, unidadeId: 999 }), 404, 'UNIDADE_NAO_ENCONTRADA');
    esperarErro(await (await como('cliente')).post('/promocoes').send({ ...base, codigo: `x${sufixo()}` }), 403);
  });
});

describe('Usuários: cadastro, perfil e funcionários', () => {
  it('registro de cliente: 201; e-mail duplicado -> 409; senha fraca -> 422', async () => {
    const email = emailUnico('registro');
    const ok = await request(app()).post('/auth/registro').send({ nome: 'Novo Cliente', email, senha: 'Senha@123', telefone: '81912345678' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ email, perfil: 'CLIENTE', saldoPontos: 0, consentimentoFidelidade: false });

    esperarErro(await request(app()).post('/auth/registro').send({ nome: 'Outro', email: email.toUpperCase(), senha: 'Senha@123' }), 409, 'EMAIL_JA_CADASTRADO');
    const fraca = await request(app()).post('/auth/registro').send({ nome: 'Fraca', email: emailUnico('fraca'), senha: 'abcdefgh' });
    esperarErro(fraca, 422);
    expect(fraca.body.details[0].field).toBe('senha');
  });

  it('PATCH /usuarios/me corrige dados; troca de senha exige a senha atual e encerra sessões', async () => {
    const email = emailUnico('perfil');
    await request(app()).post('/auth/registro').send({ nome: 'Perfil Teste', email, senha: 'Senha@123' });
    const sessao = await login(email);
    const eu = await como({ token: sessao.accessToken });

    const nome = await eu.patch('/usuarios/me').send({ nome: 'Perfil Corrigido', telefone: '85912345678' });
    expect(nome.status).toBe(200);
    expect(nome.body).toMatchObject({ nome: 'Perfil Corrigido', telefone: '85912345678' });

    esperarErro(await eu.patch('/usuarios/me').send({}), 422);
    esperarErro(await eu.patch('/usuarios/me').send({ senhaAtual: 'Errada123', novaSenha: 'NovaSenha1' }), 422, 'SENHA_ATUAL_INCORRETA');

    expect((await eu.patch('/usuarios/me').send({ senhaAtual: 'Senha@123', novaSenha: 'NovaSenha1' })).status).toBe(200);
    esperarErro(await request(app()).post('/auth/refresh').send({ refreshToken: sessao.refreshToken }), 401, 'REFRESH_TOKEN_INVALIDO');
    await login(email, 'NovaSenha1');
    esperarErro(await request(app()).post('/auth/login').send({ email, senha: 'Senha@123' }), 401, 'CREDENCIAIS_INVALIDAS');

    const consent = await eu.get('/usuarios/me/consentimentos');
    expect(consent.body).toMatchObject({ fidelidade: { concedido: false }, marketing: { concedido: false } });
  });

  it('admin cadastra funcionário com lotação; sem unidade -> 422; unidade inexistente -> 404', async () => {
    const admin = await como('admin');
    const email = emailUnico('cozinha');
    const criado = await admin.post('/usuarios').send({ nome: 'Cozinheiro Novo', email, senha: 'Senha@123', perfil: 'COZINHA', unidadeId: FORTALEZA });
    expect(criado.status).toBe(201);
    expect(criado.body).toMatchObject({ perfil: 'COZINHA', unidadeId: FORTALEZA });
    expect((await login(email)).usuario).toMatchObject({ perfil: 'COZINHA', unidadeId: FORTALEZA });

    esperarErro(await admin.post('/usuarios').send({ nome: 'Sem Lotação', email: emailUnico('sl'), senha: 'Senha@123', perfil: 'ATENDENTE' }), 422);
    esperarErro(await admin.post('/usuarios').send({ nome: 'Lotação X', email: emailUnico('lx'), senha: 'Senha@123', perfil: 'GERENTE', unidadeId: 999 }), 404, 'UNIDADE_NAO_ENCONTRADA');
    esperarErro(await admin.post('/usuarios').send({ nome: 'Duplicado', email, senha: 'Senha@123', perfil: 'ADMIN' }), 409, 'EMAIL_JA_CADASTRADO');
    esperarErro(await admin.get('/usuarios/9999'), 404, 'USUARIO_NAO_ENCONTRADO');

    const filtrados = await admin.get('/usuarios?perfil=GERENTE&limit=100');
    expect(filtrados.body.data.every((u: { perfil: string }) => u.perfil === 'GERENTE')).toBe(true);
  });
});
