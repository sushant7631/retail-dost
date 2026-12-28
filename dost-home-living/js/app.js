// The Dost Home Living page. It loads data/store-data.json, draws the shop,
// and keeps one page object that the buttons, the assistant and instant demo mode share.

import { Shop } from "./shop.js";
import { DemoChat } from "./demo-chat.js";
import { ProductArt } from "./art.js";

/**
 * The running shop page.
 */
export class App {
  /**
   * Start the page once the shop file has loaded.
   *
   * :return: The page object.
   */
  static async start() {
    const response = await fetch(new URL("../data/store-data.json", import.meta.url));
    if (!response.ok) {
      throw new Error("The shop file could not be loaded.");
    }
    const data = await response.json();
    App.page = new ShopPage(new Shop(data));
    App.page.render();
    App.page.bind();
    return App.page;
  }
}

/**
 * Draws the shop and runs the page operations.
 */
class ShopPage {
  /**
   * :param shop: The loaded Shop.
   */
  constructor(shop) {
    this.shop = shop;
    this.demo = new DemoChat(shop);
    this.highlightId = "";
    this.actionTrace = [];
  }

  /**
   * Plain JSON for the assistant. Orders are not listed here: a visitor looks
   * up one order by its full number.
   *
   * :return: The page state.
   */
  getState() {
    return {
      store: this.shop.store(),
      products: this.shop.products(),
      lastOrderLookup: this.shop.lastOrderLookup,
      latestCallback: this.shop.latestCallback(),
      highlightedProductId: this.highlightId,
      note: "Shop facts come from data/store-data.json. This is a fictional demo shop.",
    };
  }

  /**
   * Find products by name or id.
   *
   * :param query: What the visitor asked for.
   * :return: The findProducts result.
   */
  findProducts(query) {
    return this.shop.findProducts(query);
  }

  /**
   * Look up one order and show it on the page.
   *
   * :param orderNo: The order number.
   * :return: The lookUpOrder result.
   */
  lookUpOrder(orderNo) {
    const result = this.shop.lookUpOrder(orderNo);
    this.showOrder(result);
    return result;
  }

  /**
   * Store hours, address, returns or delivery.
   *
   * :param topic: The topic name.
   * :return: The storeInfo result.
   */
  storeInfo(topic) {
    return this.shop.storeInfo(topic);
  }

  /**
   * Highlight one product card. The visitor can clear it on the page.
   *
   * :param productId: A product id from the shop file.
   * :param options: {scroll} when the page should move to the card.
   * :return: {ok, product, reason}.
   */
  showProduct(productId, options = {}) {
    const product = this.shop.products().find((item) => item.id === productId);
    if (!product) {
      return { ok: false, product: null, reason: "No product has that id." };
    }
    this.highlightId = product.id;
    this.renderProducts();
    this.showFeatured(product);
    const card = document.getElementById(`product-${product.id}`);
    if (card && options.scroll !== false) {
      card.scrollIntoView({ block: "nearest" });
    }
    return { ok: true, product: product, reason: "" };
  }

  /**
   * Check a callback without saving it.
   *
   * :param request: {name, phone, reason}.
   * :return: The check result.
   */
  checkCallback(request) {
    return this.shop.checkCallback(request);
  }

  /**
   * Save a callback and show it on the page.
   *
   * :param request: {name, phone, reason}.
   * :return: The save result.
   */
  saveCallback(request) {
    const result = this.shop.saveCallback(request);
    if (result.ok) {
      this.showCallback(result.callback);
    }
    return result;
  }

  /**
   * Draw products, store facts and the empty order panel.
   */
  render() {
    const store = this.shop.store();
    document.getElementById("store-name").textContent = store.name;
    document.getElementById("store-city").textContent = store.city;
    document.getElementById("store-address").textContent = store.address;
    document.getElementById("store-hours").textContent = store.hours;
    document.getElementById("store-delivery").textContent = store.delivery_info;
    document.getElementById("store-returns").textContent = store.returns_policy;
    const hoursChip = document.getElementById("header-hours");
    if (hoursChip) {
      hoursChip.textContent = store.hours;
    }
    this.renderProducts();
    this.renderTrace();
  }

  /**
   * Draw the product cards from the shop file.
   */
  renderProducts() {
    const list = document.getElementById("product-list");
    list.replaceChildren();
    for (const product of this.shop.products()) {
      const card = document.createElement("article");
      card.className = "product";
      card.id = `product-${product.id}`;
      if (product.id === this.highlightId) {
        card.classList.add("is-highlighted");
      }
      const art = document.createElement("div");
      art.className = "product-art";
      art.innerHTML = ProductArt.svg(product.id);
      const badges = document.createElement("div");
      badges.className = "product-badges";
      const stockBadge = document.createElement("span");
      stockBadge.className = product.stock > 0 ? "badge in-stock" : "badge out-stock";
      stockBadge.textContent = product.stock > 0 ? `${product.stock} in stock` : "Out of stock";
      badges.append(stockBadge);
      if (product.was_aud !== product.price_aud) {
        const sale = document.createElement("span");
        sale.className = "badge sale";
        sale.textContent = "Sale";
        badges.append(sale);
      }
      const title = document.createElement("h3");
      title.textContent = product.name_en;
      const hindi = document.createElement("p");
      hindi.className = "hindi-name";
      hindi.textContent = product.name_hi;
      const price = document.createElement("p");
      price.className = "price";
      price.textContent = `$${product.price_aud}`;
      if (product.was_aud !== product.price_aud) {
        const was = document.createElement("span");
        was.className = "was";
        was.textContent = ` was $${product.was_aud}`;
        price.append(was);
      }
      const offer = document.createElement("p");
      offer.className = "offer";
      offer.textContent = product.offer;
      const id = document.createElement("p");
      id.className = "sku";
      id.textContent = product.id;
      const ask = document.createElement("button");
      ask.type = "button";
      ask.className = "ask-product";
      ask.textContent = "Ask about this";
      ask.addEventListener("click", () => {
        document.dispatchEvent(new CustomEvent("dost-ask", {
          detail: `Is the ${product.name_en} in stock, and what does it cost?`,
        }));
      });
      card.append(art, badges, title, hindi, price, offer, id, ask);
      list.append(card);
    }
  }

  /**
   * Show the highlighted product in the live-action rail.
   *
   * :param product: The product to show.
   */
  showFeatured(product) {
    const panel = document.getElementById("shown-product");
    if (!panel) {
      return;
    }
    panel.replaceChildren();
    const art = document.createElement("div");
    art.className = "product-art";
    art.innerHTML = ProductArt.svg(product.id);
    const title = document.createElement("strong");
    title.textContent = product.name_en;
    const meta = document.createElement("p");
    meta.textContent = `$${product.price_aud} · ${product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}`;
    panel.append(art, title, meta);
  }

  /**
   * Show an order lookup result in the order panel.
   *
   * :param result: The lookUpOrder result.
   */
  showOrder(result) {
    const panel = document.getElementById("order-result");
    if (!panel) {
      return;
    }
    if (!result.ok) {
      panel.textContent = result.reason;
      return;
    }
    const order = result.order;
    const windowText = order.window ? ` Window: ${order.window}.` : "";
    panel.textContent = `Order ${order.order_no}: ${order.item}. Status: ${order.status}. Delivery: ${order.delivery_date}.${windowText}`;
  }

  /**
   * Show the latest callback on the page.
   *
   * :param callback: The saved callback.
   */
  showCallback(callback) {
    const panel = document.getElementById("callback-result");
    if (panel) {
      panel.textContent = `Demo-only callback saved for ${callback.name} on ${callback.phone}. This is a local browser simulation: no one will call, and nothing was sent to a store.`;
    }
  }

  /**
   * Answer one no-key chat message, operate the page, and refresh the panels.
   *
   * :param text: What the visitor typed.
   * :return: {reply, actions, highlightId, confirm}.
   */
  answerDemo(text) {
    const turn = this.demo.respond(text);
    if (turn.highlightId) {
      this.showProduct(turn.highlightId, { scroll: false });
    }
    if (this.shop.latestCallback()) {
      this.showCallback(this.shop.latestCallback());
    }
    if (this.shop.lastOrderLookup && this.shop.lastOrderLookup.found) {
      this.showOrder({ ok: true, order: this.shop.lastOrderLookup.order, reason: "" });
    } else if (this.shop.lastOrderLookup && this.shop.lastOrderLookup.found === false) {
      this.showOrder({ ok: false, order: null, reason: "No order matched that number." });
    }
    this.recordActions(turn.actions);
    return turn;
  }

  /**
   * Add website actions to the live trace.
   *
   * :param actions: [{name, detail}].
   */
  recordActions(actions) {
    for (const action of actions || []) {
      this.actionTrace.push(action);
    }
    this.renderTrace();
  }

  /**
   * Draw the live action trace.
   */
  renderTrace() {
    const list = document.getElementById("action-trace");
    if (!list) {
      return;
    }
    list.replaceChildren();
    const recent = this.actionTrace.slice(-8);
    if (!recent.length) {
      const empty = document.createElement("li");
      empty.className = "trace-empty";
      empty.textContent = "Ask a question to see the shop actions run.";
      list.append(empty);
      return;
    }
    for (const action of recent) {
      const item = document.createElement("li");
      const name = document.createElement("code");
      name.textContent = action.name;
      const detail = document.createElement("span");
      detail.textContent = action.detail;
      item.append(name, detail);
      list.append(item);
    }
  }

  /**
   * Connect the page forms and the fallback no-key chat.
   */
  bind() {
    document.getElementById("order-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const orderNo = document.getElementById("order-number").value;
      this.lookUpOrder(orderNo);
    });
    document.getElementById("callback-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = this.saveCallback({
        name: document.getElementById("callback-name").value,
        phone: document.getElementById("callback-phone").value,
        reason: document.getElementById("callback-reason").value,
      });
      if (!result.ok) {
        document.getElementById("callback-result").textContent = result.reason;
      }
    });
    const fallbackForm = document.getElementById("fallback-form");
    if (fallbackForm) {
      fallbackForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const input = document.getElementById("fallback-input");
        ShopPage.addFallbackLine("user", input.value);
        ShopPage.addFallbackLine("bot", this.answerDemo(input.value).reply);
        input.value = "";
      });
    }
  }

  /**
   * Add one line to the fallback chat log.
   *
   * :param kind: user or bot.
   * :param text: The line.
   */
  static addFallbackLine(kind, text) {
    const log = document.getElementById("fallback-log");
    if (!log) {
      return;
    }
    const line = document.createElement("p");
    line.className = `fallback-line ${kind}`;
    line.textContent = text;
    log.append(line);
    log.scrollTop = log.scrollHeight;
  }
}

if (typeof window !== "undefined" && document.getElementById("product-list")) {
  App.start().catch((error) => {
    const status = document.getElementById("page-status");
    if (status) {
      status.textContent = "The shop file could not be loaded. Refresh the page.";
    }
    console.error(error);
  });
}
