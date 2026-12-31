// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a function the page already uses. Shop facts stay in the JSON.
// Operations return {ok: false, reason} when they refuse input, before changing anything.

import { App } from "./js/app.js";
import { partnerLinks } from "./js/partners.js";

/**
 * Describes the shop operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.findProductAction());
    actions.register(SiteActions.lookUpOrderAction());
    actions.register(SiteActions.storeInfoAction());
    actions.register(SiteActions.showProductAction());
    actions.register(SiteActions.callbackAction());
  }

  /**
   * Wait until the page has loaded the shop file.
   *
   * :return: The page object.
   */
  static async page() {
    if (App.page) {
      return App.page;
    }
    for (let i = 0; i < 50; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (App.page) {
        return App.page;
      }
    }
    throw new Error("The shop page is not ready.");
  }

  /**
   * Read products, store facts and the latest lookup on this page.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      name: "get_shop_state",
      description: "Read the product list, store hours, address, delivery and returns, and the latest order lookup or callback on this page, and the partner agent sites this shop links to. Call it before answering about the catalogue, and again in each turn that needs it. It does not list every order.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * :return: The page state.
   */
  static async readState() {
    const page = await SiteActions.page();
    // partnerSites gives the assistant the partners page links, so it can name them.
    return { ...page.getState(), partnerSites: partnerLinks() };
  }

  /**
   * Find products by name.
   *
   * :return: The action definition.
   */
  static findProductAction() {
    return {
      name: "find_product",
      description: "Find products by English name, Hindi name or product id. Returns price, previous price, stock and offer from the shop file. If several products match, return all of them and do not pick one. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "The product name or id, not the whole visitor sentence.",
          },
        },
      },
      execute: SiteActions.findProduct,
    };
  }

  /**
   * :param args: {query}.
   * :return: The find result.
   */
  static async findProduct(args) {
    const page = await SiteActions.page();
    return page.findProducts(args.query);
  }

  /**
   * Look up one order by its full number.
   *
   * :return: The action definition.
   */
  static lookUpOrderAction() {
    return {
      name: "look_up_order",
      description: "Look up one order by its full order number. If the number is incomplete, refuse and ask the visitor to confirm the full number. Never return a nearby order. Shows the lookup result in the order panel on this page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["order_no"],
        properties: {
          order_no: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "The full order number the visitor confirmed.",
          },
        },
      },
      execute: SiteActions.lookUpOrder,
    };
  }

  /**
   * :param args: {order_no}.
   * :return: The lookup result.
   */
  static async lookUpOrder(args) {
    const page = await SiteActions.page();
    return page.lookUpOrder(args.order_no);
  }

  /**
   * Store information.
   *
   * :return: The action definition.
   */
  static storeInfoAction() {
    return {
      name: "get_store_info",
      description: "Read hours, address, returns, delivery, or all store facts from the shop file. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: {
            type: "string",
            enum: ["hours", "address", "returns", "delivery", "all"],
            description: "Which store fact to read. Use all when the visitor asks more than one.",
          },
        },
      },
      execute: SiteActions.storeInfo,
    };
  }

  /**
   * :param args: {topic}.
   * :return: The store facts.
   */
  static async storeInfo(args) {
    const page = await SiteActions.page();
    return page.storeInfo(args.topic || "all");
  }

  /**
   * Highlight a product on the page.
   *
   * :return: The action definition.
   */
  static showProductAction() {
    return {
      name: "show_product",
      description: "Highlight one product card on this page. Call it only when the visitor asks to see that product. Use an id from website_find_product or website_get_shop_state. The visitor can ignore the highlight.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: {
            type: "string",
            minLength: 1,
            maxLength: 20,
            description: "The product id, such as the id returned by a product lookup.",
          },
        },
      },
      execute: SiteActions.showProduct,
    };
  }

  /**
   * :param args: {id}.
   * :return: The highlight result.
   */
  static async showProduct(args) {
    const page = await SiteActions.page();
    return page.showProduct(args.id);
  }

  /**
   * Save a staff callback. The visitor confirms first.
   *
   * :return: The action definition.
   */
  static callbackAction() {
    return {
      name: "request_callback",
      description: "Save a demo-only staff callback after the visitor has agreed. It is a local browser simulation: no one will call and nothing is sent to a store. Ask for a sample name and a sample phone number first. The shop file has no staff phone number, so do not invent one. Call website_get_shop_state in the same turn if you need the latest saved callback.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name", "phone"],
        properties: {
          name: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "The visitor's name.",
          },
          phone: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "The phone number the visitor gave for the callback.",
          },
          reason: {
            type: "string",
            maxLength: 200,
            description: "Why they want a callback, in their words.",
          },
        },
      },
      execute: SiteActions.requestCallback,
    };
  }

  /**
   * :param args: {name, phone, reason}.
   * :return: The save result.
   */
  static async requestCallback(args) {
    const page = await SiteActions.page();
    return page.saveCallback(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
