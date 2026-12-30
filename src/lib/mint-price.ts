/**
 * The prices for several mints of a meme token, one after the other, in
 * nanomina for one token. The price of the curve rises by 1 nanomina with each
 * 10 tokens, and the first price is already 20% higher than the curve.
 */
export function mintPrices(first: number, amounts: number[]): number[] {
  let minted = 0;
  return amounts.map((amount) => {
    const price = first + Math.ceil((minted * 1.2) / 10);
    minted += amount;
    return price;
  });
}
