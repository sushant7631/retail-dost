// The instructions Twilio fetches when the phone number is called.
// Adapted from the Conversation Relay sample's /twiml route.
// The sample set one English voice. Retail Dost declares English and Hindi.

import twilio from 'twilio';
import {
  ENGLISH,
  HINTS,
  HINDI,
  STT_LANGUAGE,
  STT_MODEL,
  STT_PROVIDER,
  TTS_PROVIDER,
  VOICES,
  WELCOME_GREETING,
} from './config.js';

const { VoiceResponse } = twilio.twiml;

function addLanguage(relay, code) {
  relay.language({
    code,
    ttsProvider: TTS_PROVIDER,
    voice: VOICES[code],
    transcriptionProvider: STT_PROVIDER,
    speechModel: STT_MODEL,
    hints: HINTS,
  });
}

export function buildTwiml(host) {
  const response = new VoiceResponse();
  const connect = response.connect();
  const relay = connect.conversationRelay({
    url: `wss://${host}/ws`,
    welcomeGreeting: WELCOME_GREETING,
    welcomeGreetingInterruptible: 'any',
    // Greeting voice. Replies can still use en-AU via the lang field.
    ttsLanguage: HINDI,
    ttsProvider: TTS_PROVIDER,
    voice: VOICES[HINDI],
    // Keep listening in multi so a later sentence can switch language.
    transcriptionLanguage: STT_LANGUAGE,
    transcriptionProvider: STT_PROVIDER,
    speechModel: STT_MODEL,
    // Same turn-taking settings as the Twilio sample.
    eotThreshold: '0.8',
    ignoreBackchannel: 'true',
    interruptible: 'any',
    interruptSensitivity: 'medium',
    dtmfDetection: 'true',
    elevenlabsTextNormalization: 'auto',
    hints: HINTS,
  });

  addLanguage(relay, ENGLISH);
  addLanguage(relay, HINDI);
  return response.toString();
}
