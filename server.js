const express = require('express');
const multer  = require('multer');
const AdmZip  = require('adm-zip');
const path    = require('path');
const https   = require('https');
const fs      = require('fs');

const app    = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

app.use(express.static('public'));
app.use(express.json());

// ─── SFMC AUTH ───────────────────────────────────────────────────────────────
async function getAccessToken(config) {
  const body = JSON.stringify({
    grant_type:    'client_credentials',
    client_id:     config.clientId,
    client_secret: config.clientSecret,
    account_id:    config.accountId,
  });
  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${config.subdomain}.auth.marketingcloudapis.com`,
      path:     '/v2/token',
      method:   'POST',
      headers:  { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.access_token) resolve(json.access_token);
          else reject(new Error(json.error_description || 'Auth failed'));
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── GET OR CREATE FOLDER ────────────────────────────────────────────────────
async function getFolderId(token, config, folderName) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${config.subdomain}.rest.marketingcloudapis.com`,
      path:     `/asset/v1/content/categories?$filter=name eq '${encodeURIComponent(folderName)}'`,
      method:   'GET',
      headers:  { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.items && json.items.length > 0) resolve(json.items[0].id);
          else createFolder(token, config, folderName).then(resolve).catch(reject);
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function createFolder(token, config, folderName) {
  const body = JSON.stringify({ name: folderName, parentId: 0 });
  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${config.subdomain}.rest.marketingcloudapis.com`,
      path:     '/asset/v1/content/categories',
      method:   'POST',
      headers:  { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.id) resolve(json.id);
          else reject(new Error(`Folder error: ${data}`));
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── UPLOAD IMAGE ────────────────────────────────────────────────────────────
async function uploadImage(token, config, folderId, filename, buffer) {
  const ext    = path.extname(filename).toLowerCase().replace('.', '');
  const base64 = buffer.toString('base64');
  const assetTypeMap = { png: { name: 'png', id: 28 }, jpg: { name: 'jpg', id: 22 }, jpeg: { name: 'jpg', id: 22 }, gif: { name: 'gif', id: 20 } };
  const assetType = assetTypeMap[ext] || { name: 'png', id: 28 };

  const body = JSON.stringify({
    name:       filename,
    assetType,
    category:   { id: folderId },
    file:       base64,
    fileProperties: { fileName: filename },
  });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${config.subdomain}.rest.marketingcloudapis.com`,
      path:     '/asset/v1/content/assets',
      method:   'POST',
      headers:  { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.fileProperties && json.fileProperties.publishedURL) resolve(json.fileProperties.publishedURL);
          else if (json.id) resolve(`https://image.s7.exacttarget.com/lib/fe${config.accountId}/m/${json.id}/${filename}`);
          else reject(new Error(`Upload error: ${data}`));
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── HTML PROCESSING ─────────────────────────────────────────────────────────
const ADDRESS_BLOCK = `
        <p style="font-family:'Inter',sans-serif;line-height:120%;display:block;margin:0;mso-line-height-rule:exactly;text-align:left;color:#5A79A4;font-weight:400;font-size:7pt;">
         %%Member_Busname%%<br>
         %%Member_Addr%%<br>
         %%Member_City%%, %%Member_State%%, %%Member_PostalCode%%, %%Member_Country%%
        </p>`;

function extractImageNames(html) {
  const images = new Set();
  const srcRegex = /src=["']([^"']+\.(png|jpg|jpeg|gif|svg))["']/gi;
  const urlRegex = /url\(['"]?([^'")\s]+\.(png|jpg|jpeg|gif|svg))['"]?\)/gi;
  let match;
  while ((match = srcRegex.exec(html)) !== null) { if (!match[1].startsWith('http')) images.add(match[1]); }
  while ((match = urlRegex.exec(html)) !== null)  { if (!match[1].startsWith('http')) images.add(match[1]); }
  return [...images];
}

function replaceImages(html, imageMap) {
  let result = html;
  for (const [name, url] of Object.entries(imageMap)) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`src=["']${esc}["']`, 'g'), `src="${url}"`);
    result = result.replace(new RegExp(`url\\(['"]?${esc}['"]?\\)`, 'g'), `url('${url}')`);
  }
  return result;
}

// ─── MAIN ENDPOINT ───────────────────────────────────────────────────────────
app.post('/process', upload.single('zipfile'), async (req, res) => {
  const logs = [];
  const log  = (status, msg) => { logs.push({ status, msg }); console.log(`[${status}] ${msg}`); };

  try {
    const config = {
      clientId:     req.body.clientId,
      clientSecret: req.body.clientSecret,
      subdomain:    req.body.subdomain,
      accountId:    req.body.accountId,
    };
    const folderName = req.body.folder || 'EmailTemplates';

    // 1. Extraer ZIP
    const zip   = new AdmZip(req.file.buffer);
    const files = {};
    zip.getEntries().forEach(entry => {
      if (!entry.isDirectory) {
        const name = path.basename(entry.entryName);
        files[name] = entry.getData();
      }
    });

    // 2. Encontrar HTML
    const htmlName = Object.keys(files).find(f => f.endsWith('.html') || f.endsWith('.htm'));
    if (!htmlName) throw new Error('No se encontró archivo HTML en el ZIP');
    let html = files[htmlName].toString('utf8');
    log('info', `HTML encontrado: ${htmlName}`);

    // 3. Open tracking
    const hasTracking = html.includes('<custom name="opencounter"') || html.includes('%%=TreatAsContent');
    if (hasTracking) {
      log('ok', 'Open tracking: ya presente');
    } else {
      html = html.includes('<center>')
        ? html.replace('<center>', '<center>\n\t\t\t\t<custom name="opencounter" type="tracking"/>')
        : html.replace('<body', '<custom name="opencounter" type="tracking"/>\n<body');
      log('added', 'Open tracking agregado');
    }

    // 4. Address block
    const hasAddress = html.includes('%%Member_Busname%%');
    if (hasAddress) {
      log('ok', 'Bloque de dirección: ya presente');
    } else {
      html = html.includes('<!--END FOOTER-->')
        ? html.replace('<!--END FOOTER-->', `${ADDRESS_BLOCK}\n\t\t\t<!--END FOOTER-->`)
        : html.replace('</center>', `${ADDRESS_BLOCK}\n\t\t</center>`);
      log('added', 'Bloque %%Member_Busname%% agregado al footer');
    }

    // 5. Imágenes en el HTML
    const imageNames  = extractImageNames(html);
    const localImages = imageNames.filter(name => files[name]);
    const missing     = imageNames.filter(name => !files[name]);

    log('info', `Imágenes en HTML: ${imageNames.length} | En ZIP: ${localImages.length} | Faltantes: ${missing.length}`);
    missing.forEach(m => log('warning', `Imagen no encontrada en ZIP: ${m}`));

    const imageMap = {};

    if (localImages.length > 0) {
      // 6. Auth SFMC
      log('info', 'Autenticando en SFMC...');
      let token;
      try {
        token = await getAccessToken(config);
        log('ok', 'Autenticación exitosa');
      } catch(e) {
        throw new Error(`Error de autenticación SFMC: ${e.message}`);
      }

      // 7. Carpeta
      log('info', `Verificando carpeta "${folderName}"...`);
      const folderId = await getFolderId(token, config, folderName);
      log('ok', `Carpeta lista (ID: ${folderId})`);

      // 8. Subir imágenes
      for (const name of localImages) {
        try {
          log('info', `Subiendo ${name}...`);
          const url = await uploadImage(token, config, folderId, name, files[name]);
          imageMap[name] = url;
          log('ok', `${name} → ${url}`);
        } catch(e) {
          log('error', `Error subiendo ${name}: ${e.message}`);
        }
      }

      // 9. Reemplazar en HTML
      html = replaceImages(html, imageMap);
    }

    res.json({ success: true, html, logs, imageMap });

  } catch(err) {
    log('error', err.message);
    res.json({ success: false, error: err.message, logs });
  }
});

const PORT = 3131;
app.listen(PORT, () => {
  console.log(`\n🚀 SFMC HTML Processor corriendo en http://localhost:${PORT}\n`);
});
