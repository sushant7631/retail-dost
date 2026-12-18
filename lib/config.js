// Shop voice settings.
//
// Twilio Conversation Relay does not accept a bare "en" or "hi" code.
// It uses regional codes. These defaults were read from Twilio's voice
// table on 17 December 2026:
//   https://www.twilio.com/docs/voice/conversationrelay/voice-configuration
//
//   en-AU  9Ft9sm9dzvprPILZmLJl   ElevenLabs, Deepgram nova-3-general
//   hi-IN  IvLWq57RKibBrqZGpQrC   ElevenLabs, Deepgram nova-3-general
//   en-IN  mCQMfsqGDT6IDkEKR20a   ElevenLabs (optional Indian English accent)
//
// Twilio recommends the ElevenLabs v4 model. You select it by adding
// "-v4" to the voice id. v4 has no SSML and no speed control, so pauses
// in what we say come from commas and full stops.

export const ENGLISH = 'en-AU';
export const HINDI = 'hi-IN';

export const VOICES = {
  [ENGLISH]: '9Ft9sm9dzvprPILZmLJl-v4',
  [HINDI]: 'IvLWq57RKibBrqZGpQrC-v4',
};

// Speech-to-text listens in "multi" so each utterance comes back with a
// detected language. Deepgram is required for multi mode. The detected
// tag is only the primary code ("en" or "hi"), not "en-AU" or "hi-IN".
// lib/language.js maps those to the two voices above.
export const STT_PROVIDER = 'Deepgram';
export const STT_MODEL = 'nova-3-general';
export const STT_LANGUAGE = 'multi';
export const TTS_PROVIDER = 'ElevenLabs';

// The greeting is Hinglish, so the first voice is Hindi. Later replies
// switch voice with the caller's language. The switch is per reply, not
// mid-sentence. See the README.
export const WELCOME_GREETING =
  'Namaste! Dost Home Living, Sydney. Main Retail Dost hoon. Aap Hindi, English, ya Hinglish mein baat kar sakte hain.';

// Helps the speech recogniser with the shop's own words.
export const HINTS = [
  'Dost Home Living',
  'Retail Dost',
  'Parramatta',
  'sofa',
  'dining table',
  'bed frame',
  'recliner',
  'tallboy',
  'bedsheet',
  'dinner set',
  'pressure cooker',
  'ceiling fan',
  'study desk',
  'order',
  'delivery',
  'namaste',
].join(', ');
