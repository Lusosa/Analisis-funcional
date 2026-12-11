# Guía completa de AFU

## Índice

1. [Qué es AFU](#1-qué-es-afu)
2. [Qué necesitás para usarlo](#2-qué-necesitás-para-usarlo)
3. [Cómo iniciar y cerrar el programa](#3-cómo-iniciar-y-cerrar-el-programa)
4. [Cómo usar el asistente](#4-cómo-usar-el-asistente)
5. [Cómo usar el conversor](#5-cómo-usar-el-conversor)
6. [Archivos que se pueden abrir](#6-archivos-que-se-pueden-abrir)
7. [Qué información genera el conversor](#7-qué-información-genera-el-conversor)
8. [Cómo funciona Azure DevOps](#8-cómo-funciona-azure-devops)
9. [Privacidad, límites y revisión humana](#9-privacidad-límites-y-revisión-humana)
10. [Cómo funciona por dentro](#10-cómo-funciona-por-dentro)
11. [Lenguajes y herramientas](#11-lenguajes-y-herramientas)
12. [Mapa de archivos y carpetas](#12-mapa-de-archivos-y-carpetas)
13. [Funciones del código explicadas](#13-funciones-del-código-explicadas)
14. [Configuración y límites técnicos](#14-configuración-y-límites-técnicos)
15. [Problemas frecuentes](#15-problemas-frecuentes)
16. [Pruebas y mantenimiento](#16-pruebas-y-mantenimiento)
17. [Glosario](#17-glosario)

---

## 1. Qué es AFU

**AFU** significa **Analista Funcional Unificado**. Es una herramienta de Wemox para
ayudar con tareas de análisis funcional: pensar preguntas de relevamiento, preparar
documentos, redactar historias de usuario, revisar criterios de aceptación y organizar
información para pruebas.

Tiene tres partes visibles:

1. **Asistente:** una conversación con inteligencia artificial a través de GitHub Copilot.
2. **Conversor:** una herramienta que toma una historia de usuario, la organiza para
   Azure DevOps y permite copiarla o solicitar su creación allí.
3. **Azure Boards:** un listado de solo lectura de las historias guardadas en Azure,
   con ID, título, estado, prioridad y un enlace para abrirlas.

Una forma sencilla de imaginarlo:

```text
Tu consulta → AFU prepara el contexto → GitHub Copilot responde → revisás el borrador

Una historia → AFU la organiza → revisás el resultado → copiás o enviás a Azure DevOps
```

El asistente ayuda a producir **borradores**, no decide ni aprueba por vos. La persona
responsable debe revisar la información, las reglas de negocio y las decisiones antes
de utilizarlas.

### Qué no hace actualmente

- No tiene un listado propio y persistente para administrar historias, prioridades y estados.
  Puede consultar historias de Azure Boards y editar estado y prioridad desde el detalle;
  el almacenamiento sigue estando en Azure.
- No guarda automáticamente las conversaciones ni los borradores para recuperarlos después.
- No busca por sí mismo en los archivos del proyecto durante el chat de la aplicación.
- No consulta directamente Dynamics 365 ni verifica cómo está configurado un cliente.
- No inventa aprobaciones válidas ni reemplaza la revisión humana.
- El asistente no crea elementos en Azure DevOps por su cuenta: la creación es una acción
  separada del conversor que requiere confirmación.

En el proyecto hay una [especificación en borrador](specs/001-gestion-requerimientos/spec.md)
que describe una aplicación para registrar, priorizar y seguir historias. Ese documento
representa requisitos escritos, **no una garantía de que esas funciones estén implementadas**
en la pantalla actual.

## 2. Qué necesitás para usarlo

Para la forma de uso preparada en este proyecto:

- Una computadora con **Node.js**, que es el programa que ejecuta la parte interna de AFU.
- **Visual Studio Code** y Chrome para el arranque preparado con `F5`; también se puede
  iniciar desde una terminal y abrir la dirección en un navegador.
- **GitHub Copilot CLI** disponible y una sesión autorizada de GitHub Copilot para usar
  el asistente. Su disponibilidad depende de la cuenta, la licencia, la conexión y las
  políticas de la organización.
- Acceso a internet para comunicarse con GitHub Copilot. Para crear elementos en Azure
  DevOps también se necesita conexión, configuración y permisos correspondientes.
- Las dependencias del proyecto instaladas. Si faltan, se pueden instalar desde la
  carpeta `my-project` con `npm install`. Pedí ayuda técnica si no sabés si hace falta.

La conversión de texto se realiza en el servidor local; no necesita enviar la historia a
Copilot. Crear un elemento en Azure DevOps sí envía el contenido necesario a ese servicio.

## 3. Cómo iniciar y cerrar el programa

### Opción A: desde Visual Studio Code

1. Abrí en Visual Studio Code la carpeta del proyecto que contiene `my-project` y `.vscode`.
2. Presioná **F5**.
3. La configuración intenta iniciar el servidor AFU y abrir Chrome.
4. Esperá a que aparezca la pantalla del programa.

La configuración de Chrome intenta abrir `http://127.0.0.1:4173`. Si ese puerto ya está
ocupado, el servidor intenta el siguiente disponible. En ese caso revisá la dirección
que muestra la terminal y abrila manualmente: Chrome puede haber intentado la dirección
original.

### Opción B: desde una terminal

Abrí una terminal en la carpeta `my-project` y ejecutá:

```powershell
node tools\preview-server.mjs
```

La terminal muestra una dirección, por ejemplo `http://127.0.0.1:4173`. Abrí la dirección
que aparezca en tu caso. Mantené la terminal abierta mientras uses AFU.

**¿Qué significa esa dirección?** `127.0.0.1` identifica la misma computadora donde
está ejecutándose el programa. El número después de los dos puntos es el **puerto**:
sirve para distinguir este servicio de otros programas.

### Cómo cerrarlo

En la terminal donde está ejecutándose el servidor, presioná **Ctrl+C**. Si se inició
como tarea de Visual Studio Code, detené esa tarea desde el editor. Al cerrar o recargar
la página se pierde el estado que estaba solo en esa página; guardá antes lo que necesites.

### Inicio de sesión en Copilot

Si la pantalla indica que falta iniciar sesión, el proyecto propone ejecutar en otra
terminal de PowerShell:

```powershell
& "$env:LOCALAPPDATA\GitHubCopilotCLI\copilot.exe" login --device-code
```

Seguí las indicaciones oficiales en tu equipo. **No compartas códigos de acceso ni
credenciales en el chat.** Después, reiniciá el servidor si es necesario y usá
**Actualizar modelos**. Si el comando no existe o no tenés acceso, pedí ayuda a la
persona que administra la instalación o la cuenta.

## 4. Cómo usar el asistente

### 4.1. Elegir el contexto

Al entrar, AFU pide el **contexto de trabajo**. Hay dos opciones:

- **Cliente y proyecto:** escribís ambos nombres y confirmás. Si corresponde, podés
  marcar **Es un proyecto nuevo**. Esta opción habilita el acceso al conversor.
- **Consulta general de análisis funcional:** permite preguntar sobre metodología
  sin seleccionar un cliente. En este modo el conversor no se habilita.

Cada nombre admite hasta 200 caracteres en la pantalla. Al confirmar, aparece un
mensaje inicial adecuado al tipo de contexto.

Si el nombre del cliente confirmado es `Bancor` —sin distinguir mayúsculas de
minúsculas—, el código incorpora al mensaje de instrucciones el perfil local de ese
cliente. Para otros clientes y para consultas generales, no incorpora ese perfil.
Que el perfil exista no confirma por sí solo la configuración real del cliente.

### 4.2. Escribir una consulta

1. Confirmá el contexto.
2. Comprobá que la pantalla indique que Copilot está disponible.
3. Escribí en **Consulta del analista**.
4. Presioná **Enviar consulta**.
5. Leé y revisá la respuesta.

Ejemplo inventado, sin datos reales:

> Necesito preparar preguntas para relevar un sistema ficticio de reservas. ¿Qué
> información debería confirmar antes de escribir las historias de usuario?

El selector muestra **Automático · Copilot** cuando la comprobación tiene éxito. En
esta versión no ofrece una lista de modelos concretos para elegir. **Actualizar
modelos** vuelve a comprobar Copilot.

Mientras se genera la respuesta, la pantalla muestra el tiempo transcurrido y ofrece
**Cancelar generación**. Si cancelás, el texto de la consulta se conserva para que
puedas editarlo o volver a enviarlo.

### 4.3. Usar una respuesta en el conversor

Con un contexto de cliente y proyecto confirmado y una respuesta disponible, elegí
**Llevar respuesta al conversor**. AFU copia la última respuesta al área de entrada
del conversor y abre esa vista.

Si ya hay texto en el conversor, pide confirmación antes de reemplazarlo. Llevar la
respuesta al conversor **no crea nada en Azure DevOps**.

### 4.4. Cambiar de contexto

El botón **Cambiar contexto** pide confirmación. Si aceptás, interrumpe una generación
activa y limpia la conversación y el borrador del conversor de esa página. Copiá o
guardá antes lo que quieras conservar.

Los datos de la conversación se mantienen en la memoria de la página mientras está
abierta: no hay una función de historial guardado o recuperación después de recargarla.

## 5. Cómo usar el conversor

Para entrar en **Conversor**, primero confirmá un cliente y un proyecto. La pantalla
tiene un panel de entrada, **Historia AFU**, y otro de **Resultado**.

### Paso a paso

1. Pegá una historia en el panel izquierdo o usá **Abrir .md, .csv o Excel**. También
   podés arrastrar un archivo admitido al área de texto.
2. Si el texto no contiene un identificador o título reconocible, completá **ID HU**
   o **Título para Azure DevOps**. El texto reconocible de la historia tiene prioridad
   sobre estos campos adicionales.
3. Presioná **Convertir historia**. Al abrir un archivo, el programa también intenta
   convertirlo automáticamente.
4. Revisá el resultado y sus advertencias en el panel derecho.
5. Elegí **Copiar resultado** o, si está habilitado y tenés autorización, **Crear en
   Azure DevOps**.

Si modificás el texto, el ID o el título después de convertir, los botones de copiar
y crear se deshabilitan hasta que vuelvas a convertir. Esto ayuda a no usar un
resultado anterior como si reflejara los cambios.

**Cargar HU de ejemplo** intenta leer `prueba-hu.md` desde la carpeta del proyecto.
En la copia revisada ese archivo no está presente; por lo tanto, el botón puede indicar
que no pudo cargarlo. No hace falta usar ese botón: podés pegar tu propia historia o
abrir un archivo.

### Ejemplo simple para practicar

El siguiente ejemplo es completamente ficticio. El signo `#` marca un título en
**Markdown**, un formato de texto sencillo.

```markdown
# Identificación
HU-01

# Título
Consultar reservas disponibles

# Historia
Como persona usuaria
Quiero consultar reservas disponibles
Para elegir un horario

# RN asociados
RN-01

# CA asociados
CA-01

# Dependencias
Ninguna

# Pendientes
Ninguno

# Bloqueantes
Ninguno

# Trazabilidad
RN-01 | HU-01 | CA-01
```

Este ejemplo sirve para probar el formato, no es una historia aprobada. En un trabajo
real habría que describir y confirmar las reglas, los criterios y sus fuentes.

## 6. Archivos que se pueden abrir

| Formato | Qué es | Cómo lo trata AFU |
|---|---|---|
| `.md` o `.markdown` | Texto con títulos y marcas sencillas. | Lo lee en el navegador y lo coloca en el área de la historia. |
| `.csv` | Tabla de texto con valores separados por comas. | El servidor local intenta convertirla a secciones Markdown. |
| `.xlsx` o `.xlsm` | Archivo de Excel. | El servidor local lee una hoja del libro e intenta convertir sus datos a secciones Markdown. |
| `.xls` | Formato binario antiguo de Excel. | La pantalla puede permitir elegirlo, pero el servidor lo rechaza. Convertí el archivo a `.xlsx` o `.csv`. |

Para CSV se admiten columnas como `HU`, `Título`, `Como`, `Quiero`, `Para`, `RN
asociados`, `CA asociados`, `Dependencias`, `Pendientes`, `Bloqueantes` y
`Trazabilidad`. También se acepta una tabla de dos columnas llamadas `Campo` y `Valor`.

En el formato de columnas habituales, AFU toma la primera fila como encabezados y
la siguiente como datos de una historia; **no procesa una lista completa de historias**.
Si no reconoce los campos, puede presentar el contenido como una tabla sin interpretar.
Revisá siempre lo importado: la lectura de Excel es limitada y no garantiza interpretar
todos los formatos, fórmulas o características de un libro complejo.

El archivo original no se modifica al abrirlo. Los datos se colocan en el editor de
AFU, que permite revisarlos y modificarlos antes de convertir.

## 7. Qué información genera el conversor

El conversor busca en el texto información reconocible y produce, según lo que encuentre:

- **Título** e identificador de historia.
- La estructura **Como / Quiero / Para**.
- Descripción funcional, alcance y reglas de negocio, si están informados.
- Identificadores de requisitos o reglas (`RN`) y criterios de aceptación (`CA`).
- Dependencias, pendientes y bloqueantes.
- Trazabilidad entre `RN → HU → CA` cuando encuentra relaciones explícitas.
- Una lista de **advertencias** por información que no encontró o que parece pendiente.

El conversor no completa automáticamente datos desconocidos con inteligencia artificial:
usa textos como **No informado** o **Pendiente de definir** y muestra advertencias.
No hace una evaluación completa del significado o de la calidad del contenido.

**Importante:** en el campo de criterios que prepara para Azure DevOps, el código
actual utiliza los identificadores `CA` encontrados, no garantiza copiar la descripción
completa de cada criterio. Revisá el elemento creado y completá o corregí la información
que corresponda.

### Advertencias y creación

Que aparezca una advertencia no impide necesariamente crear el elemento. La condición
que el código usa para habilitar la creación es contar con un **título reconocido o
completado**. Incluso con título, puede faltar información importante; por eso hay que
leer las advertencias antes de continuar. El ID de la HU y las demás secciones pueden
seguir faltando.

## 8. Cómo funciona Azure DevOps

**Azure DevOps** es un servicio externo donde un equipo puede administrar trabajo,
incluidas historias o elementos de trabajo. AFU puede enviarle el resultado del conversor.

1. Una persona revisa el resultado y presiona **Crear en Azure DevOps**.
2. La pantalla muestra un mensaje de confirmación, incluidas las advertencias si existen.
3. Si la persona acepta, el servidor vuelve a convertir el texto y comprueba el título.
4. Si hay una credencial configurada, el servidor solicita la creación a Azure DevOps.
5. Si el servicio confirma la creación, AFU muestra el número y un enlace al elemento.

Por defecto, el código usa la organización `CEDIConsulting`, el proyecto `Pruebas
Github` y el tipo `Product Backlog Item`. El contexto de cliente elegido para el chat
**no cambia automáticamente ese destino**.

Una persona técnica puede configurar el destino mediante `AZDO_ORG`, `AZDO_PROJECT`
y `AZDO_WORK_ITEM_TYPE` en el entorno del servidor antes de iniciarlo. **Atención:**
el texto del pie de pantalla y la confirmación mencionan el destino predeterminado de
forma fija; si se cambia la configuración, esos textos pueden no reflejar el destino
real. Confirmá el destino con la persona administradora antes de enviar.

La creación requiere una credencial llamada `AZDO_PAT` configurada en el entorno del
servidor y permisos suficientes. Es una contraseña de acceso: **no la escribas en el
chat, en archivos del proyecto ni en esta documentación**. Pedí a la persona
administradora que la configure de manera segura. Si no está configurada, AFU informa
el problema y no crea el elemento.

El servidor envía el título, la descripción generada y los criterios preparados al
servicio de Azure DevOps. Una vez creado, el elemento existe fuera de AFU; cerrar la
página no lo elimina.

### Consultar las historias desde AFU

Abrí la pestaña **Azure Boards**. El servidor consulta el proyecto y tipo de elemento
configurados y muestra el destino real encima del listado; no usa el contexto del chat.
La vista muestra ID, título, estado, prioridad (o **Sin prioridad**), responsable y un enlace para
abrir cada historia en Azure DevOps. No envía las historias al chat; el listado es de solo lectura.

Se muestran hasta **100 historias**, ordenadas por modificación más reciente. Si hay
más, la pantalla avisa que el listado es parcial. Usá **Actualizar historias** para
consultar los cambios o ver una historia recién creada. Los datos se conservan en Azure,
no en una base de datos de AFU. Los estados se muestran tal como los devuelve Azure.

Podés combinar los filtros **Estado** y **Prioridad** (P1 a P4 o **Sin prioridad**).
Se aplican solo a las historias cargadas, no a todo el backlog de Azure. La pantalla
muestra cuántas coinciden y cuántas se cargaron. Para quitar los filtros, elegí
**Todos los estados** y **Todas las prioridades**. Se conservan al actualizar; si una
combinación no tiene coincidencias, se muestra un aviso y no un error.

La búsqueda **Título o ID** se combina con esos filtros. Podés escribir parte del
título, sin distinguir mayúsculas ni acentos, o el ID completo con o sin `#`.
Busca únicamente entre las historias cargadas, hasta 100 recientes, y conserva el
texto al actualizar. Para quitar la búsqueda, borrá el texto; para volver a ver todo
lo cargado, quitá también los filtros de estado y prioridad.

Con **Lista** y **Tablero** podés alternar entre tabla y tarjetas agrupadas por estado.
Cada columna muestra el estado real de Azure y la cantidad de historias que coinciden
con la búsqueda y los filtros. Las tarjetas incluyen ID, título, prioridad, responsable, **Ver detalle**
y el enlace a Azure. Solo aparecen columnas con coincidencias; los contadores corresponden
a las historias cargadas, no a todo el backlog. La vista elegida se conserva al actualizar.
En pantallas pequeñas podés desplazarte horizontalmente por las columnas.
No se arrastran tarjetas: los cambios de estado y prioridad se hacen desde el detalle,
con confirmación. Al guardar, se actualiza la tarjeta y su agrupación por estado.

En cada fila, **Ver detalle** abre una ventana dentro de AFU con título, estado,
prioridad, descripción y criterios de aceptación. La consulta se hace al abrir la
historia. Los criterios son de solo lectura. El HTML de Azure se muestra como texto con saltos
de línea y listas; no se ejecutan scripts ni se cargan imágenes externas.
Los campos vacíos se identifican como **Sin descripción** o **Sin criterios de aceptación**.
Usá **Cerrar detalle** o Escape para volver al listado sin perder los filtros.
Si cerrás durante la carga, se cancela la espera. Los errores de acceso se muestran
en esa ventana sin reemplazarlos por contenido vacío.

Para cambiar estado, prioridad y responsable, elegí **Nuevo estado**, **Nueva prioridad**
y **Correo del responsable** en el
detalle y pulsá **Guardar cambios**. AFU muestra los valores anteriores y nuevos y pide
confirmación antes de enviar a Azure. Los estados se obtienen del proceso configurado;
Azure valida sus reglas. Se requiere **Work Items: Read & write** y permisos de edición
en el proyecto. Los criterios de aceptación no se modifican.
El responsable se asigna ingresando el correo de una cuenta válida en Azure DevOps.
Dejá el campo vacío para quitar la asignación. AFU muestra el nombre y correo devueltos
por Azure, o **Sin responsable**, y pide confirmar el valor anterior y el nuevo.
No consulta el directorio ni crea usuarios. El correo de este campo se envía solo a Azure
para la asignación, no al chat de Copilot.

También podés editar **Título de la historia** (entre 1 y 255 caracteres) y **Descripción
de la historia**. La descripción se edita como texto con saltos de línea: al modificarla
se reemplaza el formato enriquecido por texto escapado. Si no la cambiás, se conserva
exactamente el HTML original, incluso cuando guardás otros campos. Dejarla vacía borra
su contenido; la confirmación lo advierte explícitamente. El título nuevo se refleja
en lista y tablero y vuelve a evaluarse contra la búsqueda activa.

AFU comprueba la revisión para evitar sobrescribir cambios de otra persona. Si hay un
conflicto o no se puede confirmar el guardado, usá **Recargar detalle** antes de reintentar.
No hay reintentos automáticos. Durante el envío no se puede cerrar la ventana.
Un guardado confirmado actualiza el listado sin quitar los filtros. Si falla la consulta
de estados, la edición queda deshabilitada, pero podés seguir leyendo la historia.

Se necesita `AZDO_PAT` con permiso **Work Items: Read** (incluido en **Read & write**)
y acceso al proyecto. La consulta tiene un límite de 30 segundos. Si falta configuración,
se rechaza el token o falla la conexión, se muestra un error en lugar de un listado vacío.
Si se informa que el servidor no tiene la consulta de Azure Boards, sigue ejecutándose
una versión anterior: detené AFU y volvé a iniciarlo. Abrí la URL que imprime la terminal
y recargá la página; no asumas que siempre se usa el puerto 4173.

## 9. Privacidad, límites y revisión humana

### Dónde viaja la información

| Acción | Dónde se procesa o envía |
|---|---|
| Abrir la pantalla y preparar la conversión | En el navegador y el servidor local de tu computadora. |
| Enviar una consulta al asistente | El contexto, instrucciones y parte de la conversación se envían a GitHub Copilot mediante su programa de línea de comandos. |
| Copiar el resultado | Se solicita acceso al portapapeles del navegador. |
| Crear en Azure DevOps | Se envían los campos preparados al servicio de Azure DevOps configurado. |
| Consultar historias y detalle | El servidor consulta Azure y devuelve los datos a la pantalla; no se envían al chat de Copilot. |
| Guardar título, descripción, estado, prioridad y responsable | Tras confirmar, se envían a Azure solo los campos cambiados y la revisión de la historia. No se envían al chat de Copilot. |

Para el chat, el programa pide a Copilot que no use herramientas ni servidores MCP
integrados y desactiva instrucciones personalizadas del CLI mediante opciones de
ejecución. También limita las variables del entorno que le entrega al proceso: por
ejemplo, no le pasa `AZDO_PAT` por esa vía. Estas medidas **no sustituyen** las
políticas de seguridad, permisos, retención de datos o revisión de la organización.
Las condiciones del servicio de Copilot deben consultarse con quien lo administra.

El código guarda el contexto y la conversación en memoria de la página, no en una
base de datos propia ni en el almacenamiento permanente del navegador. Esto no es una
garantía sobre registros o conservación en servicios externos, ni impide que una
persona copie información manualmente.

### Reglas prácticas

- Usá datos sintéticos o información expresamente autorizada por tu organización.
- No ingreses contraseñas, tokens, datos personales ni información productiva en el chat.
- Comprobá las reglas, las fuentes y los datos antes de compartir o crear un elemento.
- Un texto generado puede contener errores, omisiones o afirmaciones inventadas.
- Las advertencias automáticas no reemplazan pruebas, validación de negocio ni aprobación.

### Límites del chat

- Hasta **16.000 caracteres** por consulta en la pantalla y por mensaje validado.
- Hasta **20 mensajes** enviados y recibidos en el historial que administra la página;
  las respuestas del asistente también cuentan.
- Al construir una solicitud, se toman mensajes recientes hasta un presupuesto de
  **12.000 caracteres**. Los anteriores pueden quedar fuera. Una consulta individual
  mayor que ese presupuesto puede no incluirse en el texto enviado a Copilot, aunque
  el campo permita escribirla: conviene dividir consultas largas.
- La ejecución de Copilot tiene hasta **90 segundos**, o **30 segundos** si la consulta
  coincide con las expresiones de respuesta breve reconocidas por el código. El
  navegador tiene un límite propio de **100 segundos**.
- Solo se admite una generación a la vez por instancia del servidor.

## 10. Cómo funciona por dentro

Sin necesidad de saber programar, podés pensar en estas piezas:

1. **Pantalla o interfaz:** lo que ves y tocás en el navegador.
2. **Servidor local:** recibe pedidos de la pantalla y coordina las operaciones en tu
   computadora. No es lo mismo que GitHub Copilot ni que Azure DevOps.
3. **Reglas y contexto:** instrucciones generales de AFU y, solo cuando corresponde,
   el perfil de Bancor.
4. **GitHub Copilot CLI:** programa externo que recibe el texto preparado y obtiene
   una respuesta del servicio de Copilot.
5. **Conversor:** código que reconoce secciones, extrae información y arma el resultado.
6. **Azure DevOps:** permite consultar historias desde la pestaña Azure Boards.
   Se envía un elemento únicamente cuando
   se solicita la creación y se confirma.

### Recorrido de una consulta

```text
Escribís una consulta
  → la pantalla comprueba contexto y disponibilidad
  → el servidor valida la solicitud
  → prepara instrucciones, contexto e historial reciente
  → ejecuta Copilot CLI y espera la respuesta
  → la pantalla muestra la respuesta como borrador
```

El programa lee del archivo `AGENTS.md` las secciones **Identidad y propósito de AFU**
y **Reglas innegociables**, y les suma instrucciones compactas propias del chat.
No envía automáticamente el archivo completo ni todas las plantillas y habilidades.
Si el cliente confirmado es Bancor, también incorpora su archivo de contexto.

### Recorrido de una historia

```text
Pegás o importás una historia
  → el servidor interpreta los datos y la convierte
  → AFU muestra el resultado y las advertencias
  → vos revisás
  → opcionalmente copiás o confirmás su creación en Azure DevOps
```

El conversor trabaja con reglas de programación, no consulta a Copilot para convertir.

## 11. Lenguajes y herramientas

| Nombre | Qué es, en palabras simples | Uso en este proyecto |
|---|---|---|
| **HTML** | La estructura de una página: títulos, campos y botones. | Define la pantalla de AFU en `index.html`. |
| **CSS** | Las instrucciones visuales de una página. | Define colores, espacios, tarjetas, tamaños y adaptación a pantallas chicas. Está dentro de `index.html`. |
| **JavaScript** | Lenguaje que indica qué hacer cuando ocurre una acción. | Controla botones, conversación, conversión y servidor. Los archivos `.mjs` son módulos de JavaScript. |
| **Node.js** | Programa que ejecuta JavaScript fuera del navegador. | Ejecuta el servidor y las herramientas del proyecto. |
| **Markdown** | Texto con marcas simples, como `#` para títulos. | Se usa en documentación, instrucciones, plantillas e historias. |
| **JSON** | Formato para organizar datos y configuración. | Se usa en archivos de configuración y mensajes entre la pantalla y el servidor. |
| **PowerShell** | Terminal y lenguaje de comandos de Windows. | Permite iniciar el servidor y forma parte de herramientas auxiliares del proyecto. |
| **Python** | Otro lenguaje de programación. | Hay scripts auxiliares de Spec Kit en `.specify`; no son necesarios para el flujo normal de la pantalla AFU. |
| **GitHub Copilot CLI** | Programa de GitHub Copilot que se ejecuta mediante comandos. | La implementación actual lo inicia para consultar disponibilidad y generar respuestas. |
| **Azure DevOps** | Servicio externo de gestión de trabajo. | Recibe el elemento cuando una persona confirma su creación y la integración está configurada. |

### Dependencias instalables

El archivo `package.json` declara `@agentclientprotocol/sdk`, `@github/copilot-sdk` y
`xlsx`. Son paquetes que pueden instalarse con npm; `package-lock.json` registra
versiones concretas de instalación.

**Diferencia importante:** aunque esos paquetes estén declarados, el recorrido actual
del chat que se revisó ejecuta **Copilot CLI** directamente. El importador de Excel
implementa su propia lectura en el servidor. No hay que asumir que el chat actual usa
el SDK o que la lectura actual utiliza el paquete `xlsx` solo porque figuren como
dependencias. El repositorio también contiene configuración de sesión de Copilot usada
en pruebas, pero esa función no es la que ejecuta el recorrido actual del chat.

## 12. Mapa de archivos y carpetas

Los nombres entre paréntesis indican para qué sirve cada elemento:

```text
carpeta del proyecto
├── .vscode/                 Configuración para iniciar AFU desde Visual Studio Code
└── my-project/
    ├── index.html           Pantalla, estilos y acciones del conversor
    ├── web-chat.mjs         Acciones del contexto y del chat en el navegador
    ├── AGENTS.md            Identidad, reglas y metodología general de AFU
    ├── README.md            Guía breve existente
    ├── DOCUMENTACION-AFU.md Esta guía
    ├── package.json         Paquetes declarados
    ├── package-lock.json    Registro de versiones de paquetes
    ├── tools/               Servidor, conversor, comprobaciones y pruebas
    ├── templates/           Modelos de documentos de análisis funcional
    ├── .github/             Definición del agente, perfiles y habilidades
    ├── .specify/            Configuración y herramientas auxiliares de Spec Kit
    ├── specs/               Especificaciones y listas de comprobación en borrador
    └── node_modules/        Paquetes instalados en la computadora
```

En `tools/`:

- `preview-server.mjs`: inicia el servidor local, recibe solicitudes, importa archivos
  tabulares, convierte y se comunica con Azure DevOps.
- `copilot-ai.mjs`: inicia Copilot CLI y obtiene el estado o una respuesta.
- `chat-context.mjs`: valida las solicitudes del chat y prepara las instrucciones.
- `to-ado.mjs`: transforma una historia en texto y campos para Azure DevOps.
- `lint-hu.mjs`: revisa aspectos estructurales de historias Markdown desde la terminal.
  Es una herramienta separada; la pantalla no la ejecuta automáticamente al convertir.
- `chat-context.test.mjs` y `copilot-ai.test.mjs`: pruebas automáticas de partes del
  contexto y de la configuración de Copilot.

En `templates/` hay modelos para guía de relevamiento, documento funcional, historia
de usuario completa y corta, y casos UAT. Son materiales de apoyo; el chat de la
aplicación no los carga automáticamente.

En `.github/agents/` hay una definición de agente para Copilot en Visual Studio Code;
en `.github/skills/` hay instrucciones especializadas de análisis y de Spec Kit.
**No son lo mismo que las funciones automáticas del chat de esta página**: el recorrido
actual del chat no carga esas habilidades. `.github/contextos/bancor/contexto.md`
contiene el perfil de Bancor que sí se incorpora bajo la condición explicada antes.

La carpeta `.specify` incluye configuraciones, plantillas y scripts de PowerShell y
Python para el trabajo con especificaciones. `specs/` contiene documentos de
requisitos; su presencia no significa que todas las funciones descritas estén hechas.

`node_modules` se genera al instalar dependencias y no es documentación propia del
programa. No es necesario leer cada archivo de esa carpeta para entender AFU.

## 13. Funciones del código explicadas

En programación, una **función** es un bloque de instrucciones con un nombre que
realiza una tarea. Esta sección describe las funciones propias principales. El detalle
de cada línea está en los archivos de código indicados en la sección anterior.

### 13.1. Pantalla y conversor: `index.html`

| Función o acción | Qué hace |
|---|---|
| `conversionPayload` | Reúne el texto, el ID y el título para enviarlos al servidor. |
| `setInputMessage` | Muestra un mensaje o aviso debajo de la entrada. |
| `showErrors` | Presenta errores de conversión y deshabilita acciones sobre el resultado. |
| `convertStory` | Pide la conversión, muestra el resultado y habilita botones según corresponda. |
| `fileToBase64` | Prepara archivos binarios para que puedan enviarse al servidor local. |
| `loadFile` | Lee el archivo seleccionado, importa sus datos cuando hace falta e intenta convertirlo. |
| Acciones de edición | Actualizan los mensajes e invalidan el resultado anterior cuando cambia la entrada. |
| Acciones de archivo | Abren el selector, permiten arrastrar un archivo y solicitan la HU de ejemplo. |
| Copiar | Pide al navegador que copie el resultado al portapapeles. |
| Crear en Azure DevOps | Pide confirmación, envía la solicitud y muestra el resultado o el error. |

### 13.2. Contexto y conversación: `web-chat.mjs`

| Función o acción | Qué hace |
|---|---|
| `updateControls` | Habilita o deshabilita controles según el contexto, Copilot y una generación activa. |
| `selectView` | Cambia entre las pestañas de asistente y conversor. |
| `appendMessage` | Agrega un mensaje visible a la conversación. |
| `refreshModels` | Consulta el estado de Copilot y actualiza el selector y el aviso. |
| Confirmar contexto | Guarda la selección en memoria y muestra el saludo correspondiente. |
| Cambiar contexto | Pide confirmación y limpia conversación y borrador. |
| Enviar consulta | Envía contexto e historial, espera la respuesta y muestra el resultado o el error. |
| Cancelar generación | Solicita la cancelación de la petición activa. |
| Llevar respuesta al conversor | Copia la última respuesta al editor tras confirmar un posible reemplazo. |

### 13.3. Servidor: `tools/preview-server.mjs`

| Función o grupo | Qué hace |
|---|---|
| `send` y `readRequestBody` | Envían respuestas y leen pedidos de la pantalla, con un límite de tamaño. |
| `normalizeImportField`, `parseCsvRows` y `findValue` | Preparan y reconocen nombres y valores de una tabla CSV. |
| `readZipEntries`, `decodeXmlEntities`, `columnIndex` y `readXlsxRows` | Interpretan partes de un archivo Excel para obtener filas y celdas. |
| `appendSection` y `tabularToMarkdown` | Transforman datos de tabla reconocidos en secciones de texto. |
| `toAdoHtml` | Helper compartido en `azure-boards.mjs`: escapa el texto y lo envuelve en HTML para crear historias o editar descripciones. |
| Rutas del servidor | Atienden pedidos de pantalla, estado y chat de Copilot, ejemplo, importación, conversión, consulta, creación y edición de historias en Azure DevOps. |
| `listen` | Abre el servidor local y prueba el puerto siguiente si el elegido está ocupado. |

Una **ruta** es una dirección interna que identifica qué tarea solicita la pantalla.
Por ejemplo, `/api/convert` pide una conversión; no es una página que debas abrir
manualmente. Las rutas activas del servidor son `/`, `/web-chat.mjs`,
`/api/copilot/status`, `/api/copilot/chat`, `/api/example`, `/api/import-file`,
`/api/convert` y `/api/ado/work-items`.

### 13.4. Copilot: `tools/copilot-ai.mjs`

| Función | Qué hace |
|---|---|
| `copilotRuntimeEnvironment` | Selecciona qué variables del entorno se pasan al proceso de Copilot. |
| `resolveCliPath` | Busca el ejecutable de Copilot CLI en la ubicación local prevista o por su nombre. |
| `runCli` | Inicia el programa, recibe su salida, aplica un límite de tiempo y admite cancelación. |
| `getCopilotStatus` | Hace una consulta de prueba para mostrar si Copilot parece disponible y autenticado. |
| `buildCopilotSessionConfig` | Construye un objeto de configuración usado por pruebas; no es el camino actual de ejecución del chat. |
| `compileConversation` | Contiene una rutina para reunir mensajes recientes; el chat actual realiza esa preparación dentro de `copilotChat`. |
| `copilotChat` | Valida la solicitud, arma el texto de instrucciones e historial y llama a Copilot CLI. |

### 13.5. Reglas y contexto: `tools/chat-context.mjs`

| Función | Qué hace |
|---|---|
| `policySection` | Busca una sección por su título dentro de `AGENTS.md`. |
| `validateChat` | Comprueba contexto, cantidad, roles y longitud de los mensajes. |
| `buildSystemPrompt` | Arma las instrucciones de AFU y añade el perfil Bancor cuando corresponde. |

### 13.6. Conversión: `tools/to-ado.mjs`

| Función o grupo | Qué hace |
|---|---|
| `normalize`, `clean` y `visibleMarkdown` | Preparan el texto para identificar datos y omiten bloques de código. |
| `getSections` y `sectionBody` | Separan la historia en secciones y buscan las que se necesitan. |
| `actualIds`, `huIds` e `isPlaceholder` | Identifican códigos y detectan algunos textos de relleno o pendientes. |
| `tableRows`, `itemsFrom`, `sectionEntries` y `tableValue` | Recuperan información de tablas, listas y secciones. |
| `numberedEntries` y `storySentence` | Dan formato a listas y a las partes Como / Quiero / Para. |
| `extractHuId`, `extractTitle` y `extractStory` | Buscan ID, título y contenido principal de la historia. |
| `extractBlockers` y `traceLinks` | Buscan bloqueantes y relaciones explícitas de trazabilidad. |
| `convert` | Coordina la extracción, genera advertencias y prepara el resultado y los campos para Azure DevOps. |
| `main` | Permite usar el conversor desde una terminal sin cambiar el archivo original. |

### 13.7. Revisión estructural: `tools/lint-hu.mjs`

| Función o grupo | Qué hace |
|---|---|
| `normalize`, `plain` y `visibleLines` | Preparan el texto e ignoran comentarios y ejemplos en bloques de código. |
| `sectionsFrom`, `meaningfulText` e `ids` | Localizan secciones, contenido no vacío e identificadores. |
| `lintHistory` | Revisa presencia de secciones, formato de historia, IDs y trazabilidad; informa errores y advertencias. |
| `main` | Permite revisar uno o más archivos desde una terminal y muestra un resumen. |

El verificador estructural detecta patrones; no demuestra que los requisitos sean
correctos, que las relaciones sean válidas en el negocio ni que una historia esté
aprobada.

## 14. Configuración y límites técnicos

| Configuración o límite | Valor o comportamiento actual |
|---|---|
| Dirección del servidor | `127.0.0.1`; escucha en la propia computadora. |
| Puerto inicial | `4173`, salvo que se configure `PORT`; si está ocupado prueba el siguiente. |
| Tamaño máximo del cuerpo de una solicitud | `10.000.000` bytes en el código. El texto de error actual menciona 1 MB, aunque ese no es el valor configurado. |
| Modelo visible | `Automático · Copilot`; el código no ofrece selección de modelos concretos en esta versión. |
| Historial del chat | Hasta 20 mensajes; se prepara un máximo de 12.000 caracteres recientes para Copilot. |
| Longitud por mensaje | Hasta 16.000 caracteres. |
| Tiempo de respuesta | Hasta 90 segundos normalmente o 30 para las expresiones breves reconocidas; 100 segundos en el navegador. |
| Generación simultánea | Una por instancia del servidor. |
| Destino Azure DevOps | Configurable en el entorno; si no se configura, usa los valores indicados en la sección 8. |
| Persistencia propia | No hay base de datos ni guardado automático del historial en esta versión. |

Algunas operaciones del chat comprueban que la solicitud provenga de la dirección local
esperada y tenga el formato adecuado. El servidor escucha en la dirección local, pero
eso por sí solo no debe interpretarse como una auditoría de seguridad completa.

## 15. Problemas frecuentes

### La pantalla no abre

- Comprobá que el servidor esté iniciado y que la terminal siga abierta.
- Abrí exactamente la dirección que aparece en la terminal.
- Si `F5` abrió una dirección anterior y el puerto estaba ocupado, usá la nueva dirección.
- Si no se reconoce `node`, consultá con quien instala Node.js.

### No puedo escribir en la consulta

Confirmá primero el contexto. También esperá la comprobación de Copilot: si no está
disponible o no hay una sesión autorizada, la entrada queda deshabilitada.

### Copilot no se conecta o no responde

Revisá la conexión, la instalación de Copilot CLI, la sesión, la licencia y las
políticas de tu organización. Usá **Actualizar modelos** y, si corresponde, seguí el
procedimiento de inicio de sesión de la sección 3. Una consulta más corta puede ayudar
si se agota el tiempo.

### El conversor no se abre

Para usarlo se necesita confirmar **cliente y proyecto**. En el modo de consulta
general, AFU muestra un aviso y mantiene el asistente.

### El archivo no se importa como esperaba

Revisá la extensión y el contenido. Para `.xls`, convertí primero a `.xlsx` o `.csv`.
En CSV usá comas y encabezados reconocibles. En Excel probá con una hoja sencilla y
revisá el texto importado. Si un archivo contiene varias historias, separalas y
procesá una por vez.

### Veo advertencias en la conversión

Indican información que el programa no encontró o interpretó como pendiente. Revisá
los encabezados y completá únicamente datos confirmados. Una advertencia no significa
por sí sola que la historia sea incorrecta ni que se haya validado correctamente.

### El botón de ejemplo no carga nada

Depende de `prueba-hu.md`. En la copia revisada el archivo no está presente. Podés usar
el ejemplo ficticio de la sección 5 o abrir otra historia disponible.

### No puedo crear en Azure DevOps

Verificá que la conversión tenga título, que la persona administradora haya configurado
la credencial y el destino correctos y que existan conexión y permisos. Revisá el
mensaje que muestra AFU. No compartas la credencial para resolver el problema.

### No encuentro mi conversación después de recargar

La página no guarda un historial persistente. Copiá o guardá manualmente lo que
necesites antes de recargar, cerrar o cambiar el contexto.

## 16. Pruebas y mantenimiento

Las pruebas son comprobaciones automáticas que ayudan a detectar cambios inesperados.
Una persona técnica puede ejecutarlas desde `my-project`:

```powershell
node --test tools\chat-context.test.mjs tools\copilot-ai.test.mjs
```

Estas pruebas revisan, entre otras cosas, validaciones, preparación de instrucciones,
aislamiento del perfil Bancor y configuración de Copilot. No prueban toda la interfaz,
no garantizan la calidad de las respuestas de IA y no crean un elemento real en Azure
DevOps.

Herramientas adicionales para una persona técnica:

```powershell
node tools\lint-hu.mjs ruta\a\historia.md
node tools\to-ado.mjs ruta\a\historia.md
```

La primera revisa estructura; la segunda imprime una conversión en la terminal. La ruta
del ejemplo debe reemplazarse por un archivo real disponible en la computadora.
Ninguno de esos comandos aprueba una historia ni modifica automáticamente el archivo.

Si cambian pantallas, límites, archivos, permisos o integraciones, conviene actualizar
esta guía y volver a comprobar las instrucciones correspondientes. El archivo
[README.md](README.md) es una guía más breve y puede quedar desactualizado respecto de
detalles de implementación; ante una diferencia, hay que revisar el código y confirmar
con la persona responsable.

## 17. Glosario

| Término | Significado sencillo |
|---|---|
| **AFU** | Analista Funcional Unificado, el nombre de este asistente. |
| **Asistente / IA** | Herramienta que genera respuestas a partir de instrucciones y texto. Puede equivocarse. |
| **Borrador** | Versión de trabajo que todavía debe ser revisada. |
| **Cliente y proyecto** | Datos que indican sobre qué trabajo se conversa. No cambian automáticamente el destino de Azure DevOps. |
| **CA** | Criterio de aceptación: condición observable que ayuda a comprobar un requisito. |
| **CLI** | Programa que se utiliza mediante comandos, aunque AFU pueda ejecutarlo por detrás. |
| **Dependencia** | Algo de lo que otra tarea o requisito necesita para avanzar. |
| **HU** | Historia de usuario: descripción de una necesidad desde el punto de vista de quien la usa. |
| **Markdown** | Forma sencilla de escribir texto con títulos y listas. |
| **MCP** | Mecanismo que permite conectar herramientas o servicios a un asistente. |
| **PAT / token** | Credencial secreta que permite acceder a un servicio. Debe protegerse. |
| **RN** | Identificador utilizado en el proyecto para requisitos o reglas de negocio, según el contexto. |
| **Servidor local** | Programa que atiende pedidos en tu propia computadora. |
| **Trazabilidad** | Relación documentada entre necesidades, historias, criterios y pruebas. |
| **UAT** | Pruebas de aceptación de usuario: revisión de si la solución satisface lo esperado. |
| **Work item / Product Backlog Item** | Tipo de elemento de trabajo que puede crearse en Azure DevOps. |

---

**Recordatorio final:** AFU acompaña el trabajo de análisis; la verificación de fuentes,
la decisión de negocio y la aprobación final corresponden a las personas responsables.
