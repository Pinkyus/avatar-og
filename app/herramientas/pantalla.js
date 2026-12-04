// Los ojos de og sobre el PC de Davis, como screen.py de JARVIS, con dos
// precios muy distintos:
//  1. what_is_on_screen: que ventana esta al frente y como se llaman las demas.
//     Sin pixeles. Casi siempre alcanza.
//  2. look_at_screen: una captura que el cerebro VE (bloque de imagen MCP).
//
// Es una camara apuntando a la vida de Davis: nada de esto corre solo, con
// temporizador ni "por si acaso". Solo cuando el lo pide en ese turno.
const { desktopCapturer, screen } = require('electron');
const { execFile } = require('child_process');

// La lista de ventanas sale de PowerShell + user32 (titulo de la ventana al
// frente). Argumentos en lista y script fijo: no se interpola nada de afuera.
const SCRIPT_VENTANAS = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class OgVentanas {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
}
"@
$pid0 = 0; [void][OgVentanas]::GetWindowThreadProcessId([OgVentanas]::GetForegroundWindow(), [ref]$pid0)
Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object {
  $frente = if ($_.Id -eq $pid0) { '1' } else { '0' }
  "$frente|$($_.ProcessName)|$($_.MainWindowTitle)"
}`;

function what_is_on_screen() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT_VENTANAS],
      { windowsHide: true, timeout: 12000, maxBuffer: 1024 * 1024 }, (err, out) => {
        const filas = String(out || '').split(/\r?\n/).map((l) => l.split('|')).filter((p) => p.length >= 3);
        if (!filas.length) return resolve({ ok: false, text: 'No pude leer las ventanas abiertas.' + (err ? ' ' + err.message : '') });
        const frente = filas.find((p) => p[0] === '1');
        const otras = filas.filter((p) => p[0] !== '1').map((p) => `${p.slice(2).join('|')} (${p[1]})`).slice(0, 25);
        resolve({
          ok: true,
          text: (frente ? `Al frente: ${frente.slice(2).join('|')} (${frente[1]}).\n` : '') + `Otras ventanas abiertas:\n- ${otras.join('\n- ')}`,
        });
      });
  });
}

async function look_at_screen({ display }) {
  const pantallas = screen.getAllDisplays();
  const i = Math.max(1, Math.min(pantallas.length, Number(display) || 1)) - 1;
  const d = display ? pantallas[i] : screen.getPrimaryDisplay();
  const escala = Math.min(1, 1600 / (d.size.width * d.scaleFactor));
  const tam = { width: Math.round(d.size.width * d.scaleFactor * escala), height: Math.round(d.size.height * d.scaleFactor * escala) };
  const fuentes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: tam });
  const f = fuentes.find((s) => String(s.display_id) === String(d.id)) || fuentes[i] || fuentes[0];
  if (!f || f.thumbnail.isEmpty()) return { ok: false, text: 'No pude capturar la pantalla.' };
  return {
    ok: true,
    text: `Captura de la pantalla ${i + 1} de ${pantallas.length}.`,
    image: { data: f.thumbnail.toPNG().toString('base64'), mimeType: 'image/png' },
  };
}

module.exports = { handlers: { what_is_on_screen, look_at_screen } };
