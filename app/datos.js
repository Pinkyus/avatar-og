// Donde og guarda cada cosa. Un solo lugar, para no tener rutas repartidas.
//
// - DATOS (~/.og): lo operativo — corridas, uso, token, conexiones, la "casa"
//   del cerebro. Fuera de AppData a proposito: la app de Claude virtualiza
//   AppData para los procesos que lanza, y og se prueba desde ahi.
// - BOT (OneDrive): lo que Davis lee y edita — memoria.md (indice), la carpeta
//   memoria/, el diario. El bot de Telegram tambien lee memoria.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const HOME = os.homedir();
const DATOS = process.env.OG_DATOS || path.join(HOME, '.og');
// OG_BOT: solo para pruebas (memoria y diario en una carpeta aparte)
const BOT = process.env.OG_BOT || path.join(HOME, 'OneDrive', 'Documentos', 'Starog', 'Automatización', 'bot-telegram');
const APP = __dirname;

const R = {
  HOME, DATOS, BOT, APP,
  CASA: path.join(DATOS, 'casa'),                    // cwd del cerebro: su CLAUDE.md
  CORRIDAS: path.join(DATOS, 'corridas'),            // una carpeta por corrida
  PROYECTOS: process.env.OG_PROYECTOS || path.join(HOME, 'og-proyectos'),   // donde create_project crea cosas nuevas
  USO: path.join(DATOS, 'uso.json'),
  CONEXIONES: path.join(DATOS, 'conexiones.json'),   // servidores MCP que Davis agrega
  TOKEN: path.join(DATOS, 'token'),
  PUERTO: path.join(DATOS, 'puerto'),
  MEMORIA_INDICE: path.join(BOT, 'memoria.md'),
  MEMORIA_DIR: path.join(BOT, 'memoria'),
  PROYECTOS_NOTAS: path.join(BOT, 'memoria', 'proyectos'),
  BITACORA: path.join(BOT, 'memoria', 'bitacora'),
  DIARIO: path.join(BOT, 'diario.md'),
  // OG_CLAUDE: solo para pruebas y solo en una og aislada (OG_PERFIL), como OG_PRUEBA_JS: una variable
  // olvidada no le esconde a la og de verdad las sesiones reales de Davis
  CLAUDE_RAICES: process.env.OG_CLAUDE && process.env.OG_PERFIL ? [process.env.OG_CLAUDE] : [path.join(HOME, '.claude'), path.join(HOME, '.claude-orcha')],
  ELECTRON: process.execPath,                         // electron.exe: tambien corre og-mcp.js
};

function preparar() {
  for (const d of [R.DATOS, R.CASA, R.CORRIDAS, R.MEMORIA_DIR, R.PROYECTOS_NOTAS, R.BITACORA]) {
    fs.mkdirSync(d, { recursive: true });
  }
  // La personalidad: la plantilla de la app se copia UNA vez; despues Davis
  // edita la copia y nunca se pisa (como jarvis_home/CLAUDE.md).
  const persona = path.join(R.CASA, 'CLAUDE.md');
  if (!fs.existsSync(persona)) fs.copyFileSync(path.join(APP, 'casa', 'CLAUDE.md'), persona);
  // Token para que solo og-mcp.js (y nadie mas en la red) llame al servidor
  if (!fs.existsSync(R.TOKEN)) fs.writeFileSync(R.TOKEN, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
  if (!fs.existsSync(R.CONEXIONES)) fs.writeFileSync(R.CONEXIONES, JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
}

const leerTexto = (ruta) => fs.readFileSync(ruta, 'utf8').replace(/^﻿/, '');
const leerJSON = (ruta, defecto) => { try { return JSON.parse(leerTexto(ruta)); } catch { return defecto; } };
// Escritura atomica: archivo temporal + rename. Un lector nunca ve un JSON a medias.
function escribirJSON(ruta, datos) {
  const tmp = ruta + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(datos, null, 2));
  fs.renameSync(tmp, ruta);
}

module.exports = { ...R, preparar, leerTexto, leerJSON, escribirJSON };
