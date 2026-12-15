// worker/src/backoffice/index.ts
// Point d'entrée du backoffice interne Juicy Solutions. Monté sur /backoffice, AVANT la
// résolution de tenant (/:slug/*) dans worker/src/index.ts — sinon "backoffice" serait pris
// pour un slug de commune. Aucune route ici ne dépend d'un commune_id : périmètre transverse.
import exportCommune from './export-commune';
import suiviCommunes from './suivi-communes';
import documentsCommune from './documents-commune';
import preuvesCgu from './preuves-cgu';
import quotaResend from './quota-resend';
import viePlateforme from './vie-plateforme';
import rituelsContenu from './rituels';
import geocachettesBo from './geocachettes';
import plaquette from './plaquette';
import { routesStaff as conventionsStaff, routesFormulaire as conventionFormulaire } from './conventions';
import annoncesPlateforme from './annonces-plateforme';
import { Hono } from 'hono';
import auth from './auth';
import administration, { TOUS_LES_ONGLETS } from './administration';
import prospection from './prospection';
import onboarding from './onboarding';
import facturation from './facturation';
import { chargerFiche } from './modele-fiche';
import { chargerAfficheCitoyens } from './modele-affiche';
import { chargerBareme, chargerOffresTexte, structurerOffresTexte } from './tarification';
import { chargerContenuTexte } from './contenu-texte';
import { supabaseSelect, supabaseInsert, supabaseUpdate } from '../db';
import { verifierSignatureSvix } from '../lib/svix';
import { traiterEmailRecu } from './emails-recus';
import { demandeContactSchema, emailDemandeContactHtml, sujetDemandeContact } from './demande-contact';
import { envoyerEmail } from '../lib/email';

const app = new Hono();

// Contenu de la fiche de présentation — PUBLIC (pas d'auth) : la fiche est consultable par les
// communes via le lien de l'email. Contenu marketing uniquement, rien de sensible. L'édition,
// elle, passe par /administration/modele-fiche (protégée).
// ?slug= : renvoie aussi les onglets actifs de la commune, pour que la fiche n'affiche que les
// modules réellement ouverts chez elle (l'application montre déjà publiquement lesquels sont
// verrouillés : rien de sensible). Slug inconnu ou absent : onglets_actifs = null, tout s'affiche.
app.get('/fiche-contenu', async (c) => {
  const slug = (c.req.query('slug') || '').trim();
  let onglets_actifs: string[] | null = null;
  if (/^[a-z0-9-]{1,80}$/.test(slug)) {
    const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id', slug: `eq.${slug}` });
    if (commune) {
      const desactives = (await supabaseSelect(c.env, 'onglets_config', {
        select: 'cle', commune_id: `eq.${commune.id}`, actif: 'eq.false',
      })).map((o: any) => o.cle);
      onglets_actifs = TOUS_LES_ONGLETS.filter((cle) => !desactives.includes(cle));
    }
  }
  return c.json({ ...(await chargerFiche(c.env)), onglets_actifs });
});

// Contenu de l'affiche citoyenne (voir modele-affiche.ts) — PUBLIC (pas d'auth) : imprimée par
// une commune DÉJÀ cliente pour ses administrés, lien envoyé dans l'email de bienvenue. Rien de
// sensible (nom + logo de la commune, tous deux déjà publics sur son app).
app.get('/affiche-citoyens-contenu', async (c) => {
  const slug = c.req.query('slug') || '';
  return c.json(await chargerAfficheCitoyens(c.env, slug, c.req.query('type') === 'jeux' ? 'jeux' : 'citoyens'));
});

// Barème tarifaire au nombre d'habitants + textes des 3 offres (voir tarification.ts) — PUBLIC
// (pas d'auth) : consommé par la landing page (accueil.html) pour calculer le prix en direct
// selon la population saisie par le visiteur ET afficher les labels/accroches/fonctionnalités
// éditées depuis le backoffice. Rien de sensible, c'est exactement ce qu'affiche déjà le site.
app.get('/tarifs-contenu', async (c) => {
  const [bareme, offresTexteBrut] = await Promise.all([chargerBareme(c.env), chargerOffresTexte(c.env)]);
  return c.json({ ...bareme, offres: structurerOffresTexte(offresTexteBrut) });
});

// Petits textes citoyen éditables sans déploiement (popup module verrouillé, checklist de
// démarrage — voir contenu-texte.ts) — PUBLIC (pas d'auth) : consommé par l'app citoyenne
// (frontend/js/navigation.js, dashboard.js) une fois le tenant résolu. Rien de sensible, ce sont
// des textes d'aide identiques pour toutes les communes.
app.get('/contenu-texte', async (c) => {
  return c.json(await chargerContenuTexte(c.env));
});

// Formulaire « Commune fondatrice » de la landing page (voir demande-contact.ts) — PUBLIC (pas
// d'auth). Envoie un email à la boîte contact, reply_to = le demandeur pour lui répondre en un
// clic. Champ piège rempli = robot : on répond « ok » sans rien envoyer (ne pas l'aider à
// comprendre qu'il a été détecté).
app.post('/demande-contact', async (c) => {
  const body = demandeContactSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Merci de vérifier les champs du formulaire.' }, 400);
  if (body.data.site_web) return c.json({ ok: true });
  const destinataire = c.env.EMAIL_CONTACT || 'contact@plateforme-agora.fr';
  const id = await envoyerEmail(
    c.env, destinataire, sujetDemandeContact(body.data), emailDemandeContactHtml(body.data),
    undefined, body.data.email,
  );
  if (!id) return c.json({ erreur: 'Envoi impossible pour le moment.' }, 502);
  return c.json({ ok: true });
});

// Webhook Resend (bounces / plaintes / ouvertures / clics / réponses reçues) — PUBLIC mais
// authentifié par SIGNATURE Svix. Enregistre l'email rejeté et signale l'adresse sur le prospect ;
// alimente aussi le suivi structuré des envois de prospection (envois_prospection, migration 040)
// pour le funnel envoyé → ouvert → cliqué → rejeté par variante A/B ; et capture (sans IA, voir
// emails-recus.ts) les réponses reçues des mairies dans une boîte de réception triée par mots-clés.
app.post('/webhook-resend', async (c) => {
  const corpsBrut = await c.req.text();
  const svixId = c.req.header('svix-id');
  const svixTs = c.req.header('svix-timestamp');
  const svixSig = c.req.header('svix-signature');

  // Resend impose un webhook (donc un secret distinct) par type d'événement. On accepte
  // plusieurs secrets : la signature est valide si elle correspond à L'UN d'eux.
  // RESEND_WEBHOOK_SECRET_ENGAGEMENT : webhook dédié à email.opened/email.clicked.
  // RESEND_WEBHOOK_SECRET_RECEIVED : webhook dédié à email.received ("Receiving", nécessite un
  // enregistrement MX sur le domaine — voir Resend → Domains). Les deux se créent dans Resend et
  // pointent vers cette même URL.
  const secrets = [
    c.env.RESEND_WEBHOOK_SECRET, c.env.RESEND_WEBHOOK_SECRET_COMPLAINED, c.env.RESEND_WEBHOOK_SECRET_ENGAGEMENT,
    c.env.RESEND_WEBHOOK_SECRET_RECEIVED,
  ].filter(Boolean);
  let ok = false;
  for (const secret of secrets) {
    if (await verifierSignatureSvix(secret, svixId, svixTs, svixSig, corpsBrut)) { ok = true; break; }
  }
  if (!ok) {
    // Diagnostic minimal, sans jamais logger un secret : combien de secrets sont configurés
    // (0 = un RESEND_WEBHOOK_SECRET_* n'a jamais été posé via `wrangler secret put`) et le type
    // d'événement reçu, pour distinguer "webhook jamais créé côté Resend" de "secret erroné".
    let typeEvt = '(illisible)';
    try { typeEvt = JSON.parse(corpsBrut)?.type || '(sans type)'; } catch { /* corps non-JSON */ }
    console.error(`Webhook Resend rejeté (signature invalide) — ${secrets.length} secret(s) configuré(s), type d'événement : ${typeEvt}`);
    return c.json({ erreur: 'Signature invalide' }, 401);
  }

  let evt: any;
  try { evt = JSON.parse(corpsBrut); } catch { return c.json({ erreur: 'Corps invalide' }, 400); }

  if (evt?.type === 'email.bounced' || evt?.type === 'email.complained') {
    const eventId = c.req.header('svix-id') || null;
    const to = evt?.data?.to;
    const destinataires: string[] = Array.isArray(to) ? to : (to ? [to] : []);
    const sujet = evt?.data?.subject || null;
    const raison = evt?.data?.bounce?.message || evt?.data?.bounce?.subType || evt?.data?.reason || evt.type;

    // Un bounce "Permanent" (adresse qui n'existe plus) justifie de bloquer les renvois
    // automatiques ; un bounce "Transient"/générique (typiquement un filtrage anti-spam en
    // volume côté fournisseur — Orange/Wanadoo notamment, constaté le 2026-08-31 : ~200 bounces
    // le même jour, même message générique, même fournisseur) ne veut pas dire que l'adresse est
    // mauvaise. La bloquer quand même rendait "Corriger via l'annuaire" inopérant sur toute cette
    // catégorie : l'annuaire renvoie la même adresse, déjà correcte, donc rien ne se débloquait
    // jamais (voir aussi enrichirDepuisAnnuaire dans prospection.ts, assoupli pour ce même cas).
    // Un signalement (email.complained) reste TOUJOURS bloquant quel que soit son type : c'est un
    // choix délibéré du destinataire, pas un aléa technique d'acheminement.
    const bounceType = evt?.data?.bounce?.type;
    const bloquant = evt.type === 'email.complained' || bounceType === 'Permanent';

    for (const email of destinataires) {
      if (!email) continue;
      const [prospect] = await supabaseSelect(c.env, 'prospects', { select: 'nom', contact_email: `eq.${email}` });
      const existant = eventId
        ? await supabaseSelect(c.env, 'emails_rejetes', { select: 'id', event_id: `eq.${eventId}`, email: `eq.${email}` })
        : [];
      if (!existant.length) {
        await supabaseInsert(c.env, 'emails_rejetes', {
          event_id: eventId, email, commune_nom: prospect?.nom || null, sujet, type: evt.type, raison,
        });
      }
      if (!bloquant) continue; // journalisé pour visibilité, mais aucun renvoi futur bloqué
      await supabaseUpdate(c.env, 'prospects', { email_invalide: true }, { contact_email: `eq.${email}` });
      // Même signal côté communes CLIENTES (rappels d'échéance, email de présentation) —
      // jusqu'ici seuls les prospects étaient tracés. Alimente le badge de santé du backoffice.
      await supabaseUpdate(c.env, 'communes', { email_invalide: true }, { contact_email: `eq.${email}` });
      await supabaseUpdate(c.env, 'communes', { email_invalide: true }, { email_mairie: `eq.${email}` });
    }

    const emailIdRejete = evt?.data?.email_id;
    if (emailIdRejete) {
      await supabaseUpdate(c.env, 'envois_prospection', { rejete_le: new Date().toISOString() }, {
        resend_email_id: `eq.${emailIdRejete}`, rejete_le: 'is.null',
      });
    }
  } else if (evt?.type === 'email.opened' || evt?.type === 'email.clicked') {
    // Corrélation précise par resend_email_id (voir prospecterUn) — ne concerne que les envois
    // de prospection, pas tous les emails de la plateforme (les autres n'ont pas de ligne
    // envois_prospection, l'update ci-dessous est alors un no-op silencieux).
    const emailId = evt?.data?.email_id;
    if (emailId) {
      const [envoi] = await supabaseSelect(c.env, 'envois_prospection', {
        select: 'id,ouvert_le,clique_le', resend_email_id: `eq.${emailId}`,
      });
      if (envoi) {
        // Ne garde que la PREMIÈRE ouverture/premier clic (des relectures répétées ne doivent
        // pas fausser la date du premier signal d'intérêt).
        if (evt.type === 'email.opened' && !envoi.ouvert_le) {
          await supabaseUpdate(c.env, 'envois_prospection', { ouvert_le: new Date().toISOString() }, { id: `eq.${envoi.id}` });
        }
        if (evt.type === 'email.clicked' && !envoi.clique_le) {
          await supabaseUpdate(c.env, 'envois_prospection', {
            clique_le: new Date().toISOString(), lien_clique: evt?.data?.click?.link || null,
          }, { id: `eq.${envoi.id}` });
        }
      }
    }
  } else if (evt?.type === 'email.received') {
    // Le webhook ne porte que les métadonnées (email_id, from...), jamais le corps du message —
    // le rappel à l'API Resend pour le récupérer est déporté en arrière-plan pour renvoyer 200
    // tout de suite (sinon Resend, faute de réponse rapide, retente l'envoi — voir traiterEmailRecu
    // pour la protection anti-doublon par event_id, qui couvre ce cas).
    const emailId = evt?.data?.email_id;
    const fromMeta = evt?.data?.from;
    const sujet = evt?.data?.subject || null;
    const messageId = evt?.data?.message_id || null;
    const eventId = c.req.header('svix-id');
    if (emailId && fromMeta && eventId) {
      c.executionCtx.waitUntil(
        traiterEmailRecu(c.env, eventId, emailId, fromMeta, sujet, messageId)
          .catch((err) => console.error(`traiterEmailRecu a échoué pour l'email ${emailId} :`, err)),
      );
    } else {
      console.error(`Webhook email.received reçu mais incomplet (email_id=${!!emailId}, from=${!!fromMeta}, svix-id=${!!eventId})`);
    }
  }
  return c.json({ ok: true });
});

app.route('/auth', auth);
app.route('/administration', administration);
app.route('/administration', facturation);
app.route('/prospection', prospection);
app.route('/onboarding', onboarding);
app.route('/annonces-plateforme', annoncesPlateforme);
app.route('/conventions', conventionsStaff);
app.route('/export-commune', exportCommune);
app.route('/suivi', suiviCommunes);
app.route('/documents', documentsCommune);
app.route('/preuves-cgu', preuvesCgu);
app.route('/quota-resend', quotaResend);
app.route('/vie-plateforme', viePlateforme);
app.route('/rituels', rituelsContenu);
app.route('/geocachettes', geocachettesBo);
app.route('/plaquette', plaquette);
// Public, sans session : la secrétaire de mairie remplit les infos de la convention par jeton.
app.route('/convention-formulaire', conventionFormulaire);

export default app;
