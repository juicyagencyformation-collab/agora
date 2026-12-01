// frontend/js/rituels.js
// Rituels quotidiens de l'accueil (migration 129, 2026-12-01) : la question du jour (un toucher,
// puis votre village comparé à toute la France) et le quiz du village (3 questions, un essai par
// jour, série 🔥, score à partager avec son lien d'invitation). Serveur : worker/src/routes/rituels.ts.

async function chargerRituelsAccueil() {
  const zone = document.getElementById('rituels-accueil');
  if (!zone || window.EST_EXPLORATEUR) return;
  const lire = (chemin) => appelApi(`/${window.COMMUNE_SLUG}/rituels/${chemin}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [question, quiz, eveil, premiersPas] = await Promise.all([lire('question'), lire('quiz'), lire('eveil'), lire('premiers-pas')]);
  zone.innerHTML = '';
  if (premiersPas) { const carte = renderPremiersPas(premiersPas); if (carte) zone.appendChild(carte); }
  if (eveil) { const carte = renderEveilVillage(eveil); if (carte) zone.appendChild(carte); }
  if (question) zone.appendChild(renderQuestionDuJour(question));
  if (quiz) zone.appendChild(renderBandeauQuiz(quiz));
}

// ── « Éveillez votre village » (migration 130) : jauge commune à tous, paliers ──
function renderEveilVillage(e) {
  if (e.demo || e.habitants >= e.seuils.objectif) return null;
  const officiel = e.espace_officiel;
  const max = e.seuils.objectif;
  const pct = (n) => Math.min(100, Math.round((n / max) * 100));
  const finEssai = e.essai_mur?.jusqu_au ? new Date(`${e.essai_mur.jusqu_au}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : null;
  const paliers = officiel
    ? [{ n: max, texte: 'Village éveillé : 10 % des habitants sont là 🎉' }]
    : [
      { n: e.seuils.essai, texte: e.essai_mur ? `Mur des voisins ouvert à l'essai${finEssai && e.essai_mur.actif ? ` jusqu'au ${finEssai}` : ''}` : 'Le Mur des voisins s\'ouvre à l\'essai 30 jours' },
      { n: e.seuils.mairie, texte: e.mairie_invitee ? 'Votre mairie va être invitée' : 'Nous présentons l\'application à votre mairie' },
      { n: max, texte: 'Village éveillé 🎉' },
    ];
  const prochain = paliers.find((p) => e.habitants < p.n);
  const reste = prochain ? prochain.n - e.habitants : 0;
  const carte = document.createElement('div');
  carte.className = 'carte-rituel carte-eveil-village';
  carte.innerHTML = `
    <p class="etiquette-rituel">🌅 Éveillez votre village <span>${e.habitants} inscrit${e.habitants > 1 ? 's' : ''}</span></p>
    <div class="jauge-eveil"><i style="width:${pct(e.habitants)}%"></i>
      ${paliers.map((p) => `<b class="${e.habitants >= p.n ? 'atteint' : ''}" style="left:${pct(p.n)}%">${p.n}</b>`).join('')}
    </div>
    ${prochain ? `<p class="prochain-eveil">Encore <strong>${reste} habitant${reste > 1 ? 's' : ''}</strong> : ${escapeAttr(prochain.texte.charAt(0).toLowerCase() + prochain.texte.slice(1))}</p>` : ''}
    <ul class="paliers-eveil">${paliers.map((p) => `<li class="${e.habitants >= p.n ? 'atteint' : ''}"><span>${e.habitants >= p.n ? '✓' : p.n}</span>${escapeAttr(p.texte)}</li>`).join('')}</ul>
    <button type="button" class="btn-inviter-eveil">📣 Inviter des proches · +40 XP chacun</button>`;
  carte.querySelector('.btn-inviter-eveil').addEventListener('click', () => (typeof partagerLienInvitation === 'function' ? partagerLienInvitation('voisin') : null));
  return carte;
}

// ── « Mes premiers pas » : 6 missions, bonus +30 XP et badge une fois tout fait ──
const MISSIONS_PREMIERS_PAS = {
  notifications: { texte: 'Activer les notifications', icone: '🔔', aller: () => activerOnglet('profil') },
  question: { texte: 'Répondre à la question du jour', icone: '❓', aller: () => document.querySelector('.carte-question-jour')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) },
  quiz: { texte: 'Jouer au quiz du village', icone: '🧠', aller: () => document.querySelector('.bandeau-quiz')?.click() },
  inviter: { texte: 'Inviter quelqu\'un de votre foyer', icone: '🏠', aller: () => (typeof partagerLienInvitation === 'function' ? partagerLienInvitation('foyer') : null) },
  alerte: { texte: 'Publier une alerte ou un perdu / trouvé', icone: '🚨', aller: () => activerOnglet('alertes') },
  enigme: { texte: 'Créer ou trouver une énigme photo', icone: '🧭', aller: () => activerOnglet('chasse-tresor') },
};
function renderPremiersPas(d) {
  if (d.xp_gagne || d.nouveaux_badges?.length) setTimeout(() => traiterRecompense(d), 600);
  const cleMasquee = `agora_premiers_pas_masques_${window.COMMUNE_SLUG}`;
  let masque = false;
  try { masque = Boolean(localStorage.getItem(cleMasquee)); } catch { /* stockage indisponible */ }
  if (d.deja_recompense || masque) return null;
  const faites = d.missions.filter((m) => m.fait).length;
  if (d.termine) return null;
  const carte = document.createElement('details');
  carte.className = 'carte-rituel carte-premiers-pas';
  carte.open = faites < 3;
  carte.innerHTML = `
    <summary><span class="etiquette-rituel">🌱 Mes premiers pas <span>${faites}/${d.missions.length}</span></span>
      <span class="jauge-premiers-pas"><i style="width:${Math.round((faites / d.missions.length) * 100)}%"></i></span>
      <small>Tout faire : +${d.bonus_xp} XP et le badge 🏡 Bien arrivé</small></summary>
    <ul class="missions-premiers-pas">${d.missions.map((m) => {
      const info = MISSIONS_PREMIERS_PAS[m.cle];
      return `<li class="${m.fait ? 'faite' : ''}"><button type="button" data-mission="${m.cle}" ${m.fait ? 'disabled' : ''}>
        <span class="case-mission">${m.fait ? '✓' : info.icone}</span>${escapeAttr(info.texte)}${m.fait ? '' : '<i>›</i>'}</button></li>`;
    }).join('')}</ul>
    <button type="button" class="masquer-premiers-pas">Masquer</button>`;
  carte.querySelectorAll('[data-mission]').forEach((b) => b.addEventListener('click', () => MISSIONS_PREMIERS_PAS[b.dataset.mission].aller()));
  carte.querySelector('.masquer-premiers-pas').addEventListener('click', () => {
    try { localStorage.setItem(cleMasquee, '1'); } catch { /* stockage indisponible */ }
    carte.remove();
  });
  return carte;
}

// ── Question du jour ──
function renderQuestionDuJour(d) {
  const carte = document.createElement('div');
  carte.className = 'carte-rituel carte-question-jour';
  const dessiner = () => {
    const repondu = d.ma_reponse !== null && d.ma_reponse !== undefined;
    const totalVillage = repondu ? d.village.reduce((a, b) => a + b, 0) : 0;
    const totalFrance = repondu ? d.france.reduce((a, b) => a + b, 0) : 0;
    const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
    carte.innerHTML = `
      <p class="etiquette-rituel">❓ La question du jour ${repondu ? '<span class="fait">✓ Répondu</span>' : '<span>+2 XP</span>'}</p>
      <h4>${escapeAttr(d.question)}</h4>
      ${repondu ? `
        <div class="resultats-question-jour">
          ${d.choix.map((c, i) => `<div class="ligne-resultat-question ${i === d.ma_reponse ? 'mien' : ''}">
            <div class="libelle-resultat-question"><span>${escapeAttr(c)}${i === d.ma_reponse ? ' <b>✓</b>' : ''}</span><strong>${pct(d.village[i], totalVillage)} %</strong></div>
            <div class="barre-resultat-question"><i style="width:${pct(d.village[i], totalVillage)}%"></i></div>
            <small>France : ${pct(d.france[i], totalFrance)} %</small>
          </div>`).join('')}
        </div>
        <p class="pied-rituel">${totalVillage} habitant${totalVillage > 1 ? 's' : ''} d'ici ${totalVillage > 1 ? 'ont' : 'a'} répondu · ${totalFrance.toLocaleString('fr-FR')} en France · nouvelle question demain</p>`
        : `<div class="choix-question-jour">${d.choix.map((c, i) => `<button type="button" data-choix="${i}">${escapeAttr(c)}</button>`).join('')}</div>`}`;
    carte.querySelectorAll('[data-choix]').forEach((b) => b.addEventListener('click', async () => {
      carte.querySelectorAll('[data-choix]').forEach((x) => { x.disabled = true; });
      b.classList.add('choisi');
      const res = await appelApi(`/${window.COMMUNE_SLUG}/rituels/question`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ choix: Number(b.dataset.choix) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { afficherToastMessage(data.erreur || 'Réponse non enregistrée.', 'erreur'); carte.querySelectorAll('[data-choix]').forEach((x) => { x.disabled = false; }); return; }
      Object.assign(d, { ma_reponse: data.ma_reponse, village: data.village, france: data.france });
      dessiner();
      traiterRecompense(data);
    }));
  };
  dessiner();
  return carte;
}

// ── Quiz du village ──
function renderBandeauQuiz(d) {
  const bandeau = document.createElement('button');
  bandeau.type = 'button';
  bandeau.className = 'carte-rituel bandeau-quiz';
  const dessiner = () => {
    const joue = Boolean(d.partie);
    bandeau.innerHTML = `
      <span class="icone-quiz">🧠</span>
      <span class="texte-quiz"><b>Le quiz du village</b>
        <small>${joue ? `${carresQuiz(d)} ${d.partie.score}/3${d.village ? ` · village : ${d.village.joueurs} joueur${d.village.joueurs > 1 ? 's' : ''}` : ''}` : '3 questions · jusqu\'à +7 XP'}</small></span>
      ${d.serie ? `<span class="serie-quiz">🔥 ${d.serie}</span>` : ''}
      <span class="action-quiz">${joue ? 'Voir' : 'Jouer'}</span>`;
  };
  dessiner();
  bandeau.addEventListener('click', () => ouvrirQuiz(d, dessiner));
  return bandeau;
}

function carresQuiz(d) {
  return d.questions.map((q, i) => (d.partie.reponses[i] === q.bonne ? '🟩' : '🟥')).join('');
}

function ouvrirQuiz(d, rafraichirBandeau) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay-quiz';
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));
  const fermer = () => { overlay.classList.remove('visible'); setTimeout(() => overlay.remove(), 250); };
  const reponses = [];

  const ecranQuestion = (i) => {
    const q = d.questions[i];
    overlay.innerHTML = `<div class="carte-quiz">
      <div class="tete-quiz"><span>🧠 Quiz du village</span><span>${i + 1} / ${d.questions.length}</span><button type="button" class="fermer-quiz" aria-label="Fermer">✕</button></div>
      <div class="progression-quiz">${d.questions.map((_, k) => `<i class="${k < i ? 'fait' : k === i ? 'en-cours' : ''}"></i>`).join('')}</div>
      <h3 class="question-quiz">${escapeAttr(q.q)}</h3>
      <div class="choix-quiz">${q.choix.map((c, k) => `<button type="button" data-k="${k}">${escapeAttr(c)}</button>`).join('')}</div>
    </div>`;
    overlay.querySelector('.fermer-quiz').addEventListener('click', fermer);
    overlay.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', async () => {
      b.classList.add('choisi');
      overlay.querySelectorAll('[data-k]').forEach((x) => { x.disabled = true; });
      reponses.push(Number(b.dataset.k));
      await new Promise((r) => setTimeout(r, 280));
      if (i + 1 < d.questions.length) { ecranQuestion(i + 1); return; }
      overlay.querySelector('.choix-quiz').insertAdjacentHTML('afterend', '<p class="attente-quiz">Correction…</p>');
      const res = await appelApi(`/${window.COMMUNE_SLUG}/rituels/quiz`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reponses }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { afficherToastMessage(data.erreur || 'Quiz non enregistré.', 'erreur'); fermer(); return; }
      Object.assign(d, { questions: data.questions, partie: data.partie, serie: data.serie, village: data.village });
      rafraichirBandeau();
      ecranResultat(true);
      setTimeout(() => traiterRecompense(data), 900);
    }));
  };

  const ecranResultat = (vientDeJouer) => {
    const score = d.partie.score;
    const titre = score === 3 ? 'Sans faute ! 🎉' : score === 2 ? 'Bien joué !' : score === 1 ? 'Pas mal !' : 'Ce sera mieux demain !';
    overlay.innerHTML = `<div class="carte-quiz resultat">
      <div class="tete-quiz"><span>🧠 Quiz du village</span><span></span><button type="button" class="fermer-quiz" aria-label="Fermer">✕</button></div>
      <div class="score-quiz ${vientDeJouer ? 'anime' : ''}"><b>${score}</b>/3</div>
      <p class="titre-score-quiz">${titre}</p>
      <p class="carres-score-quiz">${carresQuiz(d)}${d.serie ? ` · 🔥 ${d.serie} jour${d.serie > 1 ? 's' : ''} d'affilée` : ''}</p>
      ${d.village ? `<p class="village-quiz">Aujourd'hui au village : ${d.village.joueurs} joueur${d.village.joueurs > 1 ? 's' : ''}${d.village.moyenne !== null ? `, moyenne ${String(d.village.moyenne).replace('.', ',')}/3` : ''}${d.village.sans_faute ? `, ${d.village.sans_faute} sans faute` : ''}</p>` : ''}
      <div class="corrections-quiz">${d.questions.map((q, i) => {
        const juste = d.partie.reponses[i] === q.bonne;
        return `<div class="correction-quiz ${juste ? 'juste' : 'faux'}"><p><b>${juste ? '✓' : '✗'}</b> ${escapeAttr(q.q)}</p>
          <p class="bonne-quiz">${escapeAttr(q.choix[q.bonne])}${juste ? '' : ` <small>(vous : ${escapeAttr(q.choix[d.partie.reponses[i]] ?? '—')})</small>`}</p>
          <p class="info-quiz">💡 ${escapeAttr(q.info)}</p></div>`;
      }).join('')}</div>
      <button type="button" class="btn-partager-quiz">📤 Partager mon score</button>
      <p class="pied-rituel">Nouveau quiz demain matin.</p>
    </div>`;
    overlay.querySelector('.fermer-quiz').addEventListener('click', fermer);
    overlay.querySelector('.btn-partager-quiz').addEventListener('click', () => partagerScoreQuiz(d));
  };

  if (d.partie) ecranResultat(false); else ecranQuestion(0);
}

// Partage façon « Wordle » : les carrés, la série et le lien d'invitation personnel (parrainage).
async function partagerScoreQuiz(d) {
  let lien = 'https://plateforme-agora.fr';
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/invitation`);
    if (res.ok) lien = (await res.json()).lien;
  } catch { /* lien générique */ }
  const date = new Date(`${d.jour}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const texte = `🧠 Quiz du village · ${date}\n${carresQuiz(d)} ${d.partie.score}/3${d.serie > 1 ? ` · 🔥 ${d.serie} jours` : ''}\nÀ toi de jouer :`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Quiz du village', text: texte, url: lien }); } catch { /* annulé */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${texte} ${lien}`);
    afficherToastMessage('Score copié : collez-le dans un message.', 'succes');
  } catch { afficherToastMessage(`${texte} ${lien}`, 'info'); }
}
