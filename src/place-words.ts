// The questions about a place, and how the answers read.

import { daysAgo, fromKey, PHONE, shortDate } from './dates';
import type { Answers, Details, Exception, Kind } from './place-details';
import type { Walk } from './walks';

export type Topic = keyof Answers;

export interface Question {
  topic: Topic;
  text: string;
  choices: { value: string; text: string; reads: string }[]; // what the button says, and what it means later
}

export const KINDS: { value: Kind; text: string; examples: string }[] = [
  { value: 'outdoors', text: 'Outdoors', examples: 'Park, beach, trail' },
  { value: 'venue', text: 'Venue', examples: 'Café, pub, shop' },
];

export const EXCEPTIONS: { value: Exception; text: string }[] = [
  { value: 'sport', text: 'When sport is on' },
  { value: 'times', text: 'At set times' },
  { value: 'seasons', text: 'In some seasons' },
];

const question = (topic: Topic, text: string, choices: [string, string, string][]): Question => ({
  topic,
  text,
  choices: choices.map(([value, label, reads]) => ({ value, text: label, reads })),
});

export const QUESTIONS: Record<Kind, Question[]> = {
  outdoors: [
    question('offLeash', 'Off-leash', [
      ['yes', 'Yes', 'Off-leash'],
      ['sometimes', 'Sometimes', 'Off-leash sometimes'],
      ['no', 'No', 'On leash only'],
    ]),
    question('fenced', 'Fully fenced', [
      ['yes', 'Yes', 'Fully fenced'],
      ['partly', 'Partly', 'Partly fenced'],
      ['no', 'No', 'Not fenced'],
    ]),
    question('swimming', 'Swimming', [
      ['yes', 'Yes', 'Swimming'],
      ['no', 'No', 'No swimming'],
    ]),
    question('water', 'Drinking water', [
      ['yes', 'Yes', 'Drinking water'],
      ['no', 'No', 'No drinking water'],
    ]),
    question('shade', 'Shade', [
      ['lots', 'Lots', 'Lots of shade'],
      ['some', 'Some', 'Some shade'],
      ['none', 'None', 'No shade'],
    ]),
    question('lights', 'Lights at night', [
      ['yes', 'Yes', 'Lights at night'],
      ['no', 'No', 'No lights at night'],
    ]),
  ],
  venue: [
    question('dogs', 'Dogs allowed', [
      ['inside', 'Inside', 'Dogs allowed inside'],
      ['outside', 'Outside only', 'Dogs allowed outside only'],
      ['no', 'No', 'Dogs not allowed'],
    ]),
  ],
};

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** "Off-leash, fully fenced, some shade" */
export const inOneLine = (parts: string[]) => parts.map((part, i) => (i ? lowerFirst(part) : part)).join(', ');

function join(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** How an answer reads on its own, such as "Off-leash, except when sport is on". Empty if there is none. */
export function reads(details: Details, { topic, choices }: Question): string {
  const answer = details.answers[topic];
  if (topic === 'offLeash' && answer === 'sometimes' && details.except.length > 0) {
    const except = EXCEPTIONS.filter(({ value }) => details.except.includes(value)).map(({ text }) => lowerFirst(text));
    return `Off-leash, except ${join(except)}`;
  }
  return choices.find(({ value }) => value === answer)?.reads ?? '';
}

/** Everything that was answered about a place. */
export function knownFacts(details: Details): string[] {
  return details.kind ? QUESTIONS[details.kind].map((asked) => reads(details, asked)).filter(Boolean) : [];
}

/** "today", "on Sunday" or "on Dec 14" */
export function lastOn(date: string): string {
  if (date === daysAgo(0)) return 'today';
  if (date === daysAgo(1)) return 'yesterday';
  return `on ${date > daysAgo(7) ? fromKey(date).toLocaleDateString(PHONE, { weekday: 'long' }) : shortDate(date)}`;
}

/** "been twice" or "not been yet" */
export function beenLabel({ length }: Walk[]): string {
  if (length === 0) return 'not been yet';
  return length === 1 ? 'been once' : length === 2 ? 'been twice' : `been ${length} times`;
}

/** "4 walks, last on Sunday" */
export function visitsLabel(visits: Walk[]): string {
  if (visits.length === 0) return 'No walks yet';
  if (visits.length === 1) return `1 walk, ${lastOn(visits[0].date)}`;
  return `${visits.length} walks, last ${lastOn(visits[0].date)}`;
}

export interface Filter {
  topic: Topic;
  text: string;
  /** Only when it was answered, so "Not sure yet" never fits. */
  fits: (details: Details) => boolean;
}

const filter = (topic: Topic, text: string, ...wanted: string[]): Filter => ({
  topic,
  text,
  fits: ({ kind, answers }) =>
    kind !== null && QUESTIONS[kind].some((asked) => asked.topic === topic) && wanted.includes(answers[topic] ?? ''),
});

export const FILTERS: { title: string; choices: Filter[] }[] = [
  {
    title: 'Running and playing',
    choices: [
      filter('offLeash', 'Off-leash', 'yes', 'sometimes'),
      filter('fenced', 'Fenced', 'yes'),
      filter('swimming', 'Swimming', 'yes'),
    ],
  },
  {
    title: 'Comfort',
    choices: [
      filter('water', 'Drinking water', 'yes'),
      filter('shade', 'Shade', 'lots', 'some'),
      filter('lights', 'Lights at night', 'yes'),
    ],
  },
  { title: 'Venues', choices: [filter('dogs', 'Dogs allowed inside', 'inside')] },
];

/** The main things about a place in one line, starting with what is being filtered for. */
export function summary(details: Details | null, filters: Filter[]): string {
  if (!details?.kind) return 'Not sure yet';
  const known = QUESTIONS[details.kind]
    .map((asked) => ({ topic: asked.topic, answer: details.answers[asked.topic], text: reads(details, asked) }))
    .filter(({ text }) => text !== '');
  const isWanted = (topic: Topic) => filters.some((chosen) => chosen.topic === topic);
  // What a place has is more useful than what it lacks, except for the leash and where dogs may go.
  const isLead = (topic: Topic) => topic === 'offLeash' || topic === 'dogs';
  const isLacking = ({ topic, answer }: (typeof known)[0]) => !isLead(topic) && (answer === 'no' || answer === 'none');
  const best = known.filter((fact) => !isLacking(fact));
  const facts = (best.length > 0 ? best : known).sort((a, b) => Number(isWanted(b.topic)) - Number(isWanted(a.topic)));
  if (facts.length === 0) return 'Not sure yet';

  // "Sometimes" is long, so it only shares the line with what is being filtered for.
  const sometimes = facts.find(({ topic, answer }) => topic === 'offLeash' && answer === 'sometimes');
  if (sometimes) {
    const others = facts.filter((fact) => fact !== sometimes && isWanted(fact.topic));
    return inOneLine([sometimes, ...others].map(({ text }) => text));
  }
  return inOneLine(facts.slice(0, Math.max(2, filters.length)).map(({ text }) => text));
}
