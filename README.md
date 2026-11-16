# 🫘 Gomi Rush: carrera de obstáculos 3D para TikTok LIVE

Una carrera de obstáculos pastel en 3D (Three.js) donde **cada espectador es un frijolito**.

- Al entrar al live, tu frijolito aparece en la salida y corre solo por plataformas flotantes sobre un mar de gelatina, esquivando martillos, barras giratorias, setas saltarinas, bolas rodantes y plataformas móviles.
- La carrera la deciden **la física y la suerte**.

Usa el mismo servidor, conector de TikTok, voz (Piper / Windows), anunciador, bots, simulador y panel de control que los otros juegos (`tetris_project`, `boss_project`).

## Regla de oro: pagar no hace ganar
Likes, compartidos, follows y regalos **nunca dan ventaja**: ni velocidad, ni protección, ni nada. Sólo cambian cómo se ve tu frijolito y muestran que interactuaste.

**Única excepción: comentar.** Durante la carrera, cada comentario da un acelerón pequeño (+15 % de velocidad durante 2 s), como mucho uno cada 6 s por persona, así que hacer spam no sirve. Los bots no aceleran. Se apaga en el panel y se ajusta en `COMMENT_BOOST` (`src/config.js`).

- La física (`src/race.js`) no recibe ningún evento del chat; sólo acepta ese acelerón corto.
- Hay un test que lo demuestra: hace una carrera con spam de likes, comentarios, compartidos, follows y regalos de 1000 💎 (con el acelerón apagado), y otra sin interacciones. Las dos dan las mismas posiciones al milímetro.

| Interacción | Qué pasa |
|---|---|
| 👋 **Entrar al live** | Tu frijolito aparece en la salida con un color, estampado y sombrero propios. Siempre son los mismos para ti, porque salen de tu id |
| ❤️ **Likes** | Con tu **primer like** sale un corazón del botón ❤️ del lateral y vuela hasta tu frijolito: cuando le llega, da un salto bien visible, gira y brilla. Después el corazón queda en suspenso (los likes sólo suman en el contador, para no gastar recursos animando cada uno) y vuelve a salir al completar los likes del Gigante. Al juntar los likes que marques en el panel (por defecto **10**; 0 = nunca) se vuelve 🫧 **Gigante** 10 s. En la barra de abajo hay una tarjeta "❤️ N · Gigante" con ese número |
| 💬 **Comentario** | Tu frijolito acelera un poco (💨 estela azul) y tu texto aparece unos segundos en un **globito negro con letras blancas** sobre tu frijolito, y lo sigue mientras corre |
| 🔗 **Compartir** | Explosión de confeti sobre tu frijolito y aviso abajo |
| 💖 **Seguir** | Lluvia de corazones y aviso |
| 🎁 **Regalo** | Efecto especial cosmético durante 20-30 s. Hay explosión de destellos, aviso con tu nombre, aplausos y gracias por voz |

Efectos de regalo según los diamantes (costes por defecto; en `COSMETICS`, dentro de `src/config.js`).
En el panel de control, en la sección **Regalos**, puedes activar o quitar cada efecto y cambiar su coste en 💎. Se guarda en `data/settings.json`. Un regalo da el efecto activo más caro que alcance; si no llega a ninguno, se agradece por voz pero no da efecto:

| 💎 | Efecto |
|---|---|
| 1+ | ✨ **Destellos**: brillo y estrellitas alrededor |
| 5+ | 🚀 **Botas cohete**: llamas y estela de fuego. *Sólo se ven, no corre más* |
| 10+ | 🫧 **Gigante**: se ve casi el doble de grande, pero choca igual que los demás |
| 30+ | 🎈 **Globo**: un globo atado que flota sobre su cabeza |
| 100+ | 👑 **Corona arcoíris**: corona dorada y estela de colores |

**Premios del podio:** al terminar cada carrera, el 1.º recibe 👑 **Corona arcoíris** (30 s), el 2.º 🎈 **Globo** (25 s) y el 3.º ✨ **Destellos** (20 s), igual que si fueran regalos. Sólo personas reales que cruzaron la meta. No sustituyen un efecto mejor que ya tengan. Se apagan en el panel y se cambian en `PODIUM_REWARDS` (`src/config.js`).

Los bots nunca regalan.

**Bienvenida por voz:** cuando alguien nuevo entra al live, la voz dice *"usuario entró a la carrera"*. El juego tiene prioridad sobre las bienvenidas:
- Solo se saluda con la voz libre (los agradecimientos de regalos van antes) y tras 3 s sin actividad, con 2 s entre saludos.
- Con mucha interacción (15 o más en 10 s) no se saluda a nadie.
- Con una avalancha de entradas (8 o más en 10 s) tampoco, y la cola de saludos se vacía.
- Se apaga en el panel (`welcomeVoice`) y los números están en `VOICE` (`src/config.js`).

## Cómo es una partida
1. **Salida (20 s):** la cámara mira a los frijolitos de frente. Quien entra al live aparece aquí. Al final, cuenta atrás "3, 2, 1, ¡YA!".
2. **Carrera:** la cámara sigue al grupo de cabeza.
   - Quien cae al mar reaparece en su último checkpoint. No hay eliminados: en un live la gente entra y sale.
   - Quien entra a mitad de carrera sale desde la salida.
   - La carrera acaba cuando cruza la meta el 40 % de los corredores (mínimo 1, máximo 8), o a los 100 s.
3. **Podio (9 s):** los 3 primeros suben a un podio 3D a celebrar, y el ganador gana una 👑 corona. Las coronas se guardan en `data/stats.json`.
   - Justo encima de la barra de regalos hay un **Top 5 de quienes más carreras han ganado** (con su 👑 y el número de victorias). Sale de las coronas de `data/stats.json`, se actualiza al terminar cada carrera y se oculta mientras no haya ganadores. Se muestra u oculta al momento desde el panel de control (opción "top 5 histórico de ganadores", activa por defecto) y con `&top=0` en la URL no se muestra nunca. "Borrar ranking de coronas" del panel lo vacía.
   - Cuando se forma la salida de la siguiente carrera aparece un aviso dorado, **"¡PRÓXIMA CARRERA EN! N segundos"**, encima del título de la pista y entre las cards laterales. Cuenta atrás hasta los últimos 3 s, donde toma el centro el "3, 2, 1". No sale durante el podio, la carrera, ni si no hay nadie esperando.
4. Siguiente pista. Hay tres y se van turnando:

| Pista | Obstáculos |
|---|---|
| **Colinas de Gelatina** | Martillos, plataformas móviles, bolas rodantes, barra giratoria y setas |
| **Pista Malvavisco** | Dos barras giratorias, un bosque de setas, un puente estrecho con martillo y otros tres martillos |
| **Cascada de Caramelo** | Dos huecos con plataformas, bolas rodantes, barras giratorias y martillos |

**Más gente que sitio:** caben 60 frijolitos en pista. El resto espera a la siguiente carrera y sale como "⏳ en espera".

## Quién sigue en el live (frijolitos de gente que ya se fue)
**TikTok no avisa cuando alguien sale del live**: sólo envía las entradas. Como en un live entran montones de curiosos que se van enseguida, el juego quita sus frijolitos (con una nubecita) combinando tres señales:

1. **Curiosos:** quien sólo entró y no ha dado ningún like, comentario, compartido, follow ni regalo desaparece a los **2 min**.
2. **Inactivos:** quien sí interactuó desaparece tras **10 min** sin dar señales.
3. **Tope por espectadores:** TikTok envía cada pocos segundos cuántos espectadores hay *ahora mismo* (evento `roomUser`). Si hay más frijolitos reales que espectadores, los que sobran se quitan casi al momento.
   - Primero se van los que nunca interactuaron y, entre ellos, los que llevan más tiempo sin dar señales.
   - Nunca se quita a nadie del top de espectadores que envía TikTok.
   - Tampoco a quien dio señales en los últimos 15 s, porque el recuento llega con retraso.

**Detalles:**
- Los tiempos se eligen en el panel: 1, 2 o 5 min, o "Nunca" para los curiosos; 5, 10 o 20 min, o "Nunca" para los inactivos. El tope se puede apagar. El panel muestra cuántos espectadores reporta TikTok y cuántos frijolitos reales hay.
- Durante el podio no se quita a nadie, para no borrar a los ganadores mientras celebran.
- Si alguien a quien se quitó vuelve a interactuar, reaparece al momento con el **mismo aspecto**.
- **Límite:** TikTok dice *cuántos* quedan, no *quién* se fue. Si alguien sigue viendo en silencio y otro curioso se va, puede desaparecer el frijolito equivocado. Interactuando vuelve enseguida.
- Los bots no cuentan para el tope.
- El simulador imita esto: mete curiosos que entran y se van a los pocos segundos, y envía el nº de espectadores.

## Bots de apoyo (3 niveles)
Se activan en el panel con intensidad **Baja / Media / Alta**: 4, 9 o 16 bots.

- Corren como uno más y de vez en cuando dan likes o comentan (sólo efectos).
- Salen con 🤖, nunca regalan y no ganan coronas.
- **Desaparecen solos** cuando hay **8 o más personas reales** corriendo, con una nubecita. Vuelven si la gente baja.
- Si la pista está llena, un espectador real ocupa el sitio de un bot.

## Uso

```bash
npm install
npm test                  # tests: física, pistas, regla de oro, bots, globitos, fases
npm run sim               # simulador: va entrando gente de prueba
npm start -- tu_usuario   # modo live (tu @ sin la arroba)
```

- **Overlay:** http://localhost:3000/
- **Panel de control:** http://localhost:3000/control
  - Pausa y saltar fase.
  - Elegir pista.
  - Opciones: entrar al live = correr, globitos, reinicio automático, voces y bots.
  - Simulador, volumen, prueba de sonidos y eventos de prueba, incluido un botón por cada efecto de regalo.

### En OBS / TikTok LIVE Studio
Añade una fuente **Navegador** con la URL `http://localhost:3000/` y tamaño **1080×1920** (vertical).
- Activa la **aceleración por hardware** del navegador de OBS: el juego es 3D (WebGL).
- Activa **"Controlar audio mediante OBS"** en la fuente.

Parámetros de la URL:

**Pantalla:** las interacciones están en los laterales, grandes y con un contador en vivo: 👋 Entra al live y ❤️ Likes a la izquierda; 💬 Acelera y 🔗 Comparte a la derecha. Los regalos van en una barra abajo.

| Parámetro | Qué hace |
|---|---|
| `?names=0` | Sin etiquetas de nombre |
| `&bubbles=0` | Sin globitos |
| `&acts=0` | Sin las tarjetas de interacción de los laterales |
| `&gifts=0` | Sin la barra de regalos de abajo |
| `&sound=0` | Sin sonido |
| `&quality=low` | Sin sombras ni antialiasing, para PCs modestos |
| `&top=0` | Sin el top 5 de ganadores de encima de la barra de regalos |
| `&fps=60` | El 3D se dibuja a 30 fps por defecto (TikTok emite a 30, y así gasta la mitad de GPU). Con esto vuelve a 60 |
| `&scale=0.75` | Dibuja el 3D a menor resolución (de 0.5 a 1) y lo estira: mucho menos trabajo para la gráfica. El HUD y los nombres siguen nítidos |

## Cómo está hecho
- `public/shared/maps.js`: las pistas y obstáculos.
  - Lo usan **a la vez el servidor y el navegador**.
  - Todos los obstáculos son funciones del tiempo, así que se ven exactamente donde está la física.
- `src/race.js`: la física de los frijolitos. Es determinista, con semilla, y no sabe nada del chat.
  - Corren solos con velocidad y reflejos sorteados en cada carrera.
  - Esquivan los bordes mirando hacia delante, apuntan a las plataformas y saltan las barras giratorias, a veces con buen tino y a veces sin él.
- `src/game.js`: jugadores, fases, efectos cosméticos, bots y limpieza de comentarios.
- `src/server.js`: simula a 20 Hz y envía posiciones compactas. El overlay las interpola al dibujar.
  - Mientras nada se mueve (salida, podio, pausa) el estado se envía sólo 5 veces por segundo, o al instante si cambia algo.
  - El panel de control recibe un resumen sin posiciones, y si no hay nadie conectado no se envía (ni se calcula) nada.
  - Cada mensaje va sólo a quien lo usa: los efectos al overlay, los ajustes al panel.
- `public/world.js`, `beans.js`, `particles.js`, `overlay.js`: escena 3D, frijolitos, partículas, cámara, etiquetas y globitos.
- **Three.js** se sirve en local desde `node_modules`, sin CDN ni internet. Los sonidos se sintetizan con Web Audio.

Todo se ajusta en `src/config.js`:

| Grupo | Qué ajusta |
|---|---|
| `RACE` | Tiempos, cupo y máximo de corredores |
| `PHYSICS` | Velocidades y golpes |
| `COSMETICS` | Efectos de regalo |
| `BUBBLES` | Longitud, duración y palabras bloqueadas de los globitos |
| `BOTS` | Niveles de los bots y cuándo se retiran |
| `VOICE` | Frases de voz |

Las pistas se editan en `public/shared/maps.js`.

## Seguridad y comentarios en pantalla
- Este juego **sí muestra el texto de los comentarios** (en los globitos). Por eso:
  - Se quitan los enlaces.
  - Se recortan a 48 caracteres.
  - Se pintan siempre como texto, nunca como HTML.
  - Se pueden tapar palabras con `BUBBLES.blocklist`.
  - Puedes apagar los globitos en el panel o con `&bubbles=0`.
- El conector lee el live en modo **anónimo**: no usa ni guarda `sessionid` ni cookies.
- El servidor sólo escucha en `127.0.0.1` y el WebSocket rechaza conexiones de otras webs.
- Los regalos sólo dan efectos visuales. No ofrezcas premios reales a cambio de regalos.
