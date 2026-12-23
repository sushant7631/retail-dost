// Shop rules for Dost Home Living.
// Every price, stock count, order status and store fact comes from data/store-data.json.
// The page, the assistant and the no-key demo all call these same functions.

/**
 * Looks up the shop file and keeps callback requests for this browser.
 *
 * The JSON is the only source of shop facts. This class never adds a price, a
 * stock count, an order or a policy that is not in that file.
 */
export class Shop {
  /**
   * Words that point at a product name already in the shop file.
   * They are search help only. They are not extra products or prices.
   */
  static ALIASES = {
    "sofa": "sofa",
    "सोफा": "sofa",
    "सोफ़े": "sofa",
    "table": "table",
    "टेबल": "table",
    "मेज": "table",
    "bed": "bed",
    "बेड": "bed",
    "kursi": "kursi",
    "कुर्सी": "kursi",
    "recliner": "recliner",
    "रिक्लाइनर": "recliner",
    "tallboy": "tallboy",
    "drawer": "drawer",
    "bedsheet": "bedsheet",
    "चादर": "bedsheet",
    "dinner": "dinner",
    "थाली": "dinner",
    "cooker": "cooker",
    "कुकर": "cooker",
    "fan": "fan",
    "पंखा": "fan",
    "पंखे": "fan",
    "desk": "desk",
    "डेस्क": "desk",
  };

  /**
   * Keep one shop, loaded from the JSON object.
   *
   * :param data: The parsed store-data.json object.
   */
  constructor(data) {
    if (!data || !Array.isArray(data.products) || !Array.isArray(data.orders) || !data.store) {
      throw new Error("Shop file is missing products, orders, or store.");
    }
    this.data = data;
    this.callbacks = [];
    this.lastOrderLookup = null;
  }

  /**
   * A copy of the store block: name, address, hours, delivery and returns.
   *
   * :return: The store facts.
   */
  store() {
    return { ...this.data.store };
  }

  /**
   * A copy of every product, with the fields the page shows.
   *
   * :return: The product list.
   */
  products() {
    return this.data.products.map((product) => Shop.copyProduct(product));
  }

  /**
   * Find products whose English name, Hindi name or id matches the query.
   * A partial order is never guessed here: several matches are all returned.
   *
   * :param query: A product name, id, or a sentence that names a product.
   * :return: {ok, matches, reason}.
   */
  findProducts(query) {
    const cleaned = Shop.normalise(query).slice(0, 200);
    if (!cleaned) {
      return { ok: false, matches: [], reason: "Please name a product." };
    }
    const expanded = Shop.expandAliases(cleaned);
    const ranked = this.data.products
      .map((product) => ({ product: Shop.copyProduct(product), score: Shop.scoreProduct(product, expanded) }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score);
    if (!ranked.length) {
      return { ok: false, matches: [], reason: "No product matched that name." };
    }
    const best = ranked[0].score;
    const matches = ranked.filter((row) => best - row.score <= 10).map((row) => row.product);
    return { ok: true, matches: matches, reason: "" };
  }

  /**
   * Look up one order by its exact number.
   * A short or mixed number is refused, so a nearby order is never returned.
   *
   * :param orderNo: The order number the visitor gave.
   * :return: {ok, order, reason, needsConfirmation}.
   */
  lookUpOrder(orderNo) {
    const raw = String(orderNo || "");
    const groups = raw.match(/[0-9०-९]+/g) || [];
    const numbers = groups.map((group) => Shop.asciiDigits(group));
    if (!numbers.length) {
      return {
        ok: false,
        order: null,
        needsConfirmation: true,
        reason: "Please give the full order number.",
      };
    }
    const unique = [...new Set(numbers)];
    if (unique.length > 1) {
      return {
        ok: false,
        order: null,
        needsConfirmation: true,
        reason: "More than one number was given. Please confirm the full order number.",
      };
    }
    const digits = unique[0];
    const known = this.data.orders.map((order) => String(order.order_no));
    const exactLength = known.every((value) => value.length === known[0].length) ? known[0].length : 0;
    if (!exactLength || digits.length !== exactLength) {
      return {
        ok: false,
        order: null,
        needsConfirmation: true,
        reason: "Please confirm the full order number, digit by digit.",
      };
    }
    const found = this.data.orders.find((order) => String(order.order_no) === digits);
    if (!found) {
      this.lastOrderLookup = { order_no: digits, found: false };
      return {
        ok: false,
        order: null,
        needsConfirmation: false,
        reason: "No order matched that number.",
      };
    }
    const order = Shop.copyOrder(found);
    this.lastOrderLookup = { order_no: order.order_no, found: true, order: order };
    return { ok: true, order: order, needsConfirmation: false, reason: "" };
  }

  /**
   * Read one store topic, or all of them.
   *
   * :param topic: hours, address, returns, delivery, or all.
   * :return: {ok, topic, facts, reason}.
   */
  storeInfo(topic) {
    const wanted = Shop.normalise(topic || "all") || "all";
    const store = this.store();
    const facts = {
      name: store.name,
      city: store.city,
      address: store.address,
      hours: store.hours,
      delivery: store.delivery_info,
      returns: store.returns_policy,
    };
    if (wanted === "all") {
      return { ok: true, topic: "all", facts: facts, reason: "" };
    }
    if (wanted === "hours" || wanted === "address" || wanted === "returns" || wanted === "delivery") {
      return { ok: true, topic: wanted, facts: { [wanted]: facts[wanted], name: store.name }, reason: "" };
    }
    return { ok: false, topic: wanted, facts: null, reason: "Ask about hours, address, returns, delivery, or all." };
  }

  /**
   * Check a callback request without saving it.
   *
   * :param request: {name, phone, reason}.
   * :return: {ok, reason, field} or {ok: true, request}.
   */
  checkCallback(request) {
    const name = String(request && request.name || "").trim();
    const phone = String(request && request.phone || "").trim();
    const reason = String(request && request.reason || "").trim();
    if (!name) {
      return { ok: false, reason: "Please give the name for the callback.", field: "name" };
    }
    if (name.length > 80) {
      return { ok: false, reason: "That name is too long.", field: "name" };
    }
    if (!phone) {
      return { ok: false, reason: "Please give a phone number for the callback.", field: "phone" };
    }
    if (phone.length > 40) {
      return { ok: false, reason: "That phone number is too long.", field: "phone" };
    }
    if (reason.length > 200) {
      return { ok: false, reason: "That reason is too long.", field: "reason" };
    }
    return { ok: true, request: { name: name, phone: phone, reason: reason } };
  }

  /**
   * Save a callback after checkCallback has accepted it.
   * The shop file has no staff phone number, so this only records the request.
   *
   * :param request: {name, phone, reason}.
   * :return: The saved request, or a refusal.
   */
  saveCallback(request) {
    const checked = this.checkCallback(request);
    if (!checked.ok) {
      return checked;
    }
    const saved = {
      ...checked.request,
      saved_at: new Date().toISOString(),
    };
    this.callbacks.push(saved);
    return { ok: true, callback: { ...saved } };
  }

  /**
   * The latest callback saved in this visit, or null.
   *
   * :return: The callback or null.
   */
  latestCallback() {
    if (!this.callbacks.length) {
      return null;
    }
    return { ...this.callbacks[this.callbacks.length - 1] };
  }

  /**
   * Copy one product so callers cannot change the shop file.
   *
   * :param product: A product from the JSON.
   * :return: A plain copy.
   */
  static copyProduct(product) {
    return {
      id: product.id,
      name_en: product.name_en,
      name_hi: product.name_hi,
      price_aud: product.price_aud,
      was_aud: product.was_aud,
      stock: product.stock,
      offer: product.offer,
    };
  }

  /**
   * Copy one order so callers cannot change the shop file.
   *
   * :param order: An order from the JSON.
   * :return: A plain copy.
   */
  static copyOrder(order) {
    return {
      order_no: order.order_no,
      item: order.item,
      status: order.status,
      delivery_date: order.delivery_date,
      window: order.window,
    };
  }

  /**
   * Lower-case a string and keep letters, digits and Devanagari.
   *
   * :param value: Any text.
   * :return: The cleaned text.
   */
  static normalise(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097F]+/g, " ")
      .trim();
  }

  /**
   * Turn Devanagari digits into ASCII digits.
   *
   * :param value: A digit string.
   * :return: ASCII digits.
   */
  static asciiDigits(value) {
    return String(value || "").replace(/[०-९]/g, (digit) => String("०१२३४५६७८९".indexOf(digit)));
  }

  /**
   * Add the shop-file word for each alias found in the query.
   *
   * :param query: Normalised query text.
   * :return: The query plus any alias words.
   */
  static expandAliases(query) {
    const words = query.split(" ").filter(Boolean);
    const extra = [];
    for (const word of words) {
      const alias = Shop.ALIASES[word];
      if (alias && !words.includes(alias) && !extra.includes(alias)) {
        extra.push(alias);
      }
    }
    return extra.length ? `${query} ${extra.join(" ")}` : query;
  }

  /**
   * Score how well one product matches a query.
   *
   * :param product: A product from the JSON.
   * :param query: Expanded, normalised query.
   * :return: A score. 0 means no match.
   */
  static scoreProduct(product, query) {
    const id = Shop.normalise(product.id).replace(/\s/g, "");
    const compact = query.replace(/\s/g, "");
    if (id && id === compact) {
      return 100;
    }
    const names = [product.name_en, product.name_hi].map(Shop.normalise).filter(Boolean);
    for (const name of names) {
      if (name === query) {
        return 95;
      }
    }
    for (const name of names) {
      if (query.includes(name) || (query.length >= 3 && name.includes(query))) {
        return 80;
      }
    }
    const queryWords = query.split(" ").filter((word) => word.length >= 3);
    const nameWords = names.join(" ").split(" ").filter((word) => word.length >= 3);
    if (!queryWords.length || !nameWords.length) {
      return 0;
    }
    const hits = nameWords.filter((word) => queryWords.includes(word)).length;
    if (hits > 0) {
      return 50 + hits;
    }
    return 0;
  }
}
