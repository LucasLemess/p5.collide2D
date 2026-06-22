/**
 * Robust CSV → JSON parser.
 * Handles quoted fields, \r\n and \n line endings, BOM markers, and
 * empty trailing lines.
 */

// Fields from the original flat-block CSV format:
// transportadora, destino, valor_frete, solicitante, centro_custo, data_embarque
// When a header row is present, use it; otherwise fall back to the original
// 6-lines-per-record block format.
const REQUIRED_FIELDS = ['transportadora', 'destino', 'valor_frete', 'solicitante', 'centro_custo', 'data_embarque'];

function parseCSV(raw) {
  // Strip BOM if present
  const text = raw.replace(/^﻿/, '').trim();
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  if (!lines.length) {
    throw new Error('CSV is empty');
  }

  // Detect format: if first line looks like a header row (contains separators
  // or known column names) use tabular mode; otherwise use the original
  // 6-lines-per-record block format.
  const firstLine = lines[0].toLowerCase();
  const isTabular = firstLine.includes(';') || firstLine.includes(',')
    || REQUIRED_FIELDS.some(f => firstLine.includes(f));

  if (!isTabular) {
    return parseBlockFormat(lines);
  }

  if (lines.length < 2) {
    throw new Error('CSV must contain a header row and at least one data row');
  }

  const sep = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(sep).map(h => h.toLowerCase().trim());

  validateHeaders(headers);

  const records = [];
  const errors = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const values = splitLine(line, sep); // sep defined above near headers
    const raw = {};
    headers.forEach((h, idx) => {
      raw[h] = (values[idx] ?? '').trim();
    });

    const { record, fieldErrors } = validateRecord(raw, i + 1);
    if (fieldErrors.length) {
      errors.push({ row: i + 1, errors: fieldErrors });
    } else {
      records.push(record);
    }
  }

  return { records, errors };
}

/**
 * Original "block" format: 6 plain-text lines per record, no header row.
 * Line order: transportadora, destino, valor_frete, solicitante, centro_custo, data_embarque
 */
function parseBlockFormat(lines) {
  const records = [];
  const errors = [];
  const BLOCK = 6;

  for (let i = 0; i + BLOCK <= lines.length; i += BLOCK) {
    const [transportadora, destino, valorRaw, solicitante, centro_custo, dateRaw] =
      lines.slice(i, i + BLOCK);

    const rowNum = i / BLOCK + 1;
    const fieldErrors = [];

    const valor = parseFloat((valorRaw ?? '').replace(/\./g, '').replace(',', '.'));
    if (isNaN(valor) || valor < 0) fieldErrors.push(`valor_frete inválido: "${valorRaw}"`);

    const data_embarque = parseDate(dateRaw);
    if (!data_embarque) fieldErrors.push(`data_embarque inválida: "${dateRaw}"`);

    if (!transportadora) fieldErrors.push('transportadora vazia');
    if (!destino) fieldErrors.push('destino vazio');

    if (fieldErrors.length) {
      errors.push({ row: rowNum, errors: fieldErrors });
    } else {
      records.push({
        transportadora,
        destino,
        valor_frete: valor,
        solicitante,
        centro_custo,
        data_embarque,
      });
    }
  }

  return { records, errors };
}

function splitLine(line, sep = ';') {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function validateHeaders(headers) {
  const missing = REQUIRED_FIELDS.filter(f => !headers.includes(f));
  if (missing.length) {
    throw new Error(`CSV missing required columns: ${missing.join(', ')}`);
  }
}

function validateRecord(raw, rowNum) {
  const fieldErrors = [];
  const record = { ...raw };

  // Optional numeric: peso (kg) — present only in tabular format
  if ('peso' in raw) {
    const peso = parseFloat((raw.peso ?? '').replace(',', '.'));
    if (isNaN(peso) || peso <= 0) {
      fieldErrors.push(`peso inválido: "${raw.peso}"`);
    } else {
      record.peso = peso;
    }
  }

  // Numeric: valor_frete (BRL) — handles "1.234,56" Brazilian notation
  const valorRaw = (raw.valor_frete ?? '').replace(/\./g, '').replace(',', '.');
  const valor = parseFloat(valorRaw);
  if (isNaN(valor) || valor < 0) {
    fieldErrors.push(`valor_frete inválido: "${raw.valor_frete}"`);
  } else {
    record.valor_frete = valor;
  }

  // Date: data_embarque (DD/MM/YYYY or YYYY-MM-DD)
  const date = parseDate(raw.data_embarque);
  if (!date) {
    fieldErrors.push(`data_embarque inválida: "${raw.data_embarque}"`);
  } else {
    record.data_embarque = date;
  }

  // Required text fields
  ['transportadora', 'destino'].forEach(f => {
    if (!raw[f]) fieldErrors.push(`${f} não pode estar vazio`);
  });

  return { record, fieldErrors };
}

function parseDate(str) {
  if (!str) return null;
  // DD/MM/YYYY
  const dmy = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const d = new Date(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
    return isNaN(d) ? null : d.toISOString().split('T')[0];
  }
  // YYYY-MM-DD
  const iso = str.match(/^\d{4}-\d{2}-\d{2}$/);
  if (iso) {
    const d = new Date(str);
    return isNaN(d) ? null : str;
  }
  return null;
}

module.exports = { parseCSV };
