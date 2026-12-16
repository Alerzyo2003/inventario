# Inventario Clínica Dignidad

Aplicación interna de inventario construida con Next.js App Router, TypeScript y Supabase.

## Funciones incluidas

- Inicio de sesión con correo y contraseña (Supabase Auth).
- Perfiles `admin` y `worker`.
- Trabajadores: pueden consultar insumos, registrar retiros rápidos y devolver total o parcialmente insumos retirados que no utilizaron.
- Administración: puede crear y **editar** insumos, ingresar/reposicionar stock, **ajustar el inventario** contra el conteo físico y **desactivar/reactivar** insumos sin perder su historial.
- **Retiro de varios insumos con una sola verificación biométrica**: se arma el retiro completo en un carro y se confirma una vez.
- **Lote y fecha de vencimiento** por insumo, con alertas de lo que vence dentro de 60 días.
- **Código de barras, proveedor, ubicación y costo unitario** por insumo. El buscador acepta lector de códigos: escanear + Enter agrega el insumo al retiro.
- **Exportación a CSV** (compatible con Excel) del inventario y del historial, y generación de **lista de compra** con la cantidad sugerida de lo que está bajo el mínimo.
- Filtros rápidos por stock bajo, sin stock, por vencer e inactivos; filtro por categoría y ordenamiento por stock, categoría o vencimiento.
- Catálogo de categorías compartido, para evitar duplicados por tipeo ("Odontología" vs "odontologia").
- Historial de movimientos con responsable, fecha, tipo, cantidad, saldo posterior y vínculo entre devolución y retiro original.
- Panel de administración en `/usuarios` para crear cuentas individuales de trabajadores y revisar el personal con acceso.
- Aplicación web instalable (PWA): puede agregarse a la pantalla de inicio del teléfono.
- Una sola credencial biométrica activa por cuenta: cada trabajador puede vincular un único teléfono a la vez.
- Administración puede revocar el teléfono vinculado desde `/usuarios`; al revocarlo, el teléfono anterior deja de autorizar retiros y el trabajador puede registrar uno nuevo.
- Las revocaciones quedan registradas en `webauthn_credential_audit` con el administrador responsable.
- Cada retiro exige verificación local del teléfono (`userVerification: required`) y validación criptográfica en el servidor.
- El RPC de retiro biométrico solo queda disponible para `service_role`; se revoca el RPC directo anterior.
- Alertas visuales cuando `stock <= minimum_stock` y cuando un lote está próximo a vencer o vencido.
- Tablas legibles en celular: en pantallas angostas cada fila se muestra como tarjeta.
- Registro transaccional de retiros, ingresos, devoluciones y ajustes con bloqueo de fila en PostgreSQL. Un retiro de varios insumos es atómico: si falta stock de uno, no se descuenta ninguno. Las devoluciones parciales no pueden superar lo retirado menos lo ya devuelto.
- Row Level Security (RLS) en todas las tablas expuestas.
- El historial no permite editar ni eliminar movimientos desde la aplicación.

## 1. Requisitos

- Node.js 20.9 o superior.
- npm.
- Un proyecto de Supabase.

## 2. Preparar Supabase

1. Crea un proyecto en [Supabase](https://supabase.com/).
2. Abre **SQL Editor** dentro del proyecto.
3. Copia y ejecuta el contenido completo de `supabase/migrations/0001_setup.sql`.
4. Ve a **Project Settings → API** (o el diálogo **Connect**) y copia la Project URL y la Publishable key.
5. En Supabase Auth, desactiva el registro público de usuarios. El equipo no se registra por su cuenta: administración crea las cuentas desde el panel `/usuarios`.
6. El trigger SQL crea automáticamente un perfil `worker` para cada usuario nuevo.
7. Ejecuta las migraciones restantes **en orden numérico**, una sola vez cada una:

   | Archivo | Qué hace |
   |---|---|
   | `supabase/migrations/0002_webauthn.sql` | Credenciales y challenges WebAuthn. |
   | `supabase/migrations/0003_webauthn_single_device.sql` | Un solo teléfono por cuenta y auditoría de revocaciones. |
   | `supabase/migrations/0004_retiros_devoluciones.sql` | Tipo de movimiento `devolucion` y RPC `register_stock_return_biometric`. |
   | `supabase/migrations/0005_gestion_inventario.sql` | Lote y vencimiento, código de barras, proveedor, ubicación y costo; movimiento `ajuste`; retiro de varios insumos de una vez; cálculo de pendientes y del resumen en la base de datos. |
   | `supabase/migrations/0006_operadores_pin.sql` | Operadores con PIN cifrado en reemplazo de la huella; `operator_id` en cada movimiento. |

   Las migraciones son idempotentes: volver a ejecutarlas no borra datos ni rompe nada.

### Designar el primer administrador

Después de crear el usuario que será administrador, ejecuta en SQL Editor:

```sql
update public.profiles
set role = 'admin', full_name = 'Nombre del administrador'
where id = (
  select id from auth.users
  where email = 'correo-del-administrador@dominio.cl'
);
```

Reemplaza el correo y el nombre por los datos reales. Los demás usuarios quedan como `worker` de forma predeterminada.

### Agregar o modificar usuarios

Una vez que el primer administrador esté configurado y la clave secreta esté agregada al servidor, entra a `/usuarios` y crea cada cuenta con nombre, correo y contraseña inicial. Las cuentas se confirman automáticamente y quedan con rol `worker`. Los trabajadores ingresan en `/login` desde sus teléfonos con ese correo y contraseña.

Para modificar manualmente el nombre o el rol desde SQL Editor, puedes usar:

```sql
update public.profiles
set full_name = 'Nombre Apellido', role = 'worker'
where id = (
  select id from auth.users where email = 'trabajador@dominio.cl'
);
```

La clave secreta nunca se entrega a trabajadores ni se pone en variables `NEXT_PUBLIC_*`.

## Gestión de un solo teléfono por trabajador

Cada cuenta admite una sola credencial WebAuthn activa. Si el trabajador cambia de teléfono, un administrador entra a `/usuarios`, busca su cuenta y pulsa **Quitar teléfono**. La revocación invalida de inmediato la credencial anterior y queda anotada en `webauthn_credential_audit`. Luego el trabajador inicia sesión en el nuevo teléfono y vuelve a vincular su biometría desde Seguridad biométrica.

Nota: algunos gestores de passkeys de Android sincronizan una misma credencial entre dispositivos. La aplicación limita a una credencial registrada por cuenta, pero no puede garantizar que una passkey sincronizada exista físicamente en un solo teléfono. Para una política estricta de dispositivo único se necesita una credencial no sincronizable compatible con el teléfono.

## 3. Configurar Next.js

En la carpeta del proyecto, crea `.env.local` a partir de `.env.example`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://TU-PROYECTO.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_TU_CLAVE_PUBLICA
SUPABASE_SECRET_KEY=sb_secret_TU_CLAVE_SECRETA
```

Usa la Project URL y Publishable key reales de tu proyecto Supabase. La `SUPABASE_SECRET_KEY` se obtiene en Supabase → Project Settings → API Keys y solo se utiliza en el servidor para crear cuentas. También se acepta el nombre antiguo `SUPABASE_SERVICE_ROLE_KEY` para proyectos que todavía usan la clave legacy. **Nunca** la cambies por una variable `NEXT_PUBLIC_` ni la compartas con trabajadores.

Instala dependencias e inicia el servidor:

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## 4. Estructura

```text
inventario-clinica-dignidad/
├── app/
│   ├── (dashboard)/
│   │   ├── historial/page.tsx
│   │   ├── inventario/page.tsx
│   │   ├── usuarios/page.tsx
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── api/admin/users/route.ts
│   ├── api/admin/webauthn/credentials/route.ts
│   ├── api/withdrawals/route.ts
│   ├── api/returns/route.ts
│   └── api/webauthn/
│       ├── credentials/route.ts
│       ├── register/options/route.ts
│       ├── register/verify/route.ts
│       └── authentication/options/route.ts
│   ├── login/page.tsx
│   ├── apple-icon.png
│   ├── manifest.ts
│   ├── globals.css
│   └── layout.tsx
├── components/
│   ├── app-shell.tsx
│   ├── dashboard-client.tsx
│   ├── history-client.tsx
│   ├── inventory-client.tsx
│   ├── login-form.tsx
│   ├── passkey-manager.tsx
│   └── users-client.tsx
├── lib/webauthn/server.ts
├── lib/supabase/
│   ├── admin.ts
│   ├── client.ts
│   ├── proxy.ts
│   └── server.ts
├── public/icon-192.png
├── public/icon-512.png
├── scripts/setup-lan-https.ps1
├── scripts/add-host-entry.ps1
├── supabase/setup.sql
├── supabase/webauthn-migration.sql
├── supabase/webauthn-single-device-migration.sql
├── supabase/quick-withdrawals-returns-migration.sql
├── proxy.ts
├── .env.example
└── package.json
```


## 4.1 Uso local en teléfonos con WebAuthn (HTTPS + red Wi-Fi)

La confirmación biométrica de WebAuthn **no funciona desde una dirección HTTP con IP privada** como `http://192.168.100.53:3000`. Para usarla por LAN, cada teléfono debe abrir el sitio con un nombre de dominio local sobre HTTPS y confiar en la autoridad certificadora de desarrollo. Next.js permite usar certificados propios en `next dev`; `mkcert` crea una CA local y un certificado para el nombre local. Esta configuración es solo para desarrollo/red interna, no para producción.

### A. Fijar IP y crear nombre local en el router

1. Reserva en el router la IP `192.168.100.53` para el computador que ejecuta Next.js (reserva DHCP). Esta IP corresponde a la dirección usada en los registros de desarrollo compartidos; confirma que sea la IPv4 del computador servidor con `ipconfig`. Si es distinta, usa la IP real en los siguientes pasos.
2. En el router, crea un registro DNS local / host override:
   - Nombre: `inventario.clinicadignidad.test`
   - Dirección: `192.168.100.53`
3. Si el router no permite DNS local, usa un servidor DNS local (por ejemplo, Technitium DNS o Pi-hole) y configura el DHCP del router para entregar ese DNS a los teléfonos.
4. En el computador servidor, abre PowerShell como Administrador y ejecuta una vez:

```powershell
.\scripts\add-host-entry.ps1
```

Este último paso agrega el nombre al archivo `hosts` de Windows. Si la IP es distinta, ejecuta `.\scripts\add-host-entry.ps1 -ServerIp "IP_REAL"` y `.\scripts\setup-lan-https.ps1 -LanIp "IP_REAL"`, usa esa dirección en el DNS local del router y también cambia la IP dentro de `allowedDevOrigins` en `next.config.ts`.

### B. Instalar mkcert y generar HTTPS

En PowerShell:

```powershell
winget install -e --id FiloSottile.mkcert
```

Cierra y vuelve a abrir PowerShell si `mkcert` no aparece en PATH. Desde la carpeta raíz del proyecto, ejecuta:

```powershell
.\scripts\setup-lan-https.ps1
```

El script crea:

- `certs/inventario.pem`: certificado del sitio.
- `certs/inventario-key.pem`: clave privada del sitio.
- `certs/rootCA.crt`: certificado público de la CA local para instalar en los móviles.

`mkcert -install` instala la CA en Windows. En teléfonos Android, copia solamente `certs/rootCA.crt` al equipo y ve a **Ajustes → Seguridad y privacidad → Más ajustes de seguridad → Instalar certificado → Certificado de CA** (los nombres cambian según fabricante/versión). Después habilita la confianza del certificado si Android lo solicita y reinicia Chrome. Android puede mostrar una advertencia por tratarse de una CA instalada por el usuario. Instálala solo en dispositivos de confianza de la clínica. En otro computador Windows, importa `rootCA.crt` en **Certificados (usuario actual) → Entidades de certificación raíz de confianza**. En iPhone/iPad, instala el perfil y activa la confianza total del certificado en Ajustes.

**Nunca copies ni compartas `rootCA-key.pem`, `inventario-key.pem` ni ninguna clave privada.** La única pieza que se instala en el móvil es `rootCA.crt`.

### C. Variables WebAuthn

En el mismo archivo de entorno que ya contiene las credenciales de Supabase (`.env.local`, recomendado), agrega:

```env
WEBAUTHN_RP_ID=inventario.clinicadignidad.test
WEBAUTHN_ORIGIN=https://inventario.clinicadignidad.test:3000
```

El `RP_ID` debe ser exactamente el dominio, sin `https://` ni puerto. El `WEBAUTHN_ORIGIN` debe coincidir exactamente con la dirección abierta en el navegador, incluyendo `https://` y `:3000`. Si cambias el nombre o puerto, actualiza estas dos variables, el DNS local y vuelve a generar el certificado.

### D. Iniciar el servidor HTTPS en la LAN

Ejecuta:

```powershell
npm run dev:lan
```

Abre desde el computador y desde los móviles conectados a la misma Wi-Fi:

`https://inventario.clinicadignidad.test:3000`

No uses `http://192.168.100.53:3000` para WebAuthn ni `http://0.0.0.0:3000`. `0.0.0.0` es la dirección de escucha del servidor, no una URL de navegación.

Si Windows Defender Firewall pregunta, permite conexiones entrantes en redes privadas para Node.js/puerto TCP 3000. No habilites la red pública.

### E. Aplicar la migración WebAuthn en Supabase

Como la base de datos del proyecto ya existe, abre **Supabase → SQL Editor** y confirma que ya ejecutaste `supabase/webauthn-migration.sql` para crear las tablas de credenciales/challenges y proteger los retiros.

Después ejecuta **una sola vez** `supabase/webauthn-single-device-migration.sql`. Esta migración conserva una credencial por cuenta (prioriza la última utilizada y, si ninguna se utilizó, la más reciente), elimina las adicionales, crea la auditoría de revocaciones y habilita la función segura que permite a administración quitar el teléfono vinculado.

No vuelvas a ejecutar `setup.sql` sobre una base ya configurada.

### F. Registrar biometría y retirar

1. Cada trabajador inicia sesión con su propia cuenta en su propio teléfono.
2. En el panel principal, abre **Seguridad biométrica** y pulsa **Vincular este teléfono**.
3. Android mostrará el diálogo nativo. El trabajador confirma con la huella, rostro o PIN/bloqueo seguro que tenga configurado en el dispositivo.
4. Para cada retiro, selecciona el insumo y la cantidad y pulsa **Validar biometría y retirar**. El servidor valida la firma WebAuthn y solo entonces registra el movimiento y descuenta el stock.
5. Cada cuenta puede mantener un solo teléfono vinculado. Si el trabajador cambia de equipo, administración debe abrir `/usuarios`, pulsar **Quitar teléfono** en su cuenta y confirmar. Después el trabajador inicia sesión en el teléfono nuevo y registra su biometría. La revocación queda auditada y el teléfono anterior deja de autorizar retiros.
6. En **Movimiento rápido**, el trabajador elige la pestaña **Retirar**, busca el insumo y confirma cantidad con biometría. Para devolver materiales no utilizados, elige **Devolver**: aparecen solo retiros propios con cantidad pendiente. La cantidad propuesta es el saldo aún no devuelto; puede reducirla para una devolución parcial. Cada devolución exige la misma verificación biométrica.
7. Una devolución siempre referencia un retiro original de la misma cuenta. La base de datos bloquea el retiro original durante la operación y rechaza devoluciones acumuladas superiores a la cantidad retirada. La devolución aumenta el stock y agrega un nuevo movimiento; nunca borra ni modifica el retiro original.

WebAuthn exige `userVerification: required`. Esto requiere una verificación local del autenticador, pero Android/Chrome puede ofrecer huella, rostro o PIN/patrón del dispositivo como alternativa. Una página web no puede obligar de forma universal a usar exclusivamente huella digital ni acceder a la imagen/datos biométricos del sensor. La huella no se envía a Supabase: el servidor recibe y verifica una firma criptográfica.

### G. Importante sobre el alcance LAN

El servidor Next.js debe permanecer encendido y ejecutándose mientras el personal usa la aplicación. Los teléfonos deben estar conectados a la misma LAN/Wi-Fi. Supabase sigue siendo un servicio en la nube, por lo que el computador y los teléfonos necesitan Internet para autenticarse y guardar movimientos. No es un sistema offline.

La opción `dev:lan` y mkcert están destinadas a pruebas internas. Para uso permanente en producción, configura un dominio real con certificado HTTPS de una CA pública y despliega el servidor de forma estable; no uses la CA privada de desarrollo como certificado de producción.


## Uso rápido: retirar y devolver insumos

En el panel principal, el módulo **Movimiento rápido** tiene dos opciones:

- **Retirar:** el notebook muestra la grilla con el equipo; tocas tu nombre, escribes tu PIN y quedas identificado. Después buscas el insumo por nombre, código o categoría —o escaneas su código de barras y presionas Enter— y lo tocas para sumarlo al retiro. Puedes agregar hasta 40 insumos distintos y confirmar todo de una vez. Al confirmar, la sesión se cierra sola y el equipo vuelve a la grilla para la siguiente persona.
- **Devolver:** muestra los retiros propios que todavía tienen unidades pendientes de devolución. Al seleccionar uno, propone devolver todo el saldo restante; el trabajador puede reducir la cantidad para registrar una devolución parcial. También se confirma con biometría.

Cada devolución crea un movimiento nuevo asociado al retiro original. El sistema suma la cantidad devuelta al stock, conserva el retiro original en el historial y bloquea desde PostgreSQL cualquier devolución acumulada que exceda lo que se retiró. La devolución está limitada al trabajador que registró el retiro original.

### Corregir el inventario

Cuando el conteo físico no cuadra con el sistema, administración usa **Ajustar inventario** desde el listado de insumos: se escribe el stock realmente contado y un motivo obligatorio. El sistema calcula la diferencia, deja el stock en el valor contado y registra un movimiento de tipo `ajuste` en el historial, con el stock anterior, el posterior y el motivo. El historial sigue siendo inalterable: un error se corrige con un ajuste nuevo, nunca editando el pasado.

Para activar estas funciones en una base existente, ejecuta las migraciones pendientes de `supabase/migrations/` en orden **antes de desplegar esta versión**.

## 5. Modelo de datos

- `profiles`: nombre y rol de cada usuario asociado a `auth.users`.
- `products`: catálogo, categoría, unidad, stock actual, stock mínimo, código de barras, proveedor, ubicación, costo unitario, y lote y vencimiento del lote en uso.
- `product_categories`: catálogo de categorías, para que el mismo nombre no se escriba de dos formas distintas.
- `stock_movements`: libro de ingresos, retiros, devoluciones y ajustes. `operator_id` guarda quién retiró de verdad y `user_id` la cuenta con la que se abrió el equipo. Además cantidad, stock anterior/posterior, observación, fecha, lote y vencimiento declarados en el ingreso, y `related_movement_id` para identificar el retiro que se está devolviendo.

Los movimientos se insertan mediante funciones SQL transaccionales:

- `register_withdrawal_biometric`: solo puede ejecutarla `service_role` desde la ruta del servidor después de verificar la firma WebAuthn, el challenge, el origen, el RP ID y `userVerification`.
- `operators`: las personas que pueden retirar, con su PIN cifrado con bcrypt. El hash nunca sale de la base: el kiosco lee la vista `operator_directory`, que solo expone nombre y cargo.
- `verify_operator_pin`: comprueba el PIN y bloquea cinco minutos tras cinco intentos fallidos. Solo `service_role`, así que la verificación ocurre siempre en el servidor.
- `register_withdrawal_batch_operator`: registra en una sola transacción el retiro de varios insumos, atribuido al operador identificado con PIN. Bloquea los productos en orden estable por id para evitar bloqueos cruzados entre retiros simultáneos, y rechaza listas con insumos repetidos. Solo `service_role`.
- `register_stock_entry`: permite ingresar stock únicamente a administradores autenticados, con lote y vencimiento opcionales.
- `register_stock_adjustment`: ajusta el stock al conteo físico. Solo administración, y exige un motivo.
- `get_returnable_withdrawals` y `get_inventory_summary`: calculan en la base de datos los pendientes por devolver y las cifras del panel.
- `register_stock_return_biometric`: registra devoluciones parciales/totales después de la verificación WebAuthn y verifica que el usuario sea dueño del retiro original y que exista saldo pendiente.
- `register_withdrawal`: función heredada del MVP inicial; la migración WebAuthn revoca su ejecución para que no se pueda saltar la autenticación biométrica.

La actualización de stock y la creación del movimiento ocurren dentro de la misma transacción. La fila del producto se bloquea mientras se procesa el movimiento, para evitar que retiros simultáneos consuman el mismo saldo.

## 6. Comportamiento de los permisos

| Acción | Administrador | Trabajador |
|---|---:|---:|
| Ver productos activos | Sí | Sí |
| Crear productos | Sí | No |
| Editar productos | Sí | No |
| Desactivar/reactivar productos | Sí | No |
| Ingresar stock | Sí | No |
| Ajustar inventario | Sí | No |
| Exportar inventario a CSV | Sí | Sí |
| Registrar retiros | Sí | Sí |
| Ver todos los movimientos | Sí | No, solo los propios |
| Editar/eliminar movimientos | No desde la app | No |

Los permisos están implementados en PostgreSQL mediante RLS y funciones RPC; no dependen únicamente de la interfaz.

## 7. Consideraciones del MVP

- Las alertas de stock bajo y de vencimiento se muestran dentro del panel. Aún no se envían por correo ni WhatsApp.
- El historial filtra por rango de fechas en la base de datos (por defecto, los últimos 30 días) y carga hasta 1.000 movimientos por consulta. Para períodos más largos, acota el rango.
- El control de lotes es de un lote en uso por insumo: el ingreso declara lote y vencimiento, y esos datos quedan en el movimiento. No se lleva todavía un stock separado por lote (FEFO), ni órdenes de compra.
- La exportación es a CSV con separador `;` y BOM, que Excel en español abre directamente. No se genera `.xlsx` nativo.
- Los cambios de stock deben hacerse mediante las funciones RPC para que queden auditados.
- En producción, configura las URLs de redirección y las políticas de correo de Supabase Auth para tu dominio.

## Documentación oficial

- [Next.js — Installation](https://nextjs.org/docs/app/getting-started/installation)
- [Supabase — SSR client para Next.js](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs)
- [Supabase — Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase — Database Functions](https://supabase.com/docs/guides/database/functions)

## Acceso desde otros dispositivos en la red local

1. Inicia el servidor con `npm run dev -- --hostname 0.0.0.0`.
2. En el computador servidor, abre `http://localhost:3000`. No navegues a `http://0.0.0.0:3000`; esa es la dirección de escucha, no la dirección de acceso.
3. En otros dispositivos conectados a la misma Wi-Fi, abre `http://IP-DEL-COMPUTADOR:3000` (por ejemplo, `http://192.168.1.35:3000`).
4. La sesión de `localhost` y la sesión de la IP son independientes. Inicia sesión una vez usando la dirección IP que utilizarán los teléfonos.
5. En desarrollo, las cookies usan HTTP para permitir pruebas en una IP privada. En producción se exige HTTPS.

Si la pantalla vuelve al login, borra los datos del sitio para la IP local en el navegador y vuelve a iniciar sesión. Revisa también que `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` correspondan al mismo proyecto Supabase.

## Corrección de compilación para Vercel (Supabase SSR)

Este proyecto requiere `@supabase/ssr` **0.10.0 o superior** porque el adaptador de cookies en `lib/supabase/proxy.ts` usa el segundo argumento `headers` de `setAll`. La dependencia se actualizó a `^0.12.7` para mantener esa firma y evitar que TypeScript intente resolver la sobrecarga antigua/deprecada.

Si ya tenías el proyecto clonado o descargado, actualiza también tu lockfile ejecutando:

```powershell
npm install @supabase/ssr@^0.12.7
npm ls @supabase/ssr
npm run build
```

Comprueba que `npm ls` muestre `@supabase/ssr@0.12.x`. Debes subir a GitHub tanto `package.json` como `package-lock.json` actualizado. No subas `.env`, `.env.local`, ni claves privadas/certificados.
