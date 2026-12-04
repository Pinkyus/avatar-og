// La memoria de og: una carpeta de Markdown que Davis puede abrir y editar.
// Como jarvis_memory.py: un hecho por archivo (se corrige o borra uno sin
// tocar los demas), y memoria.md es el indice que el cerebro ve siempre (y que
// el bot de Telegram tambien inyecta). Nada aqui borra: se crea o se agrega.
//
//   memoria.md                     indice (una linea por hecho)
//   memoria/<fecha>-<tema>.md      un hecho, con su detalle
//   memoria/proyectos/<p>.md       historia de cada proyecto (project_note)
//   memoria/bitacora/<fecha>.md    notas de traspaso (write_journal)
const fs = require('fs');
const path = require('path');
const D = require('../datos');
const { normal } = require('./proyectos');

const hoy = () => new Date().toISOString().slice(0, 10);
const ahora = () => new Date().toLocaleString('es-CL', { hour12: false });
const slug = (s) => normal(s).split(' ').filter(Boolean).slice(0, 7).join('-').slice(0, 60) || 'nota';
const una = (s, n = 200) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function remember({ title, body, hook }) {
  const t = una(title, 160);
  if (!t) return { ok: false, text: 'Me falta el hecho que guardar.' };
  fs.mkdirSync(D.MEMORIA_DIR, { recursive: true });
  let nombre = `${hoy()}-${slug(t)}.md`;
  let i = 2;
  while (fs.existsSync(path.join(D.MEMORIA_DIR, nombre))) nombre = `${hoy()}-${slug(t)}-${i++}.md`;
  const texto = `---\ntitulo: ${t}\nfecha: ${hoy()}\n---\n\n${String(body || '').trim()}\n`;
  fs.writeFileSync(path.join(D.MEMORIA_DIR, nombre), texto, 'utf8');
  // Indice: una linea. Lo que se agrega al final; nunca se reescribe lo de Davis.
  const linea = `- ${t}${hook ? ' — ' + una(hook, 80) : ''} (${hoy()}) [detalle: memoria/${nombre}]\n`;
  let previo = '';
  try { previo = D.leerTexto(D.MEMORIA_INDICE); } catch {}
  fs.appendFileSync(D.MEMORIA_INDICE, (previo && !previo.endsWith('\n') ? '\n' : '') + linea, 'utf8');
  return { ok: true, text: `Guardado: "${t}".` };
}

function project_note({ project, note }) {
  const p = una(project, 60);
  const n = String(note || '').trim();
  if (!p || !n) return { ok: false, text: 'Me falta el proyecto o la nota.' };
  fs.mkdirSync(D.PROYECTOS_NOTAS, { recursive: true });
  const archivo = path.join(D.PROYECTOS_NOTAS, `${slug(p)}.md`);
  const cabeza = fs.existsSync(archivo) ? '' : `# ${p}\n\nHistoria del proyecto, escrita por og despues de cada trabajo.\n`;
  fs.appendFileSync(archivo, `${cabeza}\n## ${ahora()}\n\n${n}\n`, 'utf8');
  return { ok: true, text: `Anotado en la historia de ${p}.` };
}

function write_journal({ text, reason }) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, text: 'La nota esta vacia.' };
  fs.mkdirSync(D.BITACORA, { recursive: true });
  const archivo = path.join(D.BITACORA, `${hoy()}.md`);
  fs.appendFileSync(archivo, `\n## ${ahora()}${reason ? ' — ' + una(reason, 80) : ''}\n\n${t}\n`, 'utf8');
  return { ok: true, text: 'Nota de traspaso escrita.' };
}

// Todos los .md de la memoria (indice incluido), para buscar.
function archivos() {
  const out = [D.MEMORIA_INDICE];
  const recorrer = (dir, prof) => {
    if (prof > 3) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = path.join(dir, e.name);
      if (e.isDirectory()) recorrer(r, prof + 1);
      else if (e.name.endsWith('.md')) out.push(r);
    }
  };
  recorrer(D.MEMORIA_DIR, 0);
  return out;
}

function recall({ query }) {
  const q = normal(query);
  const palabras = q.split(' ').filter((w) => w.length >= 3);
  if (!palabras.length) return { ok: false, text: '¿Que busco?' };
  const hallazgos = [];
  for (const f of archivos()) {
    let texto = '';
    try { texto = D.leerTexto(f); } catch { continue; }
    const lineas = texto.split(/\r?\n/);
    lineas.forEach((l, i) => {
      const n = normal(l);
      const puntos = palabras.filter((w) => n.includes(w)).length;
      if (puntos) {
        const trozo = lineas.slice(Math.max(0, i - 1), i + 2).join(' ').replace(/\s+/g, ' ').trim();
        hallazgos.push({ puntos, f, trozo });
      }
    });
  }
  if (!hallazgos.length) return { ok: true, text: `No tengo nada guardado sobre "${query}".` };
  hallazgos.sort((a, b) => b.puntos - a.puntos);
  const vistos = new Set();
  const lineas = [];
  for (const h of hallazgos) {
    if (vistos.has(h.trozo) || lineas.length >= 8) continue;
    vistos.add(h.trozo);
    lineas.push(`- (${path.relative(D.BOT, h.f)}) ${h.trozo.slice(0, 300)}`);
  }
  return { ok: true, text: `Lo que encontre en mi memoria:\n${lineas.join('\n')}` };
}

// La ultima nota de traspaso, para el system prompt despues de una rotacion.
function ultimaBitacora(maxChars = 2500) {
  try {
    const fs2 = fs.readdirSync(D.BITACORA).filter((f) => f.endsWith('.md')).sort();
    if (!fs2.length) return '';
    const t = D.leerTexto(path.join(D.BITACORA, fs2[fs2.length - 1]));
    const partes = t.split(/\n(?=## )/);
    return partes[partes.length - 1].trim().slice(0, maxChars);
  } catch { return ''; }
}

module.exports = {
  handlers: { remember, recall, project_note, write_journal },
  ultimaBitacora,
};
