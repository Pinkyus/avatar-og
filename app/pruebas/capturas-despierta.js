// Capturas del panel compacto al despertar (y del orbe al doble en la llamada),
// con og aislada: despierta por OG_PRUEBA_DESPERTAR (sin depender de que Whisper
// oiga "og") y el microfono de la ventana es silencio (OG_MIC_FALSO).
// ELECTRON_RUN_AS_NODE=1 electron.exe pruebas/capturas-despierta.js [salida]  (desde app/)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const APP = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-cap-despierta-'));
const SALIDA = process.argv[2] || path.join(dir, 'salida');
for (const d of ['perfil', 'datos', 'bot', 'Inicio', 'cap', 'claude', 'proyectos']) fs.mkdirSync(path.join(dir, d));
fs.mkdirSync(SALIDA, { recursive: true });
fs.writeFileSync(path.join(dir, 'ajustes.json'), JSON.stringify({ escuchar: true }));   // viene apagado por defecto
// 3 s de silencio, 16 kHz mono
const n = 16000 * 3, wav = Buffer.alloc(44 + n * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
fs.writeFileSync(path.join(dir, 'silencio.wav'), wav);
const e = { ...process.env, OG_PERFIL: path.join(dir, 'perfil'), OG_DATOS: path.join(dir, 'datos'), OG_BOT: path.join(dir, 'bot'), OG_INICIO: path.join(dir, 'Inicio'),
  OG_CLAUDE: path.join(dir, 'claude'), OG_PROYECTOS: path.join(dir, 'proyectos'), OG_SIN_BOT: '1', OG_SIN_VIGILANTE: '1', OG_SIN_ARRANQUE: '1', OG_CEREBRO_FALSO: '1', OG_AJUSTES: path.join(dir, 'ajustes.json'),
  OG_TRAZA: path.join(dir, 'og.log'), OG_CAPTURA: path.join(dir, 'cap'), OG_PRUEBA_ESPERA: '5000', OG_PRUEBA_DESPERTAR: '5000',
  OG_MODELOS: path.join(os.homedir(), '.og', 'modelos'), OG_OIDO_FUENTE: ';', OG_MIC_FALSO: path.join(dir, 'silencio.wav'),
  OG_PRUEBA_JS: JSON.stringify(['1', '1', '1', '1']) };
delete e.ELECTRON_RUN_AS_NODE;
const p = spawn(process.execPath, [APP, '--fondo'], { env: e, stdio: 'ignore' });
const fin = setTimeout(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']), 45000);
const mirar = setInterval(() => { if (fs.existsSync(path.join(dir, 'cap', 'og-5.png'))) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); }, 1000);
p.on('exit', () => {
  clearTimeout(fin); clearInterval(mirar);
  for (const f of fs.readdirSync(path.join(dir, 'cap'))) fs.copyFileSync(path.join(dir, 'cap', f), path.join(SALIDA, f));
  const t = fs.readFileSync(path.join(dir, 'og.log'), 'utf8');
  console.log(t.split('\n').filter((l) => /despertar|llamada|ventana/.test(l)).slice(-8).join('\n'));
  console.log('capturas: ' + SALIDA);
});
