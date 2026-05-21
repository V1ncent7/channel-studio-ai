/**
 * Multi-Account Manager — manage multiple platform accounts for MCN operations.
 *
 * Stores account profiles (no credentials — those stay in env vars)
 * with per-account content preferences, posting schedules, and
 * performance baselines.
 *
 * Storage: `out/accounts.json`
 */

import {existsSync, readFileSync, writeFileSync, mkdirSync} from "node:fs";
import path from "node:path";
import type {PlatformId} from "./platform-adapter";
import type {VisualStyle} from "../types";

// ── Types ───────────────────────────────────────────────────

export type AccountProfile = {
  id: string;
  name: string;
  platform: PlatformId;
  niche: string;
  visualStyle: VisualStyle;
  voicePresetId: string;
  contentPresetId: string;
  topicTemplateIds: string[];
  postingSchedule: string[];
  followerCount?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export type AccountStore = {
  accounts: AccountProfile[];
  lastUpdated: string;
};

// ── Storage ─────────────────────────────────────────────────

const ACCOUNTS_PATH = path.resolve("out", "accounts.json");

const loadStore = (): AccountStore => {
  if (!existsSync(ACCOUNTS_PATH)) return {accounts: [], lastUpdated: new Date().toISOString()};
  try {
    return JSON.parse(readFileSync(ACCOUNTS_PATH, "utf-8")) as AccountStore;
  } catch {
    return {accounts: [], lastUpdated: new Date().toISOString()};
  }
};

const saveStore = (store: AccountStore): void => {
  mkdirSync(path.dirname(ACCOUNTS_PATH), {recursive: true});
  store.lastUpdated = new Date().toISOString();
  writeFileSync(ACCOUNTS_PATH, JSON.stringify(store, null, 2), "utf-8");
};

// ── Public API ──────────────────────────────────────────────

export const getAllAccounts = (): AccountProfile[] => loadStore().accounts;

export const getAccount = (accountId: string): AccountProfile | null => {
  return loadStore().accounts.find((a) => a.id === accountId) ?? null;
};

export const getAccountsByPlatform = (platform: PlatformId): AccountProfile[] => {
  return loadStore().accounts.filter((a) => a.platform === platform);
};

export const createAccount = (
  profile: Omit<AccountProfile, "id" | "createdAt" | "updatedAt">
): AccountProfile => {
  const store = loadStore();
  const now = new Date().toISOString();
  const account: AccountProfile = {
    ...profile,
    id: `acct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    updatedAt: now
  };
  store.accounts.push(account);
  saveStore(store);
  return account;
};

export const updateAccount = (
  accountId: string,
  updates: Partial<Omit<AccountProfile, "id" | "createdAt">>
): AccountProfile | null => {
  const store = loadStore();
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) return null;

  Object.assign(account, updates, {updatedAt: new Date().toISOString()});
  saveStore(store);
  return account;
};

export const deleteAccount = (accountId: string): boolean => {
  const store = loadStore();
  const idx = store.accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) return false;
  store.accounts.splice(idx, 1);
  saveStore(store);
  return true;
};
