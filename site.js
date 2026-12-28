// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// reviewDetails() uses App, the class the page script exports. This is the URL
// index.html loads it from, and the module that keeps the page object.
import { App } from "./js/app.js";
import { selectByokProfile } from "./runtime/byok.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message in instant demo mode: no API key is needed.
   */
  static DEMO_GREETING = "Namaste. Ask about stock, price, an order, or the shop in English, Hindi or Hinglish. Instant demo mode answers from fictional sample store data. No API key is needed.";

  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "I can check stock, prices, orders and shop information from fictional sample store data in English or Hindi. I can also save a demo-only staff callback after you confirm.";

  /**
   * Status line for the default no-key visit.
   */
  static DEMO_STATUS = "Instant demo mode · answering from fictional sample store data · 6 website actions ready";

  /**
   * Status line after a visitor connects their own key.
   */
  static LIVE_STATUS = "Live AI mode · using your API key · fictional sample store data · 6 website actions ready";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {
    "request_callback": {
      title: "Save this demo-only callback?",
      sentence: "This is a local browser simulation. No one will call you, and nothing is sent to a store. The saved request stays in this page until you reload or close it. Your AI provider can still see this chat.",
      confirm: "Save the demo callback",
      decline: "Don't save it",
    },
  };

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      await AssistantMount.waitForPage();
      AssistantMount.applyMode(needsKey);
      status.textContent = needsKey
        ? "Instant demo mode is ready. No API key needed."
        : "Live AI mode is ready with your API key.";
      status.classList.add("is-ready");
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. Instant demo mode is still available below.";
      console.error("Assistant startup failed", error);
      AssistantMount.showFallbackChat();
      return null;
    }
  }

  /**
   * Wait until the shop page has loaded the JSON file.
   */
  static async waitForPage() {
    for (let i = 0; i < 50; i += 1) {
      if (App.page) {
        return App.page;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return App.page;
  }

  /**
   * Show demo mode or live AI mode after the runtime mounts.
   *
   * :param needsKey: True when no visitor key is saved.
   */
  static applyMode(needsKey) {
    const demoStatus = document.querySelector("#demo-status");
    const advanced = document.querySelector(".advanced-ai");
    const useDemo = document.querySelector("#use-demo-mode");
    AssistantMount.markCheckControls();
    if (needsKey) {
      if (demoStatus) {
        demoStatus.textContent = AssistantMount.DEMO_STATUS;
        demoStatus.classList.remove("is-live");
      }
      if (advanced) {
        advanced.open = false;
      }
      if (useDemo) {
        useDemo.hidden = true;
      }
      AssistantMount.greet(AssistantMount.DEMO_GREETING);
      AssistantMount.bindDemoChat();
    } else {
      if (demoStatus) {
        demoStatus.textContent = AssistantMount.LIVE_STATUS;
        demoStatus.classList.add("is-live");
      }
      if (advanced) {
        advanced.open = false;
      }
      if (useDemo) {
        useDemo.hidden = false;
      }
      AssistantMount.greet(AssistantMount.GREETING);
    }
    AssistantMount.bindQuickPrompts();
    AssistantMount.bindDemoModeButton();
    AssistantMount.bindAskEvents();
    AssistantMount.bindLiveTrace();
    AssistantMount.bindNewChatReset();
  }

  /**
   * Mark the runtime controls so the conformance check can find them.
   */
  static markCheckControls() {
    document.querySelector("#ns-key")?.setAttribute("data-agent-check", "key");
    document.querySelector("#ns-apply")?.setAttribute("data-agent-check", "key-save");
    document.querySelector("#ns-input")?.setAttribute("data-agent-check", "input");
    document.querySelector("#ns-send")?.setAttribute("data-agent-check", "send");
  }

  /**
   * Answer in the main chat from the shop file while no API key is saved.
   */
  static bindDemoChat() {
    if (AssistantMount.demoBound) {
      return;
    }
    const input = document.querySelector("#ns-input");
    const sendBtn = document.querySelector("#ns-send");
    if (!input || !sendBtn) {
      return;
    }
    AssistantMount.demoBound = true;
    const sendDemo = (event) => {
      if (!AssistantMount.engine || !AssistantMount.needsKey(AssistantMount.engine)) {
        return;
      }
      if (event.type === "keydown" && event.key !== "Enter") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      AssistantMount.replyInDemoChat(input.value);
      input.value = "";
    };
    sendBtn.addEventListener("click", sendDemo, true);
    input.addEventListener("keydown", sendDemo, true);
  }

  /**
   * Put one visitor message and the shop-file reply into the runtime chat.
   *
   * :param text: What the visitor typed or tapped.
   */
  static replyInDemoChat(text) {
    const message = String(text || "").trim();
    if (!message || !App.page) {
      return;
    }
    const msgs = document.querySelector("#ns-msgs");
    if (!msgs) {
      return;
    }
    const user = document.createElement("div");
    user.className = "ns-msg user";
    user.textContent = message;
    const turn = App.page.answerDemo(message);
    const bot = document.createElement("div");
    bot.className = "ns-msg bot";
    bot.textContent = turn.reply;
    if (turn.actions.length) {
      const badges = document.createElement("div");
      badges.className = "action-badges";
      for (const action of turn.actions) {
        const badge = document.createElement("span");
        badge.className = "action-badge";
        badge.textContent = action.name;
        badge.title = action.detail;
        badges.append(badge);
      }
      bot.append(badges);
    }
    if (turn.confirm) {
      const row = document.createElement("div");
      row.className = "confirm-row";
      const yes = document.createElement("button");
      yes.type = "button";
      yes.className = "confirm-yes";
      yes.textContent = "Save the demo callback";
      yes.addEventListener("click", () => AssistantMount.replyInDemoChat("yes"));
      const no = document.createElement("button");
      no.type = "button";
      no.className = "confirm-no";
      no.textContent = "Don't save it";
      no.addEventListener("click", () => AssistantMount.replyInDemoChat("no"));
      row.append(yes, no);
      bot.append(row);
    }
    msgs.append(user, bot);
    msgs.scrollTop = msgs.scrollHeight;
    bot.scrollIntoView({ block: "nearest" });
  }

  /**
   * Let the quick-test buttons fill and send the main chat.
   */
  static bindQuickPrompts() {
    if (AssistantMount.promptsBound) {
      return;
    }
    AssistantMount.promptsBound = true;
    document.querySelectorAll(".quick-prompt").forEach((button) => {
      button.addEventListener("click", () => {
        const prompt = button.getAttribute("data-prompt") || "";
        const input = document.querySelector("#ns-input") || document.querySelector("#fallback-input");
        if (input) {
          input.value = prompt;
        }
        if (AssistantMount.engine && AssistantMount.needsKey(AssistantMount.engine)) {
          AssistantMount.replyInDemoChat(prompt);
          if (input) {
            input.value = "";
          }
          return;
        }
        const sendBtn = document.querySelector("#ns-send");
        if (sendBtn) {
          sendBtn.click();
          return;
        }
        const fallback = document.querySelector("#fallback-chat");
        if (fallback && !fallback.hidden) {
          document.querySelector("#fallback-form")?.requestSubmit();
        }
      });
    });
  }

  /**
   * New chat must also clear a half-finished demo callback.
   */
  static bindNewChatReset() {
    if (AssistantMount.newChatBound) {
      return;
    }
    const button = document.querySelector("#ns-newchat");
    if (!button) {
      return;
    }
    AssistantMount.newChatBound = true;
    button.addEventListener("click", () => {
      App.page?.demo?.reset();
    });
  }

  /**
   * Let product cards ask the assistant about that piece.
   */
  static bindAskEvents() {
    if (AssistantMount.askBound) {
      return;
    }
    AssistantMount.askBound = true;
    document.addEventListener("dost-ask", (event) => {
      const prompt = String(event.detail || "");
      if (!prompt) {
        return;
      }
      if (AssistantMount.engine && AssistantMount.needsKey(AssistantMount.engine)) {
        AssistantMount.replyInDemoChat(prompt);
        return;
      }
      const input = document.querySelector("#ns-input");
      if (input) {
        input.value = prompt;
        document.querySelector("#ns-send")?.click();
      }
    });
  }

  /**
   * Record live-model website actions in the same trace as demo mode.
   */
  static bindLiveTrace() {
    if (AssistantMount.traceBound || !AssistantMount.engine) {
      return;
    }
    const trace = window.__nsweb && window.__nsweb.trace;
    if (!trace) {
      return;
    }
    AssistantMount.traceBound = true;
    trace.addEventListener("event", (event) => {
      const detail = event.detail || {};
      if (detail.kind !== "tool_call" || detail.phase !== "end") {
        return;
      }
      const raw = String(detail.tool || detail.name || "");
      const name = raw.replace(/^website_/, "");
      if (!name || !App.page) {
        return;
      }
      App.page.recordActions([{ name: name, detail: "Ran from the live assistant" }]);
    });
  }

  /**
   * Clear a saved key and return to instant demo mode.
   */
  static bindDemoModeButton() {
    const button = document.querySelector("#use-demo-mode");
    if (!button || AssistantMount.demoModeBound) {
      return;
    }
    AssistantMount.demoModeBound = true;
    button.addEventListener("click", () => {
      try {
        sessionStorage.removeItem("nsweb-byok-tab-key");
        sessionStorage.removeItem("nsweb-byok-key");
        sessionStorage.removeItem("nsweb-byok-router");
        sessionStorage.removeItem("nsweb-byok-model");
      } catch (error) {
        console.error("Could not clear the tab key", error);
      }
      selectByokProfile("");
      location.reload();
    });
  }

  /**
   * Show the fallback chat when the runtime cannot load.
   */
  static showFallbackChat() {
    const fallback = document.querySelector("#fallback-chat");
    if (fallback) {
      fallback.hidden = false;
    }
    AssistantMount.bindQuickPrompts();
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   *
   * :param text: The greeting to show.
   */
  static greet(text = AssistantMount.GREETING) {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = text;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    if (action === "request_callback") {
      if (!App.page) {
        return {refusal: "The shop page is not ready."};
      }
      const check = App.page.checkCallback(args);
      if (!check.ok) {
        return {refusal: check.reason};
      }
      return {
        "Name": check.request.name,
        "Phone": check.request.phone,
        "Reason": check.request.reason || "(none)",
      };
    }
    return {};
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
