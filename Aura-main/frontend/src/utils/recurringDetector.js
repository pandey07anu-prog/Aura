function normalizeDescription(desc) {
  const cleaned = (desc || '')
    .toLowerCase()
    .replace(/\[recurring\]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || (desc || '').toLowerCase().replace(/\[recurring\]/g, '').trim();
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function classifyFrequency(medianIntervalDays) {
  if (medianIntervalDays >= 5 && medianIntervalDays <= 9) return 'WEEKLY';
  if (medianIntervalDays >= 25 && medianIntervalDays <= 35) return 'MONTHLY';
  if (medianIntervalDays >= 350 && medianIntervalDays <= 380) return 'YEARLY';
  return null;
}

function formatDate(d) {
  const dateObj = new Date(d);
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeNextDate(currentDate, frequency) {
  const d = new Date(currentDate);
  if (frequency === 'WEEKLY') {
    d.setDate(d.getDate() + 7);
  } else if (frequency === 'YEARLY') {
    const targetMonth = d.getMonth();
    d.setFullYear(d.getFullYear() + 1);
    if (d.getMonth() !== targetMonth) d.setDate(0);
  } else {
    const originalDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(originalDay, lastDay));
  }
  return d;
}

function isDuplicateRule(existingRules, candidateDesc, candidateCategory, candidateType) {
  const normCandidate = normalizeDescription(candidateDesc);
  if (!normCandidate) return false;
  return (existingRules || []).some((rule) => {
    if (rule.status === 'CANCELLED') return false;
    const normRule = normalizeDescription(rule.description);
    const sameCategory = (rule.category || '').toLowerCase() === (candidateCategory || '').toLowerCase();
    const sameType = rule.type === candidateType;
    return sameType && sameCategory && (normRule === normCandidate || normRule.includes(normCandidate) || normCandidate.includes(normRule));
  });
}

export function detectPatternsLocally(transactions, existingRules = []) {
  const groups = new Map();

  for (const tx of transactions || []) {
    if ((tx.description || '').startsWith('[Recurring]')) continue;
    const normDesc = normalizeDescription(tx.description);
    if (!normDesc) continue;
    const key = `${tx.type}::${(tx.category || '').toLowerCase()}::${normDesc}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  const suggestions = [];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (const [, group] of groups.entries()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) => new Date(a.date) - new Date(b.date));
    const intervals = [];
    for (let i = 1; i < sorted.length; i++) {
      const diffDays = Math.round((new Date(sorted[i].date) - new Date(sorted[i - 1].date)) / (1000 * 60 * 60 * 24));
      if (diffDays > 0) intervals.push(diffDays);
    }
    if (intervals.length === 0) continue;

    const medInterval = median(intervals);
    const frequency = classifyFrequency(medInterval);
    if (!frequency) continue;

    const amounts = sorted.map((t) => Number(t.amount) || 0);
    const medAmount = median(amounts);
    if (medAmount <= 0) continue;

    const maxDeviation = Math.max(...amounts.map((a) => Math.abs(a - medAmount) / medAmount));
    if (maxDeviation > 0.25) continue;

    const latest = sorted[sorted.length - 1];
    if (isDuplicateRule(existingRules, latest.description, latest.category, latest.type)) continue;

    const regularityScore = intervals.filter((d) => classifyFrequency(d) === frequency).length / intervals.length;
    const countBoost = Math.min(sorted.length / 4, 1);
    const amountScore = 1 - Math.min(maxDeviation, 0.25);
    const confidence = Number(Math.min(0.98, 0.45 + 0.25 * regularityScore + 0.15 * countBoost + 0.15 * amountScore).toFixed(2));

    let nextStart = computeNextDate(new Date(latest.date), frequency);
    let guard = 0;
    while (nextStart < today && guard < 24) {
      nextStart = computeNextDate(nextStart, frequency);
      guard++;
    }

    suggestions.push({
      description: latest.description.trim(),
      category: latest.category,
      type: latest.type,
      amount: Number(medAmount.toFixed(2)),
      frequency,
      paymentMethod: latest.paymentMethod || 'BANK_TRANSFER',
      startDate: formatDate(nextStart),
      occurrences: sorted.length,
      confidence,
      reason: `Detected ${sorted.length} ${frequency.toLowerCase()} transactions (~${Math.round(medInterval)}d apart, avg ${medAmount.toFixed(2)})`
    });
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 10);
}
