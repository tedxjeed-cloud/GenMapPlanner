// Simulação: tropas, armas, veículos e comandos. Distâncias em metros, tempos em segundos.
// Nada aqui é dado oficial do jogo: são valores de equilíbrio para a simulação.

export const SIDES = [
  { id: 0, name: 'NATO', color: '#2f7de1', own: '#2f7de1' },
  { id: 1, name: 'PACT', color: '#d63b3b', own: '#d9463f' }, // "own": vermelho com moldura de aliado (quando é o seu lado)
];
export const MAX_UNITS = 40;

// armas: alcance, chance de acerto perto/longe (por rajada), intervalo, supressão, fração que mata
export const WEAPONS = {
  carbine: { range: 150, p0: 0.15, p1: 0.03, cd: 1.6, supp: 0.03, kill: 0.4, shots: 2 },
  rifle:   { range: 300, p0: 0.20, p1: 0.035, cd: 1.7, supp: 0.05, kill: 0.45, shots: 3 },
  ar:      { range: 300, p0: 0.26, p1: 0.05, cd: 1.3, supp: 0.10, kill: 0.45, shots: 5 },
  mg:      { range: 480, p0: 0.30, p1: 0.07, cd: 1.1, supp: 0.17, kill: 0.45, shots: 8, deploy: true },
  dm:      { range: 450, p0: 0.42, p1: 0.16, cd: 2.6, supp: 0.12, kill: 0.55, shots: 1 },
  sniper:  { range: 650, p0: 0.72, p1: 0.32, cd: 6.5, supp: 0.35, kill: 0.75, shots: 1, aim: 2.5, deploy: true },
  coax:    { range: 280, p0: 0.24, p1: 0.06, cd: 1.1, supp: 0.15, kill: 0.45, shots: 6 },
};

// tropas a pé. speed é multiplicador; spot = alcance de observação
export const UNITS = {
  rifle:  { name: 'Fuzileiro', short: 'Fz', weapon: 'rifle', spot: 300, frag: 2, smoke: 1 },
  tl:     { name: 'Líder de equipe', short: 'TL', weapon: 'rifle', spot: 330, frag: 2, smoke: 1, aura: 20 },
  sl:     { name: 'Líder de esquadrão', short: 'SL', weapon: 'rifle', spot: 360, frag: 1, smoke: 2, aura: 35 },
  pl:     { name: 'Líder de pelotão', short: 'PL', weapon: 'rifle', spot: 380, smoke: 2, aura: 50 },
  cmd:    { name: 'Comandante', short: 'CMD', weapon: 'carbine', spot: 480, smoke: 1, aura: 60, radio: true },
  at:     { name: 'Anti-tanque', short: 'AT', weapon: 'carbine', spot: 300, rocket: 4, smoke: 1, slow: 0.9 },
  mg:     { name: 'Metralhadora', short: 'MG', weapon: 'mg', spot: 320, slow: 0.82 },
  ar:     { name: 'Fuzileiro automático', short: 'AR', weapon: 'ar', spot: 300, frag: 1, slow: 0.92 },
  gl:     { name: 'Granadeiro', short: 'GL', weapon: 'rifle', spot: 310, gl: 6, smoke: 2 },
  dm:     { name: 'Atirador designado', short: 'DM', weapon: 'dm', spot: 430 },
  sniper: { name: 'Sniper', short: 'SNP', weapon: 'sniper', spot: 520, stealth: 0.6 },
  recon:  { name: 'Reconhecimento', short: 'RCN', weapon: 'carbine', spot: 580, smoke: 2, stealth: 0.65, fast: 1.1 },
  radio:  { name: 'Operador de rádio', short: 'RTO', weapon: 'rifle', spot: 340, smoke: 1, radio: true },
  medic:  { name: 'Médico', short: 'MED', weapon: 'carbine', spot: 300, smoke: 3, medic: true },
  eng:    { name: 'Engenheiro', short: 'ENG', weapon: 'rifle', spot: 300, frag: 2, smoke: 1, eng: true, build: 3 },
  supply: { name: 'Suprimentos', short: 'SUP', weapon: 'carbine', spot: 300, supply: true, slow: 0.9 },
  crew:   { name: 'Tripulante', short: 'TRP', weapon: 'carbine', spot: 280 },
};

// veículos. armored = só AT causa dano. speed em m/s: estrada / campo
export const VEHICLES = {
  apc:   { name: 'IFV', short: 'IFV', armored: true, crew: ['driver', 'gunner'], seats: 8, road: 13, off: 7, turn: 70, spot: 380, cannon: { range: 340, cd: 2.4, blast: 3.5, lethal: 0.4, speed: 700 }, coax: true, size: 6 },
  jeep:  { name: 'Veículo leve', short: 'VL', armored: false, crew: ['driver', 'gunner'], seats: 2, road: 15, off: 7, turn: 100, spot: 340, coax: true, hp: 70, size: 4 },
  truck: { name: 'Caminhão', short: 'CAM', armored: false, crew: ['driver'], seats: 10, road: 12, off: 5, turn: 60, spot: 300, hp: 110, size: 6 },
};

export const ROCKET = { range: 320, aim: 2.4, cd: 8, speed: 130 };
export const FRAG = { range: 35, blast: 8, lethal: 0.75, fuse: 1.8 };
export const GL = { range: 240, blast: 5, lethal: 0.42, cd: 9 };
export const SMOKE = { range: 35, radius: 11, dur: 30 };

export const SUPPORT = {
  arty:  { name: 'Artilharia', delay: 15, charges: 2, cd: 60 },
  asmoke:{ name: 'Fumaça de artilharia', delay: 10, charges: 2, cd: 25 },
  air:   { name: 'Ataque aéreo', delay: 12, charges: 1, cd: 60 },
};

// composições prontas (total = infantaria + tripulações)
export const PRESETS = {
  pelotao:   { name: 'Pelotão completo', units: { cmd: 1, radio: 1, recon: 1, sniper: 1, sl: 3, tl: 3, mg: 3, ar: 3, gl: 3, at: 5, medic: 3, eng: 2, rifle: 6, dm: 1 }, vehicles: { apc: 2 } },
  infantaria:{ name: 'Só infantaria', units: { cmd: 1, radio: 2, recon: 2, sniper: 2, sl: 3, tl: 3, mg: 4, ar: 3, gl: 3, at: 5, medic: 4, eng: 1, rifle: 5, dm: 2 }, vehicles: {} },
  blindados: { name: 'Força blindada', units: { cmd: 1, radio: 1, recon: 1, sl: 2, mg: 2, ar: 2, gl: 2, at: 5, medic: 2, eng: 4, rifle: 6 }, vehicles: { apc: 6 } },
  pequena:   { name: 'Patrulha pequena', units: { radio: 1, sl: 1, mg: 1, ar: 1, gl: 1, at: 2, medic: 1, rifle: 4, recon: 1, eng: 1 }, vehicles: { apc: 1 } },
};
export const crewOf = (vehicles) => Object.entries(vehicles || {}).reduce((n, [k, v]) => n + (VEHICLES[k]?.crew.length || 0) * v, 0);
export const totalOf = (army) => Object.values(army.units || {}).reduce((a, b) => a + b, 0) + crewOf(army.vehicles);

export const SQUADS = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
