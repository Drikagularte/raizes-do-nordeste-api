import { env } from '../../config/env';
import { FIDELIDADE } from '../../domain/fidelidade/fidelidade';
import { ConflictError, UnauthorizedError } from '../../domain/shared/errors';
import { mascararEmail } from '../../domain/usuario/lgpd';
import { registrarAuditoria } from '../../infrastructure/audit/audit-logger';
import { prisma } from '../../infrastructure/database/prisma';
import { compararSenha, hashSenha, obterHashFicticio } from '../../infrastructure/security/password';
import { gerarAccessToken, gerarRefreshToken, sha256 } from '../../infrastructure/security/tokens';
import { type ContextoAnonimo, contextoAuditoria } from '../contexto';
import { usuarioPublico } from '../mappers';

export interface RegistroInput {
  nome: string;
  email: string;
  senha: string;
  telefone?: string;
  consentimentoFidelidade?: boolean;
  consentimentoMarketing?: boolean;
}

/** Caso de uso: cadastro de cliente, login, renovação e revogação de sessão. */
export const authService = {
  async registrar(input: RegistroInput, ctx: ContextoAnonimo) {
    const email = input.email.toLowerCase();
    if (await prisma.usuario.findUnique({ where: { email } })) {
      throw new ConflictError('EMAIL_JA_CADASTRADO', 'Já existe uma conta com este e-mail.', [
        { field: 'email', issue: 'E-mail já cadastrado.' },
      ]);
    }
    const senhaHash = await hashSenha(input.senha);
    const usuario = await prisma.$transaction(async (tx) => {
      const criado = await tx.usuario.create({
        data: {
          nome: input.nome,
          email,
          senhaHash,
          telefone: input.telefone ?? null,
          perfil: 'CLIENTE',
          consentimentoFidelidade: input.consentimentoFidelidade ?? false,
        },
      });
      // Registro explícito (e versionado) de cada consentimento, aceito ou não.
      await tx.consentimento.createMany({
        data: [
          { usuarioId: criado.id, tipo: 'FIDELIDADE', concedido: input.consentimentoFidelidade ?? false, versaoTermo: FIDELIDADE.VERSAO_TERMO, ip: ctx.ip ?? null },
          { usuarioId: criado.id, tipo: 'MARKETING', concedido: input.consentimentoMarketing ?? false, versaoTermo: 'marketing-v1.0', ip: ctx.ip ?? null },
        ],
      });
      await registrarAuditoria(
        { ...contextoAuditoria(ctx), usuarioId: criado.id, perfil: 'CLIENTE' },
        { acao: 'USUARIO_REGISTRADO', entidade: 'Usuario', entidadeId: criado.id },
        tx,
      );
      return criado;
    });
    return usuarioPublico(usuario);
  },

  async login(emailInformado: string, senha: string, ctx: ContextoAnonimo) {
    const email = emailInformado.toLowerCase();
    const usuario = await prisma.usuario.findUnique({ where: { email } });
    const senhaOk = await compararSenha(senha, usuario?.senhaHash ?? obterHashFicticio());

    if (!usuario || !usuario.ativo || !senhaOk) {
      await registrarAuditoria(contextoAuditoria(ctx), {
        acao: 'LOGIN_FALHA',
        entidade: 'Usuario',
        entidadeId: usuario?.id ?? null,
        detalhes: { email: mascararEmail(email) },
      });
      // Mensagem genérica: não revela se o e-mail existe.
      throw new UnauthorizedError('E-mail ou senha inválidos.', 'CREDENCIAIS_INVALIDAS');
    }

    const tokens = await emitirTokens(usuario.id, usuario.perfil, usuario.unidadeId);
    await registrarAuditoria(
      { ...contextoAuditoria(ctx), usuarioId: usuario.id, perfil: usuario.perfil },
      { acao: 'LOGIN_SUCESSO', entidade: 'Usuario', entidadeId: usuario.id },
    );
    return {
      ...tokens,
      usuario: { id: usuario.id, nome: usuario.nome, perfil: usuario.perfil, unidadeId: usuario.unidadeId },
    };
  },

  /** Rotação de refresh token: o token usado é revogado e um novo par é emitido. */
  async refresh(refreshToken: string) {
    const registro = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { usuario: true },
    });
    const invalido = () => new UnauthorizedError('Refresh token inválido ou expirado.', 'REFRESH_TOKEN_INVALIDO');
    if (!registro) throw invalido();
    if (registro.revokedAt) {
      // Reuso de token já revogado = possível roubo: encerra todas as sessões do usuário.
      await prisma.refreshToken.updateMany({ where: { usuarioId: registro.usuarioId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw invalido();
    }
    if (registro.expiresAt < new Date() || !registro.usuario.ativo) throw invalido();

    // Revogação condicional: só uma renovação concorrente com o mesmo token vence.
    const revogado = await prisma.refreshToken.updateMany({ where: { id: registro.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (revogado.count === 0) throw invalido();
    const { usuario } = registro;
    return emitirTokens(usuario.id, usuario.perfil, usuario.unidadeId);
  },

  async logout(refreshToken: string, usuarioId: number) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken), usuarioId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};

async function emitirTokens(usuarioId: number, perfil: Parameters<typeof gerarAccessToken>[0]['perfil'], unidadeId: number | null) {
  const accessToken = gerarAccessToken({ sub: usuarioId, perfil, unidadeId });
  const refreshToken = gerarRefreshToken();
  await prisma.refreshToken.create({
    data: {
      usuarioId,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return { accessToken, tokenType: 'Bearer' as const, expiresIn: env.JWT_EXPIRES_IN, refreshToken };
}
