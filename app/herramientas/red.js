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
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVADAS.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVADAS.addSubnet(ip, bits, 'ipv6');

// net.BlockList ya compara las IPv4 mapeadas (::ffff:127.0.0.1) con las reglas IPv4
const ipPrivada = (ip) => { const v = net.isIP(ip); return !v || PRIVADAS.check(ip, v === 4 ? 'ipv4' : 'ipv6'); };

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

function crearProxy({ resolver = resolverDNS, conectar = (puerto, ip) => net.connect(puerto, ip), traza = () => {} } = {}) {
  const NEGADO = 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n';
  // http sin cifrar: el pedido llega con la URL completa
  const srv = http.createServer(async (req, res) => {
    let u;
    try { u = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
    const ip = u.protocol === 'http:' ? await destinoPublico(u.hostname, resolver) : null;
    if (!ip) { traza('red: negado ' + u.hostname); res.writeHead(403); return res.end(); }
    const headers = { ...req.headers, host: u.host };
    delete headers['proxy-connection'];
    const arriba = http.request({ method: req.method, path: u.pathname + u.search, headers, setHost: false,
      createConnection: () => conectar(Number(u.port || 80), ip) }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    arriba.on('error', () => res.destroy());
    req.pipe(arriba);
  });
  // https y websockets: un tunel a la IP revisada
  srv.on('connect', async (req, sock, cabeza) => {
    sock.on('error', () => {});
    const d = partir(req.url, 443);
    const ip = d && await destinoPublico(d.host, resolver);
    if (!ip) { traza('red: negado ' + req.url); return sock.end(NEGADO); }
    const arriba = conectar(d.puerto, ip);
    arriba.on('error', () => sock.destroy());
    arriba.on('connect', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (cabeza && cabeza.length) arriba.write(cabeza);
      arriba.pipe(sock); sock.pipe(arriba);
    });
  });
  return {
    iniciar: () => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', () => resolve(srv.address().port)); }),
    cerrar: () => srv.close(),
  };
}

module.exports = { ipPrivada, destinoPublico, crearProxy };
