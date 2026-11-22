# Branding: Document Suite AI

**Tipo de proyecto:** aplicación web interna (sistema web de uso personal, sin cobro, sin suscripciones).
**Uso:** herramienta de uso propio, con acceso para colaboradores que el administrador invite.
**Fuente de los valores:** página pública de un traductor con IA, guardada en HTML y analizada con un prompt de extracción de branding. Los valores son los definitivos del proyecto.

> **Instrucciones para la IA:** usa este documento como única fuente de verdad visual. No inventes colores, tipografías, radios ni espaciados fuera de lo definido aquí. Si falta un valor, deriva uno coherente con los tokens de la sección 10. Respeta la sección "No hagas". Todas las medidas están en px.

---

## 1. Resumen de la marca

Interfaz sobria, precisa y de aspecto corporativo. Fondo blanco con grises neutros, texto casi negro (#292929) y azul marino profundo (#0F2B46) como color de marca y de los botones principales. El azul de acción (#0070C9) se usa para enlaces, foco e información. Tipografía Roboto, con títulos ligeros y letras ligeramente apretadas. Componentes con radios de 8 y 12 px, bordes finos de 1 px y sombras suaves. Los colores semánticos (verde, ámbar, rojo, azul) aparecen en fondos muy claros con texto oscuro. Incluye tema oscuro completo.

**Nombre de trabajo:** Document Suite AI.
**Eslogan de interfaz (microcopy):** "Traduce de forma segura, eficiente y precisa."

---

## 2. Paleta de colores

### 2.1 Tema claro

| Token | Valor | Rol |
|---|---|---|
| `bg_app` | #FFFFFF | Fondo general |
| `surface` | #FFFFFF | Tarjetas, paneles, menús |
| `surface_secondary` | #F5F5F5 | Lienzo, tarjetas secundarias, hover de campos |
| `surface_neutral_muted` | #E5E5E5 | Encabezado de tabla, chips |
| `surface_invert` | #292929 | Tooltips y bloques oscuros |
| `text` | #292929 | Títulos y cuerpo |
| `text_muted` | #6F6F6F | Descripciones y etiquetas |
| `text_invert` | #F5F5F5 | Texto sobre fondo oscuro o de marca |
| `text_disabled` | #00000040 | Elementos deshabilitados |
| `border` | #E5E5E5 | Tarjetas, campos, divisores |
| `border_hover` | #C6C6C6 | Hover de campos y botones |
| `border_strong` | #ABABAB | Botón secundario (hover #8E8E8E) |
| `brand` | #0F2B46 | Botón principal, casillas marcadas, botón por defecto |
| `primary` | #0070C9 | Enlaces, foco, variante primaria |
| `primary_hover` | #0053A9 | Hover de enlaces y variante primaria |
| `primary_pressed` | #00388D | Estado presionado |
| `active_bg` | #E0F0FF | Ítem activo, alerta de información |
| `active_text` | #0053A9 | Texto del ítem activo |
| `active_alt_bg` | #F4F4FF | Elementos de IA o especiales (texto #5444AC, borde #6D5CD8) |
| `ghost_hover` | #0000000D | Hover de botones sin fondo (presionado #0000001A) |
| `action_hover` | #F5F5F5 | Hover del botón con borde (presionado #E5E5E5) |
| `disabled_bg` | #00000008 | Controles deshabilitados |
| `danger` | #C34331 | Botón destructivo (hover #963326, presionado #6F261C) |
| `overlay` | #00000080 | Fondo de modales |

### 2.2 Tema oscuro

| Token | Valor |
|---|---|
| `bg_app` | #191919 |
| `surface` | #292929 |
| `surface_raised` | #3E3E3E |
| `surface_secondary` | #191919 |
| `surface_neutral_muted` | #555555 |
| `surface_invert` | #FFFFFF |
| `text` | #F5F5F5 |
| `text_muted` | #ABABAB |
| `text_invert` | #292929 |
| `text_disabled` | #FFFFFF40 |
| `border` | #555555 |
| `border_hover` | #6F6F6F |
| `focus` | #FFFFFF |
| `brand` (botón) | #FFFFFF |
| `link` | #E0F0FF |
| `action_hover` | #3E3E3E |
| `ghost_hover` | #FFFFFF26 |
| `disabled_bg` | #00000026 |
| `primary` (variante primaria) | #60AFFF, texto #191919; hover #97CAFF |
| `overlay` (modales) | #000000B3 |

### 2.3 Colores de estado

| Estado | Fondo suave (claro) | Texto (claro) | Borde / color fuerte (claro) | Fondo suave (oscuro) | Texto (oscuro) | Borde (oscuro) |
|---|---|---|---|---|---|---|
| Info | #E0F0FF | #00388D | #0070C9 | #00388D | #E0F0FF | #2E91EC |
| Éxito | #DEFDEE | #004730 | #007F59 | #004730 | #DEFDEE | #00A174 |
| Aviso | #FFF6C5 | #493D00 | #826E00 | #826E00 | #FFF6C5 | #A78C00 |
| Error | #FFE9E5 | #6F261C | #C34331 | #6F261C | #FFE9E5 | #F9553E |

Texto de estado sin fondo (tema claro): info #0070C9, éxito #007F59, aviso #826E00, error #C34331.

### 2.4 Escalas base

- **Grises:** #F5F5F5, #E5E5E5, #C6C6C6, #ABABAB, #8E8E8E, #6F6F6F, #555555, #3E3E3E, #292929, #191919.
- **Azul:** #EDF6FF, #CFE7FF, #97CAFF, #60AFFF, #2E91EC, #0070C9, #0053A9, #00388D, #001F73, #000560.
- **Verde:** #DEFDEE, #9CF7D1, #43DEA9, #00C28F, #00A174, #007F59, #006143, #004730.
- **Rojo:** #FFF4F2, #FFDDD8, #FFB2A7, #FF8978, #F9553E, #C34331, #963326, #6F261C.
- **Amarillo:** #FFF6C5, #FFE55E, #E8C300, #C9A800, #A78C00, #826E00, #645400, #493D00.
- **Violeta:** #F4F4FF, #E3E3FF, #C3C0FF, #A99FFF, #8B7BFF, #6D5CD8, #5444AC, #3D3182.

**Proporción de uso:** ~85% blancos y grises neutros, ~8% azul de acción, ~5% azul marino de marca, ~2% colores semánticos.

---

## 3. Tipografía

**Familia principal:** Roboto (Google Fonts). Pesos 400, 500 y 600. Peso 500 para etiquetas e ítems.
**Código y datos:** Roboto Mono (400 y 700).
**Alternativas declaradas:** Inter, Roboto Flex (principal); JetBrains Mono, IBM Plex Mono (código).

| Uso | Peso | Tamaño / interlineado | Letter-spacing |
|---|---|---|---|
| Título de página (h1) | 400–600 | 32 px / 36 px | -0.64 px |
| Título de sección (h2) | 400–600 | 24 px / 28 px | -0.36 px |
| Subtítulo (h3) | 400–600 | 20 px / 24 px | -0.2 px |
| Título de tarjeta (h4) | 500–600 | 16 px / 24 px | 0 |
| Título pequeño (h5) | 500–600 | 14 px / 20 px | 0 |
| Etiqueta pequeña (h6) | 500–600 | 12 px / 16 px | +0.06 px |
| Cuerpo grande | 400 | 20 px / 28 px | -0.2 px |
| Cuerpo (por defecto) | 400 | 16 px / 24 px | 0 |
| Cuerpo pequeño y campos | 400 | 14 px / 20 px | 0 |
| Ayudas y metadatos | 400 | 12 px / 16 px | +0.06 px |
| Código y datos | 400 / 700 | 14 px | 0 |

**Jerarquía:** escala compacta (12 a 32 px), títulos con espaciado ligeramente negativo, cuerpo de 14 a 16 px y texto secundario en #6F6F6F. Sin mayúsculas sostenidas.
**Idiomas de otros alfabetos:** Noto Sans Arabic y Noto Sans TC.

---

## 4. Espaciado, layout y capas

- **Unidad base:** 4 px. **Escala:** 0, 1, 2, 4, 8, 12, 16, 20, 24, 32, 40, 80, 96 px.
- **Usos comunes:** 8 (huecos y relleno de botones), 12, 16 (relleno horizontal de campos y botones), 20 y 24 (relleno de tarjetas).
- **Barra lateral:** 256 px expandida, 60 px contraída, relleno lateral de 20 px.
- **Contenedor máximo:** 1280 px. Contenedores intermedios: 320, 384, 448, 512, 576, 672, 768, 896, 1024, 1152 px.
- **Puntos de quiebre:** 512 (xs), 640 (sm), 768 (md), 1024 (lg), 1280 (xl), 1400 (2xl).
- **Densidad:** compacta a equilibrada. Altura de controles de 32 px.
- **Capas (z-index):** sticky 100, dropdown 1000, modal 1100, popover 1200, toast 1300, tooltip 1400.
- **Diseño responsivo:** la barra lateral se contrae a 60 px en pantallas medianas o menores.

---

## 5. Radios, bordes y sombras

- **Radios:** 2 (elementos mínimos), 4 (acordeón, elementos pequeños), 8 (botones, campos, selectores, áreas de texto), 12 (tarjetas y radio por defecto), 16 (paneles grandes), totalmente redondo (avatares, chips).
- **Bordes:** 1 px por defecto; 2 px para énfasis o foco.
- **Sombras:**
  - Pequeña: `0 1px 4px 0 #0000001A`
  - Media: `0 2px 16px 1px #0000001A`
  - Grande: `0 8px 32px 1px #00000026` (solo modales, menús y popovers)
- **Divisores:** 1 px #E5E5E5 (en oscuro #555555).

---

## 6. Componentes

### 6.1 Botones
Radio 8 px, altura 32 px, relleno horizontal 16 px, vertical 8 px, separación ícono–texto 8 px, botón solo con ícono de 8 px de relleno. Texto de 14 px, peso 500.

| Variante | Fondo | Texto | Borde | Hover | Presionado |
|---|---|---|---|---|---|
| Marca (por defecto) | #0F2B46 | #F5F5F5 | — | #1B3D63 | #0A1F34 |
| Primario | #0070C9 | #FFFFFF | — | #0053A9 | #00388D |
| Básico (contorno) | #FFFFFF | #292929 | 1 px #E5E5E5 | fondo #F5F5F5, borde #C6C6C6 | fondo #E5E5E5 |
| Fantasma | transparente | #292929 | — | #0000000D | #0000001A |
| Destructivo | #C34331 | #FFFFFF | — | #963326 | #6F261C |
| Deshabilitado | #00000008 | #00000040 | 1 px #00000040 | — | — |

**Cargando:** indicador de 16 px en el color del texto, manteniendo el ancho del botón.

### 6.2 Campos de formulario
- Altura 32 px, relleno horizontal 16 px, borde 1 px #E5E5E5 (hover #C6C6C6), fondo transparente o blanco, radio 8 px, texto 14 px / 20 px.
- **Foco:** contorno de 2 px #0070C9 (en oscuro #FFFFFF).
- **Área de texto:** altura mínima 96 px, redimensionable, mismo borde y radio.
- **Selector:** altura mínima 32 px, relleno horizontal 16 px, borde 1 px #E5E5E5.
- **Casilla:** borde #E5E5E5; marcada con fondo #0F2B46 (en oscuro, blanco).
- **Opción de radio:** 16 px, borde 1 px, punto #0F2B46.
- **Error:** borde #C34331; mensaje de 12 px en #C34331 (en oscuro #F9553E) debajo del campo.

### 6.3 Tarjetas
Fondo #F5F5F5 o #FFFFFF, radio 12 px, borde 1 px #E5E5E5. Relleno horizontal 20 px, vertical 16 px, huecos internos 12 px. Sombra solo en elementos flotantes.

### 6.4 Navegación
- **Barra lateral:** 256 px expandida, 60 px contraída, relleno lateral 20 px.
- **Ítems:** altura 36 px, relleno 12 px, radio 8 px, texto 14 px peso 500, hover #0000000D, íconos de 16 px.
- **Ítem activo:** fondo #E0F0FF, texto #0053A9, borde #0070C9.
- **Acordeón:** disparador con radio 4 px y foco de 2 px.

### 6.5 Tablas y listados
- Encabezado #E5E5E5, borde #E5E5E5, hover de fila #CFE7FF (en oscuro, #3E3E3E).
- Celdas con relleno de 10 px vertical y 16 px horizontal. Filas de unos 44 px.
- Estados en etiquetas con fondo suave y texto oscuro.

### 6.6 Carga de archivos
Zona de 100 px de alto mínimo, ícono de elemento de 30 × 32 px, glifo de 20 px, elementos de 250 px de ancho mínimo. Borde punteado en #C6C6C6.

### 6.7 Avisos y notificaciones
- Alertas con fondo suave del estado, texto oscuro del estado y borde del color fuerte.
- **Toasts:** capa 1300, ícono a la izquierda, botón de cierre en la esquina.
- **Aviso temporal de prototipo:** alerta de aviso (fondo #FFF6C5, texto #493D00) cuando una pantalla guarde datos sensibles en el navegador.

### 6.8 Avatares
32 px, anillo de 1 px, solapamiento de -8 px.

### 6.9 Íconos
Lucide: 16 px en menú y botones, 20 px en acciones destacadas. Trazo de 1.5 px. Color heredado del texto.

---

## 7. Tono visual y de texto

- **Adjetivos:** sobrio, preciso, confiable, claro, profesional, minimalista, corporativo, tranquilo.
- **Emoción:** confianza y control sobre contenido importante.
- **Microcopy:** informativo y seguro. Frases cortas y directas orientadas al resultado. Etiquetas de 1 a 3 palabras y descripciones de una línea.

**No hagas:**
- No uses más de un color de acción principal por pantalla (marino de marca o azul de acción, nunca ambos como botón principal).
- No uses sombras grandes en elementos que no floten (solo menús, popovers y modales).
- No uses Roboto de peso 300 en texto pequeño.
- No uses texto gris #788296 ni blanco sobre #42A2FF en cuerpo de texto.
- No uses radios menores de 4 px ni mayores de 16 px en componentes (salvo píldoras y avatares).
- No pongas color semántico fuerte como fondo de bloques grandes; usa el fondo suave con texto oscuro.
- No uses la paleta de marketing (pizarra, zafiro, jade, etc.) dentro de la aplicación.

---

## 8. Accesibilidad

| Combinación | Ratio WCAG | ¿Cumple AA? | Uso |
|---|---|---|---|
| #292929 sobre #FFFFFF | 14.55:1 | Sí | Texto principal |
| #6F6F6F sobre #FFFFFF | 5.02:1 | Sí | Texto secundario |
| #6F6F6F sobre #F5F5F5 | 4.61:1 | Sí | Texto secundario sobre superficie |
| #F5F5F5 sobre #0F2B46 | ≈13.2:1 | Sí | Botón de marca |
| #FFFFFF sobre #0070C9 | 5.05:1 | Sí | Botón primario |
| #FFFFFF sobre #0053A9 | 7.47:1 | Sí | Hover del botón primario |
| #0070C9 sobre #FFFFFF | 5.05:1 | Sí | Enlaces |
| #00388D sobre #E0F0FF | 9.27:1 | Sí | Estado info |
| #004730 sobre #DEFDEE | 9.97:1 | Sí | Estado éxito |
| #493D00 sobre #FFF6C5 | 9.86:1 | Sí | Estado aviso |
| #6F261C sobre #FFE9E5 | 9.16:1 | Sí | Estado error |
| #C34331 sobre #FFFFFF | 5.04:1 | Sí | Error como texto |
| #F5F5F5 sobre #191919 | 16.13:1 | Sí | Texto en modo oscuro |
| #ABABAB sobre #191919 | 7.66:1 | Sí | Texto secundario en oscuro |
| #E0F0FF sobre #0070C9 | ≈4.34:1 | No | Usar #FFFFFF sobre primario |
| #788296 sobre #FFFFFF | 3.87:1 | No | Solo texto grande o decorativo |
| #FFFFFF sobre #42A2FF | 2.68:1 | No | No usar |

---

## 9. Pantallas de referencia (aplicación)

- **Aplicación (fondo #FFFFFF con lienzo #F5F5F5):** barra lateral de 256 px, tarjetas de 12 px de radio con borde #E5E5E5, texto de 14 a 16 px en Roboto, un solo botón principal por zona, enlaces en #0070C9.
- **Listado de documentos:** encabezado #E5E5E5, filas de 44 px con hover #CFE7FF, estados en etiquetas suaves, zona de carga de 100 px de alto mínimo.
- **Vista de trabajo (traducción):** dos paneles de texto (original y traducido) sobre superficies #FFFFFF o #F5F5F5, con separador de 1 px #E5E5E5.

---

## 10. Tokens (JSON)

```json
{
  "proyecto": {
    "nombre": "Document Suite AI",
    "tipo": "aplicación web interna, uso personal, sin cobro",
    "tema_por_defecto": "claro, con soporte oscuro"
  },
  "colores": {
    "claro": {
      "bg_app": "#FFFFFF", "surface": "#FFFFFF", "surface_secondary": "#F5F5F5", "surface_neutral_muted": "#E5E5E5",
      "surface_invert": "#292929", "text": "#292929", "text_muted": "#6F6F6F", "text_invert": "#F5F5F5", "text_disabled": "#00000040",
      "border": "#E5E5E5", "border_hover": "#C6C6C6", "border_strong": "#ABABAB",
      "brand": "#0F2B46", "primary": "#0070C9", "primary_hover": "#0053A9", "primary_pressed": "#00388D",
      "active_bg": "#E0F0FF", "active_text": "#0053A9", "active_alt_bg": "#F4F4FF",
      "ghost_hover": "#0000000D", "action_hover": "#F5F5F5", "disabled_bg": "#00000008",
      "danger": "#C34331", "overlay": "#00000080", "focus": "#0070C9"
    },
    "oscuro": {
      "bg_app": "#191919", "surface": "#292929", "surface_raised": "#3E3E3E", "surface_secondary": "#191919",
      "surface_neutral_muted": "#555555", "surface_invert": "#FFFFFF",
      "text": "#F5F5F5", "text_muted": "#ABABAB", "text_invert": "#292929", "text_disabled": "#FFFFFF40",
      "border": "#555555", "border_hover": "#6F6F6F", "focus": "#FFFFFF",
      "brand": "#FFFFFF", "link": "#E0F0FF", "action_hover": "#3E3E3E", "ghost_hover": "#FFFFFF26",
      "disabled_bg": "#00000026", "primary": "#60AFFF", "primary_text": "#191919", "primary_hover": "#97CAFF",
      "overlay": "#000000B3"
    }
  },
  "estados": {
    "claro": {
      "info": { "bg": "#E0F0FF", "text": "#00388D", "border": "#0070C9" },
      "exito": { "bg": "#DEFDEE", "text": "#004730", "border": "#007F59" },
      "aviso": { "bg": "#FFF6C5", "text": "#493D00", "border": "#826E00" },
      "error": { "bg": "#FFE9E5", "text": "#6F261C", "border": "#C34331" }
    },
    "oscuro": {
      "info": { "bg": "#00388D", "text": "#E0F0FF", "border": "#2E91EC" },
      "exito": { "bg": "#004730", "text": "#DEFDEE", "border": "#00A174" },
      "aviso": { "bg": "#826E00", "text": "#FFF6C5", "border": "#A78C00" },
      "error": { "bg": "#6F261C", "text": "#FFE9E5", "border": "#F9553E" }
    }
  },
  "tipografia": {
    "principal": { "familia": "Roboto", "pesos": [400, 500, 600], "alternativas": ["Inter", "Roboto Flex"] },
    "codigo": { "familia": "Roboto Mono", "pesos": [400, 700], "alternativas": ["JetBrains Mono", "IBM Plex Mono"] },
    "escala_px": {
      "h1": { "size": 32, "line": 36, "tracking": -0.64 }, "h2": { "size": 24, "line": 28, "tracking": -0.36 },
      "h3": { "size": 20, "line": 24, "tracking": -0.2 }, "h4": { "size": 16, "line": 24, "tracking": 0 },
      "h5": { "size": 14, "line": 20, "tracking": 0 }, "h6": { "size": 12, "line": 16, "tracking": 0.06 },
      "body_l": { "size": 20, "line": 28 }, "body_m": { "size": 16, "line": 24 },
      "body_s": { "size": 14, "line": 20 }, "body_xs": { "size": 12, "line": 16 }
    }
  },
  "espaciado": {
    "unidad_base_px": 4,
    "escala_px": [0, 1, 2, 4, 8, 12, 16, 20, 24, 32, 40, 80, 96],
    "contenedor_max_px": 1280,
    "sidebar_px": { "expandida": 256, "contraida": 60, "padding_lateral": 20 },
    "breakpoints_px": { "xs": 512, "sm": 640, "md": 768, "lg": 1024, "xl": 1280, "2xl": 1400 },
    "z_index": { "sticky": 100, "dropdown": 1000, "modal": 1100, "popover": 1200, "toast": 1300, "tooltip": 1400 }
  },
  "componentes": {
    "radios_px": { "xs": 2, "s": 4, "m": 8, "l": 12, "xl": 16, "full": 9999 },
    "bordes_px": { "default": 1, "foco": 2 },
    "sombras": {
      "s": "0 1px 4px 0 #0000001A",
      "m": "0 2px 16px 1px #0000001A",
      "l": "0 8px 32px 1px #00000026"
    },
    "controles": { "altura_px": 32, "padding_inline_px": 16, "padding_block_px": 8, "gap_icono_px": 8 },
    "tabla": { "header_bg": "#E5E5E5", "row_hover": "#CFE7FF", "row_hover_oscuro": "#3E3E3E", "celda_padding": "10px 16px", "fila_px": 44 },
    "sidebar_item": { "altura_px": 36, "padding_px": 12, "radio_px": 8, "icono_px": 16, "activo_bg": "#E0F0FF", "activo_texto": "#0053A9", "activo_borde": "#0070C9" },
    "carga_archivos": { "alto_min_px": 100, "icono_px": [30, 32], "glifo_px": 20, "ancho_min_elemento_px": 250 },
    "iconos": { "libreria": "Lucide", "menu_px": 16, "destacado_px": 20, "trazo_px": 1.5 }
  },
  "tono": ["sobrio", "preciso", "confiable", "claro", "profesional", "minimalista", "corporativo", "tranquilo"],
  "accesibilidad_minima": [
    { "combinacion": "#292929 sobre #FFFFFF", "ratio": "14.55:1", "cumple_AA": true },
    { "combinacion": "#6F6F6F sobre #FFFFFF", "ratio": "5.02:1", "cumple_AA": true },
    { "combinacion": "#FFFFFF sobre #0070C9", "ratio": "5.05:1", "cumple_AA": true },
    { "combinacion": "#F5F5F5 sobre #191919", "ratio": "16.13:1", "cumple_AA": true },
    { "combinacion": "#E0F0FF sobre #0070C9", "ratio": "4.34:1", "cumple_AA": false },
    { "combinacion": "#788296 sobre #FFFFFF", "ratio": "3.87:1", "cumple_AA": false },
    { "combinacion": "#FFFFFF sobre #42A2FF", "ratio": "2.68:1", "cumple_AA": false }
  ]
}
```

---

## 11. Bloque de instrucciones para la IA

```
Diseña y programa la interfaz de una aplicación web interna de documentos (Next.js + TypeScript + Tailwind). No es un SaaS: uso personal y de colaboradores invitados, sin cobro.
Tema claro: fondo #FFFFFF; lienzo y tarjetas secundarias #F5F5F5; neutro suave #E5E5E5; texto #292929;
texto secundario #6F6F6F; bordes #E5E5E5 (hover #C6C6C6). Color de marca y botón principal #0F2B46 (hover #1B3D63,
presionado #0A1F34); acción, enlaces y foco #0070C9 (hover #0053A9, presionado #00388D); activo: fondo #E0F0FF, texto #0053A9, borde #0070C9.
Estados (fondo / texto): info #E0F0FF / #00388D; éxito #DEFDEE / #004730; aviso #FFF6C5 / #493D00; error #FFE9E5 / #6F261C; destructivo #C34331.
Tema oscuro: fondo #191919; superficies #292929 y #3E3E3E; texto #F5F5F5 y #ABABAB; bordes #555555; foco #FFFFFF;
botón de marca con fondo #FFFFFF y texto #191919; variante primaria #60AFFF con texto #191919 (hover #97CAFF); enlaces #E0F0FF.
Tipografía: Roboto 400/500/600 (Google Fonts); Roboto Mono para código. Escala: h1 32/36 (-0.64 px), h2 24/28 (-0.36 px),
h3 20/24, h4 16/24, h5 14/20, cuerpo 16/24, campos y tablas 14/20, ayudas 12/16.
Espaciado: base de 4 px (4, 8, 12, 16, 20, 24, 32, 40); barra lateral 256 px (60 px contraída); contenedor máx. 1280 px;
puntos de quiebre 512, 640, 768, 1024, 1280, 1400.
Componentes: radios 8 px (botones, campos, selectores) y 12 px (tarjetas); controles de 32 px de alto con relleno horizontal de 16 px;
bordes de 1 px; foco con contorno de 2 px #0070C9; sombras 0 1px 4px #0000001A (pequeña), 0 2px 16px 1px #0000001A (media),
0 8px 32px 1px #00000026 (grande, solo modales y menús). Tabla: encabezado #E5E5E5, hover de fila #CFE7FF, celdas 10 px / 16 px.
Íconos: Lucide, 16 px en menú y botones.
Tono: sobrio, preciso y confiable; textos cortos, informativos y sin exageraciones. Microcopy principal: "Traduce de forma segura, eficiente y precisa."
No hagas: dos botones principales de colores distintos en una pantalla; texto gris claro (#788296) en cuerpo; texto blanco sobre #42A2FF;
Roboto 300 en texto pequeño; sombras grandes en tarjetas fijas; colores de la paleta de marketing dentro de la aplicación.
```

---

## 12. Uso de este documento

- Este archivo se sube a Google AI Studio junto con el PRD. Es la única fuente de verdad visual.
- Si cambias un token, actualízalo aquí primero y luego en el prototipo.
- Los valores son definitivos. Si una pantalla necesita un valor que no aparece aquí, la IA debe derivarlo de la sección 10 y no inventar uno nuevo.
