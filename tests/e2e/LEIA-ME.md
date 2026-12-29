# Testes ponta a ponta

Rodam os dois apps num navegador de verdade contra os emuladores do Firebase (nada toca no banco real).

1. Emuladores: `npx firebase-tools emulators:start --only auth,firestore --project meu-paniel`
2. Servidor estático na raiz do projeto: `python3 -m http.server 5055 --bind 127.0.0.1`
3. SDK do Firebase e bibliotecas do PDF locais: `npm i --no-save firebase@10.12.2 playwright jspdf@2.5.1 jspdf-autotable@3.8.2 xlsx@0.18.5` (e `LIBS_DIR=node_modules` para a suíte `balancete`; ela usa `pdftotext`)
4. `npm run test:e2e` (ou uma suíte: `node tests/e2e/novos.cjs`)

Suítes: `basico` (todas as páginas e ações do dia a dia), `integ` (Painel ↔ Financeiro), `bills` (contas a pagar e receber), `novos` (aniversários, modo foco, lista de compras, menu do celular), `acesso` (mais de uma pessoa, lista de acesso e regras do banco), `login` (e-mail e senha: criar, confirmar, entrar, nova senha), `form` (formulário de novo lançamento no computador e no celular), `overview` (Visão geral do Financeiro com e sem dados), `loans` (emprestei dinheiro, recebi, dar como perdido), `telas` (Lançamentos, Contas e Orçamento), `offline` (service worker: cópia offline e versão nova), `balancete` (fechamento, conferências, razão, PDF e Excel), `bloco4` (aviso de backup e nome exibido), `importar` (extrato OFX e CSV: prévia, sugestões, sem duplicar, desfazer, celular), `cores` (cores das contas, cor do banco sugerida, seletor de cores), `largura` (os dois apps usam a tela larga inteira), `relatorio` (relatório completo: tela, PDF e Excel).
As regras financeiras têm testes próprios, sem navegador: `npm test`.
