# Sitio de presentación — Liquidación

Sitio hecho con **React + Vite + TypeScript** que presenta la versión de escritorio con cuenta (`liq-desktop`). Al compilarlo queda un sitio estático (HTML, CSS y JS) que se sube a cualquier hosting.

```
index.html, terminos.html, privacidad.html   Las tres páginas (cada una carga su archivo de src/paginas/)
src/
├── config.ts          ⚠ WhatsApp, email, enlace de descarga y planes con precios: lo que hay que completar
├── montar.tsx         Monta cada página (fuentes y estilos)
├── estilos.css        Estilos (misma paleta que la app, modo claro y oscuro)
├── paginas/           inicio.tsx, terminos.tsx, privacidad.tsx
└── componentes/
    ├── Marco.tsx      Barra de arriba, pie y armado de las páginas legales
    ├── Portada.tsx    Título, botones de descarga y la vista de la app (con datos inventados)
    ├── Secciones.tsx  Qué hace, Tus datos, Cómo empezar, Planes, Preguntas y Contacto
    └── Icono.tsx      Íconos
public/
├── favicon.svg
└── descargas/         Acá va el instalador de Windows
```

## Trabajar en el sitio

```bash
npm install
npm run dev        # http://localhost:5180, se recarga solo al guardar
```

## Antes de publicar

- **`src/config.ts`**: WhatsApp, email, enlace de descarga y planes (Básico $5.000 / 3 profesionales, con prueba gratis, y Profesional $7.000 / 5). La cantidad de profesionales de cada plan tiene que coincidir con la tabla `planes` de la nube.
- **Instalador**: lo más simple es enlazar a la última versión publicada en GitHub Releases (ver "Actualizaciones automáticas" en `liq-desktop/README.md`): poné en `DESCARGA_WINDOWS` de `config.ts` la dirección `https://github.com/delhugo-martin/liquidacion-releases/releases/latest`, que siempre muestra la última. Si preferís servirlo desde este sitio, copiá `liq-desktop/app/release/Liquidacion-Setup-x.y.z.exe` a `public/descargas/Liquidacion-Setup.exe` (pesa ~120 MB y hay que reemplazarlo en cada versión).
- **Términos y privacidad** (`src/paginas/`): completar lo que está entre corchetes y hacerlos revisar por un abogado. Después poner `LEGALES_REVISADOS = true` en `src/config.ts` para que deje de mostrarse el recuadro "BORRADOR" (el texto del recuadro queda en `Marco.tsx`).

## Publicarlo

```bash
npm run build      # deja el sitio listo en dist/
npm run preview    # para mirarlo tal cual va a quedar
```

Se sube el contenido de `dist/` a cualquier hosting de sitios estáticos (Netlify, Cloudflare Pages, GitHub Pages, o el mismo servidor de la nube). Las rutas son relativas, así que funciona tanto en la raíz del dominio como en una subcarpeta.
