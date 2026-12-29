# Roadmap do ecossistema

Estado real de cada parte. "Feito" = implementado, testado e publicado. Nada aqui é só desenho marcado como pronto.

## Feito

### Base comum
- [x] Motor financeiro puro `shared/fincore.js` (centavos, saldos, faturas, parcelas, recorrência, patrimônio, auditoria)
- [x] 16 testes automáticos das 12 regras financeiras (`npm test`)
- [x] Mesmo login Google e mesmas regras de acesso nos dois apps

### Meu Financeiro (`/financeiro/`)
- [x] Visão geral (patrimônio, saldos, investido, mês, gráficos, alertas, próximos 30 dias, faturas, orçamento)
- [x] Visão geral sem dados explica o que fazer (gráficos, alertas, investimentos) e compara receitas e despesas com o mês anterior
- [x] Lançamentos (filtros, busca, paginação, pagar/receber, duplicar, exclusão com histórico)
- [x] Contas (incluindo dívida e externa) e extrato com saldo acumulado
- [x] Cartões, faturas por vencimento, parcelas, pagamento de fatura, estornos
- [x] Orçamento por categoria com níveis 50/75/90/100%
- [x] Ajustes de tela: um só "+ Lançamento", dica no Transferir desativado, comparativo do orçamento a partir do primeiro mês com dados
- [x] Contas a pagar e receber: vencidas, próximos dias, faturas em aberto, "Paguei"/"Recebi", saldo estimado depois dos pagamentos
- [x] Contas a pagar em painel: "Vence esta semana", calendário de vencimentos colorido pelo valor (clique mostra o dia), saídas por semana (ou mês) e totais por categoria
- [x] Emprestei dinheiro: valor a receber por pessoa, devoluções combinadas, "Recebi" abate sozinho (o que passar vira receita), "Dar como perdido"
- [x] Relatórios com exportação CSV, Excel e PDF
- [x] Contas a pagar e receber: "A pagar" e "A receber" incluem o que já venceu e não foi pago ou recebido
- [x] "Repetir até" no lançamento repetido todo mês (último mês da repetição)
- [x] Relatório completo (Relatórios → Tudo hoje): contas, investimentos, cartões, empréstimos, valores a receber e o que vence em 30 dias (estimativa), na tela, em PDF e em Excel, junto com os resultados do período
- [x] Abre sem internet e sempre carrega a versão nova quando há internet (service worker `financeiro/sw.js`)
- [x] Backup: "Último backup há X dias" em Configurações e aviso na Visão geral depois de 30 dias; nome exibido editável (guardados no aparelho)
- [x] Novo lançamento mais rápido: conta e categoria lembradas, "Mais detalhes", abas em uma linha, Enter salva, "Salvar e lançar outro"
- [x] Configurações: categorias, integração com o Painel, importação dos gastos do Painel, backup, histórico de alterações

### Meu Painel
- [x] Menu agrupado (Visão geral, Organização, Desenvolvimento, Vida pessoal, Financeiro) e link para o Meu Financeiro
- [x] 6 indicadores na visão geral: tarefas hoje, atrasadas, compromissos, hábitos, metas, financeiro
- [x] Blocos novos: Resumo financeiro, Próximos compromissos (7 dias), Evolução da semana
- [x] Página "Resumo financeiro" (mês ao vivo, saldo, patrimônio, vencimentos, alertas, categorias, últimos lançamentos)
- [x] Gasto anotado no Painel salvo uma única vez no Financeiro, com auditoria
- [x] Aba Gastos antiga só leitura quando o Financeiro está em uso
- [x] Aniversários: lista própria, aviso no dia, próximos 30 dias, idade, lembrete de presente como tarefa
- [x] Modo foco: cronômetro por tarefa (25/50/90 ou personalizado), pausa, registro das sessões, "onde foi seu tempo" e tempo de foco na semana
- [x] Lista de compras: itens, carrinho, finalizar lançando um gasto só (no Financeiro, ou em Gastos se ainda não houver contas)
- [x] Contatos fora do menu por padrão (dados guardados; Configurações → Preferências mostra de novo)
- [x] Celular: barra com Início, Tarefas, Agenda, Compras, Finanças e "Mais" com todas as seções
- [x] Testes ponta a ponta guardados no repositório (`tests/e2e`)
- [x] Mais de uma pessoa: lista de acesso gerenciada pelo dono (Configurações → Pessoas com acesso), dados separados por pessoa, nome tirado das telas
- [x] Login com e-mail e senha nos dois apps: criar conta, confirmar e-mail, esqueci a senha
- [x] Três áreas: projeto pessoal (Vora), Trabalho e Pessoal (seletor no topo com a cor de cada área; tarefas, agenda, metas, hábitos, anotações, gastos, foco e contatos). O projeto é de cada pessoa: nome em Configurações → Preferências, vazio = não aparece
- [x] Tela larga: Painel e Financeiro ocupam até 1760 px
- [x] Seção Configurações no Painel (menu Sistema): preferências, pessoas com acesso e backup saíram de Evolução
- [x] Manual de uso (`manual.html`, abre sem login): passo a passo do Painel e do Financeiro e "Problemas e soluções"; link na tela de entrar dos dois apps e em Configurações
- [x] CLAUDE.md com as regras do projeto; "Resultado do mês" diz "mês zerado" com resultado zero; endereço inexistente no Financeiro volta para #/visao-geral

## Pendente (próximas etapas)

### Ideias enviadas em 18/11 (ordem combinada)
- [ ] Categorias em dois níveis (grupo → categoria) com a lista enviada, sem perder os lançamentos atuais
- [x] Balancete de verificação (tela Análise → Balancete): plano de contas automático, competência ou caixa, previstos, analítico/sintético, razão, conferência, PDF e Excel
- [ ] Fechamento de mês (guardar os números conferidos com o extrato), DRE e balanço em telas próprias
- [ ] Projeção de caixa 30/60/90/180 dias e 12 meses, com planejamento / fluxo de caixa (sempre marcada como estimativa)
- [ ] Score de saúde financeira 0–1000 calculado com os seus dados (não é o score do Serasa)
- [ ] Conta do tipo Benefício (VA/VR), se for usada

### Meu Financeiro
- [ ] Restaurar backup e lixeira
- [ ] Regras de categorização automática
- [ ] Vencimentos na agenda do Painel
- [ ] Taxa de poupança na visão geral
- [ ] Dívidas: juros, saldo devedor, simulação de quitação
- [ ] Metas financeiras, compartilhadas com as metas do Painel sem duplicar
- [ ] Investimentos (aplicações, resgates, rendimentos por ativo; sem cotação inventada)
- [ ] Patrimônio com outros bens (imóveis, veículos)
- [ ] Inteligência financeira por regras sobre os dados reais (um assistente com IA exige servidor para guardar a chave)
- [ ] Documentos (exige Firebase Storage)
- [x] Importação de extrato OFX/CSV (Contas → Importar extrato): prévia editável, categoria sugerida, sem duplicar, previsto encontrado vira pago, conferência do saldo e desfazer
- [x] Cores das contas mais nítidas: faixa grossa, fundo no tom da conta, círculo com as iniciais, 15 cores para clicar e a cor do banco sugerida (a cor escolhida também passou a aparecer nos cartões de crédito)
- [ ] Conciliação mês a mês (marcar o que foi conferido com o extrato)
- [ ] Fotografias mensais para reduzir leituras quando o volume crescer

### Meu Painel
- [ ] Tarefas: subtarefas, recorrência, etiquetas, projetos, favoritas, data de início
- [ ] Metas com etapas e categorias
- [ ] Hábitos: frequência por dias, sequência, pausa
- [ ] Módulos Estudos, Carreira, Projetos, Diário, Arquivo pessoal (anexos exigem Storage)
- [ ] Personalizar os blocos da visão geral
- [ ] Separar `index.html` em módulos aos poucos
