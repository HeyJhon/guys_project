// Fuente de eventos real: lee un LIVE de TikTok en modo ANÓNIMO (solo lectura).
// No usa sessionid, cookies ni authenticateWs: tus credenciales nunca salen de tu equipo
// porque el proyecto no las tiene.
import { TikTokLiveConnection, WebcastEvent, ControlEvent, UserOfflineError } from 'tiktok-live-connector';

function userOf(data) {
  const u = data?.user ?? {};
  const id = String(u.id || u.userId || u.displayId || u.uniqueId || '');
  const name = u.displayId || u.uniqueId || u.nickname || '';
  return id ? { id, name: name ? '@' + name : '' } : null;
}

/**
 * Conecta al live de `username` y llama a onEvent con eventos normalizados:
 *   { type: 'chat'|'like'|'follow'|'share'|'gift', user: {id,name}, ... }
 * onStatus recibe { status, detail } para mostrar en el panel de control.
 */
export function startTikTok(username, { onEvent, onStatus }) {
  let conn = null;
  let stopped = false;
  let retryTimer = null;
  let attempt = 0;

  const emit = (type, data, extra = {}) => {
    const user = userOf(data);
    if (user) onEvent({ type, user, ...extra });
  };

  function scheduleRetry(reason) {
    if (stopped) return;
    attempt += 1;
    const delay = Math.min(60_000, 5_000 * attempt);
    onStatus({ status: 'retrying', detail: `${reason} — reintento en ${Math.round(delay / 1000)}s` });
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, delay);
  }

  function connect() {
    if (stopped) return;
    onStatus({ status: 'connecting', detail: `Conectando a @${username}…` });
    if (conn) {
      conn.removeAllListeners?.();
      try { conn.disconnect(); } catch {}
    }

    conn = new TikTokLiveConnection(username, {
      processInitialData: false,      // no reprocesar mensajes viejos al conectar
      enableExtendedGiftInfo: false,
      fetchRoomInfoOnConnect: true,
    });

    conn.on(WebcastEvent.CHAT, (d) => emit('chat', d, { text: d.content ?? d.comment ?? '' }));
    conn.on(WebcastEvent.LIKE, (d) => emit('like', d, { count: Number(d.count ?? d.likeCount ?? 0) }));
    conn.on(WebcastEvent.MEMBER, (d) => emit('member', d));
    // Nº de espectadores ahora mismo (TikTok no avisa de quién sale; esto permite quitar a quien ya no está)
    conn.on(WebcastEvent.ROOM_USER, (d) => {
      const count = Number(d.viewerCount ?? d.totalUser ?? NaN);
      if (!Number.isFinite(count)) return;
      const top = (d.topViewers ?? d.ranksList ?? []).map((v) => userOf(v)?.id).filter(Boolean);
      onEvent({ type: 'viewers', count, top });
    });
    conn.on(WebcastEvent.FOLLOW, (d) => emit('follow', d));
    conn.on(WebcastEvent.SHARE, (d) => emit('share', d));
    conn.on(WebcastEvent.GIFT, (d) => {
      const gift = d.gift ?? d.giftDetails ?? {};
      const giftType = Number(gift.type ?? gift.giftType ?? d.giftType ?? 0);
      // Regalos tipo 1 llegan en "racha": sólo contamos el mensaje final.
      if (giftType === 1 && !d.repeatEnd) return;
      const repeat = Math.max(1, Number(d.repeatCount) || 1);
      const diamonds = Number(gift.diamondCount ?? d.diamondCount ?? 0) * repeat;
      emit('gift', d, { diamonds, giftName: gift.name ?? gift.giftName ?? 'regalo' });
    });
    conn.on(WebcastEvent.STREAM_END, () => scheduleRetry('El live terminó'));
    conn.on(ControlEvent.DISCONNECTED, () => scheduleRetry('Desconectado'));
    conn.on(ControlEvent.ERROR, (err) => onStatus({ status: 'error', detail: String(err?.info ?? err?.message ?? err) }));

    conn.connect()
      .then((state) => {
        attempt = 0;
        onStatus({ status: 'connected', detail: `Conectado a @${username} (sala ${state.roomId})` });
      })
      .catch((err) => {
        const offline = err instanceof UserOfflineError;
        scheduleRetry(offline ? `@${username} no está en vivo` : `Error: ${err?.message ?? err}`);
      });
  }

  connect();

  return {
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      try { conn?.disconnect(); } catch {}
    },
  };
}
