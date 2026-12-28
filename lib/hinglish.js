// Tidies Hinglish replies just before they are spoken.
//
// The model sometimes mixes styles, for example "subah nine am" or
// "dopahar four pm", or switches between "sakta" and "sakti".
// This file fixes those in code, so every reply sounds the same.
// It never changes a price, a count or a date. It only rewords clock times
// and the assistant's own first-person verbs.

import { numberToWords } from './speak.js';

// The Hindi voice in lib/config.js is a male voice, so the assistant
// speaks about itself in the masculine form ("sakta hoon").
const HOURS = {
  one: ['ek', 1], two: ['do', 2], three: ['teen', 3], four: ['chaar', 4],
  five: ['paanch', 5], six: ['chhe', 6], seven: ['saat', 7], eight: ['aath', 8],
  nine: ['nau', 9], ten: ['das', 10], eleven: ['gyarah', 11], twelve: ['baarah', 12],
};

// Which part of the day a clock time falls in.
function partOfDay(hour, suffix) {
  const h24 = (hour % 12) + (suffix === 'pm' ? 12 : 0);
  if (h24 >= 4 && h24 < 12) return 'subah';
  if (h24 >= 12 && h24 < 16) return 'dopahar';
  if (h24 >= 16 && h24 < 20) return 'shaam';
  return 'raat';
}

const TIME = /\b(?:(?:subah|dopahar|shaam|sham|raat)\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(a\.?m|p\.?m)\b\.?/gi;

// A part of day followed by an English hour with no am or pm.
const BARE_TIME = /\b(subah|dopahar|shaam|sham|raat)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+baje\b|\b(?=\s+(?:se|tak|to|until|till|ke\s+beech)\b))/gi;

// A Hindi hour followed by am or pm, such as "subah nau am".
const HINDI_HOUR_AMPM = /\b(ek|do|teen|chaar|char|paanch|panch|chhe|chhah|chah|che|chheh|saat|aath|nau|das|gyarah|baarah|barah)\s*(a\.?m|p\.?m)\b/gi;
const HINDI_TO_ENGLISH = Object.fromEntries(Object.entries(HOURS).map(([english, [hindi]]) => [hindi, english]));
Object.assign(HINDI_TO_ENGLISH, { char: 'four', panch: 'five', chhah: 'six', chah: 'six', che: 'six', chheh: 'six', barah: 'twelve' });

// "subah nine am se dopahar one pm" -> "subah nau baje se dopahar ek baje"
export function hinglishTimes(text) {
  const prepared = String(text || '').replace(HINDI_HOUR_AMPM, (match, word, suffix) => {
    const english = HINDI_TO_ENGLISH[word.toLowerCase()];
    return (/^[A-Z]/.test(match) ? english[0].toUpperCase() + english.slice(1) : english) + ' ' + suffix;
  });
  const converted = prepared.replace(TIME, (match, word, suffix, offset, whole) => {
    const [hindi, hour] = HOURS[word.toLowerCase()];
    const ampm = suffix.toLowerCase().replace('.', '');
    // Keep a full stop that ended the sentence ("...six pm.").
    const rest = whole.slice(offset + match.length);
    const endsSentence = match.endsWith('.') && (rest === '' || /^\s+[A-Z]/.test(rest));
    let spoken = partOfDay(hour, ampm) + ' ' + hindi + ' baje';
    if (/^[A-Z]/.test(match) && (offset === 0 || /[.!?]\s*$/.test(whole.slice(0, offset)))) {
      spoken = spoken[0].toUpperCase() + spoken.slice(1);
    }
    return spoken + (endsSentence ? '.' : '');
  });
  // "subah nine se dopahar one baje" -> "subah nau baje se dopahar ek baje"
  const bare = converted.replace(BARE_TIME, (_, part, word) => part + ' ' + HOURS[word.toLowerCase()][0] + ' baje');
  // Use one spelling for each Hindi hour, e.g. "chhah baje" -> "chhe baje".
  const spelled = bare.replace(/\b(char|panch|chhah|chah|che|chheh|barah)\s+baje\b/gi, (_, word) => {
    const fix = { char: 'chaar', panch: 'paanch', chhah: 'chhe', chah: 'chhe', che: 'chhe', chheh: 'chhe', barah: 'baarah' };
    return fix[word.toLowerCase()] + ' baje';
  });
  // "nau baje to ek baje" reads better as "nau baje se ek baje".
  return spelled
    .replace(/\bbaje\s+(to|until|till)\s+/gi, 'baje se ')
    // "Monday to Saturday" -> "Monday se Saturday"
    .replace(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+to\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/g, '$1 se $2');
}

// First-person feminine forms the model sometimes uses, and the masculine
// form that matches the voice.
const FIRST_PERSON = [
  [/\bsakti\s+(hoon|hu|hun)\b/gi, 'sakta $1'],
  [/\bkarti\s+(hoon|hu|hun)\b/gi, 'karta $1'],
  [/\brahi\s+(hoon|hu|hun)\b/gi, 'raha $1'],
  [/\bsamajhti\s+(hoon|hu|hun)\b/gi, 'samajhta $1'],
  [/\bjaanti\s+(hoon|hu|hun)\b/gi, 'jaanta $1'],
  [/\bchahti\s+(hoon|hu|hun)\b/gi, 'chahta $1'],
  [/\bdeti\s+(hoon|hu|hun)\b/gi, 'deta $1'],
  [/\bleti\s+(hoon|hu|hun)\b/gi, 'leta $1'],
  [/\bbatati\s+(hoon|hu|hun)\b/gi, 'batata $1'],
  // Future tense: karungi -> karunga, bataungi -> bataunga.
  [/\b([a-z]+)ungi\b/gi, '$1unga'],
  [/\bnahi\s+sakti\b/gi, 'nahi sakta'],
  [/\b(sun|samajh|dekh|bata)\s+nahi\s+payi\b/gi, '$1 nahi paya'],
];

export function matchVoiceGender(text) {
  let out = String(text || '');
  for (const [pattern, replacement] of FIRST_PERSON) out = out.replace(pattern, replacement);
  return out;
}

// Dates stay in the same English number words the shop tool gave.
// "bees January" -> "twenty January".
const HINDI_DAYS = [
  '', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau', 'das',
  'gyarah', 'baarah', 'terah', 'chaudah', 'pandrah', 'solah', 'satrah', 'atharah', 'unnees', 'bees',
  'ikkees', 'baaees', 'teyees', 'chaubees', 'pachchees', 'chhabbees', 'sattaees', 'atthaees', 'untees', 'tees', 'ikattees',
];
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const HINDI_DATE = new RegExp('\\b(' + HINDI_DAYS.slice(1).join('|') + ')\\s+(' + MONTHS + ')\\b', 'gi');

export function restoreDates(text) {
  return String(text || '').replace(HINDI_DATE, (_, word, month) => {
    return numberToWords(HINDI_DAYS.indexOf(word.toLowerCase())) + ' ' + month;
  });
}

export function polishHinglish(text) {
  return matchVoiceGender(restoreDates(hinglishTimes(text)));
}
