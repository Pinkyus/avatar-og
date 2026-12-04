// El comando unico (iniciar-og.cmd lo corre con electron como Node antes de
// abrir og):
//   1. prepara lo que falte (paquetes de Python y modelos), mostrando el avance
//   2. deja puesto el arranque con Windows (salvo que Davis lo haya apagado)
//   3. si ya corre una og VIEJA (sin "Oye og") la reinicia; pero si esa og
//      tiene corridas o builds en curso NO la toca (los mataria) y lo dice
// Despues iniciar-og.cmd abre og. Sale con 0 (todo bien) o 1 (algo fallo).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const APP = __dirname;
const ELECTRON = process.execPath;
const DATOS = process.env.OG_DATOS || path.join(os.homedir(), '.og');
const { PY } = require('./proceso-vivo');
const arranque = require('./arranque');
const VERSION = require('./package.json').version;

const escribir = (t) => process.stdout.write(t);
const linea = (t) => escribir('\r' + t.padEnd(70).slice(0, 78));

function preparar() {
  return new Promise((resolve) => {
    escribir('  Revisando lo que necesita el oido de og...\n');
    const p = spawn(PY, [path.join(APP, 'preparar.py')], { windowsHide: true });
    let buf = '', error = '', huboAvance = false;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(l); } catch { continue; }
        if (m.paso) { huboAvance = true; linea(`  ${m.paso}  ${m.pct || 0}%`); }
        if (m.error) error = m.error;
      }
    });
    p.on('error', (e) => { error = 'no encuentro Python (' + e.message + ')'; });
    p.on('close', (c) => {
      if (huboAvance) escribir('\n');
      if (c === 0 && !error) { escribir('  Listo: oido y voz preparados.\n'); resolve(true); }
      else { escribir(`  No pude preparar todo: ${error || 'codigo ' + c}. og abre igual y lo reintenta sola.\n`); resolve(false); }
    });
  });
}

function ajustes() { try { return JSON.parse(fs.readFileSync(path.join(APP, 'ajustes.json'), 'utf8')); } catch { return {}; } }

function ponerArranque() {
  if (ajustes().arranqueWindows === false) { escribir('  Arranque con Windows: apagado por ti (se respeta).\n'); return; }
  const salida = path.join(os.tmpdir(), `og-arranque-${process.pid}.json`);
  const env = { ...process.env, OG_SALIDA: salida };
  delete env.ELECTRON_RUN_AS_NODE;
  spawnSync(ELECTRON, [APP, '--solo-arranque', 'activar'], { env, timeout: 30000, windowsHide: true });
  let r = {};
  try { r = JSON.parse(fs.readFileSync(salida, 'utf8')); fs.rmSync(salida, { force: true }); } catch {}
  escribir(r.activo ? '  Arranque con Windows: listo (og queda en la bandeja escuchando "Oye og").\n'
    : `  No pude dejar el arranque con Windows${r.error ? ': ' + r.error : ''}.\n`);
}

// og corriendo: el proceso principal de electron.exe con esta app (no sus
// procesos hijos --type=..., ni og-mcp.js, ni este lanzador).
function ogVivas() {
  const ps = `Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | ForEach-Object { "$($_.ProcessId)|$($_.CommandLine)" }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const app = path.resolve(APP).toLowerCase();
  const pids = [];
  for (const l of String(r.stdout || '').split(/\r?\n/)) {
    const i = l.indexOf('|');
    if (i < 0) continue;
    const pid = Number(l.slice(0, i)), cmd = l.slice(i + 1).toLowerCase();
    if (!pid || pid === process.pid || cmd.includes('--type=') || cmd.includes('--solo-arranque')) continue;
    if (/og-mcp\.js|lanzar\.js|pruebas[\\/]/.test(cmd)) continue;
    if (cmd.includes(app)) pids.push(pid);
  }
  return pids;
}

function vive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }

function corridasActivas() {
  const dir = path.join(DATOS, 'corridas');
  let n = 0;
  let ids = [];
  try { ids = fs.readdirSync(dir); } catch { return 0; }
  for (const id of ids) {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(dir, id, 'estado.json'), 'utf8'));
      if (['en_cola', 'corriendo'].includes(c.estado) && (!c.pid || vive(c.pid))) n++;
    } catch {}
  }
  return n;
}

function marca() { try { return JSON.parse(fs.readFileSync(path.join(DATOS, 'og-vivo.json'), 'utf8')); } catch { return null; } }

function esperarQueMuera(pid, ms) {
  const fin = Date.now() + ms;
  while (Date.now() < fin && vive(pid)) spawnSync('cmd.exe', ['/c', 'ping -n 2 127.0.0.1 >nul'], { windowsHide: true });
  return !vive(pid);
}

async function main() {
  escribir('\n  og\n  ──\n');
  await preparar();
  ponerArranque();
  // OG_PERFIL (pruebas): instancia aislada, nunca toca la og de verdad
  if (process.env.OG_PERFIL) return 0;
  const vivas = ogVivas();
  const activas = vivas.length ? corridasActivas() : 0;
  const d = arranque.decidir({ vivas, marca: marca(), version: VERSION, corridasActivas: activas });
  if (d === 'reiniciar') {
    escribir('  Hay una og antigua abierta: la cierro para abrir la nueva.\n');
    for (const pid of vivas) {
      spawnSync('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true });
      esperarQueMuera(pid, 10000);
    }
  } else if (d === 'esperar') {
    escribir(`  Hay una og antigua abierta con ${activas} trabajo(s) en curso: no la cierro para no cortarlos.\n`
      + '  La og nueva (con "Oye og") se activa sola al reiniciar el PC, o vuelve a correr este comando cuando terminen.\n');
  }
  escribir('  Abriendo og...\n\n');
  return 0;
}

if (require.main === module) main().then((c) => process.exit(c), (e) => { escribir('  Error: ' + e.message + '\n'); process.exit(1); });

module.exports = { ogVivas, corridasActivas };
