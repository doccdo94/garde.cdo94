// ========== ADMIN.JS - CDO 94 ==========
let anneeActive = new Date().getFullYear();
let anneeVue = null;        // année affichée dans les vues admin (≠ année active possible)
let anneesConnues = [];     // [{annee, nb_dates, nb_inscriptions, nb_campagnes}]
let inscriptionsData = [];
let datesData = [];
let documentsData = [];
let templatesData = [];
let ongletActif = 'deploiement';
let quillInstances = {};
let quillCampagne = null;

// ========== DEPLOIEMENT STATE ==========
let deployStep = 1;
let uploadResult = null;  // { upload_id, headers, mapping, stats, preview }
let campagneEnCours = null;
let campagneConfig = { annee: '', lien: '', signataire: 'Dr Agnès Danet', sujet: 'Service de garde – Inscription {{ANNEE}}' };

// ========== SESSION EXPIRÉE : RECONNEXION SUR PLACE ==========
// Les sessions sont en mémoire : chaque redémarrage / déploiement Render les efface.
// Avant, la sauvegarde renvoyait 401 et l'admin affichait juste « Erreur » : les
// modifications étaient perdues sans explication. Désormais on redemande le mot de
// passe dans une fenêtre, sans recharger la page, puis on rejoue la requête.
const _fetchOrig = window.fetch.bind(window);
let reconnexionEnCours = null;
window.fetch = async (url, opts) => {
  const r = await _fetchOrig(url, opts);
  const u = typeof url === 'string' ? url : (url && url.url) || '';
  const adminVisible = document.getElementById('admin-screen') && document.getElementById('admin-screen').style.display === 'block';
  if (r.status === 401 && adminVisible && /^\/api\//.test(u) && !/^\/api\/(login|logout|auth-status)/.test(u)) {
    if (await demanderReconnexion()) return _fetchOrig(url, opts);
  }
  return r;
};

function demanderReconnexion() {
  if (reconnexionEnCours) return reconnexionEnCours;
  reconnexionEnCours = new Promise(resolve => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px';
    ov.innerHTML = `<form style="background:#fff;border-radius:12px;padding:24px;max-width:380px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.3)">
      <h3 style="margin:0 0 8px">🔐 Session expirée</h3>
      <p style="font-size:13px;color:#6b7280;margin:0 0 16px">Le serveur a redémarré. Reconnectez-vous : votre travail en cours est conservé et l'action sera relancée.</p>
      <input name="u" placeholder="Identifiant" autocomplete="username" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box">
      <input name="p" type="password" placeholder="Mot de passe" autocomplete="current-password" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box">
      <div class="relog-err" style="color:#dc2626;font-size:13px;min-height:18px;margin-bottom:8px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="btn btn-secondary relog-annuler">Annuler</button>
        <button type="submit" class="btn btn-primary">Se reconnecter</button></div></form>`;
    document.body.appendChild(ov);
    const f = ov.querySelector('form');
    const lu = document.getElementById('login-username'); if (lu && lu.value) f.u.value = lu.value;
    (f.u.value ? f.p : f.u).focus();
    const fin = ok => { ov.remove(); resolve(ok); };
    ov.querySelector('.relog-annuler').onclick = () => fin(false);
    f.onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await _fetchOrig('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: f.u.value, password: f.p.value }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok) fin(true); else ov.querySelector('.relog-err').textContent = d.error || 'Identifiants incorrects';
      } catch (err) { ov.querySelector('.relog-err').textContent = 'Erreur réseau'; }
    };
  }).finally(() => { reconnexionEnCours = null; });
  return reconnexionEnCours;
}

// Insère « Cliquez ici pour vous inscrire » pointant vers {{LIEN_INSCRIPTION}}
// (évite de saisir l'adresse à la main dans la fenêtre du lien de l'éditeur).
function insererLienInscription(q) {
  if (!q) return;
  const range = q.getSelection(true) || { index: q.getLength(), length: 0 };
  const txt = range.length > 0 ? q.getText(range.index, range.length) : 'Cliquez ici pour vous inscrire';
  if (range.length > 0) q.deleteText(range.index, range.length, 'user');
  q.insertText(range.index, txt, { link: '{{LIEN_INSCRIPTION}}', bold: true }, 'user');
  q.setSelection(range.index + txt.length, 0, 'user');
}

// ========== AUTH ==========
document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = document.getElementById('login-btn');
  btn.disabled = true; btn.textContent = 'Connexion...';
  try {
    const r = await fetch('/api/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ username: document.getElementById('login-username').value, password: document.getElementById('login-password').value })});
    const d = await r.json();
    if (r.ok) { document.getElementById('login-screen').style.display='none'; document.getElementById('admin-screen').style.display='block'; initialiser(); }
    else document.getElementById('login-erreur').textContent = d.error || 'Erreur';
  } catch(e) { document.getElementById('login-erreur').textContent = 'Erreur réseau'; }
  btn.disabled = false; btn.textContent = 'Se connecter';
});

async function verifierAuth() {
  try {
    const r = await fetch('/api/auth-status');
    const d = await r.json();
    if (d.authenticated) { document.getElementById('login-screen').style.display='none'; document.getElementById('admin-screen').style.display='block'; anneeActive = d.annee_active; initialiser(); }
  } catch(e){}
}
verifierAuth();

async function deconnexion() { await fetch('/api/logout',{method:'POST'}); location.reload(); }

function initialiser() {
  chargerDeploiement();
}

// ========== SELECTEUR D'ANNEE (vue seule) ==========
// L'année active de l'app (configuration) pilote les valeurs par défaut.
// anneeVue ne change QUE l'affichage : on peut consulter 2026 pendant que 2027 est active.
async function chargerAnnees() {
  try {
    const r = await fetch('/api/annees');
    const d = await r.json();
    anneesConnues = d.annees || [];
    if (d.annee_active) anneeActive = d.annee_active;
  } catch (e) {}
  if (anneeVue === null) anneeVue = anneeActive;
}

function anneeParam() { return anneeVue ? `annee=${anneeVue}` : ''; }

function selecteurAnneeHTML() {
  const liste = anneesConnues.map(a => a.annee);
  if (!liste.includes(anneeActive)) liste.push(anneeActive);
  if (anneeVue && !liste.includes(anneeVue)) liste.push(anneeVue);
  liste.sort((a, b) => a - b);
  const options = liste.map(y => `<option value="${y}" ${y === anneeVue ? 'selected' : ''}>${y}${y === anneeActive ? ' (active)' : ''}</option>`).join('');
  const alerte = anneeVue !== anneeActive
    ? `<span style="color:#b45309;font-size:12px;font-weight:600">👁️ Vue seule — l'année active de l'application reste ${anneeActive}</span>`
    : '';
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 14px;margin-bottom:16px">
    <label style="font-size:13px;font-weight:700;color:#334155">📅 Année affichée</label>
    <select onchange="changerAnneeVue(this.value)" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">${options}</select>
    ${alerte}
  </div>`;
}

function changerAnneeVue(v) {
  anneeVue = parseInt(v);
  if (ongletActif === 'dates') chargerDates();
  else if (ongletActif === 'inscriptions') { chargerStats(); chargerInscriptions(); if (sousOngletInscriptions === 'manuelle') chargerDatesInscriptionManuelle(); }
  else if (ongletActif === 'alertes') chargerAlertes();
}

// ========== MESSAGES ==========
function afficherMessage(texte, type='success') {
  const m = document.createElement('div'); m.className = `message ${type}`; m.textContent = texte;
  document.body.appendChild(m); setTimeout(() => m.remove(), 4000);
}

// ========== ONGLETS ==========
function changerOnglet(nom) {
  ongletActif = nom;
  document.querySelectorAll('.tab').forEach((t,i) => t.classList.toggle('active', ['deploiement','dates','documents','inscriptions','alertes','envois'][i] === nom));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.getElementById(`tab-${nom}`).classList.add('active');
  if (nom === 'deploiement') chargerDeploiement();
  else if (nom === 'dates') chargerDates();
  else if (nom === 'documents') chargerDocumentsEtTemplates();
  else if (nom === 'inscriptions') { chargerStats(); chargerInscriptions(); if (sousOngletInscriptions === 'manuelle') chargerDatesInscriptionManuelle(); }
  else if (nom === 'alertes') chargerAlertes();
  else if (nom === 'envois') chargerEnvois();
}

// ========== MODALS ==========
function ouvrirModal(id) { document.getElementById(id).classList.add('active'); }
function fermerModal(id) { document.getElementById(id).classList.remove('active'); }

// ========== STATS ==========
async function chargerStats() {
  try {
    await chargerAnnees();
    const r = await fetch(`/api/stats?${anneeParam()}`); const d = await r.json();
    document.getElementById('stat-completes').textContent = d.gardes_futures_completes || 0;
    document.getElementById('stat-partielles').textContent = d.gardes_futures_partielles || 0;
    document.getElementById('stat-total').textContent = d.total_inscriptions || 0;
    const rd = await fetch(`/api/dates-garde?${anneeParam()}`); const dates = await rd.json();
    const futures = dates.filter(d => new Date(d.date) >= new Date() && d.active);
    const dispo = futures.filter(d => parseInt(d.nb_inscriptions) < 2).length;
    document.getElementById('stat-disponibles').textContent = dispo;
  } catch(e){}
}

// ========== INSCRIPTIONS ==========
async function chargerInscriptions() {
  try {
    await chargerAnnees();
    const r = await fetch(`/api/inscriptions?${anneeParam()}`); inscriptionsData = await r.json();
    document.getElementById('loading-inscriptions').style.display = 'none';
    const cont = document.getElementById('inscriptions-container'); cont.style.display = 'block';
    afficherInscriptions(cont);
    cont.insertAdjacentHTML('afterbegin', selecteurAnneeHTML());
  } catch(e){}
}

function emailStatusIcon(statut) {
  const map = {
    envoye: { icon:'📤', text:'Envoyé', cls:'email-envoye' },
    delivre: { icon:'✅', text:'Délivré', cls:'email-ok' },
    ouvert: { icon:'👁️', text:'Ouvert', cls:'email-ouvert' },
    bounce_hard: { icon:'❌', text:'Bounce invalide', cls:'email-erreur' },
    bounce_soft: { icon:'⚠️', text:'Bounce temporaire', cls:'email-warning' },
    bloque: { icon:'🚫', text:'Bloqué', cls:'email-erreur' },
    spam: { icon:'🗑️', text:'Spam', cls:'email-erreur' },
    invalide: { icon:'❓', text:'Email invalide', cls:'email-erreur' },
    erreur: { icon:'💥', text:'Erreur', cls:'email-erreur' },
    erreur_brevo: { icon:'💥', text:'Erreur Brevo', cls:'email-erreur' },
    non_envoye: { icon:'⏳', text:'Non envoyé', cls:'email-attente' },
  };
  const s = map[statut] || map.non_envoye;
  return `<span class="email-status ${s.cls}" title="${s.text}">${s.icon} ${s.text}</span>`;
}

function isEmailEnvoye(statut) { return ['envoye','delivre','ouvert'].includes(statut); }

function afficherInscriptions(cont) {
  const parDate = {};
  inscriptionsData.forEach(i => { const k = i.date_garde.split('T')[0]; if (!parDate[k]) parDate[k]=[]; parDate[k].push(i); });
  const datesTriees = Object.keys(parDate).sort((a,b) => new Date(b)-new Date(a));
  if (datesTriees.length === 0) { cont.innerHTML = '<p style="text-align:center;color:#6b7280;padding:40px">Aucune inscription pour cette année.</p>'; return; }
  cont.innerHTML = datesTriees.map(ds => {
    const inscs = parDate[ds]; const d = new Date(ds); const estPassee = d < new Date(new Date().toDateString());
    const nb = inscs.length; const complet = nb >= 2;
    return `<div class="date-group ${estPassee?'date-passee':''}">
      <div class="date-group-header"><h3>${formatDateFr(d)}</h3>
      <span class="status-badge ${complet?'status-complete':'status-partial'}">${complet?'✅ Complète (2/2)':'⚠️ '+nb+'/2'}</span></div>
      <div class="practitioners-list">${inscs.map(i => cartePraticien(i, estPassee)).join('')}</div></div>`;
  }).join('');
}

function cartePraticien(i, passee) {
  const confSt = i.email_confirmation_statut || 'non_envoye';
  const j7St = i.email_rappel_j7_statut || 'non_envoye';
  const j1St = i.email_rappel_j1_statut || 'non_envoye';
  const dateEnvoi = i.email_confirmation_envoi_at ? new Date(i.email_confirmation_envoi_at).toLocaleString('fr-FR') : '';
  const actionsHtml = passee ? '' : `<div class="practitioner-actions">
    ${!isEmailEnvoye(confSt)?`<button class="btn btn-success" onclick="renvoyerEmail(${i.id})">📧 Renvoyer</button>`:''}
    ${!isEmailEnvoye(j7St)?`<button class="btn btn-rappel-j7" onclick="envoyerRappel(${i.id},'j7')">📧 J-15</button>`:''}
    ${!isEmailEnvoye(j1St)?`<button class="btn btn-rappel-j1" onclick="envoyerRappel(${i.id},'j1')">📧 J-1</button>`:''}
    <button class="btn btn-secondary" onclick="modifierInscription(${i.id})" title="Modifier téléphone, adresse, code">✏️</button>
    <button class="btn btn-danger" onclick="supprimerInscription(${i.id})" title="Annuler cette garde">🗑️</button></div>`;
  return `<div class="practitioner-card"><div class="practitioner-info">
    <h4>Dr ${i.praticien_nom} ${i.praticien_prenom}${i.saisie_admin ? '<span class="badge-saisie-admin" title="Inscrit manuellement depuis l\'admin">✍️ Saisie manuelle</span>' : ''}</h4>
    <p>📧 ${i.praticien_email} · 📱 ${i.praticien_telephone}</p>
    <p>🏥 ${i.praticien_numero} ${i.praticien_voie}, ${i.praticien_code_postal} ${i.praticien_ville}</p>
    <p>🔢 RPPS: ${i.praticien_rpps}</p>
    <div class="email-statuts-grid">
      <span title="${dateEnvoi}">Confirmation: ${emailStatusIcon(confSt)}</span>
      <span>J-15: ${emailStatusIcon(j7St)}</span>
      <span>J-1: ${emailStatusIcon(j1St)}</span>
    </div></div>${actionsHtml}</div>`;
}

function formatDateFr(d) {
  const j = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
  const m = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  return `${j[d.getDay()]} ${d.getDate()} ${m[d.getMonth()]} ${d.getFullYear()}`;
}

// ========== INSCRIPTION MANUELLE (sous-onglet de « Inscriptions ») ==========
let sousOngletInscriptions = 'liste';
let imResultats = [];
let imTimer = null;

function changerSousOngletInscriptions(nom, dateCible) {
  sousOngletInscriptions = nom;
  document.getElementById('sous-onglet-liste').classList.toggle('active', nom === 'liste');
  document.getElementById('sous-onglet-manuelle').classList.toggle('active', nom === 'manuelle');
  document.getElementById('sous-onglet-modification').classList.toggle('active', nom === 'modification');
  document.getElementById('insc-vue-liste').style.display = nom === 'liste' ? 'block' : 'none';
  document.getElementById('insc-vue-manuelle').style.display = nom === 'manuelle' ? 'block' : 'none';
  document.getElementById('insc-vue-modification').style.display = nom === 'modification' ? 'block' : 'none';
  if (nom === 'manuelle') chargerDatesInscriptionManuelle(dateCible);
  if (nom === 'modification') { modInscrits = []; reinitialiserModification(); }   // rechargé à la recherche (année affichée)
}

// Raccourci depuis « Gardes à pourvoir » : ouvre le formulaire sur la date choisie
function inscrireManuellementSur(date) {
  changerOnglet('inscriptions');
  changerSousOngletInscriptions('manuelle', date);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function chargerDatesInscriptionManuelle(dateCible) {
  const sel = document.getElementById('im-date');
  const garder = dateCible || sel.value;
  sel.innerHTML = '<option value="">Chargement…</option>';
  try {
    await chargerAnnees();
    const r = await fetch(`/api/dates-garde?${anneeParam()}`);
    const dates = await r.json();
    const auj = new Date(new Date().toDateString());
    const dispo = dates.filter(d => d.active && new Date(String(d.date).split('T')[0]) >= auj && parseInt(d.nb_inscriptions) < 2);
    if (dispo.length === 0) { sel.innerHTML = `<option value="">Aucune date disponible pour ${anneeVue || anneeActive}</option>`; return; }
    sel.innerHTML = '<option value="">— Choisir une date —</option>' + dispo.map(d => {
      const v = String(d.date).split('T')[0];
      const nb = parseInt(d.nb_inscriptions);
      const ferie = d.type === 'jour_ferie' && d.nom_jour_ferie ? ` (${d.nom_jour_ferie})` : '';
      return `<option value="${v}">${formatDateFr(new Date(v))}${ferie} — ${nb === 0 ? '2 places' : '1 place'}</option>`;
    }).join('');
    if (garder && dispo.some(d => String(d.date).split('T')[0] === garder)) sel.value = garder;
  } catch (e) { sel.innerHTML = '<option value="">Erreur de chargement des dates</option>'; }
}

function echapperHTML(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function rechercherPraticienManuel(q) {
  clearTimeout(imTimer);
  const box = document.getElementById('im-resultats');
  if (String(q).trim().length < 2) { box.style.display = 'none'; return; }
  imTimer = setTimeout(async () => {
    try {
      const r = await fetch(`/api/admin/praticiens/recherche?q=${encodeURIComponent(q.trim())}`);
      imResultats = await r.json();
      if (!Array.isArray(imResultats) || imResultats.length === 0) {
        box.innerHTML = '<div class="im-resultat" style="cursor:default;color:#6b7280">Aucun praticien trouvé — saisissez les informations à la main.</div>';
      } else {
        box.innerHTML = imResultats.map((p, idx) => `<div class="im-resultat" onclick="choisirPraticienManuel(${idx})">
          <strong>Dr ${echapperHTML(p.nom)} ${echapperHTML(p.prenom)}</strong> <small>· ${echapperHTML(p.email)}</small><br>
          <small>${p.rpps ? 'RPPS ' + echapperHTML(p.rpps) + ' · ' : ''}${echapperHTML(p.ville || '')}${p.source === 'inscription' ? ' · déjà inscrit auparavant' : ' · liste de campagne'}</small></div>`).join('');
      }
      box.style.display = 'block';
    } catch (e) { box.style.display = 'none'; }
  }, 250);
}

function choisirPraticienManuel(idx) {
  const p = imResultats[idx]; if (!p) return;
  const set = (id, v) => { document.getElementById(id).value = v || ''; };
  set('im-nom', p.nom); set('im-prenom', p.prenom); set('im-email', p.email); set('im-telephone', p.telephone);
  set('im-rpps', p.rpps); set('im-numero', p.numero); set('im-voie', p.voie); set('im-cp', p.codePostal);
  set('im-ville', p.ville); set('im-etage', p.etage); set('im-code', p.codeEntree);
  document.getElementById('im-resultats').style.display = 'none';
  document.getElementById('im-recherche').value = `Dr ${p.nom} ${p.prenom}`;
  document.getElementById('im-erreur').textContent = '';
}

document.addEventListener('click', e => {
  const box = document.getElementById('im-resultats');
  if (box && !e.target.closest('#im-resultats') && e.target.id !== 'im-recherche') box.style.display = 'none';
});

function reinitialiserInscriptionManuelle() {
  document.getElementById('form-insc-manuelle').reset();
  document.getElementById('im-recherche').value = '';
  document.getElementById('im-erreur').textContent = '';
  document.getElementById('im-email-conf').checked = true;
}

async function soumettreInscriptionManuelle(ev) {
  ev.preventDefault();
  const v = id => document.getElementById(id).value.trim();
  const err = document.getElementById('im-erreur'); err.textContent = '';
  const dateGarde = v('im-date');
  if (!dateGarde) { err.textContent = 'Choisissez une date de garde.'; return; }
  const praticien = {
    nom: v('im-nom'), prenom: v('im-prenom'), email: v('im-email'), telephone: v('im-telephone'),
    rpps: v('im-rpps').replace(/\D/g, ''), numero: v('im-numero'), voie: v('im-voie'),
    codePostal: v('im-cp'), ville: v('im-ville'), etage: v('im-etage'), codeEntree: v('im-code')
  };
  if (!/^\d{11}$/.test(praticien.rpps)) { err.textContent = 'Le RPPS doit comporter 11 chiffres.'; return; }
  const envoyerEmail = document.getElementById('im-email-conf').checked;
  const libDate = document.getElementById('im-date').selectedOptions[0].textContent.split(' — ')[0];
  if (!confirm(`Inscrire le Dr ${praticien.nom} ${praticien.prenom} le ${libDate} ?${envoyerEmail ? '\n\nUn email de confirmation lui sera envoyé.' : '\n\nAucun email ne sera envoyé.'}`)) return;
  const btn = document.getElementById('im-btn'); btn.disabled = true; btn.textContent = '⏳ Inscription…';
  try {
    const r = await fetch('/api/admin/inscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dateGarde, praticien, envoyerEmail }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) { err.textContent = '❌ ' + (d.error || 'Erreur lors de l\'inscription'); return; }
    let msg = `✅ Dr ${praticien.nom} inscrit le ${libDate}`;
    if (envoyerEmail) msg += d.email_envoye ? ' — email de confirmation envoyé' : ' — ⚠️ échec de l\'email (renvoyable depuis la liste)';
    afficherMessage(msg, envoyerEmail && !d.email_envoye ? 'error' : 'success');
    reinitialiserInscriptionManuelle();
    await Promise.all([chargerStats(), chargerInscriptions(), chargerDatesInscriptionManuelle()]);
  } catch (e) { err.textContent = '❌ Erreur réseau'; }
  finally { btn.disabled = false; btn.textContent = '✅ Inscrire le praticien'; }
}

// ========== MODIFICATION D'UNE INSCRIPTION (sous-onglet de « Inscriptions ») ==========
let modInscrits = [];      // inscriptions de l'année affichée
let modResultats = [];
let modCourante = null;
let modTimer = null;

async function chargerInscritsModif() {
  const r = await fetch(`/api/inscriptions?${anneeParam()}`);
  modInscrits = r.ok ? await r.json() : [];
  return modInscrits;
}

const dateCourteFr = d => { const s = String(d).split('T')[0]; return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };

function rechercherInscritModif(q) {
  clearTimeout(modTimer);
  const box = document.getElementById('mod-resultats');
  const t = String(q).trim().toLowerCase();
  if (t.length < 2) { box.style.display = 'none'; return; }
  modTimer = setTimeout(async () => {
    try {
      if (!modInscrits.length) await chargerInscritsModif();
      const sansAccent = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const tt = sansAccent(t);
      modResultats = modInscrits.filter(i => [i.praticien_nom, i.praticien_prenom, i.praticien_email, i.praticien_rpps, dateCourteFr(i.date_garde)]
        .some(v => sansAccent(v).includes(tt)))
        .sort((a, b) => String(a.date_garde).localeCompare(String(b.date_garde))).slice(0, 15);
      box.innerHTML = modResultats.length ? modResultats.map((i, idx) => `<div class="im-resultat" onclick="choisirInscritModif(${idx})">
          <strong>Dr ${echapperHTML(i.praticien_nom)} ${echapperHTML(i.praticien_prenom)}</strong> <small>· garde du ${formatDateFr(new Date(String(i.date_garde).split('T')[0]))}</small><br>
          <small>${echapperHTML(i.praticien_numero)} ${echapperHTML(i.praticien_voie)}, ${echapperHTML(i.praticien_code_postal)} ${echapperHTML(i.praticien_ville)} · ${echapperHTML(i.praticien_telephone)}</small></div>`).join('')
        : `<div class="im-resultat" style="cursor:default;color:#6b7280">Aucun inscrit trouvé pour ${anneeVue || anneeActive}.</div>`;
      box.style.display = 'block';
    } catch (e) { box.style.display = 'none'; }
  }, 200);
}

function remplirFormModif(i) {
  modCourante = i;
  const set = (id, v) => { document.getElementById(id).value = v || ''; };
  set('mod-telephone', i.praticien_telephone); set('mod-numero', i.praticien_numero); set('mod-voie', i.praticien_voie);
  set('mod-cp', i.praticien_code_postal); set('mod-ville', i.praticien_ville); set('mod-etage', i.praticien_etage); set('mod-code', i.praticien_code_entree);
  document.getElementById('mod-entete').innerHTML = `<strong>Dr ${echapperHTML(i.praticien_nom)} ${echapperHTML(i.praticien_prenom)}</strong> — garde du <strong>${formatDateFr(new Date(String(i.date_garde).split('T')[0]))}</strong><br>
    <small>📧 ${echapperHTML(i.praticien_email)} · 🔢 RPPS ${echapperHTML(i.praticien_rpps)}</small>`;
  // Le même praticien a-t-il d'autres gardes à venir cette année ?
  const auj = new Date().toISOString().slice(0, 10);
  const autres = modInscrits.filter(x => x.id !== i.id && String(x.praticien_email).toLowerCase() === String(i.praticien_email).toLowerCase()
    && String(x.date_garde).slice(0, 10) >= auj);
  const lab = document.getElementById('mod-toutes-label');
  lab.style.display = autres.length ? 'flex' : 'none';
  document.getElementById('mod-toutes').checked = true;
  document.getElementById('mod-toutes-texte').textContent = autres.length
    ? `Appliquer aussi à ses ${autres.length} autre(s) garde(s) à venir (${autres.map(x => dateCourteFr(x.date_garde)).join(', ')})` : '';
  document.getElementById('mod-erreur').textContent = '';
  document.getElementById('form-modif').style.display = 'block';
  document.getElementById('mod-resultats').style.display = 'none';
  document.getElementById('mod-recherche').value = `Dr ${i.praticien_nom} ${i.praticien_prenom} — ${dateCourteFr(i.date_garde)}`;
}

function choisirInscritModif(idx) { if (modResultats[idx]) remplirFormModif(modResultats[idx]); }

// Raccourci depuis la liste des inscrits (bouton ✏️)
async function modifierInscription(id) {
  changerSousOngletInscriptions('modification');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await chargerInscritsModif();
  const i = modInscrits.find(x => x.id === id);
  if (i) remplirFormModif(i); else afficherMessage('Inscription introuvable', 'error');
}

function reinitialiserModification() {
  modCourante = null;
  document.getElementById('form-modif').reset();
  document.getElementById('form-modif').style.display = 'none';
  document.getElementById('mod-recherche').value = '';
  document.getElementById('mod-erreur').textContent = '';
}

async function soumettreModification(ev) {
  ev.preventDefault();
  if (!modCourante) return;
  const v = id => document.getElementById(id).value.trim();
  const err = document.getElementById('mod-erreur'); err.textContent = '';
  const champs = { telephone: v('mod-telephone'), numero: v('mod-numero'), voie: v('mod-voie'), codePostal: v('mod-cp'),
    ville: v('mod-ville'), etage: v('mod-etage'), codeEntree: v('mod-code') };
  if (!/^\d{5}$/.test(champs.codePostal)) { err.textContent = 'Le code postal doit comporter 5 chiffres.'; return; }
  const avant = { telephone: modCourante.praticien_telephone, numero: modCourante.praticien_numero, voie: modCourante.praticien_voie,
    codePostal: modCourante.praticien_code_postal, ville: modCourante.praticien_ville, etage: modCourante.praticien_etage, codeEntree: modCourante.praticien_code_entree };
  const lib = { telephone: 'Téléphone', numero: 'N°', voie: 'Voie', codePostal: 'Code postal', ville: 'Ville', etage: 'Étage', codeEntree: 'Code d\'entrée' };
  const diff = Object.keys(champs).filter(k => String(champs[k] || '') !== String(avant[k] || ''));
  if (!diff.length) { err.textContent = 'Aucune modification.'; return; }
  const toutes = document.getElementById('mod-toutes-label').style.display !== 'none' && document.getElementById('mod-toutes').checked;
  const recap = diff.map(k => `• ${lib[k]} : « ${avant[k] || '—'} » → « ${champs[k] || '—'} »`).join('\n');
  if (!confirm(`Modifier Dr ${modCourante.praticien_nom} ${modCourante.praticien_prenom} ?\n\n${recap}${toutes ? '\n\nAppliqué aussi à ses autres gardes à venir.' : ''}`)) return;
  const btn = document.getElementById('mod-btn'); btn.disabled = true; btn.textContent = '⏳ Enregistrement…';
  try {
    const r = await fetch(`/api/admin/inscriptions/${modCourante.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...champs, appliquerAToutes: toutes }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) { err.textContent = '❌ ' + (d.error || 'Erreur lors de la modification'); return; }
    afficherMessage(`✅ Dr ${modCourante.praticien_nom} modifié (${d.nb} garde(s)). Pensez à relancer l'export Google Sheet.`);
    reinitialiserModification();
    await Promise.all([chargerInscritsModif(), chargerInscriptions()]);
  } catch (e) { err.textContent = '❌ Erreur réseau'; }
  finally { btn.disabled = false; btn.textContent = '💾 Enregistrer les modifications'; }
}

document.addEventListener('click', e => {
  const box = document.getElementById('mod-resultats');
  if (box && !e.target.closest('#mod-resultats') && e.target.id !== 'mod-recherche') box.style.display = 'none';
});

async function rafraichirInscriptions() { await chargerStats(); await chargerInscriptions(); afficherMessage('Actualisé'); }

async function renvoyerEmail(id) {
  if (!confirm('Renvoyer l\'email de confirmation ?')) return;
  try { const r = await fetch(`/api/inscriptions/${id}/renvoyer-email`,{method:'POST'}); if (r.ok) { afficherMessage('Email renvoyé'); chargerInscriptions(); } else { const d = await r.json(); afficherMessage(d.error||'Erreur','error'); } } catch(e) { afficherMessage('Erreur réseau','error'); }
}

async function envoyerRappel(id, type) {
  try { const r = await fetch(`/api/inscriptions/${id}/envoyer-rappel-${type}`,{method:'POST'}); if (r.ok) { const d = await r.json(); afficherMessage(d.message||'Rappel envoyé'); chargerInscriptions(); } else { afficherMessage('Erreur','error'); } } catch(e) { afficherMessage('Erreur','error'); }
}

// ========== ANNULATION D'UNE GARDE (avec choix de l'email) ==========
let inscriptionAAnnuler = null;

function echapperHtml(s) {
  return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function supprimerInscription(id) {
  const i = inscriptionsData.find(x => x.id === id);
  if (!i) return afficherMessage('Inscription introuvable — actualisez la page', 'error');
  inscriptionAAnnuler = i;
  const dateLabel = formatDateFr(new Date(i.date_garde.split('T')[0]));
  let modal = document.getElementById('modal-annuler-garde');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-annuler-garde';
    modal.className = 'modal';
    document.body.appendChild(modal);
  }
  const option = (val, titre, desc, coche) => `
    <label style="display:flex;gap:10px;align-items:flex-start;padding:12px;border:2px solid #e5e7eb;border-radius:8px;margin-bottom:8px;cursor:pointer">
      <input type="radio" name="mode-annulation" value="${val}" ${coche ? 'checked' : ''} style="margin-top:3px;accent-color:#667eea">
      <span><strong>${titre}</strong><br><span style="font-size:13px;color:#6b7280">${desc}</span></span>
    </label>`;
  modal.innerHTML = `<div class="modal-content" style="max-width:600px">
    <div class="modal-header"><h3>🗑️ Annuler une garde</h3><button class="modal-close" onclick="fermerModal('modal-annuler-garde')">&times;</button></div>
    <div class="modal-body">
      <div style="background:#f9fafb;border-left:4px solid #ef4444;padding:12px 16px;border-radius:6px;margin-bottom:16px">
        <strong>Dr ${echapperHtml(i.praticien_nom)} ${echapperHtml(i.praticien_prenom)}</strong><br>
        <span style="font-size:13px;color:#6b7280">📅 ${dateLabel} · 📧 ${echapperHtml(i.praticien_email)}</span>
      </div>
      <p style="font-weight:600;margin-bottom:8px">Quel email envoyer au praticien ?</p>
      ${option('reinscription', '🔁 Annulation + choisir une nouvelle date',
        'Email d\'annulation avec un lien personnel : le formulaire s\'ouvre avec ses coordonnées déjà remplies, il n\'a plus qu\'à choisir une date. Suivi dans « Gardes à pourvoir ».', true)}
      ${option('annulation', '❌ Annulation simple', 'Email d\'annulation classique, sans lien de réinscription.', false)}
      ${option('aucun', '🔕 Aucun email', 'Suppression silencieuse (doublon, inscription de test…).', false)}
      <div class="form-group" style="margin-top:12px">
        <label class="form-label">Motif (facultatif, repris dans l'email)</label>
        <textarea id="annulation-motif" class="form-input" rows="2" maxlength="1000" style="width:100%;resize:vertical;padding:10px;border:2px solid #e5e7eb;border-radius:8px;font-size:14px;font-family:inherit" placeholder="Ex. : date réservée à un remplacement, erreur de saisie…"></textarea>
      </div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">
        <button class="btn btn-secondary" onclick="fermerModal('modal-annuler-garde')">Retour</button>
        <button class="btn btn-danger" id="btn-confirmer-annulation" onclick="confirmerAnnulationGarde()">Annuler la garde</button>
      </div>
    </div>
  </div>`;
  ouvrirModal('modal-annuler-garde');
}

async function confirmerAnnulationGarde() {
  if (!inscriptionAAnnuler) return;
  const mode = document.querySelector('input[name="mode-annulation"]:checked')?.value || 'annulation';
  const motif = (document.getElementById('annulation-motif').value || '').trim();
  const btn = document.getElementById('btn-confirmer-annulation'); btn.disabled = true;
  try {
    const r = await fetch(`/api/inscriptions/${inscriptionAAnnuler.id}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, motif })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { afficherMessage(d.error || 'Erreur', 'error'); btn.disabled = false; return; }
    fermerModal('modal-annuler-garde');
    const libelles = {
      reinscription: d.email_envoye ? 'Garde annulée — lien de réinscription envoyé' : 'Garde annulée — ⚠️ échec de l\'email (renvoyable depuis « Gardes à pourvoir »)',
      annulation: d.email_envoye ? 'Garde annulée — email d\'annulation envoyé' : 'Garde annulée — ⚠️ échec de l\'email d\'annulation',
      aucun: 'Garde annulée — aucun email envoyé'
    };
    afficherMessage(libelles[d.mode] || 'Garde annulée', d.email_envoye === false ? 'error' : 'success');
    inscriptionAAnnuler = null;
    chargerStats(); chargerInscriptions();
  } catch (e) { afficherMessage('Erreur réseau', 'error'); btn.disabled = false; }
}

async function declencherTousRappels() {
  if (!confirm('Envoyer tous les rappels automatiques (J-15 et J-1) maintenant ?')) return;
  try { const r = await fetch('/api/rappels/envoyer',{method:'POST'}); const d = await r.json(); afficherMessage(`Rappels: ${d.detail?.j7_envoyes||0} J-15, ${d.detail?.j1_envoyes||0} J-1`); chargerInscriptions(); } catch(e) { afficherMessage('Erreur','error'); }
}

// Export vers le Google Sheet « Garde praticien 94 » : simulation, confirmation, puis écriture
async function exporterExcel() {
  const annee = anneeVue || anneeActive;
  const liste = (titre, t) => t && t.length ? `\n\n${titre} (${t.length}) :\n- ${t.slice(0, 12).join('\n- ')}${t.length > 12 ? `\n… et ${t.length - 12} autre(s)` : ''}` : '';
  try {
    const r = await fetch(`/api/export-gsheet?annee=${annee}`);
    const s = await r.json();
    if (!r.ok) { alert(`Export Google Sheet impossible :\n${s.error}`); return; }
    const msg = `Export ${annee} → « ${s.sheet} », onglet « ${s.onglet} »\n` +
      `${s.nb_inscriptions} inscription(s) · ${s.nb_cellules} cellule(s) à écrire` +
      liste('Nouveaux praticiens placés', s.nouveaux) +
      liste('⚠️ Sans ligne libre (non écrits)', s.sans_place) +
      liste('⚠️ Date absente de l\'onglet (non écrits)', s.dates_absentes) +
      liste('⚠️ Lignes laissées telles quelles, à vérifier à la main', s.a_verifier) +
      liste('⚠️ Type de voie absent du menu déroulant', s.type_voie_hors_menu) +
      liste('Jour férié tombant un dimanche (bloc férié vidé)', s.feries_dimanche_vides) +
      (s.colonnes && s.colonnes.type_voie && !(s.menu_type_voie || []).length ? '\n\nℹ️ Aucun menu déroulant détecté sur « Type de Voie »' : '');
    if (s.nb_cellules === 0) { alert(msg + '\n\nLe Sheet est déjà à jour.'); return; }
    if (!confirm(msg + '\n\nÉcrire dans le Google Sheet ?')) return;
    const w = await fetch(`/api/export-gsheet?annee=${annee}`, { method: 'POST' });
    const d = await w.json();
    if (!w.ok) { alert(`Erreur pendant l'écriture :\n${d.error}`); return; }
    afficherMessage(`✅ Google Sheet mis à jour (${d.nb_cellules} cellule(s), onglet « ${d.onglet} »)`);
    window.open(d.url);
  } catch (e) { afficherMessage('Erreur réseau pendant l\'export Google Sheet', 'error'); }
}

// ========== ALERTES GARDES À POURVOIR ==========

async function chargerAlertes() {
  const cont = document.getElementById('alertes-container');
  const loading = document.getElementById('loading-alertes');
  loading.style.display = 'block'; cont.style.display = 'none';
  try {
    await chargerAnnees();
    const [r, rr] = await Promise.all([
      fetch(`/api/dates-sans-garde?${anneeParam()}`),
      fetch(`/api/reinvitations?${anneeParam()}`).catch(() => null)
    ]);
    const dates = await r.json();
    let reinvitations = [];
    try { if (rr && rr.ok) reinvitations = await rr.json(); } catch (e) {}
    const blocReinv = htmlReinvitations(reinvitations);
    loading.style.display = 'none'; cont.style.display = 'block';

    if (dates.length === 0) {
      cont.innerHTML = selecteurAnneeHTML() + blocReinv + '<div style="text-align:center;padding:40px;color:#10b981"><div style="font-size:48px;margin-bottom:16px">✅</div><h3 style="font-size:20px;margin-bottom:8px">Toutes les gardes sont pourvues</h3><p style="color:#6b7280">Aucune date future ne manque de praticien.</p></div>';
      return;
    }

    const vides = dates.filter(d => parseInt(d.nb_inscrits) === 0);
    const partielles = dates.filter(d => parseInt(d.nb_inscrits) === 1);

    let html = selecteurAnneeHTML() + blocReinv + `<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:24px">
      <div class="stat-card" style="border-left:4px solid #ef4444"><h3>🔴 Sans praticien</h3><div class="number" style="color:#ef4444">${vides.length}</div></div>
      <div class="stat-card" style="border-left:4px solid #f59e0b"><h3>🟡 1 seul praticien</h3><div class="number" style="color:#f59e0b">${partielles.length}</div></div>
    </div>`;

    if (vides.length > 0) {
      html += '<h3 style="color:#ef4444;margin-bottom:12px;font-size:18px">🔴 Dates sans aucun praticien (0/2)</h3>';
      vides.forEach(d => {
        const dateObj = new Date(d.date);
        const jours = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
        const mois = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
        const label = `${jours[dateObj.getDay()]} ${dateObj.getDate()} ${mois[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
        const typeLabel = d.type === 'jour_ferie' && d.nom_jour_ferie ? ` — ${d.nom_jour_ferie}` : '';
        const jMoins = Math.ceil((dateObj - new Date()) / 86400000);
        html += `<div class="date-group" style="margin-bottom:16px;border-color:#fca5a5">
          <div class="date-group-header" style="background:linear-gradient(135deg,#fef2f2,#fee2e2)">
            <h3>📅 ${label}${typeLabel}</h3>
            <div><span class="badge badge-urgence">0/2 — URGENT</span> <span class="badge badge-info">J-${jMoins}</span></div>
          </div>
          <div style="padding:16px;color:#991b1b;font-size:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><span>⚠️ Aucun praticien inscrit pour cette date. <strong>2 places à pourvoir.</strong></span><button class="btn btn-primary" onclick="inscrireManuellementSur('${String(d.date).split('T')[0]}')">✍️ Inscrire un praticien</button></div>
        </div>`;
      });
    }

    if (partielles.length > 0) {
      html += '<h3 style="color:#f59e0b;margin:20px 0 12px;font-size:18px">🟡 Dates avec 1 seul praticien (1/2)</h3>';
      partielles.forEach(d => {
        const dateObj = new Date(d.date);
        const jours = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
        const mois = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
        const label = `${jours[dateObj.getDay()]} ${dateObj.getDate()} ${mois[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
        const typeLabel = d.type === 'jour_ferie' && d.nom_jour_ferie ? ` — ${d.nom_jour_ferie}` : '';
        const jMoins = Math.ceil((dateObj - new Date()) / 86400000);
        const p = d.praticiens && d.praticiens[0] ? d.praticiens[0] : null;
        html += `<div class="date-group" style="margin-bottom:16px;border-color:#fcd34d">
          <div class="date-group-header" style="background:linear-gradient(135deg,#fffbeb,#fef3c7)">
            <h3>📅 ${label}${typeLabel}</h3>
            <div><span class="badge badge-attention">1/2 — Partielle</span> <span class="badge badge-info">J-${jMoins}</span></div>
          </div>
          <div style="padding:16px">
            ${p ? `<div style="background:#f9fafb;border-left:4px solid #667eea;padding:12px;border-radius:6px;margin-bottom:8px">
              <strong>Dr ${p.nom} ${p.prenom}</strong><br>
              <span style="color:#6b7280;font-size:13px">📧 ${p.email} · 📞 ${p.telephone || '—'}</span>
            </div>` : ''}
            <div style="color:#92400e;font-size:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><span>⚠️ <strong>1 place restante</strong> à pourvoir.</span><button class="btn btn-primary" onclick="inscrireManuellementSur('${String(d.date).split('T')[0]}')">✍️ Inscrire un praticien</button></div>
          </div>
        </div>`;
      });
    }

    cont.innerHTML = html;
  } catch(e) {
    loading.style.display = 'none'; cont.style.display = 'block';
    cont.innerHTML = '<p style="color:#ef4444">Erreur de chargement</p>';
  }
}

// Praticiens dont la garde a été annulée avec demande de choisir une nouvelle date
function htmlReinvitations(liste) {
  if (!Array.isArray(liste) || liste.length === 0) return '';
  const enAttente = liste.filter(x => !x.reinscrit_at);
  const fmt = v => v ? formatDateFr(new Date(String(v).split('T')[0])) : '—';
  const statutEmail = { envoye: '📤 envoyé', erreur: '💥 échec', non_envoye: '⏳ non envoyé' };
  const lignes = liste.map(x => {
    const fait = !!x.reinscrit_at;
    return `<tr style="${fait ? 'opacity:0.6' : ''}">
      <td><strong>Dr ${echapperHtml(x.nom)} ${echapperHtml(x.prenom)}</strong><br><span style="font-size:11px;color:#6b7280">${echapperHtml(x.email)}${x.telephone ? ' · ' + echapperHtml(x.telephone) : ''}</span></td>
      <td>${fmt(x.date_annulee)}${x.motif ? `<br><span style="font-size:11px;color:#6b7280" title="${echapperHtml(x.motif)}">Motif : ${echapperHtml(x.motif.length > 40 ? x.motif.slice(0, 40) + '…' : x.motif)}</span>` : ''}</td>
      <td style="font-size:12px">${statutEmail[x.email_statut] || x.email_statut || '—'}${x.email_envoi_at ? `<br><span style="color:#6b7280">${new Date(x.email_envoi_at).toLocaleDateString('fr-FR')}${x.nb_envois > 1 ? ' (' + x.nb_envois + ' envois)' : ''}</span>` : ''}</td>
      <td>${fait ? `<span style="color:#16a34a;font-weight:700">✅ ${fmt(x.nouvelle_date)}</span>` : '<span style="color:#b45309;font-weight:700">⏳ En attente</span>'}</td>
      <td>${fait ? '' : `<button class="btn btn-warning" style="font-size:11px;padding:4px 8px" onclick="renvoyerReinvitation(${x.id})">📧 Renvoyer le lien</button>`}</td>
    </tr>`;
  }).join('');
  return `<div class="date-group" style="margin-bottom:24px;border-color:#fcd34d">
    <div class="date-group-header" style="background:linear-gradient(135deg,#fffbeb,#fef3c7)">
      <h3>🔁 Gardes annulées — nouvelle date demandée</h3>
      <div><span class="badge ${enAttente.length ? 'badge-attention' : 'badge-active'}">${enAttente.length} en attente / ${liste.length}</span></div>
    </div>
    <div style="padding:12px;overflow-x:auto"><table class="dates-table"><thead><tr><th>Praticien</th><th>Garde annulée</th><th>Email</th><th>Nouvelle date</th><th></th></tr></thead><tbody>${lignes}</tbody></table></div>
  </div>`;
}

async function renvoyerReinvitation(id) {
  if (!confirm('Renvoyer le lien pour choisir une nouvelle date ?')) return;
  try {
    const r = await fetch(`/api/reinvitations/${id}/renvoyer`, { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { afficherMessage('Lien renvoyé'); chargerAlertes(); } else afficherMessage(d.error || 'Erreur', 'error');
  } catch (e) { afficherMessage('Erreur réseau', 'error'); }
}

// ========== DATES ==========
async function chargerDates() {
  try {
    await chargerAnnees();
    const r = await fetch(`/api/dates-garde?${anneeParam()}`); datesData = await r.json();
    document.getElementById('loading-dates').style.display = 'none';
    const cont = document.getElementById('dates-container'); cont.style.display = 'block';
    const now = new Date(); now.setHours(0,0,0,0);
    cont.innerHTML = selecteurAnneeHTML() + `<table class="dates-table"><thead><tr><th>Date</th><th>Type</th><th>Nom</th><th>Inscrits</th><th>Statut</th><th>Actions</th></tr></thead><tbody>
      ${datesData.map(d => {
        const dt = new Date(d.date); const p = dt < now;
        const nb = parseInt(d.nb_inscriptions)||0;
        let badge = ''; if (p) badge='<span class="badge badge-passee">Passée</span>'; else if (nb>=2) badge='<span class="badge badge-active">Complète</span>'; else if (nb===1) badge='<span class="badge badge-attention">1/2</span>'; else badge='<span class="badge badge-urgence">Vide</span>';
        return `<tr style="${p?'opacity:0.5':''}"><td>${formatDateFr(dt)}</td><td><span class="badge ${d.type==='dimanche'?'badge-dimanche':'badge-ferie'}">${d.type==='dimanche'?'Dimanche':'Férié'}</span></td>
          <td>${d.nom_jour_ferie||'—'}</td><td>${nb}/2</td><td>${badge}</td>
          <td>${!p?`<button class="btn btn-danger" onclick="supprimerDate(${d.id})" style="font-size:11px;padding:4px 8px">🗑️</button>`:''}</td></tr>`;
      }).join('')}</tbody></table>`;
  } catch(e){}
}

function ouvrirModalAjouterDate() { ouvrirModal('modal-ajouter-date'); document.getElementById('input-type-date').onchange = function(){ document.getElementById('group-nom-ferie').style.display = this.value==='jour_ferie'?'block':'none'; }; }

async function ajouterDate() {
  const date = document.getElementById('input-nouvelle-date').value;
  const type = document.getElementById('input-type-date').value;
  const nom = document.getElementById('input-nom-ferie').value;
  if (!date) return afficherMessage('Date requise','error');
  try { const r = await fetch('/api/dates-garde',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({date,type,nom_jour_ferie:nom||null})}); if (r.ok) { fermerModal('modal-ajouter-date'); chargerDates(); afficherMessage('Date ajoutée'); } else { const d=await r.json(); afficherMessage(d.error,'error'); } } catch(e) { afficherMessage('Erreur','error'); }
}

async function supprimerDate(id) {
  if (!confirm('Supprimer cette date ?')) return;
  try { const r = await fetch(`/api/dates-garde/${id}`,{method:'DELETE'}); if (r.ok) { chargerDates(); afficherMessage('Supprimée'); } else { const d=await r.json(); afficherMessage(d.error,'error'); } } catch(e) { afficherMessage('Erreur','error'); }
}

// ========== ANNEE ==========
function demanderChangementAnnee(val) {
  const y = parseInt(val); if (y === anneeActive) return;
  document.getElementById('annee-cible').textContent = y;
  document.getElementById('input-mdp-annee').value = '';
  document.getElementById('erreur-annee').textContent = '';
  ouvrirModal('modal-changer-annee');
}

function annulerChangementAnnee() { fermerModal('modal-changer-annee'); }

async function confirmerChangementAnnee() {
  const y = parseInt(document.getElementById('annee-cible').textContent);
  const mdp = document.getElementById('input-mdp-annee').value;
  if (!mdp) { document.getElementById('erreur-annee').textContent = 'Mot de passe requis'; return; }
  const btn = document.getElementById('btn-confirmer-annee'); btn.disabled = true;
  try {
    const r = await fetch('/api/configuration/annee',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({annee:y,password:mdp})});
    const d = await r.json();
    if (r.ok) { anneeActive = y; fermerModal('modal-changer-annee'); afficherMessage(`Année changée → ${y}`); initialiser(); }
    else document.getElementById('erreur-annee').textContent = d.error || 'Erreur';
  } catch(e) { document.getElementById('erreur-annee').textContent = 'Erreur réseau'; }
  btn.disabled = false;
}

// ========== DOCUMENTS & TEMPLATES ==========
async function chargerDocumentsEtTemplates() {
  try {
    const [rd, rt] = await Promise.all([fetch('/api/documents'), fetch('/api/email-templates')]);
    documentsData = await rd.json(); templatesData = await rt.json();
    document.getElementById('loading-documents').style.display = 'none';
    const cont = document.getElementById('documents-container'); cont.style.display = 'block';
    afficherDocumentsEtTemplates(cont);
  } catch(e){}
}

function afficherDocumentsEtTemplates(cont) {
  const pjDocs = documentsData.filter(d => !d.est_template_docx && d.actif);
  const tplDoc = documentsData.find(d => d.est_template_docx && d.actif);
  let html = `<div class="doc-section"><h3>📄 Pièces jointes</h3><p class="doc-section-desc">Documents PDF envoyés avec les emails de confirmation.</p>`;
  if (pjDocs.length === 0) html += '<p class="doc-empty">Aucune PJ. Ajoutez-en ci-dessous.</p>';
  else html += pjDocs.map(d => `<div class="doc-card"><span class="doc-icon">📄</span><div class="doc-info"><strong>${d.nom_email}</strong><span class="doc-meta">${d.nom_original} · ${Math.round(d.taille/1024)} Ko</span></div><div class="doc-actions"><button class="btn btn-success" onclick="window.open('/api/documents/${d.id}/download')" style="font-size:11px;padding:4px 8px">⬇️</button><button class="btn btn-primary" onclick="ouvrirRemplacerDoc(${d.id})" title="Remplacer par une nouvelle version" style="font-size:11px;padding:4px 8px">🔄</button><button class="btn btn-danger" onclick="supprimerDocument(${d.id})" style="font-size:11px;padding:4px 8px">🗑️</button></div></div>`).join('');
  html += `<button class="btn btn-primary" onclick="ouvrirUploadDoc(false)" style="margin-top:8px">➕ Ajouter PJ</button></div>`;
  html += `<div class="doc-section"><h3>📝 Template DOCX personnalisé</h3><p class="doc-section-desc">Document Word avec variables <code>{{NOM_PRATICIEN}}</code> et <code>{{DATE_GARDE}}</code></p>`;
  if (tplDoc) html += `<div class="doc-card doc-template"><span class="doc-icon">📝</span><div class="doc-info"><strong>${tplDoc.nom_email}</strong><span class="doc-meta">${tplDoc.nom_original}</span></div><div class="doc-actions"><button class="btn btn-success" onclick="window.open('/api/documents/${tplDoc.id}/download')" style="font-size:11px;padding:4px 8px">⬇️</button><button class="btn btn-danger" onclick="supprimerDocument(${tplDoc.id})" style="font-size:11px;padding:4px 8px">🗑️</button></div></div>`;
  else html += '<p class="doc-empty">Aucun template DOCX.</p>';
  html += `<button class="btn btn-primary" onclick="ouvrirUploadDoc(true)" style="margin-top:8px">📝 ${tplDoc?'Remplacer':'Ajouter'} template DOCX</button></div>`;

  // Email templates
  html += '<div class="doc-section"><h3>✉️ Templates email</h3><p class="doc-section-desc">Personnalisez les emails envoyés aux praticiens.</p>';
  const tplTypes = [{type:'invitation',label:'📨 Invitation',desc:'Campagne annuelle d\'appel aux gardes'},{type:'confirmation',label:'📧 Confirmation',desc:'Envoyé après inscription'},{type:'rappel_j7',label:'🟡 Rappel J-15',desc:'15 jours avant — {{DELAI}} = « 15 jours »'},{type:'rappel_j1',label:'🔴 Rappel J-1',desc:'La veille'},{type:'annulation',label:'❌ Annulation',desc:'Annulation simple par l\'admin — variable {{MOTIF}} disponible'},{type:'annulation_reinscription',label:'🔁 Annulation + nouvelle date',desc:'Annulation avec lien personnel pré-rempli — {{LIEN_INSCRIPTION}}, {{MOTIF}}'}];
  tplTypes.forEach(t => {
    const tpl = templatesData.find(x => x.type === t.type);
    if (!tpl) return;
    html += `<div class="template-editor-block" id="tpl-block-${t.type}">
      <div class="template-header-bar"><h4>${t.label}</h4><span style="color:#6b7280;font-size:13px">${t.desc}</span></div>
      <div class="tpl-field-row"><label>Sujet :</label><input class="tpl-input" id="tpl-sujet-${t.type}" value="${(tpl.sujet||'').replace(/"/g,'&quot;')}"></div>
      <div class="tpl-field-row"><label>Titre header :</label><input class="tpl-input" id="tpl-titre-${t.type}" value="${(tpl.titre_header||'').replace(/"/g,'&quot;')}"></div>
      <div class="tpl-field-row"><label>Couleur 1 :</label><input type="color" id="tpl-c1-${t.type}" value="${tpl.couleur1||'#667eea'}"><label>Couleur 2 :</label><input type="color" id="tpl-c2-${t.type}" value="${tpl.couleur2||'#764ba2'}"></div>`;
    // PJ selection
    html += `<div class="tpl-pj-section"><label>📎 Pièces jointes à inclure :</label><div class="tpl-pj-list" id="tpl-pj-list-${t.type}">`;
    let pjSel = [];
    try { pjSel = tpl.documents_joints === 'all' ? documentsData.filter(d=>d.actif&&!d.est_template_docx).map(d=>d.id) : JSON.parse(tpl.documents_joints||'[]'); } catch(e){}
    pjDocs.forEach(d => { html += `<div class="tpl-pj-item"><input type="checkbox" data-doc-id="${d.id}" ${pjSel.includes(d.id)?'checked':''}><span>📄 ${d.nom_email}</span></div>`; });
    if (tplDoc) html += `<div class="tpl-pj-item tpl-pj-docx"><input type="checkbox" id="tpl-docx-${t.type}" ${tpl.inclure_docx_personnalise?'checked':''}><span>📝 ${tplDoc.nom_email}</span><span class="pj-tag">personnalisé</span></div>`;
    html += `</div></div>`;
    html += `<div id="quill-${t.type}"></div>
      <div class="template-actions" style="margin-top:12px">
        <button class="btn btn-primary" onclick="sauverTemplate('${t.type}')">💾 Sauvegarder</button>
        <button class="btn btn-secondary" onclick="previewTemplate('${t.type}')">👁️ Aperçu</button>
        <button class="btn btn-warning" onclick="resetTemplate('${t.type}')">🔄 Défaut</button>
        ${['invitation','annulation_reinscription'].includes(t.type) ? `<button class="btn btn-secondary" onclick="insererLienInscription(quillInstances['${t.type}'])">🔗 Insérer « Cliquez ici »</button>` : ''}
      </div></div>`;
  });
  html += '</div>';

  // Section RGPD conservation
  html += '<div class="doc-section" style="border-color:#f59e0b;margin-top:20px"><h3>🔒 RGPD — Conservation des données</h3><p class="doc-section-desc">Visualisez et purgez les données de plus de 2 ans (conformément à la politique de confidentialité).</p><div id="rgpd-data-container"><div class="loading"><div class="spinner"></div></div></div></div>';

  cont.innerHTML = html;
  // Init Quills
  tplTypes.forEach(t => {
    const tpl = templatesData.find(x => x.type === t.type);
    if (!tpl) return;
    const q = new Quill(`#quill-${t.type}`, { theme:'snow', modules:{toolbar:[[{header:[1,2,3,false]}],['bold','italic','underline'],[{list:'ordered'},{list:'bullet'}],['link'],['clean']]} });
    q.root.innerHTML = tpl.contenu_html || '';
    quillInstances[t.type] = q;
  });
  chargerRGPD();
}

async function chargerRGPD() {
  const cont = document.getElementById('rgpd-data-container');
  if (!cont) return;
  try {
    const r = await fetch('/api/rgpd/donnees-anciennes');
    const d = await r.json();
    const total = d.inscriptions.nb + d.campagnes.nb + d.email_events.nb;
    if (total === 0) {
      cont.innerHTML = '<p style="color:#10b981;font-weight:600">✅ Aucune donnée de plus de 2 ans. Rien à purger.</p>';
      return;
    }
    cont.innerHTML = `
      <p style="margin-bottom:12px;font-size:14px;color:#374151">Données antérieures au <strong>${new Date(d.limite).toLocaleDateString('fr-FR')}</strong> :</p>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:16px">
        <div style="background:#fef2f2;border:2px solid #fecaca;border-radius:10px;padding:16px;text-align:center">
          <div style="font-size:28px;font-weight:700;color:#dc2626">${d.inscriptions.nb}</div>
          <div style="font-size:12px;color:#991b1b;font-weight:600">INSCRIPTIONS</div>
          ${d.inscriptions.nb>0?`<button class="btn btn-danger" style="margin-top:10px;font-size:11px;padding:6px 12px" onclick="purgerRGPD('inscriptions')">🗑️ Purger</button>`:''}
        </div>
        <div style="background:#fef2f2;border:2px solid #fecaca;border-radius:10px;padding:16px;text-align:center">
          <div style="font-size:28px;font-weight:700;color:#dc2626">${d.campagnes.nb}</div>
          <div style="font-size:12px;color:#991b1b;font-weight:600">CAMPAGNES</div>
          ${d.campagnes.nb>0?`<button class="btn btn-danger" style="margin-top:10px;font-size:11px;padding:6px 12px" onclick="purgerRGPD('campagnes')">🗑️ Purger</button>`:''}
        </div>
        <div style="background:#fef2f2;border:2px solid #fecaca;border-radius:10px;padding:16px;text-align:center">
          <div style="font-size:28px;font-weight:700;color:#dc2626">${d.email_events.nb}</div>
          <div style="font-size:12px;color:#991b1b;font-weight:600">ÉVÉNEMENTS EMAIL</div>
          ${d.email_events.nb>0?`<button class="btn btn-danger" style="margin-top:10px;font-size:11px;padding:6px 12px" onclick="purgerRGPD('events')">🗑️ Purger</button>`:''}
        </div>
      </div>
      ${total>0?`<button class="btn btn-danger" onclick="purgerRGPD('tout')" style="width:100%">🗑️ Tout purger (${total} enregistrements de plus de 2 ans)</button>`:''}
    `;
  } catch(e) { cont.innerHTML = '<p style="color:#ef4444">Erreur de chargement</p>'; }
}

async function purgerRGPD(type) {
  const label = type==='tout'?'TOUTES les données':'les '+type;
  if (!confirm(`⚠️ Supprimer ${label} de plus de 2 ans ?\\n\\nCette action est irréversible.`)) return;
  try {
    if (type === 'tout' || type === 'inscriptions') {
      const r = await fetch('/api/rgpd/purger-inscriptions',{method:'DELETE'});
      const d = await r.json(); if (d.nb_supprimees>0) afficherMessage(`${d.nb_supprimees} inscriptions purgées`);
    }
    if (type === 'tout' || type === 'campagnes') {
      const r = await fetch('/api/rgpd/purger-campagnes',{method:'DELETE'});
      const d = await r.json(); if (d.nb_campagnes>0) afficherMessage(`${d.nb_campagnes} campagnes purgées`);
    }
    if (type === 'tout' || type === 'events') {
      const r = await fetch('/api/rgpd/purger-events',{method:'DELETE'});
      const d = await r.json(); if (d.nb_supprimees>0) afficherMessage(`${d.nb_supprimees} événements purgés`);
    }
    chargerRGPD();
  } catch(e) { afficherMessage('Erreur','error'); }
}

function getTemplatePJData(type) {
  const list = document.getElementById(`tpl-pj-list-${type}`);
  if (!list) return { documents_joints: '[]', inclure_docx_personnalise: false };
  const ids = []; list.querySelectorAll('input[data-doc-id]').forEach(cb => { if (cb.checked) ids.push(parseInt(cb.dataset.docId)); });
  const docxCb = document.getElementById(`tpl-docx-${type}`);
  return { documents_joints: JSON.stringify(ids), inclure_docx_personnalise: docxCb ? docxCb.checked : false };
}

async function sauverTemplate(type) {
  const q = quillInstances[type]; if (!q) return;
  const pjData = getTemplatePJData(type);
  const body = { sujet: document.getElementById(`tpl-sujet-${type}`).value, titre_header: document.getElementById(`tpl-titre-${type}`).value, couleur1: document.getElementById(`tpl-c1-${type}`).value, couleur2: document.getElementById(`tpl-c2-${type}`).value, contenu_html: q.root.innerHTML, ...pjData };
  try {
    const r = await fetch(`/api/email-templates/${type}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.template) {
      const i = templatesData.findIndex(x => x.type === type);
      if (i >= 0) templatesData[i] = d.template; else templatesData.push(d.template);
      afficherMessage(`✅ Template « ${type} » sauvegardé`);
    } else if (r.status === 401) {
      afficherMessage('❌ Non sauvegardé : session expirée. Reconnectez-vous puis cliquez à nouveau sur 💾 (ne rechargez pas la page).', 'error');
    } else {
      afficherMessage(`❌ Non sauvegardé : ${d.error || 'erreur ' + r.status}`, 'error');
    }
  } catch(e) { afficherMessage('❌ Non sauvegardé : erreur réseau', 'error'); }
}

async function previewTemplate(type) {
  const q = quillInstances[type]; if (!q) return;
  const pjData = getTemplatePJData(type);
  const body = { sujet: document.getElementById(`tpl-sujet-${type}`).value, titre_header: document.getElementById(`tpl-titre-${type}`).value, sous_titre_header: '', couleur1: document.getElementById(`tpl-c1-${type}`).value, couleur2: document.getElementById(`tpl-c2-${type}`).value, contenu_html: q.root.innerHTML, ...pjData };
  try { const r = await fetch(`/api/email-templates/${type}/preview`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d = await r.json(); document.getElementById('preview-iframe').srcdoc = d.html; ouvrirModal('modal-preview'); } catch(e){}
}

async function resetTemplate(type) {
  if (!confirm('Remettre le template par défaut ?')) return;
  try { const r = await fetch(`/api/email-templates/${type}/reset`,{method:'POST'}); if (r.ok) { afficherMessage('Template réinitialisé'); chargerDocumentsEtTemplates(); } } catch(e){}
}

// ========== UPLOAD DOCUMENTS ==========
let docARemplacer = null;
function ouvrirRemplacerDoc(id) {
  const d = documentsData.find(x => x.id === id);
  ouvrirUploadDoc(false);
  docARemplacer = id;
  document.getElementById('upload-titre').textContent = `🔄 Remplacer « ${d ? d.nom_email : ''} »`;
  document.getElementById('upload-nom-email').value = d ? d.nom_email : '';
}
function ouvrirUploadDoc(isTemplate) {
  docARemplacer = null;
  document.getElementById('upload-titre').textContent = isTemplate ? '📝 Upload template DOCX' : '📤 Upload pièce jointe';
  document.getElementById('upload-est-template').value = isTemplate ? 'true' : 'false';
  document.getElementById('upload-nom-email').value = '';
  document.getElementById('upload-fichier').value = '';
  ouvrirModal('modal-upload-doc');
  const zone = document.getElementById('upload-drop-zone');
  zone.onclick = () => document.getElementById('upload-fichier').click();
  document.getElementById('upload-fichier').onchange = e => { if (e.target.files[0]) zone.innerHTML = `<p>✅ ${e.target.files[0].name}</p>`; };
}

async function uploaderDocument() {
  const fichier = document.getElementById('upload-fichier').files[0];
  if (!fichier) return afficherMessage('Choisissez un fichier','error');
  const fd = new FormData();
  fd.append('fichier', fichier);
  fd.append('nom_email', document.getElementById('upload-nom-email').value || fichier.name);
  fd.append('est_template_docx', document.getElementById('upload-est-template').value);
  const btn = document.getElementById('btn-upload'); btn.disabled = true;
  const url = docARemplacer ? `/api/documents/${docARemplacer}/remplacer` : '/api/documents/upload';
  const remplacement = !!docARemplacer;
  const estTemplate = document.getElementById('upload-est-template').value === 'true';
  try { const r = await fetch(url,{method:'POST',body:fd}); if (r.ok) { fermerModal('modal-upload-doc'); docARemplacer = null; chargerDocumentsEtTemplates(); afficherMessage(remplacement ? 'Document remplacé — les emails enverront la nouvelle version' : (estTemplate ? 'Template uploadé' : 'PJ ajoutée — pensez à la cocher dans les templates email concernés puis à enregistrer')); } else { const d=await r.json().catch(()=>({})); afficherMessage(d.error||'Erreur upload','error'); } } catch(e) { afficherMessage('Erreur','error'); }
  btn.disabled = false;
}

async function supprimerDocument(id) {
  if (!confirm('Supprimer ce document ?')) return;
  try { await fetch(`/api/documents/${id}`,{method:'DELETE'}); chargerDocumentsEtTemplates(); afficherMessage('Supprimé'); } catch(e){}
}

// ========== DEPLOIEMENT ==========
async function chargerDeploiement() {
  const cont = document.getElementById('deploiement-container');
  // Charger les campagnes existantes
  try {
    const r = await fetch('/api/campagnes');
    const campagnes = await r.json();
    // Si campagne en_cours, afficher le suivi
    const enCours = campagnes.find(c => c.statut === 'en_cours');
    const terminee = campagnes.find(c => c.statut === 'terminee');
    if (enCours) { campagneEnCours = enCours; afficherSuiviCampagne(cont, enCours.id); return; }

    let html = `<div class="deploy-section"><h2>🚀 Campagne d'appel aux gardes</h2>
      <p class="deploy-desc">Envoyez un email d'invitation à tous les praticiens du département.</p>`;
    // Liste des campagnes passées
    if (campagnes.length > 0) {
      html += '<h3 style="margin-bottom:12px;font-size:16px">Campagnes existantes</h3>';
      campagnes.forEach(c => {
        html += `<div class="camp-list-item" onclick="${c.statut==='terminee'?`afficherSuiviCampagne(document.getElementById('deploiement-container'),${c.id})`:`chargerBrouillon(${c.id})`}">
          <div><strong>${c.nom||'Campagne '+c.annee_cible}</strong>
          <span style="color:#6b7280;font-size:12px;margin-left:8px">${c.nb_destinataires} destinataires · ${new Date(c.created_at).toLocaleDateString('fr-FR')}</span></div>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="camp-badge camp-${c.statut}">${c.statut==='brouillon'?'📝 Brouillon':c.statut==='en_cours'?'⏳ En cours':'✅ Terminée'}</span>
            <button class="btn btn-danger" onclick="event.stopPropagation();demanderSuppressionCampagne(${c.id},'${(c.nom||'Campagne '+c.annee_cible).replace(/'/g,"\\'")}',${c.annee_cible})" style="font-size:11px;padding:4px 8px">🗑️</button>
          </div></div>`;
      });
    }
    html += `<button class="btn btn-primary" onclick="nouvelleCampagne()" style="margin-top:16px">➕ Nouvelle campagne</button></div>`;
    cont.innerHTML = html;
  } catch(e) { cont.innerHTML = '<p style="color:#ef4444">Erreur chargement</p>'; }
}

let campagneASupprimer = null;

function demanderSuppressionCampagne(id, nom, annee) {
  campagneASupprimer = { id, nom, annee };
  const modal = document.getElementById('modal-suppr-campagne');
  document.getElementById('suppr-camp-nom').textContent = nom;
  document.getElementById('suppr-camp-annee').textContent = annee;
  document.getElementById('input-mdp-suppr').value = '';
  document.getElementById('suppr-inscriptions').checked = true;
  document.getElementById('erreur-suppr').textContent = '';
  modal.classList.add('active');
}

async function confirmerSuppressionCampagne() {
  const password = document.getElementById('input-mdp-suppr').value;
  const supprInscr = document.getElementById('suppr-inscriptions').checked;
  if (!password) { document.getElementById('erreur-suppr').textContent = 'Mot de passe requis'; return; }
  try {
    const r = await fetch(`/api/campagnes/${campagneASupprimer.id}/supprimer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, supprimer_inscriptions: supprInscr })
    });
    const d = await r.json();
    if (r.ok) {
      fermerModal('modal-suppr-campagne');
      afficherMessage(`Campagne supprimée — ${d.nb_destinataires} destinataires${supprInscr ? `, ${d.nb_inscriptions} inscriptions` : ''} nettoyés`);
      chargerDeploiement();
    } else {
      document.getElementById('erreur-suppr').textContent = d.error || 'Erreur';
    }
  } catch(e) { document.getElementById('erreur-suppr').textContent = 'Erreur réseau'; }
}

function nouvelleCampagne() {
  deployStep = 1; uploadResult = null; campagneEnCours = null;
  campagneConfig = { annee: anneeActive + 1, lien: '', signataire: 'Dr Agnès Danet', sujet: 'Service de garde – Inscription {{ANNEE}}' };
  afficherWizard();
}

function afficherWizard() {
  const cont = document.getElementById('deploiement-container');
  cont.innerHTML = `<div class="deploy-section"><h2>🚀 Nouvelle campagne</h2>
    <div class="workflow">${[{n:1,l:'Configuration'},{n:2,l:'Liste praticiens'},{n:3,l:'Email'},{n:4,l:'Lancement'},{n:5,l:'Suivi'}].map(s =>
      `<div class="wf-step ${s.n<deployStep?'done':s.n===deployStep?'active':''}" onclick="allerEtape(${s.n})"><div class="wf-num">${s.n}</div><div class="wf-label">${s.l}</div></div>`
    ).join('')}</div>
    <div id="deploy-panels"></div></div>`;
  afficherEtape();
}

function allerEtape(n) {
  if (n > deployStep + 1) return;
  if (n === 3 && !uploadResult) return afficherMessage('Importez d\'abord la liste','error');
  if (n === 4 && !campagneEnCours) return afficherMessage('Configurez d\'abord l\'email','error');
  deployStep = n; afficherWizard();
}

function afficherEtape() {
  const p = document.getElementById('deploy-panels');
  if (deployStep === 1) afficherEtape1(p);
  else if (deployStep === 2) afficherEtape2(p);
  else if (deployStep === 3) afficherEtape3(p);
  else if (deployStep === 4) afficherEtape4(p);
  else if (deployStep === 5 && campagneEnCours) afficherSuiviCampagne(document.getElementById('deploiement-container'), campagneEnCours.id);
}

function afficherEtape1(p) {
  p.innerHTML = `<h3 style="margin-bottom:16px">⚙️ Configuration</h3>
    <div class="config-grid">
      <div class="config-card"><h4>📅 Année cible</h4><select id="cfg-annee" onchange="campagneConfig.annee=parseInt(this.value);afficherWizard()">
        ${[anneeActive,anneeActive+1,anneeActive+2].map(y=>`<option value="${y}" ${y==campagneConfig.annee?'selected':''}>${y}</option>`).join('')}</select>
        <div class="config-hint">${campagneConfig.annee !== anneeActive
          ? `<span style="color:#b45309;font-weight:700">⚠️ L'année active de l'application est ${anneeActive}. Le lien d'invitation portera <code>annee=${campagneConfig.annee}</code>, le formulaire proposera donc bien des dates ${campagneConfig.annee}.</span>`
          : 'Les praticiens seront invités pour les gardes de cette année.'}</div></div>
      <div class="config-card"><h4>📧 Expéditeur</h4><input value="${EMAIL_FROM||'doc.cdo94@gmail.com'}" disabled style="background:#f3f4f6">
        <div class="config-hint">Configuré dans Brevo</div></div>
      <div class="config-card"><h4>🔗 Lien d'inscription</h4><input id="cfg-lien" value="${campagneConfig.lien||'…'}" readonly style="background:#f3f4f6">
        <div class="config-hint">Généré automatiquement (jeton du serveur + année ${campagneConfig.annee}). Inséré via {{LIEN_INSCRIPTION}}, complété pour chaque praticien.</div></div>
      <div class="config-card"><h4>✍️ Signataire</h4><input id="cfg-sign" value="${campagneConfig.signataire}" onchange="campagneConfig.signataire=this.value">
        <div class="config-hint">Via {{SIGNATAIRE}}</div></div>
    </div>
    <div class="step-nav"><div></div><button class="btn btn-primary" onclick="deployStep=2;afficherWizard()">Suivant → Liste praticiens</button></div>`;
  majLienInscription();
}

async function majLienInscription() {
  try {
    const r = await fetch(`/api/campagnes/lien-inscription?annee=${campagneConfig.annee}`);
    const d = await r.json();
    if (r.ok && d.lien) {
      campagneConfig.lien = d.lien;
      const el = document.getElementById('cfg-lien'); if (el) el.value = d.lien;
    }
  } catch (e) {}
}

const EMAIL_FROM = 'doc.cdo94@gmail.com';

function afficherEtape2(p) {
  let html = `<h3 style="margin-bottom:16px">📋 Liste des praticiens</h3>
    <p style="color:#6b7280;font-size:14px;margin-bottom:16px">Importez le fichier Excel des praticiens en exercice (format ONCD).</p>
    <div class="upload-drop-zone" id="deploy-upload-zone" onclick="document.getElementById('deploy-upload-file').click()">
      <p style="font-size:16px">📂 <strong>Glissez votre fichier Excel ici</strong> ou cliquez</p>
      <p style="font-size:12px;color:#9ca3af;margin-top:4px">.xlsx · Max 20 MB</p>
    </div>
    <input type="file" id="deploy-upload-file" accept=".xlsx,.xls,.csv" style="display:none">`;
  if (uploadResult) {
    html += afficherResultatUpload();
  }
  html += `<div class="step-nav"><button class="btn btn-secondary" onclick="deployStep=1;afficherWizard()">← Configuration</button>
    <button class="btn btn-primary" ${!uploadResult?'disabled':''} onclick="deployStep=3;afficherWizard()">Suivant → Email</button></div>`;
  p.innerHTML = html;

  // Events
  const fileInput = document.getElementById('deploy-upload-file');
  fileInput.onchange = e => { if (e.target.files[0]) uploaderListePraticiens(e.target.files[0]); };
  const zone = document.getElementById('deploy-upload-zone');
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('drop-active'); };
  zone.ondragleave = () => zone.classList.remove('drop-active');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('drop-active'); if (e.dataTransfer.files[0]) uploaderListePraticiens(e.dataTransfer.files[0]); };
}

async function uploaderListePraticiens(file) {
  const zone = document.getElementById('deploy-upload-zone');
  zone.innerHTML = '<p>⏳ Analyse en cours...</p>';
  const fd = new FormData(); fd.append('fichier', file);
  try {
    const r = await fetch('/api/campagnes/upload-liste', { method: 'POST', body: fd });
    const d = await r.json();
    if (!r.ok) { zone.innerHTML = `<p style="color:#ef4444">❌ ${d.error}</p>`; return; }
    uploadResult = d;
    afficherEtape2(document.getElementById('deploy-panels'));
  } catch (e) { zone.innerHTML = '<p style="color:#ef4444">Erreur réseau</p>'; }
}

function afficherResultatUpload() {
  const u = uploadResult;
  const s = u.stats;
  let html = `<div class="upload-result">
    <h4 style="color:#065f46;margin-bottom:4px">✅ Fichier importé</h4>
    <p style="color:#6b7280;font-size:13px">${u.total_rows} lignes analysées</p>
    <div class="upload-stats-grid">
      <div class="up-stat"><div class="n">${s.total}</div><div class="l">Praticiens</div></div>
      <div class="up-stat"><div class="n" style="color:#10b981">${s.avec_email}</div><div class="l">Avec email</div></div>
      <div class="up-stat"><div class="n" style="color:#ef4444">${s.sans_email}</div><div class="l">Sans email</div></div>
      <div class="up-stat"><div class="n" style="color:#f59e0b">${s.avec_email_prioritaire}</div><div class="l">Email prioritaire</div></div>
    </div>`;
  // Mapping auto-détecté
  html += `<h4 style="margin-top:16px;margin-bottom:8px">🔍 Colonnes détectées <span style="color:#6b7280;font-size:12px;font-weight:400">(modifiez si nécessaire)</span></h4>
    <div class="mapping-grid">`;
  const fields = [
    { key:'nom', label:'Nom', required:true },
    { key:'prenom', label:'Prénom' },
    { key:'email', label:'Email (prioritaire)', required:true },
    { key:'email2', label:'Email (2e choix)' },
    { key:'email3', label:'Email (3e choix)' },
    { key:'age', label:'Âge' },
    { key:'rpps', label:'RPPS' },
    { key:'ville', label:'Ville' },
    { key:'code_postal', label:'Code postal' },
    { key:'numero', label:'Adresse — n°' },
    { key:'voie', label:'Adresse — voie' },
    { key:'telephone', label:'Téléphone (prioritaire)' },
    { key:'telephone2', label:'Téléphone (secondaire)' },
  ];
  fields.forEach(f => {
    const selVal = u.mapping[f.key];
    html += `<div class="mapping-item"><label>${f.label}${f.required?' *':''}</label>
      <select onchange="updateMapping('${f.key}',this.value)" id="map-${f.key}">
        <option value="-1">— Non mappé —</option>
        ${u.headers.map((h,i) => `<option value="${i}" ${selVal===i?'selected':''}>${String.fromCharCode(65+i)}: ${h||'(vide)'}</option>`).join('')}
      </select></div>`;
  });
  html += '</div>';
  // Info priorité
  html += `<div style="margin-top:12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:12px;font-size:13px;color:#92400e;">
    💡 <strong>Priorité email :</strong> Pour chaque praticien, le système prend l'email prioritaire, sinon le 2e choix, sinon le 3e (par défaut : Email contact ONCD, puis Email pro, puis Email priv). Les praticiens sans aucun email valide seront exclus.<br>
    📝 <strong>Pré-remplissage :</strong> RPPS, adresse et téléphone (prioritaire, sinon secondaire) seront pré-remplis dans le formulaire d'inscription de chaque praticien ; il pourra les corriger.</div>`;
  // Preview
  if (u.preview && u.preview.length > 0) {
    html += `<div class="preview-mini"><table><thead><tr><th>Nom</th><th>Prénom</th><th>Email</th><th>RPPS</th><th>Téléphone</th><th>Adresse</th><th>Ville</th></tr></thead><tbody>
      ${u.preview.map(r => `<tr><td>${r.nom}</td><td>${r.prenom}</td><td class="${r.email?'em-found':'em-missing'}">${r.email||'⚠️ Aucun'}</td><td>${r.rpps}</td><td>${r.telephone||'—'}</td><td>${r.adresse||'—'}</td><td>${r.code_postal||''} ${r.ville}</td></tr>`).join('')}
      <tr><td colspan="7" style="text-align:center;color:#9ca3af;font-style:italic">... ${Math.max(0,u.total_rows-10)} autres lignes ...</td></tr>
    </tbody></table></div>`;
  }
  html += '</div>';
  return html;
}

async function updateMapping(key, val) {
  uploadResult.mapping[key] = val === '-1' ? null : parseInt(val);
  // Recalculer côté serveur
  try {
    const r = await fetch('/api/campagnes/recalculer-mapping', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upload_id: uploadResult.upload_id, mapping: uploadResult.mapping })
    });
    const d = await r.json();
    if (r.ok) { uploadResult.stats = d.stats; uploadResult.preview = d.preview; afficherEtape2(document.getElementById('deploy-panels')); }
  } catch (e) {}
}

function afficherEtape3(p) {
  // La liste des pièces jointes n'était chargée qu'en passant par l'onglet « Documents & Emails » :
  // sans ce détour, l'étape Email n'affichait aucune PJ et la campagne partait sans document.
  if (!documentsData || documentsData.length === 0) {
    p.innerHTML = '<div class="loading"><div class="spinner"></div><p>Chargement des pièces jointes...</p></div>';
    fetch('/api/documents').then(r => r.json()).then(d => {
      documentsData = Array.isArray(d) ? d : [];
      if (!documentsData.length) documentsData = [{ id: -1, actif: false }];   // évite une boucle si la bibliothèque est vide
      afficherEtape3(p);
    }).catch(() => { documentsData = [{ id: -1, actif: false }]; afficherEtape3(p); });
    return;
  }
  const contenuDefaut = `<p>Chère consœur, cher confrère,</p>
<p>Comme vous le savez, notre profession est soumise à la mise en place d'un service de garde obligatoire.</p>
<p>Concrètement pour notre département : deux praticiens seront d'astreinte les dimanches et jours fériés.</p>
<p>Pour satisfaire à cette obligation, nous vous demandons de vous inscrire, à la date qui vous convient, via le lien ci-dessous :</p>
<p>👉 <a href="{{LIEN_INSCRIPTION}}">{{LIEN_INSCRIPTION}}</a></p>
<p>Le document ci-joint rassemble toutes les informations qui répondront à vos questions.</p>
<p>Confraternellement,</p>
<p><strong>{{SIGNATAIRE}}</strong><br>Service de gardes : <a href="mailto:cdogardes94@gmail.com">cdogardes94@gmail.com</a></p>`;

  const pjDocs = documentsData.filter(d => !d.est_template_docx && d.actif);

  // PJ déjà enregistrées sur le brouillon : on les recoche à la réouverture
  let pjPre = [];
  try {
    const dj = campagneEnCours ? campagneEnCours.documents_joints : null;
    pjPre = dj === 'all' ? pjDocs.map(d => d.id) : JSON.parse(dj || '[]');
  } catch (e) {}

  let html = `<h3 style="margin-bottom:16px">✉️ Email d'invitation</h3>
    <div style="margin-bottom:12px"><button class="btn btn-primary" onclick="chargerTemplateInvitation()" style="font-size:12px;padding:8px 16px">📨 Charger le template « Invitation »</button> <span style="font-size:12px;color:#6b7280">Charge le contenu personnalisé depuis l'onglet Documents & Emails</span></div>
    <div class="tpl-field-row"><label>Sujet :</label><input class="tpl-input" id="camp-sujet" value="${campagneConfig.sujet.replace(/"/g,'&quot;')}"></div>
    <div id="quill-campagne" style="margin:16px 0;min-height:250px"></div>
    <div class="tpl-pj-section"><label>📎 Pièces jointes :</label><div class="tpl-pj-list" id="camp-pj-list">
      ${pjDocs.map(d => `<div class="tpl-pj-item"><input type="checkbox" data-doc-id="${d.id}" ${pjPre.includes(d.id) ? 'checked' : ''}><span>📄 ${d.nom_email}</span></div>`).join('')}
      ${pjDocs.length===0?'<p style="color:#9ca3af;font-size:12px">Aucune PJ disponible. Ajoutez-en dans l\'onglet Documents.</p>':''}
    </div></div>
    <div style="margin-top:12px;background:#eff6ff;border:1px solid #93c5fd;border-radius:8px;padding:12px;font-size:13px;color:#1e40af;">
      <strong>Variables :</strong> <code>{{NOM}}</code> <code>{{PRENOM}}</code> <code>{{ANNEE}}</code> <code>{{LIEN_INSCRIPTION}}</code> <code>{{SIGNATAIRE}}</code></div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-secondary" onclick="insererLienInscription(quillCampagne)">🔗 Insérer « Cliquez ici »</button><button class="btn btn-secondary" onclick="previewCampagneEmail()">👁️ Aperçu</button></div>
    <div class="step-nav"><button class="btn btn-secondary" onclick="deployStep=2;afficherWizard()">← Liste</button>
      <button class="btn btn-primary" onclick="creerCampagne()">Suivant → Lancement</button></div>`;
  p.innerHTML = html;

  // Init Quill
  setTimeout(() => {
    quillCampagne = new Quill('#quill-campagne', {
      theme: 'snow',
      modules: { toolbar: [[{header:[1,2,3,false]}],['bold','italic','underline'],[{list:'ordered'},{list:'bullet'}],['link'],['clean']] }
    });
    const existingContent = campagneEnCours ? campagneEnCours.contenu_html : null;
    quillCampagne.root.innerHTML = existingContent || contenuDefaut;
  }, 100);
}

async function chargerTemplateInvitation() {
  try {
    const r = await fetch('/api/email-templates/invitation');
    if (!r.ok) { afficherMessage('Template invitation non trouvé — personnalisez-le dans Documents & Emails', 'error'); return; }
    const tpl = await r.json();
    if (tpl.sujet) document.getElementById('camp-sujet').value = tpl.sujet;
    if (quillCampagne && tpl.contenu_html) quillCampagne.root.innerHTML = tpl.contenu_html;
    // Cocher les PJ du template
    try {
      // 'all' côté serveur = TOUS les documents actifs : on coche tout, sinon la
      // campagne partait sans aucune pièce jointe.
      const tousIds = documentsData.filter(d => d.actif && !d.est_template_docx).map(d => d.id);
      const pjIds = tpl.documents_joints === 'all' ? tousIds : JSON.parse(tpl.documents_joints || '[]');
      document.querySelectorAll('#camp-pj-list input[data-doc-id]').forEach(cb => {
        cb.checked = pjIds.includes(parseInt(cb.dataset.docId));
      });
    } catch(e) {}
    afficherMessage('Template invitation chargé');
  } catch(e) { afficherMessage('Erreur chargement template', 'error'); }
}

async function previewCampagneEmail() {
  if (!quillCampagne) return;
  const body = {
    sujet: document.getElementById('camp-sujet').value,
    titre_header: 'Service de garde – Inscription',
    sous_titre_header: '', couleur1: '#667eea', couleur2: '#764ba2',
    contenu_html: quillCampagne.root.innerHTML,
    annee: campagneConfig.annee
  };
  try {
    const r = await fetch('/api/email-templates/invitation/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    document.getElementById('preview-iframe').srcdoc = d.html; ouvrirModal('modal-preview');
  } catch (e) {}
}

async function creerCampagne() {
  if (!quillCampagne) return afficherMessage('Données manquantes', 'error');
  // Brouillon déjà créé (retour depuis l'étape 4) : on met à jour au lieu d'en recréer un
  // (le fichier importé n'existe plus côté serveur, la recréation échouait « Upload expiré »).
  if (campagneEnCours && campagneEnCours.statut === 'brouillon') return majBrouillonCampagne();
  if (!uploadResult) return afficherMessage('Importez d\'abord la liste', 'error');
  // Collecter PJ
  const pjIds = [];
  document.querySelectorAll('#camp-pj-list input[data-doc-id]').forEach(cb => { if (cb.checked) pjIds.push(parseInt(cb.dataset.docId)); });

  // Garde-fou 1 : aucune PJ cochée alors que des documents existent
  if (pjIds.length === 0 && documentsData.some(d => d.actif && !d.est_template_docx)) {
    if (!confirm("Aucune pièce jointe n'est sélectionnée.\n\nL'invitation partira sans document. Continuer ?")) return;
  }

  // Garde-fou 2 : année cible sans date ouverte (le formulaire serait vide)
  try {
    const rv = await fetch(`/api/dates-garde?annee=${campagneConfig.annee}`);
    const dts = await rv.json();
    const ouvertes = (Array.isArray(dts) ? dts : []).filter(d => d.active && new Date(d.date) >= new Date()).length;
    if (ouvertes === 0) {
      if (!confirm(`⚠️ Aucune date de garde ouverte pour ${campagneConfig.annee}.\n\nLes praticiens recevront l'invitation mais le formulaire sera vide. Continuer ?`)) return;
    }
  } catch (e) {}

  const body = {
    upload_id: uploadResult.upload_id,
    mapping: uploadResult.mapping,
    nom: `Campagne ${campagneConfig.annee}`,
    annee_cible: campagneConfig.annee,
    signataire: campagneConfig.signataire,
    sujet_email: document.getElementById('camp-sujet').value,
    contenu_html: quillCampagne.root.innerHTML,
    documents_joints: JSON.stringify(pjIds),
  };
  try {
    const r = await fetch('/api/campagnes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (r.ok) {
      campagneEnCours = d.campagne;
      afficherMessage(`Campagne créée (${d.campagne.nb_destinataires} destinataires)`);
      deployStep = 4; afficherWizard();
    } else afficherMessage(d.error || 'Erreur', 'error');
  } catch (e) { afficherMessage('Erreur réseau', 'error'); }
}

async function majBrouillonCampagne() {
  const pjIds = [];
  document.querySelectorAll('#camp-pj-list input[data-doc-id]').forEach(cb => { if (cb.checked) pjIds.push(parseInt(cb.dataset.docId)); });
  const body = {
    annee_cible: campagneConfig.annee,
    nom: `Campagne ${campagneConfig.annee}`,
    signataire: campagneConfig.signataire,
    sujet_email: document.getElementById('camp-sujet').value,
    contenu_html: quillCampagne.root.innerHTML,
    documents_joints: JSON.stringify(pjIds),
  };
  try {
    const r = await fetch(`/api/campagnes/${campagneEnCours.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      campagneEnCours = { ...campagneEnCours, ...d.campagne };
      afficherMessage('Brouillon de campagne mis à jour');
      deployStep = 4; afficherWizard();
    } else afficherMessage(d.error || `Erreur ${r.status}`, 'error');
  } catch (e) { afficherMessage('Erreur réseau', 'error'); }
}

async function testCampagne() {
  if (!campagneEnCours) return;
  const to = prompt('Adresse qui recevra le test :', 'doc.cdo94@gmail.com');
  if (!to) return;
  const btn = document.getElementById('btn-test-campagne'); if (btn) { btn.disabled = true; btn.textContent = '⏳ Envoi…'; }
  try {
    const r = await fetch(`/api/campagnes/${campagneEnCours.id}/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: to.trim() }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      campagneEnCours.test_envoye_at = new Date().toISOString();
      afficherMessage(`🧪 Test envoyé à ${d.to} (${d.pj} PJ)`);
      afficherWizard();
    } else afficherMessage(d.error || `Erreur ${r.status}`, 'error');
  } catch (e) { afficherMessage('Erreur réseau', 'error'); }
  if (btn) { btn.disabled = false; btn.textContent = "🧪 M'envoyer un test"; }
}

function afficherEtape4(p) {
  if (!campagneEnCours) { p.innerHTML = '<p>Pas de campagne. Revenez à l\'étape 3.</p>'; return; }
  const c = campagneEnCours;
  const nbDest = c.nb_destinataires;
  p.innerHTML = `<h3 style="margin-bottom:16px">🚀 Lancement</h3>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:20px">
      <div style="text-align:center;padding:20px;background:#f9fafb;border-radius:10px;border:2px solid #e5e7eb">
        <div style="font-size:32px">👥</div><div style="font-size:28px;font-weight:700;color:#667eea">${nbDest}</div><div style="font-size:12px;color:#6b7280">Destinataires</div></div>
      <div style="text-align:center;padding:20px;background:#f9fafb;border-radius:10px;border:2px solid #e5e7eb">
        <div style="font-size:32px">📧</div><div style="font-size:28px;font-weight:700;color:#667eea">${nbDest}</div><div style="font-size:12px;color:#6b7280">Emails à envoyer</div></div>
      <div style="text-align:center;padding:20px;background:#f9fafb;border-radius:10px;border:2px solid #e5e7eb">
        <div style="font-size:32px">📅</div><div style="font-size:28px;font-weight:700;color:#667eea">${c.annee_cible}</div><div style="font-size:12px;color:#6b7280">Année cible</div></div>
    </div>
    <div style="background:#eff6ff;border:2px solid #93c5fd;border-radius:10px;padding:20px;margin-bottom:20px">
      <h4 style="color:#1e40af;margin-bottom:12px">⏱️ Mode d'envoi</h4>
      <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px;cursor:pointer">
        <input type="radio" name="mode-envoi" value="progressif" checked style="accent-color:#667eea"> <strong>Progressif (recommandé)</strong></label>
      <p style="font-size:12px;color:#6b7280;margin-left:24px;margin-bottom:12px">~2s entre chaque email. Durée estimée : ~${Math.ceil(nbDest*2/60)} min</p>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
        <input type="radio" name="mode-envoi" value="immediat" style="accent-color:#667eea"> <strong>Immédiat</strong></label>
      <p style="font-size:12px;color:#6b7280;margin-left:24px">Rapide mais risque de throttling Brevo sur gros volumes.</p>
    </div>
    <div style="background:#fef2f2;border:2px solid #fca5a5;border-radius:10px;padding:16px;margin-bottom:20px">
      <p style="font-weight:700;color:#991b1b;margin-bottom:8px">⚠️ Vérification</p>
      <p style="color:#991b1b;font-size:14px">✅ Année : <strong>${c.annee_cible}</strong></p>
      <p style="color:#991b1b;font-size:14px">✅ ${nbDest} destinataires avec email valide</p>
      <p style="color:#991b1b;font-size:14px;word-break:break-all">✅ Lien : ${c.lien_inscription||'—'}</p>
    </div>
    <div style="background:#f0fdf4;border:2px solid #86efac;border-radius:10px;padding:16px;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <div><p style="font-weight:700;color:#166534;margin:0 0 4px">🧪 Email de test</p>
        <p style="font-size:13px;color:#166534;margin:0">${c.test_envoye_at ? `✅ Test envoyé le ${new Date(c.test_envoye_at).toLocaleString('fr-FR')}` : '⚠️ Aucun test envoyé — recommandé avant le lancement (lien, pièces jointes, mise en page).'}</p></div>
      <button class="btn btn-secondary" id="btn-test-campagne" onclick="testCampagne()">🧪 M'envoyer un test</button>
    </div>
    <button class="btn-launch-big" onclick="demanderAuthCampagne('lancer')">🔐 Authentification requise — Lancer (${nbDest} emails)</button>
    <div class="step-nav" style="margin-top:16px"><button class="btn btn-secondary" onclick="deployStep=3;afficherWizard()">← Email</button><div></div></div>`;
}

let authCampagneAction = 'lancer';
let relanceCibleType = null;
function demanderAuthCampagne(action) {
  authCampagneAction = action;
  document.getElementById('input-mdp-campagne').value = '';
  document.getElementById('erreur-campagne').textContent = '';
  if (action === 'relancer_cible') {
    const typeLabel = relanceCibleType === 'non_ouverts' ? 'les non-ouverts' : 'les ouverts non-cliqués';
    document.getElementById('auth-camp-desc').textContent = `Confirmez pour relancer ${typeLabel} avec l'email personnalisé.`;
    document.getElementById('btn-confirmer-campagne').textContent = '🔄 Relancer';
  } else {
    document.getElementById('auth-camp-desc').textContent = 'Confirmez votre identité pour lancer la campagne.';
    document.getElementById('btn-confirmer-campagne').textContent = '🚀 Confirmer';
  }
  ouvrirModal('modal-auth-campagne');
}

// Ouvrir la modal de relance ciblée avec éditeur email
function ouvrirRelanceCiblee(type, nb) {
  relanceCibleType = type;
  const isNonOuvert = type === 'non_ouverts';
  const titre = isNonOuvert ? '😴 Relancer les non-ouverts' : '👁️ Relancer les ouverts non-cliqués';
  const conseil = isNonOuvert
    ? 'Ces praticiens n\'ont pas ouvert votre email. Changez le sujet pour attirer leur attention.'
    : 'Ces praticiens ont lu votre email mais n\'ont pas cliqué. Simplifiez le message et rendez le lien plus visible.';
  const sujetDefaut = isNonOuvert
    ? 'RAPPEL URGENT — Inscription aux gardes dentaires {{ANNEE}}'
    : 'Plus que quelques jours pour vous inscrire aux gardes {{ANNEE}}';
  const contenuDefaut = isNonOuvert
    ? `<p>Cher(e) Docteur {{PRENOM}} {{NOM}},</p><p>Nous vous avons adressé un courrier concernant l'organisation des gardes dentaires pour l'année <strong>{{ANNEE}}</strong>, mais celui-ci semble ne pas avoir été lu.</p><p><strong>L'inscription aux gardes est une obligation ordinale</strong> et nous vous remercions de bien vouloir y donner suite dans les meilleurs délais.</p><p style="text-align:center;margin:24px 0"><a href="{{LIEN_INSCRIPTION}}" style="display:inline-block;background:#1a56db;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">📋 S'inscrire maintenant</a></p><p>Pour toute question, vous pouvez nous contacter par retour d'email.</p><p>Confraternellement,<br>{{SIGNATAIRE}}</p>`
    : `<p>Cher(e) Docteur {{PRENOM}} {{NOM}},</p><p>Vous avez récemment consulté notre courrier concernant les gardes dentaires <strong>{{ANNEE}}</strong>. Il semble que vous n'ayez pas encore finalisé votre inscription.</p><p><strong>La procédure ne prend que 2 minutes :</strong></p><p style="text-align:center;margin:24px 0"><a href="{{LIEN_INSCRIPTION}}" style="display:inline-block;background:#059669;color:white;padding:16px 40px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:18px">✅ Finaliser mon inscription</a></p><p>Cliquez simplement sur le bouton ci-dessus, choisissez votre date et validez.</p><p>Confraternellement,<br>{{SIGNATAIRE}}</p>`;

  // Créer ou mettre à jour la modal de relance
  let modal = document.getElementById('modal-relance-ciblee');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-relance-ciblee';
    modal.className = 'modal';
    document.body.appendChild(modal);
  }
  modal.innerHTML = `<div class="modal-content" style="max-width:750px">
    <div class="modal-header"><h3>${titre} (${nb} praticiens)</h3><button class="modal-close" onclick="fermerModal('modal-relance-ciblee')">&times;</button></div>
    <div class="modal-body">
      <div style="background:${isNonOuvert?'#FEF3C7':'#EDE9FE'};border-left:4px solid ${isNonOuvert?'#F59E0B':'#8B5CF6'};padding:12px 16px;border-radius:6px;margin-bottom:16px">
        <p style="margin:0;font-size:14px;color:${isNonOuvert?'#92400E':'#5B21B6'}">${conseil}</p>
      </div>
      <div class="form-group">
        <label class="form-label">Sujet de l'email de relance</label>
        <input type="text" id="relance-sujet" class="form-input" value="${sujetDefaut}" style="font-size:15px">
      </div>
      <div class="form-group">
        <label class="form-label">Contenu de l'email</label>
        <div id="relance-editeur" style="min-height:250px;background:white;border:1px solid #e2e8f0;border-radius:6px"></div>
        <p style="font-size:12px;color:#94a3b8;margin-top:6px">Variables disponibles : {{PRENOM}}, {{NOM}}, {{ANNEE}}, {{LIEN_INSCRIPTION}}, {{SIGNATAIRE}}</p>
      </div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">
        <button class="btn btn-secondary" onclick="fermerModal('modal-relance-ciblee')">Annuler</button>
        <button class="btn" style="background:${isNonOuvert?'#F59E0B':'#8B5CF6'};color:white" onclick="lancerRelanceCiblee()">🔄 Relancer ${nb} praticiens</button>
      </div>
    </div>
  </div>`;
  ouvrirModal('modal-relance-ciblee');

  // Initialiser Quill sur l'éditeur
  setTimeout(() => {
    if (window.relanceQuill) { try { window.relanceQuill = null; } catch(e){} }
    document.getElementById('relance-editeur').innerHTML = '';
    window.relanceQuill = new Quill('#relance-editeur', {
      theme: 'snow',
      modules: { toolbar: [['bold','italic','underline'],[{'color':[]},{'align':[]}],['link'],['clean']] }
    });
    window.relanceQuill.root.innerHTML = contenuDefaut;
  }, 100);
}

// Lancer la relance ciblée
function lancerRelanceCiblee() {
  const sujet = document.getElementById('relance-sujet').value;
  const contenu = window.relanceQuill ? window.relanceQuill.root.innerHTML : '';
  if (!sujet.trim()) { afficherMessage('Veuillez saisir un sujet', 'error'); return; }
  if (!contenu.trim() || contenu === '<p><br></p>') { afficherMessage('Veuillez saisir un contenu', 'error'); return; }
  // Stocker pour après auth
  window._relanceSujet = sujet;
  window._relanceContenu = contenu;
  fermerModal('modal-relance-ciblee');
  demanderAuthCampagne('relancer_cible');
}

async function confirmerLancementCampagne() {
  const mdp = document.getElementById('input-mdp-campagne').value;
  if (!mdp) { document.getElementById('erreur-campagne').textContent = 'Mot de passe requis'; return; }
  const btn = document.getElementById('btn-confirmer-campagne'); btn.disabled = true;

  if (authCampagneAction === 'relancer_cible') {
    try {
      const r = await fetch(`/api/campagnes/${campagneEnCours.id}/relancer-cible`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: mdp, type: relanceCibleType, sujet: window._relanceSujet, contenu_html: window._relanceContenu })
      });
      const d = await r.json();
      if (r.ok) {
        fermerModal('modal-auth-campagne');
        const typeLabel = relanceCibleType === 'non_ouverts' ? 'non-ouverts' : 'ouverts non-cliqués';
        afficherMessage(`Relance lancée : ${d.nb_relances} ${typeLabel}`);
        setTimeout(() => afficherSuiviCampagne(document.getElementById('deploiement-container'), campagneEnCours.id), 1000);
      } else document.getElementById('erreur-campagne').textContent = d.error || 'Erreur';
    } catch (e) { document.getElementById('erreur-campagne').textContent = 'Erreur réseau'; }
    btn.disabled = false; return;
  }

  const mode = document.querySelector('input[name="mode-envoi"]:checked')?.value || 'progressif';
  try {
    const r = await fetch(`/api/campagnes/${campagneEnCours.id}/lancer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: mdp, mode })
    });
    const d = await r.json();
    if (r.ok) {
      fermerModal('modal-auth-campagne');
      afficherMessage('🚀 Campagne lancée !');
      deployStep = 5;
      setTimeout(() => afficherSuiviCampagne(document.getElementById('deploiement-container'), campagneEnCours.id), 1000);
    } else document.getElementById('erreur-campagne').textContent = d.error || 'Erreur';
  } catch (e) { document.getElementById('erreur-campagne').textContent = 'Erreur réseau'; }
  btn.disabled = false;
}

// ========== SUIVI CAMPAGNE ==========
let suiviInterval = null;

async function afficherSuiviCampagne(cont, campagneId) {
  if (suiviInterval) clearInterval(suiviInterval);
  try {
    const r = await fetch(`/api/campagnes/${campagneId}`);
    const { campagne: c, stats } = await r.json();
    campagneEnCours = c;

    const total = c.nb_destinataires || 1;
    const env = (stats.envoye||0) + (stats.delivre||0) + (stats.ouvert||0) + (stats.clique||0);
    const del = (stats.delivre||0) + (stats.ouvert||0) + (stats.clique||0);
    const ouv = (stats.ouvert||0) + (stats.clique||0);
    const cli = stats.clique||0;
    const err = (stats.erreur||0) + (stats.bounce_hard||0) + (stats.bounce_soft||0) + (stats.bloque||0) + (stats.spam||0);
    const pEnv = ((env/total)*100).toFixed(1);
    const pDel = ((del/total)*100).toFixed(1);
    const pOuv = ((ouv/total)*100).toFixed(1);
    const pCli = ((cli/total)*100).toFixed(1);
    const nonOuv = (stats.envoye||0) + (stats.delivre||0);
    const ouvNonCli = stats.ouvert||0;

    let html = `<div class="deploy-section"><h2>📊 Suivi — ${c.nom||'Campagne '+c.annee_cible}</h2>
      <p class="deploy-desc">${c.statut==='en_cours'?'⏳ Envoi en cours...':'✅ Campagne terminée'} · ${total} destinataires · Lancée le ${c.lancee_at?new Date(c.lancee_at).toLocaleString('fr-FR'):'—'}</p>
      <div class="track-stats">
        <div class="track-card"><div class="tn" style="color:#3b82f6">${env}</div><div class="tp">${pEnv}%</div><div class="tl">Envoyés</div></div>
        <div class="track-card"><div class="tn" style="color:#10b981">${del}</div><div class="tp">${pDel}%</div><div class="tl">Délivrés</div></div>
        <div class="track-card"><div class="tn" style="color:#8b5cf6">${ouv}</div><div class="tp">${pOuv}%</div><div class="tl">Ouverts</div></div>
        <div class="track-card"><div class="tn" style="color:#f59e0b">${cli}</div><div class="tp">${pCli}%</div><div class="tl">Cliqués</div></div>
        <div class="track-card"><div class="tn" style="color:#ef4444">${err}</div><div class="tp">${((err/total)*100).toFixed(1)}%</div><div class="tl">Erreurs</div></div>
      </div>
      <div style="margin-bottom:20px">
        <div class="progress-row"><div class="progress-lbl">Envoyés</div><div class="progress-bar"><div class="progress-fill fill-env" style="width:${pEnv}%">${pEnv}%</div></div></div>
        <div class="progress-row"><div class="progress-lbl">Délivrés</div><div class="progress-bar"><div class="progress-fill fill-del" style="width:${pDel}%">${pDel}%</div></div></div>
        <div class="progress-row"><div class="progress-lbl">Ouverts</div><div class="progress-bar"><div class="progress-fill fill-ouv" style="width:${pOuv}%">${pOuv}%</div></div></div>
        <div class="progress-row"><div class="progress-lbl">Cliqués</div><div class="progress-bar"><div class="progress-fill fill-cli" style="width:${pCli}%">${pCli}%</div></div></div>
      </div>
      <h4 style="margin-bottom:8px">📋 Détail par praticien</h4>
      <div class="filter-bar" id="camp-filters">
        <div class="filter-chip active" onclick="filtrerDest('tous',this)">Tous (${total})</div>
        <div class="filter-chip" onclick="filtrerDest('envoye',this)">📤 Envoyés (${stats.envoye||0})</div>
        <div class="filter-chip" onclick="filtrerDest('delivre',this)">✅ Délivrés (${stats.delivre||0})</div>
        <div class="filter-chip" onclick="filtrerDest('ouvert',this)">👁️ Ouverts (${stats.ouvert||0})</div>
        <div class="filter-chip" onclick="filtrerDest('clique',this)">🔗 Cliqués (${cli})</div>
        <div class="filter-chip" onclick="filtrerDest('erreur',this)">❌ Erreurs (${err})</div>
        <div class="filter-chip" onclick="filtrerDest('non_ouverts',this)">😴 Non ouverts (${nonOuv})</div>
        <div class="filter-chip" onclick="filtrerDest('ouverts_non_cliques',this)">👁️‍🗨️ Ouverts non cliqués (${ouvNonCli})</div>
        <div class="filter-chip" onclick="filtrerDest('inscrits',this)" style="border-color:#16a34a;color:#16a34a;font-weight:700">🎯 Inscrits (${stats.inscrits||0})</div>
        <div class="filter-chip" onclick="filtrerDest('non_inscrits',this)" style="border-color:#dc2626;color:#dc2626;font-weight:700">🚫 Non inscrits (${stats.non_inscrits||0})</div>
      </div>
      <div class="dest-scroll" id="dest-table-container"><div class="loading"><div class="spinner"></div></div></div>
      <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary" onclick="afficherSuiviCampagne(document.getElementById('deploiement-container'),${c.id})">🔄 Rafraîchir</button>
        ${c.statut==='terminee'&&nonOuv>0?`<button class="btn btn-warning" onclick="ouvrirRelanceCiblee('non_ouverts',${nonOuv})">😴 Relancer les non-ouverts (${nonOuv})</button>`:''}
        ${c.statut==='terminee'&&ouvNonCli>0?`<button class="btn" style="background:#8b5cf6;color:white" onclick="ouvrirRelanceCiblee('ouverts_non_cliques',${ouvNonCli})">👁️ Relancer les ouverts non-cliqués (${ouvNonCli})</button>`:''}
        <button class="btn btn-secondary" onclick="chargerDeploiement()">← Retour</button>
      </div></div>`;
    cont.innerHTML = html;
    chargerDestinataires(campagneId, 'tous');

    // Auto-refresh si en cours
    if (c.statut === 'en_cours') {
      suiviInterval = setInterval(() => afficherSuiviCampagne(cont, campagneId), 10000);
    }
  } catch (e) { cont.innerHTML = '<p style="color:#ef4444">Erreur chargement suivi</p>'; }
}

async function filtrerDest(filtre, el) {
  document.querySelectorAll('#camp-filters .filter-chip').forEach(c => c.classList.remove('active'));
  if (el) el.classList.add('active');
  if (campagneEnCours) chargerDestinataires(campagneEnCours.id, filtre);
}

async function chargerDestinataires(campagneId, filtre) {
  const cont = document.getElementById('dest-table-container');
  try {
    const r = await fetch(`/api/campagnes/${campagneId}/destinataires?filtre=${filtre}`);
    const dests = await r.json();
    if (dests.length === 0) { cont.innerHTML = '<p style="text-align:center;color:#9ca3af;padding:20px">Aucun résultat pour ce filtre.</p>'; return; }
    cont.innerHTML = `<table class="dest-table"><thead><tr><th>Praticien</th><th>Email</th><th>Statut</th><th>Ouverts</th><th>Clics</th><th>Dernière activité</th></tr></thead><tbody>
      ${dests.map(d => {
        const dotCls = d.statut === 'clique' ? 'dot-clique' : d.statut === 'ouvert' ? 'dot-ouvert' : d.statut === 'delivre' ? 'dot-delivre' : d.statut === 'envoye' ? 'dot-envoye' : d.statut === 'en_attente' ? 'dot-attente' : 'dot-erreur';
        const stLabel = { en_attente:'En attente', envoye:'Envoyé', delivre:'Délivré', ouvert:'Ouvert', clique:'Cliqué', erreur:'Erreur', bounce_hard:'Bounce', bounce_soft:'Bounce', bloque:'Bloqué', spam:'Spam' }[d.statut] || d.statut;
        const inscBadge = d.inscrit_at ? ` <span title="Inscrit le ${new Date(d.inscrit_at).toLocaleString('fr-FR')}" style="background:#dcfce7;color:#166534;border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700">🎯 INSCRIT</span>` : '';
        return `<tr><td><strong>${d.nom} ${d.prenom}</strong></td><td style="font-size:11px">${d.email}</td>
          <td><span class="status-dot ${dotCls}"></span>${stLabel}${inscBadge}</td>
          <td>${d.nb_ouvertures>0?'👁️ '+d.nb_ouvertures:'—'}</td>
          <td>${d.nb_clics>0?'🔗 '+d.nb_clics:'—'}</td>
          <td style="font-size:11px;color:#6b7280">${d.derniere_activite?new Date(d.derniere_activite).toLocaleString('fr-FR'):'—'}</td></tr>`;
      }).join('')}
    </tbody></table>`;
  } catch (e) { cont.innerHTML = '<p style="color:#ef4444">Erreur</p>'; }
}

async function chargerBrouillon(id) {
  try {
    const r = await fetch(`/api/campagnes/${id}`);
    const { campagne } = await r.json();
    campagneEnCours = campagne;
    campagneConfig.annee = campagne.annee_cible;
    campagneConfig.lien = campagne.lien_inscription;
    campagneConfig.signataire = campagne.signataire;
    campagneConfig.sujet = campagne.sujet_email;
    deployStep = 4; afficherWizard();
  } catch (e) { afficherMessage('Erreur', 'error'); }
}


