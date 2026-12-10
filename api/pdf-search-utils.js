[stdout cut: the last 4000 of 27016 bytes]
ocks
      .map(block => String(block?.text || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join(" ");
    if (!text) continue;

    const total = text.match(totalPattern);
    if (!total) continue;
    // Keep all component matches tied to this total-liquidity disclosure.
    const window = text.slice(total.index, total.index + 1800);
    const cash = window.match(cashPattern);
    const committed = window.match(committedPattern);
    const uncommitted = window.match(uncommittedPattern);
    if (!cash || !committed || !uncommitted) continue;

    const datePattern = /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/gi;
    const datesBeforeTotal = [...text.slice(0, total.index).matchAll(datePattern)];
    const dateMatch = datesBeforeTotal[datesBeforeTotal.length - 1] || null;
    const date = dateMatch?.[0] || null;
    if (requestedDate && date?.toLowerCase() !== requestedDate.toLowerCase()) continue;
    if (!requestedDate && requestedYear && !new RegExp("\\b" + requestedYear + "\\b").test(text)) continue;

    const matches = [total, cash, committed, uncommitted];
    const currency = total[1];
    if (matches.some(match => match[1] !== currency)) continue;
    const amounts = matches.map(match => match[2].replace(/,/g, ""));
    const numeric = amounts.map(Number);
    if (numeric.some(value => !Number.isFinite(value))) continue;
    const componentSum = numeric.slice(1).reduce((sum, value) => sum + value, 0);
    // Reported rounded components may differ from the rounded total by 0.1m.
    if (Math.abs(componentSum - numeric[0]) > 0.2) continue;

    const format = value => {
      const [whole, fraction] = value.split(".");
      const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return fraction === undefined ? groupedWhole : groupedWhole + "." + fraction;
    };
    const formatted = amounts.map(format);
    const components = [
      { label: "Cash and cash equivalents", amount: currency + formatted[1] + "m" },
      { label: "Undrawn committed syndicated bank revolving credit facility", amount: currency + formatted[2] + "m" },
      { label: "Undrawn uncommitted facilities", amount: currency + formatted[3] + "m" }
    ];
    const period = date || requestedYear || null;
    const answer = "Total liquidity: " + currency + formatted[0] + "m. " +
      components.map(item => item.label + ": " + item.amount).join("; ") + ".";

    const firstMatch = total.index;
    const lastMatch = total.index + Math.max(
      total[0].length,
      cash.index + cash[0].length,
      committed.index + committed[0].length,
      uncommitted.index + uncommitted[0].length
    );
    let sourceStart = dateMatch && dateMatch.index <= firstMatch ? dateMatch.index : firstMatch;
    // Preserve the complete sentence boundary when the disclosure begins
    // with "At <date>" and ends with punctuation.
    const disclosureLeadIn = dateMatch
      ? text.slice(0, dateMatch.index).match(/\bAt\s+$/i)
      : null;
    if (disclosureLeadIn) {
      sourceStart = dateMatch.index - disclosureLeadIn[0].length;
    }
    const trailingPunctuation = text.slice(lastMatch).match(/^\s*[.!?]/)?.[0] || "";
    const sourceQuote = text.slice(sourceStart, lastMatch + trailingPunctuation.length).trim();
    const anchor = pageBlocks.find(block =>
      /\bliquidity\b/i.test(String(block?.text || "")) &&
      /£|€|\$/.test(String(block?.text || ""))
    ) || pageBlocks[0];

    candidates.push({
      answer,
      period,
      components,
      sourceQuote,
      row: {
        id: anchor?.id || null,
        index: Number.isInteger(Number(anchor?.index)) ? Number(anchor.index) : null,
        text: sourceQuote,
        page: Number(page),
        section: anchor?.section || "PDF"
      }
    });
  }

  candidates.sort((a, b) =>
    (a.row.page || Number.MAX_SAFE_INTEGER) - (b.row.page || Number.MAX_SAFE_INTEGER)
  );
  return candidates[0] || null;
}