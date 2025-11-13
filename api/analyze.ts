import { GoogleGenAI, Type } from "@google/genai";
import type { UserData } from '../types';

const buildPrompt = (pdfText: string, userData: UserData): string => {
  return `
    **Contexto general:**
    Actúas como un analista experto de RRHH. Tu tarea es analizar documentos de evaluación de desempeño de uno o varios períodos para un colaborador, transformándolos en un informe estructurado, conciso y accionable. La brevedad y el impacto son clave.

    **Datos del Colaborador:**
    - Nombre: ${userData.name}, Área: ${userData.area}, Puesto: ${userData.position}, Seniority: ${userData.seniority}

    **Instrucciones sobre Seniority (MUY IMPORTANTE):**
    Ajusta tus criterios de evaluación y expectativas basándote en el seniority del colaborador. No puedes evaluar a todos por igual.
    - **Para un 'Analista' o 'Especialista':** Enfócate en la calidad de la ejecución de tareas, habilidades técnicas, proactividad, colaboración con pares y cumplimiento de objetivos individuales.
    - **Para un 'Líder' o 'Gerente':** Enfócate en habilidades de liderazgo, desarrollo del equipo, pensamiento estratégico, impacto en los resultados del área/negocio, gestión de stakeholders y comunicación a nivel directivo. Las expectativas son significativamente más altas.

    **Objetivo Principal:**
    1.  Analizar la información de todos los documentos. Si hay varios períodos (marcados con "--- INICIO PERÍODO: AÑO ---"), el análisis principal debe centrarse en el **período más reciente**.
    2.  Extraer los datos clave en el schema JSON, siendo selectivo y priorizando el impacto.
    3.  Generar insights de valor para el período más reciente, **considerando siempre el seniority**.

    **Instrucciones de Análisis (Período más reciente):**
    - **puntuacion_general:** Evalúa el contenido global del período más reciente y asigna una puntuación del 1 al 10, **ajustada por el seniority**. Sé crítico y equilibrado. 7-8 es un desempeño sólido que cumple lo esperado **para su nivel**.
    - **logros_destacados, fortalezas, oportunidades_mejora:** Identifica los **3 a 5 puntos MÁS IMPORTANTES** para cada categoría. Sé selectivo.
    - **competencias_evaluadas:** Evalúa 5 a 7 competencias clave del último período en una escala de 1 a 5 (1=necesita desarrollo, 5=sobresaliente). La selección de competencias debe ser relevante para el seniority:
        - Si el seniority es 'Líder' o 'Gerente', OBLIGATORIAMENTE debes incluir 'Visión Estratégica' entre las competencias evaluadas.
        - Si el seniority es 'Analista' o 'Especialista', enfócate en competencias como Calidad del Trabajo, Proactividad, Colaboración.
    - **resumen_ejecutivo:** Un resumen directo y accionable en **3 viñetas**. Formato: Un único string usando '•' y saltos de línea (\n).
        • Principal Logro/Fortaleza: [Una frase concisa]
        • Principal Oportunidad de Mejora: [Una frase concisa]
        • Conclusión / Siguiente Paso Clave: [Una frase concisa]
    - **preguntas_discusion:** Sugiere 2-3 preguntas abiertas, concisas e impactantes para una reunión de feedback.

    **Análisis de Evolución (Comparativo):**
    - **Esta sección SÓLO se completa si hay texto de más de un período.**
    - Compara el período más reciente con los anteriores de forma breve.
    - **puntuaciones_historicas:** Si hay múltiples períodos, extrae la puntuación general del período más reciente y de todos los períodos anteriores que encuentres en el texto.
    - **resumen_trayectoria:** Describe la evolución general en 1-2 frases.
    - **progreso_en_oportunidades, fortalezas_consistentes, desafios_recurrentes:** Menciona solo los 1-2 puntos más relevantes para cada uno.

    **Texto de los Documentos:**
    \`\`\`
    ${pdfText}
    \`\`\`
  `;
};

const evolutionAnalysisSchema = {
    type: Type.OBJECT,
    properties: {
        resumen_trayectoria: { type: Type.STRING, description: "Un párrafo describiendo la evolución general del colaborador a lo largo de los períodos." },
        progreso_en_oportunidades: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista de áreas de mejora pasadas que han sido superadas." },
        fortalezas_consistentes: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista de fortalezas que se mantienen a lo largo del tiempo." },
        desafios_recurrentes: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista de áreas de mejora que persisten a través de las evaluaciones." },
        puntuaciones_historicas: { 
            type: Type.ARRAY,
            nullable: true,
            description: "Historial de puntuaciones generales a lo largo de los períodos evaluados.",
            items: {
                type: Type.OBJECT,
                properties: {
                    anio: { type: Type.STRING },
                    puntuacion: { type: Type.NUMBER }
                },
                required: ["anio", "puntuacion"]
            }
        }
    },
    required: ["resumen_trayectoria", "progreso_en_oportunidades", "fortalezas_consistentes", "desafios_recurrentes"]
};

const responseSchema = {
    type: Type.OBJECT,
    properties: {
        año: { type: Type.STRING, description: "El año o período de la evaluación MÁS RECIENTE." },
        colaborador: { type: Type.STRING },
        area: { type: Type.STRING },
        puesto: { type: Type.STRING },
        seniority: { type: Type.STRING, description: "El nivel de seniority del colaborador." },
        tipo_documento: { type: Type.STRING, description: "Tipo de documento del período más reciente." },
        objetivos_principales: { type: Type.ARRAY, items: { type: Type.STRING } },
        logros_destacados: { type: Type.ARRAY, items: { type: Type.STRING } },
        fortalezas: { type: Type.ARRAY, items: { type: Type.STRING } },
        oportunidades_mejora: { type: Type.ARRAY, items: { type: Type.STRING } },
        comentarios_jefe: { type: Type.STRING },
        evaluacion_general: { type: Type.STRING, description: "Resumen de la evaluación general del período más reciente." },
        competencias_evaluadas: {
            type: Type.ARRAY,
            description: "Evaluación de competencias clave del último período en una escala de 1 a 5.",
            items: {
                type: Type.OBJECT,
                properties: {
                    nombre: { type: Type.STRING },
                    puntuacion: { type: Type.NUMBER, description: "Puntuación de 1 a 5" }
                },
                required: ["nombre", "puntuacion"]
            }
        },
        sentimiento_general: { type: Type.STRING, description: "Sentimiento general (positivo, neutral, negativo) del período más reciente." },
        puntuacion_general: { type: Type.NUMBER },
        resumen_ejecutivo: { type: Type.STRING, description: "Resumen conciso en 3 viñetas (un solo string con '•' y saltos de línea)." },
        preguntas_discusion: { type: Type.ARRAY, items: { type: Type.STRING } },
        analisis_evolucion: { ...evolutionAnalysisSchema, nullable: true, description: "Análisis comparativo si hay múltiples períodos. Nulo si solo hay uno." }
    },
    required: [
        "año", "colaborador", "area", "puesto", "seniority", "tipo_documento", "objetivos_principales", 
        "logros_destacados", "fortalezas", "oportunidades_mejora", "comentarios_jefe",
        "evaluacion_general", "competencias_evaluadas", "sentimiento_general",
        "puntuacion_general", "resumen_ejecutivo", "preguntas_discusion"
    ]
};

// Vercel Serverless Function
export default async function handler(req: any, res: any) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    try {
        const { pdfText, userData } = req.body;

        if (!pdfText || !userData) {
            return res.status(400).json({ error: 'Faltan datos (pdfText o userData) en la solicitud.' });
        }
    
        const API_KEY = process.env.GEMINI_API_KEY;
        if (!API_KEY) {
            return res.status(500).json({ error: "La clave de API no está configurada en el servidor." });
        }
        const ai = new GoogleGenAI({ apiKey: API_KEY });

        const prompt = buildPrompt(pdfText, userData);
    
        const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: prompt,
            config: {
                responseMimeType: "application/json",
                responseSchema: responseSchema,
            },
        });

        const jsonText = response.text;
        if (!jsonText) {
            return res.status(500).json({ error: "La respuesta de la API de IA estaba vacía." });
        }

        const result = JSON.parse(jsonText);
    
        result.colaborador = userData.name;
        result.area = userData.area;
        result.puesto = userData.position;
        result.seniority = userData.seniority;

        if (result.analisis_evolucion && Object.keys(result.analisis_evolucion).length === 0) {
            result.analisis_evolucion = null;
        }

        return res.status(200).json(result);

    } catch (error: any) {
        console.error("Error en /api/analyze:", error);
        res.status(500).json({ error: error.message || 'Ocurrió un error interno en el servidor.' });
    }
}