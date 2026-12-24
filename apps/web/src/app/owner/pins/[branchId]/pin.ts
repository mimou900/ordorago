/** Too easy to guess: three of the same digit, or four in a row up or down. */
const EASY = /(\d)\1\1|0123|1234|2345|3456|4567|5678|6789|9876|8765|7654|6543|5432|4321/;

/** The system makes each PIN (decision 64), so nobody picks their birthday. */
export function newPin(): string {
  for (;;) {
    const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
    const pin = String(1000 + (n % 9000));
    if (!EASY.test(pin)) return pin;
  }
}
