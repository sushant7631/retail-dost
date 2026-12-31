// Pick the voice for this reply.
//
// Conversation Relay can change language during a call. Two ways matter here:
//
// 1. Put "lang" on the first text token of a reply. That reply is spoken
//    in that language. The listener stays on automatic detection ("multi"),
//    so the next utterance can come back as English or Hindi.
// 2. Send a "language" message. That can also change the listener. We do
//    not do that, because leaving "multi" would stop detecting a switch.
//
// Limits, from Twilio's docs on 17 December 2026:
// - "lang" on the first token covers the whole reply. One reply, one voice.
//   Hinglish cannot change accent between words.
// - With transcriptionLanguage "multi", the prompt's lang is "en" or "hi",
//   not "en-AU" or "hi-IN".
// - Hinglish is often labelled "en". We also look for Hindi words so a
//   mixed sentence still uses the Hindi voice.
// - There is no Hinglish language code. The Hindi voice reads the mixed reply.

import { ENGLISH, HINDI } from './config.js';

const STRONG_CUES = [
  'kya', 'kyun', 'kyu', 'kaise', 'kitna', 'kitne', 'kitni', 'kahan', 'kaha',
  'chahiye', 'chahie', 'mujhe', 'mera', 'meri', 'aap', 'hoon', 'hun', 'hai',
  'hain', 'haan', 'nahi', 'nahin', 'shukriya', 'namaste', 'namaskar', 'kripya',
  'batao', 'bataiye', 'dhanyavad', 'dhanyavaad', 'theek', 'thik', 'wala',
  'wali', 'wale', 'rupaye', 'dikhao', 'milega', 'bhai', 'didi', 'aaj', 'sahi',
  'kab', 'aayega', 'aayegi', 'hoga', 'hogi', 'khulti', 'milegi',
  'accha', 'achha', 'zaroor',
];

const WEAK_CUES = ['ji', 'kal', 'yaar', 'bas'];

function hasWord(text, word) {
  const pattern = new RegExp(`\\b${word}\\b`, 'i');
  return pattern.test(text);
}

export function hasHinglishCues(transcript) {
  const text = String(transcript || '').toLowerCase();
  let strong = 0;
  for (const word of STRONG_CUES) {
    if (hasWord(text, word)) strong += 1;
  }
  if (strong >= 1) return true;
  let weak = 0;
  for (const word of WEAK_CUES) {
    if (hasWord(text, word)) weak += 1;
  }
  return weak >= 2;
}

function primaryTag(sttLang) {
  return String(sttLang || '').toLowerCase().split('-')[0];
}

export function chooseReplyLanguage(transcript, sttLang, previous = ENGLISH) {
  if (/[\u0900-\u097F]/.test(String(transcript || ''))) return HINDI;
  if (primaryTag(sttLang) === 'hi') return HINDI;
  if (hasHinglishCues(transcript)) return HINDI;
  if (primaryTag(sttLang) === 'en') return ENGLISH;
  return previous === HINDI ? HINDI : ENGLISH;
}
