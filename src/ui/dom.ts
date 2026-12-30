export const find = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}`);
  return element as T;
};

/** Changes text only when it differs, so that screen readers are not told twice. */
export const say = (element: HTMLElement, text: string) => {
  if (element.textContent !== text) element.textContent = text;
};

/** Puts a flag on the page for the styles to use, or takes it away. */
export const flag = (name: string, on: boolean) => {
  document.documentElement.toggleAttribute(`data-${name}`, on);
};

export const wait = (seconds: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, seconds * 1000);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    });
  });

/** Remembers small things between visits. Some browsers forbid even that. */
export const memory = {
  get(name: string): string | undefined {
    try {
      return localStorage.getItem(`fox-window-${name}`) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set(name: string, value: string) {
    try {
      localStorage.setItem(`fox-window-${name}`, value);
    } catch {
      // Nothing is lost but the memory.
    }
  },
};

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
