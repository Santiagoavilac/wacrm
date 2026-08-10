# Auditoría CRM ALEGROSS — Base para Policy Engine de WhatsApp (SOLO LECTURA)

## Context
El usuario está diseñando un **Policy Engine** para WhatsApp Business y necesita un mapa exacto del estado actual **antes** de implementar controles. Esta auditoría es 100% solo-lectura: no se modificó código, DB ni configuración. Todo hallazgo cita archivo/función/tabla. Donde no hay evidencia se marca **NO ENCONTRADO**.

Base del análisis: código en `wacrm/src`, migraciones en `wacrm/supabase/migrations/001..028`. El proyecto es el template open-source **wacrm** (Next.js 16 + Supabase) personalizado. **No hay una consulta a la DB en vivo**; el esquema se deriva de las migraciones (autoritativas). Se puede verificar contra el proyecto Supabase real vía MCP si se desea.

> ⚠️ Este documento es un **informe de auditoría**, no un plan de implementación. No propone cambios (el usuario pidió explícitamente "no implementes cambios todavía").

---

## 1. ARQUITECTURA ACTUAL

- **Frontend**: Next.js 16 App Router + React 19, Tailwind v4, shadcn/base-ui. Rutas UI en `src/app/(dashboard)/*` (inbox, contacts, pipelines, broadcasts, automations, flows, dashboard, settings, notifications) y `src/app/(auth)/*` (login/signup/forgot). Componentes en `src/components/*`.
- **Backend**: API Routes de Next.js en `src/app/api/*` (serverless en Vercel). Lógica de dominio en `src/lib/*`.
- **Base de datos**: Supabase Postgres con RLS. Cliente RLS por-usuario `src/lib/supabase/server.ts` / `client.ts`; cliente **service-role** (bypass RLS) en `src/lib/flows/admin-client.ts` y `src/lib/automations/admin-client.ts`.
- **APIs**:
  - Internas (dashboard, cookie-auth): `src/app/api/whatsapp/*`, `src/app/api/account/*`, `src/app/api/automations/*`, `src/app/api/flows/*`.
  - Públicas v1 (API key + scopes): `src/app/api/v1/*` → `messages`, `broadcasts`, `contacts`, `conversations`, `conversations/[id]/messages`, `webhooks`, `me`.
- **Servicios externos**: Meta WhatsApp Cloud API (`src/lib/whatsapp/meta-api.ts`); Supabase (DB, Auth, Storage `flow-media`/`chat-media`/avatars, Realtime).
- **Webhooks**:
  - Entrante de Meta: `src/app/api/whatsapp/webhook/route.ts` (GET verify, POST receive).
  - Salientes propios (a suscriptores): `src/lib/webhooks/deliver.ts`, endpoints en `src/app/api/v1/webhooks/*`, firma HMAC `src/lib/webhooks/sign.ts`, SSRF guard `src/lib/webhooks/ssrf.ts`.
- **Cron jobs / queues**:
  - `src/app/api/automations/cron/route.ts` — drena `automation_pending_executions` (delays). Protegido por header `x-cron-secret` = `AUTOMATION_CRON_SECRET`.
  - `src/app/api/flows/cron/route.ts` — barrido de `flow_runs` vencidos (timeouts).
  - **No hay `vercel.json` con cron** → el disparo depende de un pinger externo. No hay cola durable para envíos; los broadcasts corren en `after()` inline.
- **Integraciones WhatsApp**: `src/lib/whatsapp/*` (meta-api, send-message, broadcast-core, template-*, phone-utils, encryption, webhook-signature).
- **Integraciones de IA**: **NO ENCONTRADO**. No hay dependencias ni imports de OpenAI/Anthropic/Gemini/LLM en `package.json` ni `src`. Los "bots" (`sender_type='bot'`) son los motores determinísticos de Automations/Flows, no IA generativa.

---

## 2. WHATSAPP — Todos los puntos de envío/recepción

**Enviar mensajes (texto/media):**
- `POST /api/whatsapp/send` → `src/app/api/whatsapp/send/route.ts` (dashboard).
- Núcleo compartido `sendMessageToConversation()` en `src/lib/whatsapp/send-message.ts`.
- `POST /api/v1/messages` → `src/app/api/v1/messages/route.ts` (API key).
- Motor Automations: `engineSendText()` en `src/lib/automations/meta-send.ts`.
- Motor Flows: `engineSendText()` / `engineSendMedia()` / `engineSendInteractiveButtons()` / `engineSendInteractiveList()` en `src/lib/flows/meta-send.ts`.
- Primitivas Meta: `sendTextMessage` / `sendMediaMessage` / `sendTemplateMessage` / `sendInteractiveButtons` / `sendInteractiveList` en `src/lib/whatsapp/meta-api.ts`.
- Reacciones: `POST /api/whatsapp/react` → `src/app/api/whatsapp/react/route.ts`.

**Enviar templates:**
- `sendTemplateMessage()` en `meta-api.ts` (builder en `src/lib/whatsapp/template-send-builder.ts`).
- Vía `sendMessageToConversation` (type='template'), broadcast routes, `engineSendTemplate` (automations).

**Responder mensajes:** mismo `sendMessageToConversation` con `replyToMessageId`; UI `src/components/inbox/message-composer.tsx`.

**Iniciar campañas / múltiples contactos:**
- `POST /api/whatsapp/broadcast` → `src/app/api/whatsapp/broadcast/route.ts` (loop de fan-out síncrono).
- `POST /api/v1/broadcasts` → `createBroadcast()` + `deliverBroadcast()` en `src/lib/whatsapp/broadcast-core.ts`.
- Orquestación UI: `createAndSendBroadcast()` en `src/hooks/use-broadcast-sending.ts` (batches de 10 + delay 1s, llama al endpoint /broadcast).
- Wizard: `src/components/broadcasts/step1..step4*.tsx`.

**Recibir webhooks / estados delivered/read/failed:**
- `POST /api/whatsapp/webhook` → `processWebhook` → `handleStatusUpdate()` (escalera de estados `RECIPIENT_STATUS_LADDER`, `isValidStatusTransition`).
- Firma verificada: `verifyMetaWebhookSignature` (`src/lib/whatsapp/webhook-signature.ts`).

**Conversaciones entrantes:** `processMessage()` en webhook → `findOrCreateContact` / `findOrCreateConversation` → dispatch a Flows (`dispatchInboundToFlows`) y Automations (`runAutomationsForTrigger`).

---

## 3. CONTACTOS Y CONSENTIMIENTO

Modelo `contacts` (migración 001, ampliado en 004/022): `id, user_id, account_id, phone, name, email, company, avatar_url, created_at, updated_at`. Custom fields libres en `custom_fields` + `contact_custom_values`.

Campos/lógica de consentimiento:
- opt-in / marketing opt-in → **NO ENCONTRADO**
- opt-out / unsubscribe → **NO ENCONTRADO**
- suppression list → **NO ENCONTRADO**
- consentimiento / fecha / fuente / evidencia → **NO ENCONTRADO**

La única noción de "categoría" es la de **templates** (`message_templates.category ∈ {Marketing, Utility, Authentication}`, migración 001 línea 215) — es la categoría del template ante Meta, **no** consentimiento del contacto. **No existe ninguna capa de consentimiento por contacto.**

---

## 4. LEADS

**No existe entidad "lead" como tal.** El equivalente comercial es el **pipeline de deals**:

- `pipelines` (001): `id, user_id, account_id, name`.
- `pipeline_stages` (001): `id, pipeline_id, name, position, color`. **Las etapas son texto libre definido por el usuario** — no hay enum de estados fijo.
- `deals` (001): `id, user_id, account_id, pipeline_id, stage_id, contact_id, conversation_id, title, value NUMERIC, currency, notes, expected_close_date, status ('active' default), created_at, updated_at`.
- Contacto asociado: `deals.contact_id`; conversación: `deals.conversation_id`.
- Notas: `deals.notes` + `contact_notes` (por contacto).
- Interacciones: `messages` / `conversations` (última actividad en `conversations.last_message_at`).
- Tags: `tags` + `contact_tags`.

**Ausentes (NO ENCONTRADO):** `score`, vendedor asignado a nivel de deal/lead (solo `conversations.assigned_agent_id`), "producto de interés" estructurado, "temperatura", cotizaciones y compras como entidades.

**Mapeo posible (conceptual, sin cambiar DB):**
- **Temperatura** → derivable de `pipeline_stages.position` o de un `custom_field`. Hoy debe inferirse; no hay campo nativo.
- **Pipeline propuesto (Nuevo/Frío/Interesado/Cotización pendiente/enviada/Seguimiento/Caliente/Cierre probable/Venta cerrada/Venta perdida)** → mapea 1:1 a `pipeline_stages` (crear stages con esos nombres) + `deals.status` para cerrada/perdida. No requiere columnas nuevas, solo convención de stages. Un `score`/`temperature` sí requeriría columna o custom field (fuera de alcance de esta auditoría).

---

## 5. HERRAMIENTAS DISPONIBLES PARA "IA" (motores Automations/Flows)

No hay IA generativa. Las "acciones ejecutables por un agente automático" son los **steps de Automations** (`src/lib/automations/engine.ts` / `validate.ts`) y los **nodes de Flows** (`src/lib/flows/types.ts` / `engine.ts`). Clasificación:

**A. SOLO LECTURA** — `condition` node (Flows, evalúa var/tag/contact_field). Consultas de productos/stock/precios → **NO ENCONTRADO** (no hay catálogo de productos en el esquema).

**B. ESCRITURA CRM:**
- `add_tag` (automations, engine.ts:395) / `set_tag` add|remove (flows).
- `assign_conversation` (automations, engine.ts:423) → set `conversations.assigned_agent_id`.
- `handoff` node (flows) → cambia estado/asignación de conversación.
- `collect_input` (flows) → guarda respuesta en `flow_runs.vars`.

**C. ACCIONES COMERCIALES:**
- `create_deal` (automations, engine.ts:499) → inserta `deals` con pipeline+stage. Cotización/descuento/seguimiento → **NO ENCONTRADO** como acciones.

**D. WHATSAPP:**
- `send_message` (automations, engine.ts:344) → texto.
- `send_template` (automations, engine.ts:360) → template.
- Flows: `send_message`, `send_buttons`, `send_list`, `send_media` (`src/lib/flows/types.ts` FlowNodeConfig).
- Marketing/utility/service diferenciados → **NO ENCONTRADO** (no se distingue categoría al enviar).

**E. ACCIONES CRÍTICAS:** envío masivo (broadcast) — no expuesto como step de motor, pero sí como endpoint. Modificar permisos / eliminar datos / saltarse controles → gobernados por RLS + `requireRole`, no por los motores.

Para cada tool — resumen:
| Tool | Archivo | Qué hace | Params | Quién ejecuta | Riesgo |
|---|---|---|---|---|---|
| send_message | automations/engine.ts:344 | texto WA | text | Motor (trigger webhook) | Alto (envío sin gate consent) |
| send_template | automations/engine.ts:360 | template WA | name, lang, params | Motor | Alto |
| add_tag / set_tag | engine.ts:395 / flows | etiqueta contacto | tag_id | Motor | Bajo |
| assign_conversation | engine.ts:423 | asigna agente | agent_id | Motor | Bajo |
| create_deal | engine.ts:499 | crea deal | pipeline_id, stage_id | Motor | Medio |
| send_buttons/list/media | flows/meta-send.ts | interactivos WA | body, buttons... | Motor Flows | Alto |

---

## 6. CAMPAÑAS MASIVAS

Dos rutas de envío masivo, **ambas sin cola durable ni rate-limit por-mensaje del lado servidor**:

- **Dashboard**: `use-broadcast-sending.ts` selecciona audiencia (`all` / `tags` / `custom_field` / `csv`, con `excludeTagIds`), inserta `broadcast_recipients`, y envía en **batches de 10 con `sleep(1000ms)`** (`SEND_BATCH_SIZE=10`, `SEND_BATCH_DELAY_MS=1000`) llamando a `/api/whatsapp/broadcast`. **El batching/rate-limit vive en el cliente**, no en el servidor.
- **Servidor** `/api/whatsapp/broadcast`: loop `for` **secuencial sin pausa** sobre todos los recipients (comentario en route.ts:76 lo admite: el rate-limit solo limita *cuántas veces se inicia*, no el fan-out).
- **API pública** `/api/v1/broadcasts`: `createBroadcast` (cap `MAX_RECIPIENTS=1000`) + `deliverBroadcast` en `after()`, loop secuencial.

Determinaciones:
- Selección destinatarios: por audiencia (tags/custom field/CSV/all) en cliente; por array `recipients` en API.
- ¿Simultáneos? No, secuenciales; el único throttle real es el `sleep` del cliente dashboard.
- Batching: **solo en cliente dashboard** (10/1s). API y `/api/whatsapp/broadcast` no batchean.
- Queue: **NO ENCONTRADO** (corre en `after()` con `maxDuration=60s`; sends grandes se cortan).
- Rate limiting: por-usuario al *iniciar* (`RATE_LIMITS.broadcast` en `src/lib/rate-limit.ts`), en memoria (no distribuido). No por-mensaje en servidor.
- Pausar / cancelar / kill switch: **NO ENCONTRADO**.
- Reintentos: solo variantes de teléfono (`phoneVariants`) ante "recipient not allowed"; no reintento por fallo transitorio.
- Anti-duplicados: `broadcast-core.ts` colapsa recipients que resuelven al mismo `contact_id` dentro de **una** request. No hay dedup entre campañas ni frequency cap.
- Failures: `broadcast_recipients.status='failed'` + `error_message`; contadores agregados por trigger DB (migraciones 003/005).
- Webhooks de estado: `handleStatusUpdate` matchea `broadcast_recipients.whatsapp_message_id` y avanza delivered/read; replies vía `flagBroadcastReplyIfAny`.

---

## 7. POLICY ENGINE (capa de validación pre-envío)

**No existe una capa central de autorización de mensajes.** Validaciones existentes hoy:

| Validación | ¿Existe? | Dónde |
|---|---|---|
| Permisos (rol) en envío | ❌ NO en send/broadcast/react; ✅ solo en account/apikey/settings | `requireRole` no se llama en whatsapp/send ni broadcast |
| opt-in / opt-out | ❌ NO ENCONTRADO | — |
| Categoría del mensaje (marketing/utility) | ❌ no se valida al enviar | — |
| Template existe/estado (Approved) | ⚠️ parcial | carga template row + `isMessageTemplate` guard, pero **no bloquea por `status != Approved`** al enviar |
| Frecuencia / frequency cap | ❌ NO ENCONTRADO | — |
| Destinatario (E.164 válido) | ✅ | `isValidE164` / `sanitizePhoneForMeta` (phone-utils) |
| Duplicados dentro de campaña | ✅ parcial | `broadcast-core.ts` dedup por contact_id |
| Roles/scopes (API pública) | ✅ | `requireApiKey(scope)` (`api-keys/scopes.ts`) |
| Contenido (caption ≤1024, tipo válido) | ✅ | `validateSendMessageParams` (send-message.ts) |
| Firma webhook entrante | ✅ | `verifyMetaWebhookSignature` |

Conclusión: hay **validación de forma** (teléfono, tipo, caption, scope de API key), pero **cero validación de política de negocio** (consentimiento, categoría, frecuencia, ventana 24h, estado de template).

---

## 8. RIESGOS — Bypass de autorización central

Cada camino IA/Vendedor/Admin → función de envío → Meta API **sin capa de policy**:

1. **Dashboard send sin gate de rol**: `POST /api/whatsapp/send` solo valida sesión + `account_id`; **NO llama `canSendMessages`/`requireRole`** → un miembro `viewer` (read-only) puede enviar. (send/route.ts, sin `requireRole`).
2. **Dashboard broadcast sin gate de rol**: `POST /api/whatsapp/broadcast` idem → viewer puede lanzar campañas.
3. **`/api/whatsapp/react` sin gate de rol** (mismo patrón).
4. **Motor Automations** `engineSendText/Template` (meta-send.ts) usa **service-role client** (bypass RLS) disparado por webhook entrante; no pasa por ninguna validación de consentimiento/categoría.
5. **Motor Flows** `engineSend*` (flows/meta-send.ts) idem, service-role, sin policy.
6. **API pública** `/api/v1/messages` y `/api/v1/broadcasts`: autorizan por **scope** de API key, independiente del rol del usuario que la creó; sin consentimiento ni frequency cap.
7. **`broadcast-core.deliverBroadcast`** corre en `after()` con service-role, sin kill switch: una vez iniciada, no se puede detener.

Todos escriben directo a `meta-api.ts` (`sendTextMessage`/`sendTemplateMessage`/…) → **no hay un único choke point** que un Policy Engine pudiera interceptar hoy. Existen **6 sitios de envío** que tendrían que enrutarse por la nueva capa.

---

## 9. DIAGRAMA DE FLUJO ACTUAL

```
                Cliente (WhatsApp del usuario final)
                          │  ▲
                          ▼  │
                   Meta WhatsApp Cloud API
                          │  ▲
        (webhook POST)    ▼  │   (sendText/Template/Media/Interactive)
        ┌─────────────────────────────────────────────┐
        │  Backend Next.js (Vercel, src/app/api)       │
        │                                              │
        │  IN:  /api/whatsapp/webhook  ──► processMessage
        │         ├─► Flows engine (flows/meta-send) ──┐
        │         └─► Automations engine (auto/meta-send)│ envían
        │                                              ││
        │  OUT: /api/whatsapp/send  ───► send-message ──┤
        │       /api/whatsapp/broadcast ──────────────┤► meta-api.ts ─► Meta
        │       /api/v1/messages    ───► send-message ─┤
        │       /api/v1/broadcasts  ───► broadcast-core┘
        └───────────────────┬──────────────────────────┘
                            │  (Supabase RLS + service-role)
                            ▼
                  Supabase Postgres (contacts, conversations,
                  messages, deals, broadcasts, flows, automations)
                            ▲
                            │
              CRM UI (dashboard) ◄──► IA(motores) / Vendedor / Admin
```
Nota: **no hay ningún recuadro "Policy Engine"** entre el backend y `meta-api.ts`.

---

## 10. GAP ANALYSIS

| Capacidad | Estado | Evidencia |
|---|---|---|
| Clasificación de leads (temperatura/score) | PARCIAL | `pipeline_stages` (texto libre); sin score/temperature nativos |
| opt-in | NO EXISTE | NO ENCONTRADO en `contacts`/migraciones |
| opt-out | NO EXISTE | NO ENCONTRADO |
| suppression list | NO EXISTE | NO ENCONTRADO |
| marketing (categoría en envío) | NO EXISTE | solo `message_templates.category`, no se valida al enviar |
| utility (categoría en envío) | NO EXISTE | idem |
| service / ventana 24h | NO EXISTE | NO ENCONTRADO |
| templates (gestión) | EXISTE | `message_templates`, `/api/whatsapp/templates/*`, sync Meta |
| estado template bloquea envío | PARCIAL | se carga row + guard, no bloquea por `status` |
| batching | PARCIAL | solo cliente dashboard (10/1s); servidor/API no |
| kill switch | NO EXISTE | NO ENCONTRADO |
| frequency cap | NO EXISTE | NO ENCONTRADO |
| auditoría | PARCIAL | `messages.sender_type`, `broadcast_recipients`, `flow_run_events`, `automation` logs; sin log central de "intento de envío + decisión" |
| Policy Engine | NO EXISTE | sin choke point; 6 rutas de envío directas a `meta-api.ts` |
| permisos de tools de IA | PARCIAL | motores corren con service-role; scopes solo en API pública |
| aprobación humana (envíos) | NO EXISTE | NO ENCONTRADO |
| anti-duplicados | PARCIAL | dedup por `contact_id` dentro de una campaña (`broadcast-core.ts`) |
| monitoreo de campañas | PARCIAL | polling UI `broadcasts/page.tsx` + contadores por trigger; sin alertas/kill |
| gate de rol en envío WA | NO EXISTE | send/broadcast/react sin `requireRole` |

---

## Verificación / Próximos pasos sugeridos (sin ejecutar)
- Confirmar esquema en vivo con Supabase MCP (`list_tables`) por si hay columnas añadidas fuera de migraciones.
- Revisar migraciones 006 (automations), 010 (flows), 017 (account_sharing/roles), 026 (api_keys), 028 (webhook_endpoints) si se requiere el detalle de columnas de esas tablas (no incluidas aquí en su totalidad).
- El diseño del Policy Engine debería introducir **un único choke point** delante de `src/lib/whatsapp/meta-api.ts` por el que pasen las 6 rutas de envío identificadas en §8.

**No se realizaron cambios. Auditoría solo-lectura completa.**
