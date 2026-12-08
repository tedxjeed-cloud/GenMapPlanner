# MapGen Planner

Planejador de estratégia sobre mapas de jogos (Arma Reforger e similares): posicione cada tropa no mapa, desenhe rotas/setas/áreas e compartilhe o plano com o grupo em tempo real — **Android e Windows (e navegador) na mesma sala**.

## Recursos
- **Mapas**: 2 mapas embutidos (`www/maps/`) + abrir qualquer imagem do dispositivo.
- **Upscale / resolução**: 1× a 8× (ampliação em passos + nitidez opcional), alterável a qualquer momento. As marcações usam coordenadas do mapa original, então mudar a resolução nunca desloca nada. Zoom até 24× e arrastar com mouse/toque (pinça no celular).
- **25 ícones táticos** (estilo simbologia militar): fuzileiro, TL/SL/PL, comandante, AT, MG, AR, granadeiro, DM, sniper, recon, rádio (RTO), médico, engenheiro, suprimentos, tanque, blindado, caminhão, veículo leve, ponto de encontro, objetivo, CP, perigo/IED. 8 cores (vermelho = inimigo, losango).
- Cada unidade tem **rótulo, jogador responsável, direção e observações**. Aba **Posições** lista tudo; "só as minhas" mostra onde *você* deve ficar (suas unidades ganham um anel dourado no mapa).
- Desenho: mão livre, linha, **seta de movimento**, área circular, texto, borracha, ping (📣 / Alt+clique), grade de coordenadas (A1…), desfazer/refazer.
- **Sala em tempo real** (pareamento por servidor + código da sala + senha opcional): todos veem as marcações, cursores e pings uns dos outros. O host pode travar a edição (somente leitura).
- **Sem conexão?** Aba 💾 *Plano*: copie um **código de texto** (`MGP1:…`, cabe no Discord/WhatsApp) ou salve/abra um **arquivo `.mgplan`**. Há também autosave local.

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
# Windows (gera dist/MapGenPlanner-win32-x64.zip; roda em Linux/Mac/Win)
tools/build-desktop.sh win32
# Servidor / versão web
npm start
```
O workflow `.github/workflows/build.yml` gera o APK e o zip do Windows no GitHub Actions. O APK em `releases/` é assinado com a chave de debug (instalável direto; para a Play Store é preciso um keystore de release).

- **Ícones próprios**: botão "＋ Adicionar ícone" (aba Ícones) — escolha uma imagem, nome, grupo (existente ou novo) e se usa moldura colorida. Os ícones são enviados a todos na sala e vão junto no plano/código.

Estrutura: `www/` (app, HTML/JS puro), `server/` (salas), `desktop/` (Electron), `android/` (Capacitor), `tools/` (ícones e build).
