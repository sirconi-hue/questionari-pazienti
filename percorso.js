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

  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  async function cifra(chiaveJwk, dati) {   // come i questionari: RSA-OAEP 2048/SHA-256 + AES-GCM 256
    const pubblica = await crypto.subtle.importKey("jwk", chiaveJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, new TextEncoder().encode(JSON.stringify(dati)));
    const k = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pubblica, await crypto.subtle.exportKey("raw", aes));
    return JSON.stringify({ v: 1, k: b64(k), iv: b64(iv), c: b64(c) });
  }

  // Informativa e consenso: finché non sono accettati l'archivio non restituisce questionari e link.
  function consenso(dati, token) {
    if (dati.studio) document.getElementById("studio").textContent = dati.studio;
    const c = dati.consenso || {};
    const testo = el("div", { class: "informativa", tabindex: "0", "aria-label": "Testo dell'informativa" },
      (c.sezioni || []).map(s => [s.titolo ? el("h3", { testo: s.titolo }) : null, (s.paragrafi || []).map(x => el("p", { testo: x }))]));
    const voce = (nome, t, obbl) => el("label", { class: "check voce-consenso" },
      el("input", { type: "checkbox", name: nome, "data-obbligatoria": obbl ? "1" : null }),
      el("span", {}, t, obbl ? el("strong", { class: "obbligatoria", testo: " (obbligatoria)" }) : el("span", { class: "tenue", testo: " (facoltativa)" })));
    const voci = (c.voci || []).map(v => voce(v.chiave, v.testo, v.obbligatoria));
    const nome = el("input", { type: "text", name: "nome", autocomplete: "name", required: true, maxlength: "120" });
    const tutore = c.minore ? el("input", { type: "text", name: "tutore", autocomplete: "name", required: true, maxlength: "120" }) : null;
    const dich = c.minore ? voce("dichiarazione_tutore", c.tutore, true) : null;
    const errore = el("p", { class: "errore", role: "alert", hidden: true });
    const invia = el("button", { type: "submit", class: "pulsante", testo: "Accetto e continuo" });
    const form = el("form", { class: "modulo-consenso", novalidate: true },
      el("fieldset", { class: "scelta-stesso" }, el("legend", { testo: "Consensi" }), voci),
      c.minore ? el("p", { class: "istruzioni", testo: "L'atleta è minorenne: deve accettare un genitore o il tutore." }) : null,
      c.minore ? el("label", { class: "campo" }, "Nome e cognome dell'atleta", nome) :
                 el("label", { class: "campo" }, "Nome e cognome", el("small", { testo: "Vale come firma dell'accettazione." }), nome),
      c.minore ? el("label", { class: "campo" }, "Nome e cognome del genitore o tutore", el("small", { testo: "Vale come firma dell'accettazione." }), tutore) : null,
      c.minore ? el("fieldset", { class: "scelta-stesso" }, dich) : null,
      errore, invia);
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      errore.hidden = true;
      const mancanti = [...form.querySelectorAll("input[data-obbligatoria]")].filter(i => !i.checked);
      const problema = mancanti.length ? "Per continuare servono le voci obbligatorie." :
        nome.value.trim().length < 3 ? "Scrivi nome e cognome." :
        tutore && tutore.value.trim().length < 3 ? "Scrivi nome e cognome del genitore o tutore." : "";
      if (problema) { errore.textContent = problema; errore.hidden = false; (mancanti[0] || nome).focus(); return; }
      const scelte = {};
      (c.voci || []).forEach(v => { scelte[v.chiave] = form.querySelector(`input[name="${v.chiave}"]`).checked; });
      invia.disabled = true; invia.textContent = "Invio…";
      try {
        const esito = await rpc("percorso_consenso", { p_token: token, p_cifrato: await cifra(dati.chiave, {
          versione: c.versione, scelte, nome: nome.value.trim(), tutore: tutore ? tutore.value.trim() : "",
          dichiarazione_tutore: dich ? dich.querySelector("input").checked : false, quando: new Date().toISOString() }) });
        if (esito !== "ok") throw new Error("non accettato dall'archivio");
        carica();
      } catch (e) {
        errore.textContent = "Invio non riuscito: riprova tra poco. (" + (e && e.message || "errore") + ")";
        errore.hidden = false; invia.disabled = false; invia.textContent = "Accetto e continuo";
      }
    });
    contenuto.replaceChildren(
      el("h2", { testo: c.titolo || "Informativa e consenso" }),
      el("p", { class: "istruzioni", testo: "Prima dei questionari leggi l'informativa e indica i consensi. Le voci obbligatorie servono per usare questa pagina; se preferisci, puoi fare tutto in studio." }),
      testo, form,
      el("p", { class: "tenue", testo: "L'accettazione viene cifrata sul tuo dispositivo e può leggerla solo lo studio." }));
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
      const token = codice.length < 30 ? await impronta(codice) : codice;
      const dati = await rpc("percorso_leggi", { p_token: token });
      if (!dati) return messaggio("Link non valido. Controlla di averlo aperto per intero.");
      if (dati.stato === "consenso") return consenso(dati, token);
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
