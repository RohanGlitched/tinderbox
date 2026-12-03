export interface Store {
  getJSON<T>(key: string): Promise<T | null>;
  getText(key: string): Promise<string | null>;
  putJSON(key: string, value: unknown): Promise<void>;
  putText(key: string, value: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  appendLine(key: string, value: unknown): Promise<void>;
}
