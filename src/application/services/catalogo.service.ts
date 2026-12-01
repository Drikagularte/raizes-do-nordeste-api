import type { CanalPedido, TipoDesconto } from '../../domain/shared/enums';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../domain/shared/errors';
import { registrarAuditoria } from '../../infrastructure/audit/audit-logger';
import { prisma } from '../../infrastructure/database/prisma';
import { type Contexto, contextoAuditoria, type Paginacao, paginar, skipTake } from '../contexto';
import { produtoDto, promocaoDto, unidadeDto } from '../mappers';

/** Casos de uso de catálogo: unidades da rede, produtos, cardápio por unidade e promoções. */

export async function buscarUnidade(id: number, exigirAtiva = false) {
  const unidade = await prisma.unidade.findUnique({ where: { id } });
  if (!unidade || (exigirAtiva && !unidade.ativa)) {
    throw new NotFoundError('UNIDADE_NAO_ENCONTRADA', 'Unidade não encontrada.', [{ field: 'unidadeId', issue: `Unidade ${id} inexistente ou inativa.` }]);
  }
  return unidade;
}

async function buscarProduto(id: number) {
  const produto = await prisma.produto.findUnique({ where: { id } });
  if (!produto) throw new NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.');
  return produto;
}

export const unidadeService = {
  async listar(filtros: Paginacao & { uf?: string; incluirInativas?: boolean }) {
    const where = { ...(filtros.uf ? { uf: filtros.uf.toUpperCase() } : {}), ...(filtros.incluirInativas ? {} : { ativa: true }) };
    const [itens, total] = await Promise.all([
      prisma.unidade.findMany({ where, orderBy: [{ matriz: 'desc' }, { id: 'asc' }], ...skipTake(filtros) }),
      prisma.unidade.count({ where }),
    ]);
    return paginar(itens.map(unidadeDto), total, filtros);
  },

  async obter(id: number) {
    return unidadeDto(await buscarUnidade(id));
  },

  async criar(input: { nome: string; cidade: string; uf: string; endereco: string; matriz?: boolean }, ctx: Contexto) {
    if (await prisma.unidade.findUnique({ where: { nome: input.nome } })) {
      throw new ConflictError('UNIDADE_JA_EXISTE', 'Já existe uma unidade com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
    }
    const unidade = await prisma.unidade.create({ data: { ...input, uf: input.uf.toUpperCase() } });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'UNIDADE_CRIADA', entidade: 'Unidade', entidadeId: unidade.id });
    return unidadeDto(unidade);
  },

  async atualizar(id: number, input: Partial<{ nome: string; cidade: string; uf: string; endereco: string; ativa: boolean }>, ctx: Contexto) {
    await buscarUnidade(id);
    if (input.nome) {
      const outra = await prisma.unidade.findUnique({ where: { nome: input.nome } });
      if (outra && outra.id !== id) throw new ConflictError('UNIDADE_JA_EXISTE', 'Já existe uma unidade com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
    }
    const unidade = await prisma.unidade.update({ where: { id }, data: { ...input, ...(input.uf ? { uf: input.uf.toUpperCase() } : {}) } });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'UNIDADE_ATUALIZADA', entidade: 'Unidade', entidadeId: id, detalhes: { campos: Object.keys(input) } });
    return unidadeDto(unidade);
  },

  /** Cardápio da unidade: produtos ativos vinculados ao estoque da unidade, com disponibilidade. */
  async cardapio(unidadeId: number, categoria?: string) {
    const unidade = await buscarUnidade(unidadeId, true);
    const estoques = await prisma.estoque.findMany({
      where: { unidadeId, noCardapio: true, produto: { ativo: true, ...(categoria ? { categoria } : {}) } },
      include: { produto: true },
      orderBy: [{ produto: { categoria: 'asc' } }, { produto: { nome: 'asc' } }],
    });
    return {
      unidade: { id: unidade.id, nome: unidade.nome },
      itens: estoques.map((e) => ({ ...produtoDto(e.produto), disponivel: e.quantidade > 0 })),
    };
  },
};

export const produtoService = {
  async listar(filtros: Paginacao & { categoria?: string; busca?: string; incluirInativos?: boolean }) {
    const where = {
      ...(filtros.incluirInativos ? {} : { ativo: true }),
      ...(filtros.categoria ? { categoria: filtros.categoria } : {}),
      ...(filtros.busca ? { nome: { contains: filtros.busca } } : {}),
    };
    const [itens, total] = await Promise.all([
      prisma.produto.findMany({ where, orderBy: { id: 'asc' }, ...skipTake(filtros) }),
      prisma.produto.count({ where }),
    ]);
    return paginar(itens.map(produtoDto), total, filtros);
  },

  async obter(id: number) {
    return produtoDto(await buscarProduto(id));
  },

  async criar(input: { nome: string; descricao?: string; categoria: string; preco: number }, ctx: Contexto) {
    if (await prisma.produto.findUnique({ where: { nome: input.nome } })) {
      throw new ConflictError('PRODUTO_JA_EXISTE', 'Já existe um produto com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
    }
    const produto = await prisma.produto.create({ data: input });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'PRODUTO_CRIADO', entidade: 'Produto', entidadeId: produto.id, detalhes: { nome: produto.nome, preco: input.preco } });
    return produtoDto(produto);
  },

  async atualizar(id: number, input: Partial<{ nome: string; descricao: string | null; categoria: string; preco: number; ativo: boolean }>, ctx: Contexto) {
    const anterior = await buscarProduto(id);
    if (input.nome && input.nome !== anterior.nome && (await prisma.produto.findUnique({ where: { nome: input.nome } }))) {
      throw new ConflictError('PRODUTO_JA_EXISTE', 'Já existe um produto com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
    }
    const produto = await prisma.produto.update({ where: { id }, data: input });
    await registrarAuditoria(contextoAuditoria(ctx), {
      acao: 'PRODUTO_ATUALIZADO',
      entidade: 'Produto',
      entidadeId: id,
      detalhes: { campos: Object.keys(input), ...(input.preco !== undefined ? { precoAnterior: Number(anterior.preco), precoNovo: input.preco } : {}) },
    });
    return produtoDto(produto);
  },

  /** Exclusão lógica: preserva o histórico de pedidos que referenciam o produto. */
  async inativar(id: number, ctx: Contexto) {
    await buscarProduto(id);
    await prisma.produto.update({ where: { id }, data: { ativo: false } });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'PRODUTO_INATIVADO', entidade: 'Produto', entidadeId: id });
  },
};

export interface PromocaoInput {
  codigo: string;
  descricao: string;
  tipoDesconto: TipoDesconto;
  valor: number;
  valorMinimoPedido?: number;
  unidadeId?: number | null;
  canalPedido?: CanalPedido | null;
  inicio: Date;
  fim: Date;
}

export const promocaoService = {
  async listarVigentes(filtros: Paginacao & { unidadeId?: number; canalPedido?: CanalPedido }) {
    const agora = new Date();
    const where = {
      ativa: true,
      inicio: { lte: agora },
      fim: { gte: agora },
      ...(filtros.unidadeId ? { OR: [{ unidadeId: null }, { unidadeId: filtros.unidadeId }] } : {}),
      ...(filtros.canalPedido ? { AND: [{ OR: [{ canalPedido: null }, { canalPedido: filtros.canalPedido }] }] } : {}),
    };
    const [itens, total] = await Promise.all([
      prisma.promocao.findMany({ where, orderBy: { id: 'asc' }, ...skipTake(filtros) }),
      prisma.promocao.count({ where }),
    ]);
    return paginar(itens.map(promocaoDto), total, filtros);
  },

  async criar(input: PromocaoInput, ctx: Contexto) {
    const codigo = input.codigo.toUpperCase();
    if (input.fim <= input.inicio) throw new ValidationError('Período inválido.', [{ field: 'fim', issue: 'Deve ser posterior a inicio.' }]);
    if (input.tipoDesconto === 'PERCENTUAL' && input.valor > 100) {
      throw new ValidationError('Percentual inválido.', [{ field: 'valor', issue: 'Percentual deve estar entre 0 e 100.' }]);
    }
    // Gerente só cria promoção para a própria unidade.
    let unidadeId = input.unidadeId ?? null;
    if (ctx.usuario.perfil === 'GERENTE') {
      if (unidadeId !== null && unidadeId !== ctx.usuario.unidadeId) {
        throw new ForbiddenError('Gerente só cria promoções para a própria unidade.');
      }
      unidadeId = ctx.usuario.unidadeId;
    }
    if (unidadeId !== null) await buscarUnidade(unidadeId, true);
    if (await prisma.promocao.findUnique({ where: { codigo } })) {
      throw new ConflictError('PROMOCAO_JA_EXISTE', 'Já existe uma promoção com este código.', [{ field: 'codigo', issue: 'Código em uso.' }]);
    }
    const promocao = await prisma.promocao.create({
      data: {
        codigo,
        descricao: input.descricao,
        tipoDesconto: input.tipoDesconto,
        valor: input.valor,
        valorMinimoPedido: input.valorMinimoPedido ?? 0,
        unidadeId,
        canalPedido: input.canalPedido ?? null,
        inicio: input.inicio,
        fim: input.fim,
      },
    });
    await registrarAuditoria(contextoAuditoria(ctx), { acao: 'PROMOCAO_CRIADA', entidade: 'Promocao', entidadeId: promocao.id, detalhes: { codigo } });
    return promocaoDto(promocao);
  },
};
