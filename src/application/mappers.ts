import type {
  HistoricoStatusPedido,
  ItemPedido,
  Pagamento,
  Pedido,
  Produto,
  Promocao,
  Unidade,
  Usuario,
} from '@prisma/client';
import { mascararEmail, mascararTelefone } from '../domain/usuario/lgpd';

/**
 * Mapeadores entidade -> DTO de resposta. Centralizar aqui garante que campos
 * sensíveis (senhaHash, payloads internos, chaves de idempotência) nunca saiam na API.
 */
const num = (d: { toString(): string } | null | undefined): number => (d == null ? 0 : Number(d.toString()));

export function usuarioPublico(u: Usuario) {
  return {
    id: u.id,
    nome: u.nome,
    email: u.email,
    telefone: u.telefone,
    perfil: u.perfil,
    unidadeId: u.unidadeId,
    saldoPontos: u.saldoPontos,
    consentimentoFidelidade: u.consentimentoFidelidade,
    ativo: u.ativo,
    createdAt: u.createdAt,
  };
}

/** Versão minimizada para listagens administrativas (e-mail e telefone mascarados). */
export function usuarioMascarado(u: Usuario) {
  return {
    id: u.id,
    nome: u.nome,
    email: mascararEmail(u.email),
    telefone: mascararTelefone(u.telefone),
    perfil: u.perfil,
    unidadeId: u.unidadeId,
    ativo: u.ativo,
    createdAt: u.createdAt,
  };
}

export function unidadeDto(u: Unidade) {
  return {
    id: u.id,
    nome: u.nome,
    cidade: u.cidade,
    uf: u.uf,
    endereco: u.endereco,
    matriz: u.matriz,
    ativa: u.ativa,
  };
}

export function produtoDto(p: Produto) {
  return {
    id: p.id,
    nome: p.nome,
    descricao: p.descricao,
    categoria: p.categoria,
    preco: num(p.preco),
    ativo: p.ativo,
  };
}

export function promocaoDto(p: Promocao) {
  return {
    id: p.id,
    codigo: p.codigo,
    descricao: p.descricao,
    tipoDesconto: p.tipoDesconto,
    valor: num(p.valor),
    valorMinimoPedido: num(p.valorMinimoPedido),
    unidadeId: p.unidadeId,
    canalPedido: p.canalPedido,
    inicio: p.inicio,
    fim: p.fim,
    ativa: p.ativa,
  };
}

type PedidoCompleto = Pedido & {
  itens: (ItemPedido & { produto: Produto })[];
  unidade: Unidade;
  promocao: Promocao | null;
};

export function pedidoDto(p: PedidoCompleto) {
  return {
    id: p.id,
    status: p.status,
    canalPedido: p.canalPedido,
    unidade: { id: p.unidade.id, nome: p.unidade.nome },
    clienteId: p.clienteId,
    formaPagamento: p.formaPagamento,
    itens: p.itens.map((i) => ({
      produtoId: i.produtoId,
      nome: i.produto.nome,
      quantidade: i.quantidade,
      precoUnitario: num(i.precoUnitario),
      subtotal: num(i.subtotal),
    })),
    subtotal: num(p.subtotal),
    desconto: num(p.desconto),
    total: num(p.total),
    codigoPromocao: p.promocao?.codigo ?? null,
    pontosResgatados: p.pontosResgatados,
    pontosGerados: p.pontosGerados,
    observacao: p.observacao,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function historicoDto(h: HistoricoStatusPedido) {
  return {
    id: h.id,
    statusAnterior: h.statusAnterior,
    statusNovo: h.statusNovo,
    motivo: h.motivo,
    usuarioId: h.usuarioId,
    createdAt: h.createdAt,
  };
}

export function pagamentoDto(p: Pagamento) {
  return {
    id: p.id,
    pedidoId: p.pedidoId,
    valor: num(p.valor),
    formaPagamento: p.formaPagamento,
    status: p.status,
    provedor: p.provedor,
    transacaoExternaId: p.transacaoExternaId,
    motivoRecusa: p.motivoRecusa,
    gateway: p.payloadRetorno ? (JSON.parse(p.payloadRetorno) as Record<string, unknown>) : null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export const PEDIDO_INCLUDE = { itens: { include: { produto: true } }, unidade: true, promocao: true } as const;
