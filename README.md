# General's Map Planner

## Aviso
- Foi criado inteiramente com Claude Sonnet 5.5, eu apenas dei as ideias, testei, e pedi pra ele corrigir/melhorar(inclusive essa é a unica parte que eu escrevi em todo este texto), se você é contra IA's, este Programa não é feito pra você.
- Criado pra ser utilizado pelo grupo Frelimo no Cold War(Roblox), mas se chegar até outras pessoas/grupos eu tô cagando sinceramente.

Planejador de estratégia sobre mapas, especificamente pretendido pra ser utilizado no Cold War Roblox: posicione cada tropa no mapa, desenhe rotas/setas/áreas e compartilhe o plano com o grupo em tempo real — **Android e Windows (e navegador) na mesma sala**.

## Recursos
- **Mapas**: 2 mapas embutidos (`www/maps/`) + abrir qualquer imagem do dispositivo.
- **Upscale / resolução**: 1× a 8× (ampliação em passos + nitidez opcional), alterável a qualquer momento. As marcações usam coordenadas do mapa original, então mudar a resolução nunca desloca nada. Zoom até 24× e arrastar com mouse/toque (pinça no celular).
- **Campo de visão (cone)** opcional por unidade (aba Objeto ou botão direito → *Ligar campo de visão*): para recon, alcance de MG etc. É translúcido (slider de opacidade), tem alcance e abertura ajustáveis e, com a unidade selecionada, dá para arrastar a ponta de cada lado separadamente (e a bolinha do meio gira o cone). Sincroniza com a sala; unidades sem a opção ligada não mostram nada. **LoS quebrado**: cada ponta/ponto do cone é independente (dá para pôr/tirar pontos). **Obstáculos** (ferramenta ▦, parede ou bloco) bloqueiam a visão dos cones que tiverem “bloqueado por obstáculos” ligado.
- **25 ícones táticos** (estilo simbologia militar): fuzileiro, TL/SL/PL, comandante, AT, MG, AR, granadeiro, DM, sniper, recon, rádio (RTO), médico, engenheiro, suprimentos, tanque, blindado, caminhão, veículo leve, ponto de encontro, objetivo, CP, perigo/IED. 8 cores (vermelho = inimigo, losango).
- Cada unidade tem **nome (rótulo)** — defina em "Nome dos próximos ícones" antes de colocar (numera sozinho: Alpha-1, Alpha-2…) ou edite depois na aba Objeto; dá para ocultar os nomes no mapa. Também: **rótulo, jogador responsável, direção e observações**. Aba **Posições** lista tudo; "só as minhas" mostra onde *você* deve ficar (suas unidades ganham um anel dourado no mapa).
- **Ordens, sinais e apoio de fogo (aba Ordens)**: ordens para a equipe (avançar, segurar, atacar, recuar, reunir, reconhecer, pedir artilharia/rajada) e sinais de inimigo ("inimigo aqui" e "vieram de → até") aparecem para todos como ícone temporário de **1 minuto**, com anel de contagem regressiva (sinais sempre no tamanho 0,20). O radioman marca **Artilharia** / **Rajada aérea** com contagem até chegar e tempo restante; ao acabar, some sozinho. Um "pedido" pode ser atendido com um toque (vira chamado). Os tempos são **estimados e editáveis** (não são valores oficiais do jogo). Tudo funciona mesmo com a sala em somente leitura.
- **Atalhos rápidos**: clique direito no mapa (PC) ou segure o dedo (celular) abre o menu de ordens/sinais/apoio. **Dois dedos** movem/ampliam o mapa sem desenhar. Botão **Limpar tudo** no topo (com confirmação; ↶ desfaz).
- Desenho: mão livre, linha, **seta de movimento**, área circular ou quadrada, texto, borracha, ping (📣 / Alt+clique), grade de coordenadas (A1…), desfazer/refazer.
- **Sala em tempo real** (pareamento por servidor + código da sala + senha opcional): todos veem as marcações, cursores e pings uns dos outros. O host pode travar a edição (somente leitura).
- **Sem conexão?** Aba 💾 *Plano*: copie um **código de texto** (`MGP1:…`, cabe no Discord) ou salve/abra um **arquivo `.mgplan`**. Há também autosave local.

## Como a sala funciona
Todos se conectam a um pequeno servidor de salas (`server/relay.js`, Node.js):
1. **PC (Windows)**: abra o app → *Sala* → **Hospedar sala neste PC**. Ele mostra os endereços (ex.: `192.168.0.10:8765`) e o código da sala. Libere o app no Firewall do Windows quando perguntar.
2. **Android / outros**: *Sala* → informe `IP:8765`, o código e seu nome. Quem abrir `http://IP:8765` num navegador também entra (inclusive iPhone).
3. **Pela internet**: rode o servidor numa VPS (`npm install && npm start`, ou `PORT=8765 node server/cli.js`) e use `wss://seu-dominio` atrás de um proxy HTTPS, **ou** use uma VPN/rede virtual (Tailscale, ZeroTier) e o IP dela.

O primeiro a criar o código vira host e envia o plano atual; os demais recebem o plano (o plano local anterior de quem entra é guardado em backup). Edições são sincronizadas por objeto (último a editar vence) e reconectam sozinhas.

> Limitação atual: o app Android **entra** em salas, mas não **hospeda** uma (hospede no PC/servidor).

## Compilar
```bash
npm install
# Android (precisa JDK 21, Android SDK e Node >= 24)
npx cap sync android && cd android && ./gradlew assembleDebug
#   -> android/app/build/outputs/apk/debug/app-debug.apk
# Windows (gera dist/MapGenPlanner-v1.5.0-win32-x64.zip; roda em Linux/Mac/Win)
tools/build-desktop.sh win32
# Servidor / versão web
npm start
```
O workflow `.github/workflows/build.yml` gera o APK e o zip do Windows no GitHub Actions. O APK em `releases/` é assinado com a chave de debug (instalável direto; para a Play Store é preciso um keystore de release).

- **Ícones próprios**: botão "＋ Adicionar ícone" (aba Ícones) — escolha uma imagem, nome, grupo (existente ou novo) e se usa moldura colorida. Os ícones são enviados a todos na sala e vão junto no plano/código.

Estrutura: `www/` (app, HTML/JS puro), `server/` (salas), `desktop/` (Electron), `android/` (Capacitor), `tools/` (ícones e build).

## Transparência / segurança
- Código 100% aberto neste repositório (HTML/JS puro em `www/`, servidor em `server/relay.js`, shell desktop em `desktop/`). Não há telemetria, anúncios, contas nem chamadas a servidores de terceiros.
- O app só abre conexão de rede com o servidor de sala que **você** digita (`IP:porta`). Sem sala, funciona 100% offline.
- Permissões do Android: apenas `INTERNET` (para entrar na sala).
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
