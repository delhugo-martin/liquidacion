# Liquidación — versión de escritorio

Misma aplicación que `liq-web`, pero los datos de los profesionales, pacientes y prestaciones **se guardan en la PC** del facturista. Internet solo se usa para la cuenta.

```
liq-desktop/
├── nube/   Servidor de cuentas (Node + Express + Postgres). Guarda SOLO:
│           email, nombre, contraseña (hash), plan y cuántos profesionales tiene cargados.
└── app/    Aplicación de escritorio (Electron + React). Guarda todo lo demás en SQLite, en la PC.
```

## Cómo funciona

- **Ingresar**: la app pide email y contraseña y los valida contra la nube. **Sin internet no deja entrar.** La sesión queda guardada cifrada con el usuario de Windows (no hace falta escribir la contraseña cada vez), pero igual se verifica contra la nube cada vez que se abre la app y cada 10 minutos.
- **Datos locales**: cada cuenta tiene su propio archivo SQLite en la carpeta de datos de la app:
  - Windows: `%APPDATA%\Liquidación\datos\<id de la cuenta>.sqlite`
  - Linux: `~/.config/Liquidación/datos/<id de la cuenta>.sqlite`
- **Planes**: antes de agregar un profesional, la app le pregunta a la nube si el plan lo permite. Al borrar uno, le avisa la cantidad nueva. Los planes están en la tabla `planes` de la nube (Básico = 3 y Profesional = 5; las cuentas nuevas arrancan en Básico. La prueba gratis es activar el Básico con la fecha hasta la que dura). Para cambiar el plan de una cuenta: `UPDATE usuarios SET plan = 'basico' WHERE email = '...'`.
- **Cuentas nuevas y pagos**: quien crea una cuenta desde la app **no puede entrar hasta que la actives**. Al activarla elegís el plan y hasta qué día pagó. Cuando vence, puede seguir usándola **7 días más** con un cartel que le avisa cuántos días le quedan; después la cuenta se bloquea (sus datos no se tocan: están en su PC). Cuando vuelve a pagar, le cargás la fecha nueva y vuelve a entrar.
- **Administración**: si ingresás con una cuenta administradora aparece el botón **"Administrar cuentas"**, con la lista de cuentas (primero las que hay que atender: sin activar, vencidas y bloqueadas), y desde ahí activás, registrás pagos (+1 mes), cambiás el plan o desactivás. Las cuentas administradoras nunca se bloquean.
- **Contraseña olvidada**: en el ingreso, "¿Olvidaste tu contraseña?" le dice que se comunique con vos (completá WhatsApp y email en `app/src/renderer/contacto.ts`). En "Administrar cuentas" → **Editar** → **Contraseña temporal** se genera una (ej. `k7mq-rx4t-9hwa`), se muestra una sola vez y se cierran sus sesiones abiertas. Al ingresar con ella, la app lo obliga a elegir una nueva. Sus datos no se tocan. Cualquiera puede cambiar su contraseña desde **"Cambiar contraseña"** (cierra la sesión en las otras PCs).
- **Copia de seguridad**: botón "Copia de seguridad" arriba. **Guardar** crea un archivo `.liqcopia` con todos los datos de la cuenta (es la base SQLite más una tabla `copia_info` con la cuenta y la fecha). **Restaurar** reemplaza los datos de la PC por los de una copia: solo acepta copias de la misma cuenta, que entren en el límite del plan y de una versión de la app igual o anterior; muestra la fecha y pide confirmar. Antes de reemplazar guarda lo que había en `datos/respaldos/` (las últimas 5). Si hay prestaciones cargadas y hace 7 días o más que no se guarda una copia, aparece un cartel para recordarlo.
- **Exportar**: arma el Excel o CSV y abre "Guardar como".
- **Auditoría**: cada alta, cambio o baja de prestaciones, aranceles y unidades queda en la tabla `auditoria` de la base local, que no se puede modificar ni borrar.

Las pantallas son las mismas que en `liq-web` (`app/src/renderer` es una copia de `liq-web/web/src`); lo único distinto es `api.ts`, que en vez de hablar con un servidor le pide a la app (`app/src/main/rutas.ts` hace lo mismo que `liq-web/server/src/rutas/datos.ts`, pero con SQLite).

## Correrlo en tu compu

Necesitás **Node 22 o más nuevo** y un Postgres para la nube.

```bash
# 1. Nube (en una terminal)
cd nube
cp .env.example .env        # completá DATABASE_URL (base y usuario propios, ver abajo)
npm install
npm run migrar              # crea las tablas
npm run dev                 # queda escuchando en http://localhost:3100

# 2. App (en otra terminal)
cd app
npm install
npm run dev                 # abre la ventana; se recarga sola al guardar cambios de la interfaz
```

### Hacerte administrador

Creá tu cuenta desde la app como cualquier usuario y después, una sola vez, marcala como administradora desde la consola de la base (en Railway: servicio Postgres → pestaña "Data" o "Query", o `railway connect postgres`):

```sql
UPDATE usuarios SET admin = true WHERE lower(email) = 'tu@email.com';
```

Volvé a ingresar y aparece "Administrar cuentas".

Para crear la base de la nube (como administrador de Postgres):

```sql
CREATE ROLE liquidacion_nube LOGIN PASSWORD 'una-clave-larga-y-aleatoria';
CREATE DATABASE liquidacion_nube OWNER liquidacion_nube;
```

## Armar el instalador

1. En `app/src/main/index.ts`, poner en `NUBE_URL` la dirección real de la nube (tiene que ser `https://`; la app instalada no acepta otra cosa).
2. Windows: `npm run dist:win` **en una PC con Windows** (desde Linux hace falta Wine). Queda en `app/release/Liquidacion-Setup.exe` (siempre con el mismo nombre, así el botón del sitio no cambia).
3. Linux: `npm run dist:linux` (AppImage).

## Actualizaciones automáticas

La app instalada se fija al abrir y cada 4 horas si hay una versión nueva publicada en **GitHub Releases** del repo `delhugo-martin/liquidacion-releases` (público, solo para los instaladores; el código puede quedar en un repo privado). Si hay, la baja sola y muestra "Versión x.y.z lista para instalar": se instala al cerrar la app o con "Reiniciar ahora". Los datos no se tocan.

**Publicar una versión nueva:**

1. Subí el número de `"version"` en `app/package.json` (ej. `0.1.0` → `0.1.1`). Si no sube, nadie la recibe.
2. `npm run dist:win`.
3. En GitHub, en el repo `liquidacion-releases` → **Releases** → **Draft a new release**:
   - Tag: `v0.1.1` (el mismo número, con `v` adelante).
   - Subí estos 3 archivos de `app/release/`: `Liquidacion-Setup.exe`, `Liquidacion-Setup.exe.blockmap` y `latest.yml`.
   - **Publish release** (no la marques como "pre-release": las apps no la ven).

En unas horas todas las apps abiertas la bajan solas. Si algo salió mal, borrá esa release y publicá otra con un número más alto (no se puede volver a una versión más baja).

Alternativa automática: con un token de GitHub (`export GH_TOKEN=...`, permiso "Contents: read and write" sobre `liquidacion-releases`), `npm run release:win` arma y sube todo como borrador; después solo apretás "Publish" en GitHub.

⚠ Quien tenga instalada una versión **anterior a la que trae actualizaciones** tiene que instalar la nueva a mano una vez. Desde ahí, se actualiza sola.

⚠ La nube se actualiza para todos al mismo tiempo, pero las apps no (alguna puede tardar días). Los cambios en la nube tienen que seguir funcionando con la versión anterior de la app.

## Pendiente

- **Cifrado del archivo de datos**: hoy lo protege la cuenta de Windows. Si la PC la usa más gente con el mismo usuario, conviene cifrarlo o activar BitLocker.
- **Firma del instalador**: sin un certificado de firma de código, Windows muestra "Editor desconocido" al instalar (las actualizaciones automáticas funcionan igual).
- **Pago de suscripciones**: la nube guarda el plan, pero todavía no hay forma de pagar ni de cambiarlo desde la app.
