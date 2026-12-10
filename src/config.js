// Configuración de "Gomi Rush". Ajusta aquí rondas, jugadores, efectos y tiempos.
//
// REGLA DE ORO: likes, compartidos, follows y regalos SÓLO cambian cómo se ve tu frijolito.
// Nunca le dan velocidad, protección ni ventaja (pagar no hace ganar).
// Única excepción: COMENTAR da un pequeño acelerón (ver COMMENT_BOOST), con límite para que el spam no sirva.
// Se puede apagar en el panel. El resto lo deciden la física, los obstáculos y la suerte.

export const RACE = {
  lobbyMs: 20_000,        // cuenta atrás en la salida antes de cada carrera
  maxRaceMs: 100_000,     // si nadie termina, la carrera acaba a los 100 s
  resultsMs: 9_000,       // pantalla del podio antes de la siguiente carrera
  qualifyRatio: 0.4,      // la carrera termina cuando cruza la meta el 40 % de los corredores…
  qualifyMin: 1,
  qualifyMax: 8,          // …con un máximo de 8 (y un mínimo de 1)
  endDelayMs: 2_500,      // margen tras completar el cupo para ver llegar a los siguientes
  maxRunners: 60,         // máximo de frijolitos en pista (los demás esperan a la siguiente carrera)
};

// Quién sigue en el live. TikTok NO avisa cuando alguien se va, así que se combina:
//  1) tiempo sin señales: quien sólo entró (sin interactuar) se va antes que quien ha interactuado;
//  2) el nº de espectadores que TikTok envía cada pocos segundos: si hay más frijolitos reales que
//     espectadores, sobran frijolitos y se quitan (primero los que nunca interactuaron).
// Los minutos se eligen en el panel; aquí están las opciones y los valores por defecto (0 = nunca).
export const PRESENCE = {
  visitorOptions: [0, 1, 2, 5],  // minutos para quitar a quien sólo entró y no interactúa
  visitorDefault: 2,
  idleOptions: [0, 5, 10, 20],   // minutos sin señales para quitar a quien sí interactuó
  idleDefault: 10,
  viewersFreshMs: 60_000,        // el nº de espectadores sólo se usa si llegó hace menos de 1 min
  graceMs: 15_000,               // el recuento de TikTok llega con retraso: a quien dio señales hace <15 s no se le quita por el tope
  checkMs: 1_000,
};

// Física de los frijolitos (igual para TODOS: el azar decide, no el chat).
export const PHYSICS = {
  speedMin: 5.6,          // velocidad de carrera (unidades/s): cada frijolito sortea la suya en cada carrera
  speedMax: 6.6,
  accel: 9,
  jump: 8.2,              // impulso del salto automático (barras giratorias)
  stunMs: 750,            // tras un golpe, un rato sin control
  respawnDrop: 4,         // altura desde la que caen al reaparecer en el checkpoint
  fallLimit: -9,          // por debajo de esto, reaparece en el último checkpoint
};

// Efectos cosméticos de los regalos: se elige el efecto ACTIVO de mayor coste (diamantes) que se cumpla.
// Sólo cambian el aspecto durante `ms`. "Gigante" es más grande a la vista, pero choca igual.
// `min` (coste en diamantes) y `on` (activo) son los valores por defecto: se cambian desde el panel
// de control (sección "Regalos") y se guardan en data/settings.json.
// Un regalo que no llega al coste del efecto activo más barato se agradece, pero no da efecto.
export const COSMETICS = [
  { id: 'sparkle', min: 1,   on: true, name: 'Destellos',     icon: '✨', ms: 20_000 },
  { id: 'rocket',  min: 5,   on: true, name: 'Botas cohete',  icon: '🚀', ms: 20_000 },
  { id: 'giant',   min: 10,  on: true, name: 'Gigante',       icon: '🫧', ms: 30_000 },
  { id: 'balloon', min: 30,  on: true, name: 'Globo',         icon: '🎈', ms: 25_000 },
  { id: 'crown',   min: 100, on: true, name: 'Corona arcoíris', icon: '👑', ms: 30_000 },
];
export const GIFT_MAX_COST = 100_000; // tope del coste configurable

// Premios del podio: al terminar la carrera, 1.º, 2.º y 3.º reciben estos efectos (sólo visuales),
// con la misma duración que tienen como regalo. Sólo personas reales que cruzaron la meta.
// No sustituyen un efecto mejor que ya tengan activo. Se apagan en el panel.
export const PODIUM_REWARDS = ['crown', 'balloon', 'sparkle'];

// Likes: cada like hace saltar a tu frijolito (sólo se ve, no cambia la carrera) y, al juntar
// `giantEvery` likes, se vuelve Gigante (el mismo efecto cosmético del regalo, durante `giantMs`).
// El nº de likes se cambia en el panel (0 = desactivado). Los bots no se vuelven gigantes.
//
// Ahorro de animaciones: NO se anima cada like. El primer like de una persona lanza su corazón y
// después queda en suspenso hasta que junta los likes del Gigante: ahí vuelve a salir el corazón (y crece).
// Mientras tanto los likes sólo suman en el contador (no se envía nada al overlay).
// Si el Gigante está apagado (0) o es un bot, sale como mucho un corazón cada `heartEveryMs` por frijolito.
export const LIKES = {
  giantEvery: 10,
  giantMax: 10_000,
  giantMs: 10_000,
  heartEveryMs: 5_000,
};

// Acelerón por comentar: durante la carrera, cada comentario da +15 % de velocidad durante 2 s.
// Como mucho uno cada 6 s por persona (comentar más rápido no da más). Los bots no aceleran.
export const COMMENT_BOOST = {
  mul: 1.15,         // multiplicador de velocidad (1.15 = +15 %)
  ms: 2_000,         // cuánto dura cada acelerón
  cooldownMs: 6_000, // tiempo mínimo entre acelerones de la misma persona
};

// Comentarios en el globito sobre el frijolito.
export const BUBBLES = {
  maxChars: 48,
  ms: 4_500,
  cooldownMs: 1_200,      // un globito nuevo por persona como mucho cada 1,2 s
  blocklist: [],          // palabras que se tapan con *** (en minúsculas, sin tildes)
};

// Bots de apoyo: corren para que la pista no esté vacía cuando hay poca gente.
// Se ven con 🤖, a veces dan likes o comentan (sólo efectos), nunca regalan, no cuentan para coronas
// y desaparecen cuando hay suficientes personas reales en la carrera.
export const BOTS = {
  levels: {
    low:    { bots: 4,  everyMs: 3500 }, // nº de bots corriendo y cada cuánto hace algo uno (de media)
    medium: { bots: 9,  everyMs: 1800 },
    high:   { bots: 16, everyMs: 800 },
  },
  enoughUsers: 8,         // con 8 o más personas reales, los bots se retiran
  likeChance: 0.6,
  names: ['gomita', 'frijol', 'malvavisco', 'chicle', 'turron', 'caramelo', 'nube', 'bombon', 'grajea',
    'regaliz', 'piruleta', 'mazapan', 'cocada', 'gragea', 'merengue', 'confite', 'polvoron', 'paleta'],
  phrases: ['vamos!!', 'jajaja', 'cuidado!', 'casi me caigo', 'a la meta!', '🏁', 'uyyy', 'corre corre', '😂'],
};

export const TTS = {
  enabled: true,
  giftPhrase: '{name}, gracias por el regalo',
  engine: process.env.TTS_ENGINE || 'auto', // 'auto' = Piper si está instalado, si no la voz de Windows
  voice: '',
  rate: 0,
  maxQueue: 5,
};

// Frases de voz ({name} = usuario, {map} = pista).
export const VOICE = {
  welcomePhrase: '{name} entró a la carrera',
  winPhrase: '¡{name} gana {map}!',
  mapPhrase: 'Siguiente pista: {map}',
  idlePhrases: [
    'Entra al live y tu frijolito corre solo',
    'Comenta y tu frijolito acelera',
    'Da likes y tu frijolito salta de alegría',
  ],
  idleFirstMs: 40_000,
  idleRepeatMs: 40_000,
  busyWindowMs: 10_000,
  busyThreshold: 15,
  welcomeMinGapMs: 2_000,
  welcomeQuietMs: 3_000,
  welcomeMaxWaitMs: 15_000,
  welcomeQueueMax: 3,
  welcomeCrowd: 8, // si entran 8 o más en busyWindowMs es una avalancha: no se saluda a nadie (el juego tiene prioridad)
};

// Palabras que, si aparecen en un nombre de usuario, hacen que se muestre como "anónimo".
export const NAME_BLOCKLIST = [];
