const Transaction = require('../models/Transaction');
const RecurringTransaction = require('../models/RecurringTransaction');
const Category = require('../models/Category');
const { computeNextExecutionDate } = require('./recurringService');

const VALID_FREQUENCIES = ['WEEKLY', 'MONTHLY', 'YEARLY'];
const VALID_PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'BANK_TRANSFER', 'UPI', 'OTHER'];

function formatDate(d) {
  const dateObj = new Date(d);
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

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

function isDuplicateRule(existingRules, candidateDesc, candidateCategory, candidateType) {
  const normCandidate = normalizeDescription(candidateDesc);
  if (!normCandidate) return false;

  return existingRules.some((rule) => {
    if (rule.status === 'CANCELLED') return false;
    const normRule = normalizeDescription(rule.description);
    const sameCategory = (rule.category || '').toLowerCase() === (candidateCategory || '').toLowerCase();
    const sameType = rule.type === candidateType;
    return sameType && sameCategory && (normRule === normCandidate || normRule.includes(normCandidate) || normCandidate.includes(normRule));
  });
}

/**
 * Statistical recurring pattern detector over transaction history.
 * Used as the zero-config default and as a fallback if an external LLM call fails.
 */
function detectPatternsStatistically(transactions, existingRules) {
  const groups = new Map();

  for (const tx of transactions) {
    if ((tx.description || '').startsWith('[Recurring]')) continue;

    const normDesc = normalizeDescription(tx.description);
    if (!normDesc) continue;

    const key = `${tx.type}::${(tx.category || '').toLowerCase()}::${normDesc}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(tx);
  }

  const suggestions = [];

  for (const [, group] of groups.entries()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) => new Date(a.date) - new Date(b.date));
    const intervals = [];
    for (let i = 1; i < sorted.length; i++) {
      const diffMs = new Date(sorted[i].date) - new Date(sorted[i - 1].date);
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays > 0) intervals.push(diffDays);
    }

    if (intervals.length === 0) continue;

    const medInterval = median(intervals);
    const frequency = classifyFrequency(medInterval);
    if (!frequency) continue;

    const amounts = sorted.map((t) => (t.amount != null ? parseFloat(t.amount.toString()) : 0));
    const medAmount = median(amounts);
    if (medAmount <= 0) continue;

    const maxDeviation = Math.max(...amounts.map((a) => Math.abs(a - medAmount) / medAmount));
    if (maxDeviation > 0.25) continue;

    const latest = sorted[sorted.length - 1];
    if (isDuplicateRule(existingRules, latest.description, latest.category, latest.type)) {
      continue;
    }

    const regularityScore = intervals.filter((d) => classifyFrequency(d) === frequency).length / intervals.length;
    const countBoost = Math.min(sorted.length / 4, 1);
    const amountScore = 1 - Math.min(maxDeviation, 0.25);
    const confidence = Number(Math.min(0.98, 0.45 + 0.25 * regularityScore + 0.15 * countBoost + 0.15 * amountScore).toFixed(2));

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let nextStart = computeNextExecutionDate(new Date(latest.date), frequency);
    let guard = 0;
    while (nextStart < today && guard < 24) {
      nextStart = computeNextExecutionDate(nextStart, frequency);
      guard++;
    }

    suggestions.push({
      description: latest.description.trim(),
      category: latest.category,
      type: latest.type,
      amount: Number(medAmount.toFixed(2)),
      frequency,
      paymentMethod: VALID_PAYMENT_METHODS.includes(latest.paymentMethod) ? latest.paymentMethod : 'BANK_TRANSFER',
      startDate: formatDate(nextStart),
      occurrences: sorted.length,
      confidence,
      reason: `Detected ${sorted.length} ${frequency.toLowerCase()} transactions (~${Math.round(medInterval)}d apart, avg ${medAmount.toFixed(2)})`
    });
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 10);
}

function buildLlmPrompt(transactions, existingRules, validCategoryNames) {
  const compactTx = transactions.slice(0, 150).map((t) => ({
    date: formatDate(t.date),
    type: t.type,
    amount: parseFloat(t.amount.toString()),
    category: t.category,
    description: t.description,
    paymentMethod: t.paymentMethod
  }));

  const existing = existingRules
    .filter((r) => r.status !== 'CANCELLED')
    .map((r) => `${r.type}: ${r.description} (${r.category}, ${r.frequency})`);

  return [
    'You are a financial pattern-detection engine. Analyze the user transactions below and identify recurring bills, subscriptions, rent, or salaries that are NOT already in existingRules.',
    'Return ONLY a valid JSON array of objects with these exact keys:',
    'description (string), category (must be one of validCategories), type ("EXPENSE" or "INCOME"), amount (number), frequency ("WEEKLY" | "MONTHLY" | "YEARLY"), paymentMethod ("CASH" | "CREDIT_CARD" | "DEBIT_CARD" | "BANK_TRANSFER" | "UPI" | "OTHER"), startDate ("YYYY-MM-DD" for next expected date), occurrences (integer >= 2), confidence (number 0.5 to 0.99), reason (short string).',
    'If no recurring patterns are found, return [].',
    `validCategories: ${JSON.stringify(validCategoryNames)}`,
    `existingRules: ${JSON.stringify(existing)}`,
    `transactions: ${JSON.stringify(compactTx)}`
  ].join('\n');
}

function extractJsonArray(rawText) {
  const cleaned = (rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('LLM response did not contain a JSON array');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1 }
    })
  });

  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  return extractJsonArray(text);
}

async function callOpenAI(prompt) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: 'You output only strict JSON arrays.' },
        { role: 'user', content: prompt }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`OpenAI API error: ${response.status}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content || '[]';
  return extractJsonArray(text);
}

function sanitizeLlmSuggestions(rawList, categories, existingRules) {
  if (!Array.isArray(rawList)) return [];

  const categoryMap = new Map(categories.map((c) => [c.name.toLowerCase(), c.name]));

  return rawList
    .filter((item) => item && item.description && Number(item.amount) > 0)
    .map((item) => {
      const type = item.type === 'INCOME' ? 'INCOME' : 'EXPENSE';
      const matchedCategory = categoryMap.get((item.category || '').toLowerCase());
      const fallbackCategory = categories.find((c) => c.type === type)?.name || categories[0]?.name || 'Other';
      const category = matchedCategory || fallbackCategory;
      const frequency = VALID_FREQUENCIES.includes(item.frequency) ? item.frequency : 'MONTHLY';
      const paymentMethod = VALID_PAYMENT_METHODS.includes(item.paymentMethod) ? item.paymentMethod : 'BANK_TRANSFER';

      return {
        description: String(item.description).trim(),
        category,
        type,
        amount: Number(Number(item.amount).toFixed(2)),
        frequency,
        paymentMethod,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(item.startDate || '') ? item.startDate : formatDate(new Date()),
        occurrences: Math.max(2, parseInt(item.occurrences, 10) || 2),
        confidence: Math.min(0.99, Math.max(0.5, Number(item.confidence) || 0.75)),
        reason: String(item.reason || 'Detected recurring pattern in transaction history')
      };
    })
    .filter((item) => !isDuplicateRule(existingRules, item.description, item.category, item.type))
    .slice(0, 10);
}

async function detectRecurringPatterns(userId) {
  const uid = userId.toString();
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - 180);

  const [transactions, existingRules, categories] = await Promise.all([
    Transaction.find({ userId: uid, date: { $gte: sinceDate } }).sort({ date: -1 }).limit(250),
    RecurringTransaction.find({ userId: uid }),
    Category.find({ $or: [{ userId: uid }, { isSystem: true }], isArchived: { $ne: true } })
  ]);

  if (transactions.length < 2) {
    return {
      suggestions: [],
      analyzedCount: transactions.length,
      engine: 'statistical',
      message: 'Need at least 2 transactions in the last 180 days to detect recurring patterns.'
    };
  }

  const validCategoryNames = categories.map((c) => c.name);

  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = buildLlmPrompt(transactions, existingRules, validCategoryNames);
      const raw = await callGemini(prompt);
      const suggestions = sanitizeLlmSuggestions(raw, categories, existingRules);
      return {
        suggestions,
        analyzedCount: transactions.length,
        engine: 'gemini'
      };
    } catch (err) {
      console.warn('[RecurringAI] Gemini detection failed, falling back to statistical engine:', err.message);
    }
  } else if (process.env.OPENAI_API_KEY) {
    try {
      const prompt = buildLlmPrompt(transactions, existingRules, validCategoryNames);
      const raw = await callOpenAI(prompt);
      const suggestions = sanitizeLlmSuggestions(raw, categories, existingRules);
      return {
        suggestions,
        analyzedCount: transactions.length,
        engine: 'openai'
      };
    } catch (err) {
      console.warn('[RecurringAI] OpenAI detection failed, falling back to statistical engine:', err.message);
    }
  }

  const suggestions = detectPatternsStatistically(transactions, existingRules);
  return {
    suggestions,
    analyzedCount: transactions.length,
    engine: 'statistical'
  };
}

module.exports = {
  detectRecurringPatterns
};
