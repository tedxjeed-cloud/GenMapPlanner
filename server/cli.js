#!/usr/bin/env node
'use strict';
// Uso: node server/cli.js [porta]   (ou PORT=8765 npm start)
const { startRelay } = require('./relay');
const port = Number(process.argv[2] || process.env.PORT || 8765);
startRelay({ port, log: (m) => console.log(new Date().toISOString(), m) }).then((s) => {
  console.log(`General's Map Planner — servidor de salas rodando na porta ${s.port}`);
  console.log('Endereços para os jogadores (mesma rede / VPN):');
  for (const ip of s.addresses()) console.log(`  app web: http://${ip}:${s.port}    |    no app: ${ip}:${s.port}`);
}).catch((e) => { console.error('Falha ao iniciar:', e.message); process.exit(1); });
