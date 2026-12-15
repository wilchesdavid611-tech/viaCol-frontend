import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ChatHistoryMessage {
  role: 'user' | 'model';
  text: string;
}

interface ChatContextPayload {
  language?: 'es' | 'en';
  role?: string;
  routeName?: string;
  busesSummary?: string;
  alertsSummary?: string;
  responseStyle?: 'concise' | 'detailed';
}

interface ChatRequestBody {
  messages?: ChatHistoryMessage[];
  context?: ChatContextPayload;
}

function buildSystemInstruction(context: ChatContextPayload = {}): string {
  const isEnglish = context.language === 'en';
  const styleNote =
    context.responseStyle === 'detailed'
      ? isEnglish
        ? 'Provide thorough, structured answers with helpful details and clear steps.'
        : 'Ofrece respuestas detalladas, estructuradas y con pasos claros cuando sea útil.'
      : isEnglish
        ? 'Keep answers concise, scannable, and direct (2 to 4 short sentences or short bullets).'
        : 'Mantén respuestas breves, claras y directas (2 a 4 frases cortas o viñetas concretas).';

  const corridorData = [
    `Corridor: ${context.routeName || 'Facatativá ↔ Bogotá Calle 13 (Corredor R-001)'}`,
    `User role: ${context.role || 'pasajero_registrado'}`,
    context.busesSummary ? `Active buses right now:\n${context.busesSummary}` : '',
    context.alertsSummary ? `Active road alerts right now:\n${context.alertsSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  if (isEnglish) {
    return `You are the ViaCol virtual transit assistant for the Sabana Occidente intermunicipal bus corridor in Cundinamarca, Colombia (Facatativá – Madrid – Mosquera – Funza – Bogotá Portal Calle 13).
Answer in English. ${styleNote}
Help users with live ETAs, fares ($8,500 COP standard fare), 40-seat reservations, digital QR tickets (Nequi, DaviPlata, PSE, Credit Card, Cash at booth), Waze-style road alerts, driver cabin telemetry/offline GPS queue, dispatcher headway rules (<5 min warning), and authenticated role switching.
Always ground your answer in the live corridor context below when relevant, and never invent bus plates or routes not present in the data.

${corridorData}`;
  }

  return `Eres el asistente virtual oficial de ViaCol para el corredor intermunicipal de la Sabana de Occidente en Cundinamarca, Colombia (Facatativá – Madrid – Mosquera – Funza – Bogotá Portal Calle 13).
Responde siempre en español claro y natural de Colombia. ${styleNote}
Ayuda a los usuarios con horarios y ETA en tiempo real, tarifas ($8.500 COP tarifa estándar), reserva de sillas (bus de 40 sillas), tiquetes digitales con código QR (pagos por Nequi, DaviPlata, PSE, Tarjeta o Efectivo en taquilla), alertas viales de la Calle 13, consola de cabina del conductor (GPS offline, checkpoints, validador QR, cupo lleno), reglas de despacho (<5 min de intervalo) y cambio seguro de rol con parámetros.
Basa tus respuestas en los datos en vivo del corredor que se entregan abajo y no inventes placas ni rutas inexistentes.

${corridorData}`;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'viacol-web' });
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY no está configurada en el servidor. Configura el secreto para habilitar el asistente IA.',
        });
        return;
      }

      const body = (req.body || {}) as ChatRequestBody;
      const incomingMessages = Array.isArray(body.messages) ? body.messages : [];
      const sanitized = incomingMessages
        .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
        .slice(-12)
        .map((m) => ({
          role: m.role === 'model' ? 'model' : 'user',
          parts: [{ text: m.text.trim() }],
        }));

      if (sanitized.length === 0) {
        res.status(400).json({ error: 'Se requiere al menos un mensaje para consultar al asistente.' });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = buildSystemInstruction(body.context);
      const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let responseText = '';
      let lastErr: unknown = null;

      const callModelWithTimeout = async (modelName: string, timeoutMs: number) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            ai.models.generateContent({
              model: modelName,
              contents: sanitized,
              config: { systemInstruction },
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                const timeoutErr = new Error('MODEL_TIMEOUT') as Error & { status?: number };
                timeoutErr.status = 504;
                reject(timeoutErr);
              }, timeoutMs);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      for (const modelName of modelsToTry) {
        try {
          const response = await callModelWithTimeout(modelName, 12000);
          responseText = response.text?.trim() || '';
          if (responseText) {
            break;
          }
        } catch (err) {
          lastErr = err;
          const status = (err as { status?: number })?.status;
          // Fail over to secondary valid Gemini model on transient capacity, rate-limit, or timeout errors
          if (status !== 503 && status !== 429 && status !== 504) {
            throw err;
          }
        }
      }

      if (!responseText) {
        if (lastErr) throw lastErr;
        res.status(502).json({
          error:
            body.context?.language === 'en'
              ? 'The assistant returned an empty response. Please try asking again.'
              : 'El asistente no devolvió contenido en esta respuesta. Intenta formular nuevamente tu consulta.',
        });
        return;
      }

      res.json({ reply: responseText });
    } catch (error) {
      const err = error as { status?: number; message?: string };
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : 500;
      const isEn = (req.body as ChatRequestBody | undefined)?.context?.language === 'en';
      let readableMessage =
        err?.message === 'MODEL_TIMEOUT'
          ? isEn
            ? 'The assistant took too long to respond. Please tap Retry.'
            : 'El asistente tardó demasiado en responder. Pulsa Reintentar.'
          : err?.message ||
            (isEn
              ? 'Error processing your question with ViaCol Assistant.'
              : 'Error al procesar la consulta con el asistente ViaCol.');
      try {
        const parsed = JSON.parse(readableMessage) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          readableMessage = parsed.error.message;
        }
      } catch {
        // Keep plain string message
      }
      console.error('[ViaCol /api/chat error]', readableMessage);
      res.status(status).json({ error: readableMessage });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ViaCol full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ViaCol server:', err);
  process.exit(1);
});
