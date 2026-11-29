import { chatSessions, type ChatSession, type InsertChatSession, type ChatMessage } from "@shared/schema";
import { users, type User, type InsertUser } from "@shared/schema";
import { db } from "./db";
import { and, eq, desc } from "drizzle-orm";

export interface IStorage {
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  getChatSessionsForOwner(ownerKeyHash: string): Promise<ChatSession[]>;
  createChatSession(session: InsertChatSession, ownerKeyHash: string): Promise<ChatSession>;
  updateChatSession(id: number, ownerKeyHash: string, messages: ChatMessage[], title?: string): Promise<ChatSession | undefined>;
  deleteChatSession(id: number, ownerKeyHash: string): Promise<boolean>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  // Every chat query is scoped to the caller's device key hash. Rows with a
  // NULL owner (chats made before device keys existed) match nobody.
  async getChatSessionsForOwner(ownerKeyHash: string): Promise<ChatSession[]> {
    return db
      .select()
      .from(chatSessions)
      .where(eq(chatSessions.ownerKeyHash, ownerKeyHash))
      .orderBy(desc(chatSessions.updatedAt));
  }

  async createChatSession(insertSession: InsertChatSession, ownerKeyHash: string): Promise<ChatSession> {
    const [session] = await db.insert(chatSessions).values({
      title: insertSession.title,
      messages: (insertSession.messages || []) as ChatMessage[],
      ownerKeyHash,
    }).returning();
    return session;
  }

  async updateChatSession(id: number, ownerKeyHash: string, messages: ChatMessage[], title?: string): Promise<ChatSession | undefined> {
    const updateData: Partial<ChatSession> = { messages, updatedAt: new Date() };
    if (title) updateData.title = title;

    const [session] = await db.update(chatSessions)
      .set(updateData)
      .where(and(eq(chatSessions.id, id), eq(chatSessions.ownerKeyHash, ownerKeyHash)))
      .returning();
    return session;
  }

  async deleteChatSession(id: number, ownerKeyHash: string): Promise<boolean> {
    const result = await db
      .delete(chatSessions)
      .where(and(eq(chatSessions.id, id), eq(chatSessions.ownerKeyHash, ownerKeyHash)))
      .returning();
    return result.length > 0;
  }
}

export const storage = new DatabaseStorage();
