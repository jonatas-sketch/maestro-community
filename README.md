<p align="center"><img src="public/maestro.svg" width="72" alt="Maestro"></p>

# Maestro Community

Abra a conversa de um agente, transforme uma decisão em tarefa e acompanhe a entrega no mesmo workspace. O **Maestro Community** é uma aplicação web local de código aberto para organizar agentes, grupos e projetos.

[Baixar a versão alfa](https://github.com/jonatas-sketch/maestro-community/releases/tag/v0.1.0-alpha.1) · [Instalar pelo código](#instalar-pelo-código) · [Contribuir](CONTRIBUTING.md) · [English](#quick-start)

## Experimentar em cinco minutos

A primeira alfa foi testada no macOS com [Node.js 24](https://nodejs.org/). É uma aplicação para rodar no seu computador, com interface no navegador. Não requer uma conta no Maestro. Para receber respostas de IA, configure um provedor próprio. O uso pode gerar cobrança pelo provedor.

1. Baixe **Maestro-Community-v0.1.0-alpha.1.zip** na [página da versão](https://github.com/jonatas-sketch/maestro-community/releases/tag/v0.1.0-alpha.1) e extraia a pasta. Abra um terminal dentro dela.
2. Execute o servidor e mantenha esse terminal aberto.

```sh
node scripts/maestro.mjs
```

3. Em outro terminal, dentro da mesma pasta, gere seu link de acesso.

```sh
node scripts/maestro.mjs pair
```

4. Abra o link no navegador e clique em **Conectar**. Ele concede acesso de proprietário, vale por dois minutos e serve para um único pareamento. Mantenha-o em segredo. Depois do pareamento, volte a [127.0.0.1:19760](http://127.0.0.1:19760/). Para encerrar, use Ctrl+C no terminal do servidor.

## O que experimentar

| Onde | O que fazer |
| --- | --- |
| Meu time | Escolha um bot e abra a lista de conversas pelo botão com a contagem. Pesquise pelo título para voltar à conversa certa. |
| Grupos | Organize os bots em salas. Abra o quadro ou o cronograma do grupo. |
| Empresas | Escolha o atendimento e as automações de cada operação. |
| Projetos | Herde as regras da empresa ou escolha um fluxo diferente por situação. Crie tarefas com responsáveis e datas. |
| Revisão de vídeo | Abra um vídeo do seu dispositivo e anote os ajustes por trecho. Selecione novamente o arquivo para reproduzi-lo mais tarde. |
| Operação e WhatsApp | Simule a triagem e a transferência para atendimento humano com dados fictícios. Compare os formatos WhatsMiau, Telnyx e Meta. |

O chat nativo usa o provedor do bot e o histórico da conversa selecionada. Abrir outra conversa cria um contexto separado. Os testes de atendimento usam regras, scripts de cálculo, receptores locais de webhook e, opcionalmente, um modelo local. Não há linha de WhatsApp, clientes, credenciais, modelos ou envios externos pré-configurados. Não use dados reais no simulador.

## Instalar pelo código

Use Git, Node.js 24 e pnpm 10.33.0. O primeiro comando de instalação requer internet.

```sh
git clone https://github.com/jonatas-sketch/maestro-community.git
cd maestro-community
pnpm install --frozen-lockfile --ignore-scripts
pnpm maestro:build
pnpm maestro
```

Em um segundo terminal nesse diretório, execute `pnpm maestro:pair`. Quem compila pelo código pode verificar o projeto com `pnpm typecheck`, `pnpm i18n:check` e `pnpm test:maestro`.

## Dados e workspaces

O inicializador cria a pasta privada `~/.maestro-community/default`. O servidor usa as portas 19760 e 19761 no computador local. Para um segundo workspace, escolha outro nome e duas portas livres consecutivas.

```sh
node scripts/maestro.mjs --workspace estudio --port 19762
```

Em outro terminal, execute `node scripts/maestro.mjs pair --port 19762`. Cada workspace tem seu processo, pasta e autorização. Para exibir o seletor entre instalações locais, defina a variável de ambiente `MAESTRO_WORKSPACES` antes de iniciar cada servidor. Ajuste o nome do espaço atual em cada processo.

```sh
export MAESTRO_WORKSPACES='{"name":"Estúdio","spaces":[{"name":"Principal","origin":"http://127.0.0.1:19760"},{"name":"Estúdio","origin":"http://127.0.0.1:19762"}]}'
```

O seletor abre a origem escolhida sem transferir credenciais. A permissão de cada servidor continua valendo. As extensões de gestão desta versão são destinadas ao proprietário ou administrador. Contas de equipe, VPN corporativa e painéis específicos de uma empresa ficam fora deste pacote.

**Para atualizar a alfa**, encerre o processo e guarde uma cópia privada da pasta inteira do workspace antes de substituir os arquivos do programa. O inicializador não importa bases existentes de outros aplicativos. Teste migrações em cópia isolada. Leia [Segurança](SECURITY.md) antes de habilitar agentes, ferramentas ou integrações.

## Quick start

Maestro Community is a local web app for agent conversations, project boards, timelines and video review. Download the [alpha ZIP](https://github.com/jonatas-sketch/maestro-community/releases/tag/v0.1.0-alpha.1), extract it and run `node scripts/maestro.mjs` with Node.js 24. From a second terminal in that folder run `node scripts/maestro.mjs pair`. Open the private one-time link in a browser. Use your own AI provider. WhatsApp and helpdesk workflows are local simulations. This alpha was tested on macOS.

## Origem e licença

Projeto independente baseado no código aberto de [OpenMausBot 0.1.212](https://github.com/milind-soni/OpenMausBot/tree/21cf32ac1873c6743f6469443703fe30433df29c). A edição Community segue a [Apache License 2.0](LICENSE). Veja as [alterações](CHANGES.md), os [créditos](NOTICE) e as [licenças de terceiros](third_party/). O número 0.1.212 identifica a base compatível do motor. A versão da distribuição Maestro está nas [releases](https://github.com/jonatas-sketch/maestro-community/releases).
