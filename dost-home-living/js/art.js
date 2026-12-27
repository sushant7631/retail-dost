// Simple shop illustrations. They are inline SVG, so the page needs no image files.

/**
 * Draws one product picture for a shop card.
 */
export class ProductArt {
  /**
   * :param productId: A product id from the shop file.
   * :return: SVG markup for that product, or a plain shop mark.
   */
  static svg(productId) {
    return ProductArt.MARKS[productId] || ProductArt.MARKS.shop;
  }

  /**
   * One drawing per product id.
   */
  static MARKS = {
    shop: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#efe4d4"/><path d="M30 70 L80 28 L130 70 Z" fill="#7a3e1d"/><rect x="58" y="70" width="44" height="18" fill="#7a3e1d"/></svg>`,
    P001: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f3e6d4"/><rect x="22" y="48" width="116" height="28" rx="8" fill="#8b4b28"/><rect x="18" y="40" width="22" height="36" rx="6" fill="#6d391c"/><rect x="120" y="40" width="22" height="36" rx="6" fill="#6d391c"/><rect x="34" y="34" width="92" height="22" rx="8" fill="#c9844a"/><rect x="30" y="74" width="10" height="12" fill="#5c2d14"/><rect x="120" y="74" width="10" height="12" fill="#5c2d14"/></svg>`,
    P002: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f4eadc"/><rect x="28" y="38" width="104" height="14" rx="3" fill="#b5763a"/><rect x="36" y="52" width="8" height="28" fill="#7a4a22"/><rect x="116" y="52" width="8" height="28" fill="#7a4a22"/><rect x="48" y="28" width="18" height="12" rx="2" fill="#d8c2a4"/><rect x="94" y="28" width="18" height="12" rx="2" fill="#d8c2a4"/></svg>`,
    P003: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#efe6f2"/><rect x="30" y="46" width="100" height="28" rx="4" fill="#8d6a8f"/><rect x="30" y="34" width="100" height="16" rx="4" fill="#c9b3cc"/><rect x="38" y="74" width="18" height="10" fill="#6d4d70"/><rect x="104" y="74" width="18" height="10" fill="#6d4d70"/></svg>`,
    P004: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f6e7dc"/><rect x="48" y="30" width="64" height="40" rx="16" fill="#9a4f2c"/><rect x="40" y="58" width="80" height="18" rx="8" fill="#7a3e1d"/><rect x="52" y="74" width="10" height="12" fill="#5c2d14"/><rect x="98" y="74" width="10" height="12" fill="#5c2d14"/></svg>`,
    P005: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f3eadf"/><rect x="52" y="18" width="56" height="68" rx="4" fill="#a56a38"/><rect x="58" y="26" width="44" height="8" rx="2" fill="#f6f1e8"/><rect x="58" y="38" width="44" height="8" rx="2" fill="#f6f1e8"/><rect x="58" y="50" width="44" height="8" rx="2" fill="#f6f1e8"/><rect x="58" y="62" width="44" height="8" rx="2" fill="#f6f1e8"/><rect x="58" y="74" width="44" height="8" rx="2" fill="#f6f1e8"/></svg>`,
    P006: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#eef3ea"/><rect x="34" y="30" width="92" height="48" rx="6" fill="#f7f4ee"/><path d="M34 46 H126" stroke="#c5d2bc" stroke-width="4"/><path d="M34 60 H126" stroke="#c5d2bc" stroke-width="4"/><rect x="42" y="36" width="28" height="16" rx="3" fill="#dfe8d8"/></svg>`,
    P007: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#eef1f4"/><circle cx="80" cy="52" r="26" fill="#c5ced6"/><circle cx="80" cy="52" r="16" fill="#eef1f4"/><rect x="108" y="28" width="6" height="36" rx="2" fill="#8b97a3"/><rect x="118" y="32" width="6" height="32" rx="2" fill="#8b97a3"/></svg>`,
    P008: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f4eee6"/><rect x="48" y="36" width="64" height="40" rx="10" fill="#8d99a6"/><rect x="70" y="24" width="20" height="14" rx="4" fill="#6d7884"/><circle cx="80" cy="56" r="8" fill="#d9e0e6"/></svg>`,
    P009: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#eaf2f6"/><circle cx="80" cy="48" r="8" fill="#5d7380"/><path d="M80 48 L80 18" stroke="#5d7380" stroke-width="6"/><path d="M80 48 L108 62" stroke="#5d7380" stroke-width="6"/><path d="M80 48 L52 62" stroke="#5d7380" stroke-width="6"/><rect x="76" y="70" width="8" height="14" fill="#c9a15b"/></svg>`,
    P010: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" rx="12" fill="#f3eee4"/><rect x="30" y="48" width="100" height="10" fill="#8a6238"/><rect x="38" y="58" width="8" height="24" fill="#6d4b28"/><rect x="114" y="58" width="8" height="24" fill="#6d4b28"/><rect x="96" y="22" width="28" height="26" fill="#c4a574"/><rect x="100" y="28" width="20" height="4" fill="#f6f1e8"/><rect x="100" y="36" width="20" height="4" fill="#f6f1e8"/></svg>`,
  };
}
