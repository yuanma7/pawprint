// Everything known about a place, put together. The person's own answers come first, then the council's,
// as it sets the rules, then what other dog owners share.

import { councilPlaceFor, councilPlaces, type CouncilPlace } from './council-places';
import { detailsOf, hasDetails, isSamePlace, myPlaces, type Answers, type Details, type Exception, type MyPlace } from './place-details';
import { QUESTIONS, type Question, type Topic } from './place-words';
import type { Place } from './places';
import { sharedPlaceFor, sharedPlaces, type SharedPlace, type Tally } from './shared-places';

export interface Known {
  details: Details | null;
  counts: Partial<Record<Topic, string>>; // "7 people say yes, 3 say sometimes", when they differ
  mixed: Topic[]; // others' answers differ too much to pick one
}

/** The council's details, if its off-leash rule isn't what the person answered. */
export function differentRule(place: Place): CouncilPlace | null {
  const own = detailsOf(place);
  const council = councilPlaceFor(place);
  const answer = own?.answers.offLeash;
  const rule = council?.details.answers.offLeash;
  if (!own || !answer || !rule) return null;
  const isMissingSome = rule === 'sometimes' && council.details.except.some((reason) => !own.except.includes(reason));
  return answer !== rule || isMissingSome ? council : null;
}

/** For lists and filters: there is no room for both there, so the council's off-leash rule wins. */
function withRule(place: Place, details: Details | null): Details | null {
  const council = differentRule(place)?.details;
  if (!details || !council) return details;
  const { answers, except, times } = council;
  return { ...details, answers: { ...details.answers, offLeash: answers.offLeash }, except, times };
}

/** The places I've been to, for the list. */
export const visitedPlaces = (): MyPlace[] => myPlaces().map((one) => ({ ...one, details: withRule(one.place, one.details) }));

const byPeople = (tally: Tally) => Object.entries(tally).sort(([, a], [, b]) => b - a);

/** "7 people say yes, 3 say sometimes" */
function inWords(tally: Tally, { choices }: Question): string {
  return byPeople(tally)
    .map(([answer, people], i) => {
      const says = `${people === 1 ? 'says' : 'say'} ${choices.find(({ value }) => value === answer)?.text.toLowerCase()}`;
      return i > 0 ? `${people} ${says}` : `${people} ${people === 1 ? 'person' : 'people'} ${says}`;
    })
    .join(', ');
}

/** What people agree on, or null if they don't. */
function agreed(tally: Tally, { topic, choices }: Question): string | null {
  const [first, second] = byPeople(tally);
  if (!second) return first[0];
  // Better to check the sign than to be told it is always fine.
  if (topic === 'offLeash') return 'sometimes';
  const total = Object.values(tally).reduce((sum, people) => sum + people, 0);
  const isClear = choices.length > 2 ? first[1] > second[1] : first[1] / total >= 2 / 3;
  return isClear ? first[0] : null;
}

function combine(place: Place, own: Details | null, council: Details | null, shared: SharedPlace | null): Known {
  const mine = hasDetails(own) ? own : null;
  const kind = mine?.kind ?? council?.kind ?? shared?.kind ?? null;
  const known: Known = { details: null, counts: {}, mixed: [] };
  if (!mine && !council && !shared) return known;

  const answers: Answers = {};
  let except: Exception[] = [];
  let times = '';
  for (const question of kind ? QUESTIONS[kind] : []) {
    const { topic } = question;
    const from = [mine, council].find((details) => details?.answers[topic]);
    const tally = shared?.answers[topic] ?? {};
    const others = Object.keys(tally);
    const answer = from?.answers[topic] ?? (others.length > 0 ? agreed(tally, question) : null);
    if (answer) Object.assign(answers, { [topic]: answer });
    else if (others.length > 0) known.mixed.push(topic);
    // The person knows their own mind, so nobody else's answers are shown under theirs.
    const isDifferent = others.length > 1 || (from === council && others.some((other) => other !== answer));
    if (from !== mine && isDifferent) known.counts[topic] = inWords(tally, question);

    if (topic === 'offLeash' && answer === 'sometimes') {
      if (from) ({ except, times } = from);
      else except = Object.keys(shared!.except).filter((reason) => shared!.except[reason] * 2 >= (tally.sometimes ?? 0)) as Exception[];
    }
  }
  known.details = {
    key: '',
    place,
    kind,
    answers,
    except,
    times,
    note: '',
    photos: [],
    updatedAt: 0,
  };
  return known;
}

export function whatIsKnown(place: Place): Known {
  return combine(place, detailsOf(place), councilPlaceFor(place)?.details ?? null, sharedPlaceFor(place));
}

/** Every place that can be on the Nearby map: those I've been to, the councils', and those others share. */
export function nearbyPlaces(): MyPlace[] {
  const found: MyPlace[] = myPlaces().filter(({ place }) => place.lat !== undefined && place.lng !== undefined);
  const others = [
    ...councilPlaces().map(({ key, place }) => ({ key, place })),
    ...sharedPlaces().map(({ place }) => ({ key: `id:${place.id}`, place })),
  ];
  for (const { key, place } of others) {
    if (!found.some((other) => isSamePlace(place, other.place))) found.push({ key, place, visits: [], details: null });
  }
  return found.map((one) => ({ ...one, details: withRule(one.place, whatIsKnown(one.place).details) }));
}
