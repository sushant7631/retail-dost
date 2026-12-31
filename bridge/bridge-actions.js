// Public shop reads shared with other agent sites.
// The bridge frame has no shop page, so this file loads data/store-data.json itself.
// Order lookup and callbacks stay on this site's own page.

import { Shop } from "../js/shop.js";
import { partnerLinks } from "../js/partners.js";

/**
 * Shares the public catalogue and store facts with any calling site.
 * Those reads show only what the public page already shows.
 */
class BridgeActions {
  /**
   * Every site on the web, for reads that return only public page facts.
   */
  static EVERY_SITE = ["*"];

  /**
   * Load the shop file once for this bridge frame.
   *
   * :return: The Shop.
   */
  static async shop() {
    if (!BridgeActions.loaded) {
      const response = await fetch(new URL("../data/store-data.json", import.meta.url));
      if (!response.ok) {
        throw new Error("The shop file could not be loaded.");
      }
      BridgeActions.loaded = new Shop(await response.json());
    }
    return BridgeActions.loaded;
  }

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
    actions.register(BridgeActions.findProductAction());
    actions.register(BridgeActions.storeInfoAction());
  }

  /**
   * Public catalogue and store facts. No order list and no callback.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      name: "get_shop_state",
      description: "Read the product list and the store hours, address, delivery and returns, and the partner agent sites this shop links to. Changes nothing. It does not list orders.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readState,
    };
  }

  /**
   * :return: Public shop facts.
   */
  static async readState() {
    const shop = await BridgeActions.shop();
    return {
      store: shop.store(),
      products: shop.products(),
      partnerSites: partnerLinks(),
      note: "Shop facts come from data/store-data.json. This is a fictional demo shop.",
    };
  }

  /**
   * Find a product by name or id.
   *
   * :return: The action definition.
   */
  static findProductAction() {
    return {
      name: "find_product",
      description: "Find products by English name, Hindi name or product id. Returns price, previous price, stock and offer. If several products match, return all of them. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "The product name or id.",
          },
        },
      },
      execute: BridgeActions.findProduct,
    };
  }

  /**
   * :param args: {query}.
   * :return: The find result.
   */
  static async findProduct(args) {
    const shop = await BridgeActions.shop();
    return shop.findProducts(args.query);
  }

  /**
   * Store information.
   *
   * :return: The action definition.
   */
  static storeInfoAction() {
    return {
      name: "get_store_info",
      description: "Read hours, address, returns, delivery, or all store facts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: {
            type: "string",
            enum: ["hours", "address", "returns", "delivery", "all"],
            description: "Which store fact to read.",
          },
        },
      },
      execute: BridgeActions.storeInfo,
    };
  }

  /**
   * :param args: {topic}.
   * :return: The store facts.
   */
  static async storeInfo(args) {
    const shop = await BridgeActions.shop();
    return shop.storeInfo(args.topic || "all");
  }
}

export const registerActions = BridgeActions.registerActions;
