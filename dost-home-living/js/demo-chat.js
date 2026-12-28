// No-key demo answers. This is not the agent network.
// It reads the same Shop functions as the page, so a visitor without an API key
// can still ask about stock, price, orders and store information.
// Each turn also records which website actions the page ran, so the shop can
// highlight a product, update the order panel, or confirm a callback.
// The official assistant stays on the page for visitors who add a key, and for
// the conformance check, which types a key and expects a model request.

import { Language } from "./language.js";

/**
 * Answers shop questions from the JSON, in the visitor's language.
 */
export class DemoChat {
  /**
   * :param shop: The loaded Shop.
   */
  constructor(shop) {
    this.shop = shop;
    this.pendingCallback = null;
    this.lastTurn = DemoChat.emptyTurn();
  }

  /**
   * Answer one visitor message.
   *
   * :param text: What the visitor typed.
   * :return: The reply text.
   */
  answer(text) {
    return this.respond(text).reply;
  }

  /**
   * Answer one visitor message and record the website actions that ran.
   *
   * :param text: What the visitor typed.
   * :return: {reply, actions, highlightId, confirm}.
   */
  respond(text) {
    this.lastTurn = DemoChat.emptyTurn();
    const message = String(text || "").trim();
    const lang = Language.replyLanguage(message);
    if (!message) {
      this.lastTurn.reply = DemoChat.say(lang, {
        en: "Please type a product name, an order number, or a question about the shop.",
        hi: "कृपया उत्पाद का नाम, ऑर्डर नंबर, या दुकान के बारे में प्रश्न लिखें।",
        hinglish: "Product ka naam, order number, ya shop ke baare mein sawaal likhiye.",
      });
      return this.lastTurn;
    }
    if (this.pendingCallback) {
      // A new shop question must not be trapped as a callback name, phone or confirmation.
      if (this.isNewShopIntent(message) && !DemoChat.isYes(message) && !DemoChat.isNo(message)) {
        this.pendingCallback = null;
      } else {
        this.lastTurn.reply = this.finishCallback(message, lang);
        this.lastTurn.confirm = this.pendingCallback?.step === "confirm";
        return this.lastTurn;
      }
    }
    if (DemoChat.wantsPaymentOrEdit(message)) {
      this.note("get_shop_state", "Checked what this page can do");
      this.lastTurn.reply = DemoChat.say(lang, {
        en: "This page cannot take a card payment or change an order. I can look up an order when you give the full order number, or I can save a demo-only staff callback.",
        hi: "यह पेज कार्ड भुगतान नहीं ले सकता और ऑर्डर नहीं बदल सकता। पूरा ऑर्डर नंबर दें तो मैं स्थिति बता सकता हूँ, या डेमो स्टाफ कॉलबैक सहेज सकता हूँ।",
        hinglish: "Yeh page card payment nahi le sakta aur order change nahi kar sakta. Poora order number dijiye to main status bata sakta hoon, ya demo staff callback save kar sakta hoon.",
      });
      return this.lastTurn;
    }
    if (DemoChat.wantsCallback(message)) {
      this.pendingCallback = { step: "name", name: "", phone: "", reason: message };
      this.lastTurn.reply = DemoChat.say(lang, {
        en: "I can save a demo-only staff callback. No one will actually call. What sample name should I use?",
        hi: "मैं डेमो स्टाफ कॉलबैक सहेज सकता हूँ। असल में कोई कॉल नहीं करेगा। कौन सा नमूना नाम लिखूँ?",
        hinglish: "Main demo staff callback save kar sakta hoon. Asal mein koi call nahi karega. Kaunsa sample naam likhoon?",
      });
      return this.lastTurn;
    }
    const orderAnswer = this.answerOrder(message, lang);
    if (orderAnswer) {
      this.lastTurn.reply = orderAnswer;
      return this.lastTurn;
    }
    const storeAnswer = this.answerStore(message, lang);
    if (storeAnswer) {
      this.lastTurn.reply = storeAnswer;
      return this.lastTurn;
    }
    this.lastTurn.reply = this.answerProduct(message, lang);
    return this.lastTurn;
  }

  /**
   * Continue a callback after the visitor asked for one.
   *
   * :param message: The latest visitor message.
   * :param lang: Reply language.
   * :return: The reply text.
   */
  finishCallback(message, lang) {
    const pending = this.pendingCallback;
    if (pending.step === "name") {
      pending.name = message;
      pending.step = "phone";
      return DemoChat.say(lang, {
        en: "What sample phone number should I use for this demo?",
        hi: "इस डेमो के लिए कौन सा नमूना फ़ोन नंबर लिखूँ?",
        hinglish: "Is demo ke liye kaunsa sample phone number likhoon?",
      });
    }
    if (pending.step === "phone") {
      pending.phone = message;
      pending.step = "confirm";
      return DemoChat.say(lang, {
        en: `Save a demo-only callback for ${pending.name} on ${pending.phone}? It stays in this browser page only. Confirm below, or reply yes or no.`,
        hi: `${pending.name} के लिए ${pending.phone} पर डेमो कॉलबैक सहेजें? यह सिर्फ़ इसी ब्राउज़र पेज में रहेगा। नीचे पुष्टि करें, या हाँ / नहीं लिखें।`,
        hinglish: `${pending.name} ke liye ${pending.phone} par demo callback save karein? Yeh sirf isi browser page mein rahega. Neeche confirm kijiye, ya yes / no likhiye.`,
      });
    }
    if (DemoChat.isNo(message)) {
      this.pendingCallback = null;
      return DemoChat.say(lang, {
        en: "The demo callback was not saved.",
        hi: "डेमो कॉलबैक सहेजा नहीं गया।",
        hinglish: "Demo callback save nahi hua.",
      });
    }
    if (!DemoChat.isYes(message)) {
      this.lastTurn.confirm = true;
      return DemoChat.say(lang, {
        en: `Please confirm to save the demo-only callback for ${pending.name} on ${pending.phone}, or cancel.`,
        hi: `डेमो कॉलबैक सहेजने के लिए पुष्टि करें, रद्द करने के लिए नहीं चुनें।`,
        hinglish: "Demo callback save karne ke liye confirm kijiye, cancel ke liye no.",
      });
    }
    const saved = this.shop.saveCallback({
      name: pending.name,
      phone: pending.phone,
      reason: pending.reason,
    });
    this.pendingCallback = null;
    if (!saved.ok) {
      return saved.reason;
    }
    this.note("request_callback", `Saved demo-only callback for ${saved.callback.name} in this browser page`);
    return DemoChat.say(lang, {
      en: `I saved a demo-only callback for ${saved.callback.name} on ${saved.callback.phone}. This is a local browser simulation: no one will call, and nothing was sent to a store.`,
      hi: `${saved.callback.name} के लिए ${saved.callback.phone} पर डेमो कॉलबैक सहेज लिया है। यह सिर्फ़ ब्राउज़र में एक डेमो है: कोई कॉल नहीं करेगा, और किसी दुकान को कुछ नहीं भेजा गया।`,
      hinglish: `${saved.callback.name} ke liye ${saved.callback.phone} par demo callback save ho gaya. Yeh sirf browser mein ek demo hai: koi call nahi karega, aur kisi store ko kuch nahi bheja gaya.`,
    });
  }

  /**
   * Answer an order question when the message looks like one.
   *
   * :param message: Visitor text.
   * :param lang: Reply language.
   * :return: Reply text, or "" when this is not an order question.
   */
  answerOrder(message, lang) {
    const looksLikeOrder = /(order|ऑर्डर|आर्डर)/i.test(message) || /[0-9०-९]{3,}/.test(message);
    if (!looksLikeOrder) {
      return "";
    }
    const result = this.shop.lookUpOrder(message);
    this.note("look_up_order", result.ok ? `Looked up order ${result.order.order_no}` : result.reason);
    if (result.needsConfirmation) {
      return DemoChat.say(lang, {
        en: `${result.reason} I will not guess a nearby order.`,
        hi: "कृपया पूरा ऑर्डर नंबर अंकों में बताइए। मैं पास वाला ऑर्डर नहीं चुनूँगा।",
        hinglish: "Poora order number digits mein bataiye. Main paas wala order nahi chununga.",
      });
    }
    if (!result.ok) {
      return DemoChat.say(lang, {
        en: `${result.reason} I can save a demo-only staff callback if you want.`,
        hi: "उस नंबर का कोई ऑर्डर नहीं मिला। चाहें तो डेमो स्टाफ कॉलबैक सहेज सकता हूँ।",
        hinglish: "Us number ka koi order nahi mila. Chahein to demo staff callback save kar sakta hoon.",
      });
    }
    const order = result.order;
    const windowText = order.window ? order.window : "";
    return DemoChat.say(lang, {
      en: `Order ${order.order_no} is ${order.item}. Status: ${order.status}. Delivery: ${order.delivery_date}${windowText ? `, ${windowText}` : ""}.`,
      hi: `ऑर्डर ${order.order_no}: ${order.item}। स्थिति: ${order.status}। डिलीवरी: ${order.delivery_date}${windowText ? `, ${windowText}` : ""}।`,
      hinglish: `Order ${order.order_no}: ${order.item}. Status: ${order.status}. Delivery: ${order.delivery_date}${windowText ? `, ${windowText}` : ""}.`,
    });
  }

  /**
   * Answer hours, address, delivery or returns from the store block.
   *
   * :param message: Visitor text.
   * :param lang: Reply language.
   * :return: Reply text, or "" when this is not a store question.
   */
  answerStore(message, lang) {
    const text = message.toLowerCase();
    let topic = "";
    if (DemoChat.wantsHours(message)) {
      topic = "hours";
    } else if (/(address|where is the shop|where are you|पता|kahan|kaha)/i.test(text)) {
      topic = "address";
    } else if (/(return|refund|वापस|वापसी)/i.test(text)) {
      topic = "returns";
    } else if (/(deliver|डिलीवरी|delivery)/i.test(text) && !/(order|ऑर्डर)/i.test(text)) {
      topic = "delivery";
    }
    if (!topic) {
      return "";
    }
    const info = this.shop.storeInfo(topic);
    const store = this.shop.store();
    this.note("get_store_info", `Read ${topic} from the shop file`);
    if (topic === "hours") {
      return DemoChat.say(lang, {
        en: `${store.name} is open ${store.hours}.`,
        hi: `${store.name} ${store.hours} खुला रहता है।`,
        hinglish: `${store.name} ${store.hours} khula rehta hai.`,
      });
    }
    if (topic === "address") {
      return DemoChat.say(lang, {
        en: `${store.name} is at ${store.address}.`,
        hi: `${store.name} का पता: ${store.address}।`,
        hinglish: `${store.name} ka address: ${store.address}.`,
      });
    }
    if (topic === "returns") {
      return DemoChat.say(lang, {
        en: store.returns_policy,
        hi: store.returns_policy,
        hinglish: store.returns_policy,
      });
    }
    return DemoChat.say(lang, {
      en: info.facts.delivery,
      hi: info.facts.delivery,
      hinglish: info.facts.delivery,
    });
  }

  /**
   * Answer a product question from findProducts.
   *
   * :param message: Visitor text.
   * :param lang: Reply language.
   * :return: Reply text.
   */
  answerProduct(message, lang) {
    this.note("get_shop_state", "Read the catalogue from the shop file");
    const found = this.shop.findProducts(message);
    this.note("find_product", found.ok ? `Matched ${found.matches.length} product${found.matches.length === 1 ? "" : "s"}` : found.reason);
    if (!found.ok) {
      return DemoChat.say(lang, {
        en: "I could not match that to a product in the fictional sample catalogue. Please name the product, or ask for a demo-only staff callback.",
        hi: "काल्पनिक नमूना कैटलॉग में यह उत्पाद नहीं मिला। कृपया उत्पाद का नाम लिखें, या डेमो स्टाफ कॉलबैक माँगें।",
        hinglish: "Fictional sample catalogue mein yeh product nahi mila. Product ka naam likhiye, ya demo staff callback maangiye.",
      });
    }
    if (found.matches.length > 1) {
      const names = found.matches.map((product) => product.name_en).join("; ");
      return DemoChat.say(lang, {
        en: `More than one product matched: ${names}. Which one do you mean?`,
        hi: `एक से अधिक उत्पाद मिले: ${names}। आप कौन सा चाहते हैं?`,
        hinglish: `Ek se zyada product mile: ${names}. Aap kaun sa chahte hain?`,
      });
    }
    const product = found.matches[0];
    this.lastTurn.highlightId = product.id;
    this.note("show_product", `Highlighted ${product.name_en} on the page`);
    const stockLine = product.stock > 0
      ? `${product.stock} in stock`
      : "out of stock";
    return DemoChat.say(lang, {
      en: `${product.name_en} (${product.id}) costs $${product.price_aud}. It was $${product.was_aud}. Offer: ${product.offer}. Stock: ${stockLine}.`,
      hi: `${product.name_hi} (${product.name_en}, ${product.id}) की कीमत $${product.price_aud} है। पहले $${product.was_aud} थी। ऑफ़र: ${product.offer}। स्टॉक: ${product.stock}।`,
      hinglish: `${product.name_en} (${product.id}) ki keemat $${product.price_aud} hai. Pehle $${product.was_aud} thi. Offer: ${product.offer}. Stock: ${product.stock}.`,
    });
  }

  /**
   * Record one website action for this turn.
   *
   * :param name: Action name.
   * :param detail: Short result text.
   */
  note(name, detail) {
    this.lastTurn.actions.push({ name: name, detail: detail });
  }

  /**
   * Empty turn result.
   *
   * :return: A blank turn.
   */
  static emptyTurn() {
    return { reply: "", actions: [], highlightId: "", confirm: false };
  }

  /**
   * True when the visitor is asking a new shop question, not continuing a callback.
   *
   * :param message: Visitor text.
   * :return: True for a product, order, store, payment or callback-request question.
   */
  isNewShopIntent(message) {
    if (DemoChat.wantsPaymentOrEdit(message) || DemoChat.wantsCallback(message)) {
      return true;
    }
    if (/(order|ऑर्डर|आर्डर)/i.test(message)) {
      return true;
    }
    if (DemoChat.wantsHours(message) || /(address|where is the shop|delivery|returns|पता|डिलीवरी|वापसी)/i.test(message)) {
      return true;
    }
    const found = this.shop.findProducts(message);
    return Boolean(found.ok && found.matches.length);
  }

  /**
   * True only for a clear opening-hours question. A loose "open" match is not enough.
   *
   * :param message: Visitor text.
   * :return: True for an hours question.
   */
  static wantsHours(message) {
    const text = String(message || "");
    return /\b(opening hours|opening time|store hours|shop hours|what time|when .{0,24}open|are you open|shop open|store open)\b/i.test(text)
      || /\bhours\b/i.test(text)
      || /(समय|खुलने|कब खुल|खुला रहता|खुली)/.test(text)
      || /\b(kab khul|khula|khulte)\b/i.test(text);
  }

  /**
   * Clear a callback that is waiting for a name, phone or confirmation.
   */
  reset() {
    this.pendingCallback = null;
    this.lastTurn = DemoChat.emptyTurn();
  }

  /**
   * True when the visitor asks to pay by card or to change an order.
   *
   * :param message: Visitor text.
   * :return: True for a payment or order-edit request.
   */
  static wantsPaymentOrEdit(message) {
    return /(card payment|credit card|debit card|pay by card|take a card|payment|भुगतान|कार्ड|पेमेंट|card se|card payment)/i.test(message)
      || /(change my order|change the order|edit (my |the )?order|modify (my |the )?order|cancel (my |the )?order|order change|order badlo|ऑर्डर बदल|ऑर्डर कैंसल)/i.test(message);
  }

  /**
   * True when the visitor asks for a person to call back.
   *
   * :param message: Visitor text.
   * :return: True for a callback request.
   */
  static wantsCallback(message) {
    return /(callback|call me|call back|कॉलबैक|वापस कॉल|staff member to call)/i.test(message);
  }

  /**
   * True when the visitor confirms a callback.
   *
   * :param message: Visitor text.
   * :return: True for yes.
   */
  static isYes(message) {
    return /^(yes|y|ok|okay|haan|han|हाँ|हां|जी हाँ)\b/i.test(String(message || "").trim());
  }

  /**
   * True when the visitor declines a callback.
   *
   * :param message: Visitor text.
   * :return: True for no.
   */
  static isNo(message) {
    return /^(no|n|nahi|nahin|नहीं|ना)\b/i.test(String(message || "").trim());
  }

  /**
   * Pick the sentence for the reply language.
   *
   * :param lang: en, hi or hinglish.
   * :param lines: The three sentences.
   * :return: One sentence.
   */
  static say(lang, lines) {
    return lines[lang] || lines.en;
  }
}
