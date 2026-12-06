import { and, eq, lt, sql } from "drizzle-orm";
import {
  performers,
  performerSessions,
  remoteDevices,
  remoteQuestions,
  type Performer,
  type RemoteQuestion,
} from "@shared/schema";

/** Storage for remote answers. Postgres in production; in-memory for local tests. */
export interface RemoteStore {
  createPerformer(p: { username: string; pinHash: string; showToken: string }): Promise<Performer>;
  getPerformerByUsername(username: string): Promise<Performer | undefined>;
  getPerformerById(id: number): Promise<Performer | undefined>;
  getPerformerByShowToken(token: string): Promise<Performer | undefined>;
  getPerformerByCodeWord(word: string): Promise<Performer | undefined>;
  getAllCodeWords(): Promise<Array<{ id: number; codeWord: string }>>;
  updatePerformer(id: number, fields: Partial<Pick<Performer, "failedAttempts" | "lockedUntil" | "showToken" | "codeWord" | "timeLimitSeconds">>): Promise<void>;

  createSession(tokenHash: string, performerId: number, expiresAt: Date): Promise<void>;
  getSession(tokenHash: string): Promise<{ performerId: number; expiresAt: Date } | undefined>;
  deleteSession(tokenHash: string): Promise<void>;

  linkDevice(deviceKeyHash: string, performerId: number, remoteMode: boolean): Promise<void>;
  getDevice(deviceKeyHash: string): Promise<{ performerId: number; remoteMode: boolean } | undefined>;
  setRemoteMode(deviceKeyHash: string, remoteMode: boolean): Promise<void>;
  unlinkPerformerDevices(performerId: number): Promise<void>;

  createQuestion(performerId: number, question: string, expiresAt: Date): Promise<RemoteQuestion>;
  getQuestion(id: number): Promise<RemoteQuestion | undefined>;
  getPendingQuestions(performerId: number): Promise<RemoteQuestion[]>;
  answerQuestion(id: number, performerId: number, answer: string): Promise<boolean>;
  deleteQuestion(id: number): Promise<void>;
  deleteExpiredQuestions(): Promise<void>;
}

export class PgRemoteStore implements RemoteStore {
  constructor(private db: any) {}

  async createPerformer(p: { username: string; pinHash: string; showToken: string }) {
    const [row] = await this.db.insert(performers).values(p).returning();
    return row as Performer;
  }
  async getPerformerByUsername(username: string) {
    const [row] = await this.db.select().from(performers).where(eq(performers.username, username));
    return row as Performer | undefined;
  }
  async getPerformerById(id: number) {
    const [row] = await this.db.select().from(performers).where(eq(performers.id, id));
    return row as Performer | undefined;
  }
  async getPerformerByShowToken(token: string) {
    const [row] = await this.db.select().from(performers).where(eq(performers.showToken, token));
    return row as Performer | undefined;
  }
  async getPerformerByCodeWord(word: string) {
    const [row] = await this.db.select().from(performers).where(eq(performers.codeWord, word));
    return row as Performer | undefined;
  }
  async getAllCodeWords() {
    const rows = await this.db
      .select({ id: performers.id, codeWord: performers.codeWord })
      .from(performers)
      .where(sql`${performers.codeWord} is not null`);
    return rows as Array<{ id: number; codeWord: string }>;
  }
  async updatePerformer(id: number, fields: Record<string, unknown>) {
    await this.db.update(performers).set(fields).where(eq(performers.id, id));
  }

  async createSession(tokenHash: string, performerId: number, expiresAt: Date) {
    await this.db.insert(performerSessions).values({ tokenHash, performerId, expiresAt });
  }
  async getSession(tokenHash: string) {
    const [row] = await this.db.select().from(performerSessions).where(eq(performerSessions.tokenHash, tokenHash));
    return row ? { performerId: row.performerId, expiresAt: row.expiresAt } : undefined;
  }
  async deleteSession(tokenHash: string) {
    await this.db.delete(performerSessions).where(eq(performerSessions.tokenHash, tokenHash));
  }

  async linkDevice(deviceKeyHash: string, performerId: number, remoteMode: boolean) {
    await this.db
      .insert(remoteDevices)
      .values({ deviceKeyHash, performerId, remoteMode, updatedAt: new Date() })
      .onConflictDoUpdate({ target: remoteDevices.deviceKeyHash, set: { performerId, remoteMode, updatedAt: new Date() } });
  }
  async getDevice(deviceKeyHash: string) {
    const [row] = await this.db.select().from(remoteDevices).where(eq(remoteDevices.deviceKeyHash, deviceKeyHash));
    return row ? { performerId: row.performerId, remoteMode: row.remoteMode } : undefined;
  }
  async setRemoteMode(deviceKeyHash: string, remoteMode: boolean) {
    await this.db.update(remoteDevices).set({ remoteMode, updatedAt: new Date() }).where(eq(remoteDevices.deviceKeyHash, deviceKeyHash));
  }
  async unlinkPerformerDevices(performerId: number) {
    await this.db.delete(remoteDevices).where(eq(remoteDevices.performerId, performerId));
  }

  async createQuestion(performerId: number, question: string, expiresAt: Date) {
    const [row] = await this.db.insert(remoteQuestions).values({ performerId, question, expiresAt }).returning();
    return row as RemoteQuestion;
  }
  async getQuestion(id: number) {
    const [row] = await this.db.select().from(remoteQuestions).where(eq(remoteQuestions.id, id));
    return row as RemoteQuestion | undefined;
  }
  async getPendingQuestions(performerId: number) {
    const rows = await this.db
      .select()
      .from(remoteQuestions)
      .where(and(eq(remoteQuestions.performerId, performerId), sql`${remoteQuestions.answer} is null`, sql`${remoteQuestions.expiresAt} > now()`));
    return rows as RemoteQuestion[];
  }
  async answerQuestion(id: number, performerId: number, answer: string) {
    const rows = await this.db
      .update(remoteQuestions)
      .set({ answer })
      .where(and(eq(remoteQuestions.id, id), eq(remoteQuestions.performerId, performerId), sql`${remoteQuestions.answer} is null`))
      .returning();
    return rows.length > 0;
  }
  async deleteQuestion(id: number) {
    await this.db.delete(remoteQuestions).where(eq(remoteQuestions.id, id));
  }
  async deleteExpiredQuestions() {
    await this.db.delete(remoteQuestions).where(lt(remoteQuestions.expiresAt, sql`now() - interval '1 minute'`));
  }
}

/** In-memory store for local runs and tests (HOUDINAI_MEMORY_STORAGE=1). */
export class MemRemoteStore implements RemoteStore {
  private performers: Performer[] = [];
  private sessions = new Map<string, { performerId: number; expiresAt: Date }>();
  private devices = new Map<string, { performerId: number; remoteMode: boolean }>();
  private questions: RemoteQuestion[] = [];
  private nextId = 1;

  async createPerformer(p: { username: string; pinHash: string; showToken: string }) {
    if (this.performers.some(x => x.username === p.username)) throw Object.assign(new Error("duplicate"), { code: "23505" });
    const row: Performer = {
      id: this.nextId++, username: p.username, pinHash: p.pinHash, failedAttempts: 0, lockedUntil: null,
      showToken: p.showToken, codeWord: null, timeLimitSeconds: 30, createdAt: new Date(),
    };
    this.performers.push(row);
    return row;
  }
  async getPerformerByUsername(username: string) { return this.performers.find(p => p.username === username); }
  async getPerformerById(id: number) { return this.performers.find(p => p.id === id); }
  async getPerformerByShowToken(token: string) { return this.performers.find(p => p.showToken === token); }
  async getPerformerByCodeWord(word: string) { return this.performers.find(p => p.codeWord === word); }
  async getAllCodeWords() {
    return this.performers.filter(p => p.codeWord).map(p => ({ id: p.id, codeWord: p.codeWord as string }));
  }
  async updatePerformer(id: number, fields: Record<string, unknown>) {
    const p = this.performers.find(x => x.id === id);
    if (!p) return;
    if (fields.codeWord && this.performers.some(x => x.id !== id && x.codeWord === fields.codeWord)) {
      throw Object.assign(new Error("duplicate"), { code: "23505" });
    }
    Object.assign(p, fields);
  }
  async createSession(tokenHash: string, performerId: number, expiresAt: Date) { this.sessions.set(tokenHash, { performerId, expiresAt }); }
  async getSession(tokenHash: string) { return this.sessions.get(tokenHash); }
  async deleteSession(tokenHash: string) { this.sessions.delete(tokenHash); }
  async linkDevice(deviceKeyHash: string, performerId: number, remoteMode: boolean) { this.devices.set(deviceKeyHash, { performerId, remoteMode }); }
  async getDevice(deviceKeyHash: string) { return this.devices.get(deviceKeyHash); }
  async setRemoteMode(deviceKeyHash: string, remoteMode: boolean) {
    const d = this.devices.get(deviceKeyHash);
    if (d) d.remoteMode = remoteMode;
  }
  async unlinkPerformerDevices(performerId: number) {
    for (const [k, v] of Array.from(this.devices)) if (v.performerId === performerId) this.devices.delete(k);
  }
  async createQuestion(performerId: number, question: string, expiresAt: Date) {
    const row: RemoteQuestion = { id: this.nextId++, performerId, question, answer: null, expiresAt, createdAt: new Date() };
    this.questions.push(row);
    return row;
  }
  async getQuestion(id: number) { return this.questions.find(q => q.id === id); }
  async getPendingQuestions(performerId: number) {
    const now = Date.now();
    return this.questions.filter(q => q.performerId === performerId && q.answer === null && q.expiresAt.getTime() > now);
  }
  async answerQuestion(id: number, performerId: number, answer: string) {
    const q = this.questions.find(x => x.id === id && x.performerId === performerId && x.answer === null);
    if (!q) return false;
    q.answer = answer;
    return true;
  }
  async deleteQuestion(id: number) { this.questions = this.questions.filter(q => q.id !== id); }
  async deleteExpiredQuestions() {
    const cutoff = Date.now() - 60_000;
    this.questions = this.questions.filter(q => q.expiresAt.getTime() > cutoff);
  }
}
