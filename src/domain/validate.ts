import { randomUUID } from 'node:crypto';
import { SCOPES, type Scope } from '../shared/types.js';
import { AppError } from './errors.js';

export function newId(): string {
  return randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeName(input: string): string {
  const value = input.trim();
  if (value.length < 1 || value.length > 80) {
    throw new AppError(400, 'VALIDATION', '名称长度需在 1 到 80 个字符之间');
  }
  return value;
}

export function normalizeTags(input: unknown): string[] {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new AppError(400, 'VALIDATION', 'tags 必须是字符串数组');
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') throw new AppError(400, 'VALIDATION', 'tag 必须是字符串');
    const tag = raw.trim();
    if (!tag) continue;
    if (tag.length > 24) throw new AppError(400, 'VALIDATION', '单个 tag 最多 24 个字符');
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  if (tags.length > 12) throw new AppError(400, 'VALIDATION', 'tags 最多 12 个');
  return tags;
}

export function normalizeScopes(input: string[]): Scope[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new AppError(400, 'VALIDATION', 'scopes 不能为空');
  }
  const unique = new Set<Scope>();
  for (const raw of input) {
    const scope = raw.trim() as Scope;
    if (!(SCOPES as readonly string[]).includes(scope)) {
      throw new AppError(400, 'VALIDATION', `无效权限: ${raw}`);
    }
    unique.add(scope);
  }
  return [...unique];
}
