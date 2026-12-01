import crypto from 'node:crypto';
import { FIDELIDADE } from '../../domain/fidelidade/fidelidade';
import { type Perfil, PERFIS_FUNCIONARIO, type TipoConsentimento } from '../../domain/shared/enums';
import { ConflictError, NotFoundError, ValidationError } from '../../domain/shared/errors';
import { dadosAnonimizados } from '../../domain/usuario/lgpd';
import { registrarAuditoria } from '../../infrastructure/audit/audit-logger';
import { prisma } from '../../infrastructure/database/prisma';
import { compararSenha, hashSenha } from '../../infrastructure/security/password';
import { cancelarComCompensacao } from './pedido.service';
import { PEDIDO_INCLUDE } from '../mappers';
import { type Contexto, contextoAuditoria, type Paginacao, paginar, skipTake } from '../contexto';
import { usuarioMascarado, usuarioPublico } from '../mappers';

const VERSOES_TERMO: Record<TipoConsentimento, string> = {
  FIDELIDADE: FIDELIDADE.VERSAO_TERMO,
  MARKETING: 'marketing-v1.0',
};

async function buscarAtivo(id: number) {
  const usuario = await prisma.usuario.findUnique({ where: { id } });
  if (!usuario || !usuario.ativo) throw new NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
  return usuario;
}

async function consentimentosAtuais(usuarioId: number) {
  const registros = await prisma.consentimento.findMany({ where: { usuarioId }, orderBy: { id: 'desc' } });
  const atual = (tipo: TipoConsentimento) => {
    const r = registros.find((c) => c.tipo === tipo);
    return { concedido: r?.concedido ?? false, versaoTermo: r?.versaoTermo ?? VERSOES_TERMO[tipo], atualizadoEm: r?.createdAt ?? null };
  };
  return { fidelidade: atual('FIDELIDADE'), marketing: atual('MARKETING') };
}

export const usuarioService = {
  async me(id: number) {
    return usuarioPublico(await buscarAtivo(id));
  },

  async atualizarMe(id: number, input: { nome?: string; telefone?: string | null; senhaAtual?: string; novaSenha?: string }, ctx: Contexto) {
    const usuario = await buscarAtivo(id);
    const data: { nome?: string; telefone?: string | null; senhaHash?: string } = {};
    if (input.nome !== undefined) data.nome = input.nome;
    if (input.telefone !== undefined) data.telefone = input.telefone;
    if (input.novaSenha) {
      if (!input.senhaAtual || !(await compararSenha(input.senhaAtual, usuario.senhaHash))) {
        throw new ValidationError('Senha atual incorreta.', [{ field: 'senhaAtual', issue: 'Informe a senha atual correta para trocar a senha.' }], 'SENHA_ATUAL_INCORRETA');
      }
      data.senhaHash = await hashSenha(input.novaSenha);
    }
    const atualizado = await prisma.$transaction(async (tx) => {
      const u = await tx.usuario.update({ where: { id }, data });
      if (data.senhaHash) {
        // Troca de senha encerra as sessões abertas (refresh tokens).
        await tx.refreshToken.updateMany({ where: { usuarioId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await registrarAuditoria(
        contextoAuditoria(ctx),
        { acao: 'USUARIO_ATUALIZADO', entidade: 'Usuario', entidadeId: id, detalhes: { campos: Object.keys(data).map((c) => (c === 'senhaHash' ? 'senha' : c)) } },
        tx,
      );
      return u;
    });
    return usuarioPublico(atualizado);
  },

  async consentimentos(id: number) {
    await buscarAtivo(id);
    return consentimentosAtuais(id);
  },

  async atualizarConsentimentos(id: number, input: { fidelidade?: boolean; marketing?: boolean }, ctx: Contexto) {
    await buscarAtivo(id);
    await prisma.$transaction(async (tx) => {
      const mudancas: { tipo: TipoConsentimento; concedido: boolean }[] = [];
      if (input.fidelidade !== undefined) mudancas.push({ tipo: 'FIDELIDADE', concedido: input.fidelidade });
      if (input.marketing !== undefined) mudancas.push({ tipo: 'MARKETING', concedido: input.marketing });
      for (const m of mudancas) {
        await tx.consentimento.create({
          data: { usuarioId: id, tipo: m.tipo, concedido: m.concedido, versaoTermo: VERSOES_TERMO[m.tipo], ip: ctx.ip ?? null },
        });
      }
      if (input.fidelidade !== undefined) {
        await tx.usuario.update({ where: { id }, data: { consentimentoFidelidade: input.fidelidade } });
      }
      await registrarAuditoria(contextoAuditoria(ctx), { acao: 'CONSENTIMENTO_ALTERADO', entidade: 'Usuario', entidadeId: id, detalhes: { ...input } }, tx);
    });
    return consentimentosAtuais(id);
  },

  /** LGPD art. 18, II e V: acesso e portabilidade dos dados do titular. */
  async exportarDados(id: number, ctx: Contexto) {
    const usuario = await buscarAtivo(id);
    const [consentimentos, pedidos, transacoes] = await Promise.all([
      prisma.consentimento.findMany({ where: { usuarioId: id }, orderBy: { id: 'asc' } }),
      prisma.pedido.findMany({
        where: { clienteId: id },
        orderBy: { id: 'asc' },
        select: { id: true, unidadeId: true, canalPedido: true, status: true, total: true, createdAt: true },
      }),
      prisma.transacaoFidelidade.findMany({ where: { usuarioId: id }, orderBy: { id: 'asc' } }),
    ]);
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'DADOS_EXPORTADOS', entidade: 'Usuario', entidadeId: id });
    return {
      geradoEm: new Date().toISOString(),
      titular: usuarioPublico(usuario),
      consentimentos: consentimentos.map((c) => ({ tipo: c.tipo, concedido: c.concedido, versaoTermo: c.versaoTermo, data: c.createdAt })),
      pedidos: pedidos.map((p) => ({ ...p, total: Number(p.total) })),
      fidelidade: transacoes.map((t) => ({ tipo: t.tipo, pontos: t.pontos, descricao: t.descricao, data: t.createdAt })),
    };
  },

  /**
   * LGPD art. 18, IV/VI: eliminação via anonimização. Os pedidos são mantidos
   * (obrigação legal/fiscal), mas deixam de identificar o titular.
   */
  async anonimizar(id: number, ctx: Contexto) {
    await buscarAtivo(id);
    const emAndamento = await prisma.pedido.count({ where: { clienteId: id, status: { in: ['PAGO', 'EM_PREPARO', 'PRONTO'] } } });
    if (emAndamento > 0) {
      throw new ConflictError('PEDIDOS_EM_ANDAMENTO', 'Existem pedidos pagos em andamento. Tente novamente após a entrega.');
    }
    const pagamentoPendente = await prisma.pagamento.count({ where: { status: 'PENDENTE', pedido: { clienteId: id } } });
    if (pagamentoPendente > 0) {
      throw new ConflictError('PAGAMENTO_EM_PROCESSAMENTO', 'Há um pagamento aguardando confirmação do provedor. Tente novamente em alguns minutos.');
    }
    // Pedidos ainda não pagos são cancelados antes (devolve estoque e pontos), para que nada
    // seja cobrado depois de a conta deixar de identificar o titular.
    const naoPagos = await prisma.pedido.findMany({ where: { clienteId: id, status: { in: ['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO'] } }, include: PEDIDO_INCLUDE });
    for (const pedido of naoPagos) {
      await cancelarComCompensacao(pedido, 'Cancelado pela exclusão da conta do titular (LGPD).', id, contextoAuditoria(ctx));
    }
    const senhaAleatoria = await hashSenha(crypto.randomBytes(32).toString('hex'));
    await prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: {
          ...dadosAnonimizados(id),
          senhaHash: senhaAleatoria,
          ativo: false,
          anonimizadoEm: new Date(),
          consentimentoFidelidade: false,
          saldoPontos: 0,
        },
      });
      await tx.refreshToken.updateMany({ where: { usuarioId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.consentimento.createMany({
        data: (['FIDELIDADE', 'MARKETING'] as const).map((tipo) => ({ usuarioId: id, tipo, concedido: false, versaoTermo: VERSOES_TERMO[tipo], ip: ctx.ip ?? null })),
      });
      await registrarAuditoria(contextoAuditoria(ctx), { acao: 'USUARIO_ANONIMIZADO', entidade: 'Usuario', entidadeId: id }, tx);
    });
  },

  async listar(filtros: Paginacao & { perfil?: Perfil }) {
    const where = filtros.perfil ? { perfil: filtros.perfil } : {};
    const [itens, total] = await Promise.all([
      prisma.usuario.findMany({ where, orderBy: { id: 'asc' }, ...skipTake(filtros) }),
      prisma.usuario.count({ where }),
    ]);
    return paginar(itens.map(usuarioMascarado), total, filtros);
  },

  /** Acesso a dados pessoais completos por funcionário: sempre auditado. */
  async obterPorId(id: number, ctx: Contexto) {
    // Leitura e registro na mesma transação: se a auditoria falhar, os dados não são entregues.
    const usuario = await prisma.$transaction(async (tx) => {
      const u = await tx.usuario.findUnique({ where: { id } });
      if (!u) throw new NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
      await registrarAuditoria(
        contextoAuditoria(ctx),
        { acao: 'DADOS_PESSOAIS_ACESSADOS', entidade: 'Usuario', entidadeId: id, detalhes: { finalidade: 'atendimento/suporte' } },
        tx,
      );
      return u;
    });
    return usuarioPublico(usuario);
  },

  async criarFuncionario(input: { nome: string; email: string; senha: string; telefone?: string; perfil: Perfil; unidadeId?: number | null }, ctx: Contexto) {
    const email = input.email.toLowerCase();
    if (PERFIS_FUNCIONARIO.includes(input.perfil) && !input.unidadeId) {
      throw new ValidationError('Funcionário de unidade precisa de lotação.', [{ field: 'unidadeId', issue: `Obrigatório para o perfil ${input.perfil}.` }]);
    }
    if (input.unidadeId && !(await prisma.unidade.findUnique({ where: { id: input.unidadeId } }))) {
      throw new NotFoundError('UNIDADE_NAO_ENCONTRADA', 'Unidade não encontrada.', [{ field: 'unidadeId', issue: 'Inexistente.' }]);
    }
    if (await prisma.usuario.findUnique({ where: { email } })) {
      throw new ConflictError('EMAIL_JA_CADASTRADO', 'Já existe uma conta com este e-mail.', [{ field: 'email', issue: 'E-mail já cadastrado.' }]);
    }
    const usuario = await prisma.usuario.create({
      data: {
        nome: input.nome,
        email,
        senhaHash: await hashSenha(input.senha),
        telefone: input.telefone ?? null,
        perfil: input.perfil,
        unidadeId: PERFIS_FUNCIONARIO.includes(input.perfil) ? input.unidadeId : (input.unidadeId ?? null),
      },
    });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'USUARIO_CRIADO', entidade: 'Usuario', entidadeId: usuario.id, detalhes: { perfil: usuario.perfil, unidadeId: usuario.unidadeId } });
    return usuarioPublico(usuario);
  },
};
