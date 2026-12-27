# Cómo funciona fridge-notes

La heladera `global` es un espacio común. Entras sin cuenta, ves la puerta que comparten las demás personas y puedes pegar una nota anónima. Una vez pegada queda disponible para leer, compartir, sellar y reportar.

## De la cocina a la puerta

1. **Entrar.** React carga el catálogo, la configuración de la heladera y las notas visibles. El WebSocket recibe la presencia, los cursores y los cambios de la puerta. La presencia («N personas en la cocina») está siempre en la barra de tareas: en pantallas estrechas se reduce al punto y el número, y la frase completa queda como nombre accesible y texto emergente. Cada navegador usa un identificador anónimo diario para sumar una visita por día UTC. Si no puede guardarlo, se usa la IP. El contador en presente muestra el total acumulado.
2. **Crear.** El borrador vive en la memoria del navegador. Puedes elegir papel y tinta, mover y girar hasta seis cuadros de texto y dibujar encima. El catálogo ofrece 12 tintas, 9 formas de papel, 168 stickers en ocho grupos y 40 figuras de Icons D2. Los trazos nuevos filtran el movimiento del puntero mientras dibujas y reducen puntos redundantes al guardar. Al minimizar el editor y volver a abrirlo, recuperas el borrador de esa sesión.
3. **Colocar.** «Pegar en la heladera» lleva la nota a la puerta. Arrástrala donde quieras, gírala con el tirador y confirma con «Pegar aquí» o Enter. Escape vuelve al editor. La API valida el contenido, asigna el orden y guarda la nota en una transacción. Si se supera la capacidad, retira la nota más antigua. La heladera global admite 150 notas visibles y cada una dura siete días. La placa superior lo dice con palabras, sin barra: «Caben 147 notas más», «Cabe 1 nota más» o «La heladera está llena». Solo cuenta cuánto sitio queda; nunca anuncia qué nota caerá.
4. **Leer y sellar.** Al pasar el puntero, enfocar con el teclado o tocar una nota, aparecen las acciones disponibles. En una nota ajena puedes poner un sello, uno de ocho iconos de píxeles de Pixelarticons, justo donde hagas clic. Cada persona tiene un sello por nota: poner otro lo mueve o lo cambia, y puedes quitarlo. Los sellos solo se ponen en la heladera de hoy; en el pasado se ven y no se tocan. Una nota muestra como mucho sus cinco sellos más recientes, del más antiguo al más nuevo, y nunca cuántos tiene: no hay contadores ni orden por popularidad. Reportar añade un reporte por visitante. Cuando se alcanza el umbral de moderación, la nota se oculta. La tinta pierde intensidad y el papel se inclina al envejecer. La nota cae al vencer o salir por capacidad.
5. **Viajar.** Los recuerdos están en el reloj de la barra de tareas, rotulado «Recuerdos» (solo con el icono del calendario en pantallas estrechas; su nombre accesible es «Recuerdos · viajar a otro día»). El reloj abre el calendario, titulado «Recuerdos · Propiedades de Fecha y hora», sobre el editor si estás escribiendo. Puedes consultar el calendario y cerrarlo conservando abierto el borrador. Elige un día o una semana para ver lo que estaba visible al cierre de ese periodo en UTC. Un enlace compartido abre su instante exacto. La nota, su antigüedad, sus sellos y las visitas se calculan para ese momento. Las notas ocultadas por moderación se excluyen también del historial. «Volver a hoy» devuelve la puerta en vivo.
6. **Compartir.** Compartir la heladera fija un instante en `/?at=<ISO>`. Compartir una nota crea un enlace `/n/<id>`. Puedes copiarlo, descargar un PNG o enviar la imagen desde la hoja de compartir del sistema, cuando esté disponible. Las tarjetas se renderizan en Chromium en historia de 1080×1920, cuadrado de 1080×1080 u horizontal de 1200×630. Vite adjunta Open Graph al HTML del enlace. Para que una red social pueda obtenerlo, `PUBLIC_ORIGIN` debe ser accesible desde esa red.

## HTTP y WebSocket

Las rutas de la heladera tienen el prefijo `/api/fridges/{slug}`.

| Petición | Datos y respuesta |
| --- | --- |
| `GET /api/catalog` | Colores, fuentes, formas de papel, figuras, stickers, grupos de stickers, `stamps` (las claves de los sellos, un catálogo propio con nombres de iconos de Pixelarticons: `heart`, `star`, `smile`, `sparkles`, `sun`, `coffee`, `music` y `gift`) y límites. |
| `GET /api/fridges/{slug}` | `slug`, `name`, `capacity`, `note_ttl_seconds` y `visible_count`. |
| `GET /notes` | Acepta `at` como fecha ISO con zona horaria. Devuelve `{at, notes}`. Sin fecha devuelve el presente, con `Cache-Control: private, no-store` porque cada nota lleva `my_stamp`. Cada nota incluye `stamps` y `my_stamp` (ver abajo). |
| `POST /notes` | Recibe el cuerpo descrito abajo. Devuelve `201` con la nota, su ID, su orden, las fechas de creación y vencimiento, y `stamps: []` y `my_stamp: null`. Solo esta respuesta incluye `withdraw_key`, una clave secreta aleatoria de 256 bits (URL-safe) que el navegador guarda para retirar la nota, y por eso la envía con `Cache-Control: no-store`. |
| `DELETE /notes/{id}` | Retira una nota propia con la cabecera `X-Withdraw-Key`. Devuelve `204` sin cuerpo. Devuelve `403 not_your_note` si la clave falta o es incorrecta, o si la nota es anterior a las claves, y `404 note_not_found` si no existe, ya se retiró o la ocultó la moderación. Borra la nota de forma definitiva, con sus sellos y reportes: desaparece de la heladera, de los recuerdos (`at`), del calendario y de los shares, y libera su lugar. No tiene límite de frecuencia porque la clave no se puede adivinar. |
| `PUT /notes/{id}/stamp` | Recibe `{stamp, x, y}`: una clave de `stamps` del catálogo y el punto de la nota donde se pone (de 0 a 1, ambos incluidos). El cuerpo es estricto. Devuelve `200` con `{stamps, my_stamp}`. Poner el mismo sello otra vez no cambia nada. Poner otro mueve o cambia el sello propio y conserva el anterior como historia. Una clave desconocida, una posición fuera de 0–1 o un cuerpo con claves de más devuelve `422 invalid_note` con el campo (`stamp`, `x` o `y`) y no cambia nada. Con `at` devuelve `409 past_view_read_only`. Devuelve `404 note_not_found` si la nota no está en la heladera (oculta, caída, vencida o retirada) y `429 rate_limited` con `Retry-After` al pasar de 60 cambios por hora y persona. Quitar o mover cuenta como un cambio y repetir lo que ya está puesto no. El límite se configura con `STAMPS_PER_HOUR`, y `LIKES_PER_HOUR`, su nombre anterior, sigue valiendo. |
| `DELETE /notes/{id}/stamp` | Quita el sello propio. Devuelve `200` con `{stamps, my_stamp: null}`. Repetirlo no cambia nada. Tiene los mismos errores y límites que `PUT`. |
| `POST /notes/{id}/reports` | Solicitud sin cuerpo. Devuelve `202` con `{hidden}`. |
| `GET /calendar?month=YYYY-MM` | Devuelve `{days: [{date, note_count, visitors}]}`. |
| `GET /visitors` | Devuelve `{date, count}`. `at` pide el total hasta un instante y `date` el total de un día. Sin filtros devuelve el acumulado actual. |
| `GET /share/instant` | Devuelve `{at}` con la hora UTC del servidor. |
| `GET /share/view` | Con `at` o `note`, devuelve `{at, notes}` para la tarjeta. Cada nota lleva sus `stamps` en ese instante y `my_stamp: null`, porque la tarjeta es igual para todo el mundo. |
| `GET /share/metadata` | Con `at` o `note`, devuelve `title`, `description`, `url`, `image`, `width` y `height`. Acepta `lang=es` o `lang=en` y la cabecera `Accept-Language`. |
| `GET /share/image` | Con `at` o `note`, devuelve `image/png`. Acepta `format=story|square|wide` y el idioma. |

Al publicar, el cuerpo de la nota tiene estos campos.

```json
{
  "paper": "yellow",
  "paper_shape": "square",
  "x": 0.42,
  "y": 0.61,
  "rotation": -6,
  "texts": [{"body": "Hay café", "x": 0.12, "y": 0.15, "rotation": 10, "color": "black", "font": "caveat"}],
  "drawing": {"strokes": [], "shapes": []},
  "stickers": [{"id": "2615", "x": 0.65, "y": 0.64, "rotation": 0, "scale": 1}]
}
```

Una nota que sale de la API lleva dos campos de sellos y ningún recuento. `stamps` es la lista `[{stamp, x, y}]` de los cinco sellos más recientes que había en la nota en el instante de la vista, del más antiguo al más nuevo (en el presente, los activos). `my_stamp` es `{stamp, x, y}` o `null` y es el sello de quien lee, solo en la vista del presente y aunque no esté entre los cinco; en el pasado, en las tarjetas y en los eventos del WebSocket es siempre `null` o no aparece.

Las coordenadas de la puerta y de la nota van de 0 a 1. El giro de la nota al pegarla va de −12° a 12°, y el de cada cuadro de texto de −180° a 180°. Los seis cuadros comparten 280 caracteres. Las notas pueden incluir hasta doce stickers. Cada trazo contiene sus puntos, su color y el grosor opcional. Cada figura contiene tipo, posición, tamaño, rotación y color. Una nota puede contener cualquiera de esas capas. Si falta contenido o hay un valor inválido, la API devuelve `422` con el campo afectado. La migración `0007` conservó el texto de las notas guardadas convirtiéndolo en el primer cuadro.

El cliente abre `/ws/fridges/{slug}` y puede enviar `{type: "cursor", x, y}`. El servidor transmite `presence`, `cursors`, `visitors`, `note.pinned`, `note.fallen`, `note.hidden`, `note.withdrawn` y `note.stamps`. `note.stamps` es `{type, id, stamps}` con los mismos cinco sellos como mucho y sin `my_stamp`; llega a todos los sockets cuando alguien pone, mueve o quita un sello, y no llega si la operación no cambia nada. `note.withdrawn` es `{type, id}` y llega a todos los sockets de la heladera en todos los procesos, después de confirmar el borrado. PostgreSQL distribuye los eventos de notas y visitas entre procesos.

## PostgreSQL y retención

- `fridges` guarda los parámetros de la heladera. `notes` guarda las capas editables en JSONB, el papel, la posición, la rotación, el orden, el estado y las fechas. También guarda `withdraw_key_hash`, el SHA-256 de la clave de retiro: la API nunca lo devuelve, la retención no lo toca porque no identifica a nadie y es NULL en las notas anteriores a la migración `0009`, que no se pueden retirar. La base conserva las notas para que se puedan consultar en el pasado, salvo las que su autor retira.
- `note_stamps` guarda un sello por fila: la nota, la clave (`stamp`), el punto (`x`, `y`, de 0 a 1), `stamper_hash`, `created_at` y `removed_at`. Mover o quitar un sello cierra su fila y, si se mueve, abre otra a la misma hora, así que las vistas pasadas siguen exactas. Un índice único parcial garantiza un solo sello activo por persona y nota, y la API serializa los cambios con el mismo bloqueo de la heladera que usan pegar, reportar y retirar, de modo que dos peticiones simultáneas de una persona dejan un solo sello. La migración `0010` convirtió cada like (`note_likes`) en un sello `heart` con su historia y un punto fijo calculado a partir de su id; su bajada devuelve cada sello a like y pierde la clave y el punto. `note_reports` registra reportes por visitante. Los identificadores seudónimos de autores y de quienes sellaron se borran al vencer el plazo configurado: el sello se queda en la nota, pero ya nadie puede moverlo. Retirar una nota borra también sus sellos. Los reportes antiguos se eliminan conservando el recuento y el estado de la nota.
- `fridge_visits` deduplica por visitante y día UTC. `fridge_visitor_totals`, `fridge_visit_lifetime_totals` y `fridge_visit_times` guardan los totales diarios, el acumulado y la secuencia anónima de visitas. El plazo predeterminado para borrar los identificadores de visitantes es de 30 días. Los totales persisten.
- El borrador es local a la sesión. La presencia, los cursores y la caché acotada de imágenes se mantienen en memoria. Cada tarjeta se vuelve a validar contra las notas públicas y sus sellos antes de servirla, así que cambiar un sello la dibuja de nuevo.

## Créditos

El enlace al pie de la puerta se llama «Sobre esta heladera» y abre la página con la historia del proyecto y estos créditos.

- Los stickers de withicons (Evergrow) y las figuras de Vadivam (Praveen Juge) provienen de Icons D2 y usan licencia MIT. [Avisos de licencia](../frontend/public/collage/D2-ICONS-LICENSE.txt)
- Las notas anteriores conservan sus stickers de OpenMoji (CC BY-SA 4.0) y sus figuras de Oreo Doodle Icons (MIT). Las tarjetas con stickers de OpenMoji o iconos de D2 incluyen sus avisos en los metadatos de la imagen. [Créditos de stickers](../frontend/public/stickers/CREDITS.md) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es)
- Pixelarticons aporta iconos de la interfaz y 98.css aporta los controles con estilo clásico. Ambos están bajo MIT. [Pixelarticons](https://github.com/halfmage/pixelarticons) · [98.css](https://github.com/jdan/98.css)
- `perfect-freehand` convierte los puntos en un contorno. Las fuentes manuscritas se sirven de forma local bajo SIL OFL 1.1. [perfect-freehand](https://github.com/steveruizok/perfect-freehand) · [Open Font License](https://openfontlicense.org/)
- El collage usa una foto de heladera acreditada como CC0 y fotos de cocina y papel kraft bajo la licencia de Pexels. En la puerta hay tres imanes decorativos, un imán de letra de plástico (CC BY 2.0) y dos imanes de recuerdo, un sol y un cangrejo (dominio público), todos recortados de fotos de Wikimedia Commons: no se pueden tocar y siempre quedan debajo de las notas. La cinta adhesiva solo sostiene el editor, el aviso de recuerdo y, con una tira, los paneles secundarios. [Autores y fuentes](../frontend/public/collage/CREDITS.md)
