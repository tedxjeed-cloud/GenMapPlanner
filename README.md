# General's Map Planner

## Aviso
- Foi criado inteiramente com Claude Sonnet 5.5, eu apenas dei as ideias, testei, e pedi pra ele corrigir/melhorar(inclusive essa é a unica parte que eu escrevi em todo este texto), se você é contra IA's, este Programa não é feito pra você.
- Criado pra ser utilizado pelo grupo Frelimo no Cold War(Roblox), mas se chegar até outras pessoas/grupos eu tô cagando sinceramente.

Planejador de estratégia sobre mapas, especificamente pretendido pra ser utilizado no Cold War Roblox: posicione cada tropa no mapa, desenhe rotas/setas/áreas e compartilhe o plano com o grupo em tempo real — **Android e Windows (e navegador) na mesma sala**.

## Recursos
- **Mapas**: 2 mapas embutidos (`www/maps/`) + abrir qualquer imagem do dispositivo.
- **Upscale / resolução**: 1× a 8× (ampliação em passos + nitidez opcional), alterável a qualquer momento. As marcações usam coordenadas do mapa original, então mudar a resolução nunca desloca nada. Zoom até 24× e arrastar com mouse/toque (pinça no celular).
- **Campo de visão (cone)** opcional por unidade (aba **Editar** ou botão direito → *Ligar campo de visão*): para recon, alcance de MG etc. É translúcido (slider de opacidade), tem alcance e abertura ajustáveis e, com a unidade selecionada, dá para arrastar a ponta de cada lado separadamente (e a bolinha do meio gira o cone). Sincroniza com a sala; unidades sem a opção ligada não mostram nada. **LoS quebrado**: cada ponta/ponto do cone é independente (dá para pôr/tirar pontos). **Obstáculos** (**Desenhar → Obstáculo**: parede ou bloco) bloqueiam a visão dos cones que tiverem “bloqueado por obstáculos” ligado.
- **Símbolos militares no padrão APP-6 (NATO)**: fuzileiro, TL/SL/PL, comandante, AT, MG, AR, granadeiro, DM, sniper, recon, rádio (RTO), médico, engenheiro, suprimentos, tanque, blindado, caminhão, veículo leve, ponto de encontro, objetivo, CP, perigo/IED. 8 cores (vermelho = inimigo, losango).
- Cada unidade tem **nome (rótulo)** — defina em "Nome e tamanho dos próximos" antes de colocar (numera sozinho: Alpha-1, Alpha-2…) ou edite depois na aba **Editar**; dá para ocultar os nomes no mapa. Também: **rótulo, jogador responsável, direção e observações**. A lista **No mapa** (aba Editar) mostra tudo; "Só as minhas posições" mostra onde *você* deve ficar (suas unidades ganham uma marca amarela no mapa).
- **Ordens, sinais e apoio de fogo (aba Ordens)**: ordens para a equipe (avançar, segurar, atacar, recuar, reunir, reconhecer, pedir artilharia/rajada) e sinais de inimigo ("inimigo aqui" e "vieram de → até") aparecem para todos como marcador temporário de **1 minuto**, que se esvazia conforme o tempo passa (sinais sempre no tamanho 0,20). O radioman marca **Artilharia** / **Rajada aérea** com contagem até chegar e tempo restante; ao acabar, some sozinho. Um "pedido" pode ser atendido com um toque (vira chamado). Os tempos são **estimados e editáveis** (não são valores oficiais do jogo). Tudo funciona mesmo com a sala em somente leitura.
- **Atalhos rápidos**: clique direito no mapa (PC) ou segure o dedo (celular) abre o menu de ordens/sinais/apoio. **Dois dedos** movem/ampliam o mapa sem desenhar. **Limpar tudo** fica no menu **⋮** (com confirmação; ↶ desfaz), junto com o **modo noite**.
- **Desenhar**: mão livre, linha, **seta de movimento**, área circular ou quadrada, texto e obstáculos. Também: **Apagar**, **Ping** (ou Alt+clique), grade de coordenadas (A1…) e desfazer/refazer.
- **Simulação de batalha** (menu **⋮ → Simular batalha**): veja a seção abaixo.
- **Sala em tempo real** (código de 4 números + senha opcional): todos veem as marcações, cursores e pings uns dos outros. O host pode travar a edição (somente leitura) e remover jogadores.
- **Sem conexão?** Menu **⋮ → Salvar ou carregar plano**: copie um **código de texto** (`MGP1:…`, cabe no Discord) ou salve/abra um **arquivo `.mgplan`**. Há também autosave local.

## Como a sala funciona
Quem hospeda roda um pequeno servidor de salas no próprio PC (`server/relay.js`, Node.js, já dentro do app de Windows).
1. **Host (Windows)**: *Entrar na sala* → **Hospedar sala neste PC** → **Abrir para a internet** → *Entrar*. O app mostra o código da sala (4 números) e o link do convite.
2. **Os outros** (Android ou navegador, inclusive iPhone): abrem o link do convite, ou digitam no app o nome, os 4 números e a senha (se houver).
3. **Na mesma rede**, dá para abrir no navegador o endereço `http://IP:8765` que o app do host mostra.

O primeiro a criar o código vira host e envia o plano atual; os demais recebem o plano (o plano local anterior de quem entra é guardado em backup). Edições são sincronizadas por objeto (último a editar vence) e reconectam sozinhas.

> O app Android **entra** em salas, mas não **hospeda** (hospede no PC).

## Simulação de batalha
Um modo de jogo para testar planos e treinar ordens, dentro do app (**⋮ → Simular batalha**).
- **Até 40 por lado**, NATO e PACT, contando os tripulantes dos veículos (cada **IFV** usa 2).
- Contra o computador, você comandando os dois lados, só assistindo, ou um contra o outro na mesma sala. Dá para usar as posições do plano atual.
- Você ordena e as tropas obedecem: avançar, recuar, segurar, suprimir, fumaça, cavar, tratar, embarcar, artilharia, ataque aéreo, engenharia e outras. Acelera até 8×.
- **Só anti-tanque danifica blindado**: cada foguete rola acerto, penetração e o que foi atingido.
- **Barreira anti-blindado** segura veículo e deixa infantaria passar (ordem de engenharia na batalha, ou **Desenhar → Obstáculo → Anti-blindado** no planner).
- Vitória por pontos de controle, por eliminação, ou treino sem fim. Alcances, danos e tempos são estimativas, não dados do jogo.
- Na sala, todos precisam da mesma versão e quem abriu a batalha precisa manter o app aberto.

## Compilar
```bash
npm install
# Android (precisa JDK 21, Android SDK e Node >= 24)
npx cap sync android && cd android && ./gradlew assembleDebug
#   -> android/app/build/outputs/apk/debug/app-debug.apk
# Windows (gera dist/MapGenPlanner-v2.0.1-win32-x64.zip; roda em Linux/Mac/Win)
tools/build-desktop.sh win32
# Servidor / versão web
npm start
```
O workflow `.github/workflows/build.yml` gera o APK e o zip do Windows no GitHub Actions. O APK em `releases/` é assinado com a chave de debug (instalável direto; para a Play Store é preciso um keystore de release).

- **Ícones próprios**: botão "Adicionar ícone próprio" (aba Unidades) — escolha uma imagem, nome, grupo (existente ou novo) e se usa moldura colorida. Os ícones são enviados a todos na sala e vão junto no plano/código.

Estrutura: `www/` (app, HTML/JS puro; simulação em `www/js/sim/`), `server/` (salas), `worker/` (diretório de códigos), `desktop/` (Electron), `android/` (Capacitor), `tools/` (ícones e build).

## Transparência / segurança
- Código aberto neste repositório (HTML/JS puro em `www/`, servidor em `server/relay.js`, shell desktop em `desktop/`). Não há anúncios, contas nem coleta de dados.
- Rede: sem sala, funciona offline. Com sala, o app fala com o servidor do host; para achar a sala pelo código, consulta o diretório (um Cloudflare Worker, código em `worker/`, que guarda só "código → link" por 6 horas); para abrir a sala para a internet, o app de Windows usa o `cloudflared` (túnel oficial da Cloudflare, por onde passa o tráfego da sala).
- Permissões do Android: apenas `INTERNET` (para entrar na sala).
- Bibliotecas de terceiros: milsymbol e Phosphor Icons (MIT, em `www/LICENCAS.txt`), fonte Archivo (OFL, em `www/fonts/OFL.txt`).
- Compile você mesmo (veja "Compilar") e compare: os hashes SHA-256 dos arquivos de `releases/` estão em `releases/SHA256SUMS.txt`.
- Os binários não têm assinatura digital paga, por isso o Windows (SmartScreen) e o Play Protect podem avisar sobre "app não reconhecido". Isso é aviso de app novo, não de vírus.

## Jogar pela internet (sem VPN) — túnel do Cloudflare

No app de Windows: **Hospedar sala neste PC → "Abrir para a internet"**. O app inicia o `cloudflared` (incluído no zip em `resources/bin/`, binário oficial da Cloudflare, licença Apache-2.0, https://github.com/cloudflare/cloudflared) e mostra um endereço `https://….trycloudflare.com` + botão **Copiar convite**. Os outros jogadores abrem o endereço no navegador do celular (ou colam no app) e entram com o código da sala. O endereço muda a cada vez; o PC do host precisa ficar ligado. SHA-256 do `cloudflared.exe` incluído: `d0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba`.

## v1.1
- Conexão só pelo código: nome + 4 números (o "FM-" é implícito) + senha opcional.
- Host pode remover jogadores da sala (aba Sala → ✕ remover; quem é removido não volta enquanto a sala existir).
- Beep de alerta curto e suave. Novo ícone. Mapas: Khokhlovka e Valley View, cada um com versões "Upscale ESRGAN" e "Upscale ESRGAN 8x" (mesmas coordenadas do mapa original).

## Ajustes pós-1.1
- Nome: General's Map Planner. Removidas as variantes "ESRGAN 8x".
- Grade: Khokhlovka A–J × 1–7; Valley View A–G × 1–7 (como no jogo); qualquer outro mapa carregado usa A–J × 1–7 dividindo a imagem.


## v1.2
- Ícones das ordens menores (0,30) e nova **escala dos ícones e textos** (Mapa → "Escala dos ícones e textos"): no celular o padrão é 0,7 e dá para ajustar de 0,4 a 1,5.

## v1.3
- Novo **campo de visão** opcional por unidade, com opacidade, alcance, abertura e alças para ajustar cada lado.

## v1.4
- Campo de visão: LoS quebrado e obstáculos (parede/bloco) que bloqueiam a visão. O tamanho dos ícones segue o último posicionado/editado.

## v1.5
- Obstáculos de visão editáveis: espessura e opacidade (0 = invisível, continua bloqueando).

## v2.0.1
- Interface refeita, pensada no celular, com símbolos militares (APP-6) e modo noite.
- **Simulação de batalha** (ver acima), com IFVs como blindado.
- Barreira anti-blindado nos obstáculos do planner.
