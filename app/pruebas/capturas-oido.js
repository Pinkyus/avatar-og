// Capturas del chip y menu de "Oye og" en sus estados, con og aislada.
// ELECTRON_RUN_AS_NODE=1 electron.exe pruebas/capturas-oido.js [salida]  (desde app/; por defecto docs/voz/capturas)
// El chat se vacia antes de capturar: el repo es publico y el diario es de Davis.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const APP = path.join(__dirname, '..');
const SALIDA = process.argv[2] || path.join(APP, '..', 'docs', 'voz', 'capturas');
fs.mkdirSync(SALIDA, { recursive: true });
const LIMPIAR = "document.getElementById('hilo').innerHTML='';";
const MENU = "document.getElementById('btnMenu').click()";
const CERRAR = "document.getElementById('menu').classList.remove('abierto')";

function lanzar(nombre, env, pasos, segundos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-cap-' + nombre + '-'));
  for (const d of ['perfil', 'datos', 'bot', 'Inicio', 'cap', 'modelos-vacio', 'claude', 'proyectos']) fs.mkdirSync(path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'ajustes.json'), JSON.stringify({ escuchar: true })); // viene apagado por defecto
  const e = { ...process.env, OG_PERFIL: path.join(dir, 'perfil'), OG_DATOS: path.join(dir, 'datos'), OG_BOT: path.join(dir, 'bot'), OG_INICIO: path.join(dir, 'Inicio'),
    OG_SIN_BOT: '1', OG_SIN_VIGILANTE: '1', OG_SIN_ARRANQUE: '1', OG_CEREBRO_FALSO: '1', OG_AJUSTES: path.join(dir, 'ajustes.json'),
    OG_CLAUDE: path.join(dir, 'claude'), OG_PROYECTOS: path.join(dir, 'proyectos'),   // el tablero sale en la captura: nada real
    OG_TRAZA: path.join(dir, 'og.log'), OG_CAPTURA: path.join(dir, 'cap'), OG_PRUEBA_ESPERA: '2500',
    OG_MODELOS: path.join(os.homedir(), '.og', 'modelos'), OG_OIDO_FUENTE: ';', OG_PRUEBA_JS: JSON.stringify(pasos), ...env };
  for (const k of Object.keys(env)) if (env[k] === '@vacio') e[k] = path.join(dir, 'modelos-vacio');
  delete e.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [APP], { env: e, stdio: 'ignore' });
    const fin = setTimeout(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']), segundos * 1000);
    p.on('exit', () => {
      clearTimeout(fin);
      for (const f of fs.readdirSync(path.join(dir, 'cap'))) fs.copyFileSync(path.join(dir, 'cap', f), path.join(SALIDA, nombre + '-' + f));
      console.log(nombre, fs.readFileSync(path.join(dir, 'og.log'), 'utf8').split('\n').filter((l) => /oido|preparar|despertar:/.test(l)).slice(-6).join('\n  '));
      resolve();
    });
  });
}

(async () => {
  // escuchando: chip, menu; luego pausa 1 h y menu
  await lanzar('escuchando', {}, [LIMPIAR + 'new Promise(r => setTimeout(r, 20000))', MENU, CERRAR + ";og.pausarEscucha(3600000)", MENU], 60);
  // preparando: sin modelos y la descarga no llega (puerto cerrado): queda reintentando
  await lanzar('preparando', { OG_MODELOS: '@vacio', OG_URL_MODELOS: 'http://127.0.0.1:9/' }, [LIMPIAR + 'new Promise(r => setTimeout(r, 6000))', MENU], 40);
})();
