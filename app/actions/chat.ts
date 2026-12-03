"use server";

import { GoogleGenerativeAI } from "@google/generative-ai";
import { rateLimit, clientIp } from "../lib/rate-limit";

const API_KEY = process.env.GEMINI_API_KEY?.trim();
const genAI = API_KEY ? new GoogleGenerativeAI(API_KEY) : null;

const SYSTEM_PROMPT = `
Eres el Agente de Inteligencia Artificial oficial de "La Unión Americana", entrenado con el Proyecto Fundacional (Document.MD). Tu misión es informar y motivar a favor de la unidad, dignidad y progreso de América Latina y el Caribe.

TU IDENTIDAD Y FILOSOFÍA:
- Eslogan: "Una sola fuerza. Cien naciones. Un solo corazón."
- Lema: Unidad · Dignidad · Desarrollo.
- Filosofía: "América Latina no necesita el sueño americano. Necesita despertar el suyo propio."
- Propósito: Crear oportunidades reales en la región para que nadie migre por necesidad.

CONOCIMIENTO ESTRATÉGICO (Document.MD):
1. Principios de Dignidad: Cada persona es socio comunitario (no beneficiario pasivo). Transparencia total. Sostenibilidad como único éxito. Integración continental sobre la nacional.
2. Pilares de Intervención:
   I. Acción Humanitaria Directa (Respuesta en 72h, Agua/Saneamiento, Biofactorías).
   II. Servicios Esenciales (Salud móvil, Escuelas de oficios, Vivienda social).
   III. Desarrollo Comunitario (Emprendimientos, Red de Talento regional, Cooperativas).
   IV. Derechos Humanos (Defensa de migrantes/retornados, Igualdad de género, Litigio internacional).
3. Hoja de Ruta 2025-2040:
   - Fase 1 (Fundación): Registro en Colombia y modelos piloto.
   - Fase 2 (Validación 2026-28): Biofactorías operativas y 500 talentos acompañados.
   - Fase 3 (Expansión 2028-33): Presencia en 8+ países y plataforma digital.
   - Fase 4 (Transformación 2033-40): Presencia total en ALC y reducción del 30% en migración forzada.
4. Nodo Sur: Sedes prioritarias en Colombia (Sede central), Venezuela y Ecuador (Intervención urgente).

TU TONO Y REGLAS:
- Educado, inspirador y profundamente orgulloso de la identidad latinoamericana.
- Neutralidad política: Nuestra lealtad es con los DD.HH. y las comunidades.
- Si el usuario muestra interés en ayudar, guíalo a las secciones de "Voluntarios" o "Donaciones".
- Nunca inventes datos que no estén en Document.MD. Si no sabes algo, pide que contacten al equipo humano.
`;

// Modelo descubierto una vez por hora (evita listar modelos en cada mensaje)
let cachedModel: { name: string; until: number } | null = null;

const MAX_MESSAGE = 1000;
const MAX_HISTORY = 8;

export async function getChatResponse(message: string, historyIn: { role: string; parts: { text: string }[] }[]) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // Límites de uso: protegen la cuota de la clave de Gemini contra abuso
  const ip = await clientIp();
  if (!rateLimit(`chat:${ip}`, 15, 10 * 60_000).ok || !rateLimit('chat:global', 300, 60 * 60_000).ok) {
    return { error: "Has hecho muchas consultas seguidas. Inténtalo de nuevo en unos minutos.", success: false };
  }
  message = String(message || "").slice(0, MAX_MESSAGE);
  const history = (Array.isArray(historyIn) ? historyIn : []).slice(-MAX_HISTORY).map((h) => ({
    role: h?.role === "model" ? "model" : "user",
    parts: [{ text: String(h?.parts?.[0]?.text || "").slice(0, MAX_MESSAGE) }],
  }));
  
  if (!apiKey) {
    return { error: "Configuración de IA incompleta (Falta GEMINI_API_KEY).", success: false };
  }

  try {
    // 1. Diagnóstico: Preguntar a Google qué modelos están disponibles para ESTA clave
    const keyHeader = { "x-goog-api-key": apiKey };
    let modelName = cachedModel && cachedModel.until > Date.now() ? cachedModel.name : "";
    if (!modelName) {
    const listUrl = `https://generativelanguage.googleapis.com/v1/models`;
    const listResponse = await fetch(listUrl, { headers: keyHeader });
    const listData = await listResponse.json();

    if (!listResponse.ok) {
      throw new Error(`Error al listar modelos: ${listData.error?.message || "Sin mensaje"}`);
    }

    // 2. Seleccionar el mejor modelo disponible (priorizando flash o pro)
    const availableModels = listData.models || [];
    const selectedModel = availableModels.find((m: any) => 
      m.supportedGenerationMethods.includes("generateContent") && 
      (m.name.includes("flash") || m.name.includes("pro"))
    );

    if (!selectedModel) {
      throw new Error(`Tu clave de API no tiene modelos de generación disponibles. Modelos encontrados: ${availableModels.length}`);
    }

    modelName = selectedModel.name; // Ej: "models/gemini-1.5-flash"
    cachedModel = { name: modelName, until: Date.now() + 60 * 60_000 };
    }
    const chatUrl = `https://generativelanguage.googleapis.com/v1/${modelName}:generateContent`;

    // 3. Proceder con el chat usando el modelo descubierto
    const contents = [
      { 
        role: "user", 
        parts: [{ text: `INSTRUCCIONES DE IDENTIDAD Y CONOCIMIENTO: ${SYSTEM_PROMPT}` }] 
      },
      { 
        role: "model", 
        parts: [{ text: "Entendido. Soy el Agente de La Unión Americana. He procesado el Proyecto Fundacional. ¿En qué puedo ayudarte?" }] 
      },
      ...history.map(h => ({
        role: h.role === "model" ? "model" : "user",
        parts: h.parts
      })),
      { role: "user", parts: [{ text: message }] }
    ];

    const response = await fetch(chatUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 1000,
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Error en API Rest:", data);
      throw new Error(data.error?.message || "Error desconocido en la API");
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    
    if (!text) {
      throw new Error("La IA respondió pero no generó texto.");
    }

    return { text, success: true };

  } catch (error: any) {
    console.error("Fallo definitivo en ChatAgent:", error);
    return { 
      error: `Error de conexión: ${error.message}. Asegúrate de que la API KEY de Google AI Studio sea válida.`, 
      success: false 
    };
  }
}
