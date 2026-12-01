import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, esperarErro, login, SENHA, USUARIOS } from '../helpers';

describe('Auth: login, refresh com rotação e logout', () => {
  it('login válido devolve accessToken, refreshToken e dados mínimos do usuário', async () => {
    const res = await request(app()).post('/auth/login').send({ email: USUARIOS.cliente.email, senha: SENHA });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 3600, usuario: { id: 6, perfil: 'CLIENTE', unidadeId: null } });
    expect(res.body.accessToken.split('.')).toHaveLength(3);
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.body.refreshToken.length).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(res.body)).not.toContain('senhaHash');
  });

  it('e-mail é case-insensitive', async () => {
    const res = await request(app()).post('/auth/login').send({ email: 'ADMIN@Raizes.com', senha: SENHA });
    expect(res.status).toBe(200);
    expect(res.body.usuario.perfil).toBe('ADMIN');
  });

  it('senha errada -> 401 CREDENCIAIS_INVALIDAS', async () => {
    const res = await request(app()).post('/auth/login').send({ email: USUARIOS.cliente.email, senha: 'SenhaErrada1' });
    esperarErro(res, 401, 'CREDENCIAIS_INVALIDAS');
  });

  it('e-mail inexistente -> mesma resposta genérica 401 CREDENCIAIS_INVALIDAS', async () => {
    const res = await request(app()).post('/auth/login').send({ email: 'ninguem@raizes.com', senha: SENHA });
    esperarErro(res, 401, 'CREDENCIAIS_INVALIDAS');
    expect(res.body.message).toBe('E-mail ou senha inválidos.');
  });

  it('refresh rotaciona o token; reutilizar o refresh antigo -> 401 e revoga a sessão', async () => {
    const sessao = await login(USUARIOS.atendenteRecife.email);

    const r1 = await request(app()).post('/auth/refresh').send({ refreshToken: sessao.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTruthy();
    expect(r1.body.refreshToken).not.toBe(sessao.refreshToken);

    // O novo access token funciona
    const me = await request(app()).get('/usuarios/me').set('Authorization', `Bearer ${r1.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(USUARIOS.atendenteRecife.id);

    // Reuso do refresh já rotacionado
    const reuso = await request(app()).post('/auth/refresh').send({ refreshToken: sessao.refreshToken });
    esperarErro(reuso, 401, 'REFRESH_TOKEN_INVALIDO');

    // Detecção de reuso encerra todas as sessões: o refresh novo também deixa de valer
    const novo = await request(app()).post('/auth/refresh').send({ refreshToken: r1.body.refreshToken });
    esperarErro(novo, 401, 'REFRESH_TOKEN_INVALIDO');
  });

  it('refresh inexistente -> 401', async () => {
    const res = await request(app()).post('/auth/refresh').send({ refreshToken: 'x'.repeat(40) });
    esperarErro(res, 401, 'REFRESH_TOKEN_INVALIDO');
  });

  it('logout revoga o refresh token (204) e ele não pode mais ser usado', async () => {
    const sessao = await login(USUARIOS.cozinhaRecife.email);
    const out = await request(app())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${sessao.accessToken}`)
      .send({ refreshToken: sessao.refreshToken });
    expect(out.status).toBe(204);

    const res = await request(app()).post('/auth/refresh').send({ refreshToken: sessao.refreshToken });
    esperarErro(res, 401, 'REFRESH_TOKEN_INVALIDO');
  });

  it('logout exige autenticação', async () => {
    const res = await request(app()).post('/auth/logout').send({ refreshToken: 'x'.repeat(40) });
    esperarErro(res, 401, 'NAO_AUTENTICADO');
  });
});
