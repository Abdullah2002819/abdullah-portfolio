/* Build a portable, uncompressed ZIP of this static portfolio. */
(() => {
  'use strict';

  const encoder = new TextEncoder();
  const max32 = 0xffffffff;
  const manifestPath = 'site-files.json';
  const configurationPath = 'projects.js';
  const instructionsPath = 'PORTFOLIO-README.txt';
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return value >>> 0;
  });

  async function checksum(blob) {
    let value = 0xffffffff;
    const chunkSize = 1024 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
      for (const byte of bytes) {
        value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
      }
    }
    return (value ^ 0xffffffff) >>> 0;
  }

  function safePath(path) {
    if (typeof path !== 'string' || !path || /[\\:%?#<>|"*\x00-\x1f\x7f]/.test(path)) return false;
    return path.split('/').every(part => part.length && !part.startsWith('.') && !part.endsWith('.'));
  }

  function collectUploads(config) {
    const paths = new Map();
    const serialized = JSON.stringify(config, (key, value) => {
      if (typeof value !== 'string' || !value.startsWith('upload:')) return value;
      const match = /^upload:([A-Za-z0-9_-]+)\/([^/]+)$/.exec(value);
      if (!match || !safePath(match[2])) throw new Error('A local media reference is invalid. Reselect that file and export again.');
      const destination = 'assets/custom/' + match[1] + '-' + match[2];
      paths.set(value, destination);
      return destination;
    }, 2);
    if (!serialized) throw new Error('The project settings are missing.');
    return { paths, serialized: serialized.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') };
  }

  async function fetchSiteFile(path) {
    const url = new URL(path.split('/').map(encodeURIComponent).join('/'), document.baseURI);
    let response;
    try {
      response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    } catch {
      throw new Error('Could not read ' + path + '. Open the editor through the hosted site or a local HTTP server and retry.');
    }
    if (!response.ok) throw new Error('Could not read ' + path + ' (HTTP ' + response.status + '). Retry after checking the published files.');
    const type = (response.headers.get('content-type') || '').toLowerCase();
    if (!/\.html?$/i.test(path) && type.includes('text/html')) {
      throw new Error(path + ' returned a webpage. Sign in to the site again or restore the missing asset.');
    }
    return response;
  }

  async function loadManifest() {
    const response = await fetchSiteFile(manifestPath);
    let fileList;
    try {
      fileList = await response.json();
    } catch {
      throw new Error('The site file list could not be read. Refresh and try again.');
    }
    if (!Array.isArray(fileList) || !fileList.every(safePath) || !fileList.includes('index.html')) {
      throw new Error('The site file list is incomplete. Restore the current site-files.json and retry.');
    }
    return [...new Set(fileList.filter(path => path !== manifestPath))];
  }

  function zipDate() {
    const now = new Date();
    const year = Math.max(1980, Math.min(2107, now.getFullYear()));
    return {
      date: ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
      time: (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
    };
  }

  async function pack(files, onProgress) {
    if (files.size > 65535) throw new Error('This export exceeds the ZIP file count limit.');
    const entries = [];
    const directory = [];
    const { date, time } = zipDate();
    let offset = 0;
    let directorySize = 0;
    let count = 0;
    for (const [filename, blob] of files) {
      const name = encoder.encode(filename);
      if (name.length > 65535 || blob.size > max32 || offset + blob.size + name.length + 30 > max32) {
        throw new Error('This website exceeds the 4 GB ZIP export limit. Use a hosted video URL for the largest videos.');
      }
      onProgress('Packing ' + (++count) + ' of ' + files.size + ' files…');
      const crc = await checksum(blob);
      const local = new Uint8Array(30);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(10, time, true);
      localView.setUint16(12, date, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, blob.size, true);
      localView.setUint32(22, blob.size, true);
      localView.setUint16(26, name.length, true);
      entries.push(local, name, blob);

      const central = new Uint8Array(46);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(12, time, true);
      centralView.setUint16(14, date, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, blob.size, true);
      centralView.setUint32(24, blob.size, true);
      centralView.setUint16(28, name.length, true);
      centralView.setUint32(42, offset, true);
      directory.push(central, name);
      directorySize += central.length + name.length;
      offset += local.length + name.length + blob.size;
    }
    if (offset + directorySize + 22 > max32) throw new Error('This website exceeds the 4 GB ZIP export limit.');
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.size, true);
    endView.setUint16(10, files.size, true);
    endView.setUint32(12, directorySize, true);
    endView.setUint32(16, offset, true);
    return new Blob([...entries, ...directory, end], { type: 'application/zip' });
  }

  async function exportSite(rawConfig, { getBlob, onProgress = () => {} } = {}) {
    if (!rawConfig || typeof rawConfig !== 'object') throw new Error('The portfolio settings are missing.');
    onProgress('Reading the portfolio files…');
    const fileList = await loadManifest();
    const uploads = collectUploads(rawConfig);
    const files = new Map();
    const localAssetNames = new Set(uploads.paths.values());
    const originalFiles = [...new Set(fileList)].filter(path => path !== configurationPath && !localAssetNames.has(path));

    for (let i = 0; i < originalFiles.length; i += 5) {
      const paths = originalFiles.slice(i, i + 5);
      onProgress('Reading portfolio files ' + (i + 1) + '–' + (i + paths.length) + ' of ' + originalFiles.length + '…');
      const blobs = await Promise.all(paths.map(async path => (await fetchSiteFile(path)).blob()));
      paths.forEach((path, j) => files.set(path, blobs[j]));
    }

    for (const [token, path] of uploads.paths) {
      const blob = typeof getBlob === 'function' ? await getBlob(token) : null;
      if (!(blob instanceof Blob)) throw new Error('A local upload is missing: ' + path.split('/').pop() + '. Choose the file again in the editor.');
      files.set(path, blob);
    }
    files.set(configurationPath, new Blob(['window.PORTFOLIO = ', uploads.serialized, ';\n'], { type: 'text/javascript' }));
    if (!files.has(instructionsPath)) {
      const instructions = [
        'Abdullah Karim, video editor',
        '',
        'Deploy the extracted ZIP contents at the root of your static website, with index.html at that root.',
        'Open studio.html on that host to edit the content and export an updated copy.',
        'Save draft, then choose Preview portfolio to review your changes. Redeploy the ZIP to update the public homepage.',
        'Uploaded images, PDFs and videos are included. Externally hosted media stays linked to its original URL.',
        'To preview locally, serve the extracted folder with any local HTTP server.',
        ''
      ];
      files.set(instructionsPath, new Blob([instructions.join('\n')], { type: 'text/plain' }));
    }
    files.set(manifestPath, new Blob([JSON.stringify([...files.keys()].sort(), null, 2), '\n'], { type: 'application/json' }));
    return pack(files, onProgress);
  }

  window.PortfolioZip = Object.freeze({ exportSite });
})();
