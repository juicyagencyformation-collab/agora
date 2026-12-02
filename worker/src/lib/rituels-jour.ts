// worker/src/lib/rituels-jour.ts
// Contenu des rituels du jour (question du jour + 3 questions de quiz), géré depuis le backoffice depuis
// le 2026-12-02 (migration 134, écran « ☀️ Rituels du jour »).
//
// Règle centrale : le contenu d'un jour est FIGÉ au premier affichage (table rituels_jours). Des
// habitants y répondent (la réponse est une POSITION de choix) : modifier, masquer, insérer ou
// réordonner des questions ne doit jamais changer une journée déjà servie. Le jour suivant prend la
// question ACTIVE suivante (par rang), puis on reboucle sur la liste.
// Le tout premier jour géré en base (aucun jour figé avant) part de la rotation écrite dans le code
// (indices ci-dessous), pour continuer exactement ce que l'app affichait.
// Secours : base injoignable, tables absentes (migration pas encore lancée) ou vides → listes du
// code (lib/rituels-contenu.ts), comme avant la migration.
import { supabaseSelect, supabaseInsert } from '../db';
import { QUESTIONS_DU_JOUR, QUIZ } from './rituels-contenu';

export type QuestionJour = { id: string | null; q: string; choix: string[] };
export type QuestionQuiz = { id: string | null; q: string; choix: string[]; bonne: number; info: string };
export type LigneQuestion = { id: string; rang: number; question: string; choix: string[]; masquee: boolean };
export type LigneQuiz = LigneQuestion & { bonne: number; info: string };
export const NB_QUESTIONS_QUIZ = 3;

// Jour en heure de Paris (AAAA-MM-JJ) : la même question partout en France le même jour.
export function jourParis(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

// — Rotation écrite dans le code (avant la migration 134, et en secours) —
// Ancrée le 2026-12-02 (voir l'historique : rang modulo taille de liste changeait le contenu du jour
// à chaque ajout) : ce jour-là question 56 et jeu 5, puis un cran par jour.
export const JOUR_ANCRE = '2026-12-02';
const QUESTION_ANCRE = 56;
const JEU_ANCRE = 5;
function rangDuJour(jour: string): number {
  return Math.floor((Date.parse(`${jour}T00:00:00Z`) - Date.parse('2026-01-01T00:00:00Z')) / 86400000);
}
const modulo = (n: number, m: number) => ((n % m) + m) % m;
const joursDepuisAncre = (jour: string) => rangDuJour(jour) - rangDuJour(JOUR_ANCRE);
export function indexQuestionCode(jour: string, nb = QUESTIONS_DU_JOUR.length) {
  return modulo(QUESTION_ANCRE + joursDepuisAncre(jour), nb);
}
export function indexJeuCode(jour: string, nbJeux = Math.floor(QUIZ.length / NB_QUESTIONS_QUIZ)) {
  return modulo(JEU_ANCRE + joursDepuisAncre(jour), nbJeux);
}
export function questionDuCode(jour: string): QuestionJour {
  const q = QUESTIONS_DU_JOUR[indexQuestionCode(jour)];
  return { id: null, q: q.q, choix: q.choix };
}
export function quizDuCode(jour: string): QuestionQuiz[] {
  const debut = indexJeuCode(jour) * NB_QUESTIONS_QUIZ;
  return QUIZ.slice(debut, debut + NB_QUESTIONS_QUIZ).map((q) => ({ id: null, ...q }));
}

// — Choix du jour (pur, sans base) —
// Les listes sont triées par rang et contiennent AUSSI les questions masquées (pour retrouver le rang
// d'une question servie puis masquée). `precedent` = le dernier jour figé avant `jour`, ou null.
function premiereActiveApres<T extends { rang: number; masquee: boolean }>(liste: T[], rang: number, inclus = false): T | null {
  const actives = liste.filter((l) => !l.masquee);
  if (!actives.length) return null;
  return actives.find((l) => (inclus ? l.rang >= rang : l.rang > rang)) ?? actives[0];
}
export function choisirJour(
  questions: LigneQuestion[], quiz: LigneQuiz[], jour: string,
  precedent: { question_id: string; quiz_ids: string[] } | null,
): { question: LigneQuestion; quiz: LigneQuiz[] } | null {
  const tri = <T extends { rang: number }>(l: T[]) => [...l].sort((a, b) => a.rang - b.rang);
  const qs = tri(questions);
  const qz = tri(quiz);
  if (!qs.some((l) => !l.masquee) || qz.filter((l) => !l.masquee).length < NB_QUESTIONS_QUIZ) return null;

  // Point de départ : après ce qui a été servi la veille (ou le dernier jour servi), sinon la rotation du code.
  const rangQuestionPrecedente = precedent ? qs.find((l) => l.id === precedent.question_id)?.rang : undefined;
  const question = rangQuestionPrecedente !== undefined
    ? premiereActiveApres(qs, rangQuestionPrecedente)!
    : premiereActiveApres(qs, indexQuestionCode(jour), true)!;

  const dernierQuiz = precedent ? qz.find((l) => l.id === precedent.quiz_ids[precedent.quiz_ids.length - 1]) : undefined;
  let rang = dernierQuiz ? dernierQuiz.rang : indexJeuCode(jour) * NB_QUESTIONS_QUIZ;
  let inclus = !dernierQuiz;
  const choisies: LigneQuiz[] = [];
  while (choisies.length < NB_QUESTIONS_QUIZ) {
    const suivante = premiereActiveApres(qz, rang, inclus)!;
    choisies.push(suivante);
    rang = suivante.rang;
    inclus = false;
  }
  return { question, quiz: choisies };
}

const COLONNES_QUESTION = 'id,rang,question,choix,masquee';
const COLONNES_QUIZ = 'id,rang,question,choix,bonne,info,masquee';
const versQuestion = (l: LigneQuestion): QuestionJour => ({ id: l.id, q: l.question, choix: l.choix });
const versQuiz = (l: LigneQuiz): QuestionQuiz => ({ id: l.id, q: l.question, choix: l.choix, bonne: l.bonne, info: l.info });

export async function chargerListesRituels(env: any): Promise<{ questions: LigneQuestion[]; quiz: LigneQuiz[] }> {
  const [questions, quiz] = await Promise.all([
    supabaseSelect(env, 'rituels_questions', { select: COLONNES_QUESTION, order: 'rang.asc', limit: '5000' }),
    supabaseSelect(env, 'rituels_quiz', { select: COLONNES_QUIZ, order: 'rang.asc', limit: '10000' }),
  ]);
  return { questions, quiz };
}

async function lireJourFige(env: any, jour: string) {
  const [fige] = await supabaseSelect(env, 'rituels_jours', { select: 'jour,question_id,quiz_ids', jour: `eq.${jour}` });
  return fige ?? null;
}

// Contenu d'un jour : lu s'il est déjà figé, sinon choisi puis figé (le premier arrivé gagne : si deux
// habitants ouvrent l'app au même instant, la clé primaire sur le jour refuse le second, qui relit).
// `figer: false` = simple aperçu (demain, dans le backoffice), rien n'est écrit.
export async function contenuDuJour(env: any, jour: string, { figer = true } = {}): Promise<{ question: QuestionJour; quiz: QuestionQuiz[]; source: 'base' | 'code' }> {
  const secours = () => ({ question: questionDuCode(jour), quiz: quizDuCode(jour), source: 'code' as const });
  try {
    const { questions, quiz } = await chargerListesRituels(env);
    const depuisFige = (f: any) => {
      const question = questions.find((l) => l.id === f.question_id);
      const lignesQuiz = (f.quiz_ids as string[]).map((id) => quiz.find((l) => l.id === id));
      if (!question || lignesQuiz.some((l) => !l)) return null;
      return { question: versQuestion(question), quiz: (lignesQuiz as LigneQuiz[]).map(versQuiz), source: 'base' as const };
    };
    const fige = await lireJourFige(env, jour);
    if (fige) return depuisFige(fige) ?? secours();

    const [precedent] = await supabaseSelect(env, 'rituels_jours', {
      select: 'jour,question_id,quiz_ids', jour: `lt.${jour}`, order: 'jour.desc', limit: '1',
    });
    const choix = choisirJour(questions, quiz, jour, precedent ?? null);
    if (!choix) return secours();
    if (figer) {
      try {
        await supabaseInsert(env, 'rituels_jours', { jour, question_id: choix.question.id, quiz_ids: choix.quiz.map((l) => l.id) });
      } catch {
        const gagnant = await lireJourFige(env, jour);
        if (gagnant) return depuisFige(gagnant) ?? secours();
      }
    }
    return { question: versQuestion(choix.question), quiz: choix.quiz.map(versQuiz), source: 'base' };
  } catch (err) {
    console.warn('Rituels : contenu du code en secours', (err as Error)?.message);
    return secours();
  }
}
