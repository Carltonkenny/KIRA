import { createWriteStream, existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { inspectExport, readSpec } from './export-check.mjs';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '4815' },
  ffprobe: { type: 'string' },
} });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be between 1 and 65535.');

const host = `127.0.0.1:${port}`;
const origin = `http://${host}`;
const maxBytes = 256 * 1024 * 1024;
const videoFormats = 'mov,matroska,webm,avi,mpegts';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);

async function findProbe() {
  if (values.ffprobe) return values.ffprobe;
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return 'ffprobe';
  const winget = join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet');
  const link = join(winget, 'Links', 'ffprobe.exe');
  if (existsSync(link)) return link;
  const packages = join(winget, 'Packages');
  const installs = await readdir(packages).catch(() => []);
  for (const install of installs.filter((name) => /^Gyan\.FFmpeg[_\.]/i.test(name))) {
    const path = join(packages, install);
    const builds = await readdir(path).catch(() => []);
    for (const build of builds.filter((name) => name.startsWith('ffmpeg-'))) {
      const binary = join(path, build, 'bin', 'ffprobe.exe');
      if (existsSync(binary)) return binary;
    }
  }
  return 'ffprobe';
}

const ffprobe = await findProbe();

function respond(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function checkUpload(req, url) {
  const options = Object.fromEntries(url.searchParams);
  options['require-audio'] = options['require-audio'] === 'true';
  const spec = readSpec(options);
  const name = basename((url.searchParams.get('name') || 'Video').replaceAll('\\', '/')).slice(0, 255);
  const directory = await mkdtemp(join(tmpdir(), 'kira-export-'));
  const file = join(directory, 'upload');
  try {
    await pipeline(req, createWriteStream(file, { flags: 'wx' }));
    const result = await inspectExport(file, ffprobe, spec, name, videoFormats);
    if (result.error) result.error = result.error.replaceAll(file, name);
    return result;
  } finally {
    try {
      await unlink(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await rmdir(directory);
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== host) return respond(res, 403, { error: 'Open the checker at its local address.' });
    const url = new URL(req.url, origin);
    const asset = assets.get(url.pathname);
    if (req.method === 'GET' && asset) {
      const [file, type] = asset;
      return respond(res, 200, await readFile(new URL(`./export-check-web/${file}`, import.meta.url)), type);
    }
    if (req.method !== 'POST' || url.pathname !== '/check') return respond(res, 404, { error: 'Not found.' });
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/octet-stream') {
      return respond(res, 403, { error: 'Select the file from the local checker page.' });
    }
    const size = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) {
      req.resume();
      return respond(res, 413, { error: 'Select a nonempty video of 256 MiB or less.' });
    }
    let result;
    try {
      result = await checkUpload(req, url);
    } catch (error) {
      if (!res.destroyed) respond(res, 400, { error: error.message });
      return;
    }
    respond(res, 200, result);
  } catch (error) {
    console.error(error.message);
    if (!res.destroyed) respond(res, 500, { error: 'The local checker could not finish this request.' });
  }
});

server.listen(port, '127.0.0.1', () => console.log(`Kenny Studio Export Check · ${origin}`));
