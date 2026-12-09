// La red de las paginas que lee og: solo direcciones publicas.
//
// Una pagina (o el modelo) podria pedir http://localhost:..., el router
// (192.168.x.x) o un nombre que resuelve a una IP privada (DNS rebinding: la
// primera consulta da una IP publica y la segunda una privada). Por eso la
// sesion de web.js sale SIEMPRE por este proxy local: resuelve el nombre, revisa
// TODAS las IPs y conecta a la IP que reviso, no a un nombre que se vuelve a
// resolver. Cada redireccion es un pedido nuevo al proxy: se revisa igual.
const net = require('net');
const http = require('http');
const dns = require('dns');

const PRIVADAS = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVADAS.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2001::', 32], ['64:ff9b:1::', 48]]) PRIVADAS.addSubnet(ip, bits, 'ipv6');

// Una IPv6 en sus 8 bloques de 16 bits (acepta "::" y la cola a.b.c.d)
function bloques(ip) {
  let s = ip.toLowerCase().split('%')[0];
  const m = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) s = s.slice(0, -m[0].length) + ((+m[1] << 8) | +m[2]).toString(16) + ':' + ((+m[3] << 8) | +m[4]).toString(16);
  const [a, z] = s.split('::');
  const A = a ? a.split(':') : [];
  if (z === undefined) return A.map((x) => parseInt(x, 16));
  const Z = z ? z.split(':') : [];
  return [...A, ...Array(8 - A.length - Z.length).fill('0'), ...Z].map((x) => parseInt(x, 16));
}
const v4 = (a, b) => [a >> 8, a & 255, b >> 8, b & 255].join('.');
// La IPv4 que lleva dentro una IPv6: mapeada/compatible (::ffff:a.b.c.d, ::a.b.c.d), SIIT (::ffff:0:a.b.c.d),
// NAT64 (64:ff9b::/96) y 6to4 (2002::/16). Teredo (2001::/32) y NAT64 local (64:ff9b:1::/48) se niegan enteros.
function ipv4Dentro(ip) {
  const h = bloques(ip);
  if (h.slice(0, 5).every((x) => x === 0) && (h[5] === 0 || h[5] === 0xffff)) return v4(h[6], h[7]);
  if (h.slice(0, 4).every((x) => x === 0) && h[4] === 0xffff && h[5] === 0) return v4(h[6], h[7]);
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0)) return v4(h[6], h[7]);
  if (h[0] === 0x2002) return v4(h[1], h[2]);
  return null;
}
function ipPrivada(ip) {
  const v = net.isIP(ip);
  if (v === 4) return PRIVADAS.check(ip, 'ipv4');
  if (v !== 6) return true;
  if (PRIVADAS.check(ip, 'ipv6')) return true;
  const dentro = ipv4Dentro(ip);
  return Boolean(dentro) && ipPrivada(dentro);
}

const resolverDNS = async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address);

// La IP publica a la que se puede conectar, o null. Si alguna IP del nombre es privada, nada.
async function destinoPublico(host, resolver = resolverDNS) {
  const h = String(host || '').replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!h || h === 'localhost' || h.endsWith('.localhost')) return null;
  let ips;
  try { ips = net.isIP(h) ? [h] : await resolver(h); } catch { return null; }
  if (!ips.length || ips.some(ipPrivada)) return null;
  return ips[0];
}

// host:puerto de un CONNECT, con IPv6 entre corchetes
function partir(hostPuerto, defecto) {
  const m = String(hostPuerto).match(/^\[([^\]]+)\](?::(\d+))?$/) || String(hostPuerto).match(/^([^:]+)(?::(\d+))?$/);
  return m ? { host: m[1], puerto: Number(m[2] || defecto) } : null;
}
// Solo la web: ni SSH, ni bases de datos, ni puertos raros de un servidor publico
const PUERTOS = new Set([80, 443]);
const ESPERA_MS = 30000;      // hasta conectar (y para el http sin cifrar)
const QUIETO_MS = 120000;     // un tunel ya abierto puede estar callado hasta esto

function crearProxy({ resolver = resolverDNS, conectar = (puerto, ip) => net.connect(puerto, ip), traza = () => {}, esperaMs = ESPERA_MS, quietoMs = QUIETO_MS } = {}) {
  const NEGADO = 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n';
  // Si un lado se cierra o se queda callado, se cierran los dos
  const unir = (a, b, ms) => {
    for (const x of [a, b]) {
      x.setTimeout(ms, () => { a.destroy(); b.destroy(); });
      x.on('error', () => { a.destroy(); b.destroy(); });
      x.on('close', () => { a.destroy(); b.destroy(); });
    }
  };
  // http sin cifrar: el pedido llega con la URL completa
  const srv = http.createServer(async (req, res) => {
    try {
      let u;
      try { u = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
      const puerto = Number(u.port || 80);
      const ip = u.protocol === 'http:' && PUERTOS.has(puerto) ? await destinoPublico(u.hostname, resolver) : null;
      if (!ip) { traza('red: negado ' + u.host); res.writeHead(403); return res.end(); }
      const headers = { ...req.headers, host: u.host };
      delete headers['proxy-connection'];
      const arriba = http.request({ method: req.method, path: u.pathname + u.search, headers, setHost: false, timeout: esperaMs,
        createConnection: () => conectar(puerto, ip) }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      arriba.on('timeout', () => arriba.destroy());
      arriba.on('error', () => res.destroy());
      res.on('close', () => arriba.destroy());
      req.pipe(arriba);
    } catch (e) { traza('red: ' + e.message); res.destroy(); }
  });
  // https y websockets: un tunel a la IP revisada
  srv.on('connect', async (req, sock, cabeza) => {
    sock.on('error', () => {});
    try {
      const d = partir(req.url, 443);
      const ip = d && PUERTOS.has(d.puerto) ? await destinoPublico(d.host, resolver) : null;
      if (!ip) { traza('red: negado ' + req.url); return sock.end(NEGADO); }
      const arriba = conectar(d.puerto, ip);
      unir(sock, arriba, esperaMs);
      arriba.on('connect', () => {
        for (const x of [sock, arriba]) x.setTimeout(quietoMs);
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (cabeza && cabeza.length) arriba.write(cabeza);
        arriba.pipe(sock); sock.pipe(arriba);
      });
    } catch (e) { traza('red: ' + e.message); sock.destroy(); }
  });
  return {
    iniciar: () => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', () => resolve(srv.address().port)); }),
    cerrar: () => srv.close(),
  };
}

module.exports = { ipPrivada, destinoPublico, crearProxy };
