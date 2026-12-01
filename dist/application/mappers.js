"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PEDIDO_INCLUDE = void 0;
exports.usuarioPublico = usuarioPublico;
exports.usuarioMascarado = usuarioMascarado;
exports.unidadeDto = unidadeDto;
exports.produtoDto = produtoDto;
exports.promocaoDto = promocaoDto;
exports.pedidoDto = pedidoDto;
exports.historicoDto = historicoDto;
exports.pagamentoDto = pagamentoDto;
const lgpd_1 = require("../domain/usuario/lgpd");
/**
 * Mapeadores entidade -> DTO de resposta. Centralizar aqui garante que campos
 * sensíveis (senhaHash, payloads internos, chaves de idempotência) nunca saiam na API.
 */
const num = (d) => (d == null ? 0 : Number(d.toString()));
function usuarioPublico(u) {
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
function usuarioMascarado(u) {
    return {
        id: u.id,
        nome: u.nome,
        email: (0, lgpd_1.mascararEmail)(u.email),
        telefone: (0, lgpd_1.mascararTelefone)(u.telefone),
        perfil: u.perfil,
        unidadeId: u.unidadeId,
        ativo: u.ativo,
        createdAt: u.createdAt,
    };
}
function unidadeDto(u) {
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
function produtoDto(p) {
    return {
        id: p.id,
        nome: p.nome,
        descricao: p.descricao,
        categoria: p.categoria,
        preco: num(p.preco),
        ativo: p.ativo,
    };
}
function promocaoDto(p) {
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
function pedidoDto(p) {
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
function historicoDto(h) {
    return {
        id: h.id,
        statusAnterior: h.statusAnterior,
        statusNovo: h.statusNovo,
        motivo: h.motivo,
        usuarioId: h.usuarioId,
        createdAt: h.createdAt,
    };
}
function pagamentoDto(p) {
    return {
        id: p.id,
        pedidoId: p.pedidoId,
        valor: num(p.valor),
        formaPagamento: p.formaPagamento,
        status: p.status,
        provedor: p.provedor,
        transacaoExternaId: p.transacaoExternaId,
        motivoRecusa: p.motivoRecusa,
        gateway: p.payloadRetorno ? JSON.parse(p.payloadRetorno) : null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
    };
}
exports.PEDIDO_INCLUDE = { itens: { include: { produto: true } }, unidade: true, promocao: true };
//# sourceMappingURL=mappers.js.map