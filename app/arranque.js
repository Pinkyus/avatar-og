// Arranque con Windows: un acceso directo "og" en la carpeta Inicio que abre
// og en segundo plano (--fondo: solo la bandeja, escuchando "Oye og").
// Se apaga desde la propia og (bandeja o menu) o desde "Aplicaciones de
// inicio" de Windows. La carpeta Inicio es real (no la virtualiza la app de Claude).
//
// Tambien la decision del lanzador (iniciar-og.cmd): que hacer si ya hay una
// og corriendo.
'use strict';
const fs = require('fs');
const path = require('path');

const NOMBRE = 'og.lnk';

function carpetaInicio() {
  return process.env.OG_INICIO
    || path.join(process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}
const rutaAcceso = () => path.join(carpetaInicio(), NOMBRE);

function datosAcceso(app = __dirname, electron = process.execPath) {
  return {
    target: electron,
    args: `"${app}" --fondo`,
    cwd: app,
    icon: path.join(app, 'icono.ico'),
    iconIndex: 0,
    description: 'og: te escucha si dices "Oye og"',
  };
}

function activo() { try { return fs.existsSync(rutaAcceso()); } catch { return false; } }

// shell: el de Electron (writeShortcutLink solo existe ahi)
function activar(shell) {
  fs.mkdirSync(carpetaInicio(), { recursive: true });
  const ok = shell.writeShortcutLink(rutaAcceso(), activo() ? 'replace' : 'create', datosAcceso());
  if (!ok) throw new Error('Windows no dejo crear el acceso directo en ' + carpetaInicio());
}
function desactivar() { fs.rmSync(rutaAcceso(), { force: true }); }

// vivas: pids de og corriendo; marca: lo que dejo la og nueva en og-vivo.json
function decidir({ vivas, marca, version, corridasActivas }) {
  if (!vivas.length) return 'abrir';
  const esNueva = marca && vivas.includes(marca.pid) && marca.version === version;
  if (esNueva) return 'abrir';
  return corridasActivas > 0 ? 'esperar' : 'reiniciar';
}

// electron.exe APP --solo-arranque activar|desactivar|leer  (lo usa iniciar-og.cmd
// y las pruebas). Escribe el resultado en OG_SALIDA si viene. Sale al terminar.
function cli(app) {
  const { shell } = require('electron');
  const accion = process.argv[process.argv.indexOf('--solo-arranque') + 1] || 'leer';
  let error = null;
  try {
    if (accion === 'activar') activar(shell);
    else if (accion === 'desactivar') desactivar();
  } catch (e) { error = e.message; }
  let acceso = null;
  try { if (activo()) acceso = shell.readShortcutLink(rutaAcceso()); } catch {}
  const r = { accion, activo: activo(), ruta: rutaAcceso(), acceso, error };
  if (process.env.OG_SALIDA) fs.writeFileSync(process.env.OG_SALIDA, JSON.stringify(r, null, 2));
  else process.stdout.write(JSON.stringify(r) + '\n');
  app.exit(error ? 1 : 0);
}

module.exports = { carpetaInicio, rutaAcceso, datosAcceso, activo, activar, desactivar, decidir, cli, NOMBRE };
