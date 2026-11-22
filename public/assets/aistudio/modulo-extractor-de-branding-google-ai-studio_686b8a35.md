# Módulo para Google AI Studio: Extractor de branding

> **Instrucciones para Google AI Studio (léelas antes de escribir código):** este documento es la especificación de un módulo nuevo que debes **agregar a una aplicación ya construida** en esta misma sesión de AI Studio. No reescribas la app. Primero revisa el código existente (estructura de módulos, barra lateral, tema visual, componentes y cómo ya llamas a Gemini) y responde con un plan de integración de máximo 10 líneas; luego implementa. Sigue los **prompts y esquemas de las secciones 6 y 7 literalmente**: fueron diseñados con cuidado y no debes resumirlos ni reescribirlos. Todo lo marcado **[No verificado]** o **[Recomendación]** es diseño por probar: impleméntalo, pero no afirmes que funciona sin probarlo.

## 1. Objetivo y alcance
El módulo **Extractor de branding** recibe una fuente visual, extrae su identidad visual (colores, tipografías, espaciados, componentes, tono, accesibilidad) y entrega **un documento Markdown de marca (`branding.md`)** adaptado a un destino (SaaS, app móvil, landing, carta de ventas, portada de libro o reporte, redes). Ese Markdown se usará después como manual de diseño para que otras IAs programen apps y webs con esa identidad.

**Restricciones de plataforma (obligatorias):**
- Todo se ejecuta **en el navegador**, dentro de AI Studio. **No uses Vercel, Supabase, servidores propios ni ninguna API externa distinta de la de Gemini que la app ya usa.**
- Persistencia solo con **IndexedDB** (datos del módulo) y **localStorage** (preferencias pequeñas).
- Para llamar al modelo, **reutiliza exactamente el cliente de Gemini y la configuración de modelo que la app ya tiene** (misma forma de leer la clave, mismo SDK). Si la app aún no llama a Gemini, usa el SDK oficial de Google GenAI con el modelo de nivel "Pro" que AI Studio ofrezca por defecto y deja el nombre del modelo en una constante fácil de cambiar. **[No verificado]** el nombre de modelo vigente: confírmalo en la configuración del proyecto.
- No modifiques ni borres módulos existentes (traducción de documentos, etc.). El módulo se añade como una entrada nueva en la barra lateral o panel de módulos, con el estilo visual ya usado por la app.
- No agregues librerías nuevas salvo que sea imprescindible. La única excepción prevista es la lectura de la primera página de un PDF (ver sección 5); si el proyecto ya tiene una librería de PDF, reutilízala.

## 2. Estado de lo que se describe (honestidad sobre lo probado)
Este módulo se diseñó a partir de pruebas hechas en un chat con otra IA. Lo que ya se sabe y lo que no:

| Tema | Estado |
|---|---|
| El **prompt de generación** (sección 6.2) y la **matriz de secciones por destino** (sección 6.3) | Probado en un chat, analizando HTML reales de 5 páginas y escribiendo kits para destino SaaS. Funcionó como flujo manual. |
| El **resumen técnico de HTML** (sección 5.1) | Las reglas salen de análisis reales hechos con scripts. El código del módulo **no se ha ejecutado nunca** **[No verificado]**. |
| El **pipeline en dos pasos** (extracción a JSON y luego Markdown) y el **esquema JSON** (sección 6.1) | **[Recomendación]**, no probado. |
| **Imágenes y portadas de PDF** | **[No verificado]**: ninguna prueba usó una imagen. |
| **URL** | Una prueba real falló: la lectura devolvió solo texto sin estilos. El módulo **no** debe depender de leer URLs. |
| **Contrastes** | En las pruebas los calculé con scripts. En el módulo deben calcularse **en código** **[Recomendación]**. |

## 3. Flujo de usuario
1. En la barra lateral o panel de módulos aparece **"Extractor de branding"**. Al abrirlo se muestra la pantalla del módulo con dos zonas: **formulario** y **resultado**, y una lista de **extracciones guardadas**.
2. Formulario:
   - **Fuente** (obligatoria), con cuatro opciones:
     1. **HTML guardado** (archivo `.html` o `.htm`, puede pesar decenas de MB).
     2. **Imagen** (PNG, JPG, WebP).
     3. **Portada de PDF o libro**: subir un PDF (se usa solo la página 1) o la portada como imagen.
     4. **URL** (campo de texto): ver sección 4, es opcional y puede mostrar un aviso en lugar de analizar.
   - **Destino** (obligatorio): selección múltiple entre SaaS, App móvil, Landing, Carta de ventas, Portada de libro o reporte, Redes (reel, historia, post).
   - **Nombre del proyecto** (opcional; por defecto "Proyecto").
3. Botón **Generar**. Se ejecutan los dos pasos (extracción y generación) mostrando el progreso por etapas (sección 9).
4. Resultado: el Markdown se muestra en una vista de texto (y opcionalmente renderizado), con botones **Copiar**, **Descargar .md**, **Generar para otro destino** (reutiliza la extracción guardada sin volver a analizar la fuente) y **Eliminar**.
5. Cada extracción se guarda automáticamente en IndexedDB y aparece en la lista de guardadas con su nombre, fecha, tipo de fuente y destinos. Al abrirla, se puede volver a descargar o generar otro destino.
6. Debajo del resultado se muestra, como texto copiable, el **prompt de uso** (sección 10) para dárselo a la IA que programe con ese `branding.md`.

## 4. Entradas y validaciones
- **Tipos aceptados:** `.html/.htm`, imágenes PNG, JPG, WebP y PDF. Rechaza el resto con un mensaje claro.
- **Tamaños:** el HTML puede ser muy grande (20 MB o más por imágenes y fuentes en base64); léelo como texto y quita los datos incrustados antes de analizar (sección 5.1). Para imágenes, reduce el lado largo a ~1568 px. Para PDF, solo la página 1.
- **URL (opcional):** desde el navegador no se pueden leer páginas de otros sitios (restricciones de acceso entre sitios). Si el SDK de Gemini que usa la app ofrece una herramienta de lectura de URL, puede intentarse **[No verificado]**; si no, o si falla, muestra: "No se pudo leer esa página. Abre la web, guárdala con «Guardar como» y sube el HTML, o sube una captura." **No inventes datos de la página.**
- **Datos personales:** los HTML guardados de apps reales pueden contener nombres, correos y textos privados. Al modelo solo se envían estilos y etiquetas de interfaz (sección 5.1), nunca el contenido completo de la página.
- **Archivo original:** no lo guardes en IndexedDB salvo que el usuario marque "Guardar también el archivo original" (desactivado por defecto), para no llenar el almacenamiento.

## 5. Preprocesado de la fuente (en el navegador)

### 5.1 HTML guardado → resumen técnico
Reglas (derivadas de análisis reales; el código es nuevo **[No verificado]**):
1. Lee el archivo como texto y **quita todos los datos incrustados** con el patrón `data:...;base64,...` antes de cualquier análisis.
2. Interpreta el HTML como documento. Si contiene **iframes con `srcdoc`** de gran tamaño (por ejemplo, la vista previa de una app dentro del editor de AI Studio), analiza **solo el `srcdoc` más grande** (es la aplicación real) y descarta el HTML que lo rodea (el editor). Anota en `analizado` qué parte se usó.
3. Del documento elegido reúne todo el CSS: bloques `<style>` y atributos `style` en línea.
4. Calcula, con conteo de apariciones:
   - **Colores**: todos los `#hex`, `rgb()/rgba()`, y los colores `oklch()` y `hsl()` convertidos a HEX (ver sección 7). Incluye los colores dentro de clases con valor arbitrario (por ejemplo `bg-[#2848F0]`). Devuelve los 35 más usados.
   - `font-family`, `border-radius`, `box-shadow`, `font-size`, `font-weight`, `letter-spacing`, `max-width` y puntos de quiebre de `@media`.
   - **Variables CSS** (`--nombre: valor`) útiles: descarta las paletas por defecto de Tailwind (`--color-<paleta>-<n>`) y las internas (`--tw-*`); conserva como máximo 80, priorizando las que contienen color, font, radius, shadow, spacing, text, container.
   - **Clases utilitarias** frecuentes (bg-, text-, border-, ring-, shadow-, rounded-, font-, tracking-, leading-, p*, m*, gap-, space-, w-, h-, max-w-): las 90 más usadas con su conteo.
   - **Textos de interfaz** (títulos, botones, enlaces, etiquetas): hasta 30 textos cortos únicos, para inferir el tono. **No incluyas textos largos ni datos de personas.**
5. Si hay un sistema de tokens con tema claro y oscuro, aplica las reglas de la sección 7.3.
6. Entrega un JSON con las claves: `archivo`, `analizado`, `titulo`, `variables_css`, `colores_hex_por_uso`, `font_family`, `border_radius`, `box_shadow`, `font_size`, `font_weight`, `letter_spacing`, `max_width`, `breakpoints`, `clases_utilitarias`, `textos_de_interfaz`. **Limita su tamaño total a ~30 000 caracteres.**
7. Si el HTML no contiene CSS legible (la página se dibuja con JavaScript y el archivo guardado está casi vacío) **[Verificado como riesgo]**, no sigas: muestra "El archivo no contiene los estilos de la página. Guarda la página completa (con la sesión abierta) o sube capturas."

### 5.2 Imagen → imagen reducida + colores dominantes
1. Reduce el lado largo a ~1568 px y envíala al modelo como imagen.
2. **[Recomendación, no probado]** Calcula en código una lista de **colores dominantes** (reduce la imagen a ~200 px y agrupa por cuantización, por ejemplo corte por la mediana; devuelve de 6 a 10 colores en HEX con su porcentaje). Pásala al modelo junto con la imagen como ayuda; el modelo sigue marcando todo como aproximado.

### 5.3 Portada de PDF → imagen
Dibuja **solo la página 1** del PDF en un lienzo y trátala como imagen (5.2). Si el proyecto no tiene librería de PDF y agregarla no es viable, deja solo la opción de subir la portada como imagen y dilo en la interfaz. **[No verificado].**

## 6. Prompts y esquemas (usar literalmente)

### 6.1 Paso 1 — Extracción a JSON
Se envía como instrucción del sistema (o primer bloque) junto con la fuente. Pide salida **JSON estructurado** (usa el modo de respuesta JSON del SDK con este esquema, si el SDK lo permite). **[Recomendación, no probado].**

**Prompt del paso 1:**

~~~~~~text
Eres director de arte y especialista en sistemas de diseño con más de 15 años de experiencia. Analiza la FUENTE visual y extrae SOLO lo que realmente se puede leer u observar en ella. Devuelve únicamente un JSON válido que cumpla el esquema, sin texto adicional.

REGLAS:
- Esta fase NO completa ni inventa: lo que no se pueda determinar va como null y se anota en "limitaciones". El relleno por extrapolación se hará en otra fase.
- Cada dato lleva "origen": "extraido" (leído del código o de valores explícitos) o "aproximado" (observado en una imagen, estimado o deducido de clases con nombre, como "zinc-100"). Cada dato lleva "confianza": "alta", "media" o "baja".
- Colores en HEX. Si la fuente usa otro formato, conviértelo y conserva el original en "original".
- Todas las medidas (radios, bordes, tamaños, espaciados, sombras) en px.
- Si la fuente es un resumen técnico de HTML: usa los valores reales, cuenta frecuencias para decidir roles (cuál es el color de texto, de fondo, de acción) y distingue los valores efectivamente usados de los solo definidos. Ignora estilos ajenos a la marca (editor, librerías, reproductores).
- Si la fuente es una imagen: identifica colores dominantes y de acento, la tipografía por su aspecto (serif, sans, display, peso, proporciones; propón la fuente más probable y 2 o 3 alternativas de Google Fonts) y estima espaciados y composición, todo como "aproximado".
- No inventes nombres de fuentes que no puedas justificar. Si dudas, ofrece las opciones más probables o null.
- No reproduzcas el logo ni el nombre de la marca como recurso de diseño.
- En "especifico_del_formato" anota lo que es propio del formato de la fuente y NO debe copiarse tal cual a otro destino (por ejemplo, titulares de 85 px y contenedores de 1170 px de una landing).
~~~~~~

**Esquema JSON del paso 1** (todas las claves son obligatorias; si no hay datos, usar `null` o lista vacía):

~~~~~~json
{
  "fuente": { "tipo": "html|imagen|portada|url", "analizado": "string", "confianza_general": "alta|media|baja", "limitaciones": ["string"] },
  "colores": [
    { "nombre": "string", "hex": "#RRGGBB", "original": "string|null", "rol": "fondo|superficie|texto|texto_secundario|borde|primario|secundario|acento|exito|error|aviso|info|otro", "uso": "string", "origen": "extraido|aproximado", "confianza": "alta|media|baja", "hex_oscuro": "#RRGGBB|null" }
  ],
  "proporcion_uso": "string|null",
  "tipografias": [
    { "uso": "string", "fuente": "string|null", "peso": "string|null", "tamano_px": "number|null", "interlineado": "string|null", "letter_spacing": "string|null", "origen": "extraido|aproximado", "confianza": "alta|media|baja", "alternativas": ["string"] }
  ],
  "espaciados": { "unidad_base_px": "number|null", "escala_px": ["number"], "contenedor_max_px": "number|null", "rejilla": "string|null", "breakpoints_px": ["number"], "densidad": "aireada|equilibrada|compacta|null" },
  "radios_px": [ { "nombre": "string", "valor_px": "number", "uso": "string" } ],
  "bordes_px": [ { "nombre": "string", "valor_px": "number", "color_hex": "#RRGGBB|null", "uso": "string" } ],
  "sombras": [ { "nombre": "string", "valor": "string", "uso": "string" } ],
  "componentes": {
    "botones": [ { "variante": "string", "fondo": "string|null", "texto": "string|null", "borde": "string|null", "radio_px": "number|null", "relleno": "string|null", "hover": "string|null" } ],
    "campos": "string|null", "tarjetas": "string|null", "navegacion": "string|null", "tablas_listas": "string|null",
    "badges": "string|null", "iconos": "string|null", "imagenes": "string|null"
  },
  "tono": { "adjetivos": ["string"], "emocion": "string|null", "publico": "string|null", "microcopy": "string|null" },
  "composicion": "string|null",
  "especifico_del_formato": ["string"]
}
~~~~~~

Después de recibir el JSON: **valida que sea JSON válido** y que los HEX tengan formato `#RRGGBB`. Si falla, reintenta el paso una vez; si vuelve a fallar, muestra el error.

### 6.2 Paso 2 — Generación del Markdown
Entrada: JSON validado del paso 1, nombre del proyecto, destinos, lista de secciones (6.3) y contrastes calculados (7.1). Salida: **solo el Markdown**, sin bloque de código envolvente.

**Prompt del paso 2:**

~~~~~~text
Eres director de arte y especialista en sistemas de diseño (más de 15 años) e ingeniero de prompts. A partir de los DATOS EXTRAÍDOS de la fuente visual, entrega un BRAND STARTER KIT como UN ÚNICO documento Markdown en español, adaptado al DESTINO, listo para guardar como branding.md y usarlo con Claude Code, Lovable o Google AI Studio.
REGLAS: nunca presentes una suposición como un hecho; usa niveles de confianza (alta, media, baja); colores en HEX (si la fuente usa otro formato, muestra ambos); marca cada dato clave con [EXTRAÍDO] (sale de la fuente) o [PROPUESTA] (lo completas tú por extrapolación desde lo extraído, indicando la base); si algo no se puede determinar escribe "No determinable con esta fuente"; no inventes nombres de fuentes que no puedas justificar y da 2 o 3 alternativas de Google Fonts; radios, bordes, tamaños, sombras y espaciados SIEMPRE en px; no reproduzcas logo ni nombre de la marca; ignora CSS ajeno a la marca (editor, librerías, reproductores, valores por defecto); usa los contrastes WCAG ya calculados que se te entregan y no los recalcules. Si el destino necesita algo que la fuente no contiene, complétalo por extrapolación, márcalo [PROPUESTA] y dilo en la cobertura de la ficha. Distingue el ADN reutilizable de lo propio del formato de la fuente y adapta lo segundo al destino.
ESTRUCTURA: empieza con "# Branding: NOMBRE", una línea con destino y confianza general, y una nota "Instrucciones para la IA que lea este archivo" (usar este documento como única fuente de verdad visual, no inventar valores, respetar la sección No hagas). Luego incluye SOLO las secciones indicadas abajo, agrupadas de forma lógica (ficha, resumen, paleta, tipografías, espaciado y layout, componentes, composición, tono, accesibilidad, guía, bloque de instrucciones, JSON), numeradas de forma consecutiva, sin secciones vacías y sin escribir "no aplica". Responde SOLO con el Markdown.
~~~~~~

**Mensaje del paso 2 (se arma en código):**

~~~~~~text
NOMBRE DEL PROYECTO: <nombre>
DESTINO: <destino(s)>
SECCIONES A INCLUIR:
- <una línea por sección con ✓ para el destino>

RATIOS DE CONTRASTE YA CALCULADOS (no los recalcules ni los cambies; úsalos tal cual en la tabla de accesibilidad e indica cuáles cumplen AA: 4.5:1 en texto normal y 3:1 en texto grande):
<una línea por combinación, por ejemplo: #292929 sobre #FFFFFF = 14.55:1>

DATOS EXTRAÍDOS (JSON del paso 1; "extraido"/"aproximado" = viene de la fuente; todo lo que completes tú se marca [PROPUESTA]):
<JSON>
~~~~~~

Además de lo que dice el prompt, el paso 2 debe: marcar [EXTRAÍDO] los datos con origen "extraido", "[EXTRAÍDO] (aproximado)" los de origen "aproximado" y [PROPUESTA] lo que se complete por extrapolación, indicando la base; usar **solo** el contenido de "especifico_del_formato" para decidir qué NO copiar al destino; y completar por extrapolación lo que el destino necesita y la fuente no tiene (por ejemplo, estados de componentes, modo oscuro, colores de estado), siempre derivado de la paleta y las formas extraídas.

### 6.3 Matriz de secciones por destino
El código filtra las filas con ✓ para cada destino elegido (si hay varios destinos, usa la **unión** y separa las diferencias con subtítulos). Las secciones del Markdown se numeran de forma consecutiva y no se incluyen secciones vacías ni la frase "no aplica".

| Sección | App móvil | SaaS | Landing | Carta de ventas | Portada libro/reporte | Redes |
|---|---|---|---|---|---|---|
| Ficha de la fuente (resumida, con cobertura extraído vs propuesta) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Resumen de la marca (párrafo de 4 a 6 líneas) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Paleta de colores (tabla con token, HEX, rol, uso, origen y confianza; proporción de uso) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Colores de estado (éxito, error, aviso, info) | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Modo oscuro | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Tipografías y alternativas de Google Fonts | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Escala tipográfica compacta (interfaz) | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Escala tipográfica grande (hero, display) | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ |
| Unidad base de espaciado | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Contenedor, rejilla y puntos de quiebre | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Márgenes de página y sangrado (impresión) | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ |
| Márgenes de pantalla y zonas seguras | ✓ | ✗ | ✗ | ✗ | ✗ | ✓ |
| Botones | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Estados de componentes (hover, presionado, deshabilitado, foco) | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Campos de formulario | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Tarjetas | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Navegación | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Listas, tablas y paneles de datos | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Íconos | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Tratamiento de imágenes y fotos | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ |
| Sombras y divisores | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Tono visual y lista "No hagas" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Tono de los textos (microcopy) | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| Accesibilidad (ratios WCAG, combinaciones permitidas y prohibidas) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Estructura de secciones persuasivas | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ |
| Recursos de urgencia (contador, tachado, énfasis) | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ |
| Composición y jerarquía visual de la pieza | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ |
| Formatos y medidas para redes | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ |
| Guía de aplicación rápida | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Bloque de instrucciones para IA (en bloque de código) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Tokens en JSON válido (bloque de código) | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |

### 6.4 Estructura del Markdown de salida
Empieza con `# Branding: <NOMBRE>`, una línea con destino y confianza general, y una nota "Instrucciones para la IA que lea este archivo" (usar este documento como única fuente de verdad visual, no inventar valores y respetar la lista "No hagas"). Luego, solo las secciones de la matriz, agrupadas así: ficha de la fuente (con cobertura extraído vs propuesta), resumen de la marca, paleta (con estados y modo oscuro si aplican), tipografías, espaciado y layout, componentes, composición y persuasión, tono visual (con "No hagas"), accesibilidad, guía de aplicación, bloque de instrucciones para IA y tokens en JSON. Todas las medidas en px.

## 7. Cálculos que debe hacer el código (no el modelo)

### 7.1 Contrastes WCAG
1. Convierte cada color HEX a RGB y cada canal a 0–1; aplica a cada canal `c/12.92` si `c ≤ 0.03928`, o `((c+0.055)/1.055)^2.4` en caso contrario.
2. Luminancia relativa = `0.2126·R + 0.7152·G + 0.0722·B`.
3. Ratio = `(L_claro + 0.05) / (L_oscuro + 0.05)`, redondeado a dos decimales.
4. Cumple AA si el ratio es ≥ 4.5 en texto normal o ≥ 3 en texto grande (≥ 24 px, o ≥ 18.7 px en negrita).
5. **Pares a calcular** a partir de los roles del JSON: cada color `texto` y `texto_secundario` sobre cada `fondo` y `superficie`; blanco (#FFFFFF) y negro (#000000) sobre cada `primario`, `secundario`, `acento` y cada color de estado (`exito`, `error`, `aviso`, `info`); cada `primario` y `acento` sobre `fondo`; y, si hay `hex_oscuro`, los mismos pares en modo oscuro. Máximo ~30 pares; conserva los de mayor interés (los más usados) y los que fallan.

### 7.2 Conversión de colores a HEX
- `#RGB` → `#RRGGBB`; `rgb()/rgba()` → HEX (ignora la transparencia en el HEX y anótala aparte).
- `hsl()` → RGB → HEX.
- `oklch(L C H)` (Tailwind v4): pasa a OKLab (`a = C·cos(H)`, `b = C·sin(H)`), a RGB lineal con las matrices estándar de OKLab, aplica la corrección gamma sRGB, recorta a 0–1 y redondea. Si el tono es `none`, trátalo como 0. **Verificado solo con un color conocido** (el púrpura 600 de Tailwind dio #9810FA); el resto **[No verificado]**.
- Los colores de clases con nombre de Tailwind (por ejemplo `zinc-100`) deben tomarse de las variables del tema si existen en el CSS; si no, el modelo puede usar su conocimiento de la paleta por defecto y marcarlos como "aproximado" **[No verificado]**.

### 7.3 Variables `var()` y tema claro/oscuro
1. Reúne todas las declaraciones `--nombre: valor`.
2. Resuelve las sustituciones `var(--x, reserva)` recursivamente (máximo 8 niveles); si la variable no existe, usa la reserva. **Cuidado [Verificado como fallo]:** si un token se define varias veces (tema claro y oscuro), tomar solo la primera definición da valores erróneos.
3. **Patrón con dos valores explícitos** (el más fiable): `--token: var(--lightningcss-light, CLARO) var(--lightningcss-dark, OSCURO)`. Lee ambos valores.
4. **Patrón con interruptor** `--token: var(--csstools-light-dark-toggle--N, CLARO)`: el valor claro es la reserva (después de la coma). **No uses el número N para buscar el valor oscuro:** los números se reutilizan en bloques distintos y producen resultados incorrectos. Si no hay un par explícito, deja el valor oscuro como `null`.
5. Los tokens sin valor oscuro fiable no se inventan en el paso 1; se completan como [PROPUESTA] en el paso 2.

## 8. Almacenamiento local

**IndexedDB** (nombre de base sugerido: `docsuite_branding`), un almacén `extractions` con clave `id`:
- `id`, `createdAt`, `updatedAt`
- `projectName`
- `sourceType` (`html|imagen|portada|url`), `sourceName` (nombre del archivo), `sourceNotes`
- `digest` (el resumen técnico, JSON; puede omitirse si pesa mucho)
- `extraction` (JSON del paso 1)
- `contrasts` (lista de pares y ratios calculados)
- `markdowns` (objeto: clave = destino, valor = Markdown generado)
- `status` (`ok|error|parcial`) y `error`
- `originalFile` (opcional, solo si el usuario lo pidió)

**localStorage:** última selección de destinos, última vista usada (texto o renderizado) y la preferencia de guardar el archivo original. Nada grande.

**Reglas:** guarda al terminar cada paso (la extracción se guarda aunque falle la generación, para poder reintentar). Si el almacenamiento está lleno, avisa y ofrece borrar extracciones antiguas. Incluye exportar e importar la lista de extracciones como un archivo `.json` **[Recomendación]**.

## 9. Interfaz: progreso, errores y cortes

**Etapas visibles** (texto de estado más una barra o puntos de progreso): "Leyendo la fuente…" → "Analizando estilos…" → "Calculando contrastes…" → "Generando el documento…" → "Listo".

**Botones:** **Generar** se desactiva durante el proceso; aparece **Cancelar** que aborta la llamada en curso. **Copiar** y **Descargar .md** se activan al tener texto.

**Nombre del archivo descargado:** `<nombre-del-proyecto-sin-espacios>.md` (en minúsculas y con guiones); si no hay nombre, `branding.md`.

**Mensajes de error** (en español, claros y sin tecnicismos): sin fuente; tipo no soportado; HTML sin estilos legibles; imagen ilegible; límite de uso o de cuota del modelo; sin conexión; clave de API no disponible; JSON inválido tras reintento; almacenamiento lleno. Cada error sugiere la siguiente acción.

**Si la respuesta se corta** (el modelo termina por límite de salida): configura un límite de salida alto para el paso 2, usa respuesta en streaming y, si el motivo de finalización indica corte, muestra el texto parcial con el aviso "La respuesta se cortó" y el botón **Continuar generación**, que envía lo ya escrito y pide continuar desde ese punto. **[Recomendación, no probado].**

**Streaming:** mientras el paso 2 escribe, el Markdown aparece poco a poco en el panel de resultado.

## 10. Prompt de uso del resultado (mostrarlo copiable junto al resultado)
~~~~~~text
Usa <nombre>.md como única fuente de diseño. Léelo completo y aplica sobre todo las secciones de colores, tipografías, espaciado, componentes, tono y accesibilidad.
No escribas colores, radios ni tamaños sueltos: usa siempre los valores definidos en el archivo y define cada uno una sola vez para reutilizarlo en toda la app. Guarda los colores, radios y tamaños como variables del tema de Tailwind y usa solo esas variables en los componentes.
Respeta la sección "No hagas". Si falta algún valor, deriva uno coherente con el archivo y no inventes colores nuevos.
~~~~~~

## 11. Criterios de aceptación y pruebas
**Pruebas con fuentes reales** (el usuario las tiene guardadas como HTML):

| Fuente | Qué debe lograr el módulo |
|---|---|
| Landing de embudo de ventas (HTML de ~20 MB con datos en base64) | Quitar los datos incrustados; detectar la guía de estilo; no copiar al destino lo propio de una landing; marcar como [PROPUESTA] lo que no exista en la fuente. |
| Página de marketing de un SaaS con tokens propios en `:root` | Leer colores, fuentes, radios, sombras y escala de texto reales y entregar el kit para SaaS con componentes y modo oscuro como [PROPUESTA]. |
| Dashboard real guardado desde AI Studio (React + Tailwind v4 dentro de un iframe) | Encontrar el iframe de la aplicación, convertir colores OKLCH, contar las clases con valores arbitrarios y entregar un kit coherente. |
| Página con sistema de diseño de tema claro y oscuro | Resolver pares claro/oscuro con el patrón de dos valores explícitos y separar la capa de aplicación de la de marketing. |

**Criterios generales:**
- La salida contiene solo las secciones del destino elegido, numeradas de forma consecutiva.
- Todo dato clave lleva [EXTRAÍDO] o [PROPUESTA]; nada inventado se presenta como real.
- Medidas en px y colores en HEX; la tabla de accesibilidad coincide con los ratios calculados en código.
- El JSON final del Markdown es válido (valídalo con el analizador de JSON antes de mostrarlo; en una prueba anterior un JSON inválido pasó desapercibido).
- Con una imagen, los colores y espaciados figuran como aproximados.
- "Generar para otro destino" reutiliza la extracción guardada sin volver a leer la fuente.
- Cerrar y reabrir la app conserva las extracciones guardadas.
- Con una URL no legible o un HTML sin estilos, el módulo lo dice y no inventa datos.

**Al terminar:** informa qué pruebas hiciste realmente, con qué archivos, y qué partes siguen **[No verificadas]** (imágenes, PDF, URL, texto cortado). No declares nada como "funciona" sin haberlo probado.

## 12. Limitaciones conocidas y mejoras futuras (no obligatorias)
- La lectura de URL no es fiable desde el navegador; la vía robusta es subir el HTML.
- No se leen fuentes incrustadas ni se identifican fuentes subidas por el sitio: se marcan "No determinable con esta fuente".
- Mejoras: vista previa de paleta y tipografía a partir del JSON; exportar `globals.css` con variables en px; combinar varias fuentes del mismo producto; comparar versiones de una misma marca.
