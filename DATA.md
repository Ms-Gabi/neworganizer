# Estrutura dos dados

Tudo é um registro com `id`, `kind` e datas de edição, guardado no IndexedDB `gf-organizer`
(nome próprio: apps no mesmo endereço github.io dividem a mesma origem).

Campos comuns: `id`, `kind`, `criadoEm`, `editadoEm`, `excluidoEm` (Lixeira, nunca apagado de verdade), `exemplo` (dados de exemplo), `_pendente` (ainda não copiado para a planilha).

Dinheiro é sempre inteiro em centavos (R$ 12,50 = `1250`). Porcentagens em pontos-base (90% = `9000`). Datas `aaaa-mm-dd` no horário de Brasília, meses `aaaa-mm`.

| kind | campos |
|---|---|
| `lanc` | `tipo` (`gasto`, `fixa`, `invest`, `aporte`), `valor`, `data`, `catId`, `fixoId`, `metaId`, `pagto`, `obs` (onde / o quê), `voluntario` (parte de freela), `pendente` + `texto` + `origem` (captura rápida, pdf, nota), `itens` (nota do mercado: `[{d, v, t}]` descrição, valor, tipo) |
| `parc` | compra parcelada: `valorTotal`, `n`, `data` (1ª parcela), `catId`, `pagto`, `obs`, `quitadoMes`, `jaPagas` (parcelas pagas antes de começar a usar o app; nunca contam) |
| `renda` | `tipo` (`base` = salário, `freela`, `reembolso`), `valor`, `data`, `obs` (de onde / quem pagou), `separado`, `curtir`; reembolso: `refs` (compras) ou `catId` |

Um reembolso nunca é renda: é dividido entre as compras escolhidas (pelo valor) e diminui o custo delas, na data delas.
| `base` | salário: `mes`, `valor` (vale deste mês em diante) |
| `plano` | orçamento, só depois do diagnóstico: `mes`, `limites` {catId: centavos} |
| `cat` | `nome`, `grupo` (`fixo`, `variavel`), `icone`, `ordem`, `extra`, `arquivada`, `pai` (grupo, ex.: Supermercado › Mercado), `recorrente` (cobrança mensal do cartão, ex.: seguro) |
| `fixo` | conta fixa: `nome`, `catId`, `valorPrevisto`, `diaVenc`, `assinatura`, `anual`, `mesVenc`, `desde`, `ate` |
| `meta` | `nome`, `frase`, `icone`, `alvo`, `prazo`, `aporteMensal`, `desde`, `arquivada` |
| `pagto` | "Como pagou": `nome` (apelido), `tipo` (`credito`, `debito`, `pix`, `dinheiro`), `fechamento`, `vencimento` (dias do cartão) |
| `faturaInicial` | o que já estava num cartão ao começar: `pagto`, `vence`, `valor` |
| `pagfat` | pagamento de fatura: `pagto`, `vence` (qual fatura), `valor`, `data` |

As parcelas de cartão pesam no salário do mês em que a fatura vence (Próximos meses e Salário x contas).

Ajustes (fora dos registros): `nome`, `diagnosticoInicio`, `freelaGuardar` (padrão 9000), tema, esconder valores, `planilhaUrl` e `planilhaSegredo` (só no celular).

## Planilha Google

`apps-script/Codigo.gs` vive dentro da minha planilha. O app manda os registros pendentes e recebe todos de volta (vence a edição mais recente), pela aba `_registros`. A cada cópia, o app também reescreve abas legíveis: Lançamentos, Entradas, Faturas, Parcelamentos, Próximos meses, Resumo mensal, Contas fixas, Metas, Formas de pagamento. Abas que começam com `_` não devem ser editadas à mão.

Versão da estrutura: `SCHEMA_VERSION` em `js/store.js`. Qualquer mudança aqui precisa de aviso antes e de backup.
