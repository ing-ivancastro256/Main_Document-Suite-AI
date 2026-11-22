# PRD: Document Suite AI

**Versión:** 1.1 (prototipo en Google AI Studio)
**Tipo:** aplicación web interna, de uso personal y de colaboradores invitados. No es SaaS y no tiene cobro.
**Stack:** Next.js + TypeScript (con rutas de servidor), desarrollo en Google AI Studio. Persistencia local con IndexedDB y localStorage. Migración posterior a Supabase. Despliegue en Vercel. Control de versiones con Git.
**Documento que acompaña este PRD:** `BRANDING_Document_Suite_AI.md` (identidad visual, tokens y bloque de instrucciones para la IA). El branding de ese archivo manda sobre cualquier estilo mencionado en este PRD.

> **Instrucciones para la IA que lea este PRD:** construye la aplicación según las secciones de este documento. Las llamadas a proveedores de IA se hacen desde el servidor (rutas de Next.js), nunca desde el navegador. Toda lectura y escritura de datos pasa por una capa de datos (sección 8), no por IndexedDB directamente desde la interfaz. Aplica el branding del archivo adjunto sin inventar valores. Si una decisión técnica no está definida aquí, elige la opción más simple y estable y explica en una frase por qué. Antes de escribir código, resume en tres líneas tu plan de construcción para que lo apruebe.

---

## 1. Resumen del proyecto

Document Suite AI es una aplicación web personal para procesar documentos de texto: analizar y traducir libros, reportes y manuales, convertir formatos y hacer operaciones básicas sobre PDF (unir, dividir, copiar y compactar). Sirve para estudiar material en otros idiomas y extraer ideas aplicables a proyectos y clientes. Su uso es interno: el administrador (Ivan) y colaboradores que él invite. No se vende.

**Qué NO es:** no es un Acrobat ni un editor de PDF. No edita PDF directamente ni reconstruye el maquetado de un documento traducido.

**Fuera del MVP (fases posteriores):**
- Lectura de DOCX y EPUB, y exportación a DOCX (fase 2).
- PDF escaneado y OCR.
- Generación de imágenes (las llaves sí se configuran).
- Formateador de guiones y generador de ideas de contenido.
- Extracción de branding y ADN de documento.
- Gestión de usuarios y roles adicionales.
- Módulos adicionales por definir por el administrador.

---

## 2. Usuarios y roles

| Rol | Quién | Permisos en el MVP |
|---|---|---|
| Administrador | Ivan | Control total: documentos, traducciones, glosarios, proveedores de IA, respaldo, costos. |
| Colaborador | Personas que contrate o invite (freelance, equipo) | Previsto para después. En el MVP solo existe el administrador. |

En el prototipo no hay registro público ni inicio de sesión. La autenticación y los roles se implementan al migrar a Supabase.

---

## 3. Problema y objetivo

**Problema principal:** procesar, traducir y reutilizar documentos en varios formatos consume muchas horas manuales, con herramientas sueltas que no se conectan entre sí.

**Antes:** cada documento se convierte, se copia y se traduce en herramientas distintas, y se pierde el control de lo que ya se hizo.

**Después:** un solo lugar donde subes un documento, lo analizas, traduces solo las partes que quieras, exportas el resultado y queda todo registrado.

**Beneficios:** ahorro de tiempo, traducciones reutilizables con glosario propio, resumen por capítulo para estudiar, control de costos de API y respaldo completo de los datos.

---

## 4. Módulo de traducción

Basado en un artefacto funcional previo ("Traductor de documentos"). Se reutilizan su flujo, sus reglas y sus prompts, con los cambios indicados abajo.

### 4.1 Entradas y salidas

| | MVP | Fase 2 |
|---|---|---|
| **Entrada** | PDF con texto seleccionable, TXT, Markdown | DOCX, EPUB |
| **Salida** | Copiar al portapapeles, Markdown (.md), TXT, PDF | DOCX |

- Sin OCR: un PDF escaneado muestra el aviso "No se encontró texto (¿PDF escaneado?)".
- **Idioma destino:** español latino por defecto, con selector para otros idiomas. **Idioma origen:** lo detecta el análisis.

### 4.2 Flujo en tres pestañas

1. **Análisis:** subir el documento → leer el texto → analizar estructura → revisar y corregir el índice.
2. **Traducir:** traducir pieza por pieza (capítulo por capítulo), de a una a la vez.
3. **Exportar:** elegir opciones y exportar.

Una **pieza** es una sección del documento (portada, prefacio, capítulo, apéndice, etc.). El usuario elige qué piezas traducir y en qué orden.

### 4.3 Análisis del documento

- El modelo recibe el inicio del documento y las líneas candidatas a encabezado, y devuelve en JSON: título, subtítulo, autor, idioma, resumen (3 a 5 oraciones) e índice (propio del documento o generado).
- Cada sección del índice tiene: título original, título en español, tipo (portada, copyright, descargo, prefacio, introducción, capítulo, apéndice, otro), nivel y página.
- El texto de cada pieza va desde su posición hasta el inicio de la siguiente.
- Se genera un **resumen corto por sección** ("Qué es / Por qué importa / Cómo se hace"), solo para secciones con más de 600 caracteres que no sean portada, copyright ni descargo. Hasta 3 llamadas en paralelo.
- El usuario puede editar títulos y quitar filas del índice. El texto de la fila quitada pasa a la anterior.
- **Limitación conocida:** el modelo solo ve el inicio del documento (primeras 14 páginas, hasta 15 000 caracteres) más hasta 450 líneas candidatas. Encabezados que no cumplan los patrones pueden no detectarse; el índice editable lo compensa.
- La respuesta JSON del análisis debe usar el modo de salida estructurada del proveedor. Verificar su documentación actual antes de implementarlo.

### 4.4 Traducción por pieza

- **Bloques:** el texto de la pieza se parte en párrafos y se agrupan en bloques de hasta unos 3 500 caracteres (un párrafo más largo forma un bloque por sí solo). El tamaño es configurable.
- **Reglas de traducción** (resumen; el prompt completo está en el Anexo B):
  - Mismo número de párrafos y de oraciones que el original.
  - Conservar saltos de línea, títulos y líneas sueltas como párrafos propios.
  - Traducción fiel: sin resumir, explicar ni comentar.
  - Términos técnicos con su equivalente común en el idioma destino.
  - Jerga, coloquialismos, expresiones y phrasal verbs: traducir el sentido y añadir la expresión original entre llaves dobles `{{...}}`.
  - Conservar marcadores `[Imagen N]`, listas, negrita, cursiva y subrayado solo donde el original los tiene.
- **Limpieza posterior:** por cada párrafo traducido, quitar marcas de negrita, cursiva o subrayado sin cerrar o que el original no tenía.
- **Paréntesis de significado:** casilla para mostrar u ocultar las aclaraciones `{{...}}`. Afecta lo que se ve, copia y exporta. Los paréntesis propios del documento no se tocan.
- **Reintentos:** si hay límite de uso, hasta 3 intentos con 5 segundos de espera. Si un bloque vuelve con otro número de párrafos, se reintenta hasta 3 veces; si sigue mal, se traduce párrafo por párrafo y la pieza queda con una marca de advertencia visible (⚠), que debe activarse realmente.
- **Una tarea a la vez:** mientras hay lectura, análisis o traducción en curso, los botones de acción quedan deshabilitados.
- **Guardado por bloque:** cada bloque traducido se guarda al terminar. Si se interrumpe, se puede **reanudar** desde el siguiente bloque. (El artefacto original solo guardaba al terminar la pieza.)
- **Contexto entre bloques (nuevo, por validar):** se envía junto al bloque el final del bloque anterior, marcado como contexto que no se traduce, para mantener coherencia.
- **Glosario (nuevo):** los términos del glosario del proyecto se envían en cada bloque como traducciones obligatorias. Después se marcan los términos que aparezcan traducidos de otra forma.
- **Costo:** antes de traducir se muestra el número estimado de tokens y el costo. Se puede fijar un límite por trabajo.
- **Versiones:** cada traducción de una pieza se guarda como versión, con fecha, proveedor, modelo y configuración. Retraducir crea una versión nueva.
- **Corrección manual:** al seleccionar texto en una traducción abierta, aparece un popover "Corregir la selección" con un área de texto, y los botones Corregir y Cancelar. Reemplaza la selección conservando los espacios iniciales y finales.
- **Vista lado a lado:** original a la izquierda, traducción a la derecha, por bloque.

### 4.5 Exportación

- **Copiar** (por pieza, con formato si es posible; y "Copiar todo" como Markdown).
- **Markdown (.md)** y **TXT.**
- **PDF** (A4) con portada, índice y piezas.
- **Opciones:** tipo de portada (solo texto con título, subtítulo y autor; portada gráfica de la página 1 del PDF original; hoja en blanco), "Solo piezas traducidas" (activada por defecto; si se desactiva, las demás salen como "(sin traducir)") e "Incluir paréntesis de significado" (activada por defecto). Estas opciones se guardan.
- **Regla del índice del PDF:** siempre muestra los números de página del PDF generado, nunca los del documento original.
- **Plantilla del PDF:** la tipografía y el diseño del PDF exportado son una **plantilla de documento aparte**, independiente del branding de la interfaz. En el MVP se usa una plantilla simple y legible. Más adelante se podrá reemplazar con estilos del módulo de ADN de documento.
- Verificar la librería de generación de PDF y su soporte de caracteres antes de fijarla.

### 4.6 Calidad con Gemini

Los prompts del Anexo B se escribieron y probaron con Claude. El proveedor por defecto de este proyecto es Gemini. **No se puede confirmar que den el mismo resultado.** Antes de dar el módulo por válido, probar con al menos un capítulo real y revisar: número de párrafos, formato en línea, llaves `{{...}}` y uso del glosario. Ajustar los prompts si hace falta.

---

## 5. Módulo de conversión y utilidades

**MVP:**
- **Conversión:** PDF con texto a TXT y Markdown; TXT y Markdown a PDF.
- **PDF:** unir varios archivos, dividir por páginas o rangos, copiar texto y compactar (reducir tamaño).

**Fase 2:** conversión desde y hacia DOCX y EPUB.

**Requisitos:**
- Cada operación muestra vista previa del resultado antes de descargar.
- El archivo original nunca se modifica; siempre se genera una copia.
- Cada operación queda en el registro de actividad (sección 7).
- Las librerías para leer y manipular PDF se confirman en su documentación actual antes de construir. La compresión de PDF en el navegador puede dar resultados limitados; si no es viable, se informa en pantalla.

---

## 6. Proveedores de IA y llaves de API

**Pantalla de configuración de proveedores** con un formulario genérico: proveedor, nombre, clave, modelo por defecto y activo sí/no. Se puede agregar un proveedor nuevo sin tocar código.

**Proveedores iniciales:**
- **Texto:** Google Gemini (por defecto), Anthropic Claude (API), DeepSeek, OpenAI.
- **Imagen:** Google (Nano Banana e Imagen). Solo se configuran las llaves; la generación de imágenes queda fuera del MVP.
- Campo libre para cualquier otro proveedor.

**Reglas:**
- Las llamadas a los modelos se hacen desde rutas del servidor. La clave nunca viaja al navegador después de guardarse.
- En el prototipo, las llaves pueden guardarse desde la pantalla de configuración. Esa pantalla lleva un aviso visible: "Prototipo: las llaves se guardan en este navegador. Eliminar esta pantalla antes de desplegar." Antes de desplegar, las llaves se mueven a variables de entorno del servidor y la pantalla se elimina.
- Cada modelo se confirma en la documentación actual del proveedor antes de fijarlo como predeterminado. Los nombres de modelos cambian.
- Las llaves nunca se muestran completas después de guardarlas (solo los últimos 4 caracteres).

---

## 7. Dashboard y registro de uso

**Dashboard (pantalla de inicio):**
- Documentos procesados (total y del mes).
- Traducciones en curso y reanudables.
- Consumo estimado de API: tokens y costo por proveedor, por mes.
- Glosarios activos.
- Últimas actividades.

**Registro de actividad:** por cada proceso, guardar qué documento se procesó, qué operación, con qué proveedor y modelo, cuándo, tokens usados y resultado (completado, cancelado, con error).

---

## 8. Persistencia, respaldo y capa de datos

**Almacenamiento en el prototipo:** IndexedDB para documentos, secciones, traducciones, glosarios y registros. localStorage solo para preferencias de la interfaz.

**Capa de datos (obligatoria):** toda la aplicación lee y escribe datos a través de un servicio o repositorio. La interfaz nunca accede a IndexedDB directamente. Así, al migrar a Supabase, solo cambia la implementación del servicio y no las pantallas.

**Respaldo:**
- Configuración > Respaldo: exportar toda la información (documentos, secciones, traducciones, glosarios, registros y configuración) a un solo archivo.
- Importar un respaldo anterior, con confirmación antes de reemplazar datos.
- Aviso visible si no se ha exportado en 30 días.
- Las llaves de API se incluyen en el respaldo solo si el usuario lo marca explícitamente.

---

## 9. Modelo de datos

Entidades para IndexedDB en el prototipo. Cada entidad tiene un identificador único (`id`) y fechas de creación y modificación. En la interfaz, "Sección" se muestra como **Pieza**.

| Entidad | Campos principales | Se relaciona con | Quién accede |
|---|---|---|---|
| Proyecto | nombre, descripción, idioma destino | Documento (1 a muchos), Glosario (1 a 1) | Administrador |
| Documento | proyecto_id, nombre de archivo, formato, idioma original, título, subtítulo, autor, resumen general, índice propio (sí/no), texto por página, imagen de portada, número de páginas, fecha de carga | Proyecto, Sección (1 a muchas) | Administrador |
| Sección (pieza) | documento_id, título original, título en español, tipo, nivel, página, posición en el texto, resumen, orden | Documento, Traducción (1 a muchas) | Administrador |
| Traducción | sección_id, idioma destino, versión, proveedor, modelo, estado (pendiente, en curso, completada, con advertencia), tokens, costo estimado | Sección, Fragmento (1 a muchos) | Administrador |
| Fragmento (bloque) | traducción_id, número, texto original, texto traducido, estado, intentos | Traducción | Administrador |
| Glosario | proyecto_id, nombre | Proyecto, Término (1 a muchos) | Administrador |
| Término | glosario_id, término original, traducción, nota | Glosario | Administrador |
| Trabajo | tipo (análisis, resumen, traducción, conversión, utilidad), referencia (documento o sección), estado (en cola, en curso, completado, cancelado, error), configuración, fecha inicio, fecha fin | Documento o Sección | Administrador |
| Proveedor de IA | nombre, tipo (texto o imagen), clave, modelo por defecto, activo | Registro de uso | Administrador |
| Registro de uso | trabajo_id, proveedor_id, modelo, tokens entrada, tokens salida, costo estimado, fecha | Trabajo, Proveedor | Administrador |
| Actividad | tipo de evento, descripción, referencia, fecha | Cualquier entidad | Administrador |
| Configuración | clave, valor (incluye opciones de exportación guardadas y tamaño de bloque) | Ninguna | Administrador |

**Notas:**
- El texto original del archivo no se guarda como archivo; se guarda el texto extraído por página y la portada.
- Las ADN de documento (módulo futuro) tendrán su propia entidad al construir esa fase.
- Al migrar a Supabase, cada entidad se convierte en una tabla con la misma estructura. Los permisos por rol se agregan en ese momento.

---

## 10. Pantallas

Usan los componentes del branding: barra lateral, tarjetas, tablas, pestañas, zona de carga, popover, toasts y modales de confirmación.

| Pantalla | Propósito | Elementos principales |
|---|---|---|
| Inicio (dashboard) | Ver el estado general | Tarjetas de resumen, consumo de API, trabajos en curso, últimas actividades |
| Proyectos | Administrar proyectos | Lista de proyectos, crear proyecto, glosario del proyecto |
| Biblioteca | Ver y buscar documentos | Tabla de documentos, filtros por proyecto, formato y fecha, acciones por documento |
| Subir documento | Cargar un archivo | Zona de carga (PDF, TXT, Markdown), tipo detectado, páginas leídas con progreso, botón de continuar |
| **Documento: pestaña Análisis** | Ver y corregir la estructura | Tarjetas "De qué trata" e "Índice" (tipo, título original, título en español, página, quitar fila), "Resumen por capítulo", botón Analizar, botón Ir a traducir |
| **Documento: pestaña Traducir** | Traducir por pieza | Tabla de piezas con estado (Pendiente, Traducida, ⚠), botones Traducir/Retraducir, Ver, Copiar y Eliminar traducción; casilla "Mostrar paréntesis de significado"; vista lado a lado por bloque; progreso con pausar, cancelar y reanudar; estimación de costo antes de iniciar; popover "Corregir la selección" |
| **Documento: pestaña Exportar** | Exportar el resultado | Contador de piezas traducidas, selector de portada, casillas "Solo piezas traducidas" e "Incluir paréntesis de significado", botones Copiar todo, Markdown, TXT y PDF |
| Versiones | Comparar traducciones | Lista de versiones por pieza, configuración usada, comparación entre dos versiones |
| Glosarios | Administrar términos | Tabla de términos con búsqueda, importar y exportar, aviso de términos inconsistentes |
| Conversión y utilidades | Convertir, unir, dividir, copiar, compactar | Selector de operación, vista previa, descarga |
| Actividad | Ver el registro de procesos | Tabla con filtros por fecha, tipo y estado |
| Configuración > Proveedores de IA | Guardar llaves y modelos | Formulario genérico, aviso de prototipo, prueba de conexión, llaves enmascaradas |
| Configuración > Respaldo | Exportar e importar datos | Botón exportar, zona de importar, confirmación antes de reemplazar |
| Configuración > Preferencias | Idioma destino, tamaño de bloque, tema claro u oscuro | Selectores y casillas |

**Flujo principal:** Proyectos → Subir documento → Análisis → corregir índice → Traducir las piezas elegidas (con glosario y estimación de costo) → revisar lado a lado y corregir → Exportar → queda en Actividad.

**Comportamientos de interfaz:**
- Los mensajes de estado se muestran como toasts.
- Borrar un documento, una traducción o un proyecto pide confirmación en un modal con botón destructivo.
- En pantallas estrechas, la barra lateral se contrae y las pestañas se mantienen.

---

## 11. Stack técnico y despliegue

- **Frontend y servidor:** Next.js con TypeScript. Rutas de servidor para llamadas a proveedores de IA y procesamiento pesado.
- **Estilos:** Tailwind CSS, con los tokens del archivo de branding.
- **Lectura de PDF y generación de PDF:** librerías a confirmar en su documentación actual. El artefacto previo usó pdf.js 3.11.174 y jsPDF 2.5.1; verificar si siguen vigentes antes de fijarlas.
- **Persistencia del prototipo:** IndexedDB (datos) y localStorage (preferencias), detrás de la capa de datos.
- **Migración futura:** Supabase (base de datos, autenticación y almacenamiento de archivos).
- **Control de versiones:** Git.
- **Despliegue:** Vercel, después de mover las llaves a variables de entorno y eliminar la pantalla de prototipo.
- **Fase 2 de desarrollo:** Claude Code o Codex para refactorización, pruebas y seguridad, usando este PRD como referencia.

---

## 12. Criterios de aceptación del MVP

El MVP está terminado cuando se cumplan todos:

- [ ] Subir un PDF con texto, un TXT y un Markdown, y ver su contenido leído.
- [ ] El análisis genera título, autor, idioma, resumen e índice, y el índice se puede corregir.
- [ ] Se genera un resumen por capítulo.
- [ ] Traducir piezas elegidas por bloques, con progreso visible.
- [ ] Interrumpir una traducción y reanudarla sin perder bloques ya traducidos.
- [ ] El número de párrafos traducido coincide con el original, o la pieza queda marcada con ⚠.
- [ ] Aplicar un glosario y detectar términos traducidos de forma inconsistente.
- [ ] Mostrar u ocultar los paréntesis de significado.
- [ ] Corregir manualmente un fragmento seleccionado.
- [ ] Ver la estimación de tokens y costo antes de traducir.
- [ ] Exportar a Markdown, TXT y PDF (con portada e índice), y copiar al portapapeles.
- [ ] Unir, dividir, copiar y compactar PDF, y convertir entre PDF de texto, TXT y Markdown.
- [ ] Guardar llaves de proveedores, probar la conexión y ver el aviso de prototipo.
- [ ] Ver consumo de API en el dashboard y en el registro de actividad.
- [ ] Exportar todos los datos a un archivo y volver a importarlo sin pérdida.
- [ ] Ninguna pantalla accede a IndexedDB directamente; todo pasa por la capa de datos.
- [ ] Probar con Gemini al menos un capítulo real y validar la calidad (sección 4.6).
- [ ] El branding coincide con el archivo de branding (colores, tipografía, radios, componentes).
- [ ] La aplicación funciona en escritorio y en teléfono sin desplazamiento horizontal.

---

## 13. Riesgos y supuestos

**Supuestos:**
- El uso es personal y de colaboradores invitados, sin cobro.
- Los documentos que se traducen son para estudio interno y uso propio de ideas, no para publicación.
- Los proveedores de IA mantienen su API disponible con los modelos listados.
- El usuario trabaja principalmente con PDF de texto.

**Riesgos:**
- **Calidad de los prompts con Gemini:** vienen de un artefacto hecho con Claude. Mitigación: prueba con un capítulo real y ajuste.
- **Lectura de PDF:** las reglas de párrafos y formato usan umbrales fijos y fallan en PDF con columnas, tablas o diseños irregulares. Mitigación: índice y texto corregibles a mano.
- **Contexto entre bloques:** no estaba en el artefacto original; su efecto no está verificado.
- **Tamaño de datos en IndexedDB:** guardar texto por página y portadas de libros largos puede ocupar mucho espacio; el límite depende del navegador y no está verificado.
- **Pérdida de datos:** IndexedDB puede borrarse al limpiar el navegador. Mitigación: exportar respaldo con frecuencia.
- **Llaves expuestas:** en el prototipo quedan en el navegador. Mitigación: aviso visible y eliminación antes de desplegar.
- **Costo de API:** traducir y resumir libros largos implica muchas llamadas. Mitigación: estimación previa y límite por trabajo.
- **Derechos de autor:** los documentos de terceros se usan solo para estudio y uso interno.
- **Cambios de librerías y modelos:** verificar documentación vigente antes de fijar versiones.
- **Compresión de PDF:** puede ser limitada en el navegador.
- **Dependencia de Google AI Studio:** si la plataforma cambia, la estructura debe poder moverse a otro entorno sin reescribir la aplicación.

---

## Anexo A. Reglas de lectura de archivos

**PDF (con texto)**
- Extraer texto página por página, agrupar palabras en líneas y reconstruir párrafos con estas reglas. Los umbrales vienen del artefacto previo; su eficacia en cada PDF no está verificada y deben ser configurables.
  - Salto de párrafo si el espacio vertical entre líneas supera 1,3 veces la mediana.
  - Salto si la línea anterior termina corta (menos del 78 % del ancho típico), si la siguiente empieza con sangría, si cambia el tamaño de letra más del 12 % o si la línea empieza con viñeta o numeración.
  - Líneas consecutivas del mismo tamaño de letra mayor al normal (titulares de varias líneas), o líneas completamente en negrita con poco espacio entre ellas, se unen en un solo bloque.
  - Unir palabras partidas por guion al final de línea.
- **Negrita y cursiva:** se detectan por el nombre de la fuente (bold, black, heavy, semibold, demi, italic, oblique) y se guardan como `**...**` y `*...*`. Si más de la mitad del texto sale como negrita (o cursiva), se descarta esa detección por poco fiable.
- **Imágenes:** detectar imágenes del PDF (ignorar las menores a unos 25 puntos) e insertar `[Imagen N]` como párrafo propio en su posición aproximada. No se describen.
- **Subrayado:** no se detecta en PDF.
- **Portada gráfica:** renderizar la página 1 como JPEG (escala 1,2, calidad 0,7) y guardarla en el documento.
- **PDF escaneado:** sin texto; mostrar aviso. No hay OCR.

**TXT y Markdown**
- Separar los títulos Markdown (`#`) con líneas en blanco; las viñetas `*` y `-` al inicio de línea pasan a `•`.
- Convertir imágenes Markdown `![alt](url)` en `[Imagen N: alt]` (o "sin nombre").
- Partir en párrafos por líneas en blanco y agrupar en "páginas virtuales" de unos 3 000 caracteres.

**Líneas candidatas a encabezado (para el análisis)**
Líneas cortas (menos de 90 caracteres) que empiezan con palabras como capítulo, chapter, parte, introducción, prefacio, apéndice, etc., que tienen numeración o que están en mayúsculas.

---

## Anexo B. Prompts

Copiados del artefacto previo. Los marcadores `[[...]]` se rellenan desde el código. Se escribieron y probaron con Claude; hay que validarlos con Gemini (sección 4.6).

### Prompt A: análisis de estructura (una llamada, respuesta en JSON)

```text
Analiza este documento ([[N_PAGINAS]] páginas físicas). Responde SOLO con JSON:
{"titulo":"","subtitulo":"","autor":"","idioma":"idioma original","de_que_trata":"3 a 5 oraciones en español latino","tiene_indice_propio":true/false,"secciones":[{"titulo":"título original","titulo_es":"título en español latino","tipo":"portada|copyright|descargo|prefacio|introduccion|capitulo|apendice|otro","nivel":1,"pagina":N}]}
Reglas: si el documento trae su propio índice o tabla de contenidos, úsalo tal cual (convierte sus números de página a número de página física ⟦P⟧ donde realmente empieza cada sección) y no inventes otro. Si no lo trae, constrúyelo con las líneas candidatas. En ambos casos incluye en orden: portada, piezas previas (copyright, descargo de responsabilidad, prefacio/foreword, prólogo, introducción, etc.) y luego capítulos, subcapítulos (nivel 2 o 3), apéndices. No incluyas la página del índice como sección. Páginas en orden creciente. No inventes secciones (como «Introducción») para texto inicial que no tenga un encabezado visible: incluye solo secciones con encabezado real.
INICIO DEL DOCUMENTO:[[INICIO]]
LÍNEAS CANDIDATAS A ENCABEZADO (página: texto):
[[CANDIDATAS]]
```

- `[[INICIO]]`: las primeras 14 páginas con marcadores `⟦P1⟧`, `⟦P2⟧`..., recortado a 15 000 caracteres.
- `[[CANDIDATAS]]`: hasta 450 líneas con formato `p{página}: {texto}`.

### Prompt B: resumen por sección (una llamada por sección, respuesta en texto)

```text
Texto de la sección "[[TITULO_SECCION]]" de un documento. Escribe en español latino, MUY corto (máx. 4 líneas en total), con este formato exacto:
Qué es: …
Por qué importa: …
Cómo se hace: 1) … 2) … 3) …
(Si la sección no es práctica, resume en "Cómo se hace" las ideas clave en pasos.)
TEXTO:
[[TEXTO_SECCION]]
```

- `[[TEXTO_SECCION]]`: el texto completo; si pasa de 9 000 caracteres, enviar los primeros 7 500, la marca `[…]` y los últimos 1 500.

### Prompt C: traducción (una llamada por bloque, respuesta en texto)

```text
Traduce al español latino (neutro de Latinoamérica) el siguiente texto, que tiene [[N_PARRAFOS]] párrafo(s) separados por una línea en blanco. Reglas estrictas:
1. Devuelve EXACTAMENTE [[N_PARRAFOS]] párrafo(s), separados por una línea en blanco, en el mismo orden. Cada párrafo traducido tiene la misma cantidad de oraciones que el original. Respeta los saltos de línea tal cual: un título, una línea suelta o una sola oración corta se queda como su propio párrafo, nunca los unas con otros ni partas un párrafo en dos. Si dentro de un párrafo hay saltos de línea simples, consérvalos en las mismas posiciones.
2. Traducción fiel y exacta: no añadas ni quites ideas, no resumas, no expliques, no comentes.
3. Los términos técnicos se traducen a su equivalente de uso común en español latino. Si hay jerga, coloquialismos, expresiones idiomáticas o phrasal verbs, traduce su sentido y añade la expresión original o su otro significado entre llaves dobles, así: {{expresión original}}. Nunca uses paréntesis para eso; los paréntesis que ya existan en el original se conservan como paréntesis normales.
4. Los marcadores como [Imagen 1] o [Imagen 1: nombre, descripción] se conservan exactamente, cada uno como su propio párrafo y en su lugar (traduce solo la descripción si la hay).
5. Conserva el formato en línea: si el original usa **negrita**, *cursiva* o <u>subrayado</u>, conserva exactamente esas marcas alrededor de las palabras equivalentes ya traducidas. Pon negrita o cursiva SOLO en las palabras que la tienen en el original (si una palabra original pasa a dos en español, las dos llevan la marca); no agregues marcas nuevas; cada marca de apertura se cierra en el mismo párrafo; si el original no tiene marcas, no pongas ninguna. Conserva las listas: los símbolos • o la numeración (1., 2.) al inicio de cada elemento, y cada elemento en su propio párrafo.
6. Devuelve solo la traducción, sin encabezados ni notas.
TEXTO:
[[PARRAFOS_UNIDOS_POR_LINEA_EN_BLANCO]]
```

- El idioma destino del prompt se reemplaza según el selector.
- **Líneas nuevas por validar** (no estaban en el artefacto original), a agregar antes de "TEXTO:" cuando apliquen:

```text
7. Usa obligatoriamente estas traducciones del glosario: [[GLOSARIO_ORIGINAL → TRADUCCION]]
Contexto del bloque anterior (solo para coherencia; NO lo traduzcas ni lo incluyas en la respuesta): [[FINAL_DEL_BLOQUE_ANTERIOR]]
```
