// frontend/backoffice/js/vues.js — assemble la page du backoffice, puis démarre Alpine (2026-12-02).
//
// index.html ne contient plus que la coquille (navigation, recherche ⌘K, fenêtres) : chaque écran
// vit dans frontend/backoffice/vues/*.html (la fiche commune et les Réglages sont eux-mêmes en
// plusieurs morceaux, vues/fiche/*.html et vues/reglages/*.html). Un repère
//   <div data-inclure="vues/aujourdhui.html"></div>
// est remplacé ici par le contenu du fichier, morceaux imbriqués compris, AVANT de charger Alpine :
// Alpine voit donc exactement la même page qu'avant le découpage (un seul composant, mêmes
// variables). Tous les morceaux sont demandés en parallèle, une seule fois, puis mis en cache par le
// navigateur grâce au ?v= ci-dessous.
//
// Version : celle du ?v= de CE script dans index.html. Après toute retouche d'un fichier de vues/,
// changer le ?v= de vues.js dans index.html suffit à faire recharger tous les morceaux.
(() => {
  const VERSION = new URL(document.currentScript.src).searchParams.get('v') || 'dev';
  const ALPINE = '/backoffice/vendor/alpine.min.js?v=20261016-1';

  // Repères à remplacer dans `racine`, y compris dans le contenu des <template> (x-if, x-for) que
  // querySelectorAll ne parcourt pas : un morceau de la fiche est dans le <template x-if> de l'écran.
  function reperes(racine) {
    const trouves = [...racine.querySelectorAll('[data-inclure]')];
    for (const t of racine.querySelectorAll('template')) trouves.push(...reperes(t.content));
    return trouves;
  }

  async function telecharger(chemin) {
    const url = '/backoffice/' + chemin + '?v=' + encodeURIComponent(VERSION);
    for (let essai = 1; essai <= 3; essai++) {
      try {
        const r = await fetch(url, { credentials: 'same-origin' });
        if (r.ok) return await r.text();
      } catch { /* réseau : nouvel essai */ }
      await new Promise((ok) => setTimeout(ok, 300 * essai));
    }
    return null;
  }

  async function inclure(racine) {
    await Promise.all(reperes(racine).map(async (repere) => {
      const chemin = repere.dataset.inclure;
      const html = await telecharger(chemin);
      if (html === null) {
        // Visible tout de suite, plutôt qu'un écran vide sans explication.
        repere.outerHTML = '<div class="bo-erreur-vue">⚠ Une partie du backoffice (' + chemin.replace(/[<>&"]/g, '')
          + ") n'a pas pu être chargée. Vérifiez la connexion puis rechargez la page.</div>";
        return;
      }
      const fragment = document.createRange().createContextualFragment(html);
      await inclure(fragment); // morceaux imbriqués (fiche, réglages)
      repere.replaceWith(fragment);
    }));
  }

  function demarrerAlpine() {
    const s = document.createElement('script');
    s.src = ALPINE;
    document.body.appendChild(s); // Alpine démarre de lui-même une fois chargé
  }

  const pret = document.readyState === 'loading'
    ? new Promise((ok) => document.addEventListener('DOMContentLoaded', ok, { once: true }))
    : Promise.resolve();
  pret.then(() => inclure(document)).catch((e) => console.error('Assemblage du backoffice :', e)).finally(demarrerAlpine);
})();
