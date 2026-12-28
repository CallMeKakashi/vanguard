// Steam proxy for the web version. The desktop app calls Steam itself.
import cors from 'cors';
import express from 'express';
import { timeToBeat } from './src/lib/igdb.ts';
import { steam, SteamError } from './src/lib/steam.ts';

const app = express();
const PORT = Number(process.env.PORT || 3001);
// Localhost only unless HOST says otherwise.
const HOST = process.env.HOST || '127.0.0.1';
let apiKey = '';

// Only this app's own pages may read answers, which cost the user's API key.
app.use(cors({ origin: ['http://localhost:5180', 'http://127.0.0.1:5180', 'http://localhost:4173'] }));
// A page on another name pointed at this machine (DNS rebinding) is turned away.
app.use((req, res, next) => (HOST !== '127.0.0.1' || ['localhost', '127.0.0.1'].includes(req.hostname)
    ? next() : void res.status(403).json({ error: 'Forbidden' })));
app.use(express.json());

app.post('/api/config', (req, res) => {
    if (!req.body?.apiKey) return void res.status(400).json({ error: 'API Key is required' });
    apiKey = req.body.apiKey;
    res.json({ success: true });
});

app.get('/api/health', (_req, res) => void res.json({ status: 'active', config: !!apiKey }));

app.post('/api/ttb', async (req, res) => {
    const { appid, id, secret } = req.body ?? {};
    if (!Number.isInteger(appid) || typeof id !== 'string' || typeof secret !== 'string') return void res.status(400).json({ error: 'Bad request' });
    try {
        res.json(await timeToBeat(appid, id, secret));
    } catch {
        console.error('IGDB request failed');
        res.status(502).json({ error: 'IGDB request failed' });
    }
});

app.get('/api/:kind/:id/:appid?', async (req, res) => {
    if (!apiKey) return void res.status(401).json({ error: 'Steam API Key not configured' });
    const { kind, id, appid } = req.params as Record<string, string | undefined>;
    try {
        res.json(await steam([kind, id, appid].filter(Boolean).join('/'), apiKey));
    } catch (error) {
        const status = error instanceof SteamError ? error.response.status : 500;
        // The URL holds the key, so only the status and route are logged.
        console.error(`Steam ${kind} request failed (${status})`);
        res.status(status).json({ error: 'Steam request failed' });
    }
});

app.listen(PORT, HOST, () => console.warn(`Server listening on ${HOST}:${PORT}`));
