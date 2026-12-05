import { pgTable, text, serial, timestamp, json } from "drizzle-orm/pg-core";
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
