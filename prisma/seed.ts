/**
 * Seed de demonstração/correção. Recria um cenário conhecido (IDs previsíveis) para
 * que a coleção Postman e os testes automatizados sejam reproduzíveis.
 * Pode ser executado várias vezes: limpa os dados antes de inserir.
 * Senha de todos os usuários: Senha@123
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const SENHA_PADRAO = 'Senha@123';

async function limpar() {
  // Ordem respeita as chaves estrangeiras.
  await prisma.auditLog.deleteMany();
  await prisma.transacaoFidelidade.deleteMany();
  await prisma.pagamento.deleteMany();
  await prisma.historicoStatusPedido.deleteMany();
  await prisma.movimentacaoEstoque.deleteMany();
  await prisma.itemPedido.deleteMany();
  await prisma.pedido.deleteMany();
  await prisma.promocao.deleteMany();
  await prisma.estoque.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.consentimento.deleteMany();
  await prisma.usuario.deleteMany();
  await prisma.produto.deleteMany();
  await prisma.unidade.deleteMany();
  // Reinicia os contadores de ID (SQLite) para manter IDs previsíveis.
  await prisma.$executeRawUnsafe('DELETE FROM sqlite_sequence');
}

async function main() {
  await limpar();
  const senhaHash = await bcrypt.hash(SENHA_PADRAO, 10);

  // ---------------------------------------------------------------- unidades (1..4)
  const unidades = [
    { nome: 'Raízes do Nordeste - Recife (Matriz)', cidade: 'Recife', uf: 'PE', endereco: 'Av. Boa Viagem, 1000 - Boa Viagem', matriz: true },
    { nome: 'Raízes do Nordeste - Fortaleza', cidade: 'Fortaleza', uf: 'CE', endereco: 'Av. Beira Mar, 2500 - Meireles' },
    { nome: 'Raízes do Nordeste - Salvador', cidade: 'Salvador', uf: 'BA', endereco: 'Rua das Laranjeiras, 45 - Pelourinho' },
    { nome: 'Raízes do Nordeste - Natal', cidade: 'Natal', uf: 'RN', endereco: 'Av. Engenheiro Roberto Freire, 500 - Ponta Negra', ativa: false },
  ];
  for (const u of unidades) await prisma.unidade.create({ data: u });

  // ---------------------------------------------------------------- produtos (1..10)
  const produtos = [
    { nome: 'Tapioca de Carne de Sol com Queijo Coalho', categoria: 'TAPIOCAS', preco: 24.9, descricao: 'Tapioca recheada com carne de sol desfiada e queijo coalho.' },
    { nome: 'Tapioca de Coco com Leite Condensado', categoria: 'TAPIOCAS', preco: 18.5, descricao: 'Tapioca doce com coco ralado e leite condensado.' },
    { nome: 'Cuscuz Nordestino com Ovo e Queijo', categoria: 'CUSCUZ', preco: 19.9, descricao: 'Cuscuz de milho com ovo frito e queijo coalho.' },
    { nome: 'Baião de Dois com Carne de Sol', categoria: 'PRATOS', preco: 34.9, descricao: 'Arroz, feijão verde, queijo coalho e carne de sol.' },
    { nome: 'Acarajé Completo', categoria: 'PETISCOS', preco: 22.0, descricao: 'Acarajé com vatapá, caruru e camarão seco.' },
    { nome: 'Suco de Cajá 500ml', categoria: 'BEBIDAS', preco: 9.9, descricao: 'Suco natural de cajá.' },
    { nome: 'Caldo de Cana 400ml', categoria: 'BEBIDAS', preco: 8.5, descricao: 'Caldo de cana gelado.' },
    { nome: 'Bolo de Rolo (fatia)', categoria: 'SOBREMESAS', preco: 12.0, descricao: 'Fatia de bolo de rolo pernambucano com goiabada.' },
    { nome: 'Escondidinho de Charque', categoria: 'PRATOS', preco: 29.9, descricao: 'Purê de macaxeira gratinado com charque.' },
    { nome: 'Cocada de Forno', categoria: 'SOBREMESAS', preco: 7.5, descricao: 'Produto descontinuado (inativo).', ativo: false },
  ];
  for (const p of produtos) await prisma.produto.create({ data: p });

  // ---------------------------------------------------------------- estoque por unidade
  // Recife: Acarajé (5) com apenas 2 unidades (cenário de estoque insuficiente)
  //         Bolo de Rolo (8) zerado (aparece no cardápio como indisponível)
  const estoques: Record<number, Record<number, number>> = {
    1: { 1: 50, 2: 30, 3: 40, 4: 20, 5: 2, 6: 100, 7: 80, 8: 0, 9: 15 },
    2: { 1: 30, 3: 25, 4: 15, 6: 60, 7: 40, 8: 10 },
    3: { 1: 20, 2: 20, 5: 40, 6: 50, 7: 30, 8: 12 },
  };
  for (const [unidadeId, itens] of Object.entries(estoques)) {
    for (const [produtoId, quantidade] of Object.entries(itens)) {
      await prisma.estoque.create({ data: { unidadeId: Number(unidadeId), produtoId: Number(produtoId), quantidade } });
      if (quantidade > 0) {
        await prisma.movimentacaoEstoque.create({
          data: { unidadeId: Number(unidadeId), produtoId: Number(produtoId), tipo: 'ENTRADA', quantidade, saldoApos: quantidade, motivo: 'Carga inicial (seed)' },
        });
      }
    }
  }

  // ---------------------------------------------------------------- usuários (1..7)
  const usuarios = [
    { nome: 'Administrador da Rede', email: 'admin@raizes.com', perfil: 'ADMIN' as const },
    { nome: 'Gerente Recife', email: 'gerente.recife@raizes.com', perfil: 'GERENTE' as const, unidadeId: 1 },
    { nome: 'Atendente Recife', email: 'atendente.recife@raizes.com', perfil: 'ATENDENTE' as const, unidadeId: 1, },
    { nome: 'Cozinha Recife', email: 'cozinha.recife@raizes.com', perfil: 'COZINHA' as const, unidadeId: 1 },
    { nome: 'Gerente Fortaleza', email: 'gerente.fortaleza@raizes.com', perfil: 'GERENTE' as const, unidadeId: 2 },
    { nome: 'Maria Cliente', email: 'cliente@raizes.com', perfil: 'CLIENTE' as const, telefone: '81999990000', consentimentoFidelidade: true, saldoPontos: 500 },
    { nome: 'José Sem Consentimento', email: 'cliente.semconsentimento@raizes.com', perfil: 'CLIENTE' as const, telefone: '85988887777' },
  ];
  for (const u of usuarios) await prisma.usuario.create({ data: { ...u, senhaHash } });

  for (const usuarioId of [6, 7]) {
    await prisma.consentimento.createMany({
      data: [
        { usuarioId, tipo: 'FIDELIDADE', concedido: usuarioId === 6, versaoTermo: 'fidelidade-v1.0', ip: '127.0.0.1' },
        { usuarioId, tipo: 'MARKETING', concedido: false, versaoTermo: 'marketing-v1.0', ip: '127.0.0.1' },
      ],
    });
  }
  await prisma.transacaoFidelidade.create({
    data: { usuarioId: 6, tipo: 'ACUMULO', pontos: 500, saldoApos: 500, descricao: 'Bônus de boas-vindas (seed)' },
  });

  // ---------------------------------------------------------------- promoções
  await prisma.promocao.createMany({
    data: [
      { codigo: 'BEMVINDO10', descricao: '10% de desconto em toda a rede', tipoDesconto: 'PERCENTUAL', valor: 10, inicio: new Date('2026-01-01T00:00:00Z'), fim: new Date('2027-12-31T23:59:59Z') },
      { codigo: 'TOTEM5', descricao: 'R$ 5,00 de desconto em pedidos no totem acima de R$ 30', tipoDesconto: 'VALOR_FIXO', valor: 5, valorMinimoPedido: 30, canalPedido: 'TOTEM', inicio: new Date('2026-01-01T00:00:00Z'), fim: new Date('2027-12-31T23:59:59Z') },
      { codigo: 'SAOJOAO2025', descricao: 'Campanha encerrada (exemplo de promoção expirada)', tipoDesconto: 'PERCENTUAL', valor: 20, inicio: new Date('2025-06-01T00:00:00Z'), fim: new Date('2025-06-30T23:59:59Z') },
    ],
  });

  console.log('Seed concluído: 4 unidades, 10 produtos, 7 usuários (senha: Senha@123), 3 promoções.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
