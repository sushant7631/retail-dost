// "Connected agent sites" panel: lets a visitor, with no API key, check that a partner
// agent site is reachable, but only after the visitor agrees on a consent card.
//
// How it works:
// 1. Nothing is fetched from a partner when the page loads.
// 2. The visitor presses a partner's "Check ..." button. A consent card names the
//    partner, its host, and exactly what will be shared.
// 3. Only after "Agree and check" does this page contact the partner: it reads the
//    partner's public agent-manifest.json (a plain GET, with no cookies and no
//    referrer). It sends no request text and runs nothing on the partner.
// 4. "Don't contact" sends nothing.
//
// The partner's own agent is asked only in live AI mode (optional own key), and the
// runtime's consent card asks the visitor before that call.

import { PARTNERS } from "./partners.js";

class ConnectionsPanel {
  /** Wire the buttons in the panel. Does nothing if the panel is not on the page. */
  static start() {
    const panel = document.querySelector("#connections");
    if (!panel) {
      return;
    }
    for (const partner of PARTNERS) {
      const button = panel.querySelector(`[data-partner-check="${partner.id}"]`);
      if (button) {
        button.addEventListener("click", () => ConnectionsPanel.checkWithConsent(partner, button));
      }
    }
  }

  /**
   * Show the consent card, then read the partner's public manifest only if the visitor agreed.
   *
   * :param partner: One entry from PARTNERS.
   * :param button: The button that opened the card, to return focus to it.
   */
  static async checkWithConsent(partner, button) {
    const agreed = await ConnectionsPanel.showConsentCard(partner);
    button.focus();
    const result = document.querySelector(`#partner-result-${partner.id}`);
    if (!agreed) {
      ConnectionsPanel.show(result, `Not contacted. Nothing was sent to ${partner.label}.`);
      return;
    }
    ConnectionsPanel.show(result, `You agreed. Reading ${partner.label}'s public agent files…`);
    const lines = [];
    try {
      const response = await fetch(partner.manifest, { credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const manifest = await response.json();
      const network = (manifest.networks || []).find((n) => partner.network.endsWith(`/${n.name}`));
      if (!network) {
        throw new Error("its manifest does not list the expected network");
      }
      lines.push(`${partner.label} is reachable. Its public manifest lists the network "${network.name}".`);
      if (network.description) {
        lines.push(`Its description: ${network.description}`);
      }
      lines.push(`Network URL other agent sites call: ${partner.network}`);
    } catch (error) {
      lines.push(`Could not read ${partner.label}'s public files (${error.message}).`);
    }
    lines.push("To ask the partner's own agent, use live AI mode (optional own key). The runtime's consent card asks you before anything is sent.");
    ConnectionsPanel.show(result, lines.join("\n"));
  }

  /**
   * A modal consent card that names the partner and what will be shared.
   *
   * :param partner: One entry from PARTNERS.
   * :return: True only when the visitor pressed "Agree and check".
   */
  static showConsentCard(partner) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "assistant-review partner-consent";
      dialog.setAttribute("aria-labelledby", "partner-consent-title");
      const heading = document.createElement("h2");
      heading.id = "partner-consent-title";
      heading.textContent = `Contact ${partner.label}, an external agent site?`;
      // Start on the heading so a stray Enter agrees to nothing.
      heading.tabIndex = -1;
      heading.autofocus = true;

      const intro = document.createElement("p");
      intro.textContent = `${partner.label} is run by another team, on ${new URL(partner.origin).host}. Nothing has been sent yet.`;

      const list = document.createElement("dl");
      const rows = [
        ["External agent site", `${partner.label} (${partner.page})`],
        ["What will be shared", "Nothing about you. Your browser only asks for the partner's public agent-manifest.json, as any visitor's browser would."],
        ["What is not shared", "Nothing you typed, and no name, phone number, order number or chat history."],
      ];
      for (const [term, value] of rows) {
        const dt = document.createElement("dt");
        dt.textContent = term;
        const dd = document.createElement("dd");
        dd.textContent = value;
        list.append(dt, dd);
      }

      const agree = document.createElement("button");
      agree.type = "button";
      agree.textContent = "Agree and check";
      agree.addEventListener("click", () => dialog.close("agree"));
      const decline = document.createElement("button");
      decline.type = "button";
      decline.className = "assistant-decline";
      decline.textContent = "Don't contact";
      decline.addEventListener("click", () => dialog.close("decline"));

      // Escape closes the card without agreeing.
      dialog.addEventListener("close", () => {
        dialog.remove();
        resolve(dialog.returnValue === "agree");
      });
      dialog.append(heading, intro, list, agree, decline);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  /**
   * Show text in a partner's result box.
   *
   * :param box: The result element.
   * :param text: The message.
   */
  static show(box, text) {
    if (box) {
      box.textContent = text;
      box.hidden = false;
    }
  }
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => ConnectionsPanel.start());
  } else {
    ConnectionsPanel.start();
  }
}

export { ConnectionsPanel };
