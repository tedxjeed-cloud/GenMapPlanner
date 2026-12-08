# Diretório de códigos (Cloudflare Worker)
Guarda só `FM-1234 → https://xxxx.trycloudflare.com` por 6 h. Não vê dados do jogo.
Rotas: `POST /api/register`, `PUT|DELETE /api/register/FM-1234`, `GET /api/resolve/FM-1234`, `GET /FM-1234` (redireciona).
Só aceita endereços `*.trycloudflare.com`; limites simples por IP.

## Publicar (uma vez, no PowerShell)
```powershell
winget install OpenJS.NodeJS.LTS        # se ainda não tiver o Node (feche e reabra o PowerShell depois)
git clone -b claude/strategy-planner-maps-fkfv15 https://github.com/tedxjeed-cloud/MapGenPlannerCC
cd MapGenPlannerCC\worker
npx wrangler login                       # abre o navegador: clique em Permitir
npx wrangler kv namespace create CODES   # mostra um "id": copie e cole em wrangler.toml (COLE_AQUI_O_ID_DO_KV)
npx wrangler deploy                      # mostra o endereço https://mapgen-planner.SEU-NOME.workers.dev
```
Depois coloque esse endereço em `www/config.json` (`"directory"`) e gere o app de novo.
