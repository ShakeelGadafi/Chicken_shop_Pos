/** The item with exactly this barcode or product code. */
export const findExact = (items, typed) => {
  const text = typed.trim().toLowerCase();
  if (!text) return undefined;
  return items.find((i) => i.barcode?.toLowerCase() === text) ?? items.find((i) => i.code?.toLowerCase() === text);
};

/** Does the name, brand, code or barcode fit what was typed? `text` is trimmed and in lower case. */
export const matches = (item, text) =>
  `${item.brand} ${item.name}`.toLowerCase().includes(text) || item.barcode?.toLowerCase() === text || item.code?.toLowerCase() === text;

/** A scanned barcode is a long number. It must match exactly, or the wrong item could be used. */
export const isScan = (text) => /^\d{5,}$/.test(text.trim());
