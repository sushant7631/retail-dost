// Choose the reply language from what the visitor wrote.
// Hindi can arrive in Devanagari or in Roman letters, including Hinglish.

const STRONG_CUES = [
  "kya", "kyun", "kyu", "kaise", "kitna", "kitne", "kitni", "kahan", "kaha",
  "chahiye", "chahie", "mujhe", "mera", "meri", "aap", "hoon", "hun", "hai",
  "hain", "haan", "nahi", "nahin", "shukriya", "namaste", "namaskar", "kripya",
  "batao", "bataiye", "dhanyavad", "dhanyavaad", "theek", "thik", "wala",
  "wali", "wale", "rupaye", "dikhao", "milega", "bhai", "didi", "aaj", "sahi",
  "accha", "achha", "zaroor", "daam", "keemat", "kimat",
];

const WEAK_CUES = ["ji", "kal", "yaar", "bas"];

/**
 * Language choice for a visitor message.
 */
export class Language {
  /**
   * Pick en, hi (Devanagari) or hinglish (Roman Hindi).
   *
   * :param text: The visitor's message.
   * :return: "en", "hi" or "hinglish".
   */
  static replyLanguage(text) {
    const value = String(text || "");
    if (/[\u0900-\u097F]/.test(value)) {
      return "hi";
    }
    if (Language.hasHinglishCues(value)) {
      return "hinglish";
    }
    return "en";
  }

  /**
   * True when a Roman-letter message looks like Hindi or Hinglish.
   *
   * :param text: The visitor's message.
   * :return: True for Hinglish cues.
   */
  static hasHinglishCues(text) {
    const lower = String(text || "").toLowerCase();
    let strong = 0;
    for (const word of STRONG_CUES) {
      if (Language.hasWord(lower, word)) {
        strong += 1;
      }
    }
    if (strong >= 1) {
      return true;
    }
    let weak = 0;
    for (const word of WEAK_CUES) {
      if (Language.hasWord(lower, word)) {
        weak += 1;
      }
    }
    return weak >= 2;
  }

  /**
   * Whole-word match, so "hai" does not match inside another word.
   *
   * :param text: Lower-case text.
   * :param word: The cue word.
   * :return: True when the word is present.
   */
  static hasWord(text, word) {
    const pattern = new RegExp(`\\b${word}\\b`, "i");
    return pattern.test(text);
  }
}
