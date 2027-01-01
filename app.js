/* Compilazione di un questionario dello studio.
   Il codice personale è nella parte del link dopo «#»: il browser non lo invia al sito che ospita la pagina.
   Le risposte vengono cifrate qui, sul telefono, con la chiave pubblica dello studio (RSA-OAEP 2048/SHA-256 +
   AES-GCM 256): l'archivio esterno conserva solo dati illeggibili, che solo il computer dello studio può decifrare. */
(function () {
  "use strict";
  const C = window.CONFIG_QUESTIONARI;
  const contenuto = document.getElementById("contenuto");
  const token = decodeURIComponent((location.hash || "").slice(1));

  function el(tag, attributi, ...figli) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attributi || {})) {
      if (k === "testo") e.textContent = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    figli.flat(Infinity).forEach(f => f != null && e.append(f));
    return e;
  }
  function messaggio(testo, classe) { contenuto.replaceChildren(el("div", { class: classe || "fine" }, el("p", { testo }))); }

  // aperto dalla pagina del link unico (percorso): pulsante per tornare all'elenco
  function tornaAlPercorso() {
    let url = null;
    try { url = sessionStorage.getItem("percorso"); } catch (e) { /* navigazione privata */ }
    try { if (!url || new URL(url).origin !== location.origin) return; } catch (e) { return; }
    const a = document.createElement("a"); a.href = url; a.className = "pulsante torna-percorso"; a.textContent = "Torna all'elenco";
    (document.querySelector("#contenuto .fine") || document.getElementById("contenuto")).append(a);
  }
  async function rpc(funzione, dati) {
    const r = await fetch(`${C.supabaseUrl}/rest/v1/rpc/${funzione}`, {
      // la chiave pubblicabile (sb_publishable_…) va solo nell'intestazione apikey, non come «Authorization: Bearer»
      method: "POST", headers: { apikey: C.chiavePubblica, "Content-Type": "application/json" }, body: JSON.stringify(dati) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  async function cifra(chiaveJwk, risposte) {
    const pubblica = await crypto.subtle.importKey("jwk", chiaveJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, new TextEncoder().encode(JSON.stringify(risposte)));
    const k = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pubblica, await crypto.subtle.exportKey("raw", aes));
    return JSON.stringify({ v: 1, k: b64(k), iv: b64(iv), c: b64(c) });
  }

  function domanda(d, n) {
    const fs = el("fieldset", { "data-id": d.id, "data-tipo": d.tipo }, el("legend", {}, el("span", { class: "numero", testo: n + "." }), d.testo));
    const radio = (i, etichetta) => el("label", {}, el("input", { type: "radio", name: d.id, value: String(i) }), etichetta);
    if (d.tipo === "scala") {
      fs.append(el("div", { class: "scala" }, d.opzioni.map((e, i) => radio(i, d.id === "q1" ? e : String(i)))),
                el("div", { class: "estremi" }, el("span", { testo: d.min || "" }), el("span", { testo: d.max || "" })));
    } else if (d.tipo === "sezioni") {
      d.gruppi.forEach(([titolo, a, b]) => fs.append(el("div", { class: "gruppo", testo: titolo }),
        el("div", { class: "scelte" }, d.opzioni.slice(a, b).map((e, j) => radio(a + j, e.split(": ").slice(1).join(": ") || e)))));
    } else if (d.tipo === "multipla") {
      fs.append(el("div", { class: "scelte" }, d.opzioni.map((e, i) =>
        el("label", {}, el("input", { type: "checkbox", name: d.id, value: String(i) }), e))));
    } else if (d.tipo === "numero") {
      fs.append(el("div", { class: "campo" }, el("input", { type: "text", inputmode: "decimal", name: d.id }), " " + (d.unita || "")));
    } else if (d.tipo === "testo") {
      fs.append(el("div", { class: "campo" }, el("input", { type: "text", name: d.id, maxlength: "500" })));
    } else {
      fs.append(el("div", { class: "scelte" }, d.opzioni.map((e, i) => radio(i, e))));
    }
    return fs;
  }

  // risposta di una domanda: indice (scelta), elenco di indici (multipla), numero o testo; null se assente
  function valore(form, d) {
    if (d.tipo === "multipla") {
      const v = [...form.querySelectorAll(`input[name="${d.id}"]:checked`)].map(e => Number(e.value));
      return v.length ? v : null;
    }
    if (d.tipo === "numero" || d.tipo === "testo") {
      const t = (form.querySelector(`input[name="${d.id}"]`).value || "").trim();
      if (!t) return null;
      if (d.tipo === "testo") return t.slice(0, 500);
      const n = Number(t.replace(",", "."));
      return Number.isFinite(n) ? n : null;
    }
    const s = form.querySelector(`input[name="${d.id}"]:checked`);
    return s ? Number(s.value) : null;
  }

  // domande condizionali (LEAF-Q): «se» indica la risposta precedente che le fa comparire
  function visibile(form, def, d, risposte) {
    let c = d.se;
    while (c) {
      const padre = def.domande.find(x => x.id === c.id);
      if (padre && !visibile(form, def, padre, risposte)) return false;
      const v = c.id in risposte ? risposte[c.id] : null;
      if (c.in && !c.in.includes(v)) return false;
      if (c.non_in && (v === null || (Array.isArray(v) && !v.length) || c.non_in.some(x => JSON.stringify(x) === JSON.stringify(v)))) return false;
      if (c.contiene !== undefined && !(Array.isArray(v) && v.includes(c.contiene))) return false;
      c = c.e;
    }
    return true;
  }

  function modulo(dati) {
    const def = dati.definizione;
    document.title = def.nome;
    document.getElementById("titolo").textContent = def.titolo;
    document.getElementById("studio").textContent = dati.studio || "";
    const lato = { Destro: "destro", Sinistro: "sinistro", Bilaterale: "entrambi i lati" }[dati.lato];
    const istr = el("p", { class: "istruzioni", testo: def.istruzioni + " " });
    if (lato) istr.append(el("strong", { testo: `Lato da considerare: ${lato}.` }));
    const errore = el("p", { class: "errore", hidden: true });
    const titoliSezione = Object.fromEntries((def.sezioni || []).map(([t, primo]) => [primo, t]));
    const form = el("form", {}, def.domande.map((d, i) => [
      titoliSezione[d.id] ? el("h2", { class: "sezione", testo: titoliSezione[d.id] }) : null, domanda(d, i + 1)]));
    const invia = el("button", { type: "submit", testo: "Invia le risposte" });
    form.append(invia, el("p", { class: "tenue", testo: "Le risposte vengono cifrate sul tuo telefono e può leggerle solo lo studio." }));
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const tutte = leggi(), risposte = {};
      def.domande.forEach(d => { if (d.id in tutte && visibile(form, def, d, tutte)) risposte[d.id] = tutte[d.id]; });
      const richieste = def.per_domanda
        ? def.domande.filter(d => d.obbligatoria !== false && visibile(form, def, d, tutte)) : def.domande;
      const mancanti = def.domande.map((d, i) => [d, i + 1]).filter(([d]) => richieste.includes(d) && !(d.id in risposte));
      form.querySelectorAll("fieldset").forEach(f => f.classList.toggle("manca", mancanti.some(([d]) => d.id === f.dataset.id)));
      if ((def.tutte_obbligatorie || def.per_domanda) && mancanti.length) {
        errore.textContent = "Rispondi a tutte le domande (mancano: " + mancanti.map(m => m[1]).join(", ") + ").";
      } else if (mancanti.length * 2 > def.domande.length) {
        errore.textContent = "Rispondi ad almeno metà delle domande.";
      } else {
        invia.disabled = true; invia.textContent = "Invio…";
        try {
          const esito = await rpc("questionario_invia", { p_token: token, p_cifrato: await cifra(dati.chiave, risposte) });
          if (esito === "ok") { messaggio("Grazie! Le risposte sono state inviate allo studio. Puoi chiudere questa pagina."); tornaAlPercorso(); window.scrollTo(0, 0); return; }
          errore.textContent = "Il questionario non è più compilabile (già inviato o scaduto).";
        } catch (e) {
          errore.textContent = "Invio non riuscito: controlla la connessione e riprova. Le risposte restano qui.";
        }
        invia.disabled = false; invia.textContent = "Invia le risposte";
      }
      errore.hidden = false; errore.scrollIntoView({ block: "center" });
    });
    const leggi = () => {
      const r = {};
      def.domande.forEach(d => { const v = valore(form, d); if (v !== null) r[d.id] = v; });
      return r;
    };
    const aggiorna = () => {
      const r = leggi();
      def.domande.forEach(d => { form.querySelector(`fieldset[data-id="${d.id}"]`).hidden = !visibile(form, def, d, r); });
    };
    form.addEventListener("change", aggiorna);
    form.addEventListener("input", aggiorna);
    contenuto.replaceChildren(istr, errore, form);
    aggiorna();
  }

  (async () => {
    if (!token) return messaggio("Link incompleto: aprilo per intero dal messaggio ricevuto.");
    if (!window.crypto || !crypto.subtle) return messaggio("Questo browser non consente la compilazione sicura: aggiornalo o usa un altro browser.");
    try {
      const dati = await rpc("questionario_leggi", { p_token: token });
      if (!dati) return messaggio("Link non valido. Controlla di averlo aperto per intero.");
      if (dati.stato === "fatto") { messaggio("Questo questionario è già stato compilato. Grazie."); return tornaAlPercorso(); }
      if (dati.stato === "scaduto") return messaggio("Il link è scaduto: se devi ancora compilare il questionario, chiedine uno nuovo allo studio.");
      modulo(dati);
    } catch (e) {
      messaggio("Servizio momentaneamente non raggiungibile: riprova tra qualche minuto. (" + (e && e.message || "errore") + ")", "errore");
    }
  })();
})();
