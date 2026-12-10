import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const staticOptions = {
  setHeaders(res, filePath) {
    res.setHeader('Cache-Control', 'no-cache');
    if (filePath.endsWith('.mjs')) {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    }
  },
};

const botcWebDir = path.join(__dirname, 'botc-web');
const whispersDir = path.join(__dirname, 'whispers');

// Serve /botc-web and /whispers at their original repo paths so cross-directory
// relative imports (e.g. ../botc-web/js/site-config.js from /whispers/) resolve cleanly.
app.use('/botc-web', express.static(botcWebDir, staticOptions));
app.use('/whispers', express.static(whispersDir, staticOptions));

// Serve the main Blood on the Clocktower Stats app at root.
app.use('/', express.static(botcWebDir, staticOptions));

app.listen(PORT, HOST, () => {
  console.log(`BotC Stats server listening on http://${HOST}:${PORT}`);
});
