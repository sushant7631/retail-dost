// Partner agent sites that Dost Home Living may ask, and the fixed requests it sends.
//
// Safety rules for this file:
// - Every request is written here in advance. Nothing the visitor typed, and no
//   name, phone number, order number or chat history, is ever sent to a partner.
// - Nothing here contacts a partner. The page asks the visitor first (see
//   js/connections.js), and the live AI network asks on the runtime's consent card.
// - Each partner is another Open Agentic Web Challenge entry from the public
//   Connections map. Each was checked with the official check_partner.mjs script.

export const PARTNERS = [
  {
    id: "lingo_bridge",
    label: "Lingo Bridge",
    topic: "Translation",
    network: "https://lingo-bridge-271272218381.us-central1.run.app/lingo_bridge",
    origin: "https://lingo-bridge-271272218381.us-central1.run.app",
    page: "https://lingo-bridge-271272218381.us-central1.run.app/",
    manifest: "https://lingo-bridge-271272218381.us-central1.run.app/agent-manifest.json",
    about: "Translates and localises text across 8 languages (Chinese, English, Japanese, Korean, Spanish, French, German, Portuguese) with tone notes. It does not list Hindi.",
    // The fixed request sent to the partner after the visitor agrees.
    request: "Which languages can you translate between, and can you translate a shop's delivery and returns text?",
    button: "Check Lingo Bridge",
  },
  {
    id: "recall_desk",
    label: "RecallDesk",
    topic: "Product safety",
    network: "https://recalldesk-webin.pages.dev/recall_desk",
    origin: "https://recalldesk-webin.pages.dev",
    page: "https://recalldesk-webin.pages.dev/",
    manifest: "https://recalldesk-webin.pages.dev/agent-manifest.json",
    about: "Checks live US federal recall records (CPSC for consumer products, FDA, NHTSA) and shares public recall searches with other agent sites.",
    request: "Are there any CPSC recalls for furniture such as dressers, beds or ceiling fans?",
    button: "Check RecallDesk",
  },
  {
    id: "voiceloom",
    label: "VoiceLoom",
    topic: "Accessibility",
    network: "https://linhnguyen-gt.github.io/voiceloom/voiceloom",
    origin: "https://linhnguyen-gt.github.io",
    page: "https://linhnguyen-gt.github.io/voiceloom/",
    manifest: "https://linhnguyen-gt.github.io/voiceloom/agent-manifest.json",
    about: "An accessibility studio for voice dictation, single-switch control, high contrast and calm layouts. It shares read-only accessibility actions with other agent sites.",
    request: "Which accessibility layout profiles do you offer for visitors who use voice or switch control?",
    button: "Check VoiceLoom",
  },
];

/**
 * The partner links the assistant may give a visitor, for the read actions.
 *
 * :return: A list of {name, topic, page, network, about}.
 */
export function partnerLinks() {
  return PARTNERS.map((partner) => ({
    name: partner.label,
    topic: partner.topic,
    page: partner.page,
    network: partner.network,
    about: partner.about,
  }));
}
