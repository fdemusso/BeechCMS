// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * What a stored value becomes when its field changes type, as one SQL expression. The result is NULL for a value
 * the new type cannot hold unchanged, so the check that precedes a retype and the conversion itself cannot disagree.
 */

import type { Branch } from '../types.js'
import { resolveClassification } from '../privacy/policies.js'
import { TAG_MAX_COUNT, TAG_MAX_LENGTH } from '../seeds/tag-value.js'
import { isSingleChoiceTags } from '../seeds/tag-options.js'
import { isAssetListBranch, MAX_ASSET_LIST_ITEMS } from '../validation/file-branch.js'

/** Years 0000 to 9999 in Unix seconds: outside them a date has no ISO form the API accepts back. */
const MIN_DATE = -62167219200
const MAX_DATE = 253402300799
const DAY = 86400
/** Above this a double no longer tells two consecutive integers apart. */
const MAX_EXACT_INTEGER = Number.MAX_SAFE_INTEGER + 1
const MIN_NORMAL_DOUBLE = '2.2250738585072014e-308'
const MAX_DOUBLE = '1.7976931348623157e308'
const JSON_WHITESPACE = 'char(9, 10, 13, 32)'

const inDateRange = (value: string): string => `${value} BETWEEN ${MIN_DATE} AND ${MAX_DATE}`

/** The shortest decimal form that reads back as the same number. `CAST(… AS TEXT)` writes `5.0` and can drop digits. */
function numberAsText(value: string): string {
  const printed = (digits: number) => `printf('%!.${digits}g', ${value})`
  const readsBack = (digits: number) => `WHEN CAST(${printed(digits)} AS REAL) = ${value} THEN replace(${printed(digits)}, '.0e', 'e')`
  return `CASE WHEN typeof(${value}) = 'integer' THEN CAST(${value} AS TEXT)`
    + ` WHEN abs(${value}) > ${MAX_DOUBLE} THEN NULL`
    + ` WHEN abs(${value}) <= ${MAX_EXACT_INTEGER} AND ${value} = CAST(${value} AS INTEGER) THEN CAST(CAST(${value} AS INTEGER) AS TEXT)`
    + ` ${readsBack(15)} ${readsBack(16)} ${readsBack(17)} END`
}

/** A stored value as the text a person would read: `true`, an ISO date, a plain number. */
function asText(source: Branch, column: string): string {
  const number = numberAsText(column)
  const readable = (): string => {
    if (source.type === 'boolean') return `CASE ${column} WHEN 1 THEN 'true' WHEN 0 THEN 'false' ELSE ${number} END`
    if (source.type !== 'date') return number
    const seconds = `CAST(${column} AS INTEGER)`
    const full = `strftime('%Y-%m-%dT%H:%M:%S.000Z', ${seconds}, 'unixepoch')`
    const iso = source.format === 'date'
      ? `CASE WHEN ${seconds} % ${DAY} = 0 THEN strftime('%Y-%m-%d', ${seconds}, 'unixepoch') ELSE ${full} END`
      : full
    return `CASE WHEN ${inDateRange(column)} AND ${column} = ${seconds} THEN ${iso} ELSE ${number} END`
  }
  // A rich text that is a plain string may be stored quoted (see `toRichtext`).
  const text = source.type === 'richtext'
    ? `CASE WHEN json_valid(${column}) THEN CASE json_type(${column}) WHEN 'text' THEN json_extract(${column}, '$') ELSE ${column} END ELSE ${column} END`
    : column
  return `CASE typeof(${column}) WHEN 'text' THEN ${text} WHEN 'blob' THEN NULL ELSE ${readable()} END`
}

/** Significant digits of a JSON number, without sign, exponent and outer zeros. */
function significantDigits(number: string): string {
  const mantissa = `substr(${number}, 1, instr(${number} || 'e', 'e') - 1)`
  return `rtrim(ltrim(replace(replace(${mantissa}, '-', ''), '.', ''), '0'), '0')`
}

/** A complete JSON number that a double holds digit by digit: `CAST` alone accepts `42 apples` and rounds the rest. */
function textToNumber(text: string): string {
  // 15 digits always survive a double, 17 may, more never do.
  const exact = `SELECT CASE WHEN digits = '' THEN 0.0`
    + ` WHEN abs(number) NOT BETWEEN ${MIN_NORMAL_DOUBLE} AND ${MAX_DOUBLE} THEN NULL`
    + ` WHEN length(digits) <= 15 THEN number`
    + ` WHEN length(digits) = 16 AND ${significantDigits(`printf('%!.16g', number)`)} = digits THEN number`
    + ` WHEN length(digits) = 17 AND ${significantDigits(`printf('%!.17g', number)`)} = digits THEN number END`
    + ` FROM (SELECT CAST(literal AS REAL) AS number, ${significantDigits('literal')} AS digits`
    + ` FROM (SELECT lower(trim(${text}, ${JSON_WHITESPACE})) AS literal))`
  return `CASE WHEN json_valid(${text}) THEN CASE WHEN json_type(${text}) IN ('integer', 'real') THEN (${exact}) END END`
}

function toNumber(column: string): string {
  return `CASE typeof(${column}) WHEN 'text' THEN ${textToNumber(column)}`
    + ` WHEN 'integer' THEN CASE WHEN ${column} BETWEEN -${MAX_EXACT_INTEGER} AND ${MAX_EXACT_INTEGER} THEN CAST(${column} AS REAL) END`
    + ` WHEN 'real' THEN CASE WHEN abs(${column}) <= ${MAX_DOUBLE} THEN ${column} END END`
}

function toBoolean(source: Branch, column: string): string {
  // A moment in time is neither true nor false.
  if (source.type === 'date') return 'NULL'
  return `CASE WHEN typeof(${column}) = 'text' THEN CASE WHEN ${column} IN ('1', 'true') THEN 1 WHEN ${column} IN ('0', 'false') THEN 0 END`
    + ` WHEN typeof(${column}) IN ('integer', 'real') THEN CASE WHEN ${column} = 1 THEN 1 WHEN ${column} = 0 THEN 0 END END`
}

/**
 * Whether a text has one of the ISO 8601 forms a date field accepts. Fractions of a second cannot be stored.
 * The day, the time and the zone are matched apart: D1 refuses a GLOB pattern longer than 50 bytes.
 */
function isIsoDate(text: string): string {
  const two = '[0-9][0-9]'
  const zone = (start: number): string =>
    `(substr(${text}, ${start}) IN ('', 'Z') OR substr(${text}, ${start}) GLOB '[+-]${two}:${two}')`
  const time = (pattern: string, length: number): string =>
    `(substr(${text}, 11, ${length}) GLOB '${pattern}' AND ${zone(11 + length)})`
  return `(substr(${text}, 1, 10) GLOB '${two}${two}-${two}-${two}' AND (length(${text}) = 10`
    + ` OR ${time(`T${two}:${two}`, 6)} OR ${time(`T${two}:${two}:${two}`, 9)} OR ${time(`T${two}:${two}:${two}.000`, 13)}))`
}

function toDate(source: Branch, target: Branch, column: string): string {
  if (source.type === 'boolean') return 'NULL'
  // A bare number in a text is as likely a year as a timestamp, so only ISO dates are read from text.
  // SQLite rolls 31 February over to March: the day must come back as written.
  const fromText = `CASE WHEN ${isIsoDate(column)} AND date(substr(${column}, 1, 10)) = substr(${column}, 1, 10)`
    + ` THEN CAST(strftime('%s', ${column}) AS INTEGER) END`
  const wholeDay = target.format === 'date' ? ` AND seconds % ${DAY} = 0` : ''
  return `(SELECT CASE WHEN ${inDateRange('seconds')}${wholeDay} THEN seconds END FROM (SELECT`
    + ` CASE typeof(${column}) WHEN 'text' THEN ${fromText} WHEN 'integer' THEN ${column}`
    + ` WHEN 'real' THEN CASE WHEN ${column} = CAST(${column} AS INTEGER) THEN CAST(${column} AS INTEGER) END END AS seconds))`
}

/** A string that happens to be JSON would be read back as a number, a list or null: it is stored quoted. */
const toRichtext = (text: string): string =>
  `CASE WHEN NOT json_valid(${text}) THEN ${text}`
  + ` WHEN json_type(${text}) = 'object' AND json_extract(${text}, '$.type') = 'doc' THEN ${text}`
  + ` ELSE json_quote(${text}) END`

const toJson = (text: string): string =>
  `CASE WHEN json_valid(${text}) THEN CASE WHEN json_type(${text}) IN ('object', 'array') THEN ${text} END END`

/** A JSON list of at most `max` distinct strings that meet `valid`, or a single such string put in a list. */
function toList(text: string, max: number, valid: (item: string) => string): string {
  const list = `(SELECT COUNT(*) <= ${max} AND COUNT(*) = COUNT(DISTINCT value)`
    + ` AND COALESCE(SUM(CASE WHEN type = 'text' AND ${valid('value')} THEN 0 ELSE 1 END), 0) = 0 FROM json_each(${text}))`
  const single = `CASE WHEN ${valid(text)} THEN json_array(${text}) END`
  return `CASE WHEN json_valid(${text}) THEN CASE json_type(${text}) WHEN 'array' THEN CASE WHEN ${list} THEN ${text} END`
    + ` WHEN 'object' THEN NULL ELSE ${single} END ELSE ${single} END`
}

const isTag = (item: string): string =>
  `(length(${item}) BETWEEN 1 AND ${TAG_MAX_LENGTH} AND ${item} = trim(${item}, ${JSON_WHITESPACE})`
  + ` AND ${item} NOT GLOB '*[' || char(1) || '-' || char(31) || char(127) || ']*')`

const isUrl = (item: string): string =>
  `((${item} GLOB 'http://?*' OR ${item} GLOB 'https://?*') AND ${item} NOT GLOB '*[' || char(1) || '-' || char(32) || ']*')`

function fromText(target: Branch, text: string): string {
  switch (target.type) {
    case 'text':
      return text
    case 'richtext':
      return toRichtext(text)
    case 'json':
      return toJson(text)
    case 'tags':
      return toList(text, isSingleChoiceTags(target) ? 1 : TAG_MAX_COUNT, isTag)
    case 'file':
      return isAssetListBranch(target) ? toList(text, MAX_ASSET_LIST_ITEMS, isUrl) : `CASE WHEN ${isUrl(text)} THEN ${text} END`
    case 'relation':
      return `(SELECT id FROM content_${target.targetSeed} WHERE id = ${text})`
    default:
      return 'NULL'
  }
}

/**
 * SQL expression for the value of `column` once its field changes from `source` to `target`. NULL when the value
 * is NULL, or when the new type cannot hold it without changing what it says.
 *
 * SQL cannot open a sealed value. Its content is only known to stay valid when a field stored as text or as a
 * number becomes text: a sealed date or boolean would surface as a bare number.
 */
export function retypeExpression(source: Branch, target: Branch, column: string): string {
  if (source.type === target.type) return column
  const sealed = source.type !== 'relation' && resolveClassification(source).storage !== 'plain'
  if (sealed && (target.type !== 'text' || source.type === 'date' || source.type === 'boolean')) return 'NULL'
  if (target.type === 'number') return toNumber(column)
  if (target.type === 'boolean') return toBoolean(source, column)
  if (target.type === 'date') return toDate(source, target, column)
  return `(SELECT ${fromText(target, 'readable')} FROM (SELECT ${asText(source, column)} AS readable))`
}
