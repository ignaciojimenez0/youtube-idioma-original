// YouTube Idioma Original
// Pone el audio y los subtítulos de cada vídeo en su idioma original.
// No envía nada a internet ni guarda datos: solo habla con el reproductor de YouTube.

(() => {
  const LOG = (...args) => console.log("[Idioma Original]", ...args);

  // Si no hay forma de saber el idioma original, usamos este (si el vídeo tiene subtítulos en él).
  const IDIOMA_POR_DEFECTO = "es";

  // Estado del vídeo que estamos ajustando ahora mismo.
  let video = null; // { id, intentos, idioma, audioListo, hecho, pista, vigilarHasta }

  // Cada segundo miramos si hay un vídeo nuevo que ajustar.
  // (YouTube cambia de vídeo sin recargar la página, así que no basta con hacerlo una vez.)
  setInterval(() => {
    const player = document.getElementById("movie_player");
    if (!player || typeof player.getPlayerResponse !== "function") return;

    const respuesta = player.getPlayerResponse();
    const videoId = respuesta?.videoDetails?.videoId;
    if (!videoId) return;

    if (!video || video.id !== videoId) {
      video = {
        id: videoId, intentos: 0, idioma: null, audioListo: false, hecho: false,
        pista: null, vigilarHasta: 0, audioOriginal: null, vigilarAudioHasta: 0,
      };
    }

    if (Date.now() < video.vigilarAudioHasta && !player.classList.contains("ad-showing")) {
      vigilarAudio(player);
    }

    if (video.hecho) {
      if (Date.now() < video.vigilarHasta) vigilarSubtitulos(player);
      return;
    }

    // Esperamos a que acaben los anuncios.
    if (player.classList.contains("ad-showing")) return;

    video.intentos++;
    if (ajustar(player, respuesta)) {
      video.hecho = true;
    } else if (video.intentos >= 15) {
      LOG("Me rindo con este vídeo tras", video.intentos, "intentos.");
      video.hecho = true;
    }
  }, 1000);

  function ajustar(player, respuesta) {
    if (!video.audioListo) {
      const idiomaAudio = ponerAudioOriginal(player, respuesta);
      if (idiomaAudio) video.idioma = idiomaAudio;
    }

    if (!video.idioma) video.idioma = idiomaDeSubtitulosAutomaticos(respuesta);

    if (!video.idioma && video.intentos >= 3) {
      // Ni pistas de audio ni subtítulos automáticos: no hay forma fiable de saberlo.
      mostrarPistasDeIdioma(respuesta);
      const tienePorDefecto = listaSubtitulos(respuesta).some((p) => base(p.languageCode) === IDIOMA_POR_DEFECTO);
      if (tienePorDefecto) {
        video.idioma = IDIOMA_POR_DEFECTO;
        LOG("No sé el idioma original; supongo", IDIOMA_POR_DEFECTO, "porque hay subtítulos en ese idioma.");
      } else {
        LOG("No sé el idioma original y no hay subtítulos en", IDIOMA_POR_DEFECTO, "— no toco los subtítulos.");
        return true;
      }
    }

    if (!video.idioma) return false; // reintentamos en 1 s
    return ponerSubtitulos(player, respuesta, video.idioma);
  }

  // ---------- AUDIO ----------

  // Devuelve el idioma original (p. ej. "en") o null.
  function ponerAudioOriginal(player, respuesta) {
    const formatos = respuesta?.streamingData?.adaptiveFormats || [];
    const pistas = formatos.map((f) => f.audioTrack).filter(Boolean);
    if (pistas.length === 0) {
      video.audioListo = true; // vídeo con una sola pista: nada que cambiar
      return null;
    }

    const original =
      pistas.find((p) => /original/i.test(p.displayName || "")) ||
      pistas.find((p) => p.audioIsDefault);
    if (!original) {
      video.audioListo = true;
      return null;
    }

    const idioma = base(original.id) || null;
    const disponibles = player.getAvailableAudioTracks?.() || [];
    const esOriginal = (t) => contieneTexto(t, [original.id, original.displayName]);

    if (esOriginal(player.getAudioTrack?.())) {
      LOG("El audio ya está en el idioma original:", original.displayName);
      video.audioListo = true;
      video.audioOriginal = original;
      video.vigilarAudioHasta = Date.now() + 10000;
      return idioma;
    }

    const destino = disponibles.find(esOriginal);
    if (destino) {
      player.setAudioTrack(destino);
      LOG("Audio cambiado a:", original.displayName);
      video.audioListo = true;
      // YouTube a veces vuelve a poner el doblaje al terminar de cargar: lo vigilamos un rato.
      video.audioOriginal = original;
      video.vigilarAudioHasta = Date.now() + 10000;
    } else if (video.intentos >= 5) {
      LOG("No encuentro la pista original en el reproductor. Buscaba:", original.id, original.displayName);
      LOG("Pistas del reproductor:", disponibles.map((t) => textosDe(t)));
      video.audioListo = true;
    }
    return idioma;
  }

  // Si YouTube ha vuelto a poner otra pista de audio, ponemos la original otra vez.
  function vigilarAudio(player) {
    const original = video.audioOriginal;
    const esOriginal = (t) => contieneTexto(t, [original.id, original.displayName]);
    if (esOriginal(player.getAudioTrack?.())) return;

    const destino = (player.getAvailableAudioTracks?.() || []).find(esOriginal);
    if (destino) {
      player.setAudioTrack(destino);
      LOG("YouTube había vuelto a cambiar el audio — corregido a:", original.displayName);
    }
  }

  // Los objetos de pista de YouTube tienen nombres de campo raros que cambian a menudo.
  // En vez de depender de esos nombres, buscamos el id ("en-US.4") o el nombre visible
  // ("English (US) original") en cualquier texto que haya dentro de la pista.
  function contieneTexto(pista, buscados) {
    const textos = textosDe(pista);
    return buscados.some((b) => b && textos.includes(b));
  }

  // Recoge todos los textos de un objeto, mirando hasta 3 niveles hacia dentro.
  function textosDe(obj, nivel = 0, vistos = new Set(), salida = []) {
    if (!obj || typeof obj !== "object" || nivel > 3 || vistos.has(obj)) return salida;
    vistos.add(obj);
    for (const clave of Object.keys(obj)) {
      let valor;
      try { valor = obj[clave]; } catch { continue; }
      if (typeof valor === "string") salida.push(valor);
      else if (valor && typeof valor === "object" && !(valor instanceof Node)) {
        textosDe(valor, nivel + 1, vistos, salida);
      }
    }
    return salida;
  }

  // ---------- SUBTÍTULOS ----------

  // Los subtítulos automáticos ("asr") siempre están en el idioma en que se habla.
  function idiomaDeSubtitulosAutomaticos(respuesta) {
    const auto = listaSubtitulos(respuesta).find((p) => p.kind === "asr");
    return auto ? base(auto.languageCode) : null;
  }

  function ponerSubtitulos(player, respuesta, idioma) {
    const delIdioma = listaSubtitulos(respuesta).filter((p) => base(p.languageCode) === idioma);
    if (delIdioma.length === 0) {
      LOG("Este vídeo no tiene subtítulos en", idioma);
      return true; // no hay nada más que hacer
    }

    // Preferimos los subtítulos hechos a mano; si no hay, los automáticos.
    const elegida = delIdioma.find((p) => p.kind !== "asr") || delIdioma[0];
    const esAuto = elegida.kind === "asr";

    player.loadModule?.("captions");
    const lista = player.getOption?.("captions", "tracklist") || [];
    const enReproductor =
      lista.find((t) => t.languageCode === elegida.languageCode && (t.kind === "asr") === esAuto) ||
      lista.find((t) => t.languageCode === elegida.languageCode);

    let pista;
    if (enReproductor) {
      pista = { ...enReproductor };
    } else if (video.intentos >= 3) {
      // La lista del reproductor sigue vacía: le pedimos la pista directamente.
      pista = { languageCode: elegida.languageCode };
      if (esAuto) pista.kind = "asr";
    } else {
      return false; // el módulo de subtítulos aún carga: reintentamos en 1 s
    }

    delete pista.translationLanguage; // nunca traducidos
    player.setOption("captions", "track", pista);
    LOG("Subtítulos puestos en:", elegida.languageCode, esAuto ? "(automáticos)" : "(oficiales)");

    video.pista = pista;
    video.vigilarHasta = Date.now() + 10000;
    return true;
  }

  // Durante unos segundos, si YouTube cambia los subtítulos a otro idioma o los traduce
  // (lo hace si en un vídeo anterior usaste subtítulos en otro idioma), los corregimos.
  // Si los subtítulos están apagados (tecla C), no hacemos nada.
  function vigilarSubtitulos(player) {
    if (!video.pista) return;
    const actual = player.getOption?.("captions", "track");
    if (!actual || !actual.languageCode) return; // apagados

    const traducidos = !!actual.translationLanguage;
    const otroIdioma = base(actual.languageCode) !== video.idioma;
    if (traducidos || otroIdioma) {
      player.setOption("captions", "track", video.pista);
      LOG("YouTube había puesto los subtítulos en",
        actual.languageCode + (traducidos ? " traducidos" : ""), "— corregido a", video.idioma);
    }
  }

  // Para depurar: muestra los datos del vídeo que parecen tener que ver con el idioma.
  function mostrarPistasDeIdioma(respuesta) {
    const encontrados = [];
    const recorrer = (obj, ruta, nivel) => {
      if (!obj || typeof obj !== "object" || nivel > 6 || encontrados.length >= 20) return;
      for (const [clave, valor] of Object.entries(obj)) {
        if (clave === "streamingData" || clave === "translationLanguages" || clave === "captionTracks") continue;
        const r = ruta + "." + clave;
        if (/lang|locale|audio/i.test(clave) && (typeof valor === "string" || typeof valor === "boolean")) {
          encontrados.push(r + " = " + valor);
        } else if (valor && typeof valor === "object") {
          recorrer(valor, r, nivel + 1);
        }
      }
    };
    recorrer(respuesta, "respuesta", 0);
    LOG("Datos de idioma encontrados en el vídeo:", encontrados);
    LOG("Subtítulos disponibles:", listaSubtitulos(respuesta).map((p) => p.languageCode + (p.kind ? " (" + p.kind + ")" : "")));
  }

  function listaSubtitulos(respuesta) {
    return respuesta?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  }

  function base(codigo) {
    return (codigo || "").split(/[.\-_]/)[0].toLowerCase();
  }
})();
