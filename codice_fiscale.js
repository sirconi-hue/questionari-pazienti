/* Codice fiscale delle persone fisiche (DM 23/12/1976; omocodia: DPR 605/1973 e successive modifiche).
   Calcolo da cognome, nome, sesso, data e luogo di nascita; verifica del carattere di controllo; lettura di data, sesso e
   luogo di nascita. Comuni italiani (anche soppressi) e Stati esteri con il codice catastale: comuni_cf.json, righe
   [codice, nome, provincia o "EE" per l'estero, 1 se attivo]. Usato dal gestionale e dalla pagina pubblica dei pazienti. */
(function (globale) {
  "use strict";
  const DISPARI = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
  const ALFABETO = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const MESI = "ABCDEHLMPRST";
  const OMOCODIA = "LMNPQRSTUV";
  const FORMA = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;
  const POSIZIONI_OMOCODIA = [6, 7, 9, 10, 12, 13, 14];

  const normalizza = t => (t || "").replace(/\s/g, "").toUpperCase();
  const semplice = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z]/g, "");

  function controllo(primi15) {
    let somma = 0;
    for (let i = 0; i < 15; i++) {
      const c = primi15[i];
      somma += i % 2 === 0 ? DISPARI[ALFABETO.indexOf(c)] : (/\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65);
    }
    return String.fromCharCode(65 + somma % 26);
  }
  const valido = cf => FORMA.test(cf) && controllo(cf.slice(0, 15)) === cf[15];
  // forma base: le cifre sostituite per omocodia tornano numeri
  const deomocodia = cf => [...cf].map((c, i) => POSIZIONI_OMOCODIA.includes(i) && OMOCODIA.includes(c) ? String(OMOCODIA.indexOf(c)) : c).join("");

  function lettere(t) {
    const s = semplice(t);
    return [[...s].filter(c => !"AEIOU".includes(c)), [...s].filter(c => "AEIOU".includes(c))];
  }
  function codiceCognome(t) { const [c, v] = lettere(t); return [...c, ...v, "X", "X", "X"].slice(0, 3).join(""); }
  function codiceNome(t) {
    let [c, v] = lettere(t);
    if (c.length >= 4) c = [c[0], c[2], c[3]];
    return [...c, ...v, "X", "X", "X"].slice(0, 3).join("");
  }

  /* data ISO (AAAA-MM-GG), sesso "M"/"F", codice catastale del luogo di nascita */
  function calcola(cognome, nome, dataIso, sesso, codiceLuogo) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataIso || "");
    if (!m || !/^[MF]$/.test(sesso || "") || !/^[A-Z]\d{3}$/.test(codiceLuogo || "") || !semplice(cognome) || !semplice(nome)) return "";
    const giorno = Number(m[3]) + (sesso === "F" ? 40 : 0);
    const base = codiceCognome(cognome) + codiceNome(nome) + m[1].slice(2) + MESI[Number(m[2]) - 1] + String(giorno).padStart(2, "0") + codiceLuogo;
    return base + controllo(base);
  }

  /* {data: "AAAA-MM-GG", sesso, codiceLuogo} oppure null; il secolo è il più recente che non cade nel futuro */
  function leggi(cf, oggi) {
    cf = normalizza(cf);
    if (!FORMA.test(cf)) return null;
    const b = deomocodia(cf);
    let giorno = Number(b.slice(9, 11));
    const sesso = giorno > 40 ? "F" : "M";
    if (giorno > 40) giorno -= 40;
    const mese = MESI.indexOf(b[8]) + 1;
    const aa = Number(b.slice(6, 8));
    oggi = oggi || new Date();
    let anno = 2000 + aa;
    if (anno > oggi.getFullYear()) anno -= 100;
    let d = new Date(Date.UTC(anno, mese - 1, giorno));
    if (giorno < 1 || d.getUTCMonth() !== mese - 1) return { errore: "data", sesso };
    if (d > oggi) { anno -= 100; d = new Date(Date.UTC(anno, mese - 1, giorno)); }
    const iso = `${anno}-${String(mese).padStart(2, "0")}-${String(giorno).padStart(2, "0")}`;
    return { data: iso, sesso, codiceLuogo: b.slice(11, 15) };
  }

  // ------------------------------------------------------------------ comuni e Stati esteri
  let comuni = null, inCaricamento = null;
  function carica(url) {
    if (comuni) return Promise.resolve(comuni);
    if (!inCaricamento) inCaricamento = fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(righe => (comuni = righe)).catch(e => { inCaricamento = null; throw e; });
    return inCaricamento;
  }
  const etichetta = r => r[2] === "EE" ? r[1] : `${r[1]} (${r[2]})`;
  const perCodice = codice => comuni ? (comuni.find(r => r[0] === codice && r[3]) || comuni.find(r => r[0] === codice) || null) : null;

  /* "Brescia", "Brescia (BS)", "brescia bs" → righe che corrispondono (prima gli attivi) */
  function cerca(testo) {
    if (!comuni) return [];
    const t = (testo || "").trim();
    const m = /^(.*?)[\s,]*\(?\b([A-Za-z]{2}|EE)\)?$/.exec(t);
    const prova = (nome, prov) => comuni.filter(r => semplice(r[1]) === semplice(nome) && (!prov || r[2] === prov.toUpperCase()));
    let trovati = prova(t);
    if (!trovati.length && m && m[1]) trovati = prova(m[1], m[2]);
    const attivi = trovati.filter(r => r[3]);
    return attivi.length ? attivi : trovati;
  }

  globale.CodiceFiscale = { normalizza, valido, controllo, calcola, leggi, codiceCognome, codiceNome, deomocodia,
                            carica, cerca, perCodice, etichetta, elenco: () => comuni };
})(typeof window !== "undefined" ? window : globalThis);
