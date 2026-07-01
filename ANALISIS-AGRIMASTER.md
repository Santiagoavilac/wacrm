# Análisis Técnico: wacrm para Agrimaster SRL

> Generado: 2026-07-01  
> Modo: Solo lectura — ningún archivo fue modificado  
> Contexto: Evaluación de viabilidad para piloto CRM WhatsApp en Bolivia

---

## A. Resumen Ejecutivo

**wacrm es un CRM open source moderno, bien construido y diseñado explícitamente para correr en Vercel.** Trae prácticamente todo lo que Agrimaster necesita en Fase 1 y 2: inbox compartido de WhatsApp para varios agentes, base de contactos, importación CSV, etiquetas, campos personalizados, plantillas de WhatsApp aprobadas por Meta, pipelines de ventas y broadcasts básicos.

**La conexión con WhatsApp Cloud API oficial de Meta ya está implementada** y el código menciona Vercel por nombre en varios comentarios clave (incluyendo el uso de `after()` de Next.js para garantizar que los mensajes entrantes no se pierdan en serverless).

**La principal limitación** es que el CSV import no soporta columnas de custom fields directamente. Si Agrimaster quiere traer columnas como "zona" o "rubro" desde Excel, habrá que hacer un pequeño desarrollo. El resto de los módulos requeridos están listos.

**Recomendación rápida**: Vercel + Supabase Cloud es el camino correcto para el piloto. El proyecto está preparado para eso. El riesgo mayor no es técnico sino operativo: hay que configurar correctamente Supabase Auth (URLs), Meta (webhook), y las 28 migraciones antes de mostrarle algo al cliente.

---

## B. Lectura Técnica del Proyecto

### Stack

- **Next.js 16.2.6** (App Router, React 19), TypeScript 6
- **Supabase** (Postgres + Auth + Realtime + Storage)
- **Tailwind CSS 4** + shadcn/ui
- **Sin Docker, sin Redis, sin workers externos**

### Módulos presentes

| Módulo | Estado | Notas |
|--------|--------|-------|
| Inbox | ✅ Completo | Conversaciones, mensajes, asignación de agente, status, notas, voz, media |
| Contactos | ✅ Completo | CRUD, etiquetas, notas, campos custom, deduplicación por teléfono |
| Importación CSV | ✅ Presente | Columnas: `phone`, `name`, `email`, `company`, `tags`. Custom fields NO importables por CSV |
| Plantillas WhatsApp | ✅ Completo | Sync con Meta API, submit para aprobación, categorías Marketing/Utility/Auth |
| Broadcasts | ✅ Completo | Audiencia por tags/filtros, personalización por variable, tracking sent/delivered/read/replied |
| Pipelines | ✅ Completo | Kanban, stages configurables, deals vinculados a conversaciones |
| Automatizaciones | ✅ Completo | Motor visual no-code. Triggers, condiciones, wait steps. Requiere cron externo para steps con espera |
| Flows (bot visual) | ✅ Presente | Builder visual de árboles de respuesta interactiva. Más avanzado / beta |
| Equipos / Roles | ✅ Completo | owner / admin / agent / viewer. Multi-usuario en el mismo número desde migración 017 |
| Dashboard | ✅ Presente | Métricas de volumen, tiempos de respuesta, pipeline value, activity feed |
| API Pública REST | ✅ Presente | `/api/v1` con API keys revocables y scopes. Docs en `docs/public-api.md` |
| Webhooks salientes | ✅ Presente | Fan-out de eventos a endpoints externos del cliente |
| WhatsApp Cloud API | ✅ Completo | Conexión oficial Meta, verificación HMAC, encrypt/decrypt de tokens (AES-256-GCM) |
| Supabase | ✅ Completo | 28 migraciones, RLS en todas las tablas, Realtime habilitado en messages/conversations |

### Versión del proyecto

`v0.4.0`, 28 migraciones numeradas, con `CHANGELOG.md`. No es un proyecto abandonado — el último PR (326) fue fusionado recientemente con la API pública.

---

## C. Viabilidad de Vercel

### Veredicto: Sí, está diseñado para Vercel. Con matices importantes.

El proyecto menciona Vercel **por nombre en el código fuente** en puntos críticos:

```
// This MUST use `after()` rather than a detached promise: on serverless
// platforms (we run on Vercel) the function can be frozen or terminated...
// (see issue #301)
```

El webhook usa `next/server`'s `after()` (Next.js 15+) para garantizar que el procesamiento de mensajes entrantes termine aunque Vercel congele la función después de enviar la respuesta 200 a Meta. Esto es la forma correcta de hacer este trabajo en serverless.

### Compatibilidad detallada

| Característica | Compatibilidad | Detalle |
|---|---|---|
| WebSockets (Realtime) | ✅ Compatible | El realtime va por Supabase. El cliente conecta directo a Supabase, no al servidor Next.js. Vercel no mantiene ningún socket. |
| Cron / automations | ⚠️ Requiere setup | Los endpoints `/api/automations/cron` y `/api/flows/cron` son GET simples. Se invocan con Vercel Cron (Pro+) o pinger externo. Si no se usan automatizaciones con `wait`, el cron no es necesario. |
| Procesos largos | ✅ Manejado | El webhook tiene `export const maxDuration = 60`. Vercel Hobby soporta 60s. Pro soporta 300s. Para el piloto, 60s es suficiente. |
| Workers persistentes | ✅ No hay | No hay workers background, no hay Redis, no hay queues propias. |
| Filesystem local | ✅ No usa | Media de WhatsApp se proxea via `/api/whatsapp/media/[mediaId]`. Storage de avatares va a Supabase Storage. |
| Jobs en background | ⚠️ El `after()` es suficiente | El procesamiento del webhook corre dentro del `maxDuration = 60`. No se requiere infraestructura adicional. |
| Dependencias de servidor permanente | ✅ No hay | Todo stateless. Base de datos en Supabase. |

### Lo que Vercel NO puede hacer (y cómo se maneja)

- **Cron automático**: Vercel Cron está en plan Pro ($20/mes). Alternativa gratuita: un pinger externo (cron-job.org) que llame al endpoint cada X minutos. Para el piloto, si no se usan flows ni automations con espera, no se necesita.
- **Broadcast masivo**: El hook de broadcast dispara mensajes uno a uno desde el cliente. Para volúmenes grandes necesitaría un endpoint backend que itere — para un piloto pequeño funciona.

---

## D. Checklist de Variables de Entorno

### Obligatorias (la app no arranca sin estas)

```bash
# Supabase — pública (pueden estar en el frontend)
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJh...

# Supabase — PRIVADA, nunca exponer al cliente
SUPABASE_SERVICE_ROLE_KEY=eyJh...

# Encriptación de tokens de WhatsApp (AES-256-GCM)
# Generar con: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
ENCRYPTION_KEY=64-char-hex-string

# Meta — verifica la firma HMAC de cada POST del webhook
META_APP_SECRET=your-meta-app-secret
```

### Recomendadas

```bash
# URL canónica del deploy (sin trailing slash)
NEXT_PUBLIC_SITE_URL=https://tu-app.vercel.app
```

### Opcionales (solo si se usa la feature)

```bash
# Automatizaciones con pasos de espera y/o flows con timeout
AUTOMATION_CRON_SECRET=string-aleatorio-largo

# Plantillas con header de imagen
META_APP_ID=tu-meta-app-id

# Solo para CI / desarrollo local — NO usar en producción
WHATSAPP_TEMPLATES_DRY_RUN=true
```

### Resumen por categoría

| Categoría | Variables |
|-----------|-----------|
| Supabase públicas | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Supabase privada | `SUPABASE_SERVICE_ROLE_KEY` |
| Meta | `META_APP_SECRET` (obligatoria), `META_APP_ID` (opcional) |
| URL del sitio | `NEXT_PUBLIC_SITE_URL` |
| Seguridad / Encriptación | `ENCRYPTION_KEY` |
| Cron (solo si se usan automations) | `AUTOMATION_CRON_SECRET` |

---

## E. Checklist de Supabase

- [ ] Crear proyecto en Supabase Cloud (región recomendada: São Paulo — la más cercana a Bolivia)
- [ ] Copiar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` desde Project Settings → API
- [ ] Copiar `SUPABASE_SERVICE_ROLE_KEY` (Service Role, no anon) — solo va en variables de entorno del servidor
- [ ] Ejecutar las 28 migraciones en orden en el SQL Editor de Supabase:
  - `001_initial_schema.sql` → `002` → ... → `028_webhook_endpoints.sql`
  - Son idempotentes, se pueden re-ejecutar sin problema
- [ ] **Configurar Supabase Auth → URL Configuration** (esto es CRÍTICO):
  - `Site URL`: `https://tu-app.vercel.app`
  - `Redirect URLs`: agregar `https://tu-app.vercel.app/**` y `https://tu-app.vercel.app/auth/callback`
  - ⚠️ Si se deja `Site URL` como `http://localhost:3000`, el login en producción redirigirá al navegador del usuario a localhost y nadie podrá entrar
- [ ] Verificar que Realtime esté habilitado para las tablas `messages` y `conversations` (la migración 001 lo hace automáticamente — confirmar en Supabase → Database → Replication)
- [ ] Verificar que RLS esté activado en todas las tablas (las migraciones lo configuran — confirmar en Table Editor que cada tabla muestre "RLS enabled")
- [ ] Configurar Supabase Auth → Email si se quiere permitir signup libre, o restringir a solo invitaciones

---

## F. Checklist de Meta

- [ ] Tener cuenta en **Meta for Developers** (`developers.facebook.com`)
- [ ] Crear una **Meta App** (tipo Business)
- [ ] Agregar el producto **WhatsApp** a la app
- [ ] Tener un **WhatsApp Business Account (WABA)**
- [ ] Registrar un **número nuevo de teléfono** (no puede ser un número que ya use WhatsApp personal o Business normal)
- [ ] Copiar el **Phone Number ID** → desde WhatsApp → API Setup en el dashboard de Meta
- [ ] Copiar el **WABA ID** → desde WhatsApp → API Setup
- [ ] Generar un **Access Token permanente** (usar System User Token para producción — no caduca)
- [ ] Copiar el **App Secret** desde App Settings → Basic → App Secret → pegarlo como `META_APP_SECRET`
- [ ] Configurar el **Webhook** en Meta Developer Console:
  - URL del webhook: `https://tu-app.vercel.app/api/whatsapp/webhook`
  - Verify Token: el string que se configurará también en el CRM (Settings → WhatsApp → Verify Token)
  - Webhook fields a suscribir: `messages` (obligatorio), `message_template_status_update` (para aprobación de plantillas)
- [ ] Dentro del CRM → Settings → WhatsApp: completar Phone Number ID, WABA ID, Access Token y Verify Token
- [ ] Hacer clic en "Verify & Connect" para confirmar la conexión con Meta
- [ ] Para plantillas con imagen: también copiar `META_APP_ID`

---

## G. Riesgos Técnicos

### Riesgo 1 — Supabase Site URL mal configurada → Login rompe en producción
**Severidad: Alta.**

Si el `Site URL` en Supabase Auth queda en `http://localhost:3000`, el login redirige al navegador del usuario a `localhost:3000/auth/callback` en lugar de a la app real. El usuario queda bloqueado y la sesión no se establece. Esto pasa con frecuencia cuando se hace deploy sin actualizar Supabase.

**Mitigación**: Incluirlo en el checklist obligatorio antes de la demo. Es un cambio de un campo en el dashboard de Supabase.

---

### Riesgo 2 — Migraciones fuera de orden
**Severidad: Media.**

Las 28 migraciones deben ejecutarse en orden. Tienen dependencias entre sí (ej: la 017 agrega `account_id` a tablas que la 006 creó). Un error al ejecutarlas puede dejar la base de datos en estado inconsistente.

**Mitigación**: Ejecutar una por una, en orden numérico, verificando que cada una finalice sin errores antes de continuar.

---

### Riesgo 3 — `maxDuration = 60` en el webhook
**Severidad: Baja para piloto, media para producción.**

El webhook tiene 60 segundos para procesar mensajes entrantes. En Vercel Hobby este es el límite. Mensajes con media pesada (videos largos) podrían timeout.

**Mitigación**: Para el piloto es suficiente. En producción, escalar a Vercel Pro permite `maxDuration = 300`.

---

### Riesgo 4 — CSV import no soporta campos personalizados
**Severidad: Media para Agrimaster.**

El import solo acepta columnas `phone, name, email, company, tags`. Los campos de Agrimaster (zona, rubro, etc.) tendrían que cargarse manualmente contacto por contacto, o se necesita un desarrollo.

**Mitigación**: Es un desarrollo acotado — extender `parseContactCsv` y el modal para leer columnas custom. No es bloqueante para el piloto si se acepta una importación básica primero.

---

### Riesgo 5 — Access Token de Meta caduca
**Severidad: Alta en producción.**

Los tokens temporales de Meta caducan en 24 horas. Si el token vence, el CRM deja de poder enviar mensajes.

**Mitigación**: Usar **System User Token** desde el inicio en producción. No caduca. El CRM ya lo soporta — es solo el valor que se pega en el campo Access Token.

---

### Riesgo 6 — Cron de automations / flows
**Severidad: Baja si no se usan automatizaciones.**

Si se activan automatizaciones con pasos de espera (`Wait`) o flows interactivos, se necesita el cron. Sin pinger externo, los wait steps quedan colgados indefinidamente.

**Mitigación**: Para Fase 1, no activar automatizaciones. Si se necesita más adelante, usar cron-job.org (gratuito) para invocar el endpoint cada 5 minutos.

---

### Riesgo 7 — Un solo número de WhatsApp por account
**Severidad: Informativa.**

La migración 017 establece `UNIQUE(account_id)` en `whatsapp_config`. Una cuenta solo puede tener un número registrado. Si Agrimaster tiene múltiples números hoy, necesitarán un número nuevo oficial para el CRM.

---

## H. Riesgos Comerciales para el Cliente

1. **El cliente espera funcionalidad de WhatsApp normal**: La API Cloud oficial de Meta tiene restricciones. Solo se pueden iniciar conversaciones con plantillas aprobadas (utility/marketing). El chat libre solo es posible si el cliente responde primero (ventana de 24 horas). Esto es una realidad del negocio de Meta, no del CRM.

2. **Aprobación de plantillas puede demorar**: Meta tiene un proceso de revisión. Una plantilla de utilidad puede aprobarse en horas; una de marketing puede tardar días o rechazarse. No se le debe prometer a Agrimaster que las plantillas estarán listas el primer día.

3. **El número debe ser nuevo**: Para usar el CRM, el número de WhatsApp debe registrarse en la API Cloud. No pueden usar el número de WhatsApp personal o de la app Business normal que ya tienen. Esto puede generar fricción operativa.

4. **Curva de aprendizaje del equipo**: El CRM está en inglés. Para un equipo comercial en Bolivia sin experiencia con herramientas SaaS, puede ser un obstáculo. No hay versión en español incluida.

5. **Open source = sin soporte oficial**: Si algo falla en producción, el soporte es la comunidad de GitHub y el código fuente. No hay SLA ni número de teléfono. El servicio de implementación (nosotros) es el soporte de facto.

6. **Dependencia de Supabase y Meta**: Si Supabase tiene un outage o Meta depreca algún endpoint, el sistema puede verse afectado. Son plataformas muy estables pero sin garantía del 100%.

---

## I. Qué Probar Primero (Demo Técnica)

Orden recomendado de validación **antes de mostrarle cualquier cosa al cliente**:

1. Deploy de base en Vercel con Supabase Cloud vacío + migraciones ejecutadas. Confirmar que el login funciona sin redirigir a localhost.

2. Crear cuenta de admin, invitar un segundo usuario como `agent`, verificar que ambos pueden ver el inbox y contactos del mismo account.

3. Configurar WhatsApp con el número de prueba que Meta provee gratuitamente en el dashboard de desarrolladores.

4. Verificar el webhook: configurarlo en Meta Developer Console → Webhooks, trigger de verificación GET → confirmar que el CRM responde con el challenge.

5. Enviar un mensaje de prueba desde el número de test de Meta hacia un número real propio. Confirmar que aparece en el inbox del CRM con el contacto creado automáticamente.

6. Responder desde el CRM al mensaje de prueba. Confirmar que llega al teléfono.

7. Importar un CSV pequeño (10 contactos) con columnas `phone, name, company, tags`. Confirmar que importa sin errores y deduplica correctamente.

8. Crear un campo personalizado en Settings → Custom Fields (ej: "Zona"). Confirmar que aparece en el perfil del contacto y se puede editar.

9. Crear una plantilla tipo Utility, sincronizarla con Meta (requiere WABA real, no sandbox). Confirmar que aparece con status `Pending` o `Approved`.

10. Crear y enviar un broadcast pequeño (3 contactos) usando una plantilla aprobada. Confirmar tracking de enviado/entregado.

---

## J. Recomendación Final

### Para el piloto: usar este CRM como base, en Vercel + Supabase Cloud

**Razones:**

- Está diseñado específicamente para este stack. No es adaptar algo que nació para otro entorno.
- Los módulos que Agrimaster necesita en Fase 1 y 2 ya existen y funcionan.
- El código es limpio, tiene tests, tiene seguridad seria (RLS, HMAC, AES-256-GCM).
- Costo del piloto: ~$0 en Vercel (Hobby) + $0 en Supabase (Free tier hasta 500MB) + $0 en el CRM (MIT). El único costo es tiempo de implementación.

### Comparativa de opciones

| Opción | Veredicto |
|--------|-----------|
| wacrm (este) | ✅ Recomendado para piloto. Código propio, sin costos de licencia, adaptable. |
| Chatwoot | Requiere VPS / Docker. Más maduro pero más complejo de desplegar. Para producción con volumen alto es buena opción. Para piloto low-cost, más caro operativamente. |
| Kommo | SaaS propietario. No se puede hospedar en Supabase. Costo por usuario/mes. No da acceso al código. |
| Construir propio | No todavía. El 80% de lo que Agrimaster necesita ya está hecho aquí. Construir desde cero tiene un costo 10x mayor para llegar al mismo punto. |

**Para producción a largo plazo**: Si el piloto funciona y Agrimaster crece a decenas de agentes y miles de contactos, evaluar migrar a VPS + Docker para mayor control de latencia, recursos y costos predecibles. Pero eso no es una decisión de hoy.

---

## K. Próximos Pasos (sin tocar código)

1. [ ] Crear cuenta en Supabase Cloud → nuevo proyecto → copiar las 3 keys (URL, anon, service role)
2. [ ] Crear cuenta en Vercel → conectar el repo de GitHub → configurar las variables de entorno del checklist D
3. [ ] Ejecutar las 28 migraciones en Supabase SQL Editor, en orden numérico
4. [ ] Actualizar Supabase Auth → URL Configuration con la URL de Vercel (crítico antes de probar login)
5. [ ] Hacer primer deploy → abrir la URL → confirmar que se muestra la pantalla de login
6. [ ] Crear cuenta admin en la app (primer signup)
7. [ ] Configurar Meta Developer: crear App, agregar WhatsApp, obtener número de test y tokens
8. [ ] Configurar el webhook en Meta apuntando a `https://tu-app.vercel.app/api/whatsapp/webhook`
9. [ ] Completar Settings → WhatsApp en el CRM con las credenciales de Meta
10. [ ] Ejecutar los 10 pasos de validación del punto I antes de mostrarle cualquier cosa al cliente
11. [ ] Preparar CSV de prueba de Agrimaster con columnas `phone, name, company, tags` (subconjunto del Excel del cliente)
12. [ ] Definir los campos personalizados necesarios para Agrimaster (zona, rubro, tipo de cliente, etc.) → crearlos en Settings → Custom Fields
13. [ ] Hacer demo técnica interna (sin el cliente) validando el flujo completo end-to-end
14. [ ] Solo después: agendar demo con Agrimaster

---

## Notas adicionales sobre campos para Agrimaster

Los siguientes campos pueden crearse como **Custom Fields** en Settings → Custom Fields, sin modificar código:

| Campo | Tipo sugerido | Notas |
|-------|--------------|-------|
| Zona | text o select | Ej: Santa Cruz, Beni, La Paz |
| Rubro | text o select | Ej: Ganadero, Agrícola, Mixto |
| Tipo de cliente | select | Ej: Productor, Distribuidor, Proveedor |
| Vendedor responsable | text | O usar el campo `assigned_agent_id` del inbox |
| Producto de interés | text | Descripción libre o lista |
| Consentimiento WhatsApp | select | Sí / No / Pendiente |
| Observaciones comerciales | text | Campo de texto largo |

**Lo que NO puede hacerse sin desarrollo**: importar estos campos desde el Excel original via CSV. El import nativo solo acepta `phone, name, email, company, tags`. Para los campos custom se necesitaría extender el parser CSV — es un desarrollo pequeño y acotado.

**Fecha de último contacto**: este dato puede derivarse de `last_message_at` en la tabla `conversations`, que se actualiza automáticamente con cada mensaje. No requiere un campo custom dedicado.
