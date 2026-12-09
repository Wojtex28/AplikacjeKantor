// Waluty obsługiwane przez kantor. PLN to waluta bazowa – kursy NBP są podawane w złotówkach.
export const BASE = "PLN";

export const CURRENCIES = {
  PLN: { name: "złoty polski" },
  EUR: { name: "euro" },
  USD: { name: "dolar amerykański" },
  GBP: { name: "funt szterling" },
  CHF: { name: "frank szwajcarski" },
  NOK: { name: "korona norweska" },
};

export const CODES = Object.keys(CURRENCIES);
export const FOREIGN = CODES.filter((c) => c !== BASE);

export const isCurrency = (code) => Object.hasOwn(CURRENCIES, code);
