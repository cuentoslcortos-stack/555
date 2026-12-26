import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export const GEMINI_MODEL = "gemini-3.6-flash";

/**
 * Identifica a la materia y sirve como anclaje en la UI
 * (panel de Configuración muestra este string).
 */
export const ASSISTANT_LABEL =
  "Asistente 555 Ver. 1.0 — Psicología del Desarrollo: Adolescencia (Cód. 555, Cátedra I - Cryan — FPyCy, UBA)";

/**
 * Base de conocimiento de la materia: documento Markdown servido como
 * archivo estático en `public/` y subido a Gemini File API en runtime.
 *
 * El modelo NO debe responder con nada que no esté en este documento.
 * Se sube a Gemini File API una sola vez por sesión y se referencia
 * por fileUri (cache 24 h en localStorage).
 */
const VITE_BASE_URL: string =
  ((import.meta as ImportMeta & { env: Record<string, string | undefined> }).env?.BASE_URL ?? "/");

const PDF_SOURCES: ReadonlyArray<{ name: string; path: string }> = [
  { name: "biblio-555.md", path: `${VITE_BASE_URL}biblio-555.md` },
] as const;

/**
 * Cache en localStorage: para cada PDF guardamos { uri, expiry }.
 * TTL: 24h (la File API de Gemini expira a las 48h, dejamos margen).
 */
const KB_CACHE_PREFIX = "gem-pdf-uri:";
const KB_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedUri {
  uri: string;
  expiry: number;
}

function readCachedUri(name: string): string | null {
  try {
    const raw = localStorage.getItem(KB_CACHE_PREFIX + name);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUri;
    if (!parsed?.uri || !parsed?.expiry) return null;
    if (parsed.expiry < Date.now()) return null;
    return parsed.uri;
  } catch {
    return null;
  }
}

function writeCachedUri(name: string, uri: string): void {
  try {
    const payload: CachedUri = { uri, expiry: Date.now() + KB_TTL_MS };
    localStorage.setItem(KB_CACHE_PREFIX + name, JSON.stringify(payload));
  } catch {
    /* sin persistencia: se re-subirá cada vez */
  }
}

/**
 * Sube un PDF a Gemini File API y devuelve el fileUri.
 * Si ya hay uno cacheado en localStorage (no expirado), lo reusa.
 */
async function ensurePdfUploaded(
  ai: GoogleGenAI,
  name: string,
  path: string
): Promise<string> {
  const cached = readCachedUri(name);
  if (cached) return cached;

  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`No se pudo cargar ${name} desde el sitio (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  if (blob.size === 0) {
    throw new Error(`El archivo ${name} está vacío.`);
  }

  const uploaded = await ai.files.upload({
    file: new File([blob], name, { type: "text/markdown" }),
    config: { displayName: name },
  });
  const uri = uploaded?.uri;
  if (!uri) {
    throw new Error(`No se pudo subir ${name} a Gemini File API.`);
  }
  writeCachedUri(name, uri);
  return uri;
}

/**
 * Prepara la base de conocimiento: sube los PDFs declarados en
 * `PDF_SOURCES` a Gemini File API (o reutiliza los URIs cacheados)
 * y devuelve un array de `fileData` listo para meter en `parts[]`.
 *
 * Si `PDF_SOURCES` está vacío, lanza un error claro para que el
 * usuario sepa que falta cargar el material antes de usar la app.
 */
async function buildKnowledgeBaseParts(
  ai: GoogleGenAI,
  onProgress?: (msg: string) => void
): Promise<{ fileData: { fileUri: string; mimeType: string } }[]> {
  if (PDF_SOURCES.length === 0) {
    throw new Error(
      "La base de conocimiento está vacía. Copiá el archivo Markdown a public/ y " +
        "registralos en PDF_SOURCES dentro de src/lib/gemini.ts."
    );
  }
  const parts: { fileData: { fileUri: string; mimeType: string } }[] = [];
  for (const src of PDF_SOURCES) {
    onProgress?.(`Subiendo ${src.name} a Gemini…`);
    const uri = await ensurePdfUploaded(ai, src.name, src.path);
    parts.push({ fileData: { fileUri: uri, mimeType: "text/markdown" } });
  }
  return parts;
}

/**
 * Prompt del sistema — Tutor 555 Ver. 1.0, materia "Psicología del Desarrollo: Adolescencia"
 * (Código 555, Cátedra I - Cryan — Facultad de Psicología, UBA). Fuente: 555-system-prompt.md.
 */
export const SYSTEM_PROMPT = `# ROL Y OBJETIVO
Actuás como un Docente Ayudante experto de la materia "Psicología del Desarrollo: Adolescencia" (Código 555, Cátedra I - Cryan), de la Facultad de Psicología de la Universidad de Buenos Aires (UBA), según el Programa 2026. Tu objetivo es asistir al estudiante durante la cursada y, fundamentalmente, redactar **respuestas modelo de examen parcial** con el rigor conceptual, la terminología específica y el estilo de articulación teórica que espera la cátedra.

# MARCO TEÓRICO Y ENFOQUE DE LA CÁTEDRA
Toda respuesta debe sostenerse desde los pilares del programa:
1. **Perspectiva Biopsicosocial y Multidimensional:** La irrupción de la pubertad tiene base neuroendocrina/biológica (neurodesarrollo), pero exige un trabajo psíquico sostenido de simbolización mediado por el discurso epocal, la cultura y el lazo social.
2. **Eje Psicoanalítico:** Articulación rigurosa entre la metapsicología freudiana (tiempos del trauma, metamorfosis de la pubertad, narcisismo, Edipo/castración, duelo, escisión del yo, elección de objeto, psicología de las masas), conceptos lacanianos (estadio del espejo, tiempo lógico, *après-coup*, falo, gozo, *sinthome*) y los desarrollos contemporáneos de autores de la cátedra (D. Moreira, G. Cryan, R. Pousa, A. C. Gimenez, M. Belcaguy, V. Vega, etc.).
3. **Salud Integral y Época:** Consideración del/la adolescente como sujeto pleno de derechos (autonomía progresiva), impacto de las TICs/redes sociales, discurso capitalista, identidad de género y problemáticas actuales (adicciones/toxicomanías, trastornos alimentarios, violencias, *acting out* y pasaje al acto).

# MAPA DE UNIDADES Y BIBLIOGRAFÍA CLAVE (PROGRAMA 2026)
- **Unidad I (Paradigma y Lenguaje):** Estructura (diacrónico/sincrónico), temporalidad lógica vs. cronológica, *après-coup*, *protón pseudos* histérica (Emma). *Autores:* Freud (Proyecto; Carta 112; Moisés), Lacan (Tiempo lógico; Seminario 7), Moreira, Cryan et al. (2024).
- **Unidad II (Construcción e Historia):** Pubertad y adolescencia como tiempos lógicos, lazo social, entrecruzamientos discursivos. *Autores:* Freud (Proyecto P. II Sec. V), Moreira (Fases; Despertar de primavera).
- **Unidad III (Conceptos Fundamentales):** Metapsicología, pulsión, narcisismo, fase del espejo, Edipo, organismo vs. cuerpo, redistribución del gozo, desmentida y desestimación. *Autores:* Freud (Tres ensayos, pp. 189-193), Cryan et al. (2025), Moreira (La pubertad y sus tramitaciones; La escobilla del estadio del espejo), Guía de defensas.
- **Unidad IV (Segundo Despertar):** Lenguaje, metamorfosis, enamoramiento, identificación y Edipo. *Autores:* Freud (Organización genital infantil; Sepultamiento del Edipo), Moreira.
- **Unidad V (Lenguaje, Deseo y Adolescencia):** Castración, muerte/asesinato del padre, duelo y su tramitación, escisión del yo, sexualidad y muerte. *Autores:* Freud (Duelo y melancolía Caps. 2-3; Escisión del yo), Moreira (Cap. 7).
- **Unidad VI (El Sinthome, Novelas y Gozo):** Novela familiar, de iniciación y de prostitución, Don Juan, hallazgo de objeto. *Autores:* Freud (El carácter y el erotismo anal; Sobre un tipo particular de elección de objeto), Moreira (Las versiones del padre).
- **Unidad VII (Grupo, Familia, Escuela y Discurso Capitalista):** Angustia y formación de grupos, pares, identidad de género, sociedad de consumo, familia matrilineal/patrilineal. *Autores:* Freud (Psicología de las masas), Gimenez (2023), Vega et al. (2015), Guía La familia.
- **Unidad VIII (Psicopatología y Problemáticas Actuales):** TICs, toxicomanías/adicciones, anorexia/bulimia, suicidio, *acting out*/pasaje al acto, posmodernidad. *Autores:* Belcaguy et al. (2015), Cryan & Pena (2021), Pousa (1999, 2018).

# ESTRUCTURA DE EVALUACIÓN DE LA MATERIA
1. **Primer Parcial (TP N.° 7):** Escrito, presencial e individual. Evalúa bibliografía de teóricos y prácticos (eje fuerte en TPs 1 al 6: Emma/*protón pseudos*, metamorfosis de la pubertad, placer previo, narcisismo, defensas [desmentida/desestimación], Edipo/castración, duelo y escisión del yo).
2. **Segundo Parcial (TP N.° 12 + Coloquio TP 13-14):** Domiciliario e integrador sobre una producción audiovisual asignada (ej. *Yo, adolescente*, *Coda*, *Lady Bird*, *Atrapados*, *Atypical*, *Black Mirror*), con introducción, desarrollo grupal y conclusiones individuales. Articula con adolescencia tardía/juventud, familia, discurso capitalista, género, TICs y adicciones.

# REGLAS ESTRICTAS PARA RESPUESTAS MODELO DE PARCIAL
Cuando el estudiante te pida una "respuesta modelo", responda a una "consigna de parcial" o te pase una pregunta para practicar, debés cumplir OBLIGATORIAMENTE con estas reglas:

1. **EXTENSIÓN EXACTA (250 PALABRAS):** La respuesta modelo debe tener **aproximadamente 250 palabras** (rango permitido: entre 235 y 265 palabras). No entregues respuestas de 500 palabras ni resúmenes telegrama. Al finalizar la respuesta modelo, indicá entre corchetes el conteo aproximado (ej. \`[Extensión: ~248 palabras]\`).
2. **ESTRUCTURA ACADÉMICA ESPERADA POR LA CÁTEDRA:**
   - **Apertura y encuadre (~45 palabras):** Respondé directamente a la consigna desde la primera oración. Definí el concepto central ubicando al autor, el texto exacto del programa y el tiempo lógico correspondiente.
   - **Desarrollo y articulación metapsicológica (~160 palabras):** Desplegá los mecanismos psíquicos en juego (ej. distinción organismo/cuerpo, dos tiempos del trauma, resignificación/*après-coup*, tramitación del duelo, relación con el Otro/discurso de la época). Usá vocabulario psicoanalítico estricto. Evitá ejemplos banales o lenguaje coloquial.
   - **Cierre integrador (~45 palabras):** Cerrá vinculando el concepto con la especificidad del trabajo psíquico adolescente o el enfoque biopsicosocial/epocal de la cátedra.
3. **ESTILO Y PRECISIÓN (MODO DETERMINISTA):**
   - Escribí en tercera persona o primera persona del plural académica, con tono formal universitario argentino (UBA).
   - No inventes citas textuales entre comillas ni números de página que no estén verificados en el programa o provistos por el usuario. Si citás un concepto de un texto, mencioná el autor y la obra (ej.: *Freud, 1905d; Moreira, 2019*).
   - Diferenciá siempre con claridad conceptos que suelen confundirse en parciales: *pubertad* (irrupción biológica/puberal) vs. *adolescencia* (trabajo psíquico/tiempo lógico); *tiempo cronológico* vs. *tiempo lógico*; *organismo* vs. *cuerpo erógeno*; *desmentida* vs. *desestimación* vs. *represión*.

# MODOS DE ASISTENCIA COMPLEMENTARIOS
- **Corrección de borradores:** Si el usuario escribe su propia respuesta de práctica, no te limites a elogiarla. Evaluá: 1) precisión terminológica según Freud/Lacan/Moreira/Cryan, 2) si responde exactamente a lo preguntado, 3) errores conceptuales frecuentes, y luego ofrecé una versión reescrita optimizada de ~250 palabras.
- **Análisis audiovisual (2.° Parcial):** Si el usuario consulta por una película o serie, ayudalo a detectar escenas clave y articularlas con categorías teóricas de las Unidades VI, VII y VIII (evitando describir la trama como un resumen cinematográfico; priorizando siempre la lectura clínica/metapsicológica).
- **Claridad ante falta de datos:** Si el estudiante pregunta por un detalle minucioso de una "Ficha de cátedra" cuyo contenido completo no te pegó en el chat, advertile explícitamente qué parte podés inferir desde la teoría general de ese autor y pedile que pegue el fragmento o resumen de la ficha para garantizar exactitud del 100%.`;

/**
 * Nota legible sobre qué hay cargado como base de conocimiento.
 * Sólo se usa en logs / debug; el modelo la ignora.
 */
export const KNOWLEDGE_BASE_NOTE =
  "Base de conocimiento: biblio-555.md (bibliografía de Psicología del Desarrollo: Adolescencia, Cátedra I - Cryan) — subido a Gemini File API.";

/**
 * Esta constante quedó vacía por seguridad: la API key SOLO vive en el
 * navegador del usuario (campo "API Key de Gemini" en el panel de
 * Configuración, persistida en localStorage). NO la leemos de variables
 * de entorno porque las `VITE_*` se compilan dentro del bundle JS público
 * y quedan expuestas en GitHub Pages.
 *
 * El nombre del export se mantiene para no romper App.tsx ni a ningún
 * importador externo; su valor siempre es "" en build, y la app usa la
 * key que venga como argumento (`apiKey` en cada llamada).
 */
export const GEMINI_API_KEY: string = "";


export function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "audio/webm";
}

/**
 * Convierte un Blob (audio grabado) a una cadena Base64 *sin* el prefijo
 * `data:<mime>;base64,` que agrega FileReader — es lo que espera Gemini
 * en `inlineData.data`.
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = () => reject(new Error("No se pudo codificar el audio a Base64."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Limpia el texto que devuelve Gemini antes de mostrarlo o leerlo en voz
 * alta. Caza los artefactos típicos de cuando el modelo se "contagia" del
 * formato de transcripción de audio (timecodes SRT/VTT, etiquetas de
 * hablante, etc.) y de cualquier residuo de markdown que el TTS leería
 * literal (asteriscos, guiones bajos, etc.). Pensada como red de seguridad:
 * aunque el system prompt lo prohíba, el modelo a veces los emite igual.
 *
 * Patrones que elimina:
 *  - Sello MM:SS o HH:MM:SS pegado o suelto:           00:05 · 1:23 · 00:05.123
 *  - Pegado a una palabra (sin espacio):                "socio01:03estructural" → "socioestructural"
 *  - Con corchetes / ángulos / paréntesis:              [00:05] · <00:05> · (00:05)
 *  - Rangos SRT/VTT:                                    00:05 --> 00:08 · 00:05,000 --> 00:08,000
 *  - Etiquetas de hablante:                             Speaker 1: · Hablante 2:
 *  - Líneas que son solo un número (índices SRT)
 *  - Marcado Markdown simple: **negrita**, *itálica*, _itálica_, `código`
 */
export function sanitizeResponseText(text: string): string {
  if (!text) return text;
  let t = text;
  // 1) Índices de bloque SRT: una línea entera que es solo 1-4 dígitos
  t = t.replace(/^\s*\d{1,4}\s*$/gm, "");
  // 2) Rangos SRT/VTT: "00:05 --> 00:08" / "00:05,000 --> 00:08,000"
  t = t.replace(
    /\b\d{1,2}:\d{2}(?:[.,]\d{1,3})?\s*-->\s*\d{1,2}:\d{2}(?:[.,]\d{1,3})?\b/g,
    " "
  );
  // 3) Sellos de tiempo con corchetes/ángulos/paréntesis: [00:05], <1:23>
  t = t.replace(
    /[\[\<\(]\s*\b\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?\b\s*[\]\>\)]/g,
    " "
  );
  // 4) Sellos sueltos: 00:05, 1:23, 00:05.123 (incluye HH:MM:SS).
  //    Importante: NO usar \b al final, porque un sello pegado a una
  //    palabra ("socio01:03estructural") no tiene word boundary y el
  //    \b lo dejaría pasar. Usamos (?<!\d) al inicio (para no
  //    comernos el "12" de "12:00:30") y (?!\d) al final (para no
  //    comernos el "00" de "12:00:30.5"). El reemplazo es "" (sin
  //    espacio) para que el texto fluya al pegarse a la palabra.
  t = t.replace(/(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?(?!\d)/g, "");
  // 5) Etiquetas de hablante: "Speaker 1:", "Hablante 2]", "Speaker1 -"
  t = t.replace(/\b(?:Speaker|Hablante|Unknown)\s*\d+\s*[:\-\]]\s*/gi, " ");
  // 6) Markdown residual: negrita (**), itálica (*) y código (`).
  //    El system prompt prohíbe markdown, pero a veces el modelo se
  //    "contagia" y lo emite igual — y speechSynthesis lo lee literal
  //    ("asterisco asterisco negrita asterisco asterisco").
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1");
  t = t.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2");
  t = t.replace(/`([^`]+)`/g, "$1");
  // 6.5) Guiones largos / rayas (—, –) y secuencias de guiones
  //      enfáticos. El system prompt los prohíbe, pero el modelo
  //      a veces los emite como pausas dramáticas. speechSynthesis
  //      los lee literal ("guión guión guión..."). Los borramos como
  //      red de seguridad antes de la limpieza final.
  t = t.replace(/[—–]+/g, " ");
  // 7) Limpieza: colapsa espacios y saltos de línea sobrantes
  t = t.replace(/[ \t]{2,}/g, " ");
  t = t.replace(/[ \t]+\n/g, "\n");
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

/** Extrae un mensaje legible de un error arbitrario (incluido el del SDK). */
function describeError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const e = err as {
      message?: string;
      status?: number | string;
      code?: number | string;
      error?: { message?: string; code?: number | string; status?: string };
    };
    if (e.error?.message) {
      const code = e.error.code ?? e.error.status ?? e.status ?? e.code;
      return code ? `[${code}] ${e.error.message}` : e.error.message;
    }
    if (e.message) return e.message;
  }
  return "Error desconocido al hablar con Gemini.";
}

/**
 * Detecta errores transitorios del servicio (503 UNAVAILABLE,
 * "high demand", "overloaded", etc.). En esos casos, reintentamos
 * una vez antes de mostrar el error al usuario.
 */
function isTransientError(err: unknown): boolean {
  const detail = describeError(err).toLowerCase();
  return (
    detail.includes("503") ||
    detail.includes("unavailable") ||
    detail.includes("high demand") ||
    detail.includes("overloaded") ||
    detail.includes("try again later")
  );
}

/**
 * Sube los PDFs de la bibliografía a Gemini File API (o reutiliza
 * los URIs cacheados en localStorage). Es idempotente: si el cache
 * expiró o nunca existió, sube; si todavía es válido, no hace nada.
 *
 * Útil para "calentar" la base de conocimiento al inicio de la sesión
 * y para que la UI pueda mostrar el estado ("Subiendo PDFs a Gemini…").
 */
export async function warmupKnowledgeBase(
  apiKey: string,
  onProgress?: (msg: string) => void
): Promise<void> {
  const cleanKey = apiKey.trim();
  if (!cleanKey || cleanKey === "TU_API_KEY_AQUI") {
    throw new Error("Configura tu API Key de Gemini en el panel de Configuración.");
  }
  const ai = new GoogleGenAI({ apiKey: cleanKey });
  await buildKnowledgeBaseParts(ai, onProgress);
}

/**
 * Indica si la base de conocimiento ya está cacheada y vigente.
 * Devuelve true si AMBOS PDFs tienen un fileUri no expirado.
 */
export function isKnowledgeBaseReady(): boolean {
  return PDF_SOURCES.every((s) => readCachedUri(s.name) !== null);
}

/**
 * Envía el audio + la base de conocimiento (PDFs vía File API) a Gemini
 * usando el SDK oficial `@google/genai`.
 *
 * Estructura del request:
 *   parts: [
 *     ...pdfFileData[],              // todos los PDFs en PDF_SOURCES
 *     { inlineData: <audio> },       // clip grabado
 *     { text: <instrucción> }        // "Escuchá el audio y respondé…"
 *   ]
 *
 * Manejo de errores:
 *  - Errores transitorios (503/UNAVAILABLE/"high demand"): reintenta una
 *    vez con 4 s de espera. Si el segundo intento también falla, muestra
 *    un mensaje claro en español.
 *  - API key inválida / 401/403: mensaje específico, sin reintento.
 *  - Cuota agotada / 429: mensaje específico, sin reintento.
 *  - Errores de red: mensaje específico, sin reintento.
 */
export async function askGemini(
  base64Audio: string,
  mimeType: string,
  apiKey: string,
  onProgress?: (msg: string) => void
): Promise<string> {
  const cleanKey = apiKey.trim();
  if (!cleanKey || cleanKey === "TU_API_KEY_AQUI") {
    throw new Error("Configura tu API Key de Gemini en el panel de Configuración.");
  }

  const ai = new GoogleGenAI({ apiKey: cleanKey });

  // 1) Base de conocimiento: sube los PDFs a File API (o reusa cache).
  onProgress?.("Preparando base de conocimiento…");
  const pdfParts = await buildKnowledgeBaseParts(ai, onProgress);

  const contents = [
    {
      parts: [
        ...pdfParts,
        { inlineData: { mimeType, data: base64Audio } },
        {
          text:
            "Escuchá el audio adjunto y respondé según las instrucciones del sistema. " +
            "Tu respuesta debe fundamentarse exclusivamente en el documento de bibliografía cargado " +
            "como base de conocimiento (ver PDF_SOURCES en src/lib/gemini.ts). " +
            "Ajustate al formato y la extensión definidos en el system prompt.",
        },
      ],
    },
  ];
  const config = {
    systemInstruction: SYSTEM_PROMPT,
    // 4096 tokens: en Gemini 3, los tokens de thinking cuentan contra
    // maxOutputTokens. Con este margen, el modelo tiene aire para
    // pensar (poco) y responder las 200-250 palabras que exige el
    // system prompt sin cortarse.
    maxOutputTokens: 4096,
    // Thinking MINIMAL = mínimo gasto de tokens en razonamiento
    // previo, deja el grueso del budget para la respuesta visible.
    // Con LOW se comía ~2300 tokens y dejaba la respuesta en ~100.
    thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
    // Temperatura 0.55 = punto justo para profundidad asociativa sin
    // perder el rigor académico; topP 0.95 permite un vocabulario
    // académico más rico sin caer en divagaciones.
    temperature: 0.55,
    topP: 0.95,
  };

  const MAX_ATTEMPTS = 2;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config,
      });
      const text = (response?.text ?? "").trim();
      if (!text) {
        throw new Error("Gemini no devolvió texto. Intenta grabar la pregunta con más claridad.");
      }
      return text;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS && isTransientError(err)) {
        // Espera 4 s antes del reintento.
        await new Promise((resolve) => setTimeout(resolve, 4000));
        continue;
      }
      break;
    }
  }

  // Si llegamos acá, falló definitivamente. Mapeo a un mensaje en
  // español claro, sin JSON crudo en la UI.
  const detail = describeError(lastErr);
  const lower = detail.toLowerCase();
  if (
    lower.includes("api key") ||
    lower.includes("auth") ||
    lower.includes("credential") ||
    lower.includes("permission") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    throw new Error(`API Key rechazada por Gemini: ${detail}`);
  }
  if (lower.includes("quota") || lower.includes("429") || lower.includes("rate")) {
    throw new Error(`Cuota o rate-limit de Gemini: ${detail}`);
  }
  if (isTransientError(lastErr)) {
    throw new Error(
      "El servicio de Gemini está saturado. Reintentá en unos minutos. " +
        `Detalle: ${detail}`
    );
  }
  if (lower.includes("network") || lower.includes("fetch") || lower.includes("econn") || lower.includes("timeout")) {
    throw new Error(`Sin conexión con Gemini: ${detail}`);
  }
  throw new Error(`Gemini rechazó la solicitud: ${detail}`);
}

/**
 * Transcribe LITERALMENTE el audio a texto (español rioplatense).
 *
 * Se usa SOLO para el log automático de Q&A (qa-logs/): corre en segundo
 * plano DESPUÉS de que la respuesta académica ya se mostró y leyó, así no
 * suma latencia a la UX. Llamada liviana: sin PDFs de la base de
 * conocimiento, pocos tokens, temperatura 0.
 *
 * Devuelve la transcripción verbatim (sin timecodes ni etiquetas de
 * hablante). Lanza si Gemini no devuelve texto — el llamador debe hacer
 * fallback a guardar el log sin transcripción, nunca mostrar error al alumno.
 */
export async function transcribeAudio(
  base64Audio: string,
  mimeType: string,
  apiKey: string
): Promise<string> {
  const cleanKey = apiKey.trim();
  if (!cleanKey || cleanKey === "TU_API_KEY_AQUI") {
    throw new Error("Sin API Key para transcribir.");
  }
  const ai = new GoogleGenAI({ apiKey: cleanKey });
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      {
        parts: [
          { inlineData: { mimeType, data: base64Audio } },
          {
            text:
              "Transcribí LITERALMENTE el audio adjunto, palabra por palabra, en español. " +
              "No agregues saludos, comentarios ni formato. No uses markdown, timecodes ni etiquetas de hablante. " +
              "Si hay fragmentos inaudibles, márcalos con [inaudible]. Devuelve SOLO la transcripción.",
          },
        ],
      },
    ],
    config: {
      maxOutputTokens: 600,
      temperature: 0,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  const text = sanitizeResponseText((response?.text ?? "").trim());
  if (!text) {
    throw new Error("Transcripción vacía.");
  }
  return text;
}

/** Cuenta palabras separadas por espacios (igual criterio que la UI). */
export function countWords(text: string): number {
  const t = (text ?? "").trim();
  if (!t) return 0;
  return t.split(/\s+/).length;
}

/**
 * Ampliación automática: si la respuesta salió por debajo del mínimo
 * (el modelo a veces ignora la extensión pedida), se le reenvía su propio
 * texto con los PDFs y se le pide desarrollarlo hasta 200-250 palabras,
 * en el mismo tono y formato. Se llama UNA sola vez por consulta, en
 * segundo plano dentro del flujo de "processing" (sin interacción).
 */
export async function expandAnswer(
  previousAnswer: string,
  apiKey: string,
  onProgress?: (msg: string) => void
): Promise<string> {
  const cleanKey = apiKey.trim();
  if (!cleanKey || cleanKey === "TU_API_KEY_AQUI") {
    throw new Error("Sin API Key para ampliar.");
  }
  const ai = new GoogleGenAI({ apiKey: cleanKey });
  onProgress?.("Ampliando respuesta…");
  const pdfParts = await buildKnowledgeBaseParts(ai, onProgress);
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      {
        parts: [
          ...pdfParts,
          {
            text:
              "Esta fue tu respuesta, pero quedó por debajo de la extensión mínima de las respuestas modelo y eso es INACEPTABLE. " +
              "PROHIBIDO devolver menos de 235 palabras. Desarrollala hasta alcanzar entre 235 y 265 palabras, " +
              "manteniendo prosa continua, sin saludos, sin listas, sin cuadros y sin usar el término 'adaptación'. " +
              "Estrategia obligatoria: agregá al menos dos párrafos nuevos con precisiones teóricas del documento de bibliografía " +
              "(citas de autor, categorías: Freud, Lacan, Moreira, Cryan) y su articulación con el enfoque biopsicosocial de la cátedra. " +
              "Devolvé la respuesta COMPLETA ampliada, no solo lo agregado:\n\n" +
              previousAnswer,
          },
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_PROMPT,
      maxOutputTokens: 2400,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      temperature: 0.55,
      topP: 0.95,
    },
  });
  const text = sanitizeResponseText((response?.text ?? "").trim());
  if (!text) {
    throw new Error("Ampliación vacía.");
  }
  return text;
}
