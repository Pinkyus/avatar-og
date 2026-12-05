// Un proceso Python que queda vivo (oido.py, voz.py). Imprime {"listo": true}
// al estar cargado y despues una linea JSON por cada pedido, en orden.
// Las lineas con "evento" (por ejemplo {"evento":"despertar"} del oido) no
// son respuestas: van a alEvento y no se comen la respuesta de nadie.
'use strict';
const { spawn } = require('child_process');
const path = require('path');

const PY = path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'),
  'Programs', 'Python', 'Python312', 'python.exe');

function procesoVivo(script, traza, { cmd = PY, args = null, env = process.env, alEvento = () => {}, alTerminar = () => {} } = {}) {
  let proc = null, listo = null;
  const esperando = [];   // FIFO: las respuestas llegan en el mismo orden que los pedidos
  return {
    get vivo() { return Boolean(proc); },
    iniciar() {
      if (listo) return listo;
      listo = new Promise((resolve, reject) => {
        const p = spawn(cmd, args || [path.join(__dirname, script)], { windowsHide: true, env });
        proc = p;
        let buf = '';
        p.stdout.setEncoding('utf8');
        p.stdout.on('data', (d) => {
          buf += d;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const linea = buf.slice(0, i); buf = buf.slice(i + 1);
            let m; try { m = JSON.parse(linea); } catch { continue; }
            if (m.listo) resolve();
            else if (m.evento) { try { alEvento(m); } catch (e) { traza(script + ' evento: ' + e.message); } }
            else if (esperando.length) esperando.shift()(m);
          }
        });
        p.stderr.on('data', (d) => traza(script + ': ' + String(d).trim().slice(0, 300)));
        p.stdin.on('error', () => {});
        p.on('error', (e) => traza(script + ' no arranco: ' + e.message));
        p.on('exit', (c) => {
          traza(script + ' termino ' + c);
          if (proc === p) { proc = null; listo = null; }
          while (esperando.length) esperando.shift()({});
          reject(new Error(script + ' no arranco'));
          try { alTerminar(c); } catch {}
        });
      });
      listo.catch(() => {});
      return listo;
    },
    // linea: lo que se escribe en stdin (oido.py quiere una ruta, voz.py JSON)
    pedir(linea) {
      return new Promise((resolve) => {
        if (!proc) return resolve({});
        esperando.push(resolve);
        proc.stdin.write(linea + '\n');
      });
    },
    // un comando que no espera respuesta (las respuestas llegan como evento)
    enviar(linea) { if (proc) proc.stdin.write(linea + '\n'); },
    cerrar() {
      if (proc) { try { proc.kill(); } catch {} }
      proc = null; listo = null;
      while (esperando.length) esperando.shift()({});
    },
  };
}

module.exports = { procesoVivo, PY };
