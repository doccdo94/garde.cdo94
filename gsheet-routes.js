// ============================================================
// EXPORT VERS LE GOOGLE SHEET « Garde praticien 94 » (compte doc.cdo94@gmail.com)
// ============================================================
// Remplace le téléchargement Excel : les inscriptions de l'année sont écrites
// directement dans l'onglet de l'année (« 2027 », « Gardes 2027 »…).
//
// Principes de sécurité :
//  - les colonnes sont retrouvées par leur EN-TÊTE (RPPS, NOM, Prénom, Adresse Mail…),
//    jamais par une lettre fixe : on peut déplacer une colonne dans le Sheet ;
//  - les lignes sont retrouvées par la DATE écrite dans le Sheet (colonne « Date du Jour ») ;
//    une date a deux lignes (a / b), dans l'ordre où elles apparaissent ;
//  - un praticien déjà présent sur une ligne y reste (on rafraîchit ses coordonnées) ;
//    un nouvel inscrit va sur une ligne VIDE de sa date, jamais sur une ligne occupée ;
//  - une ligne occupée par quelqu'un qui n'est plus inscrit (annulation, saisie manuelle)
//    n'est PAS effacée : elle est signalée « à vérifier » ;
//  - seules les colonnes praticien sont écrites : dates, semaines, couleurs, « Tel Cabinet »,
//    « Nom Porte », « Infos complémentaires »… ne sont jamais touchées.
//
// Variables d'environnement (Render) :
//   GSHEET_GARDES_ID            id du Sheet (la partie entre /d/ et /edit dans son URL)
//   GOOGLE_SERVICE_ACCOUNT_JSON contenu complet du fichier JSON de la clé du compte de service
// Le Sheet doit être partagé en « Éditeur » avec l'adresse client_email de ce compte de service.
// ============================================================

const { JWT } = require('google-auth-library');

module.exports = function (app, { pool, requireAuth, resolveAnnee }) {
  const SHEET_ID = (process.env.GSHEET_GARDES_ID || '').trim();
  const API = 'https://sheets.googleapis.com/v4/spreadsheets';

  // ---------- Authentification (compte de service) ----------
  let client = null;
  function getClient() {
    if (client) return client;
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON absente sur Render');
    let sa;
    try { sa = JSON.parse(raw); } catch (e) { throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON : JSON invalide'); }
    client = new JWT({
      email: sa.client_email,
      key: String(sa.private_key || '').replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    client._saEmail = sa.client_email;
    return client;
  }

  async function sheetsFetch(url, options = {}) {
    const { token } = await getClient().getAccessToken();
    const r = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const txt = await r.text();
    if (!r.ok) {
      if (r.status === 403 || r.status === 404) {
        throw new Error(`Accès au Sheet refusé (${r.status}). Vérifiez GSHEET_GARDES_ID et que le Sheet est partagé en Éditeur avec ${client && client._saEmail}`);
      }
      throw new Error(`Google Sheets ${r.status} : ${txt.slice(0, 300)}`);
    }
    return txt ? JSON.parse(txt) : {};
  }

  // ---------- Outils ----------
  const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
  const colLetter = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const quoteSheet = t => `'${String(t).replace(/'/g, "''")}'`;
  const keyOf = d => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);

  // Colonnes praticien reconnues par leur en-tête (ordre = du plus spécifique au plus large)
  const COLONNES = [
    { key: 'date',        test: h => h === 'date du jour' || h === 'date' || h === 'date de garde' || h.startsWith('date du jour') },
    { key: 'rpps',        test: h => h.includes('rpps') },
    { key: 'nom',         test: h => h === 'nom' || h === 'nom du praticien' || h === 'nom praticien' },
    { key: 'prenom',      test: h => h === 'prenom' || h.startsWith('prenom ') },
    { key: 'email',       test: h => /mail|courriel/.test(h) },
    { key: 'telephone',   test: h => !h.includes('cabinet') && (/portable|mobile/.test(h) || h === 'tel' || h === 'telephone') },
    { key: 'type_voie',   test: h => /^type (de )?(la )?voie/.test(h) },
    { key: 'nom_voie',    test: h => /^(nom|libelle) (de )?(la )?voie/.test(h) },
    { key: 'numero',      test: h => /^(numero|n°|no|num)\.?( (de |dans la )?(la )?voie)?$/.test(h) },
    { key: 'voie',        test: h => h === 'voie' || h === 'rue' || h === 'adresse' },
    { key: 'code_postal', test: h => h === 'code postal' || h === 'cp' },
    { key: 'ville',       test: h => h === 'ville' || h === 'commune' },
    { key: 'etage',       test: h => h.startsWith('etage') },
    { key: 'code_entree', test: h => h.includes('code') && h.includes('entree') },
  ];

  function mapperEntetes(ligne) {
    const map = {};
    (ligne || []).forEach((cell, i) => {
      const h = norm(cell);
      if (!h) return;
      const c = COLONNES.find(c => map[c.key] === undefined && c.test(h));
      if (c) map[c.key] = i;
    });
    return map;
  }

  const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
  function lireDate(v) {
    const s = norm(v);
    if (!s) return null;
    let m;
    const fmt = (y, mo, d) => `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return fmt(m[1], m[2], m[3]);
    if ((m = s.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; return fmt(y, m[2], m[1]); }
    if ((m = s.match(/(\d{1,2})(?:er)? (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) (\d{4})/))) return fmt(m[3], MOIS[m[2]], m[1]);
    if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000); return d.toISOString().slice(0, 10); }
    return null;
  }

  // « avenue de Paris » → { type: 'Avenue', nom: 'de Paris' }. Sans type reconnu, tout va dans le nom.
  const TYPES_VOIE = {
    rue: 'Rue', r: 'Rue', avenue: 'Avenue', av: 'Avenue', ave: 'Avenue', boulevard: 'Boulevard', bd: 'Boulevard', bld: 'Boulevard', bvd: 'Boulevard',
    place: 'Place', pl: 'Place', allee: 'Allée', allees: 'Allées', all: 'Allée', impasse: 'Impasse', imp: 'Impasse', chemin: 'Chemin', ch: 'Chemin', che: 'Chemin',
    route: 'Route', rte: 'Route', quai: 'Quai', cours: 'Cours', crs: 'Cours', square: 'Square', sq: 'Square', villa: 'Villa', cite: 'Cité',
    passage: 'Passage', pas: 'Passage', sentier: 'Sentier', sente: 'Sente', ruelle: 'Ruelle', residence: 'Résidence', res: 'Résidence',
    parc: 'Parc', promenade: 'Promenade', esplanade: 'Esplanade', hameau: 'Hameau', mail: 'Mail', faubourg: 'Faubourg', fg: 'Faubourg',
    chaussee: 'Chaussée', parvis: 'Parvis', venelle: 'Venelle', galerie: 'Galerie', 'rond-point': 'Rond-point', rpt: 'Rond-point',
    voie: 'Voie', 'lieu-dit': 'Lieu-dit', ld: 'Lieu-dit', domaine: 'Domaine', lotissement: 'Lotissement', zone: 'Zone', za: 'ZA', zac: 'ZAC', zi: 'ZI',
  };
  function decouperVoie(voie, numero) {
    let v = String(voie || '').trim().replace(/\s+/g, ' ');
    // « 12 bis rue X » saisi dans la voie alors que le numéro est déjà à part
    const num = String(numero || '').trim();
    if (num && norm(v).startsWith(norm(num) + ' ')) v = v.slice(num.length).trim();
    v = v.replace(/^,\s*/, '');
    const m = v.match(/^([^\s.,]+)\.?[\s,]+(.+)$/);
    if (m) {
      const type = TYPES_VOIE[norm(m[1])];
      if (type) return { type, nom: m[2].trim() };
    }
    return { type: '', nom: v };
  }

  // Options du menu déroulant d'une colonne (validation « liste » ou « liste d'une plage »)
  async function lireOptionsMenu(titreOnglet, col, premiereLigne) {
    const plage = `${quoteSheet(titreOnglet)}!${colLetter(col)}${premiereLigne}:${colLetter(col)}1000`;
    const r = await sheetsFetch(`${API}/${SHEET_ID}?ranges=${encodeURIComponent(plage)}` +
      `&fields=${encodeURIComponent('sheets(data(rowData(values(dataValidation))))')}`);
    const rowData = ((((r.sheets || [])[0] || {}).data || [])[0] || {}).rowData || [];
    const options = new Set(), cache = {};
    for (const row of rowData) {
      const dv = ((row.values || [])[0] || {}).dataValidation;
      if (!dv || !dv.condition) continue;
      const vals = (dv.condition.values || []).map(v => String(v.userEnteredValue || '').trim()).filter(Boolean);
      if (dv.condition.type === 'ONE_OF_LIST') vals.forEach(v => options.add(v));
      else if (dv.condition.type === 'ONE_OF_RANGE' && vals[0]) {
        const ref = vals[0].replace(/^=/, '').replace(/\$/g, '');
        if (!cache[ref]) {
          const v = await sheetsFetch(`${API}/${SHEET_ID}/values/${encodeURIComponent(ref)}`);
          cache[ref] = (v.values || []).flat().map(x => String(x).trim()).filter(Boolean);
        }
        cache[ref].forEach(v => options.add(v));
      }
    }
    return [...options];
  }

  // Type calculé (« Avenue ») → option exacte du menu (« AVENUE », « Av. », « AV »…), ou null si absente
  function versOptionMenu(type, options) {
    const canon = t => { const n = norm(t).replace(/\.$/, ''); return norm(TYPES_VOIE[n] || n); };
    const cible = canon(type);
    return options.find(o => norm(o) === norm(type)) || options.find(o => canon(o) === cible) || null;
  }

  function valeursPraticien(i) {
    const voie = decouperVoie(i.praticien_voie, i.praticien_numero);
    return {
      type_voie: voie.type, nom_voie: voie.nom,
      rpps: digits(i.praticien_rpps), nom: i.praticien_nom || '', prenom: i.praticien_prenom || '',
      email: i.praticien_email || '', telephone: i.praticien_telephone || '',
      numero: i.praticien_numero || '', voie: i.praticien_voie || '',
      code_postal: i.praticien_code_postal || '', ville: i.praticien_ville || '',
      etage: i.praticien_etage || '', code_entree: i.praticien_code_entree || '',
    };
  }

  // ---------- Cœur : calcule (et écrit si demandé) ----------
  async function exporterVersSheet(year, ecrire) {
    if (!SHEET_ID) throw new Error('GSHEET_GARDES_ID absente sur Render');

    // 1. Onglet de l'année
    const meta = await sheetsFetch(`${API}/${SHEET_ID}?fields=properties.title,sheets.properties(sheetId,title)`);
    const onglets = (meta.sheets || []).map(s => s.properties);
    const y = String(year);
    let onglet = onglets.find(o => norm(o.title) === y)
      || onglets.filter(o => new RegExp(`(^|\\D)${y}(\\D|$)`).test(o.title));
    if (Array.isArray(onglet)) {
      if (onglet.length > 1) throw new Error(`Plusieurs onglets correspondent à ${y} : ${onglet.map(o => o.title).join(', ')}. Renommez-en un exactement « ${y} ».`);
      onglet = onglet[0];
    }
    if (!onglet) throw new Error(`Aucun onglet « ${y} » dans « ${meta.properties.title} ». Onglets présents : ${onglets.map(o => o.title).join(', ')}`);

    // 2. Contenu de l'onglet
    const plage = `${quoteSheet(onglet.title)}!A1:AZ1000`;
    const val = await sheetsFetch(`${API}/${SHEET_ID}/values/${encodeURIComponent(plage)}?valueRenderOption=FORMATTED_VALUE`);
    const lignes = val.values || [];

    // 3. Ligne d'en-têtes = celle (parmi les 15 premières) qui reconnaît le plus de colonnes
    let hIdx = -1, cols = {};
    for (let r = 0; r < Math.min(15, lignes.length); r++) {
      const m = mapperEntetes(lignes[r]);
      if (Object.keys(m).length > Object.keys(cols).length) { cols = m; hIdx = r; }
    }
    if (hIdx < 0 || cols.date === undefined) throw new Error(`Colonne « Date du Jour » introuvable dans l'onglet « ${onglet.title} »`);
    if (cols.nom === undefined && cols.rpps === undefined) throw new Error(`Colonnes praticien (NOM / RPPS) introuvables dans l'onglet « ${onglet.title} »`);

    // 3 bis. « Type de voie » en menu déroulant : on lit ses options pour écrire la valeur exacte
    const optionsTypeVoie = cols.type_voie !== undefined ? await lireOptionsMenu(onglet.title, cols.type_voie, hIdx + 2) : [];

    // 4. Lignes de chaque date (dans l'ordre du Sheet : a puis b)
    const lignesParDate = {};
    for (let r = hIdx + 1; r < lignes.length; r++) {
      const d = lireDate((lignes[r] || [])[cols.date]);
      if (!d || d.slice(0, 4) !== y) continue;
      (lignesParDate[d] = lignesParDate[d] || []).push(r);
    }

    // 5. Inscriptions de l'année (ordre d'inscription)
    const insc = (await pool.query(
      'SELECT * FROM inscriptions WHERE EXTRACT(YEAR FROM date_garde)=$1 ORDER BY date_garde ASC, created_at ASC, id ASC', [year])).rows;
    const parDate = {};
    insc.forEach(i => { const k = keyOf(i.date_garde); (parDate[k] = parDate[k] || []).push(i); });

    const cell = (r, key) => cols[key] === undefined ? '' : String((lignes[r] || [])[cols[key]] || '').trim();
    const occupee = r => !!(digits(cell(r, 'rpps')) || cell(r, 'nom') || cell(r, 'email'));
    const memePraticien = (r, i) => {
      const rp = digits(cell(r, 'rpps')), em = norm(cell(r, 'email'));
      return (rp && rp === digits(i.praticien_rpps)) || (em && em === norm(i.praticien_email));
    };

    const ecritures = [];   // { r, i, nouveau }
    const rapport = { nouveaux: [], mis_a_jour: [], sans_place: [], dates_absentes: [], a_verifier: [], type_voie_hors_menu: [], feries_dimanche_vides: [] };
    const effacements = [];   // lignes du bloc férié à vider (jour férié = dimanche)
    const libelle = i => `${i.praticien_nom} ${i.praticien_prenom}`.trim();
    const dateFr = k => k.split('-').reverse().join('/');

    const toutesDates = new Set([...Object.keys(parDate), ...Object.keys(lignesParDate)]);
    for (const k of [...toutesDates].sort()) {
      const inscs = parDate[k] || [];
      let rows = lignesParDate[k] || [];
      // Jour férié tombant un dimanche : la date apparaît dans les deux blocs. Consigne du Sheet :
      // « ne pas remplir si le jour tombe un dimanche » → on remplit le bloc DIMANCHES (2 dernières lignes).
      // Les lignes du bloc férié sont vidées si elles ne contiennent qu'un praticien de cette date (copie de l'app).
      if (rows.length > 2 && new Date(k + 'T12:00:00Z').getUTCDay() === 0) {
        const ferie = rows.slice(0, rows.length - 2);
        rows = rows.slice(-2);
        for (const r of ferie) {
          if (!occupee(r)) continue;
          if (inscs.some(i => memePraticien(r, i))) {
            effacements.push(r);
            rapport.feries_dimanche_vides.push(`${dateFr(k)} ligne ${r + 1} (bloc jours fériés) — ${cell(r, 'nom')} déplacé dans le bloc DIMANCHES`);
          } else rapport.a_verifier.push(`${dateFr(k)} ligne ${r + 1} — ${cell(r, 'nom')} ${cell(r, 'prenom')} : jour férié tombant un dimanche, ligne à vider à la main`.trim());
        }
      }
      if (inscs.length && !rows.length) {
        inscs.forEach(i => rapport.dates_absentes.push(`${dateFr(k)} — ${libelle(i)}`));
        continue;
      }
      const prises = new Set();
      const restants = [];
      for (const i of inscs) {                       // déjà présent → reste sur SA ligne
        const r = rows.find(r => !prises.has(r) && memePraticien(r, i));
        if (r !== undefined) { prises.add(r); ecritures.push({ r, i, nouveau: false }); rapport.mis_a_jour.push(`${dateFr(k)} — ${libelle(i)} (ligne ${r + 1})`); }
        else restants.push(i);
      }
      for (const i of restants) {                    // nouveau → première ligne VIDE de la date
        const r = rows.find(r => !prises.has(r) && !occupee(r));
        if (r !== undefined) { prises.add(r); ecritures.push({ r, i, nouveau: true }); rapport.nouveaux.push(`${dateFr(k)} — ${libelle(i)} (ligne ${r + 1})`); }
        else rapport.sans_place.push(`${dateFr(k)} — ${libelle(i)} : aucune ligne libre pour cette date`);
      }
      rows.filter(r => !prises.has(r) && occupee(r)).forEach(r => {   // ni effacé, ni écrasé
        rapport.a_verifier.push(`${dateFr(k)} ligne ${r + 1} — ${cell(r, 'nom')} ${cell(r, 'prenom')}`.trim() + ' : pas (ou plus) inscrit dans l\'app');
      });
    }

    // 6. Écriture cellule par cellule, uniquement dans les colonnes praticien
    const data = [];
    for (const { r, i } of ecritures) {
      const v = valeursPraticien(i);
      if (optionsTypeVoie.length && v.type_voie) {
        const opt = versOptionMenu(v.type_voie, optionsTypeVoie);
        if (opt) v.type_voie = opt;
        else {   // type absent du menu : pas de valeur invalide, l'adresse entière va dans « Nom de voie »
          rapport.type_voie_hors_menu.push(`${(lignes[r] || [])[cols.date]} — ${libelle(i)} : « ${v.type_voie} » absent du menu, adresse mise dans Nom de voie`);
          v.nom_voie = `${v.type_voie} ${v.nom_voie}`.trim(); v.type_voie = '';
        }
      }
      for (const key of Object.keys(v)) {
        if (cols[key] === undefined) continue;
        if (String(v[key]).normalize('NFC') === cell(r, key).normalize('NFC')) continue;   // inchangé
        if (String(v[key]).trim() === '' && cell(r, key) !== '') continue;   // ne jamais effacer une saisie du Sheet
        data.push({ range: `${quoteSheet(onglet.title)}!${colLetter(cols[key])}${r + 1}`, values: [[v[key]]] });
      }
    }
    for (const r of effacements) {
      for (const key of ['rpps', 'nom', 'prenom', 'email', 'telephone', 'numero', 'type_voie', 'nom_voie', 'voie', 'code_postal', 'ville', 'etage', 'code_entree']) {
        if (cols[key] === undefined || cell(r, key) === '') continue;
        data.push({ range: `${quoteSheet(onglet.title)}!${colLetter(cols[key])}${r + 1}`, values: [['']] });
      }
    }
    if (ecrire && data.length) {
      await sheetsFetch(`${API}/${SHEET_ID}/values:batchUpdate`, {
        method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }

    const colonnesTrouvees = Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, `${colLetter(i)} « ${lignes[hIdx][i]} »`]));
    return {
      success: true, ecrit: !!ecrire, annee: year,
      sheet: meta.properties.title, onglet: onglet.title,
      url: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=${onglet.sheetId}`,
      ligne_entetes: hIdx + 1, colonnes: colonnesTrouvees,
      nb_inscriptions: insc.length, nb_cellules: data.length,
      menu_type_voie: optionsTypeVoie,
      ...rapport,
    };
  }

  // GET  = simulation (rien n'est écrit) — POST = écriture
  app.get('/api/export-gsheet', requireAuth, async (req, res) => {
    try { res.json(await exporterVersSheet(await resolveAnnee(req), false)); }
    catch (e) { console.error('❌ Export Google Sheet (simulation):', e.message); res.status(500).json({ error: e.message }); }
  });

  app.post('/api/export-gsheet', requireAuth, async (req, res) => {
    try {
      const r = await exporterVersSheet(await resolveAnnee(req), true);
      console.log(`📊 Export Google Sheet ${r.annee} → « ${r.onglet} » : ${r.nb_cellules} cellule(s), ${r.nouveaux.length} nouveau(x), ${r.a_verifier.length} à vérifier`);
      res.json(r);
    } catch (e) { console.error('❌ Export Google Sheet:', e.message); res.status(500).json({ error: e.message }); }
  });
};
