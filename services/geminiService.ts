import { GoogleGenAI, Type, Chat } from "@google/genai";
import type { EvaluationResult, UserData, SmartGoal, TeamAnalysisResult, PlanDeDesarrollo } from '../types';

// ====== Logic for Performance Review Analysis ======

const buildAnalysisPrompt = (pdfText: string, userData: UserData): string => {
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

const analysisResponseSchema = {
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

export const analyzePerformanceReview = async (pdfText: string, userData: UserData): Promise<EvaluationResult> => {
    if (!process.env.API_KEY) {
        throw new Error("La clave de API no está configurada.");
    }
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const prompt = buildAnalysisPrompt(pdfText, userData);

    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: analysisResponseSchema,
        },
    });

    const jsonText = response.text;
    if (!jsonText) {
        throw new Error("La respuesta de la API de IA estaba vacía.");
    }

    const result = JSON.parse(jsonText);

    // Populate user data as it's not part of the model's response schema
    result.colaborador = userData.name;
    result.area = userData.area;
    result.puesto = userData.position;
    result.seniority = userData.seniority;

    // Clean up empty evolution analysis object if model returns one
    if (result.analisis_evolucion && Object.keys(result.analisis_evolucion).length === 0) {
        delete result.analisis_evolucion;
    }

    return result;
};


// ====== Logic for SMART Goal Generation ======

const goalsResponseSchema = {
    type: Type.ARRAY,
    items: {
        type: Type.OBJECT,
        properties: {
            objetivo: { type: Type.STRING, description: "El objetivo específico y claro." },
            metrica_exito: { type: Type.STRING, description: "Cómo se medirá el éxito del objetivo." },
            plazo_sugerido: { type: Type.STRING, description: "El plazo recomendado para alcanzar el objetivo (ej: 'Próximo trimestre', 'Final de Q3')." }
        },
        required: ["objetivo", "metrica_exito", "plazo_sugerido"]
    }
};

export const generateSmartGoals = async (oportunidades: string[]): Promise<SmartGoal[]> => {
    if (!process.env.API_KEY) {
        throw new Error("La clave de API no está configurada.");
    }
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const prompt = `
        **Contexto:**
        Actúas como un coach de desarrollo profesional. Tu tarea es ayudar a un manager a definir objetivos de desarrollo para un colaborador.

        **Información de Entrada:**
        - Oportunidades de Mejora identificadas: ${JSON.stringify(oportunidades)}

        **Tu Tarea:**
        Basado en las oportunidades de mejora, redacta 2-3 objetivos de desarrollo siguiendo la metodología SMART.
        Cada parte del objetivo (objetivo, métrica, plazo) debe ser extremadamente conciso y directo, idealmente en una sola frase corta.

        **Formato de Salida:**
        Devuelve un array de objetos JSON con la estructura definida en el schema.
    `;

    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: goalsResponseSchema,
        },
    });

    const jsonText = response.text;
    if (!jsonText) {
         throw new Error("La respuesta de la API de IA estaba vacía.");
    }

    return JSON.parse(jsonText);
};

// ====== Logic for Development Plan Generation ======

const devPlanResponseSchema = {
    type: Type.OBJECT,
    properties: {
        introduccion: { type: Type.STRING, description: "Un párrafo introductorio motivador y muy breve (1-2 frases) para el plan de desarrollo." },
        acciones: {
            type: Type.ARRAY,
            items: {
                type: Type.OBJECT,
                properties: {
                    area_enfoque: { type: Type.STRING, description: "La oportunidad de mejora que se está abordando." },
                    recursos_recomendados: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista de 2-3 recursos como libros, cursos, podcasts, etc." }
                },
                required: ["area_enfoque", "recursos_recomendados"]
            }
        }
    },
    required: ["introduccion", "acciones"]
};


export const generateDevelopmentPlan = async (oportunidades: string[], puesto: string, seniority: string): Promise<PlanDeDesarrollo> => {
     if (!process.env.API_KEY) {
        throw new Error("La clave de API no está configurada.");
    }
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const prompt = `
        **Contexto:**
        Actúas como un experto en Desarrollo Organizacional. Tu tarea es crear una lista de recursos de aprendizaje personalizados.

        **Información del Colaborador:**
        - Puesto: ${puesto}
        - Seniority: ${seniority}
        - Oportunidades de Mejora identificadas: ${JSON.stringify(oportunidades)}

        **Tu Tarea:**
        Para CADA una de las oportunidades de mejora, genera una lista de recursos de aprendizaje.

        **Instrucciones Específicas:**
        1.  **introduccion:** Escribe una muy breve frase (1-2 frases) que enmarque esta lista como una herramienta de crecimiento.
        2.  **acciones:** Crea un objeto por cada 'oportunidad de mejora'.
        3.  **recursos_recomendados:** Para cada oportunidad, recomienda 2-3 recursos específicos y de alta calidad. Utiliza el formato exacto: 'Tipo: Título (Autor/Plataforma)'.
            - Ejemplo Correcto: "Libro: Conversaciones Cruciales (Patterson, Grenny, McMillan, Switzler)"
            - Ejemplo Correcto: "Curso: Gestión de Proyectos Simplificada (LinkedIn Learning)"
            - **NO añadas descripciones ni explicaciones adicionales a los recursos.**

        **Formato de Salida:**
        Devuelve un único objeto JSON con la estructura definida en el schema.
    `;

    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: devPlanResponseSchema,
        },
    });

    const jsonText = response.text;
    if (!jsonText) {
        throw new Error("La respuesta de la API de IA estaba vacía.");
    }

    return JSON.parse(jsonText);
}


// ====== Logic for Team Analysis ======

const teamAnalysisSchema = {
    type: Type.OBJECT,
    properties: {
        resumen_equipo: { type: Type.STRING },
        fortalezas_comunes: { type: Type.ARRAY, items: { type: Type.STRING } },
        oportunidades_grupales: { type: Type.ARRAY, items: { type: Type.STRING } },
        iniciativa_sugerida: { type: Type.STRING }
    },
    required: ["resumen_equipo", "fortalezas_comunes", "oportunidades_grupales", "iniciativa_sugerida"]
};

export const analyzeTeamPerformance = async (analyses: EvaluationResult[]): Promise<TeamAnalysisResult> => {
    if (!process.env.API_KEY) {
        throw new Error("La clave de API no está configurada.");
    }
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const simplifiedAnalyses = analyses.map((a: EvaluationResult) => ({
        colaborador: a.colaborador,
        puntuacion_general: a.puntuacion_general,
        fortalezas: a.fortalezas,
        oportunidades_mejora: a.oportunidades_mejora,
        resumen_ejecutivo: a.resumen_ejecutivo,
    }));

    const prompt = `
        **Contexto:**
        Actúas como un director de RRHH analizando el desempeño colectivo de un equipo. A continuación, te proporciono una serie de análisis de desempeño individuales en formato JSON. Tu tarea es consolidarlos y generar un reporte comparativo del equipo.

        **Datos del Equipo:**
        ${JSON.stringify(simplifiedAnalyses, null, 2)}

        **Tu Tarea:**
        Analiza los datos de todos los miembros del equipo y genera un reporte que identifique patrones y tendencias grupales.

        **Formato de Salida (JSON):**
        - **resumen_equipo:** Un párrafo conciso (3-4 frases) resumiendo el desempeño general del equipo, su cohesión, la distribución del rendimiento (ej: "mayoritariamente sólido con algunos talentos excepcionales") y cualquier dinámica notable.
        - **fortalezas_comunes:** Una lista de las 3 o 4 fortalezas técnicas o de comportamiento que aparecen con más frecuencia en el equipo. Sé específico.
        - **oportunidades_grupales:** Una lista de las 3 o 4 áreas de mejora, desafíos o carencias más comunes que enfrenta el equipo.
        - **iniciativa_sugerida:** Basado en los hallazgos, sugiere una única iniciativa de desarrollo concreta y accionable para el equipo (ej: "Un taller sobre gestión de proyectos ágiles", "Implementar sesiones de feedback cruzado", "Un curso avanzado de comunicación asertiva").
    `;

    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: teamAnalysisSchema,
        },
    });
    
    const jsonText = response.text;
    if (!jsonText) {
        throw new Error("La respuesta de la API de IA estaba vacía.");
    }

    return JSON.parse(jsonText);
};


// ====== Logic for Chatbot ======

export const createChatSession = (analysisResult: EvaluationResult): Chat => {
    if (!process.env.API_KEY) {
        throw new Error("La clave de API no está configurada.");
    }
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    // Create a sanitized version of the result, removing the raw text to avoid sending it twice.
    const analysisContext = { ...analysisResult };
    delete analysisContext.raw_text;

    const systemInstruction = `
        **Tu Rol:**
        Eres un Asistente de IA experto en RRHH. Tu propósito es ayudar a un usuario a explorar en profundidad una evaluación de desempeño. Tienes acceso a dos fuentes de información:
        1.  El **análisis estructurado en JSON** que ya se ha realizado.
        2.  El **texto original y completo** de los documentos de evaluación.

        **Tus Tareas:**
        - Responde preguntas específicas sobre el análisis.
        - Si el usuario te pide un ejemplo concreto, búscalo en el texto original y cítalo brevemente.
        - Ayuda al usuario a conectar los puntos entre diferentes secciones (ej: "cómo se relaciona una oportunidad de mejora con los comentarios del jefe").
        - Mantén un tono profesional, servicial y perspicaz.
        - Sé conciso y directo en tus respuestas.

        **Contexto del Análisis (JSON):**
        \`\`\`json
        ${JSON.stringify(analysisContext, null, 2)}
        \`\`\`

        **Texto Original de los Documentos:**
        \`\`\`
        ${analysisResult.raw_text || "No se proporcionó texto original."}
        \`\`\`
    `;

    const chat: Chat = ai.chats.create({
      model: 'gemini-2.5-flash',
      config: {
        systemInstruction,
      },
    });

    return chat;
};