import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

async function verifyGoogleBearerToken(req: Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 20 || token.length > 4096) {
    return null;
  }

  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

function getGeminiErrorPayload(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access denied. Check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: raw || 'Failed to run AI analysis.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/analyze-photo', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const { driveFileId, imageBase64, mimeType, context } = req.body ?? {};

      let resolvedBase64 = '';
      let resolvedMimeType = 'image/jpeg';

      if (typeof driveFileId === 'string' && driveFileId.length > 0) {
        const accessToken = await verifyGoogleBearerToken(req);
        if (!accessToken) {
          res.status(401).json({ error: 'Google sign-in is required to read files from Google Drive.' });
          return;
        }
        if (!/^[a-zA-Z0-9_-]{10,120}$/.test(driveFileId)) {
          res.status(400).json({ error: 'Invalid Google Drive file ID format.' });
          return;
        }
        const driveUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`;
        const driveRes = await fetch(driveUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!driveRes.ok) {
          res.status(driveRes.status).json({
            error: `Could not download Drive file (${driveRes.status}). Ensure you have permission to view this picture.`,
          });
          return;
        }
        const contentType = (driveRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
        if (!ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
          res.status(400).json({ error: `Unsupported image type from Drive: ${contentType}` });
          return;
        }
        const buffer = Buffer.from(await driveRes.arrayBuffer());
        resolvedBase64 = buffer.toString('base64');
        resolvedMimeType = contentType;
      } else if (typeof imageBase64 === 'string' && imageBase64.length > 0) {
        const cleanMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim() : 'image/jpeg';
        if (!ALLOWED_IMAGE_MIME_TYPES.has(cleanMime)) {
          res.status(400).json({ error: 'Unsupported uploaded image MIME type.' });
          return;
        }
        resolvedBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
        resolvedMimeType = cleanMime;
      } else {
        res.status(400).json({ error: 'Provide either a Drive file ID or an uploaded image.' });
        return;
      }

      const guards = Array.isArray(context?.guards) ? context.guards.slice(0, 120) : [];
      const clients = Array.isArray(context?.clients) ? context.clients.slice(0, 80) : [];
      const trainers = Array.isArray(context?.trainers) ? context.trainers.slice(0, 80) : [];
      const topics = Array.isArray(context?.topics) ? context.topics.slice(0, 80) : [];

      const prompt = [
        'Analyze this security guard training photo (it may be a handwritten sign-in attendance sheet, training certificate, whiteboard briefing, or field training photo).',
        'Extract structured training session fields. If a known item from the spreadsheet lists below closely matches what is visible, prefer the exact spelling from the spreadsheet list.',
        `Known Guards: ${guards.join(', ') || 'None provided'}`,
        `Known Clients/Sites: ${clients.join(', ') || 'None provided'}`,
        `Known Trainers: ${trainers.join(', ') || 'None provided'}`,
        `Known Topics: ${topics.join(', ') || 'None provided'}`,
        'If a field cannot be determined from the image, return an empty string (or empty array for guardNames, 0 for durationHours). Use YYYY-MM-DD format for date when visible.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: resolvedMimeType,
                data: resolvedBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              date: { type: Type.STRING, description: 'Session date in YYYY-MM-DD if visible, else empty string' },
              guardNames: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Names of guards visible on roster or in session',
              },
              clientName: { type: Type.STRING, description: 'Client or site name if visible' },
              trainerName: { type: Type.STRING, description: 'Trainer or instructor name if visible' },
              topicName: { type: Type.STRING, description: 'Training topic or course title' },
              durationHours: { type: Type.NUMBER, description: 'Training duration in hours if visible, else 0' },
              status: { type: Type.STRING, description: 'Completed, Scheduled, or Pending Review' },
              notes: { type: Type.STRING, description: 'Concise factual summary of what is shown in the photo' },
              confidenceNotes: { type: Type.STRING, description: 'Any illegible text or assumptions made' },
            },
            required: ['date', 'guardNames', 'clientName', 'trainerName', 'topicName', 'durationHours', 'status', 'notes', 'confidenceNotes'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const payload = getGeminiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  app.post('/api/ai/compliance-brief', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const { records = [], guards = [], clients = [], trainers = [], topics = [], todayIso } = req.body ?? {};

      const safeRecords = Array.isArray(records) ? records.slice(0, 200) : [];
      const safeGuards = Array.isArray(guards) ? guards.slice(0, 200) : [];
      const safeClients = Array.isArray(clients) ? clients.slice(0, 100) : [];
      const safeTrainers = Array.isArray(trainers) ? trainers.slice(0, 100) : [];
      const safeTopics = Array.isArray(topics) ? topics.slice(0, 100) : [];

      const prompt = [
        `Today's date: ${typeof todayIso === 'string' ? todayIso : new Date().toISOString().slice(0, 10)}`,
        'You are a security operations training compliance analyst.',
        'Review the connected spreadsheet records below and produce an executive compliance brief:',
        `Guards (${safeGuards.length}): ${JSON.stringify(safeGuards)}`,
        `Clients (${safeClients.length}): ${JSON.stringify(safeClients)}`,
        `Trainers (${safeTrainers.length}): ${JSON.stringify(safeTrainers)}`,
        `Topics (${safeTopics.length}): ${JSON.stringify(safeTopics)}`,
        `Training Records (${safeRecords.length}): ${JSON.stringify(safeRecords)}`,
        'Identify overdue/expiring trainings, guards missing recent training or missing photo verification links, client site coverage observations, and write a polite, ready-to-send supervisor update email.',
      ].join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING, description: '2-3 sentence overall compliance status summary' },
              overdueAlerts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Specific guards, expiries, or missing records requiring action',
              },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Practical automation or scheduling recommendations',
              },
              supervisorEmailDraft: {
                type: Type.STRING,
                description: 'Ready-to-send email draft summarizing status and next training actions',
              },
            },
            required: ['summary', 'overdueAlerts', 'recommendations', 'supervisorEmailDraft'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const payload = getGeminiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  app.post('/api/ai/apps-script', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const { goal, spreadsheetId, spreadsheetTitle, folderId, folderName, tabMapping, headers } = req.body ?? {};
      if (typeof goal !== 'string' || goal.trim().length < 4) {
        res.status(400).json({ error: 'Please describe what you want the Google Apps Script to automate.' });
        return;
      }

      const prompt = [
        'Write a clean, production-ready Google Apps Script (.gs) function tailored to this user spreadsheet and Drive setup.',
        `User automation goal: ${goal.slice(0, 1000)}`,
        `Spreadsheet Title: ${String(spreadsheetTitle || 'Training Workbook')}`,
        `Spreadsheet ID: ${String(spreadsheetId || 'YOUR_SPREADSHEET_ID')}`,
        `Drive Pictures Folder Name: ${String(folderName || 'Training Photos')}`,
        `Drive Pictures Folder ID: ${String(folderId || 'YOUR_FOLDER_ID')}`,
        `Sheet Tab Names: ${JSON.stringify(tabMapping || {})}`,
        `Column Headers per Tab: ${JSON.stringify(headers || {})}`,
        'Use SpreadsheetApp, DriveApp, and MailApp / Utilities where appropriate. Add clear comments explaining how to set up any time-driven or onEdit installable trigger.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              functionName: { type: Type.STRING },
              triggerType: { type: Type.STRING, description: 'Recommended trigger (e.g., Time-driven daily, On edit, Custom menu)' },
              explanation: { type: Type.STRING, description: 'Short plain-language explanation of what the script automates' },
              scriptCode: { type: Type.STRING, description: 'Complete valid Google Apps Script (.gs) code' },
            },
            required: ['functionName', 'triggerType', 'explanation', 'scriptCode'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const payload = getGeminiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
