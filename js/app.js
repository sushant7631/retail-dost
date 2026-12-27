// The Dost Home Living page. It loads data/store-data.json, draws the shop,
// and keeps one page object that the buttons, the assistant and instant demo mode share.

import { Shop } from "./shop.js";
import { DemoChat } from "./demo-chat.js";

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
   * :return: {ok, product, reason}.
   */
  showProduct(productId) {
    const product = this.shop.products().find((item) => item.id === productId);
    if (!product) {
      return { ok: false, product: null, reason: "No product has that id." };
    }
    this.highlightId = product.id;
    this.renderProducts();
    const card = document.getElementById(`product-${product.id}`);
    if (card) {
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
    this.renderProducts();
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
      const stock = document.createElement("p");
      stock.textContent = product.stock > 0 ? `${product.stock} in stock` : "Out of stock";
      const offer = document.createElement("p");
      offer.className = "offer";
      offer.textContent = product.offer;
      const id = document.createElement("p");
      id.className = "sku";
      id.textContent = product.id;
      card.append(title, hindi, price, stock, offer, id);
      list.append(card);
    }
  }

  /**
   * Show an order lookup result in the order panel.
   *
   * :param result: The lookUpOrder result.
   */
  showOrder(result) {
    const panel = document.getElementById("order-result");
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
    panel.textContent = `Callback saved for ${callback.name} on ${callback.phone}.`;
  }

  /**
   * Answer one no-key chat message and refresh the order or callback panels.
   *
   * :param text: What the visitor typed.
   * :return: The reply text.
   */
  answerDemo(text) {
    const reply = this.demo.answer(text);
    if (this.shop.latestCallback()) {
      this.showCallback(this.shop.latestCallback());
    }
    if (this.shop.lastOrderLookup && this.shop.lastOrderLookup.found) {
      this.showOrder({ ok: true, order: this.shop.lastOrderLookup.order, reason: "" });
    }
    return reply;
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
        ShopPage.addFallbackLine("bot", this.answerDemo(input.value));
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
