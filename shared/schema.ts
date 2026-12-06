import { pgTable, text, serial, timestamp, json, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const chatSessions = pgTable("chat_sessions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  messages: json("messages").$type<ChatMessage[]>().notNull().default([]),
  /** SHA-256 of the device key of the browser that created this chat. NULL = legacy chat, visible to nobody. */
  ownerKeyHash: text("owner_key_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  /** Show the Performer Pack offer under this (failed-prompt) reply. */
  offer?: boolean;
  /** A successful trick answer: the last sentence is shown as the big reveal. */
  reveal?: boolean;
}

export const insertChatSessionSchema = createInsertSchema(chatSessions).omit({
  id: true,
  ownerKeyHash: true,
  createdAt: true,
  updatedAt: true
});

export type InsertChatSession = z.infer<typeof insertChatSessionSchema>;
export type ChatSession = typeof chatSessions.$inferSelect;
/** What the API returns: never the owner hash. */
export type PublicChatSession = Omit<ChatSession, "ownerKeyHash">;

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

/* ── Remote answers: a performer answers from a second device ───────── */

/** A performer account for /control. The PIN is stored only as an scrypt hash. */
export const performers = pgTable("performers", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  pinHash: text("pin_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until"),
  /** Random token in the private show link (houdin.ai/s/<token>). */
  showToken: text("show_token").notNull().unique(),
  /** Optional word that turns remote mode on when a message contains it. */
  codeWord: text("code_word").unique(),
  timeLimitSeconds: integer("time_limit_seconds").notNull().default(30),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** Logged-in /control browsers. Only a SHA-256 of the cookie token is stored. */
export const performerSessions = pgTable("performer_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  performerId: integer("performer_id").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

/** Show phones linked to a performer (by device key hash), and whether remote mode is on. */
export const remoteDevices = pgTable("remote_devices", {
  deviceKeyHash: text("device_key_hash").primaryKey(),
  performerId: integer("performer_id").notNull(),
  remoteMode: boolean("remote_mode").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Questions waiting for the performer's answer. Deleted as soon as they're answered or expire. */
export const remoteQuestions = pgTable("remote_questions", {
  id: serial("id").primaryKey(),
  performerId: integer("performer_id").notNull(),
  question: text("question").notNull(),
  answer: text("answer"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Performer = typeof performers.$inferSelect;
export type RemoteQuestion = typeof remoteQuestions.$inferSelect;
