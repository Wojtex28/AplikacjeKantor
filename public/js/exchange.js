// Podgląd wymiany na żywo. To tylko wygoda – ostateczną kwotę zawsze liczy serwer.
(() => {
  const form = document.getElementById("exchange-form");
  const dataEl = document.getElementById("exchange-data");
  if (!form || !dataEl) return;

  const { rates, balances } = JSON.parse(dataEl.textContent);
  const amountInput = form.elements.amount;
  const fromSelect = form.elements.from;
  const toSelect = form.elements.to;
  const resultEl = document.getElementById("result");
  const rateInfoEl = document.getElementById("rate-info");
  const availableEl = document.getElementById("available");

  const SCALE = 10000n;
  const fmtAmount = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtRate = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

  function parseAmount(text) {
    const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/\s/g, "").replace(",", "."));
    if (!m) return null;
    const minor = Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
    return minor > 0 ? minor : null;
  }

  function convert(minor, from, to) {
    let pln = BigInt(minor);
    if (from !== "PLN") pln = (pln * BigInt(rates[from].bid)) / SCALE;
    if (to === "PLN") return Number(pln);
    return Number((pln * SCALE) / BigInt(rates[to].ask));
  }

  function rateLine(from, to) {
    if (from === "PLN") return `1 ${to} = ${fmtRate.format(rates[to].ask / 1e4)} PLN (sprzedaż)`;
    if (to === "PLN") return `1 ${from} = ${fmtRate.format(rates[from].bid / 1e4)} PLN (kupno)`;
    const cross = rates[from].bid / rates[to].ask;
    return `1 ${from} ≈ ${fmtRate.format(cross)} ${to} (przez PLN)`;
  }

  function update() {
    const from = fromSelect.value;
    const to = toSelect.value;
    availableEl.textContent = `${fmtAmount.format((balances[from] || 0) / 100)} ${from}`;

    const ratesOk = (from === "PLN" || rates[from]) && (to === "PLN" || rates[to]);
    if (from === to) {
      resultEl.textContent = "—";
      rateInfoEl.textContent = "Wybierz dwie różne waluty.";
      return;
    }
    if (!ratesOk) {
      resultEl.textContent = "—";
      rateInfoEl.textContent = "Brak kursu.";
      return;
    }
    rateInfoEl.textContent = rateLine(from, to);

    const minor = parseAmount(amountInput.value);
    const tooMuch = minor !== null && minor > (balances[from] || 0);
    amountInput.classList.toggle("is-invalid", tooMuch);
    resultEl.textContent = minor === null ? "—" : `${fmtAmount.format(convert(minor, from, to) / 100)} ${to}`;
    if (tooMuch) rateInfoEl.textContent += " · masz za mało środków";
  }

  document.getElementById("swap").addEventListener("click", () => {
    const from = fromSelect.value;
    fromSelect.value = toSelect.value;
    toSelect.value = from;
    update();
  });

  document.getElementById("use-max").addEventListener("click", () => {
    const max = balances[fromSelect.value] || 0;
    amountInput.value = max ? fmtAmount.format(max / 100).replace(/\s/g, "") : "";
    update();
    amountInput.focus();
  });

  form.addEventListener("input", update);
  form.addEventListener("change", update);
  update();
})();
