// worker/src/lib/push.ts
import { buildPushHTTPRequest } from '@pushforge/builder';
import { supabaseSelect, supabaseDelete } from '../db';

export interface BilanPush { appareils: number; reussis: number; statuts: number[] }

// Envoie une notification push à une liste d'utilisateurs (tous appareils confondus).
// Échoue silencieusement par abonné — un envoi raté ne doit jamais faire échouer la
// création de contenu qui l'a déclenché. Les abonnements expirés (404/410) sont nettoyés.
// Renvoie un bilan (utilisé par le bouton « notification de test » du profil) ; tout refus du
// service de notification est tracé dans les journaux du Worker (code + domaine du service,
// jamais l'adresse d'abonnement ni l'utilisateur) — avant le 2026-11-29 ils passaient inaperçus.
export async function envoyerNotificationAUtilisateurs(
  env: any, commune_id: string, userIds: string[], titre: string, corps: string, url: string,
): Promise<BilanPush> {
  const bilan: BilanPush = { appareils: 0, reussis: 0, statuts: [] };
  if (!userIds.length) return bilan;

  const subs = await supabaseSelect(env, 'push_subscriptions', {
    select: 'id,endpoint,p256dh,auth',
    commune_id: `eq.${commune_id}`,
    user_id: `in.(${userIds.join(',')})`,
  });
  bilan.appareils = subs.length;
  if (!subs.length) return bilan;

  await Promise.all(subs.map(async (s: any) => {
    try {
      const { endpoint, headers, body } = await buildPushHTTPRequest({
        privateJWK: JSON.parse(env.VAPID_PRIVATE_KEY),
        subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        message: {
          payload: { title: titre, body: corps, url },
          adminContact: 'mailto:contact@plateforme-agora.fr',
          options: { ttl: 86400, urgency: 'normal' },
        },
      });
      const res = await fetch(endpoint, { method: 'POST', headers, body });
      bilan.statuts.push(res.status);
      if (res.ok) bilan.reussis++;
      else console.error('[push] refus du service de notification', res.status, new URL(s.endpoint).host);
      if (res.status === 404 || res.status === 410) {
        // Abonnement mort (désinstallation, permission révoquée...) : on le retire.
        await supabaseDelete(env, 'push_subscriptions', { id: `eq.${s.id}` });
      }
    } catch (e) {
      // Échec réseau isolé pour cet abonné : on continue avec les autres, sans jamais
      // faire remonter d'erreur vers la route appelante (création d'article/chasse/énigme).
      bilan.statuts.push(0);
      console.error('[push] envoi impossible', (e as Error)?.message);
    }
  }));
  return bilan;
}

// Récupère les user_id des citoyens de la commune ayant activé une catégorie de notification.
export async function utilisateursAbonnesA(env: any, commune_id: string, colonnePreference: string): Promise<string[]> {
  const users = await supabaseSelect(env, 'users', {
    select: 'id', commune_id: `eq.${commune_id}`, [colonnePreference]: 'eq.true',
  });
  return users.map((u: any) => u.id);
}
