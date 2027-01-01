/* Link unico (es. primo assessment REDs): elenco dei questionari da compilare e dei link per inviare i referti, con lo
   stato di ciascuno. Il codice del link è dopo «#»: il browser non lo invia al sito che ospita la pagina; verso
   l'archivio esterno si usa la sua impronta SHA-256. L'archivio conserva solo i nomi delle voci e i loro link. */
(function () {
  "use strict";
  const C = window.CONFIG_QUESTIONARI;
  const contenuto = document.getElementById("contenuto");
  const codice = decodeURIComponent((location.hash || "").slice(1)).split("/")[0];

  function el(tag, attributi, ...figli) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attributi || {})) {
      if (k === "testo") e.textContent = v;
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    figli.flat(Infinity).forEach(f => f != null && f !== false && e.append(f));
    return e;
  }
  function messaggio(testo, classe) { contenuto.replaceChildren(el("div", { class: classe || "fine" }, el("p", { testo }))); }
  async function impronta(t) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
    return Array.from(h, b => b.toString(16).padStart(2, "0")).join("");
  }
  async function rpc(funzione, dati) {
    const r = await fetch(`${C.supabaseUrl}/rest/v1/rpc/${funzione}`, {
      method: "POST", headers: { apikey: C.chiavePubblica, "Content-Type": "application/json" }, body: JSON.stringify(dati) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  // solo link verso le pagine di questo stesso sito (questionari ed esami)
  function sicuro(link) {
    try {
      const u = new URL(link, location.href);
      return u.origin === location.origin ? u.href : null;
    } catch (e) { return null; }
  }

  function mostra(dati) {
    if (dati.studio) document.getElementById("studio").textContent = dati.studio;
    if (dati.titolo) { document.getElementById("titolo").textContent = dati.titolo; document.title = dati.titolo; }
    const voci = dati.voci || [];
    const fatte = voci.filter(v => v.stato === "fatto").length;
    const elenco = el("ol", { class: "percorso" }, voci.map((v, i) => {
      const link = sicuro(v.link);
      const fatto = v.stato === "fatto", scaduto = v.stato === "scaduto";
      const esami = v.tipo === "esami";
      const etichetta = fatto ? (esami ? "✓ Inviato" : "✓ Compilato") : scaduto ? "Scaduto" : "Da fare";
      const azione = !link || scaduto || (fatto && !esami) ? null :
        el("a", { class: "pulsante" + (fatto ? " secondario" : ""), href: link, testo: fatto ? "Invia altri file" : esami ? "Carica i referti" : "Compila" });
      return el("li", { class: "voce-percorso" + (fatto ? " fatta" : "") },
        el("div", {}, el("strong", { testo: v.nome }), " ", el("span", { class: "stato-voce" + (fatto ? " ok" : ""), testo: etichetta }),
          v.descrizione ? el("div", { class: "tenue", testo: v.descrizione }) : null),
        azione);
    }));
    contenuto.replaceChildren(
      dati.testo ? el("p", { class: "istruzioni", testo: dati.testo }) : null,
      el("p", { class: "avanzamento-testo", testo: fatte === voci.length && voci.length ? "Hai completato tutto: grazie!" :
        `Completati ${fatte} di ${voci.length}.` }),
      elenco,
      el("p", { class: "tenue", testo: `Link valido fino al ${new Date(dati.scadenza + "T12:00").toLocaleDateString("it-IT")}. ` +
        "Dopo ogni questionario o invio torna a questa pagina (tasto indietro o lo stesso link): lo stato si aggiorna." }));
    try { sessionStorage.setItem("percorso", location.href); } catch (e) { /* navigazione privata */ }
  }

  async function carica() {
    if (!codice) return messaggio("Link incompleto: aprilo per intero dal messaggio ricevuto.");
    if (!window.crypto || !crypto.subtle) return messaggio("Questo browser non consente l'apertura sicura: aggiornalo o usa un altro browser.");
    try {
      const dati = await rpc("percorso_leggi", { p_token: codice.length < 30 ? await impronta(codice) : codice });
      if (!dati) return messaggio("Link non valido. Controlla di averlo aperto per intero.");
      if (dati.stato === "scaduto") return messaggio("Il link è scaduto: se devi ancora completare qualcosa, chiedine uno nuovo allo studio.");
      if (dati.stato !== "aperto") return messaggio("Questo link non è più attivo: contatta lo studio.");
      mostra(dati);
    } catch (e) {
      messaggio("Servizio momentaneamente non raggiungibile: riprova tra qualche minuto. (" + (e && e.message || "errore") + ")", "errore");
    }
  }
  carica();
  // tornando indietro dal questionario la pagina può arrivare dalla cache del browser: si ricarica lo stato
  window.addEventListener("pageshow", ev => { if (ev.persisted) carica(); });
})();
