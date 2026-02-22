export const CATALOG = [
  { sku: "TSHIRT-001", name: "T-Shirt Basic", priceXof: 5000 },
  { sku: "MUG-001", name: "Mug Premium", priceXof: 3500 },
  { sku: "HOODIE-001", name: "Hoodie Classic", priceXof: 12000 },
];

export function findProduct(sku) {
  return CATALOG.find((item) => item.sku === sku);
}

export function listCatalogLines() {
  return CATALOG.map((item) => `${item.sku} | ${item.name} | ${item.priceXof} XOF`);
}
