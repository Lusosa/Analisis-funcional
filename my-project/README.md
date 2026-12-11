# AFU corporativo de Wemox

Asistente de análisis funcional con GitHub Copilot y conversor de historias a Azure DevOps.

La IA produce borradores para revisión humana; no configura sistemas ni publica por sí sola.

## Arranque en Windows

En VS Code, presiona `F5`: se inicia el servidor local y se abre Chrome. Si lo arrancas
manualmente o usas otro editor, desde esta carpeta ejecuta:

```powershell
node tools/preview-server.mjs
```

Abrir la URL que imprime la terminal. Usa `127.0.0.1:4173` o el siguiente puerto libre.
Mantener esa terminal abierta. `Ctrl+C` detiene el front.

## Carga de historias

El conversor puede abrir Markdown, CSV y libros Excel:

- `.md` / `.markdown`: se conserva como contenido Markdown AFU.
- `.csv`: se convierte en secciones Markdown. Conviene usar columnas como `HU`, `Titulo`,
  `Como`, `Quiero`, `Para`, `RN asociados`, `CA asociados`, `Dependencias`, `Pendientes`,
  `Bloqueantes` y `Trazabilidad`, o formato `Campo,Valor`.
- `.xlsx` / `.xlsm`: se lee la primera hoja y se transforma igual que CSV.
- `.xls` binario: no se admite; convertir el libro a `.xlsx` o `.csv` antes de cargarlo.

Los formatos tabulares deben representar una sola historia por archivo. Las filas o campos
ausentes quedan como advertencias y no se crean datos inventados.

## GitHub Copilot

El proyecto usa el SDK oficial `@github/copilot-sdk`; no usa el PAT de Azure ni una API key.
El Copilot CLI está instalado en el perfil local; si la interfaz indica que falta iniciar sesión,
abre otra terminal PowerShell y ejecuta:

```powershell
& "$env:LOCALAPPDATA\GitHubCopilotCLI\copilot.exe" login --device-code
```

Completa el flujo de GitHub CLI en tu equipo sin compartir códigos en el chat. Después detén y
reinicia el servidor para que el SDK recoja la sesión; abre la URL impresa y pulsa
**Actualizar modelos**. El uso depende de tu licencia, la política de la organización y la
disponibilidad de modelos en Copilot.

Las sesiones usan modo `empty`, no habilitan herramientas, MCP, skills ni subagentes; desactivan
telemetría de sesión y eliminan cada sesión temporal tras la respuesta. Los prompts sí se envían
al servicio de Copilot. Usa solo información permitida por la política de Wemox.

## Contexto y flujo

- Confirmar cliente y proyecto, o seleccionar consulta metodológica general.
- El núcleo se lee de `AGENTS.md`; al modelo se envían identidad y reglas innegociables,
  junto con pautas metodológicas compactas para reducir latencia. No se envía el archivo completo.
  El perfil Bancor se carga solo si el cliente confirmado
  es Bancor. No se cargan automáticamente otras skills, documentación ni servicios.
- Cambiar contexto limpia conversación y borrador después de una confirmación. Los datos
  permanecen en memoria de la página, no se guardan en almacenamiento del navegador.
- Conversar con datos sintéticos. No ingresar datos personales, productivos, secretos ni PAT.
- El asistente usa GitHub Copilot con la cuenta autorizada y envía el texto al servicio de Copilot.
- Revisar el borrador y elegir **Llevar respuesta al conversor**. Esa acción no publica nada.
- La conversación admite hasta 20 mensajes. Se envía el historial reciente hasta un presupuesto
  de 12000 caracteres; los mensajes más antiguos pueden quedar fuera del contexto del modelo.
- La generación tiene un límite de 90 segundos y el navegador corta la espera a los 100 segundos.
  **Cancelar generación** aborta la petición sin borrar la consulta. El contador muestra la espera.
- Para una respuesta breve, incluir "respuesta corta" o "respuesta breve".
- Las instrucciones guían el modelo, pero no garantizan su cumplimiento. Los controles
  deterministas verifican la entrada y la estructura, no la validez funcional del contenido.

## Azure DevOps

El destino del conversor es independiente del contexto de conversación. Por defecto usa
`CEDIConsulting / Pruebas Github / Product Backlog Item`.
Se puede configurar mediante `AZDO_ORG`, `AZDO_PROJECT` y `AZDO_WORK_ITEM_TYPE` antes de iniciar
el servidor. Si se cambia el destino, revisar también el texto de confirmación de la interfaz.

`AZDO_PAT` se configura únicamente en el entorno del servidor; nunca en código ni en el chat.
Reiniciar Node para que tome cambios de variables. La creación requiere una confirmación humana
en el front. La IA no tiene acceso al PAT ni herramientas para operar en Azure.

### Consultar historias

La pestaña **Azure Boards** consulta las historias del proyecto y tipo de elemento configurados
en el servidor, independientemente del contexto del chat. Muestra ID, título, estado, prioridad, responsable
y un enlace al elemento. El listado es de solo lectura y no envía su contenido a Copilot.
Los datos permanecen en Azure; AFU no guarda una copia persistente.

Al abrir la pestaña o pulsar **Actualizar historias**, se consultan hasta 100 historias,
ordenadas por modificación más reciente. Si hay más, se indica explícitamente; esta vista no
es el backlog completo. Una historia recién creada aparecerá al actualizar.
Los filtros **Estado** y **Prioridad** se combinan y se aplican únicamente a esas historias
cargadas, sin nuevas consultas a Azure. Los estados se obtienen del listado; la prioridad
permite P1 a P4 y **Sin prioridad**. La pantalla muestra las coincidencias y el total cargado.
Los filtros se conservan al actualizar; si no hay coincidencias, se informa sin presentar un error.
La búsqueda **Título o ID** permite encontrar parte del título sin distinguir mayúsculas ni
acentos, o un ID completo con o sin `#`. Se combina con los filtros de estado y prioridad,
se conserva al actualizar y solo busca entre las historias cargadas (hasta 100 recientes).
Borrá el texto para quitar la búsqueda; los filtros siguen aplicándose.
Los botones **Lista** y **Tablero** alternan la presentación sin nuevas consultas a Azure.
El tablero agrupa las coincidencias por sus estados reales, con una tarjeta por historia
y un contador por columna. Muestra ID, título, prioridad, responsable, **Ver detalle** y el enlace a Azure.
La búsqueda, los filtros y la vista elegida se conservan al actualizar. Solo se muestran
columnas con coincidencias; los contadores no representan todo el backlog.
El tablero es visual: no se arrastran tarjetas. Para cambiar estado o prioridad, usá el detalle
con su confirmación habitual. Un guardado confirmado actualiza la tarjeta y su columna.
El botón **Ver detalle** consulta la historia seleccionada y abre su descripción y criterios
de aceptación dentro de AFU, junto con estado y prioridad. El contenido HTML se muestra como
texto con saltos de línea y listas, sin ejecutar scripts ni cargar imágenes externas.
Si faltan campos, se indica **Sin descripción** o **Sin criterios de aceptación**.
Podés cerrar con **Cerrar detalle** o Escape; cerrar durante la carga cancela la espera.
En el detalle, **Nuevo estado**, **Nueva prioridad** y **Correo del responsable** permiten editar esos campos.
Ingresá el correo de una cuenta válida en Azure DevOps para asignarla, o dejalo vacío para quitar
el responsable. Se muestran el nombre y correo devueltos por Azure, o **Sin responsable**.
No se consulta el directorio ni se crean cuentas. Azure valida la identidad y los permisos.
Los estados se consultan del proceso de Azure, no se inventan. **Guardar cambios** muestra
una confirmación con los valores anteriores y nuevos. Solo se guardan los campos cambiados.
**Título de la historia** permite editar el título (1 a 255 caracteres) y **Descripción de la
historia** permite editar el contenido como texto con saltos de línea. Si cambiás la descripción,
se reemplaza su formato enriquecido por texto escapado; si no la cambiás, se conserva exactamente
el HTML original. Dejarla vacía borra su contenido, con un aviso específico en la confirmación.
Los criterios de aceptación no se modifican. Azure valida sus reglas y permisos.
El PAT necesita **Work Items: Read & write** para guardar.
Se comprueba la revisión de la historia y se incluye una prueba de revisión en el PATCH:
si otro usuario la cambió, no se sobrescribe y se pide **Recargar detalle**.
Durante el guardado se bloquea el cierre para evitar una confirmación ambigua.
Si falla la conexión, no se reintenta automáticamente: recargá el detalle para comprobar si
Azure aplicó los cambios. Un guardado confirmado actualiza título, estado, prioridad y responsable en el listado,
respetando sus filtros. Si no se pueden consultar los estados, el detalle sigue siendo legible
pero la edición queda deshabilitada y se muestra el error.
El PAT necesita permiso **Work Items: Read** (incluido en **Read & write**) y acceso al proyecto.
La consulta a Azure tiene un límite de 30 segundos y muestra errores de autenticación,
permisos o conexión sin presentarlos como un listado vacío.
Si la pantalla indica que el servidor no tiene la consulta de Azure Boards, detené la
instancia anterior y reiniciá AFU. Abrí la URL que imprime la terminal: si hay otra instancia
en el puerto 4173, el servidor puede iniciar en 4174 u otro puerto. Recargá la página.

## Pruebas locales

```powershell
node --test tools/copilot-ai.test.mjs
node --test tools/chat-context.test.mjs
node --test tools/azure-boards.test.mjs
node tools/to-ado.mjs prueba-hu.md
```

Las pruebas del adaptador usan respuestas simuladas y verifican validación y selección de
contexto. No demuestran la calidad del modelo ni crean elementos externos.