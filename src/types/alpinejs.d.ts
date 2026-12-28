declare module "alpinejs" {
  export interface Alpine {
    start(): void;
    data(name: string, callback: (...args: unknown[]) => Record<string, unknown>): void;
    store(name: string, value?: unknown): unknown;
    initTree(el: HTMLElement): void;
    destroyTree(el: HTMLElement): void;
    mutateDom(callback: () => void): void;
    nextTick(callback?: () => void): Promise<void>;
    reactive<T extends object>(obj: T): T;
  }

  const alpine: Alpine;
  export default alpine;
}
