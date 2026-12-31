const FINANCIAL_LABELS = [
"group net debt",
"cash and cash equivalents at beginning and end of year",
"cash and cash equivalents",
"closing net cash",
"equity dividends paid",
"cash generated from operations",
"net cash inflow from operating activities",
"total comprehensive income",
"profit before tax",
"profit for the year",
"operating profit",
"total liabilities",
"total assets",
"net assets",
"revenue",
"turnover"
];

const MONTH_PATTERN =
"(?:January|February|March|April|May|June|July|August|September|October|November|December)";

function cleanLine(value) {
return String(value || "")
.replace(/\u00ad/g, "")
.replace(/[ \t]+/g, " ")
.trim();
}

function normalized(value) {
return cleanLine(value)
.toLowerCase()
.replace(/[’‘]/g, "'")
.replace(/[–—]/g, "-")
.replace(/\s+/g, " ");
}

function financialHeadingType(value) {
const text = normalized(value)
.replace(/[\r\n]+/g, " ")
.replace(/\s+/g, " ")
.trim();

if (/\b(?:reconciliation of net debt|net debt reconciliation)\b/i.test(text)) {
return "Reconciliation";
}

if (/\b(?:financial review|composition of group net debt)\b/i.test(text)) {
return "Financial review";
}

if (/\bconsolidated income statement\b/i.test(text)) {
return "Primary consolidated income statement";
}

if (/\bconsolidated statement of cash flows\b/i.test(text)) {
return "Primary consolidated statement of cash flows";
}

if (
/\b(?:consolidated|group)\s+(?:statement of financial position|balance sheet)(?:\s+continued)?\b/i.test(text)
) {
return "Primary consolidated statement of financial position";
}

if (
/\b(?:company|parent company)\s+(?:statement of financial position|balance sheet)(?:\s+continued)?\b/i.test(text)
) {
return "Primary company statement of financial position";
}

return "Other";
}

export function extractPageLines(items) {
const rows = [];
const fallback = [];

for (const item of Array.isArray(items) ? items : []) {
const text = cleanLine(item?.str);
if (!text) continue;

const x = Number(item?.transform?.[4]);
const y = Number(item?.transform?.[5]);

if (!Number.isFinite(x) || !Number.isFinite(y)) {
  fallback.push(text);
  continue;
}

let row = rows.find(candidate => Math.abs(candidate.y - y) < 1.5);

if (!row) {
  row = { y, items: [] };
  rows.push(row);
}

row.items.push({
  x,
  y,
  width: Number(item?.width) || 0,
  text
});

}

if (!rows.length) return fallback;

const positioned = rows
.sort((a, b) => b.y - a.y)
.flatMap(row => {
const items = row.items.sort((a, b) => a.x - b.x);
const joined = items
.map(item => item.text)
.join(" ")
.replace(/\s+/g, " ")
.trim();

  if (!joined) return [];

  let splitAt = -1;

  for (let i = 1; i < items.length; i += 1) {
    const previous = items[i - 1];
    const current = items[i];
    const gap =
      current.x - (previous.x + Math.max(0, Number(previous.width) || 0));

    // PDF columns are often separated by a large horizontal gap. The
    // previous conservative threshold missed short column fragments, causing
    // text from unrelated columns to be joined and then highlighted as one quote.
    if (gap < 55) continue;

    const left = items.slice(0, i).map(item => item.text).join(" ").trim();
    const right = items.slice(i).map(item => item.text).join(" ").trim();

    const leftWords = (left.match(/[\p{L}\p{N}]{2,}/gu) || []).length;
    const rightWords = (right.match(/[\p{L}\p{N}]{2,}/gu) || []).length;
    const rightMostlyNumeric = /^[\s£€$()\d,.%+\-–—]+$/.test(right);

    if (
      left.length >= 16 &&
      right.length >= 16 &&
      leftWords >= 2 &&
      rightWords >= 2 &&
      !rightMostlyNumeric
    ) {
      splitAt = i;
      break;
    }
  }

  if (splitAt < 0) return [joined];

  return [
    items.slice(0, splitAt).map(item => item.text).join(" ").replace(/\s+/g, " ").trim(),
    items.slice(splitAt).map(item => item.text).join(" ").replace(/\s+/g, " ").trim()
  ].filter(Boolean);
})
.filter(Boolean);

return fallback.length ? [...positioned, ...fallback] : positioned;
}

// Reconstruct one PDF text column in reading order. On multi-column pages,
// sorting every text row by vertical position interleaves unrelated columns;
// that can split a sentence such as "an undrawn committed facility" apart.
// Extract the prominent title from first-page PDF text geometry.
export function extractDocumentTitleFromItems(items) {
  const rows = [];
  for (const item of Array.isArray(items) ? items : []) {
    const text = cleanLine(item?.str);
    const x = Number(item?.transform?.[4]);
    const y = Number(item?.transform?.[5]);
    const fontSize = Math.abs(Number(item?.transform?.[0]) || 0);
    if (!text || !Number.isFinite(x) || !Number.isFinite(y) || fontSize < 1) continue;
    let row = rows.find(candidate => Math.abs(candidate.y - y) < 1.5);
    if (!row) { row = { y, items: [], maxFont: 0 }; rows.push(row); }
    row.items.push({ x, text });
    row.maxFont = Math.max(row.maxFont, fontSize);
  }
  if (!rows.length) return '';
  rows.sort((a, b) => b.y - a.y);
  const largestFont = Math.max(...rows.map(row => row.maxFont));
  const titleRows = rows.filter(row => row.maxFont >= largestFont * 0.82 && /[A-Za-z]{3}/.test(row.items.map(item => item.text).join(' ')));
  if (!titleRows.length) return '';
  const selected = [titleRows[0]];
  for (let i = 1; i < titleRows.length; i += 1) {
    const previous = selected[selected.length - 1];
    const current = titleRows[i];
    if (previous.y - current.y > Math.max(previous.maxFont, current.maxFont) * 1.7) break;
    selected.push(current);
  }
  return selected.map(row => row.items.sort((a, b) => a.x - b.x).map(item => item.text).join(' ')).join(' ').replace(/ +/g, ' ').trim();
}

export function extractPageColumnLines(items, headingPattern = /\bliquidity\b/i) {
  const rows = [];
  for (const item of Array.isArray(items) ? items : []) {
    const text = cleanLine(item?.str);
    const x = Number(item?.transform?.[4]);
    const y = Number(item?.transform?.[5]);
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    let row = rows.find(candidate => Math.abs(candidate.y - y) < 1.5);
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push({ x, y, width: Number(item?.width) || 0, text });
  }

  const fragments = [];
  for (const row of rows) {
    const sorted = row.items.sort((a, b) => a.x - b.x);
    let current = [];
    const flush = () => {
      if (!current.length) return;
      const text = current.map(item => item.text).join(" ").replace(/\s+/g, " ").trim();
      if (text) fragments.push({ y: row.y, x: current[0].x, text });
      current = [];
    };
    for (const item of sorted) {
      const previous = current[current.length - 1];
      const gap = previous ? item.x - (previous.x + Math.max(0, previous.width)) : 0;
      if (previous && (gap >= 55 || normalized(item.text) === "liquidity")) flush();
      current.push(item);
    }
    flush();
  }

  // PDF extractors can keep the heading and the opening disclosure words in one item.
  // Require the financial amount too, so a neighbouring prose column mentioning
  // liquidity cannot become the anchor.
  const heading = fragments.find(fragment => headingPattern.test(fragment.text) && /[£€$]/.test(fragment.text));
  if (!heading) return [];
  return fragments
    .filter(fragment => Math.abs(fragment.x - heading.x) <= 75)
    .sort((a, b) => b.y - a.y)
    .map(fragment => fragment.text);
}

export function classifyFinancialSection(pageText) {
const lines = String(pageText || "")
.split(/\n+/)
.map(cleanLine)
.filter(Boolean);

if (!lines.length) return "Other";

// Explicit reconciliation headings take precedence over references to
// statements that may occur elsewhere on the same page.
const allText = lines.join(" ");
const topText = lines.slice(0, 24).join(" ");

if (/\b(?:reconciliation of net debt|net debt reconciliation)\b/i.test(topText)) {
return "Reconciliation";
}

if (/\b(?:financial review|composition of group net debt)\b/i.test(topText)) {
return "Financial review";
}

// PDF extraction can split a heading across multiple text items or lines.
// Check the page's opening lines as joined text instead of requiring the
// heading to occupy one perfectly extracted line.
const topSection = financialHeadingType(topText);

if (topSection.startsWith("Primary ")) {
return topSection;
}

// Some PDFs include introductory material before the statement heading.
// Only accept a primary-statement heading elsewhere when the page is not
// explicitly identified as a net-debt reconciliation.
const allSection = financialHeadingType(allText);

if (allSection.startsWith("Primary ")) {
return allSection;
}

return "Other";
}

function findHeadingIndex(lines, headingPattern) {
for (let i = 0; i < lines.length; i += 1) {
if (headingPattern.test(lines[i])) return i;

// Accommodate headings split into adjacent extracted lines.
if (i + 1 < lines.length) {
  const combined = `${lines[i]} ${lines[i + 1]}`;

  if (headingPattern.test(combined)) return i + 1;
}

}

return -1;
}

function periodHeader(lines, headingPattern) {
const headingIndex = findHeadingIndex(lines, headingPattern);
if (headingIndex < 0) return "";

return lines
.slice(headingIndex + 1, headingIndex + 10)
.filter(line =>
/\b20\d{2}\b|£m|€m|\bas at\b|\bended\b|\bweeks?\b/i.test(line) ||
new RegExp(`\\b${MONTH_PATTERN}\\b`, "i").test(line)
)
.join(" | ");
}

function periodsFromHeader(header) {
const text = String(header || "");
const shortMonths = {
jan: "January", feb: "February", mar: "March", apr: "April",
may: "May", jun: "June", jul: "July", aug: "August",
sep: "September", oct: "October", nov: "November", dec: "December"
};
const compactDates = [...text.matchAll(
  /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{2}|\d{4})\b/gi
)];
if (compactDates.length) {
  return compactDates.map(match => {
    const year = match[3].length === 2 ? `20${match[3]}` : match[3];
    return `${match[1]} ${shortMonths[match[2].toLowerCase()]} ${year}`;
  });
}
const years = [...text.matchAll(/\b20\d{2}\b/g)].map(match => match[0]);
const dates = [...text.matchAll(
  new RegExp(`\\b\\d{1,2}\\s+${MONTH_PATTERN}\\b`, "gi")
)].map(match => match[0]);
const periods = [];
for (let i = 0; i < Math.min(years.length, dates.length); i += 1) {
  periods.push(`${dates[i]} ${years[i]}`);
}
if (!periods.length) for (const year of years) periods.push(year);
return periods;
}

export function extractFinancialRowsFromItems(items, page, indexOffset = 0) {
  const lines = extractPageLines(items);
  const rows = extractFinancialRows(lines.join("\n"), page, indexOffset);
  if (!rows.length) return rows;

  const positioned = [];
  for (const item of Array.isArray(items) ? items : []) {
    const text = cleanLine(item?.str);
    const x = Number(item?.transform?.[4]);
    const y = Number(item?.transform?.[5]);
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) continue;

    let line = positioned.find(candidate => Math.abs(candidate.y - y) < 1.5);
    if (!line) {
      line = { y, items: [] };
      positioned.push(line);
    }
    line.items.push({ x, width: Number(item.width) || 0, text });
  }

  for (const line of positioned) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items.map(item => item.text).join(" ");
  }

  for (const row of rows) {
    const labelLine = positioned.find(line =>
      normalized(line.text).includes(row.label)
    );
    if (!labelLine) continue;

    const labelItem = labelLine.items.find(item =>
      normalized(item.text).includes(row.label)
    );
    if (!labelItem) continue;

    const headingPattern = row.section.includes("income statement")
      ? /\bconsolidated\s+income\s+statement\b/i
      : row.section.includes("cash flows")
        ? /\bconsolidated\s+statement\s+of\s+cash\s+flows\b/i
        : /\b(?:consolidated|group|company|parent company)\s+(?:statement of financial position|balance sheet)\b/i;
    const headingLine = positioned.find(line => headingPattern.test(line.text));
    if (!headingLine || headingLine.y <= labelLine.y) continue;

    const headerItems = positioned
      .filter(line => line.y > labelLine.y && line.y < headingLine.y)
      .flatMap(line => line.items);

    const datePattern = new RegExp(
      `\\b\\d{1,2}\\s+${MONTH_PATTERN}\\b`, "i"
    );
    const compactDatePattern = /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(?:\d{2}|\d{4})\b/i;
    const dates = headerItems.filter(item => datePattern.test(item.text) || compactDatePattern.test(item.text));
    const years = headerItems.filter(item => /\b20\d{2}\b/.test(item.text));

    const columns = [];
    const usedYears = new Set();

    for (const date of dates) {
      const compact = date.text.match(compactDatePattern)?.[0];
      if (compact) {
        const match = compact.match(/^(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{2}|\d{4})$/i);
        const shortMonths = { jan: "January", feb: "February", mar: "March", apr: "April", may: "May", jun: "June", jul: "July", aug: "August", sep: "September", oct: "October", nov: "November", dec: "December" };
        const year = match[3].length === 2 ? `20${match[3]}` : match[3];
        columns.push({ x: date.x, period: `${match[1]} ${shortMonths[match[2].toLowerCase()]} ${year}` });
        continue;
      }

      const yearMatches = years
        .map((year, index) => ({ year, index, distance: Math.abs(year.x - date.x) }))
        .filter(entry => !usedYears.has(entry.index))
        .sort((a, b) => a.distance - b.distance);

      if (!yearMatches.length || yearMatches[0].distance > 60) continue;
      const match = yearMatches[0];
      usedYears.add(match.index);
      const year = match.year.text.match(/\b20\d{2}\b/)[0];
      const dateText = date.text.match(datePattern)[0];
      columns.push({ x: (date.x + match.year.x) / 2, period: `${dateText} ${year}` });
    }

    const numericItems = labelLine.items.filter(item => {
  if (item.x <= labelItem.x + labelItem.width) return false;

  const value = item.text.replace(/\s+/g, "");

  if (!/^(?:\(?-?\d[\d,]*(?:\.\d+)?\)?|[—–-])$/.test(value)) {
    return false;
  }

  return columns.some(column => Math.abs(item.x - column.x) <= 60);
});

    const valueGroups = [];
    for (const item of numericItems) {
      const previous = valueGroups[valueGroups.length - 1];
      if (previous && item.x - (previous.lastX + previous.lastWidth) <= 10) {
        previous.parts.push(item.text);
        previous.lastX = item.x;
        previous.lastWidth = item.width;
      } else {
        valueGroups.push({
          x: item.x,
          lastX: item.x,
          lastWidth: item.width,
          parts: [item.text]
        });
      }
    }

    const usedValues = new Set();
    const aligned = [];

    for (const column of columns.sort((a, b) => a.x - b.x)) {
      const matches = valueGroups
        .map((group, index) => ({
          group,
          index,
          distance: Math.abs(group.x - column.x)
        }))
        .filter(entry => !usedValues.has(entry.index))
        .sort((a, b) => a.distance - b.distance);

      if (!matches.length || matches[0].distance > 60) continue;

      const match = matches[0];
      usedValues.add(match.index);
      const value = match.group.parts.join("")
        .replace(/(\d)\s*\.\s*(\d)/g, "$1.$2");

      aligned.push({ period: column.period, value });
    }

    if (aligned.length) {
      row.coordinatePeriods = aligned.map(item => item.period);
      row.coordinateValues = aligned.map(item => item.value);
    }
  }

  return rows;
}

export function extractFinancialRows(pageText, page, indexOffset = 0) {
const lines = String(pageText || "")
  .split(/\n+/)
  .map(cleanLine)
  .filter(Boolean);

const section = classifyFinancialSection(lines.join("\n"));
const rows = [];

if (section === "Financial review") {
  const headingIndex = lines.findIndex(line =>
    /^net debt$/i.test(normalized(line))
  );

  if (headingIndex < 0) return [];

  const rowIndex = lines.findIndex((line, index) =>
    index > headingIndex &&
    /^group net debt\s*(?:\(\s*\d|[-+]?\s*\d|[—–-])/i.test(line)
  );

  if (rowIndex < 0) return [];

  const context = lines.slice(headingIndex + 1, rowIndex).join(" | ");
  const row = lines[rowIndex];

  return [{
    id: `pdf-${page}-${indexOffset}`,
    index: indexOffset,
    label: "group net debt",
    text: row,
    page,
    section,
    periodContext: context
  }];
}

if (!section.startsWith("Primary ")) return [];

const headingPattern = section.includes("income statement")
? /\bconsolidated\s+income\s+statement\b/i
: section.includes("cash flows")
  ? /\bconsolidated\s+statement\s+of\s+cash\s+flows\b/i
  : section.includes("company")
    ? /\b(?:company|parent company)\s+(?:statement of financial position|balance sheet)(?:\s+continued)?\b/i
    : /\b(?:consolidated|group)\s+(?:statement of financial position|balance sheet)(?:\s+continued)?\b/i;

const context = periodHeader(lines, headingPattern);

for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
  let line = lines[lineIndex];
  let lineText = normalized(line);
  const label = FINANCIAL_LABELS.find(candidate =>
    candidate !== "group net debt" &&
    (lineText === candidate || lineText.startsWith(`${candidate} `))
  );
  if (!label) continue;

  let remainder = lineText.slice(label.length);
  // Some PDF generators place a row label and its numeric cells on separate
  // baselines. Rejoin only an immediately following numeric-only line.
  if (!/[\\d—–-]/.test(remainder) && lineIndex + 1 < lines.length) {
    const nextLine = lines[lineIndex + 1];
    const numericOnly = /^(?:(?:\\(?-?\\d[\\d,]*(?:\\.\\d+)?\\)?|[—–-])\\s*)+$/.test(nextLine);
    if (numericOnly && /\\d/.test(nextLine)) {
      line = `${line} ${nextLine}`;
      lineText = normalized(line);
      remainder = lineText.slice(label.length);
      lineIndex += 1;
    }
  }
  if (!/[\\d—–-]/.test(remainder)) continue;

  const index = indexOffset + rows.length;
  rows.push({
    id: `pdf-${page}-${index}`,
    index,
    label,
    text: line,
    page,
    section,
    periodContext: context
  });
}

return rows;
}

function requestedFinancialLabel(question) {
const q = normalized(question);

if (
/\b(?:why|explain|definition|define|meaning|reconciliation|reconcile|movement|change|changed|caused|how did|what drove)\b/.test(q)
) {
return null;
}

return FINANCIAL_LABELS.find(label => q.includes(label)) || null;
}

export function isCashPositionLookup(question) {
return requestedFinancialLabel(question) === "cash and cash equivalents";
}

function requestedYear(question) {
return String(question || "").match(
/\b(?:FY|financial year|fiscal year|year ended|year ending|as at|for|in)?\s*(20\d{2})\b/i
)?.[1] || null;
}

function valuesFromRow(row) {
const start = normalized(row.text).indexOf(row.label) + row.label.length;
const tail = row.text.slice(start).replace(/(\d)\s*\.\s*(\d)/g, "$1.$2");

// Capture whole numeric cells, including thousands separators and decimals.
return [
...tail.matchAll(
/(?:\(\s*\d[\d,]*(?:\.\d+)?\s*\)|-?\s*\d[\d,]*(?:\.\d+)?|[—–-])/g
)
].map(match => match[0].replace(/\s+/g, "").trim());
}

function formatAnswer(value, header) {
if (!value) return null;
if (/^[—–-]$/.test(value)) return value;

const number = value.replace(/^\(/, "-").replace(/\)$/, "");

if (/£m\b/i.test(header)) return `£${number}m`;
if (/€m\b/i.test(header)) return `€${number}m`;
if (/\$m\b/i.test(header)) return `${number}m`;

return value;
}

export function selectPrimaryFinancialEvidence(question, rows) {
const label = requestedFinancialLabel(question);
if (!label) return null;

if (label === "group net debt") {
  const year = requestedYear(question);
  const candidates = (Array.isArray(rows) ? rows : [])
    .filter(row => row.label === "group net debt" && row.section === "Financial review")
    .sort((a, b) => a.page - b.page || a.index - b.index);

  for (const row of candidates) {
    const periods = periodsFromHeader(row.periodContext);
    if (periods.length !== 2) continue;

    const years = periods.map(period => period.match(/\b20\d{2}\b/)?.[0]);
    if (years.some(value => !value) || (year && !years.includes(year))) continue;

    const values = valuesFromRow(row);
    // M&S table: two dated columns, then a separate Change column.
    if (values.length !== 3) continue;

    const valueIndex = year ? years.indexOf(year) : 0;
    const raw = values[valueIndex];
    if (!raw || /^[—–-]$/.test(raw)) continue;

    const amount = raw.replace(/[()\s]/g, "");
    if (!/^\d[\d,]*(?:\.\d+)?$/.test(amount)) continue;

    const answer = /£m\b/i.test(row.periodContext)
      ? `£${amount}m`
      : amount;

    return {
      answer,
      period: periods[valueIndex],
      sourceQuote: row.text,
      row
    };
  }
  return null;
}

const candidates = (Array.isArray(rows) ? rows : [])
.filter(row => row.label === label)
.filter(row => row.section?.startsWith("Primary "));

if (!candidates.length) return null;

const wantsCompany = /\b(?:company|parent company|parent entity)\b/i.test(question);

const preferredSection = wantsCompany
? "Primary company statement of financial position"
: ["revenue", "turnover", "operating profit", "profit before tax", "profit for the year", "total comprehensive income"].includes(label)
  ? "Primary consolidated income statement"
  : ["closing net cash", "equity dividends paid", "cash generated from operations", "net cash inflow from operating activities"].includes(label)
    ? "Primary consolidated statement of cash flows"
    : "Primary consolidated statement of financial position";

const preferred = candidates.filter(row => row.section === preferredSection);
let ranked = preferred.length ? preferred : candidates;

const periodsForRow = row =>
  Array.isArray(row.coordinatePeriods) &&
  row.coordinatePeriods.length > 0 &&
  row.coordinatePeriods.length === row.coordinateValues?.length
    ? row.coordinatePeriods
    : periodsFromHeader(row.periodContext);

const year = requestedYear(question);

if (year) {
const matchingYear = ranked.filter(row =>
periodsForRow(row).some(period => period.includes(year))
);

if (!matchingYear.length) return null;

ranked = matchingYear;

}

ranked.sort((a, b) => a.page - b.page || a.index - b.index);

const row = ranked[0];
const coordinateAligned =
  Array.isArray(row.coordinatePeriods) &&
  row.coordinatePeriods.length > 0 &&
  row.coordinatePeriods.length === row.coordinateValues?.length;

const periods = periodsForRow(row);
const years = periods
.map(period => period.match(/\b20\d{2}\b/)?.[0])
.filter(Boolean);

const values = coordinateAligned
  ? row.coordinateValues
  : valuesFromRow(row);

// Do not guess if the extracted period columns and numeric cells cannot
// be aligned reliably. Note numbers may appear before the actual values.
if (
!periods.length ||
values.length < periods.length ||
years.length !== periods.length
) {
return null;
}

const periodValues = coordinateAligned
  ? values
  : values.length === periods.length + 1
    ? values.slice(1)
    : values.slice(-periods.length);
const selectedYear = year || years[0] || null;
const valueIndex = selectedYear ? years.indexOf(selectedYear) : 0;

if (valueIndex < 0 || valueIndex >= periodValues.length) return null;

const period = periods[valueIndex] ||
(selectedYear ? `FY${selectedYear}` : null);

const answer = formatAnswer(
periodValues[valueIndex],
row.periodContext
);

if (!answer) return null;

return {
answer,
period,
sourceQuote: row.text,
row
};
}

// Deterministic extraction for explicit liquidity-composition disclosures.
// We only return a result when the total and all three named components are
// present in the same source passage, use the same currency, and reconcile
// within normal one-decimal rounding tolerance.
export function selectLiquidityEvidence(question, blocks) {
  const q = normalized(question);
  if (
    !/\bliquidity\b/i.test(q) ||
    !/\b(?:what made up|what resources|resources did|compris|components?|break ?down|composition|consist of|include)\b/i.test(q)
  ) return null;

  const requestedDate = String(question || "").match(
    /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i
  )?.[0] || null;
  const requestedYear = requestedDate?.match(/20\d{2}/)?.[0] ||
    String(question || "").match(/\b20\d{2}\b/)?.[0] || null;

  const money = "(£|€|\\$)\\s*([\\d,]+(?:\\.\\d+)?)\\s*m\\b";
  const totalPattern = new RegExp("\\b(?:total\\s+)?liquidity\\s+of\\s+" + money, "i");
  const cashPattern = new RegExp("\\bcash\\s+and\\s+cash\\s+equivalents\\s+(?:of\\s+)?" + money, "i");
  // A decimal in a comparative amount must not stop the search before the
  // committed facility later in the same disclosure.
  const committedPattern = new RegExp(
    "\\bundrawn\\s+committed\\b[\\s\\S]{0,500}?\\b(?:revolving\\s+credit\\s+)?facility(?:\\s*\\([^)]{0,40}\\))?\\s+(?:of|amounting to)\\s+" + money,
    "i"
  );
  const uncommittedPattern = new RegExp("\\bundrawn\\s+uncommitted\\s+facilities?\\s+(?:of|amounting to)\\s+" + money, "i");

  // A single printed paragraph may be split into multiple extracted PDF blocks.
  // Reassemble only within each physical page before matching the disclosure.
  const pages = new Map();
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const pageKey = Number.isFinite(Number(block?.page)) ? Number(block.page) : "unknown";
    if (!pages.has(pageKey)) pages.set(pageKey, []);
    pages.get(pageKey).push(block);
  }

  const candidates = [];
  for (const [page, pageBlocks] of pages) {
    const text = pageBlocks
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
